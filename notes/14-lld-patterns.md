# Low-Level Design: SOLID and Patterns
> Object-oriented basics, the five SOLID rules, class diagrams, the common design patterns with small examples, how to choose between them, and complete design and coding rounds.

@@lesson OOP foundations for the design round
In a low-level design (LLD) round you turn a short story into classes. Patterns come later. First the interviewer checks four basic ideas, usually with "explain it with an example from your own code".

## The four ideas
| Idea | In one sentence | In a metro card system |
|---|---|---|
| **Encapsulation** | Keep data and its rules together, and protect the data | Only `MetroCard` can change its balance |
| **Abstraction** | Show what it does, hide how | The gate calls `card.pay(fare)` and knows nothing about storage |
| **Inheritance** | A class takes over the members of another class | `StudentCard extends MetroCard` |
| **Polymorphism** | One call, different behaviour for each type | `fare(trip)` differs for student and adult |

Encapsulation is more than `private` fields with getters and setters. If any code can call `setBalance(-50)`, nothing is protected. Give the object methods that keep its rule true:

```java
final class MetroCard {
    private long paise;                       // rule: never below 0

    MetroCard(long paise) {
        if (paise < 0) throw new IllegalArgumentException("negative balance");
        this.paise = paise;
    }
    void pay(long fare) {
        if (fare <= 0) throw new IllegalArgumentException("bad fare");
        if (fare > paise) throw new IllegalStateException("top up first");
        paise -= fare;
    }
    long balance() { return paise; }          // read only, no setter
}

class CardDemo {
    public static void main(String[] args) {
        var card = new MetroCard(5000);
        card.pay(1800);
        System.out.println(card.balance());                  // -> 3200
        try { card.pay(9900); }
        catch (IllegalStateException e) { System.out.println(e.getMessage() + ", " + card.balance()); }   // -> top up first, 3200
    }
}
```

A rule that must always be true is called an **invariant**. "Which invariant does this class protect?" is a good question to ask yourself about each class.

## Overloading and overriding
**Overloading**: same method name, different parameters, chosen by the compiler. **Overriding**: a subclass replaces a method, chosen while the program runs, from the real type of the object. When people say polymorphism in a design round, they mean the second one.

## Interface or abstract class?
| | Interface | Abstract class |
|---|---|---|
| Says | "Can do this" | "Is a kind of this, and shares code" |
| How many per class (Java) | Many | One |
| Fields per object | No, only constants | Yes |
| Constructor | No | Yes |
| Method bodies | Yes, `default` methods since Java 8 | Yes |

Start with an interface. Add an abstract class only when several implementations really share fields or steps. You can have both: an interface for callers, and an abstract class as a helper for authors.

## Composition over inheritance
Inheritance ties a class to the inner workings of its parent. This example looks harmless:

```js
class Playlist {
  constructor() { this.songs = []; }
  add(song) { this.songs.push(song); }
  addAll(songs) { for (const s of songs) this.add(s); }
}

class CountingPlaylist extends Playlist {        // inheritance
  added = 0;
  add(song) { this.added++; super.add(song); }
  addAll(songs) { this.added += songs.length; super.addAll(songs); }
}
const p = new CountingPlaylist();
p.addAll(['A', 'B', 'C']);
console.log(p.added); // -> 6

class CountedPlaylist {                          // composition
  added = 0;
  constructor(inner) { this.inner = inner; }
  add(song) { this.added++; this.inner.add(song); }
  addAll(songs) { this.added += songs.length; this.inner.addAll(songs); }
}
const q = new CountedPlaylist(new Playlist());
q.addAll(['A', 'B', 'C']);
console.log(q.added); // -> 3
```

```python
class Playlist:
    def __init__(self): self.songs = []
    def add(self, song): self.songs.append(song)
    def add_all(self, songs):
        for s in songs: self.add(s)

class CountingPlaylist(Playlist):                # inheritance
    added = 0
    def add(self, song):
        self.added += 1
        super().add(song)
    def add_all(self, songs):
        self.added += len(songs)
        super().add_all(songs)

class CountedPlaylist:                           # composition
    def __init__(self, inner): self.inner, self.added = inner, 0
    def add(self, song):
        self.added += 1
        self.inner.add(song)
    def add_all(self, songs):
        self.added += len(songs)
        self.inner.add_all(songs)

p = CountingPlaylist()
p.add_all(["A", "B", "C"])
print(p.added)                                   # -> 6
q = CountedPlaylist(Playlist())
q.add_all(["A", "B", "C"])
print(q.added)                                   # -> 3
```

```java
import java.util.ArrayList;
import java.util.List;

class Playlist {
    private final List<String> songs = new ArrayList<>();
    void add(String song) { songs.add(song); }
    void addAll(List<String> more) { for (String s : more) add(s); }
}

class CountingPlaylist extends Playlist {                // inheritance
    int added = 0;
    @Override void add(String song) { added++; super.add(song); }
    @Override void addAll(List<String> more) { added += more.size(); super.addAll(more); }
}

class CountedPlaylist {                                  // composition
    private final Playlist inner;
    int added = 0;
    CountedPlaylist(Playlist inner) { this.inner = inner; }
    void add(String song) { added++; inner.add(song); }
    void addAll(List<String> more) { added += more.size(); inner.addAll(more); }
}

class PlaylistDemo {
    public static void main(String[] args) {
        var p = new CountingPlaylist();
        p.addAll(List.of("A", "B", "C"));
        System.out.println(p.added);                     // -> 6
        var q = new CountedPlaylist(new Playlist());
        q.addAll(List.of("A", "B", "C"));
        System.out.println(q.added);                     // -> 3
    }
}
```

Three songs were counted six times, because the parent's `addAll` calls `add`, and that call lands in the subclass. The subclass must know a private detail of its parent. This is the **fragile base class** problem. The second version only uses the public methods, so it stays right even if `Playlist` changes inside.

Composition also avoids a class for each combination:

```tree
Inheritance: one class per combination
  EmailReport
    DailyEmailReport
    WeeklyEmailReport
  PdfReport
    DailyPdfReport
    WeeklyPdfReport
Composition: one Report has two parts
  Schedule | daily or weekly
  Output | email or PDF
```

Use inheritance when three things are true: it is a real "is a", the child can replace the parent everywhere, and you control the parent or it was designed to be extended.

## How objects are related
- **Association**: knows or uses the other for a longer time. A `Doctor` and a `Patient`.
- **Aggregation**: has parts that also live alone. A `Team` has `Player` objects. If the team is deleted, the players still exist.
- **Composition**: owns parts that make no sense alone. An `Invoice` owns its `InvoiceLine` objects. Delete the invoice and the lines go too.

The word "composition" has two uses. In "composition over inheritance" it means any "has a" link.

## Coupling and cohesion
**Coupling** is how much one class must know about others. **Cohesion** is how well the things inside one class belong together. You want low coupling and high cohesion. A quick test: describe the class in one sentence. If you need "and" twice, cohesion is low. If a small change forces edits in five files, coupling is high.

> Likely next question: "Why not make everything an interface?" An interface with one implementation and no test that needs a second one is only an extra file. Add it at the places where change or outside systems are expected.

```real
Where: A clinic app with patients, doctors and staff. The first design had `Person`, then `Doctor extends Person` and `Patient extends Person`. It looked like a textbook, and the first demo worked.
Problem: A doctor of the clinic becomes a patient. The object cannot change its class, so staff created a second record with the same phone number. Reminders went to the wrong record, and the birthday was corrected in only one of them.
Fix: Model what a person **is** apart from what a person **does**. Keep one `Person` that has a list of roles, such as `DoctorRole` and `PatientRole`. A role can start and end, and the personal data exists once.
Story: Java's own library shows the cost of inheriting for convenience. `Properties` is meant to hold text, but it extends `Hashtable`, so callers can `put` any object into it. The official documentation strongly discourages this and warns that saving such a "compromised" object fails. | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Properties.html
```

@@lesson SOLID part 1: single responsibility and open/closed
SOLID is five rules for code that will be changed. For each one, learn the **smell** (how you notice the problem), the fix, and when the fix is too much. This lesson uses an online exam system.

## S: single responsibility
"A class should have one reason to change." The useful question is: **who** asks for the change? Robert C. Martin, who made the rule popular, writes that it is about people. Things that change for the same person or group belong together.

```java
class MarkSheet {                                  // before: three jobs in one class
    private final int[] marks;
    MarkSheet(int... marks) { this.marks = marks; }

    int total() {                                  // rule of the exam office
        int sum = 0;
        for (int m : marks) sum += m;
        return sum;
    }
    String toHtml() { return "<b>" + total() + "</b>"; }                   // layout of the design team
    void save() { throw new UnsupportedOperationException("SQL here"); }   // owned by the backend team
}

class MarkSheetDemo {
    public static void main(String[] args) {
        System.out.println(new MarkSheet(70, 85).toHtml());   // -> <b>155</b>
    }
}
```

Three groups can ask for changes. A new layout may break the total. A test of the total needs a database.

```graph
node Exam office 0 0 user
node Design team 1 0 user
node Backend team 2 0 user
node GradeRules 0 1
node MarkSheetView 1 1
node MarkSheetStore 2 1
Exam office -> GradeRules: asks change
Design team -> MarkSheetView: asks change
Backend team -> MarkSheetStore: asks change
```

After the split, `MarkSheet` holds the marks, and three classes do one job each. The rules have no SQL and no HTML, so a test needs one line.

**Smells**: the word "and" in the class description. Names such as `Manager`, `Helper`, `Util`. Two teams with merge conflicts in one file. A test that needs many fake objects for a small rule.

**When it is too much**: one responsibility does not mean one method. If `Total`, `TotalCalculator` and `TotalFormatter` always change together, you spread one job over three files. That lowers cohesion.

## O: open/closed
"Open for extension, closed for modification." You can add behaviour without editing code that already works. The usual smell is a chain of conditions about a **type**, repeated in several places:

```js
function points(q, answer) {                      // before
  if (q.type === 'single') return answer === q.key ? q.marks : 0;
  if (q.type === 'number') return Math.abs(answer - q.key) <= q.tolerance ? q.marks : 0;
  throw new Error('unknown type');
}
console.log(points({ type: 'single', key: 'B', marks: 2 }, 'B')); // -> 2
```

One `if` chain is not a crime. It hurts when `render()`, `validate()` and `export()` have the same chain. A new question type then means finding and editing all of them, and forgetting one gives a bug.

The fix puts everything about one type in one class:

```java
import java.util.List;

interface Question {
    int points(String answer);
}

record SingleChoice(String key, int marks) implements Question {
    public int points(String answer) { return key.equals(answer) ? marks : 0; }
}

record NumberQuestion(double key, double tolerance, int marks) implements Question {
    public int points(String answer) {
        try {
            return Math.abs(Double.parseDouble(answer) - key) <= tolerance ? marks : 0;
        } catch (NumberFormatException e) { return 0; }
    }
}

class ExamDemo {
    static int total(List<Question> exam, List<String> answers) {      // knows no question type
        int sum = 0;
        for (int i = 0; i < exam.size(); i++) sum += exam.get(i).points(answers.get(i));
        return sum;
    }
    public static void main(String[] args) {
        List<Question> exam = List.of(new SingleChoice("B", 2), new NumberQuestion(9.81, 0.05, 3));
        System.out.println(total(exam, List.of("B", "9.8")));     // -> 5
        System.out.println(total(exam, List.of("B", "ten")));     // -> 2
    }
}
```

```js
class SingleChoice {
  constructor(key, marks) { Object.assign(this, { key, marks }); }
  points(answer) { return answer === this.key ? this.marks : 0; }
}
class MultiSelect {                                // added later, nothing edited
  constructor(keys, marks) { Object.assign(this, { keys, marks }); }
  points(answer) {
    const picks = [...new Set(answer)];            // the same box twice counts once
    const right = picks.filter(a => this.keys.includes(a)).length;
    const wrong = picks.length - right;
    return Math.max(0, right - wrong) / this.keys.length * this.marks;
  }
}
const total = (exam, answers) => exam.reduce((sum, q, i) => sum + q.points(answers[i]), 0);

const exam = [new SingleChoice('B', 2), new MultiSelect(['A', 'C'], 4)];
console.log(total(exam, ['B', ['A', 'C']])); // -> 6
console.log(total(exam, ['B', ['A', 'D']])); // -> 2
```

`total()` never changes when a type is added. In the last line, one right and one wrong choice cancel each other.

```graph
node Exam 1 0
node Question 1 1
node SingleChoice 0 2
node NumberQuestion 1 2
node MultiSelect 2 2
Exam -> Question: points()
SingleChoice --> Question: implements
NumberQuestion --> Question
MultiSelect --> Question: new
```

## "Closed" has a limit
Some line must still change: the place that turns the stored word `multi` into a `MultiSelect` object. That is fine. One small factory or map is edited, not ten methods.

You also choose a **direction**. With classes, a new type is easy, but a new operation, such as `exportToPdf()`, touches every class. With an `if` or `switch`, it is the reverse. So ask: "Which will grow, the types or the operations?" In modern Java, a `sealed` interface with a `switch` is a good choice when the list of types is fixed. The compiler then tells you about a missing case.

**When it is too much**: you guess at changes that nobody asked for. Wait for the second or third real case, then you know what varies.

## How to say it in an interview
"Question types will grow, so I put scoring behind an interface. The exam does not know the types. For the pass mark I use a simple `if`, because I see no reason that it varies." The second half shows judgement, and it is worth as much as the first.

> Likely next question: "Is a bug fix not a modification?" Yes, and it is allowed. The rule is about adding features without risk to old ones, not about never opening a file.

```real
Where: The invoice module of a small accounting product. One class calculated the tax, drew the PDF and sent the mail. It was the most edited file of the project, with changes from three teams every week.
Problem: A designer moved the total line in the PDF. The change also touched a rounding step, and customers received invoices that were wrong by one paisa. Nobody expected a layout change to need a test of the tax.
Fix: Separate the calculation, which returns plain numbers, from the drawing, which only receives them. Write table tests for the calculation, with real past invoices. Now a layout change cannot reach the money code.
Story: Shopify's main application had grown so that shipping, checkout and other areas could call each other freely, and small changes had surprising effects. A team sorted about 6,000 Ruby classes by business area and gave the areas clear interfaces. Later they could replace the whole tax engine. | https://shopify.engineering/deconstructing-monolith-designing-software-maximizes-developer-productivity
```

@@lesson SOLID part 2: Liskov, interface segregation, dependency inversion
The first two rules cut code into pieces. These three rules say how the pieces may depend on each other.

## L: Liskov substitution
If code works with a type, it must also work with every subtype, **without knowing which one it got**. The compiler checks method names. Liskov is about behaviour, which the compiler cannot see.

```js
class Rectangle {
  constructor(w, h) { this.w = w; this.h = h; }
  setWidth(w) { this.w = w; }
  setHeight(h) { this.h = h; }
  area() { return this.w * this.h; }
}
class Square extends Rectangle {
  constructor(side) { super(side, side); }
  setWidth(w) { this.w = this.h = w; }
  setHeight(h) { this.w = this.h = h; }
}
function stretch(r) {             // written for Rectangle
  r.setWidth(5); r.setHeight(4);
  return r.area();                // everybody expects 20
}
console.log(stretch(new Rectangle(1, 1))); // -> 20
console.log(stretch(new Square(1))); // -> 16
```

In geometry a square is a rectangle. In code it is not, because a changeable rectangle promises that width and height are independent. Remove the setters, and both can be simple immutable `Shape` classes (an object never changes after it is created) with `area()`. Then the problem is gone.

| A subtype must | Broken when |
|---|---|
| Accept at least the same inputs | The child refuses amounts that the parent allows |
| Return at least what was promised | The parent never returns null, the child does |
| Keep the invariants | The child allows a negative balance |
| Not throw new surprises | `refund()` throws "not supported" |

**Smells**: `if (x instanceof Y)` in the caller, methods that throw `UnsupportedOperationException`, overridden methods with an empty body.

Java has such a case itself. `List.of(1, 2).add(3)` compiles and throws `UnsupportedOperationException`. The `List` documentation marks `add` as an optional operation, so it is a documented compromise. It still surprises people, which is the point.

## I: interface segregation
This rule is called ISP for short: no class should be forced to depend on methods it does not use. Look at a smart home:

```java
import java.util.List;

interface SmartDevice {                 // before: one fat interface
    void turnOn();
    void setTemperature(int celsius);
    void lock();
}
// A lamp must write empty setTemperature() and lock() methods.

interface Switchable { void turnOn(); void turnOff(); }        // after
interface Heating    { void setTemperature(int celsius); }
interface Lockable   { void lock(); }

class Lamp implements Switchable {
    public void turnOn()  { System.out.println("lamp on"); }
    public void turnOff() { System.out.println("lamp off"); }
}
class Thermostat implements Switchable, Heating {
    public void turnOn()  { System.out.println("heating on"); }
    public void turnOff() { System.out.println("heating off"); }
    public void setTemperature(int celsius) { System.out.println("set to " + celsius); }
}
class FrontDoor implements Lockable {
    public void lock() { System.out.println("door locked"); }
}

class GoodNight {
    public static void main(String[] args) {
        List<Switchable> off = List.of(new Lamp(), new Thermostat());
        List<Lockable> locks = List.of(new FrontDoor());       // a Thermostat here does not compile
        off.forEach(Switchable::turnOff);   // -> lamp off
        // -> heating off
        locks.forEach(Lockable::lock);      // -> door locked
    }
}
```

A "good night" button takes a list of `Lockable` objects. It cannot heat the house by mistake. Cut interfaces by what **callers** need, not one interface per method. ISP often prevents Liskov problems: a class with no false promise breaks none.

## D: dependency inversion
High-level rules should not depend on low-level details. Both depend on an abstraction, and the abstraction belongs to the high-level side.

```graph
node ReminderService 0 0
node MySqlTasks 0 1 bad
node ReminderJob 1.5 0
node TaskStore 1.5 1
node SqlTaskStore 1.5 2
node MemoryTaskStore 2.5 2
ReminderService -> MySqlTasks: new, direct
ReminderJob -> TaskStore: dueBefore()
SqlTaskStore --> TaskStore: implements
MemoryTaskStore --> TaskStore
```

On the left the business rule points to a database class. On the right the arrow of the detail points **up** to the interface. That is what "inversion" means.

```java
import java.time.Duration;
import java.time.Instant;
import java.util.List;

record Task(String name, Instant at) {}

interface TaskStore { List<Task> dueBefore(Instant t); }   // in the business package
interface Clock     { Instant now(); }

class ReminderJob {
    private final TaskStore store;
    private final Clock clock;

    ReminderJob(TaskStore store, Clock clock) {            // constructor injection
        this.store = store;
        this.clock = clock;
    }
    List<Task> next() { return store.dueBefore(clock.now().plus(Duration.ofHours(1))); }
}

class ReminderTest {
    public static void main(String[] args) {               // fakes: no database, no waiting
        Instant nine = Instant.parse("2027-01-10T09:00:00Z");
        var tasks = List.of(new Task("call Asha", nine.plusSeconds(1800)), new Task("pay rent", nine.plusSeconds(7200)));
        TaskStore fake = t -> tasks.stream().filter(x -> x.at().isBefore(t)).toList();

        var job = new ReminderJob(fake, () -> nine);
        System.out.println(job.next().stream().map(Task::name).toList());   // -> [call Asha]
    }
}
```

The small test at the end uses a fake store and a fixed clock. The same idea in JavaScript:

```js
class ReminderJob {
  constructor(store, clock) { this.store = store; this.clock = clock; }
  next() { return this.store.dueBefore(this.clock() + 60); }
}
const tasks = [{ name: 'call Asha', at: 100 }, { name: 'pay rent', at: 200 }];
const fakeStore = { dueBefore: t => tasks.filter(x => x.at < t) };

console.log(new ReminderJob(fakeStore, () => 50).next().map(t => t.name)); // -> [ 'call Asha' ]
```

## See the effect of all five rules
Pick a change request and compare which classes you must touch:

```viz change
```

## Four words that get mixed up
| Term | Meaning |
|---|---|
| Dependency **inversion** | The design rule: depend on an abstraction |
| Dependency **injection** | A technique: the object receives what it needs from outside |
| Inversion of **control** | The wider idea: a framework calls your code |
| DI **container** | A tool that creates and connects objects, such as Spring |

Injection works without a container. Creating the objects by hand in `main` is fine for a design round. Martin Fowler described the term "dependency injection" in 2004, because "inversion of control" was too general. The opposite style is a **service locator**: the class asks a global registry. That hides what the class needs.

Prefer **constructor** injection. The object is complete from the start, the fields can be `final`, and a constructor with nine parameters shows you openly that the class does too much. The Spring documentation also recommends constructors for required parts.

**When it is too much**: do not wrap `String`, `List` or a simple formula behind an interface. Invert at the borders: database, network, clock, random numbers, files.

> Likely next question: "What did `new` do wrong?" Nothing in general. `new` for a value or a small helper is normal. It is a problem when a business class creates an outside dependency, because then you can neither swap it nor test without it.

```real
Where: The payment screen of a food app at 8 pm. All methods share one interface, `PaymentMethod`, with `pay()` and `refund()`: card, bank transfer, wallet, and later meal vouchers.
Problem: Vouchers cannot be refunded, so `refund()` threw an error. The nightly refund job was written for every `PaymentMethod`. It stopped at the first voucher, and hundreds of card customers waited for their money.
Fix: Put `refund()` in its own interface, `Refundable`, and let the job take only those. Voucher orders get a credit instead. Add one shared set of contract tests, and run it against every class that claims to be `Refundable`.
Story: On 4 June 1996 the first Ariane 5 rocket was lost about 40 seconds after its flight sequence began. Its guidance software was nearly the same as in Ariane 4. The new flight path gave a higher horizontal speed, a value did not fit into a 16-bit integer, and the unprotected conversion failed. An old assumption was not part of the visible contract. | https://www-users.cse.umn.edu/~arnold/disasters/ariane5rep.html
```

@@lesson Class diagrams, DRY, KISS, YAGNI and the Law of Demeter
In a design round you draw before you code. The drawing does not need to be perfect UML. It must answer three questions: which classes, who knows whom, and how many.

## One class box
```layers
Loan | the class name, «interface» above it if it is one
- dueDate: LocalDate | fields: - private, + public, # protected
+ returnBook(): Money | methods, with parameters and result
```

Write only the fields and methods you will talk about.

## The arrows
| Relation | UML line | Say it as | Text form |
|---|---|---|---|
| Inheritance | Solid line, hollow triangle at the parent | "is a" | `Parent <\|-- Child` |
| Realisation | Dashed line, hollow triangle at the interface | "implements" | `Api <\|.. Impl` |
| Association | Solid line, open arrow | "knows" | `Loan --> Member` |
| Aggregation | Hollow diamond at the whole | "has, shared" | `Team o-- Player` |
| Composition | Filled diamond at the whole | "owns" | `Invoice *-- Line` |
| Dependency | Dashed line, open arrow | "uses for a moment" | `Loan ..> Clock` |

The text form is the one used by Mermaid, a tool that draws diagrams from text. It is handy in online interviews. Two rules help: the triangle sits at the **general** type, and the diamond sits at the **owner**.

**Multiplicity** goes at the ends of a line: `1`, `0..1`, `*` (many), `1..*`. A member has 0 to many loans, and a loan has exactly one member. This is often where bugs hide, so ask about it.

## An example: a library
"Members borrow copies of books." The key step is to see that a **book** (title, author) and a **copy** on the shelf are two things.

```graph
node Library 1 0
node Member 0 1
node Loan 1 1
node Book 3 1
node BookCopy 2 1
node FinePolicy 1 2
Library -> Member: 1 to many
Library -> Book: catalogue
Member -> Loan: 0 to 5
Loan -> BookCopy: exactly 1
Book -> BookCopy: owns 1 to many
Loan -> FinePolicy: uses
```

If you had only `Book`, two members could never borrow the same title. The interviewer waits for this.

## When a class diagram is not enough
A class diagram shows structure. For **behaviour**, two others are useful.

A **sequence diagram** shows who calls whom, in order. Use it for one important flow:

```seq
Desk -> Library: borrow(member, copy)
Library -> Member: canBorrow()
Member --> Library: yes, 2 of 5 used
Library -> BookCopy: lend()
BookCopy --> Library: ok
Library --> Desk: Loan, due in 14 days
```

A **state diagram** shows the life of one object. Draw it as soon as you hear words like "status" or "after that":

```graph
node AVAILABLE 0 0
node ON LOAN 1 0
node RESERVED 1 1
node LOST 2 0 bad
AVAILABLE -> ON LOAN: borrow
ON LOAN -> AVAILABLE: return
ON LOAN -> RESERVED: return, someone waits
RESERVED -> ON LOAN: picked up
ON LOAN -> LOST: 60 days late
```

## Four short rules
**DRY, don't repeat yourself.** Each piece of *knowledge* should live in one place. It is not about similar lines. Two checks that look the same but belong to different rules may stay separate. Sandi Metz puts it like this: duplication is far cheaper than the wrong abstraction. A sign of a wrong abstraction is a shared function with more and more flags: `format(x, true, false, null)`.

**KISS, keep it simple.** Take the simplest design that meets today's needs. A list of 40 items does not need a tree.

**YAGNI, you aren't gonna need it.** Do not build for a guessed future. The guess may be wrong, and until then everybody has to read and test the extra code. YAGNI is not an excuse for messy code. Clean code is what lets you add the feature later.

**Law of Demeter, talk only to close friends.** A method should use its own object, its parameters, objects it creates, and its own fields.

```js
// Before: this caller knows the inside of three classes
const cityOf = order => order.customer.address.city.toUpperCase();

// After: ask the neighbour, and let it answer
class Customer {
  constructor(address) { this.address = address; }
  city() { return this.address ? this.address.city.toUpperCase() : 'UNKNOWN'; }
}
class Order {
  constructor(customer) { this.customer = customer; }
  deliveryCity() { return this.customer.city(); }
}
console.log(new Order(new Customer({ city: 'Pune' })).deliveryCity()); // -> PUNE
console.log(new Order(new Customer(null)).deliveryCity()); // -> UNKNOWN
```

The missing address is now handled in one place. Do not count dots. `list.stream().filter(f).map(g).toList()` is a chain over one kind of object, and it is fine. So is reading plain data, such as a parsed JSON answer.

> Likely next question: "DRY and YAGNI seem to disagree. Which wins?" Usually wait. Copy once, and extract when the third case shows what is really common.

```real
Where: The code of an online school. It had one shared `sendMessage()` helper for reminders, invoices and password mails, because the first versions were three similar lines. Everybody was proud of having no duplicates.
Problem: Each kind of mail needed something special. The helper got nine parameters. A change for reminders switched off the retry for password mails, and students could not log in on exam day.
Fix: Go backwards: copy the helper into its three callers, delete the branches each one does not need, and look again. Only the call to the mail provider was truly shared, so only that part became common code.
Story: On 22 March 2016 the author of `left-pad`, a tiny package that adds characters to the left of a text, removed it from npm together with 272 other packages. Hundreds of builds per minute began to fail, and the disruption lasted 2.5 hours. Reuse is also a dependency, even for a few lines. | https://blog.npmjs.org/post/141577284765/kik-left-pad-and-npm
```

@@lesson Creational patterns: factory, builder, singleton, prototype
A **design pattern** is a named answer to a problem that comes back often. The names come mostly from the book *Design Patterns* (1994) by four authors, called the Gang of Four. Creational patterns answer one question: who creates the object, and how?

## Simple factory and factory method
**Problem:** the code needs "some parser", and the choice depends on the file. You do not want `new CsvParser()` all over the code.

A **simple factory** is one function that chooses. It is not in the original book, but it is what most people mean by "factory", and often it is enough:

```java
import java.util.Arrays;
import java.util.List;

interface Parser { List<String> parse(String text); }

final class CsvParser implements Parser {                  // small on purpose: no quoted commas
    public List<String> parse(String text) { return Arrays.asList(text.split("[,\n]")); }
}
final class LineParser implements Parser {
    public List<String> parse(String text) { return text.lines().toList(); }
}

final class Parsers {
    static Parser forFile(String name) {
        if (name.endsWith(".csv")) return new CsvParser();
        if (name.endsWith(".txt")) return new LineParser();
        throw new IllegalArgumentException("no parser for " + name);
    }
}

class ParserDemo {
    public static void main(String[] args) {
        System.out.println(Parsers.forFile("a.csv").parse("a,1\nb,2"));   // -> [a, 1, b, 2]
        System.out.println(Parsers.forFile("a.txt").parse("a,1\nb,2"));   // -> [a,1, b,2]
    }
}
```

The **factory method** pattern leaves the choice to a subclass. The parent has the full process and one method for "make the part":

```js
class Importer {                                  // knows the process
  run(text) { return this.createParser().parse(text).length + ' rows saved'; }
  createParser() { throw new Error('subclass must create a parser'); }
}
class CsvImporter extends Importer {
  createParser() { return { parse: t => t.split('\n').map(r => r.split(',')) }; }
}
class JsonImporter extends Importer {
  createParser() { return { parse: t => JSON.parse(t) }; }
}
console.log(new CsvImporter().run('a,1\nb,2')); // -> 2 rows saved
console.log(new JsonImporter().run('[1,2,3]')); // -> 3 rows saved
```

**In Java:** `Calendar.getInstance()` is a static factory. It returns some kind of calendar for your time zone and locale. A static factory has a name, may return a subtype, and may reuse an object. A constructor can do none of these.

## Abstract factory
**Problem:** you need a **family** of objects that must match. In production your app uses cloud storage *and* a cloud queue. On a laptop it uses a folder *and* a list in memory. A mix would be a bug.

```graph
node App 1 0
node Infra 1 1
node CloudInfra 0 2
node LocalInfra 2 2
node S3Files + SqsQueue 0 3
node DiskFiles + ListQueue 2 3
App -> Infra: files(), queue()
CloudInfra --> Infra
LocalInfra --> Infra
CloudInfra -> S3Files + SqsQueue: creates
LocalInfra -> DiskFiles + ListQueue: creates
```

Factory method makes **one** product. Abstract factory makes several that belong together. A new family is easy. A new product, such as `cache()`, changes every factory.

## Builder
**Problem:** many parameters, most of them optional. `new Trip("PNQ", "BOM", null, 2, true, null)` is unreadable, and two texts are easily swapped.

```java
final class Trip {
    private final String from, to;
    private final int seats;
    private final boolean refundable;

    private Trip(Builder b) {
        from = b.from; to = b.to; seats = b.seats; refundable = b.refundable;
    }
    static Builder from(String from) { return new Builder(from); }
    @Override public String toString() {
        return from + "-" + to + " x" + seats + (refundable ? " refundable" : "");
    }

    static final class Builder {
        private final String from;
        private String to;
        private int seats = 1;                        // defaults in one place
        private boolean refundable;

        private Builder(String from) { this.from = from; }
        Builder to(String to)      { this.to = to; return this; }
        Builder seats(int n)       { this.seats = n; return this; }
        Builder refundable()       { this.refundable = true; return this; }
        Trip build() {                                // check rules together
            if (to == null || to.equals(from)) throw new IllegalStateException("bad route");
            if (seats < 1) throw new IllegalStateException("bad seats");
            return new Trip(this);
        }
    }
}

class TripDemo {
    public static void main(String[] args) {
        System.out.println(Trip.from("PNQ").to("BOM").seats(2).build());   // -> PNQ-BOM x2
        try { Trip.from("PNQ").to("PNQ").build(); }
        catch (IllegalStateException e) { System.out.println(e.getMessage()); }   // -> bad route
    }
}
```

The result is **immutable**, and `build()` checks the rules before the object exists. **In Java:** `HttpRequest.newBuilder()`. **Not needed** for three required fields, or in a language with named or default arguments. In JavaScript, one options object does the job.

## Singleton
**Problem:** exactly one instance, reachable from everywhere. This naive version is broken with threads:

```java
class Config {
    static int created = 0;
    private static Config instance;

    private Config() {
        created++;
        try { Thread.sleep(50); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }   // slow start
    }
    static Config get() {
        if (instance == null) instance = new Config();   // two threads can both see null
        return instance;
    }
}

class NaiveDemo {
    public static void main(String[] args) throws InterruptedException {
        Thread a = new Thread(Config::get), b = new Thread(Config::get);
        a.start(); b.start(); a.join(); b.join();
        System.out.println(Config.created);              // usually 2, sometimes 1
    }
}
```

```timeline
unit ms
Thread 1: 0-2 sees null; 2-6 creates Config A
Thread 2: 1-3! sees null; 3-7! creates Config B
```

| Safe version | Note |
|---|---|
| `enum Config { INSTANCE; }` | Shortest. Also safe against reflection and serialization |
| Holder class | Lazy and simple, no lock in your code |
| `static final` field | Fine if early creation is cheap |
| Double-checked locking | Works only with a `volatile` field, since Java 5 |
| `synchronized` method | Correct, but every call takes the lock |

```java
final class Config {
    private Config() {}
    private static class Holder { static final Config INSTANCE = new Config(); }
    static Config get() { return Holder.INSTANCE; }   // created on the first call
}

class HolderDemo {
    public static void main(String[] args) {
        System.out.println(Config.get() == Config.get());   // -> true
    }
}
```

The naive version sleeps 50 ms in its constructor, so that the error is easy to see. In a test run it created two objects.

The JVM initialises a class once and safely, so the holder needs no lock. What `volatile` and "safely" mean exactly is in "Monitors, the Java Memory Model and java.util.concurrent locks" in the topic Java and the JVM.

**Problems:** hidden dependency, shared state between tests, hard to replace, and one per *class loader* (the part of Java that loads classes, and a server can have several), not one per company or cluster. Better: create one object at startup and pass it in. A "singleton" in Spring means one per container and per bean definition, so it is not the same thing. **In Java:** `Runtime.getRuntime()`.

## Prototype
**Problem:** a new object is mostly a copy of an existing one, such as "duplicate this invoice". Copy the prototype and change a little. The trap is a **shallow** copy:

```js
const template = { currency: 'INR', lines: [{ item: 'Hosting', qty: 1 }] };
const shallow = { ...template };
shallow.lines[0].qty = 9;
console.log(template.lines[0].qty); // -> 9

const deep = structuredClone(template);
deep.lines[0].qty = 5;
console.log(template.lines[0].qty); // -> 9
```

The first copy shares the `lines` array, so it damaged the template. The deep copy did not. In Java, prefer a copy constructor or a `copy()` method to `clone()`.

> Likely next question: "Factory or builder?" A factory decides **which** class. A builder collects **how** one object is configured. They can work together.

```real
Where: The settings of a shopping backend. A `Settings` singleton reads the database address, currency and feature switches once, and 200 classes in all parts of the code call `Settings.get()` directly.
Problem: The company opens a second country, and one process must now serve two currencies. There can be only one `Settings`, and nobody sees which classes use it. Tests also fail when they run in another order, because one test changed the currency.
Fix: Load the settings in `main` and pass a small object to the classes that need it, for example `new PriceView(currency)`. Move the callers one by one. The old `get()` stays for a while and is deleted when its last caller is gone.
Story: Many Java programs used double-checked locking to create a singleton without a lock on each call. A group of well-known Java experts published a declaration that this is broken without extra synchronization. Another thread could see an object that was not fully built. With `volatile`, it works since JDK 5. | https://www.cs.umd.edu/~pugh/java/memoryModel/DoubleCheckedLocking.html
```

@@lesson Structural patterns: adapter, decorator, facade, proxy and more
Structural patterns put objects together. Four of them are **wrappers**: an object outside, another inside. They look alike in code. The difference is the reason, so learn the reason.

| Pattern | Interface to the caller | Reason |
|---|---|---|
| Adapter | Different from the inner one | Make something fit |
| Decorator | Same | Add behaviour, can be stacked |
| Proxy | Same | Control access |
| Facade | New and simpler, many parts behind it | Hide complexity |

## Adapter
**Problem:** your app expects `celsius()`, and the new sensor gives Fahrenheit with another method name. You cannot change the vendor's code.

```java
interface Thermometer { double celsius(); }

final class AcmeSensor {                              // vendor class, you cannot change it
    double readF() { return 98.6; }
}

final class AcmeAdapter implements Thermometer {
    private final AcmeSensor sensor;
    AcmeAdapter(AcmeSensor sensor) { this.sensor = sensor; }
    public double celsius() { return (sensor.readF() - 32) * 5 / 9; }
}

class AdapterDemo {
    public static void main(String[] args) {
        Thermometer t = new AcmeAdapter(new AcmeSensor());
        System.out.printf(java.util.Locale.ROOT, "%.1f%n", t.celsius());   // -> 37.0
    }
}
```

A good adapter translates data, units **and errors**, so vendor exceptions do not leak into your code. **In Java:** `InputStreamReader` turns a stream of bytes into characters. **Not needed** if you own both sides. Then change one of them.

## Decorator
**Problem:** you want optional extras in any combination: compress, encrypt, count. Subclasses would need one class per combination.

```js
const plain = { read: () => 'hello' };
const upper = src => ({ read: () => src.read().toUpperCase() });
const quote = src => ({ read: () => `"${src.read()}"` });
const timed = (src, log) => ({ read() { log.push('read'); return src.read(); } });

const log = [];
const source = timed(quote(upper(plain)), log);
console.log(source.read(), log.length); // -> "HELLO" 1
```

```python
from functools import wraps

def upper(read): return lambda: read().upper()
def quote(read): return lambda: f'"{read()}"'

def counted(read):
    @wraps(read)                                 # keeps the name for debugging
    def wrapper():
        wrapper.reads += 1
        return read()
    wrapper.reads = 0
    return wrapper

source = counted(quote(upper(lambda: "hello")))
print(source(), source.reads)                    # -> "HELLO" 1

@counted                                         # the @ sign is the same pattern: greet = counted(greet)
def greet(): return "hi"

greet(); greet()
print(greet.reads, greet.__name__)               # -> 2 greet
```

```java
interface Source { String read(); }

record Plain(String text) implements Source { public String read() { return text; } }
record Upper(Source inner) implements Source { public String read() { return inner.read().toUpperCase(); } }
record Quote(Source inner) implements Source { public String read() { return "\"" + inner.read() + "\""; } }

final class Counted implements Source {
    private final Source inner;
    int reads = 0;
    Counted(Source inner) { this.inner = inner; }
    public String read() { reads++; return inner.read(); }
}

class DecoratorDemo {
    public static void main(String[] args) {
        var source = new Counted(new Quote(new Upper(new Plain("hello"))));
        System.out.println(source.read() + " " + source.reads);   // -> "HELLO" 1
    }
}
```

```flow
caller > timed > quote > upper > plain
```

Each layer has the same `read()`, so layers can be stacked in any order. **Order matters**: compress first and then encrypt, because encrypted data hardly compresses. **In Java:** `new BufferedInputStream(new FileInputStream(f))`. `FilterInputStream` is the base class made for such wrappers. **Too much** when ten layers make each error trace unreadable.

## Proxy
**Problem:** the caller should use an object as usual, but something must happen first: check a right, load it late, use a cache, or call another machine.

```js
class Report {
  static made = 0;
  constructor() { Report.made++; }
  text() { return 'salaries'; }
}

class ReportProxy {                               // same method: text()
  constructor(user) { this.user = user; }
  text() {
    if (this.user.role !== 'hr') throw new Error('forbidden');   // protection
    this.real ??= new Report();                                  // lazy
    return this.real.text();
  }
}
const p = new ReportProxy({ role: 'hr' });
console.log(Report.made); // -> 0
console.log(p.text(), p.text(), Report.made); // -> salaries salaries 1
```

**In Java:** `java.lang.reflect.Proxy` creates such a class at run time, and Spring uses it for things like `@Transactional`. A classic interview trap follows: if a method calls another method of **the same object**, the call does not go through the proxy. So the extra behaviour is skipped.

```seq
Caller -> Proxy: saveAll()
Proxy -> Service: saveAll() in a transaction
note: inside Service: this.save() skips the proxy
Service --> Proxy: done
Proxy --> Caller: commit, done
```

## Facade
**Problem:** to admit a patient, the screen must call beds, insurance, records and billing in the right order. Put that order in one method, `admission.admit(patient)`. Screens become simple, and the parts stay usable for special cases. **Example:** SLF4J calls itself a simple facade for several Java logging frameworks. **Danger:** a facade that takes over all business rules becomes a god class.

## Composite
**Problem:** a thing may contain things of the same kind: folders, menus, product bundles. Give the single item and the group **one** interface, so callers need no `if`:

```js
class Item {
  constructor(name, price) { Object.assign(this, { name, price }); }
  total() { return this.price; }
}
class Bundle {
  constructor(name, parts, off = 0) { Object.assign(this, { name, parts, off }); }
  total() { return this.parts.reduce((s, p) => s + p.total(), 0) - this.off; }
}
const desk = new Bundle('Desk set', [
  new Item('Lamp', 900),
  new Bundle('Writing set', [new Item('Pen', 100), new Item('Pad', 200)], 50),
], 100);
console.log(desk.total()); // -> 1050
```

```tree
Desk set | 900 + 250 - 100 = 1050
  Lamp | 900
  Writing set | 100 + 200 - 50 = 250
    Pen | 100
    Pad | 200
```

Follow-ups: what if a bundle contains itself? Check for a cycle when adding. In a web page, elements inside elements are the same idea.

## Bridge and flyweight
**Bridge:** two things vary **independently**, so split them into two hierarchies joined by a field. Three alarm types and four channels need 12 classes with inheritance, and 3 + 4 = 7 with a bridge. It looks like Strategy, but here both sides grow.

**Flyweight:** very many objects share the same heavy part. In a map with a million trees, all oaks can share one picture. Each tree keeps only its position. The shared part must be **immutable**.

```bars
Inheritance, 3 x 4: 12 classes
Bridge, 3 + 4: 7 classes
```

**In Java:** `Integer.valueOf` always reuses objects from -128 to 127. That is why `==` on two `Integer` objects seems to work for 100 and fails for 1000. Use `equals`.

> Likely next question: "Is a caching wrapper a proxy or a decorator?" Both answers can be defended. Say the reason: it controls access to a slow object, so I call it a proxy. Nobody fails you for the name if the reason is clear.

```real
Where: A travel site that shows flights from five airline systems. Each one has its own field names, time formats and ways to say "sold out". One even returns success with an error text inside.
Problem: Without a border, airline details spread into the search page, the emails and the refund job. When one airline renamed a field, three features failed on the same morning.
Fix: Write one adapter per airline that returns your own `Flight` object and your own error types. Around every adapter, put the same decorators for timeout, retry and metrics. Test each adapter against saved real answers.
Story: React components shared behaviour by wrapping each other, with higher-order components and render props. React's own introduction to Hooks says that typical apps ended up in "wrapper hell", with layer over layer in the developer tools. Hooks let a component reuse stateful logic without changing its place in the tree. | https://legacy.reactjs.org/docs/hooks-intro.html
```

@@lesson Behavioural patterns 1: strategy, observer, command, state
Behavioural patterns are about **who does what, and who tells whom**. These four are the ones you will use most in a design round.

## Strategy
**Problem:** one step can be done in several ways, and the caller or a setting chooses. A map app can prefer the fastest, the cheapest or the greenest route.

```java
import java.util.Comparator;
import java.util.List;

record Route(String id, double minutes, double price) {}

interface RoutePreference { double cost(Route r); }

final class RouteFinder {
    private final RoutePreference preference;
    RouteFinder(RoutePreference preference) { this.preference = preference; }

    Route best(List<Route> routes) {                 // this part never changes
        return routes.stream()
            .min(Comparator.comparingDouble(preference::cost))
            .orElseThrow();
    }
}

class RouteDemo {
    public static void main(String[] args) {
        var routes = List.of(new Route("bus", 50, 30), new Route("cab", 20, 400));
        System.out.println(new RouteFinder(Route::minutes).best(routes).id());                        // -> cab
        System.out.println(new RouteFinder(r -> r.price() + 0.5 * r.minutes()).best(routes).id());    // -> bus
    }
}
```

An interface with one method can be filled by a lambda, so you often need no class at all. In JavaScript, a strategy is simply a function:

```js
const routes = [{ id: 'bus', minutes: 50, price: 30 }, { id: 'cab', minutes: 20, price: 400 }];
const best = (list, cost) => list.reduce((a, b) => (cost(b) < cost(a) ? b : a));
console.log(best(routes, r => r.minutes).id); // -> cab
console.log(best(routes, r => r.price).id); // -> bus
```

**In Java:** a `Comparator` given to `sort`. **Not needed** when there is one algorithm and nobody asks for another.

## Observer
**Problem:** when one thing changes, several others must react, and the list of them changes. The subject should not know them.

```js
class Match {
  listeners = new Set();
  onScore(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  score(runs) {
    for (const fn of [...this.listeners]) {          // copy: safe if one unsubscribes
      try { fn(runs); } catch (e) { console.log('listener failed:', e.message); }
    }
  }
}
const match = new Match();
const stop = match.onScore(r => console.log('board', r));
match.onScore(() => { throw new Error('no network'); });
match.onScore(r => console.log('app', r));
match.score(4); // -> board 4
// -> listener failed: no network
// -> app 4
stop();
match.score(6); // -> listener failed: no network
// -> app 6
```

```python
class Match:
    def __init__(self): self._listeners = []

    def on_score(self, fn):
        self._listeners.append(fn)
        return lambda: fn in self._listeners and self._listeners.remove(fn)   # the caller keeps this to unsubscribe

    def score(self, runs):
        for fn in list(self._listeners):               # copy: safe if one unsubscribes
            try: fn(runs)
            except Exception as e: print("listener failed:", e)

def broken(runs): raise ConnectionError("no network")

match = Match()
stop = match.on_score(lambda r: print("board", r))
match.on_score(broken)
match.on_score(lambda r: print("app", r))
match.score(4)   # -> board 4
# -> listener failed: no network
# -> app 4
stop()
match.score(6)   # -> listener failed: no network
# -> app 6
```

```java
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.IntConsumer;

class Match {
    private final List<IntConsumer> listeners = new CopyOnWriteArrayList<>();   // safe to change while looping

    Runnable onScore(IntConsumer fn) {
        listeners.add(fn);
        return () -> listeners.remove(fn);               // the caller keeps this to unsubscribe
    }
    void score(int runs) {
        for (IntConsumer fn : listeners) {
            try { fn.accept(runs); }
            catch (RuntimeException e) { System.out.println("listener failed: " + e.getMessage()); }
        }
    }
}

class ObserverDemo {
    public static void main(String[] args) {
        var match = new Match();
        Runnable stop = match.onScore(r -> System.out.println("board " + r));
        match.onScore(r -> { throw new IllegalStateException("no network"); });
        match.onScore(r -> System.out.println("app " + r));
        match.score(4);   // -> board 4
        // -> listener failed: no network
        // -> app 4
        stop.run();
        match.score(6);   // -> listener failed: no network
        // -> app 6
    }
}
```

```graph
node Match 0 1
node Scoreboard 2 0
node Mobile app 2 1
node Statistics 2 2
Match -> Scoreboard: score(4)
Match -> Mobile app: score(4)
Match -> Statistics: score(4)
```

Four follow-ups come almost every time:
- **Memory leak**: the subject holds the listener. If a closed screen never unsubscribes, it stays in memory. That is why `onScore` returns a stop function.
- **One listener fails**: catch per listener, as above.
- **A slow listener**: calls are synchronous, so it blocks the others. Give slow work to a queue.
- **Order**: do not depend on it.

Java's old `Observable` class is deprecated since Java 9. Its documentation says the order of notifications is unspecified and the model is quite limited. Write a small listener interface instead. **Observer or publish/subscribe?** In observer, the subject holds its listeners, in one process. In pub/sub, a broker stands between, so the sides do not know each other.

## Command
**Problem:** you want to treat an action as an object: put it in a queue, log it, repeat it, or undo it.

```js
class Editor { text = ''; }

class Insert {
  constructor(editor, at, str) { Object.assign(this, { editor, at, str }); }
  run() {
    const t = this.editor.text;
    this.editor.text = t.slice(0, this.at) + this.str + t.slice(this.at);
  }
  undo() {
    const t = this.editor.text;
    this.editor.text = t.slice(0, this.at) + t.slice(this.at + this.str.length);
  }
}

class History {
  done = []; undone = [];
  run(cmd) { cmd.run(); this.done.push(cmd); this.undone = []; }   // new action clears redo
  undo() { const c = this.done.pop(); if (c) { c.undo(); this.undone.push(c); } }
  redo() { const c = this.undone.pop(); if (c) { c.run(); this.done.push(c); } }
}
const ed = new Editor(), h = new History();
h.run(new Insert(ed, 0, 'Hello'));
h.run(new Insert(ed, 5, ' world'));
h.undo();
console.log(ed.text); // -> Hello
h.redo();
console.log(ed.text); // -> Hello world
```

```python
from dataclasses import dataclass

class Editor:
    text = ""

@dataclass(frozen=True)
class Insert:
    editor: Editor
    at: int
    s: str
    def run(self):
        t = self.editor.text
        self.editor.text = t[:self.at] + self.s + t[self.at:]
    def undo(self):
        t = self.editor.text
        self.editor.text = t[:self.at] + t[self.at + len(self.s):]

class History:
    def __init__(self): self.done, self.undone = [], []
    def run(self, cmd):
        cmd.run()
        self.done.append(cmd)
        self.undone.clear()                      # new action clears redo
    def undo(self):
        if self.done:
            self.done[-1].undo()
            self.undone.append(self.done.pop())
    def redo(self):
        if self.undone:
            self.undone[-1].run()
            self.done.append(self.undone.pop())

ed, h = Editor(), History()
h.run(Insert(ed, 0, "Hello"))
h.run(Insert(ed, 5, " world"))
h.undo()
print(ed.text)                                   # -> Hello
h.redo()
print(ed.text)                                   # -> Hello world
```

```java
import java.util.ArrayDeque;
import java.util.Deque;

interface Command { void run(); void undo(); }

final class Editor { final StringBuilder text = new StringBuilder(); }

record Insert(Editor editor, int at, String str) implements Command {
    public void run()  { editor.text.insert(at, str); }
    public void undo() { editor.text.delete(at, at + str.length()); }
}

final class History {
    private final Deque<Command> done = new ArrayDeque<>(), undone = new ArrayDeque<>();

    void run(Command c) { c.run(); done.push(c); undone.clear(); }        // new action clears redo
    void undo() { if (!done.isEmpty())   { var c = done.pop();   c.undo(); undone.push(c); } }
    void redo() { if (!undone.isEmpty()) { var c = undone.pop(); c.run();  done.push(c); } }
}

class EditorDemo {
    public static void main(String[] args) {
        var ed = new Editor();
        var h = new History();
        h.run(new Insert(ed, 0, "Hello"));
        h.run(new Insert(ed, 5, " world"));
        h.undo();
        System.out.println(ed.text);    // -> Hello
        h.redo();
        System.out.println(ed.text);    // -> Hello world
    }
}
```

```cells
After two inserts, done: Hello, *world
After undo, done: *Hello
After undo, undone: *world
```

**In Java:** a `Runnable` given to an `Executor`. The documentation says this separates submitting a task from how it is run. **Limits:** some actions cannot be undone, such as a sent mail. Then you need a new, opposite action. Also cap the history, or memory grows. **Not needed** for a button that only calls one method.

## State
**Problem:** the same method must behave differently in each phase, and every method starts with `if (status == ...)`. A leave request is a small example:

```graph
node Draft 0 0
node Submitted 1 0
node Approved 2 0
node Rejected 1 1 bad
Draft -> Submitted: submit
Submitted -> Approved: approve
Submitted -> Rejected: reject
Rejected -> Draft: edit
```

In the state pattern, each phase is an object that knows its allowed actions and what comes next:

```js
const no = name => () => { throw new Error('not allowed in ' + name); };
const state = (name, moves) =>
  ({ name, submit: no(name), approve: no(name), reject: no(name), edit: no(name), ...moves });

const Draft     = state('Draft',     { submit: () => Submitted });
const Submitted = state('Submitted', { approve: () => Approved, reject: () => Rejected });
const Approved  = state('Approved',  {});
const Rejected  = state('Rejected',  { edit: () => Draft });

class LeaveRequest {
  state = Draft;
  do(action) { this.state = this.state[action](); return this.state.name; }
}
const r = new LeaveRequest();
console.log(r.do('submit'), r.do('reject'), r.do('edit')); // -> Submitted Rejected Draft
try { r.do('approve'); } catch (e) { console.log(e.message); } // -> not allowed in Draft
```

```python
class State:                                     # forbidden is the default
    def _no(self, action): raise ValueError(f"{action} not allowed in {type(self).__name__}")
    def submit(self):  return self._no("submit")
    def approve(self): return self._no("approve")
    def reject(self):  return self._no("reject")
    def edit(self):    return self._no("edit")

class Draft(State):
    def submit(self): return Submitted()
class Submitted(State):
    def approve(self): return Approved()
    def reject(self):  return Rejected()
class Approved(State): pass
class Rejected(State):
    def edit(self): return Draft()

s = Draft().submit().reject().edit()
print(type(s).__name__)                          # -> Draft
try: s.approve()
except ValueError as e: print(e)                 # -> approve not allowed in Draft
```

```java
interface State {                                    // forbidden is the default
    private State no(String action) { throw new IllegalStateException(action + " not allowed in " + this); }
    default State submit()  { return no("submit"); }
    default State approve() { return no("approve"); }
    default State reject()  { return no("reject"); }
    default State edit()    { return no("edit"); }
}

enum Leave implements State {
    DRAFT     { @Override public State submit()  { return SUBMITTED; } },
    SUBMITTED { @Override public State approve() { return APPROVED; }
                @Override public State reject()  { return REJECTED; } },
    APPROVED,
    REJECTED  { @Override public State edit()    { return DRAFT; } }
}

class LeaveDemo {
    public static void main(String[] args) {
        State s = Leave.DRAFT;
        s = s.submit().reject().edit();
        System.out.println(s);                       // -> DRAFT
        try { s.approve(); }
        catch (IllegalStateException e) { System.out.println(e.getMessage()); }   // -> approve not allowed in DRAFT
    }
}
```

The Java version uses an enum with a body per value, so each state exists once and no new objects are needed. Python and Java print the action in the message too.

Forbidden is the **default**. A forgotten case gives a clear error instead of an approved draft.

Try it with an online order. Press `ship()` before `pay()`:

```viz states
```

You have three sizes to choose from. Two or three states: an enum and an `if`. Many states but simple steps: a table of allowed moves. States with really **different behaviour**, such as prices, timers or messages: the state pattern with classes. Say this in the interview, because using classes for everything looks learned by heart.

> Likely next question: "Strategy and state have the same diagram. What is different?" With strategy, somebody outside chooses, and the strategies do not know each other. With state, the object changes itself, and each state knows which one may follow.

```real
Where: The live score page of a sports app. One ball updates the score, the commentary, the statistics and the push messages. New widgets are added before every tournament.
Problem: The page became slower during a long match, and the phone got hot. Each time a user opened and closed the statistics tab, one more listener was registered and never removed. After an hour, one ball ran 40 updates.
Fix: Every subscription returns an `unsubscribe` function, and the screen calls it when it closes. In development, print a warning when one subject has more than ten listeners. A test opens and closes the tab 50 times and counts them.
Story: Stripe wrote how its payment API grew from cards to many methods. Developers had to follow two state machines at once, one on the client and one on the server. After a three-month redesign, one object, the PaymentIntent, tracks the payment with named states such as `requires_action` and `processing`. | https://stripe.com/blog/payment-api-design
```

@@lesson Behavioural patterns 2: template method, chain, iterator and others
These patterns appear more often in frameworks than in your own classes. You will meet all of them as a **user**, so learn to recognise them.

## Template method
**Problem:** several jobs have the same steps in the same order, and only some steps differ. The parent fixes the order. Children fill the gaps.

```java
import java.util.List;
import java.util.stream.Collectors;

abstract class DataExport {
    public final String run(List<String> rows) {     // final: order is fixed
        String body = rows.stream().map(this::line).collect(Collectors.joining("\n"));
        return header() + body + footer();
    }
    protected abstract String line(String row);      // must be filled
    protected String header() { return ""; }         // hook: may be filled
    protected String footer() { return ""; }
}

class HtmlExport extends DataExport {
    protected String line(String row) { return "<li>" + row + "</li>"; }
    protected String header() { return "<ul>"; }
    protected String footer() { return "</ul>"; }
}

class ExportDemo {
    public static void main(String[] args) {
        System.out.println(new HtmlExport().run(List.of("tea", "milk")));   // -> <ul><li>tea</li>
        // -> <li>milk</li></ul>
    }
}
```

**In Java:** `AbstractList` is a skeleton. You write `get` and `size`, and it supplies the rest, such as `indexOf` and iteration. Test frameworks work the same way: set up, test, clean up.

Template method uses inheritance and is fixed when you write the class. Strategy uses composition and can change while the program runs. **Avoid it** when subclasses need different step orders. Many hooks are a sign that strategies would be simpler.

## Chain of responsibility
**Problem:** a request passes several checks or handlers. Each one may handle it, stop it, or pass it on. The sender knows only the first.

```js
const chain = (...steps) => req => {
  const go = i => (i < steps.length ? steps[i](req, () => go(i + 1)) : 'no handler');
  return go(0);
};
const auth  = (req, next) => (req.user ? next() : '401 log in');
const limit = (req, next) => (req.count > 100 ? '429 slow down' : next());
const page  = () => '200 hello';

const app = chain(auth, limit, page);
console.log(app({ count: 5 })); // -> 401 log in
console.log(app({ user: 'Asha', count: 500 })); // -> 429 slow down
console.log(app({ user: 'Asha', count: 5 })); // -> 200 hello
```

```flow
request > auth > limit > page
```

**In libraries:** Express describes an app as a series of middleware function calls. Each one ends the request or calls `next()`. If it does neither, the request hangs. **Risks:** the order carries meaning, a handler can be missing without an error, and security depends on nobody jumping over a step.

Chain and decorator look alike in code. A decorator normally always calls the inner object and adds something. A handler in a chain may stop, and that is normal.

## Iterator
**Problem:** go through a collection without knowing how it is stored. This also works for data that does not fit into memory:

```js
const pages = [['a', 'b'], ['c'], []];               // imagine network calls
let calls = 0;
function* allUsers() {
  for (let n = 0; ; n++) {
    calls++;
    if (pages[n].length === 0) return;
    yield* pages[n];
  }
}
for (const u of allUsers()) if (u === 'b') break;
console.log(calls); // -> 1
console.log([...allUsers()].join('')); // -> abc
```

The caller sees a simple loop. Pages are loaded only when needed, so the first loop made one call. **In Java:** `Iterable` and `Iterator` stand behind the `for (x : list)` loop. **In JavaScript:** the `Symbol.iterator` protocol. **Trap:** removing from a Java `ArrayList` inside such a loop usually throws `ConcurrentModificationException`. Use `removeIf` or the iterator's own `remove`.

## Mediator
**Problem:** many objects talk to each other, so each knows all the others. With 5 parts there are up to 10 pairs. A mediator sits in the middle, so there are 5 links.

```graph
node Date field 0 0
node Seat field 0 2
node BookingForm 1 1
node Price label 2 0
node Pay button 2 2
Date field -> BookingForm: changed
Seat field -> BookingForm: changed
BookingForm -> Price label: show 840
BookingForm -> Pay button: enable
```

The date field does not know that a pay button exists. The rule "enable only if date and seat are chosen" lives in one place. Air traffic control is the usual comparison: pilots talk to the tower, not to each other. **Risk:** the mediator grows into a god class.

## Memento
**Problem:** save the state of an object and restore it later, without showing its private parts to others.

```js
class Drawing {
  #shapes = [];
  add(s) { this.#shapes = [...this.#shapes, s]; }     // new array, never changed
  save() { const kept = this.#shapes; return { restore: () => { this.#shapes = kept; } }; }
  toString() { return this.#shapes.join('+'); }
}
const d = new Drawing();
d.add('circle');
const point = d.save();
d.add('line'); d.add('text');
point.restore();
console.log(String(d)); // -> circle
```

The outside holds `point`, but cannot look into it. **Command or memento for undo?** Command stores the *change*, which is small, but you must write the reverse step. Memento stores the *state*, which is simple and safe, but may use much memory. Many tools combine both: a snapshot now and then, and commands in between.

## Visitor, in short
**Problem:** a fixed set of types, and new operations keep coming: print it, check it, count it. Instead of one more method in every class, each operation is one visitor with a method per type.

```java
interface Shape { <R> R accept(ShapeVisitor<R> v); }
interface ShapeVisitor<R> { R circle(Circle c); R box(Box b); }

record Circle(double r) implements Shape {
    public <R> R accept(ShapeVisitor<R> v) { return v.circle(this); }
}
record Box(double w, double h) implements Shape {
    public <R> R accept(ShapeVisitor<R> v) { return v.box(this); }
}

class Area implements ShapeVisitor<Double> {               // one operation, one class
    public Double circle(Circle c) { return Math.PI * c.r() * c.r(); }
    public Double box(Box b)       { return b.w() * b.h(); }
}

class VisitorDemo {
    public static void main(String[] args) {
        Shape s = new Box(2, 3);
        System.out.println(s.accept(new Area()));          // -> 6.0
    }
}
```

A new operation is one new class. A new shape changes every visitor. That is the reverse of normal classes. **In libraries:** `Files.walkFileTree` takes a `FileVisitor`, and an ESLint rule returns methods that ESLint calls while it visits the syntax tree. In new Java code, a `sealed` interface with a pattern-matching `switch` often replaces it.

## How to remember them
| Pattern | One sentence |
|---|---|
| Template method | The parent owns the order, children fill steps |
| Chain of responsibility | Handle it, stop it, or pass it on |
| Iterator | Next item, please, however it is stored |
| Mediator | Everybody talks to the middle |
| Memento | A sealed snapshot to go back to |
| Visitor | New operations on fixed types |

> Likely next question: "Where have you used a chain?" Any web framework with middleware or filters is an honest answer. Say one thing about the order, for example why the login check stands before the rate limit per user.

```real
Where: The backend of a school portal, built with middleware: request ID, login check, role check, then the handler that shows a student's marks to the parents.
Problem: A developer added a new route **above** the login check while testing, and it stayed there. The page worked in every test, because all testers were logged in. For a week anyone with the link could read marks.
Fix: Protect by default: one router with the checks already inside, and a short, visible list of public routes. An automatic test calls **every** route without a login and expects 401. The handler checks again that this parent may see this student.
Story: Next.js used an internal header, `x-middleware-subrequest`, to stop middleware from calling itself forever. In CVE-2025-29927, published on 21 March 2025, an outside caller could send that header and skip the middleware, with any login check in it. Vercel's review advises against middleware as the only protection of a route. | https://vercel.com/blog/postmortem-on-next-js-middleware-bypass
```

@@lesson Choosing a pattern, lookalikes and refactoring a bad class
Knowing 23 names does not help if you cannot choose. Start from the **pain**, not from the catalogue.

## From the pain to the pattern
| You notice | Think of | First ask |
|---|---|---|
| Same `switch` on a type in many methods | Strategy, or a subclass per type | Is there really more than one `switch`? |
| `if (status == ...)` in every method | State, or a table of moves | Is behaviour different, or only the allowed moves? |
| `new` of outside services in business code | Inject an interface | Do I need a fake in tests? |
| A constructor with eight parameters | Builder, or a small value object | Does the class do too much? |
| Vendor names all over the code | Adapter | Can the vendor change? |
| Optional extras in any mix | Decorator | More than two extras? |
| One event, a growing list of reactions | Observer, or a queue | May the reactions be late? |
| Undo, queue, retry of actions | Command | Can the action be reversed? |
| A group and a single item treated alike | Composite | Is it a real tree? |
| Five calls in a fixed order, copied | Facade | Is it the same order everywhere? |

## Lookalikes
**Strategy, state, template method.** Who chooses? Outside: strategy. The object itself, as its life goes on: state. The subclass, when it is written: template method.

**Adapter, decorator, proxy, facade.** Adapter changes the interface. Decorator keeps it and adds. Proxy keeps it and controls. Facade gives a new, simple one for many objects.

```graph
node Same interface? 1 0
node Adds or controls? 0 1
node One or many inside? 2 1
node Decorator 0 2
node Proxy 1 2
node Adapter 2 2
node Facade 3 2
Same interface? -> Adds or controls?: yes
Same interface? -> One or many inside?: no
Adds or controls? -> Decorator: adds
Adds or controls? -> Proxy: controls
One or many inside? -> Adapter: one
One or many inside? -> Facade: many
```

**Factory or builder.** Factory: which class? One call. Builder: which options? Several calls, then `build()`.

**Observer or mediator.** Observer: one speaks, many listen. Mediator: many speak to one in the middle, which decides.

**Bridge or strategy.** Strategy swaps one step. Bridge separates two whole hierarchies from the start.

## Anti-patterns
- **God class**: `OrderManager` with 60 methods. Everything changes it.
- **Anemic model**: classes with only getters and setters, and all rules in services. For simple create-read-update screens it is acceptable. For real rules it means nobody protects the invariants.
- **Singleton everywhere**: global variables with a nicer name.
- **Pattern fever**: `AbstractHandlerFactoryProvider` for one handler.
- **Magic container**: a `Map<String, Object>` passed through ten methods.
- **Copy and paste** with small differences, where one copy gets the bug fix.

## Refactoring a bad class, step by step
**Refactoring** means changing the structure without changing the behaviour. Interviewers like this task: "Here is a class. Improve it."

```js
class SubscriptionManager {
  renew(u, plan, mailer) {
    let p;
    if (plan === 'basic') p = 10000;
    else if (plan === 'pro') p = 25000;
    else if (plan === 'team') p = 20000 * u.seats;
    if (u.years > 2) p = p * 0.9;
    if (u.country === 'IN') p = p * 1.18;
    mailer.send(u.email, 'You pay ' + Math.round(p));
    return Math.round(p);
  }
}
```

First say what is wrong: price, discount, tax and mail are in one method. An unknown plan gives `NaN` instead of an error. Then go in small steps:

1. **Pin the behaviour.** Write tests for what the code does *now*, even if it is odd. They are called characterization tests.
2. **Extract** each part into a function with a good name. Run the tests.
3. **Replace the type chain** with one entry per plan.
4. **Pull the outside world to the edge.** The calculation becomes pure, and the mail goes elsewhere.
5. **Only now change behaviour**, such as the error for an unknown plan, in its own commit.

```js
const PLANS = { basic: () => 10000, pro: () => 25000, team: u => 20000 * u.seats };
const loyalty = (price, u) => (u.years > 2 ? price * 0.9 : price);
const tax     = (price, u) => (u.country === 'IN' ? price * 1.18 : price);

function renewalPrice(u, plan) {                      // pure: easy to test
  const base = PLANS[plan];
  if (!base) throw new Error('unknown plan: ' + plan);
  return Math.round(tax(loyalty(base(u), u), u));
}
class RenewalService {
  constructor(mailer) { this.mailer = mailer; }
  renew(u, plan) {
    const price = renewalPrice(u, plan);
    this.mailer.send(u.email, 'You pay ' + price);
    return price;
  }
}

const mails = [];
const service = new RenewalService({ send: (to, text) => mails.push(text) });
const asha = { email: 'a@example.com', years: 3, seats: 2, country: 'IN' };
console.log(service.renew(asha, 'team'), mails[0]); // -> 42480 You pay 42480
console.log(renewalPrice({ years: 0, country: 'FR' }, 'pro')); // -> 25000
```

Check by hand: 20,000 x 2 = 40,000, minus 10% is 36,000, plus 18% is 42,480 paise.

Notice what is **not** there: no abstract factory, no class per plan. A map of three functions is a strategy in its smallest form. If plans get trial periods and invoices, a class for each plan may pay off. Prices also stay in whole paise and are rounded once, at the end.

> Likely next question: "How do you refactor code without tests?" Record real inputs and outputs first and compare after each step. Change one thing at a time, and never mix a refactoring with a new feature in one commit.

```real
Where: A ten-year-old fare calculator in a bus booking company. It has 1,500 lines, no tests, and it earns all the money. Nobody who wrote it still works there.
Problem: A brave rewrite went live in one step. Fares were right in all the cases the team knew, but a forgotten rule for children under five on night buses was lost. Support found it from angry calls.
Fix: Let the old and the new code run side by side. Customers get the old result, and differences are only recorded. Study each difference: is it a bug in the new code or in the old? Switch when a full week shows none.
Story: GitHub had to replace the permissions code that controls access to repositories, teams and organizations. It built Scientist, a library that runs the old and the new code, compares results and times, records mismatches, and always returns the old result to the caller. | https://github.blog/developer-skills/application-development/scientist/
```

@@lesson Two full design rounds: elevator and food delivery order
Both are common tasks with a clear trap. Try each one alone for 20 minutes first.

## Round 1: elevator system
**Ask first.** How many lifts and floors? (3 lifts, 20 floors.) Up and down buttons on each floor? (Yes.) Is there a weight limit? (Later.) Out of scope: motor control and door safety, which belong to certified hardware.

There are two kinds of request. A **hall call** has a floor and a direction. A **car call** is a button inside and has only a floor.

```graph
node Hall button 0 0 user
node Dispatcher 1 0
node CostRule 2 0
node Car button 0 1 user
node Elevator 1 1
node Door + Motor 2 1
Hall button -> Dispatcher: floor, direction
Dispatcher -> CostRule: compare lifts
Dispatcher -> Elevator: assign
Car button -> Elevator: floor
Elevator -> Door + Motor: move, open
```

`Dispatcher` chooses **which** lift. `Elevator` decides **where next**. Keep them apart, because they change for different reasons. `CostRule` is a strategy.

**The rule for moving** is called LOOK: go on in one direction while there are calls ahead, then turn. It is fairer than "nearest first", which can leave floor 20 waiting forever.

```js
class Elevator {
  constructor(id, floor = 0) {
    Object.assign(this, { id, floor, dir: 0, car: new Set(),
                          hall: { 1: new Set(), [-1]: new Set() } });
  }
  calls() { return [...this.car, ...this.hall[1], ...this.hall[-1]]; }
  ahead(d) { return this.calls().some(f => (f - this.floor) * d > 0); }
  step() {                                         // one tick of the clock
    if (!this.calls().length) { this.dir = 0; return 'idle'; }
    if (!this.dir) this.dir = this.ahead(1) ? 1 : -1;
    const useful = d => this.ahead(d) || this.hall[d].has(this.floor);
    if (!useful(this.dir) && useful(-this.dir)) this.dir = -this.dir;   // turn
    const inside = this.car.delete(this.floor);
    const outside = this.hall[this.dir].delete(this.floor);
    if (inside || outside) return 'open ' + this.floor;
    this.floor += this.dir;
    return 'pass';
  }
}

class Dispatcher {
  constructor(lifts, cost) { this.lifts = lifts; this.cost = cost; }
  call(floor, dir) {
    const lift = this.lifts.reduce((a, b) =>
      (this.cost(b, floor, dir) < this.cost(a, floor, dir) ? b : a));
    lift.hall[dir].add(floor);
    return lift.id;
  }
}
const nearest = (lift, floor, dir) => {
  const gap = Math.abs(floor - lift.floor);
  const onTheWay = !lift.dir || (lift.dir === dir && (floor - lift.floor) * dir >= 0);
  return onTheWay ? gap : gap + 20;                // penalty: it must come back
};

const a = new Elevator('A', 0), b = new Elevator('B', 9);
const d = new Dispatcher([a, b], nearest);
a.car.add(6);
a.step();                                          // A starts moving up
console.log(d.call(3, 1), d.call(4, -1)); // -> A B
a.hall[-1].add(5);                                 // someone at 5 wants to go down
const stops = [];
for (let i = 0; i < 20; i++) { const s = a.step(); if (s.startsWith('open')) stops.push(s); }
console.log(stops.join(', ')); // -> open 3, open 6, open 5
```

```python
class Elevator:
    def __init__(self, id, floor=0):
        self.id, self.floor, self.dir = id, floor, 0
        self.car, self.hall = set(), {1: set(), -1: set()}

    def _ahead(self, d):
        return any((f - self.floor) * d > 0 for f in self.car | self.hall[1] | self.hall[-1])

    def _useful(self, d): return self._ahead(d) or self.floor in self.hall[d]

    def step(self):                                        # one tick of the clock
        if not (self.car or self.hall[1] or self.hall[-1]):
            self.dir = 0
            return "idle"
        if self.dir == 0: self.dir = 1 if self._ahead(1) else -1
        if not self._useful(self.dir) and self._useful(-self.dir): self.dir = -self.dir   # turn
        here = self.floor in self.car or self.floor in self.hall[self.dir]
        self.car.discard(self.floor)
        self.hall[self.dir].discard(self.floor)
        if here: return f"open {self.floor}"
        self.floor += self.dir
        return "pass"

class Dispatcher:
    def __init__(self, lifts, cost): self.lifts, self.cost = lifts, cost
    def call(self, floor, d):
        lift = min(self.lifts, key=lambda l: self.cost(l, floor, d))
        lift.hall[d].add(floor)
        return lift.id

def nearest(lift, floor, d):
    gap = abs(floor - lift.floor)
    on_the_way = lift.dir == 0 or (lift.dir == d and (floor - lift.floor) * d >= 0)
    return gap if on_the_way else gap + 20                 # penalty: it must come back

a, b = Elevator("A", 0), Elevator("B", 9)
desk = Dispatcher([a, b], nearest)
a.car.add(6)
a.step()                                                   # A starts moving up
print(desk.call(3, 1), desk.call(4, -1))                   # -> A B
a.hall[-1].add(5)                                          # someone at 5 wants to go down
print([s for s in (a.step() for _ in range(20)) if s.startswith("open")])
# -> ['open 3', 'open 6', 'open 5']
```

```java
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.TreeSet;

enum Dir {
    UP(1), DOWN(-1);
    final int sign;
    Dir(int sign) { this.sign = sign; }
    Dir other() { return this == UP ? DOWN : UP; }
}

final class Elevator {
    final String id;
    int floor;
    Dir dir;                                                   // null: standing still
    final TreeSet<Integer> car = new TreeSet<>(), up = new TreeSet<>(), down = new TreeSet<>();

    Elevator(String id, int floor) { this.id = id; this.floor = floor; }

    TreeSet<Integer> hall(Dir d) { return d == Dir.UP ? up : down; }

    private boolean ahead(Dir d) {                             // sorted sets answer this in O(log n)
        for (var calls : List.of(car, up, down))
            if ((d == Dir.UP ? calls.higher(floor) : calls.lower(floor)) != null) return true;
        return false;
    }
    private boolean useful(Dir d) { return ahead(d) || hall(d).contains(floor); }

    String step() {                                            // one tick of the clock
        if (car.isEmpty() && up.isEmpty() && down.isEmpty()) { dir = null; return "idle"; }
        if (dir == null) dir = ahead(Dir.UP) ? Dir.UP : Dir.DOWN;
        if (!useful(dir) && useful(dir.other())) dir = dir.other();        // turn
        boolean inside = car.remove(floor), outside = hall(dir).remove(floor);
        if (inside || outside) return "open " + floor;
        floor += dir.sign;
        return "pass";
    }
}

interface CostRule { int cost(Elevator lift, int floor, Dir d); }

final class Dispatcher {
    private final List<Elevator> lifts;
    private final CostRule rule;
    Dispatcher(List<Elevator> lifts, CostRule rule) { this.lifts = lifts; this.rule = rule; }

    String call(int floor, Dir d) {
        Elevator lift = lifts.stream().min(Comparator.comparingInt(l -> rule.cost(l, floor, d))).orElseThrow();
        lift.hall(d).add(floor);
        return lift.id;
    }
}

class ElevatorDemo {
    static int nearest(Elevator lift, int floor, Dir d) {
        int gap = Math.abs(floor - lift.floor);
        boolean onTheWay = lift.dir == null || (lift.dir == d && (floor - lift.floor) * d.sign >= 0);
        return onTheWay ? gap : gap + 20;                      // penalty: it must come back
    }
    public static void main(String[] args) {
        var a = new Elevator("A", 0);
        var b = new Elevator("B", 9);
        var desk = new Dispatcher(List.of(a, b), ElevatorDemo::nearest);
        a.car.add(6);
        a.step();                                              // A starts moving up
        System.out.println(desk.call(3, Dir.UP) + " " + desk.call(4, Dir.DOWN));   // -> A B
        a.down.add(5);                                         // someone at 5 wants to go down
        List<String> stops = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            String s = a.step();
            if (s.startsWith("open")) stops.add(s);
        }
        System.out.println(stops);                             // -> [open 3, open 6, open 5]
    }
}
```

Lift A passes floor 5 on the way **up**, because that person wants to go down. It serves 6 first, turns, and stops at 5. This detail separates a good answer from an average one.

```cells
Lift A visits: 0, 1, 2, *3, 4, 5, *6, *5
```

**Follow-ups**
- **Threads:** give each lift its own queue and one thread that owns its state. Buttons only add messages. That is easier than locks on every set.
- **A lift breaks:** mark it out of service and send its *hall* calls back to the dispatcher. Car calls are lost, people inside need help.
- **Fire mode:** a new state in which the lift ignores calls and goes to the exit floor.
- **Full lift:** the weight sensor makes it skip hall calls, but not car calls.
- **Morning rush:** another `CostRule`, and idle lifts wait at the ground floor.

## Round 2: food delivery order
**Ask first.** Who acts? (Customer, restaurant, rider.) When may a customer cancel? (Free until cooking starts.) When is a rider searched? (While the food is cooked.) Payment is a separate service.

**The trap:** people put everything into one status. But the *food* and the *rider* live in parallel. A rider may arrive before or after the food is ready. One enum would need `READY_WITH_RIDER`, `READY_WITHOUT_RIDER`, `COOKING_WITH_RIDER` and so on. Keep two things apart:

```graph
node PLACED 0 0
node COOKING 1 0
node READY 2 0
node PICKED UP 2 1
node DELIVERED 1 1
node CANCELLED 0 1 bad
PLACED -> COOKING: accept
COOKING -> READY: food done
READY -> PICKED UP: rider there
PICKED UP -> DELIVERED: hand over
PLACED -> CANCELLED: cancel
COOKING -> CANCELLED: support
```

The restaurant can also reject a placed order, which ends in `CANCELLED` too. The rider is only a field, `riderId`, and `pickUp` needs both: the status `READY` and the right rider.

```js
const MOVES = {                      // from: { event: [to, who may do it] }
  PLACED:    { accept: ['COOKING', 'restaurant'], reject: ['CANCELLED', 'restaurant'],
               cancel: ['CANCELLED', 'customer'] },
  COOKING:   { ready: ['READY', 'restaurant'], cancel: ['CANCELLED', 'support'] },
  READY:     { pickUp: ['PICKED_UP', 'rider'] },
  PICKED_UP: { deliver: ['DELIVERED', 'rider'] },
};

class Order {
  constructor(id) { Object.assign(this, { id, status: 'PLACED', riderId: null, history: [] }); }
  apply(event, actor) {
    const move = MOVES[this.status]?.[event];
    if (!move) throw new Error(`${event} not possible in ${this.status}`);
    const [to, role] = move;
    if (actor.role !== role) throw new Error(`${actor.role} may not ${event}`);
    if (role === 'rider' && actor.id !== this.riderId) throw new Error('not your order');
    this.history.push({ from: this.status, to, by: actor.id });
    this.status = to;
  }
  claim(riderId) {                   // first rider wins
    if (!['COOKING', 'READY'].includes(this.status)) return false;
    if (this.riderId) return this.riderId === riderId;   // same rider again: the first answer was lost
    this.riderId = riderId;
    return true;
  }
}

const o = new Order(1), shop = { role: 'restaurant', id: 'r1' };
o.apply('accept', shop);
console.log(o.claim('Ravi'), o.claim('Meena')); // -> true false
o.apply('ready', shop);
try { o.apply('pickUp', { role: 'rider', id: 'Meena' }); }
catch (e) { console.log(e.message); } // -> not your order
o.apply('pickUp', { role: 'rider', id: 'Ravi' });
console.log(o.status, o.history.length); // -> PICKED_UP 3
```

```python
import threading

MOVES = {                                # (from, event): (to, who may do it)
    ("PLACED", "accept"):  ("COOKING", "restaurant"),
    ("PLACED", "reject"):  ("CANCELLED", "restaurant"),
    ("PLACED", "cancel"):  ("CANCELLED", "customer"),
    ("COOKING", "ready"):  ("READY", "restaurant"),
    ("COOKING", "cancel"): ("CANCELLED", "support"),
    ("READY", "pick_up"):  ("PICKED_UP", "rider"),
    ("PICKED_UP", "deliver"): ("DELIVERED", "rider"),
}

class Order:
    def __init__(self, id):
        self.id, self.status, self.rider, self.history = id, "PLACED", None, []
        self._lock = threading.Lock()

    def apply(self, event, role, actor):
        with self._lock:
            if (self.status, event) not in MOVES:
                raise ValueError(f"{event} not possible in {self.status}")
            to, allowed = MOVES[self.status, event]
            if role != allowed: raise PermissionError(f"{role} may not {event}")
            if role == "rider" and actor != self.rider: raise PermissionError("not your order")
            self.history.append((self.status, to, actor))
            self.status = to

    def claim(self, rider):              # first rider wins
        with self._lock:
            if self.status not in ("COOKING", "READY"): return False
            if self.rider: return self.rider == rider     # same rider again: the first answer was lost
            self.rider = rider
            return True

o = Order(1)
o.apply("accept", "restaurant", "r1")
print(o.claim("Ravi"), o.claim("Meena"))          # -> True False
o.apply("ready", "restaurant", "r1")
try: o.apply("pick_up", "rider", "Meena")
except PermissionError as e: print(e)             # -> not your order
o.apply("pick_up", "rider", "Ravi")
print(o.status, len(o.history))                   # -> PICKED_UP 3
```

```java
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

enum Status { PLACED, COOKING, READY, PICKED_UP, DELIVERED, CANCELLED }
enum Event { ACCEPT, REJECT, CANCEL, FOOD_READY, PICK_UP, DELIVER }
enum Role { CUSTOMER, RESTAURANT, RIDER, SUPPORT }
record Actor(Role role, String id) {}

final class Order {
    private record Move(Status to, Role by) {}
    record Step(Status from, Status to, String by) {}

    private static final Map<Status, Map<Event, Move>> MOVES = new EnumMap<>(Map.of(
        Status.PLACED, Map.of(
            Event.ACCEPT, new Move(Status.COOKING, Role.RESTAURANT),
            Event.REJECT, new Move(Status.CANCELLED, Role.RESTAURANT),
            Event.CANCEL, new Move(Status.CANCELLED, Role.CUSTOMER)),
        Status.COOKING, Map.of(
            Event.FOOD_READY, new Move(Status.READY, Role.RESTAURANT),
            Event.CANCEL, new Move(Status.CANCELLED, Role.SUPPORT)),
        Status.READY, Map.of(Event.PICK_UP, new Move(Status.PICKED_UP, Role.RIDER)),
        Status.PICKED_UP, Map.of(Event.DELIVER, new Move(Status.DELIVERED, Role.RIDER))));

    private Status status = Status.PLACED;
    private String riderId;
    private final List<Step> history = new ArrayList<>();

    synchronized void apply(Event event, Actor actor) {
        Move move = MOVES.getOrDefault(status, Map.of()).get(event);
        if (move == null) throw new IllegalStateException(event + " not possible in " + status);
        if (actor.role() != move.by()) throw new SecurityException(actor.role() + " may not " + event);
        if (move.by() == Role.RIDER && !actor.id().equals(riderId)) throw new SecurityException("not your order");
        history.add(new Step(status, move.to(), actor.id()));
        status = move.to();
    }
    synchronized boolean claim(String rider) {              // first rider wins
        if (status != Status.COOKING && status != Status.READY) return false;
        if (riderId != null) return riderId.equals(rider);  // same rider again: the first answer was lost
        riderId = rider;
        return true;
    }
    synchronized Status status() { return status; }
    synchronized List<Step> history() { return List.copyOf(history); }
}

class OrderDemo {
    public static void main(String[] args) {
        var o = new Order();
        var shop = new Actor(Role.RESTAURANT, "r1");
        o.apply(Event.ACCEPT, shop);
        System.out.println(o.claim("Ravi") + " " + o.claim("Meena"));       // -> true false
        o.apply(Event.FOOD_READY, shop);
        try { o.apply(Event.PICK_UP, new Actor(Role.RIDER, "Meena")); }
        catch (SecurityException e) { System.out.println(e.getMessage()); }  // -> not your order
        o.apply(Event.PICK_UP, new Actor(Role.RIDER, "Ravi"));
        System.out.println(o.status() + " " + o.history().size());           // -> PICKED_UP 3
    }
}
```

In the Java version, the states are an `enum`, the table is an `EnumMap`, and `apply` and `claim` are `synchronized`. Customers and restaurants are checked only by role here. A real order also stores their IDs and compares them, as it does for the rider, or any restaurant could accept any order. An `AtomicReference` with `compareAndSet(null, riderId)` would do for `claim` alone, but here the status is checked too, so one lock for both is simpler. All this protects one process only. With several servers, the database decides:

```sql
UPDATE orders SET rider_id = 'Ravi'
WHERE id = 1 AND rider_id IS NULL AND status IN ('COOKING', 'READY');
-- 1 row: Ravi has it. 0 rows: read the row. Ravi is in it and the status is still COOKING or READY: say yes again. Otherwise it is taken or cancelled.
```

**Follow-ups**
- **The rider's bike breaks down before pickup:** set `riderId` back to null and search again. The food status does not change. This is the reward for keeping them apart. After pickup the food is with the rider, and `claim` refuses in `PICKED_UP`, so this needs its own move, such as a second rider taking over.
- **No rider comes while the food is `READY`:** the table has no way out of `READY` except `pickUp`. A timer searches further away and then calls support. Support needs one more line in the table, `cancel` from `READY`, and the customer gets a refund.
- **The app sends "delivered" twice:** if the order is already `DELIVERED` by this rider, answer "ok" and do nothing.
- **Restaurant never answers:** a timer sends `reject` after a few minutes, through the same `apply`. So late answers get a clean error.
- **Notifications:** observers of the status change, sent only after the change is saved.
- **Scheduled orders:** one more state before `PLACED`. The other classes stay the same.

> Likely next question: "Where is the pattern?" Name it only where it is: a cost strategy in the first round, a state table and observers in the second. Do not add a singleton to make the list longer.

```real
Where: A food app at 8 pm. In one minute, a restaurant marks an order as ready, the customer presses cancel, the rider loses the network in the lift, and support changes the address.
Problem: An order showed "cancelled" and was still delivered. The cancel request had read `PLACED`, and in the same second the restaurant accepted. Both saved their own idea of the status, and the last write won.
Fix: Save each step with a condition on the old status, or with a version number: `WHERE id = 1 AND status = 'PLACED'`. If 0 rows change, load the order again and show the user the truth. Keep a history row for each step, so support can explain it.
Story: Uber explained in 2021 that its older fulfillment system modelled everything around two entities, trip and supply, and an update over several of them could be inconsistent for a while. In the rebuilt system, each entity is a state machine written as a **statechart**, and changes to several entities run in one transaction. | https://www.uber.com/blog/fulfillment-platform-rearchitecture/
```

@@lesson Mock interview: low-level design
Say each answer aloud before you read it. Notice that the interviewer rarely asks for a definition. The questions follow your own words.

## Chain 1: a class that grew
**"This `UserService` has 1,200 lines. What do you do on Monday?"**

I do not start with a rewrite. I look at which parts change most and who asks for the changes, for example with the Git history. Then I write tests around the busiest part, so I can move code without fear.

**"It handles login, profile pictures and newsletter settings. How do you cut?"**

By reason to change. Login belongs to security, pictures to storage, the newsletter to marketing. I move one group at a time into its own class. The old class forwards calls for a while, so callers do not all change at once.

**"Your three classes all need the user record. Is that not high coupling?"**

They share data, but not each other's rules. Each one gets a small interface with only what it needs, for example `findEmail(userId)`. If two of them always change together, my cut was wrong and I would join them.

**"How do you know that the new design is better, not only different?"**

I take a recent change request and count the files it would touch, before and after. Tests of one rule should need fewer fakes. If neither improves, I stop.

*A weak answer sounds like:* "I apply SOLID and split it into 20 classes," with no word about tests, callers or which change becomes easier.

## Chain 2: inheritance under pressure
**"A shop sells books, food and downloads. Would you create a `Product` class with three subclasses?"**

First I ask what is different. If it is only the category name, a field is enough. Food has an expiry date and downloads need no delivery, so behaviour differs in two points: storage and delivery.

**"So three subclasses?"**

Probably not. A gift box with a book and a voucher for a download would fit no subclass. I would give `Product` a `DeliveryMethod`, such as courier or link. That is composition, and a new mix needs no new class.

**"A colleague lets `DigitalProduct.weight()` throw an exception. Your opinion?"**

The shipping code works with any `Product`, so it would crash on a promise that the type made. That breaks Liskov substitution. `weight()` belongs to the courier delivery, not to every product.

**"Could it return 0 instead?"**

That is quieter, but it is a guess. Rules such as "free shipping under 100 grams" would then treat downloads as parcels. I prefer that the wrong question cannot be asked at all.

*A weak answer sounds like:* "Inheritance is bad, always use composition," with no example of what goes wrong.

## Chain 3: the exchange rate client
**"Our code calls a currency API with `new RateClient()` in the price class. What bothers you?"**

I cannot test the price without the network, and I cannot change the provider without touching price rules. I would pass a `RateSource` interface into the constructor.

**"Now the provider is slow and often fails. Where does the retry go?"**

In a decorator with the same interface. `RetryingRates` wraps the real client. The price class does not change, and tests can use the client without the retry.

**"And a cache?"**

Another wrapper, and the order matters. The cache goes outside and the retry inside, so a cached answer never waits for retries. I store the time with each rate and refuse one that is too old, because a price from yesterday can cost money.

**"We switch to a provider that returns text such as `USD=83.10`."**

One adapter turns that into my `Rate` object and also turns its errors into mine. Nothing else changes. If I had to edit the price class now, my interface had copied the shape of the first provider.

*A weak answer sounds like:* "I make the client a singleton, then everybody can use it," which hides the dependency and keeps both problems.

## Chain 4: one instance only
**"Write a thread-safe singleton in Java."**

I would use an enum with one value, or a static holder class. The JVM initialises a class once, so I need no lock of my own.

**"Why not simply check for null and create it?"**

Two threads can both see null and create two objects. If I lock with a second check inside, the field must be `volatile`. Otherwise another thread may see an object that is not fully built.

**"We use it for a counter of free tickets. We now run four servers."**

Then there are four counters. A singleton is one per process, or more exactly per class loader. The number must live in one shared place, for example a database row that is updated with a condition.

**"So when would you use one?"**

For something without changing state that is costly to create, like a parsed configuration. Even then I create it once in `main` and pass it in. Only one exists, but no class depends on a global access point.

*A weak answer sounds like:* a perfect double-checked lock from memory, and silence at the question about four servers.

## Chain 5: orders with a status
**"An order has a status text, and every method checks it. How would you improve that?"**

I list the states and allowed moves in one table, and one method applies an event. Everything not in the table is forbidden. An enum replaces the text, so typing mistakes become compiler errors.

**"Why a table and not the state pattern?"**

Today only the allowed moves differ. If each state also gets its own behaviour, such as different cancel fees or timers, I would move to one class per state. The outside interface can stay the same.

**"Customer and shop press a button in the same second. What does your table do?"**

On its own, not enough. Two servers can both read the old status. I save with a condition on the old status or a version number. Exactly one update changes a row. The other caller reloads and gets a clear message.

**"The email must be sent when the order is confirmed. Where?"**

Not inside the state change. I save first and then tell listeners. If the mail must never be lost, I write an outbox row in the same transaction and send it later. A slow mail server then cannot block an order.

*A weak answer sounds like:* "I use the state pattern," followed by eight empty classes and no word about two people clicking at once.

## Chain 6: design a small thing now
**"Design the undo function of a drawing app. Start."**

Which actions exist, and how many steps back? Let us say add, move and delete, with 100 steps. I make each action a command with `run` and `undo`, and keep two stacks: done and undone.

**"A user draws, presses undo, and then draws something new. What happens to redo?"**

I clear the undone stack. Its actions were made for a picture that no longer exists. Some editors keep a tree of versions, but I would not build that without a request.

**"One action changes 10,000 shapes. Is undo still cheap?"**

A move only stores the shape IDs and the distance, so yes. A filter that destroys data must store the old shapes. For that action I keep a snapshot, so a memento inside the command. I also limit the history by memory, not only by count.

**"Two people now edit the same drawing. Does your undo survive?"**

Not as it is. My undo could remove their work or meet a deleted shape. Each user needs an own history, and undo becomes a new action that is checked against the current drawing. Real shared editing is a big topic, so I would ask whether it is needed before I go on.

*A weak answer sounds like:* "I save the whole drawing after every click," without any thought about memory, or a class diagram with no redo rule.

@@lesson Design round: chess
Chess is a favourite because everybody knows the rules, and because the obvious design puts a rule in the wrong place. All code here was run. Both versions were also checked with a known test from chess programming, shown below.

## Ask first
- Two people on one screen, or over a network? (One program first, network as a follow-up.)
- All rules? (All moves of the pieces, check, checkmate, stalemate, promotion. Two special moves, castling and en passant, later.) Draws by repetition and by the 50-move rule are left out.
- Do we need undo and a list of moves? (Undo, yes.)
- A computer player or a clock? (No, but the design should allow it.)

## The trap: who knows whether a move is legal?
Most people write `piece.canMove(board, to)` and stop. But look at the rules:

| Rule | Who has the knowledge |
|---|---|
| A bishop moves on a diagonal | The kind of piece |
| It cannot jump over other pieces | The board |
| You may not leave your own king in check | The board **after** the move |
| It is white's turn | The game |
| No legal move: checkmate or stalemate | The game |

So one method cannot hold it. Split it in three layers, and let each layer ask the one below:

```graph
node Game 0 0
node Board 1 0
node Movement rules 2 0
node History 0 1 store
node Piece 1 1
node Square, Move 2 1
Game -> Board: legal? after(move)
Game -> History: push, pop
Board -> Movement rules: directions, slides
Board -> Piece: holds up to 32
Board -> Square, Move
```

**Should there be a class per piece?** `Bishop`, `Rook` and so on, each with its own `moves()`, is the common answer, and it is accepted. Look at the data first: five of the six pieces differ only in **directions** and in **slides or makes one step**. That is a table, not behaviour. Only the pawn is really different. The table is shorter and has fewer places for errors. Say both and choose.

## How a move is checked
The words matter here. An **attack** is a square that a piece reaches or guards. A **possible move** follows the rules of the piece. A **legal** move is a possible move after which your own king is not attacked.

```cells
A rook on a1 slides right: *b1, *c1, *d1 (enemy), e1, f1
It stops at the first piece: free, free, capture, -, -
```

```seq
Player -> Game: play(e2e4)
Game -> Board: possible moves of my pieces
Game -> Board: after(move)
Board --> Game: a new board
Game -> Game: my king attacked there? then remove
Game -> Game: is e2e4 in the rest?
Game --> Player: PLAYING, CHECK, CHECKMATE or STALEMATE
```

`after()` returns a **new** board and does not change the old one. This makes the king check simple: try the move, look, throw the board away. It also gives undo for free, because the history is a list of old boards.

## The code
```python
from dataclasses import dataclass

@dataclass(frozen=True)
class Piece:
    white: bool
    kind: str                                         # one of K Q R B N P

@dataclass(frozen=True)
class Move:
    start: tuple                                      # (column, row), both 0 to 7
    end: tuple
    promote: str | None = None

STRAIGHT = [(1, 0), (-1, 0), (0, 1), (0, -1)]
DIAGONAL = [(1, 1), (1, -1), (-1, 1), (-1, -1)]
JUMPS = [(1, 2), (2, 1), (-1, 2), (-2, 1), (1, -2), (2, -1), (-1, -2), (-2, -1)]
RULES = {                                             # kind: (directions, may slide)
    "R": (STRAIGHT, True), "B": (DIAGONAL, True), "Q": (STRAIGHT + DIAGONAL, True),
    "K": (STRAIGHT + DIAGONAL, False), "N": (JUMPS, False)}

def inside(sq): return 0 <= sq[0] < 8 and 0 <= sq[1] < 8

class Board:                                          # where the pieces are and how they move
    def __init__(self, pieces=None):
        if pieces is None:
            pieces = {}
            for c, kind in enumerate("RNBQKBNR"):
                pieces[c, 0], pieces[c, 1] = Piece(True, kind), Piece(True, "P")
                pieces[c, 7], pieces[c, 6] = Piece(False, kind), Piece(False, "P")
        self.at = pieces

    def attacks(self, sq):                            # squares that this piece reaches or guards
        p, (c, r) = self.at[sq], sq
        if p.kind == "P":
            up = 1 if p.white else -1
            return [s for s in ((c - 1, r + up), (c + 1, r + up)) if inside(s)]
        found, (directions, slides) = [], RULES[p.kind]
        for dc, dr in directions:
            s = (c + dc, r + dr)
            while inside(s):
                found.append(s)
                if s in self.at or not slides: break  # blocked, or a piece that makes one step
                s = (s[0] + dc, s[1] + dr)
        return found

    def moves(self, sq):                              # by the rules of the piece, king safety not checked
        p, (c, r) = self.at[sq], sq
        if p.kind != "P":
            return [Move(sq, s) for s in self.attacks(sq) if s not in self.at or self.at[s].white != p.white]
        up, first, last = (1, 1, 7) if p.white else (-1, 6, 0)
        ends = [s for s in self.attacks(sq) if s in self.at and self.at[s].white != p.white]
        if (c, r + up) not in self.at:
            ends.append((c, r + up))
            if r == first and (c, r + 2 * up) not in self.at: ends.append((c, r + 2 * up))
        return [Move(sq, s, k) for s in ends for k in ("QRBN" if s[1] == last else (None,))]

    def after(self, m):                               # a new board, the old one is not changed
        pieces = dict(self.at)
        p = pieces.pop(m.start)
        pieces[m.end] = Piece(p.white, m.promote) if m.promote else p
        return Board(pieces)

    def in_check(self, white):
        king = next(s for s, p in self.at.items() if p == Piece(white, "K"))
        return any(king in self.attacks(s) for s, p in self.at.items() if p.white != white)

class Game:                                           # whose turn it is, the history, the end
    def __init__(self, board=None): self.board, self.white, self.history = board or Board(), True, []

    def legal(self):
        own = [s for s, p in self.board.at.items() if p.white == self.white]
        return [m for s in own for m in self.board.moves(s) if not self.board.after(m).in_check(self.white)]

    def play(self, m):
        if m not in self.legal(): raise ValueError("illegal move")
        self.history.append(self.board)               # undo is one pop
        self.board, self.white = self.board.after(m), not self.white
        return self.status()

    def undo(self):
        self.board, self.white = self.history.pop(), not self.white

    def status(self):
        if self.legal(): return "CHECK" if self.board.in_check(self.white) else "PLAYING"
        return "CHECKMATE" if self.board.in_check(self.white) else "STALEMATE"

def move(text):                                       # "e2e4"
    at = lambda s: ("abcdefgh".index(s[0]), int(s[1]) - 1)
    return Move(at(text), at(text[2:]), text[4:].upper() or None)

g = Game()
print(len(g.legal()))                                 # -> 20
try: g.play(move("e2e5"))
except ValueError as e: print(e)                      # -> illegal move
print([g.play(move(m)) for m in ("f2f3", "e7e5", "g2g4", "d8h4")])
# -> ['PLAYING', 'PLAYING', 'PLAYING', 'CHECKMATE']
g.undo()
print(g.status(), len(g.legal()))                     # -> PLAYING 30
```

```java
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Deque;
import java.util.List;

enum Kind {
    KING('K', false, dirs(1, 0, -1, 0, 0, 1, 0, -1, 1, 1, 1, -1, -1, 1, -1, -1)),
    QUEEN('Q', true, KING.dirs),
    ROOK('R', true, dirs(1, 0, -1, 0, 0, 1, 0, -1)),
    BISHOP('B', true, dirs(1, 1, 1, -1, -1, 1, -1, -1)),
    KNIGHT('N', false, dirs(1, 2, 2, 1, -1, 2, -2, 1, 1, -2, 2, -1, -1, -2, -2, -1)),
    PAWN('P', false, dirs());                                    // pawns have their own rule

    final char letter; final boolean slides; final int[][] dirs;
    Kind(char letter, boolean slides, int[][] dirs) { this.letter = letter; this.slides = slides; this.dirs = dirs; }

    private static int[][] dirs(int... n) {                      // pairs of (column step, row step)
        int[][] d = new int[n.length / 2][];
        for (int i = 0; i < d.length; i++) d[i] = new int[] {n[2 * i], n[2 * i + 1]};
        return d;
    }
}

record Piece(boolean white, Kind kind) {}
record Square(int col, int row) {
    boolean inside() { return col >= 0 && col < 8 && row >= 0 && row < 8; }
    Square plus(int dc, int dr) { return new Square(col + dc, row + dr); }
}
record Move(Square start, Square end, Kind promote) {}

final class Board {                                              // where the pieces are and how they move
    private final Piece[][] at;                                  // at[column][row], null: empty
    private Board(Piece[][] at) { this.at = at; }

    static Board start() {
        Piece[][] at = new Piece[8][8];
        Kind[] back = {Kind.ROOK, Kind.KNIGHT, Kind.BISHOP, Kind.QUEEN, Kind.KING, Kind.BISHOP, Kind.KNIGHT, Kind.ROOK};
        for (int c = 0; c < 8; c++) {
            at[c][0] = new Piece(true, back[c]);  at[c][1] = new Piece(true, Kind.PAWN);
            at[c][7] = new Piece(false, back[c]); at[c][6] = new Piece(false, Kind.PAWN);
        }
        return new Board(at);
    }
    Piece get(Square s) { return at[s.col()][s.row()]; }

    List<Square> occupied(boolean white) {
        List<Square> found = new ArrayList<>();
        for (int c = 0; c < 8; c++)
            for (int r = 0; r < 8; r++)
                if (at[c][r] != null && at[c][r].white() == white) found.add(new Square(c, r));
        return found;
    }

    List<Square> attacks(Square from) {                          // squares that this piece reaches or guards
        Piece p = get(from);
        List<Square> found = new ArrayList<>();
        if (p.kind() == Kind.PAWN) {
            int up = p.white() ? 1 : -1;
            for (Square s : List.of(from.plus(-1, up), from.plus(1, up))) if (s.inside()) found.add(s);
            return found;
        }
        for (int[] d : p.kind().dirs)
            for (Square s = from.plus(d[0], d[1]); s.inside(); s = s.plus(d[0], d[1])) {
                found.add(s);
                if (get(s) != null || !p.kind().slides) break;   // blocked, or a piece that makes one step
            }
        return found;
    }

    List<Move> moves(Square from) {                              // king safety not checked
        Piece p = get(from);
        List<Move> found = new ArrayList<>();
        boolean pawn = p.kind() == Kind.PAWN;
        for (Square s : attacks(from)) {
            Piece other = get(s);
            if (other == null ? !pawn : other.white() != p.white()) add(found, p, from, s);
        }
        if (pawn) {
            int up = p.white() ? 1 : -1;
            Square one = from.plus(0, up), two = from.plus(0, 2 * up);
            if (get(one) == null) {
                add(found, p, from, one);
                if (from.row() == (p.white() ? 1 : 6) && get(two) == null) add(found, p, from, two);
            }
        }
        return found;
    }
    private static void add(List<Move> to, Piece p, Square from, Square end) {
        if (p.kind() == Kind.PAWN && end.row() == (p.white() ? 7 : 0))
            for (Kind k : List.of(Kind.QUEEN, Kind.ROOK, Kind.BISHOP, Kind.KNIGHT)) to.add(new Move(from, end, k));
        else to.add(new Move(from, end, null));
    }

    Board after(Move m) {                                        // a new board, the old one is not changed
        Piece[][] next = Arrays.stream(at).map(Piece[]::clone).toArray(Piece[][]::new);
        Piece p = get(m.start());
        next[m.start().col()][m.start().row()] = null;
        next[m.end().col()][m.end().row()] = m.promote() == null ? p : new Piece(p.white(), m.promote());
        return new Board(next);
    }

    boolean inCheck(boolean white) {
        Square king = occupied(white).stream().filter(s -> get(s).kind() == Kind.KING).findFirst().orElseThrow();
        return occupied(!white).stream().anyMatch(s -> attacks(s).contains(king));
    }
}

final class Game {                                               // whose turn it is, the history, the end
    enum Status { PLAYING, CHECK, CHECKMATE, STALEMATE }
    private Board board = Board.start();
    private boolean white = true;
    private final Deque<Board> history = new ArrayDeque<>();

    List<Move> legal() {
        return board.occupied(white).stream().flatMap(s -> board.moves(s).stream())
            .filter(m -> !board.after(m).inCheck(white)).toList();
    }
    Status play(Move m) {
        if (!legal().contains(m)) throw new IllegalArgumentException("illegal move");
        history.push(board);                                     // undo is one pop
        board = board.after(m);
        white = !white;
        return status();
    }
    void undo() { board = history.pop(); white = !white; }

    Status status() {
        boolean check = board.inCheck(white);
        if (legal().isEmpty()) return check ? Status.CHECKMATE : Status.STALEMATE;
        return check ? Status.CHECK : Status.PLAYING;
    }
}

class ChessDemo {
    static Move move(String t) {                                 // "e2e4", without promotion
        return new Move(new Square(t.charAt(0) - 'a', t.charAt(1) - '1'),
                        new Square(t.charAt(2) - 'a', t.charAt(3) - '1'), null);
    }
    public static void main(String[] args) {
        Game g = new Game();
        System.out.println(g.legal().size());                    // -> 20
        try { g.play(move("e2e5")); }
        catch (IllegalArgumentException e) { System.out.println(e.getMessage()); }   // -> illegal move
        List<Game.Status> seen = new ArrayList<>();
        for (String m : List.of("f2f3", "e7e5", "g2g4", "d8h4")) seen.add(g.play(move(m)));
        System.out.println(seen);                                // -> [PLAYING, PLAYING, PLAYING, CHECKMATE]
        g.undo();
        System.out.println(g.status() + " " + g.legal().size()); // -> PLAYING 30
    }
}
```

The game at the end is the shortest possible checkmate. After it, `undo()` goes back one move, and black has 30 legal moves again.

## How do you test this?
There is a test that chess programmers use, called **perft**: count all possible games up to a depth and compare with published numbers. If one rule is wrong, the number is wrong.

| Moves deep | Published | Python version | Java version |
|---|---|---|---|
| 1 | 20 | 20 | 20 |
| 2 | 400 | 400 | 400 |
| 3 | 8,902 | 8,902 | 8,902 |
| 4 | 197,281 | not run | 197,281 |

At depth 5 this code would give a wrong number, because the first en passant captures appear there. That is worth saying: a test only proves what it reaches.

## Follow-ups
**"Add castling."** The board alone does not know whether the king has moved before. So the state of the game grows: four flags for the right to castle. Rules: king and rook have not moved, the squares between are empty, and the king does not start on, cross or land on an attacked square. `inCheck` already has the needed function `attacks`.

**"Add en passant."** It depends on the **last** move, so the game passes the last move, or a target square, to the board.

**"Add a computer player."** Make an interface `Player` with `choose(game)`. A human reads from the screen, a program calculates. `Game` does not change.

**"It is slow."** `legal()` copies the board for every possible move. For two people that is nothing. A chess engine changes one board, keeps a note to take the move back, and stores the squares in 64-bit numbers.

**"Two players over the network."** The server owns the `Game` and checks each move. The client sends the move with its number, for example "move 17", so a repeated message is not played twice.

> Likely next question: "Why is `Piece` immutable?" Because boards share pieces. If a piece knew its own square and could change it, then each old board in the history would change too.

```real
Where: A school builds an online chess club. In the first version each piece object has its own row and column, and the board has a list of pieces.
Problem: Undo brings a captured piece back on the board, but its row and column are the new ones. Two places store the same fact, and they disagree.
Fix: Store the position once, in the board. A piece only knows its colour and its kind.
Problem: The server trusts the browser, which checks the moves. One student changes the script and moves a rook through a wall of pawns.
Fix: Check every move on the server with the same rules. The check in the browser only helps the user.
```

@@lesson Design round: two small games in 20 minutes
Tic-tac-toe and snake and ladder are often the warm-up, or the whole task in a short round. The code is small, so every line is visible. The interviewer watches three things: validation, a clean end of the game, and whether you can test it without luck.

## Round 1: tic-tac-toe
**Ask first.** Always 3 x 3? (Make it n x n, and n in a row wins.) Two players? (Maybe more.) Does the program print the board? (No, only the logic.)

**The trap:** after each move people check all rows, columns and diagonals. For a board of size n that is n x n work for each move. But a move can only finish the lines that go through **its own cell**: one row, one column, and at most two diagonals. So count marks per line:

```cells
X plays the middle, X counts: row 1 = 1, col 1 = 1, *down = 2, up = 1
X plays the corner 2,2: row 2 = 1, col 2 = 1, *down = 3, up = 1
```

`down` is the diagonal from top left, where row and column are equal. `up` is the other one, where they add up to n - 1. When a counter reaches n, the player wins. Each move costs the same, whatever the size of the board.

```python
class TicTacToe:
    def __init__(self, n=3, players=("X", "O")):
        self.n, self.players, self.turn, self.left = n, players, 0, n * n
        self.cells, self.winner = {}, None
        self.count = {p: {} for p in players}            # per player: line -> number of marks

    def play(self, row, col):
        if self.winner or self.left == 0: raise ValueError("the game is over")
        if not (0 <= row < self.n and 0 <= col < self.n): raise ValueError("outside the board")
        if (row, col) in self.cells: raise ValueError("cell is taken")
        me = self.players[self.turn]
        self.cells[row, col] = me
        self.left -= 1
        lines = [("row", row), ("col", col)]
        if row == col: lines.append("down")
        if row + col == self.n - 1: lines.append("up")
        for line in lines:                               # at most 4 counters, the board is never scanned
            self.count[me][line] = self.count[me].get(line, 0) + 1
            if self.count[me][line] == self.n: self.winner = me
        self.turn = (self.turn + 1) % len(self.players)
        return "WIN " + me if self.winner else "DRAW" if self.left == 0 else "NEXT " + self.players[self.turn]

t = TicTacToe()
print([t.play(*c) for c in ((0, 0), (0, 1), (1, 1), (0, 2), (2, 2))])
# -> ['NEXT O', 'NEXT X', 'NEXT O', 'NEXT X', 'WIN X']
try: t.play(1, 0)
except ValueError as e: print(e)                         # -> the game is over
```

```java
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class TicTacToe {
    private final int n;
    private final String[] players;
    private final String[][] cells;
    private final Map<String, Integer> count = new HashMap<>();   // "X row 0" -> number of marks
    private int turn = 0, left;
    private String winner;

    TicTacToe(int n, String... players) {
        this.n = n; this.players = players; this.cells = new String[n][n]; this.left = n * n;
    }

    String play(int row, int col) {
        if (winner != null || left == 0) throw new IllegalStateException("the game is over");
        if (row < 0 || row >= n || col < 0 || col >= n) throw new IllegalArgumentException("outside the board");
        if (cells[row][col] != null) throw new IllegalArgumentException("cell is taken");
        String me = players[turn];
        cells[row][col] = me;
        left--;
        List<String> lines = new ArrayList<>(List.of("row " + row, "col " + col));
        if (row == col) lines.add("down");
        if (row + col == n - 1) lines.add("up");
        for (String line : lines)                                 // at most 4 counters, no scan of the board
            if (count.merge(me + " " + line, 1, Integer::sum) == n) winner = me;
        turn = (turn + 1) % players.length;
        return winner != null ? "WIN " + me : left == 0 ? "DRAW" : "NEXT " + players[turn];
    }

    public static void main(String[] args) {
        var t = new TicTacToe(3, "X", "O");
        List<String> seen = new ArrayList<>();
        for (int[] c : new int[][] {{0, 0}, {0, 1}, {1, 1}, {0, 2}, {2, 2}}) seen.add(t.play(c[0], c[1]));
        System.out.println(seen);        // -> [NEXT O, NEXT X, NEXT O, NEXT X, WIN X]
        try { t.play(1, 0); }
        catch (IllegalStateException e) { System.out.println(e.getMessage()); }   // -> the game is over
    }
}
```

**Look at the order of the checks.** The game is over, outside the board, cell is taken: all come **before** any change. If the last check fails after the counter was raised, the object is broken for ever.

**Follow-ups**
- **"k in a row on a large board, such as five in a row."** Counters per line are not enough. Start at the new mark and walk in both directions of each of the four lines, and count equal marks. That is at most 4 x 2 x (k - 1) steps.
- **"Undo."** Keep the moves in a list, and lower the same counters again.
- **"A computer player."** For 3 x 3, try all moves to the end (minimax). For larger boards you need a depth limit and an estimate.

## Round 2: snake and ladder
**Ask first.** Must the last cell be hit exactly? (Yes, otherwise the player stays.) Does a six give another turn? (No, but maybe later.) Several games at once? (Yes, so no global state.)

**The trap:** classes `Snake` and `Ladder` with the same two fields. A snake is a jump to a lower cell and a ladder is a jump to a higher one. For the rules, they are the same thing: a map from start to end. If the screen needs a picture, compare the two numbers.

**The second trap:** the dice. With a random number inside, no test can say what must happen. So the dice comes in from outside. In the game it is random, in the test it is a list of rolls.

```python
from collections import deque

class SnakeAndLadder:
    def __init__(self, size, jumps, players, dice):
        for start, end in jumps.items():
            if not (1 < start < size and 1 <= end <= size) or start == end or end in jumps:
                raise ValueError(f"bad jump {start} -> {end}")
        self.size, self.jumps, self.dice = size, jumps, dice
        self.queue, self.at = deque(players), {p: 0 for p in players}

    def turn(self):
        if len(self.queue) < len(self.at): raise ValueError("the game is over")
        player = self.queue.popleft()
        target = self.at[player] + self.dice()
        if target <= self.size:                      # too far: stay where you are
            self.at[player] = self.jumps.get(target, target)
        if self.at[player] == self.size: return player, "WINS"
        self.queue.append(player)
        return player, self.at[player]

rolls = iter([4, 3, 6])
game = SnakeAndLadder(20, {4: 14, 17: 7}, ["Asha", "Ben"], dice=lambda: next(rolls))
print([game.turn() for _ in range(3)])               # -> [('Asha', 14), ('Ben', 3), ('Asha', 'WINS')]
```

```java
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.function.IntSupplier;

public class SnakeAndLadder {
    private final int size;
    private final Map<Integer, Integer> jumps;                    // snakes and ladders are the same thing
    private final IntSupplier dice;
    private final Deque<String> queue;
    private final Map<String, Integer> at = new HashMap<>();

    SnakeAndLadder(int size, Map<Integer, Integer> jumps, List<String> players, IntSupplier dice) {
        jumps.forEach((start, end) -> {
            if (start <= 1 || start >= size || end < 1 || end > size || start.equals(end) || jumps.containsKey(end))
                throw new IllegalArgumentException("bad jump " + start + " -> " + end);
        });
        this.size = size; this.jumps = Map.copyOf(jumps); this.dice = dice;
        this.queue = new ArrayDeque<>(players);
        players.forEach(p -> at.put(p, 0));
    }

    String turn() {
        if (queue.size() < at.size()) throw new IllegalStateException("the game is over");
        String player = queue.removeFirst();
        int target = at.get(player) + dice.getAsInt();
        if (target <= size) at.put(player, jumps.getOrDefault(target, target));   // too far: stay
        if (at.get(player) == size) return player + " WINS";
        queue.addLast(player);
        return player + " " + at.get(player);
    }

    public static void main(String[] args) {
        Iterator<Integer> rolls = List.of(4, 3, 6).iterator();
        var game = new SnakeAndLadder(20, Map.of(4, 14, 17, 7), List.of("Asha", "Ben"), rolls::next);
        System.out.println(game.turn() + ", " + game.turn() + ", " + game.turn());   // -> Asha 14, Ben 3, Asha WINS
    }
}
```

```graph
node Game 1 0
node Dice 0 1
node Jumps 1 1 store
node Player queue 2 1 queue
Game -> Dice: next number
Game -> Jumps: 4 -> 14
Game -> Player queue: first out, last in
```

The constructor refuses a jump that ends where another one starts, a jump on the first or last cell, and a jump to itself. Otherwise the rules are not clear: does the player jump once or twice? You could also allow chains. Then you must check for circles.

**Follow-ups**
- **"A six gives another turn, three sixes lose the turn."** The rule becomes an object `TurnRule` with the last rolls as input. Put it in the constructor, like the dice.
- **"The game goes on after the first winner."** The winner already leaves the queue. Change the first check in `turn`, so that the game ends when one player is left.
- **"Two dice."** Another function for the dice: `lambda: roll() + roll()`. Nothing else changes.

## What both rounds show
| Good sign | Where you see it |
|---|---|
| Input is checked before the state changes | The first lines of `play` |
| Chance and time come from outside | `dice` |
| No printing in the logic | Methods return a result |
| Same facts are stored once | A map of jumps, not two classes |

> Likely next question: "Would you use the state pattern for the game?" There are three situations: running, won, draw. Two fields answer that, so I would not. I would use it if each phase accepted different commands, such as waiting for players, playing and paused.

```real
Where: A marketing team wants a small dice game in the shop app. Each day a user may play once and can win a voucher.
Problem: The game runs in the phone, and the phone reports "I won". On the second day 3,000 vouchers are used, most of them by a script.
Fix: The server rolls the dice and stores the result. The phone only shows it.
Problem: A tester reports that a player sometimes moves twice. Nobody can repeat it, because the dice is random.
Fix: Pass the random generator in and write its seed to the log. With the same seed, the game plays the same way again.
```

@@lesson Design round: a rate limiter as a library
"Write a class that allows each user 100 requests per minute." In the system design round, the question is about Redis and many servers. That is the lesson "Distributed rate limiter" in System Design Case Studies. In the low-level round it is about **classes, time and threads** in one process.

## Ask first
- Which key: user, IP address, API key? (Any text. The caller decides.)
- What happens at the limit: refuse, or wait? (Refuse, and say when to try again.)
- Different limits for different customers? (Yes, soon.)
- Called by many threads? (Yes.)

## Three different jobs
```graph
node Caller 0 0 user
node RateLimiter 1 0
node Clock 0 1
node Limiter 2 0
node TokenBucket 2 1
node SlidingLog 3 1
Caller -> RateLimiter: check("asha")
RateLimiter -> Clock: now
RateLimiter -> Limiter: one per key
TokenBucket --> Limiter: implements
SlidingLog --> Limiter
```

| Class | Knows | Does not know |
|---|---|---|
| `Limiter` | The algorithm for **one** key | Keys, threads, real time |
| `RateLimiter` | Which limiter belongs to which key, locks, cleanup | The algorithm |
| `Decision` | Allowed or not, and how long to wait | HTTP |

The interface gets the time as a parameter. So a test of one hour runs in no time, and the algorithm is only arithmetic.

**Why return an object and not `true` or `false`?** A web server should send `Retry-After` with the answer `429`. With a boolean this information is lost, and you must change the interface later.

## Two algorithms behind one interface
**Token bucket:** a bucket holds up to n tokens and is filled at a fixed rate. Each request takes one. Nothing has to fill it in the background: at the next request, calculate how many tokens came since the last time.

```cells
Second 0, 2 tokens: *asha, *asha, asha refused
Second 1, half a token: asha refused
Second 2, one token: *asha
```

**Sliding log:** keep the time of each allowed request. Remove those older than the window, and count. It is exact, but it needs one entry per request.

```python
import threading, time
from collections import deque
from dataclasses import dataclass
from typing import Protocol

@dataclass(frozen=True)
class Decision:
    allowed: bool
    retry_after: float = 0.0                          # seconds, for the Retry-After header

class Limiter(Protocol):                              # one limiter guards one key
    def try_acquire(self, now: float) -> Decision: ...

class TokenBucket:                                    # allows a burst, then a steady rate
    def __init__(self, capacity, per_second):
        self.capacity, self.rate = capacity, per_second
        self.tokens, self.last = float(capacity), None

    def try_acquire(self, now):
        if self.last is not None:
            self.tokens = min(self.capacity, self.tokens + (now - self.last) * self.rate)
        self.last = now
        if self.tokens >= 1:
            self.tokens -= 1
            return Decision(True)
        return Decision(False, (1 - self.tokens) / self.rate)

class SlidingLog:                                     # exact: at most n in any window, one entry per request
    def __init__(self, limit, window):
        self.limit, self.window, self.times = limit, window, deque()

    def try_acquire(self, now):
        while self.times and self.times[0] <= now - self.window: self.times.popleft()
        if len(self.times) < self.limit:
            self.times.append(now)
            return Decision(True)
        return Decision(False, self.times[0] + self.window - now)

class RateLimiter:                                    # finds the limiter of a key, forgets idle keys
    def __init__(self, factory, idle=600, clock=time.monotonic):
        self._factory, self._idle, self._clock = factory, idle, clock
        self._lock, self._keys = threading.Lock(), {}   # key -> [limiter, last use]

    def check(self, key):
        with self._lock:                              # short: only arithmetic, no input or output
            now = self._clock()
            entry = self._keys.setdefault(key, [None, now])
            entry[0] = entry[0] or self._factory()
            entry[1] = now
            return entry[0].try_acquire(now)

    def cleanup(self):                                # call it once a minute
        with self._lock:
            old = [k for k, (_, used) in self._keys.items() if self._clock() - used > self._idle]
            for k in old: del self._keys[k]
            return len(old)

now = [100.0]
api = RateLimiter(lambda: TokenBucket(capacity=2, per_second=0.5), clock=lambda: now[0])
print([api.check("asha").allowed for _ in range(3)], api.check("ben").allowed)   # -> [True, True, False] True
print(api.check("asha").retry_after)                  # -> 2.0
now[0] += 2
print(api.check("asha").allowed)                      # -> True
now[0] += 601
print(api.cleanup())                                  # -> 2
```

```java
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

record Decision(boolean allowed, long retryAfterMs) {}

interface Limiter { Decision tryAcquire(long nowMs); }           // one limiter guards one key

final class TokenBucket implements Limiter {                     // allows a burst, then a steady rate
    private final double capacity, perMs;
    private double tokens;
    private long last = Long.MIN_VALUE;                          // not used yet
    TokenBucket(int capacity, double perSecond) {
        this.capacity = capacity; this.perMs = perSecond / 1000; this.tokens = capacity;
    }
    public Decision tryAcquire(long now) {
        if (last != Long.MIN_VALUE) tokens = Math.min(capacity, tokens + (now - last) * perMs);
        last = now;
        if (tokens >= 1) { tokens--; return new Decision(true, 0); }
        return new Decision(false, (long) Math.ceil((1 - tokens) / perMs));
    }
}

final class SlidingLog implements Limiter {                      // exact: at most n in any window
    private final int limit; private final long windowMs;
    private final Deque<Long> times = new ArrayDeque<>();
    SlidingLog(int limit, long windowMs) { this.limit = limit; this.windowMs = windowMs; }
    public Decision tryAcquire(long now) {
        while (!times.isEmpty() && times.peekFirst() <= now - windowMs) times.removeFirst();
        if (times.size() < limit) { times.addLast(now); return new Decision(true, 0); }
        return new Decision(false, times.peekFirst() + windowMs - now);
    }
}

final class RateLimiter {                                        // finds the limiter of a key, forgets idle keys
    private static final class Entry { final Limiter limiter; long used; Entry(Limiter l) { limiter = l; } }

    private final ConcurrentHashMap<String, Entry> keys = new ConcurrentHashMap<>();
    private final Supplier<Limiter> factory; private final LongSupplier clock; private final long idleMs;
    RateLimiter(Supplier<Limiter> factory, long idleMs, LongSupplier clock) {
        this.factory = factory; this.idleMs = idleMs; this.clock = clock;
    }
    Decision check(String key) {
        var result = new Decision[1];
        keys.compute(key, (k, e) -> {                            // atomic for this key, other keys do not wait long
            if (e == null) e = new Entry(factory.get());
            e.used = clock.getAsLong();
            result[0] = e.limiter.tryAcquire(e.used);
            return e;
        });
        return result[0];
    }
    void cleanup() {                                             // call it once a minute
        for (String k : keys.keySet())
            keys.computeIfPresent(k, (x, e) -> clock.getAsLong() - e.used > idleMs ? null : e);
    }
    int size() { return keys.size(); }
}

class LimiterDemo {
    public static void main(String[] args) throws InterruptedException {
        long[] now = {100_000};
        var api = new RateLimiter(() -> new TokenBucket(2, 0.5), 600_000, () -> now[0]);
        List<Boolean> seen = new ArrayList<>();
        for (String who : List.of("asha", "asha", "asha", "ben")) seen.add(api.check(who).allowed());
        System.out.println(seen);                                // -> [true, true, false, true]
        System.out.println(api.check("asha").retryAfterMs());    // -> 2000
        now[0] += 2000;
        System.out.println(api.check("asha").allowed());         // -> true
        now[0] += 601_000;
        api.cleanup();
        System.out.println(api.size());                          // -> 0

        var strict = new RateLimiter(() -> new SlidingLog(100, 60_000), 600_000, () -> now[0]);
        var passed = new java.util.concurrent.atomic.AtomicInteger();
        List<Thread> threads = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            Thread t = new Thread(() -> {
                for (int j = 0; j < 1000; j++) if (strict.check("same key").allowed()) passed.incrementAndGet();
            });
            threads.add(t); t.start();
        }
        for (Thread t : threads) t.join();
        System.out.println(passed);                              // -> 100
    }
}
```

In the Java demo, 8 threads send 8,000 requests with one key and a limit of 100. Exactly 100 pass.

## Threads: what must be one step
"Read the tokens, compare, subtract" must not be interrupted. If two threads read "1 token left" together, both pass.

- **Python version:** one lock for everything. The work inside is a few additions, so the lock is held very shortly. The GIL, a lock inside the usual Python that lets only one thread run Python code at a time, is no replacement, because a thread switch can happen between reading and writing.
- **Java version:** `ConcurrentHashMap.compute` runs the function for a key while no other thread can change this key. Different keys rarely wait for each other. The function must be short and must not touch the same map.
- **C++:** a common way is an array of, for example, 64 mutexes. The hash of the key chooses one, so two keys only wait if they share a mutex. Use `std::chrono::steady_clock`.

## Which clock?
Use a clock that only goes forward: `time.monotonic()`, `System.nanoTime()` or `steady_clock`. The Java class above counts in ms, so pass `() -> System.nanoTime() / 1_000_000`. This value may be negative, so never use a negative number as "not set". The normal clock can be corrected, and then it may jump back. With a jump back, `now - last` is negative and a customer loses tokens. The normal clock is right only if the limit belongs to a calendar day.

## Memory: keys that never come back
Each new key creates a limiter. An attacker who sends random keys can fill the memory. So `cleanup()` removes keys that were not used for some time. The idle time must be **longer than the time to fill the bucket**. Otherwise a customer waits a little, is forgotten, and starts again with a full bucket.

For real safety, also set a highest number of keys.

## Follow-ups
**"Gold customers get 1,000 per minute."** The factory gets the key and asks a table of plans: `factory(key)`. The limiter classes do not change.

**"100 per minute and 10 per second, both."** Write a class `AllOf` that implements `Limiter` and holds two others, which is the composite pattern. The trap: if the first one allows and the second refuses, the first has already used a token. So ask both first and take from both only if both agree, which needs a second method such as `canAcquire`.

**"Block instead of refuse."** Return the waiting time and let the caller sleep. Never sleep while you hold the lock, or all other keys wait too.

**"Now ten servers."** Each server has its own count. Divide the limit by ten, which is simple and wrong when traffic is uneven, or keep the counters in one shared store. Callers still use `check(key)`, but the shared version replaces the whole `RateLimiter`: a network call must not run while its lock is held.

> Likely next question: "Is it a singleton?" There is one per rule, created at startup and passed to the handlers. Login and search need different limits, so there are at least two.

All algorithms with their weak points are in "Rate limiting, every algorithm" in the topic Distributed Systems.

```real
Where: A booking site protects its login with 5 tries per minute for each account.
Problem: Memory grows every day until the process is restarted. A robot tries random account names, and each one creates a limiter that nobody removes.
Fix: Remove idle keys every minute, and set a highest number of keys. Limit by IP address as well, before the account name is used.
Problem: Someone locks out a customer on purpose, by sending wrong passwords for this account all day.
Fix: Use account plus IP address as the key for the strict limit, and a higher limit for the account alone.
```

@@lesson Design round: a library with loans, reservations and fines
"Design a library management system" sounds like a list of screens. The interviewer wants to see two things: that a **book** and a **copy** are different, and what happens when a book comes back while somebody is waiting for it. The class diagram is in the lesson on class diagrams of this topic. Here it becomes code that runs.

## Ask first
- Can a member reserve a title that is not there? (Yes, first come, first served.)
- How many loans, and how long? (Two in the example, 14 days.)
- Fines? (Per day, with a highest amount. No new loan with an open fine.)
- Search, member cards, buying new books? (Out of scope.)

## From nouns to classes
| Word in the story | Becomes | Why |
|---|---|---|
| Book (title, author) | Only its ISBN here | The rules need no more. Search would |
| Copy | Class with a state | You borrow a copy, not a title |
| Loan | Class: copy, member, due date | It has own data, and it begins and ends |
| Reservation | A queue per ISBN | People wait for a **title**, any copy is fine |
| Fine | A rule object | The amounts change without touching the loans |
| Librarian | Nothing | A user of the program, not a part of its rules |

## The life of one copy
```graph
node AVAILABLE 0 0
node ON_LOAN 1 0
node HELD 1 1
AVAILABLE -> ON_LOAN: borrow
ON_LOAN -> AVAILABLE: back, nobody waits
ON_LOAN -> HELD: back, someone waits
HELD -> ON_LOAN: this member borrows
```

**The trap is the state `HELD`.** Without it the book is `AVAILABLE` for a moment, and a visitor at the desk takes it, although Ben has waited for two weeks. So giving back and holding for the next person are **one step**.

```timeline
unit days
Asha: 0-14 loan; 14-17! 3 days late
Ben: 1-17 waits in the queue; 17-19 held for Ben; 19-33 loan
```

```python
from collections import deque
from dataclasses import dataclass
from datetime import date, timedelta
from enum import Enum, auto

class CopyState(Enum):
    AVAILABLE = auto(); ON_LOAN = auto(); HELD = auto()       # HELD: waits on the desk for one member

@dataclass
class Copy:                                                   # one object on the shelf
    barcode: str
    isbn: str
    state: CopyState = CopyState.AVAILABLE
    held_for: str | None = None

@dataclass
class Loan:
    copy: Copy
    member: str
    due: date

class DailyFine:                                              # strategy: money rules change on their own
    def __init__(self, per_day, cap): self.per_day, self.cap = per_day, cap
    def amount(self, due, returned): return min(max(0, (returned - due).days) * self.per_day, self.cap)

class Library:
    MAX_LOANS, DAYS = 2, 14

    def __init__(self, fines, today, notify):
        self.fines, self.today, self.notify = fines, today, notify
        self.copies, self.loans, self.waiting, self.owes = {}, {}, {}, {}

    def add_copy(self, barcode, isbn): self.copies[barcode] = Copy(barcode, isbn)

    def borrow(self, member, isbn):
        if self.owes.get(member, 0) > 0: raise ValueError("pay the fine first")
        if sum(l.member == member for l in self.loans.values()) >= self.MAX_LOANS: raise ValueError("loan limit")
        same = [c for c in self.copies.values() if c.isbn == isbn]
        copy = next((c for c in same if c.held_for == member), None) \
            or next((c for c in same if c.state is CopyState.AVAILABLE), None)
        if copy is None: return None                          # the caller offers a reservation
        copy.state, copy.held_for = CopyState.ON_LOAN, None
        loan = self.loans[copy.barcode] = Loan(copy, member, self.today() + timedelta(days=self.DAYS))
        return loan

    def reserve(self, member, isbn):
        queue = self.waiting.setdefault(isbn, deque())
        if member not in queue: queue.append(member)

    def give_back(self, barcode):
        loan = self.loans.pop(barcode, None)
        if loan is None: raise ValueError("this copy is not on loan")
        fine = self.fines.amount(loan.due, self.today())
        if fine: self.owes[loan.member] = self.owes.get(loan.member, 0) + fine
        queue = self.waiting.get(loan.copy.isbn)
        if queue:                                             # the next person has it, not the shelf
            loan.copy.state, loan.copy.held_for = CopyState.HELD, queue.popleft()
            self.notify(loan.copy.held_for, loan.copy.isbn)
        else:
            loan.copy.state = CopyState.AVAILABLE
        return fine

day = [date(2027, 1, 10)]
lib = Library(DailyFine(200, 5000), lambda: day[0], lambda who, isbn: print("tell", who, isbn))
lib.add_copy("c1", "978-1")
print(lib.borrow("asha", "978-1").due)                        # -> 2027-01-24
print(lib.borrow("ben", "978-1"))                             # -> None
lib.reserve("ben", "978-1")
day[0] += timedelta(days=17)
print(lib.give_back("c1"))                                    # -> tell ben 978-1
# -> 600
print(lib.borrow("chen", "978-1"))                            # -> None
print(lib.borrow("ben", "978-1").member)                      # -> ben
try: lib.borrow("asha", "978-1")
except ValueError as e: print(e)                              # -> pay the fine first
```

```java
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Optional;
import java.util.function.BiConsumer;
import java.util.function.Supplier;

enum CopyState { AVAILABLE, ON_LOAN, HELD }                      // HELD: waits on the desk for one member

final class Copy {                                               // one object on the shelf
    final String barcode, isbn;
    CopyState state = CopyState.AVAILABLE;
    String heldFor;
    Copy(String barcode, String isbn) { this.barcode = barcode; this.isbn = isbn; }
}
record Loan(Copy copy, String member, LocalDate due) {}

interface FinePolicy { long amount(LocalDate due, LocalDate returned); }

record DailyFine(long perDay, long cap) implements FinePolicy {
    public long amount(LocalDate due, LocalDate returned) {
        return Math.min(Math.max(0, ChronoUnit.DAYS.between(due, returned)) * perDay, cap);
    }
}

final class Library {
    static final int MAX_LOANS = 2, DAYS = 14;
    private final FinePolicy fines;
    private final Supplier<LocalDate> today;
    private final BiConsumer<String, String> notify;
    private final Map<String, Copy> copies = new LinkedHashMap<>();
    private final Map<String, Loan> loans = new HashMap<>();
    private final Map<String, LinkedHashSet<String>> waiting = new HashMap<>();   // in order, nobody twice
    private final Map<String, Long> owes = new HashMap<>();

    Library(FinePolicy fines, Supplier<LocalDate> today, BiConsumer<String, String> notify) {
        this.fines = fines; this.today = today; this.notify = notify;
    }
    void addCopy(String barcode, String isbn) { copies.put(barcode, new Copy(barcode, isbn)); }

    Optional<Loan> borrow(String member, String isbn) {
        if (owes.getOrDefault(member, 0L) > 0) throw new IllegalStateException("pay the fine first");
        if (loans.values().stream().filter(l -> l.member().equals(member)).count() >= MAX_LOANS)
            throw new IllegalStateException("loan limit");
        var same = copies.values().stream().filter(c -> c.isbn.equals(isbn)).toList();
        return same.stream().filter(c -> member.equals(c.heldFor)).findFirst()
            .or(() -> same.stream().filter(c -> c.state == CopyState.AVAILABLE).findFirst())
            .map(copy -> {
                copy.state = CopyState.ON_LOAN;
                copy.heldFor = null;
                var loan = new Loan(copy, member, today.get().plusDays(DAYS));
                loans.put(copy.barcode, loan);
                return loan;
            });                                                  // empty: the caller offers a reservation
    }

    void reserve(String member, String isbn) {
        waiting.computeIfAbsent(isbn, k -> new LinkedHashSet<>()).add(member);
    }

    long giveBack(String barcode) {
        Loan loan = loans.remove(barcode);
        if (loan == null) throw new IllegalStateException("this copy is not on loan");
        long fine = fines.amount(loan.due(), today.get());
        if (fine > 0) owes.merge(loan.member(), fine, Long::sum);
        Copy copy = loan.copy();
        var queue = waiting.get(copy.isbn);
        if (queue != null && !queue.isEmpty()) {                 // the next person has it, not the shelf
            String next = queue.iterator().next();
            queue.remove(next);
            copy.state = CopyState.HELD;
            copy.heldFor = next;
            notify.accept(next, copy.isbn);
        } else copy.state = CopyState.AVAILABLE;
        return fine;
    }
}

class LibraryDemo {
    public static void main(String[] args) {
        LocalDate[] day = {LocalDate.of(2027, 1, 10)};
        var lib = new Library(new DailyFine(200, 5000), () -> day[0],
            (who, isbn) -> System.out.println("tell " + who + " " + isbn));
        lib.addCopy("c1", "978-1");
        System.out.println(lib.borrow("asha", "978-1").orElseThrow().due());   // -> 2027-01-24
        System.out.println(lib.borrow("ben", "978-1"));                        // -> Optional.empty
        lib.reserve("ben", "978-1");
        day[0] = day[0].plusDays(17);
        System.out.println(lib.giveBack("c1"));                                // -> tell ben 978-1
        // -> 600
        System.out.println(lib.borrow("chen", "978-1"));                       // -> Optional.empty
        System.out.println(lib.borrow("ben", "978-1").orElseThrow().member()); // -> ben
        try { lib.borrow("asha", "978-1"); }
        catch (IllegalStateException e) { System.out.println(e.getMessage()); }   // -> pay the fine first
    }
}
```

## Read the design again
- `borrow` returns "nothing" when no copy is free. That is a normal answer, so it is not an exception. A full account or an open fine is a refusal with a reason, so it is one.
- The date and the notification come from outside. The test moves time by 17 days and needs no mail server.
- Money is in paise as a whole number: 3 days x 200 = 600.
- The Python version keeps the waiting people in a `deque`, and the Java version in a `LinkedHashSet`, which keeps the order and refuses a second entry of the same person.

## Follow-ups
**"Ben never comes."** A hold needs an end date. A daily job looks for old holds and gives the copy to the next person, or to the shelf. It must use the same method as `give_back`, so that the rule exists once. Two more places need this method, and the short code above leaves them out: a new copy from `add_copy` while people wait, and a member who borrows another copy but is still in the queue.

**"Can Asha extend her loan?"** Yes, if nobody waits for this ISBN. Then set a new due date. The rule needs `Library`, because a loan does not know the queue.

**"Two desks work at the same time."** In one process, put a lock around `borrow` and `give_back`. With a database, each becomes one transaction. Update the copy with a condition, such as `WHERE barcode = 'c1' AND state = 'AVAILABLE'`, and look at the number of changed rows. A unique key on open loans per copy is the last safety net.

**"Ten million copies."** The loops over all copies and all loans are too slow. Add maps: ISBN to copies, member to loans. In a database these are two indexes. The interface of `Library` stays the same.

**"Different rules for teachers."** Pass a `LoanPolicy` with the number and the days per kind of member. Do not create subclasses of `Member`, because a teacher can become a parent of a student too.

> Likely next question: "Where does the notification go if the mail server is down?" The state change must not fail because of a mail. Save the change and a row "tell Ben" together, and let a job send it. This is the outbox pattern.

```real
Where: A town library with four branches moves from paper cards to its own program.
Problem: Popular books show "available" on the web page, but at the desk they are kept for somebody else. Visitors drive to the library for nothing.
Fix: Give the held copy its own state and show "0 of 3 free, 5 people waiting".
Problem: The fine is calculated when the member pays, with the rule of that day. After the price changes, people argue about old fines.
Fix: Calculate the fine when the book comes back, and store the amount with the loan. Old entries never change.
```

@@lesson Patterns in Python, Java and C++: what the language already gives you
The classic book uses C++ and Smalltalk of 1994. Many of its patterns fill a gap of that time. Your language may have closed the gap, and then the pattern is one line. In an interview, say the name of the pattern **and** the usual form in your language.

| Pattern | Python | Java | C++ |
|---|---|---|---|
| Strategy | A function | Lambda with a functional interface | Lambda, template parameter or `std::function` |
| Builder | Named arguments, `dataclass` | Builder class, or a `record` with `with...` methods | A struct with default values (C++20 names) |
| Singleton | A module, or a cached function | `enum` with one value | `static` local variable |
| Decorator | `@decorator` for functions | Wrapper class | Wrapper class, or a template |
| Iterator | `yield` | `Iterator`, `Stream` | `begin()` and `end()`, ranges |
| Visitor | `match` | `sealed` and `switch` | `std::variant` and `std::visit` |
| Command | A function or a closure | `Runnable` | `std::function<void()>` |
| Observer | A list of functions | A list of listeners | The same, but look at lifetimes |
| Prototype | `copy.deepcopy`, `replace` | Copy constructor | Copy constructor, `clone()` for base classes |

## Builder, singleton and strategy in the short form
```python
from dataclasses import dataclass, replace
from functools import lru_cache

@dataclass(frozen=True, kw_only=True)                # builder: named values and defaults
class Trip:
    start: str
    end: str
    seats: int = 1
    refundable: bool = False
    def __post_init__(self):                         # the checks of build()
        if self.start == self.end: raise ValueError("bad route")
        if self.seats < 1: raise ValueError("bad seats")

trip = Trip(start="PNQ", end="BOM", seats=2)
print(replace(trip, seats=3).seats, trip.seats)      # -> 3 2

@lru_cache(maxsize=None)                             # singleton: created on the first call
def config(): return {"currency": "INR"}

print(config() is config())                          # -> True

RATES = {"standard": lambda grams: 4000,             # strategy: a function in a dictionary
         "express": lambda grams: 9000 + grams * 2}
print(RATES["express"](500))                         # -> 10000
```

```java
import java.util.Map;
import java.util.function.IntUnaryOperator;

public class One {
    record Trip(String start, String end, int seats, boolean refundable) {
        Trip {                                                   // checks run for every way to create it
            if (start.equals(end)) throw new IllegalArgumentException("bad route");
            if (seats < 1) throw new IllegalArgumentException("bad seats");
        }
        Trip(String start, String end) { this(start, end, 1, false); }          // the defaults
        Trip withSeats(int n) { return new Trip(start, end, n, refundable); }   // a changed copy
    }

    enum Config { INSTANCE; final String currency = "INR"; }     // singleton

    static final Map<String, IntUnaryOperator> RATES = Map.of(   // strategy: a lambda in a map
        "standard", grams -> 4000,
        "express", grams -> 9000 + grams * 2);

    public static void main(String[] args) {
        Trip trip = new Trip("PNQ", "BOM").withSeats(2);
        System.out.println(trip.withSeats(3).seats() + " " + trip.seats());     // -> 3 2
        System.out.println(Config.INSTANCE.currency);                           // -> INR
        System.out.println(RATES.get("express").applyAsInt(500));               // -> 10000
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <map>
#include <stdexcept>
#include <string>

struct TripOptions {                                   // builder: named fields with defaults (C++20)
    std::string start, end;
    int seats = 1;
    bool refundable = false;
};
class Trip {
    TripOptions o;
public:
    explicit Trip(TripOptions options) : o(std::move(options)) {
        if (o.start == o.end) throw std::invalid_argument("bad route");
        if (o.seats < 1) throw std::invalid_argument("bad seats");
    }
    int seats() const { return o.seats; }
};

struct Config { std::string currency = "INR"; };
const Config& config() {
    static const Config instance;                      // singleton: created once, safe with threads (C++11)
    return instance;
}

int main() {
    Trip trip({.start = "PNQ", .end = "BOM", .seats = 2, .refundable = false});
    std::cout << trip.seats() << '\n';                 // -> 2
    std::cout << (&config() == &config()) << '\n';     // -> 1
    const std::map<std::string, std::function<int(int)>> rates{
        {"standard", [](int) { return 4000; }},
        {"express", [](int grams) { return 9000 + grams * 2; }}};
    std::cout << rates.at("express")(500) << '\n';     // -> 10000
}
```

Three points to say aloud:

- **Python:** a module is loaded once per process, so a value in a module is already a singleton. The cached function is better for tests, because `config.cache_clear()` starts again. With several threads, `lru_cache` may call the function twice at the first moment, so create it at startup if that matters.
- **Java:** the classic builder still wins with many optional fields. For a few, a record is shorter, and its checks also run for the changed copy.
- **C++:** a `static` variable inside a function is created at the first call. Since C++11 the standard promises that other threads wait until it is ready. The older double-checked lock is not needed.

## Visitor becomes a switch
The visitor pattern exists because a call in Java or C++ chooses the method by the type of **one** object only. If the language can look at the type and take the object apart, the pattern is not needed:

```python
from dataclasses import dataclass
import math

@dataclass(frozen=True)
class Circle: r: float
@dataclass(frozen=True)
class Box: w: float; h: float
Shape = Circle | Box

def area(shape: Shape) -> float:                     # a new operation is one new function
    match shape:
        case Circle(r): return math.pi * r * r
        case Box(w, h): return w * h
        case _: raise TypeError(shape)               # Python finds a missing case only at run time

print(area(Box(2, 3)))                               # -> 6
```

```java
public class Two {
    sealed interface Shape permits Circle, Box {}
    record Circle(double r) implements Shape {}
    record Box(double w, double h) implements Shape {}

    static double area(Shape shape) {                            // a new operation is one new method
        return switch (shape) {                                  // a missing case does not compile
            case Circle(double r) -> Math.PI * r * r;
            case Box(double w, double h) -> w * h;
        };
    }
    public static void main(String[] args) {
        System.out.println(area(new Box(2, 3)));                 // -> 6.0
    }
}
```

```cpp
#include <iostream>
#include <numbers>
#include <variant>

struct Circle { double r; };
struct Box { double w, h; };
using Shape = std::variant<Circle, Box>;               // no base class, no heap memory

struct Area {                                          // a missing case does not compile
    double operator()(const Circle& c) const { return std::numbers::pi * c.r * c.r; }
    double operator()(const Box& b) const { return b.w * b.h; }
};

int main() {
    Shape s = Box{2, 3};
    std::cout << std::visit(Area{}, s) << '\n';        // -> 6
}
```

Java and C++ refuse to compile if you add `Triangle` and forget a case. That is the main reason to use them this way. In Java, do not write a `default` branch here, because it would hide the forgotten case. Python finds it when the line runs, or earlier with a type checker.

## Observer: who keeps whom alive?
```graph
node Match 0 0
node Listener list 1 0 store
node Screen 2 0
node Large picture 3 0
Match -> Listener list: owns
Listener list -> Screen: keeps it alive
Screen -> Large picture: keeps it alive
```

In Java and Python the garbage collector cannot free the closed screen, because the list still points to it. This is a **leak**. In C++ the risk is the opposite and worse: the screen is destroyed and the list still holds its address. The next call uses memory that is not valid.

```python
import weakref

class Match:
    def __init__(self): self._listeners = []
    def on_score(self, method): self._listeners.append(weakref.WeakMethod(method))   # does not keep the screen alive
    def score(self, runs):
        for ref in list(self._listeners):
            fn = ref()
            if fn: fn(runs)
            else: self._listeners.remove(ref)        # the screen is gone

class Screen:
    def show(self, runs): print("screen", runs)

match, screen = Match(), Screen()
match.on_score(screen.show)
match.score(4)                                       # -> screen 4
del screen                                           # CPython frees it at once
match.score(6)
print(len(match._listeners))                         # -> 0
```

```cpp
#include <algorithm>
#include <functional>
#include <iostream>
#include <memory>
#include <vector>

class Match {
    using Fn = std::function<void(int)>;
    std::vector<std::weak_ptr<Fn>> listeners;          // knows them, does not keep them alive
public:
    using Subscription = std::shared_ptr<Fn>;
    [[nodiscard]] Subscription on_score(Fn fn) {
        auto s = std::make_shared<Fn>(std::move(fn));
        listeners.push_back(s);
        return s;                                      // the subscription ends when this object ends
    }
    void score(int runs) {
        std::erase_if(listeners, [](const auto& w) { return w.expired(); });
        const auto copy = listeners;                   // a listener may subscribe or leave meanwhile
        for (const auto& w : copy)
            if (auto fn = w.lock()) (*fn)(runs);
    }
};

int main() {
    Match match;
    {
        auto screen = match.on_score([](int r) { std::cout << "screen " << r << '\n'; });
        match.score(4);                                // -> screen 4
    }                                                  // the block ends, so the screen is unsubscribed
    match.score(6);
    std::cout << "end\n";                              // -> end
}
```

The C++ version gives the caller a subscription object. When it ends, the listener is gone. This idea, that the end of an object cleans up, is called **RAII**. `[[nodiscard]]` makes the compiler warn if somebody forgets to keep the subscription, because it would end at once.

A weak reference in Python has a trap: `WeakMethod` is for methods of an object that lives elsewhere. A lambda that only the list knows would disappear at once. In Java, returning a function to unsubscribe is clearer than a `WeakReference`, because you know when it happens.

## Interfaces in three forms
```tree
Contract
  Java
    interface | the class names it: implements
    sealed interface | only listed classes may
  Python
    Protocol | any class with the right methods fits
    ABC | the class names it, checked when created
  C++
    abstract class | virtual functions, chosen at run time
    template with a concept | chosen by the compiler, no call through a pointer
```

In C++, a base class with virtual functions needs a **virtual destructor** if you delete objects through a pointer to the base. Otherwise the behaviour is undefined. And hold such objects with `std::unique_ptr<Shape>`, not by value: copying a `Circle` into a `Shape` variable cuts off its own part, which is called **slicing**.

What happens in memory at such a call is in "Virtual functions, templates and lambdas in memory" in the topic C and C++. For Java, see "Lambdas and streams" in the topic Java and the JVM.

## What the interviewer notices
- A Python answer with `IStrategy`, `AbstractStrategyFactory` and getters reads like translated Java.
- A Java answer with `Map<String, Object>` everywhere throws away the help of the compiler.
- A C++ answer with `new` and no owner raises the question "who deletes it?" at once.

> Likely next question: "Then why learn the patterns?" For the names and for the forces behind them. "This is a strategy" explains in three words why a function is passed in, whatever the language is.

```real
Where: A company moves a price service from Java to Python. The team translates class by class.
Problem: The new code has 40 files. Each discount rule is a class with one method, a factory creates it, and a registry holds the factory. A new person needs two days to find where 10% is calculated.
Fix: One module with a function per rule and a dictionary from name to function. The tests stay the same, because they only call `price(order)`.
Problem: A C++ service registers a lambda that uses `this`, and the object is destroyed before the event comes. It crashes once a week.
Fix: Return a subscription object from the register function and keep it as a member. It ends together with the object.
```

@@lesson SOLID coding round: five classes to repair
In this round you get working code that is hard to change. "Refactor it" is the task, but the grade depends on three things: do you name the problem before you type, do you keep the behaviour, and do you stop in time?

## How to work in this round
```flow
Read and say what it does > Write one test for today's behaviour > Name the reason to change > Extract one part > Run the test > Stop
```

| You see | Principle | Sentence for the interviewer |
|---|---|---|
| One method validates, calculates, stores and sends | S | "Four teams could ask for a change here." |
| A growing `switch` on a type | O | "Each new type edits tested code." |
| A subclass that throws "not supported" | L | "The caller cannot trust the parent type any more." |
| Empty methods, only there to satisfy an interface | I | "This class depends on methods that it cannot do." |
| `new SmtpClient()` or `now()` inside a rule | D | "I cannot test this rule without the network or the clock." |

Try each task yourself first. The code shown is one good answer, not the only one.

```problems
solid-checkout | Repair a checkout class that does everything | - | Medium core | Keep one short method that tells the story, and give each outside effect its own interface. The order of the steps is the hidden question: charge the card before or after the stock? | The payment succeeds, and then saving the order fails. What now?
solid-discount | A discount engine where rules can be added | - | Medium core | One interface for a rule, a list for the order, and the limit for the total outside the rules. | The shop wants "only the best discount" instead of all of them.
solid-storage | Find and fix the Liskov violation | - | Medium core | Split reading from writing, and run one contract test against every implementation. | How do you add a storage that is only sometimes writable?
solid-payment | Split a fat payment interface | - | Medium | One small interface per ability. The caller asks for the ability that it needs in its constructor. | The ability depends on the country of the customer.
solid-reminder | Make a retrying reminder testable | - | Medium core | Pass the clock, the sender and the waiting in from outside. The test then runs in no time. | Two servers run the same job.
```

## Task 1: the class that does everything (S and D)
```java
// broken: works, but cannot be tested and has four reasons to change
class Checkout {
    void pay(Order o) throws Exception {
        if (o.lines().isEmpty()) throw new IllegalArgumentException("empty");
        long total = 0;
        for (Line l : o.lines()) total += l.cents() * l.count();
        if (o.country().equals("DE")) total = total * 119 / 100;
        new StripeClient("secret").charge(o.card(), total);
        DriverManager.getConnection("jdbc:...").createStatement()
            .execute("insert into orders values (" + o.id() + "," + total + ")");
        new SmtpClient("mail.shop").send(o.email(), "Thank you!");
    }
}
```

**Say before typing.** "Tax rules, payment provider, database and mail text change for different reasons. I keep the order of the steps in one place, and move the four parts out. I also see an SQL injection and a secret in the code."

```java
import java.util.*;

record Line(String sku, long cents, int count) {}
record Order(String id, String country, String email, List<Line> lines) {}

interface Tax { long add(String country, long netCents); }
interface Payments { void charge(String orderId, long cents); }     // orderId makes a retry safe
interface Orders { void save(String id, long cents, String state); }
interface Mailer { void thank(String email); }

class Checkout {
    private final Tax tax; private final Payments payments; private final Orders orders; private final Mailer mailer;
    Checkout(Tax t, Payments p, Orders o, Mailer m) { tax = t; payments = p; orders = o; mailer = m; }

    long pay(Order o) {
        if (o.lines().isEmpty()) throw new IllegalArgumentException("empty order");
        long net = o.lines().stream().mapToLong(l -> Math.multiplyExact(l.cents(), (long) l.count())).sum();
        long total = tax.add(o.country(), net);
        orders.save(o.id(), total, "PENDING");         // first a trace, then the money
        payments.charge(o.id(), total);
        orders.save(o.id(), total, "PAID");
        try { mailer.thank(o.email()); }
        catch (RuntimeException e) { System.out.println("mail failed, order stays paid"); }
        return total;
    }
}

public class Main {
    public static void main(String[] args) {
        List<String> log = new ArrayList<>();
        Tax tax = (country, net) -> country.equals("DE") ? net + net * 19 / 100 : net;
        Checkout c = new Checkout(tax,
            (id, cents) -> log.add("charge " + cents),
            (id, cents, state) -> log.add(state),
            email -> { throw new IllegalStateException("mail server down"); });
        long total = c.pay(new Order("o1", "DE", "a@example.com", List.of(new Line("pen", 250, 4))));
        assert total == 1190;
        assert log.equals(List.of("PENDING", "charge 1190", "PAID")) : log;
        System.out.println(log);
    }
}
```

**What earns the points**
- The method still reads like the business process. Do not hide the order of the steps behind five layers.
- A failed mail must not cancel a paid order.
- `PENDING` before the charge: after a crash, a job can find open orders and ask the payment provider.
- No interface for the sum. It is a plain calculation without outside effects.

## Task 2: a discount engine (O)
**Task.** "10% for members, 5 euros off from 50 euros, every third pen free. Marketing sends new rules each month. The total discount may never be more than 30%."

The common answer is an interface with `apply(price)`. The better answer sees two more questions: in which **order** do rules run, and who owns the **limit**?

```java
import java.util.*;

record Item(String sku, long cents, int count) {}
record Cart(boolean member, List<Item> items) {
    long total() { return items.stream().mapToLong(i -> i.cents() * i.count()).sum(); }
}

interface Discount { long cents(Cart cart, long priceNow); }        // how much to take off

record MemberPercent(int percent) implements Discount {
    public long cents(Cart c, long now) { return c.member() ? now * percent / 100 : 0; }
}
record AmountOff(long from, long off) implements Discount {
    public long cents(Cart c, long now) { return now >= from ? off : 0; }
}
record EveryNthFree(String sku, int n) implements Discount {
    public long cents(Cart c, long now) {
        return c.items().stream().filter(i -> i.sku().equals(sku)).mapToLong(i -> i.count() / n * i.cents()).sum();
    }
}

class PriceEngine {
    private final List<Discount> rules; private final int maxPercent;
    PriceEngine(List<Discount> rules, int maxPercent) { this.rules = List.copyOf(rules); this.maxPercent = maxPercent; }
    long price(Cart cart) {
        long start = cart.total(), now = start;
        for (Discount d : rules) now -= d.cents(cart, now);          // the order is data, not code
        return Math.max(now, start - start * maxPercent / 100);      // the limit belongs to nobody's rule
    }
}

public class Main {
    public static void main(String[] args) {
        Cart cart = new Cart(true, List.of(new Item("pen", 200, 7), new Item("bag", 5000, 1)));   // 64.00
        Discount pens = new EveryNthFree("pen", 3), five = new AmountOff(5000, 500), member = new MemberPercent(10);
        assert new PriceEngine(List.of(pens, five, member), 30).price(cart) == 4950;
        assert new PriceEngine(List.of(member, pens, five), 30).price(cart) == 4860;   // another order, another price
        assert new PriceEngine(List.of(new MemberPercent(80)), 30).price(cart) == 4480; // the limit holds
        System.out.println("ok");
    }
}
```

**Follow-up: "Only the best discount."** Then the way of combining varies too. Make it a second small interface (`Combine`: all in order, or best only). Do it when the question comes, not before.

## Task 3: the storage that lies (L)
**Task.** "`Archive extends FileStore`, and `Archive.write` throws. Last week the backup job crashed at night. Why, and how do you fix it?"

The backup takes a `FileStore`, and `FileStore` promises that writing works. `Archive` breaks the promise. A check with `instanceof` in the job repairs one caller. A better type makes the mistake impossible to write.

```python
from abc import ABC, abstractmethod

class Readable(ABC):
    @abstractmethod
    def read(self, name: str) -> bytes: ...

class Store(Readable):
    """Contract: after write(n, d), read(n) returns d. An unknown name raises KeyError."""
    @abstractmethod
    def write(self, name: str, data: bytes) -> None: ...

class MemoryStore(Store):
    def __init__(self):
        self._files = {}
    def read(self, name):
        return self._files[name]
    def write(self, name, data):
        self._files[name] = bytes(data)       # a copy: the caller may change its bytearray

class Archive(Readable):                      # it never says that it can write
    def __init__(self, files):
        self._files = dict(files)
    def read(self, name):
        return self._files[name]

class CountingStore(Store):                   # a decorator must keep the contract too
    def __init__(self, inner: Store):
        self.inner, self.writes = inner, 0
    def read(self, name):
        return self.inner.read(name)
    def write(self, name, data):
        self.inner.write(name, data)
        self.writes += 1

def check_store_contract(make):
    """One test for all present and future stores."""
    s = make()
    data = bytearray(b"one")
    s.write("a", data)
    data[0] = 0
    assert s.read("a") == b"one", "the store must keep its own copy"
    s.write("a", b"two")
    assert s.read("a") == b"two"
    try:
        s.read("missing")
    except KeyError:
        pass
    else:
        raise AssertionError("an unknown name must raise KeyError")

for make in (MemoryStore, lambda: CountingStore(MemoryStore())):
    check_store_contract(make)

def backup(source: Readable, target: Store, names):
    for n in names:
        target.write(n, source.read(n))

target = MemoryStore()
backup(Archive({"log": b"x"}), target, ["log"])
assert target.read("log") == b"x"
assert not isinstance(Archive({}), Store)     # a type checker now rejects backup(..., Archive(...))
print("ok")
```

**What earns the points**: the contract test. Most candidates can recite Liskov. Few show how a team checks it for each new class.

## Task 4: the fat payment interface (I)
**Task.** "`Gateway` has `charge`, `refund`, `subscribe` and `payout`. Cash on delivery can only charge. The other three methods throw or do nothing. Clean up."

```java
import java.util.*;

interface Charging { String charge(long cents); }
interface Refunding { void refund(String paymentId, long cents); }

class CardGateway implements Charging, Refunding {
    private final Map<String, Long> open = new HashMap<>();
    public String charge(long cents) { String id = "p" + (open.size() + 1); open.put(id, cents); return id; }
    public void refund(String id, long cents) {
        long left = open.getOrDefault(id, 0L) - cents;
        if (cents <= 0 || left < 0) throw new IllegalArgumentException("refund larger than payment");
        open.put(id, left);
    }
}
class CashOnDelivery implements Charging {
    public String charge(long cents) { return "cash"; }
}

class ReturnDesk {                                   // needs one ability, asks for one ability
    private final Refunding refunds;
    ReturnDesk(Refunding r) { refunds = r; }
    void giveBack(String paymentId, long cents) { refunds.refund(paymentId, cents); }
}

public class Main {
    public static void main(String[] args) {
        CardGateway card = new CardGateway();
        String id = card.charge(1000);
        ReturnDesk desk = new ReturnDesk(card);
        desk.giveBack(id, 600);
        boolean refused = false;
        try { desk.giveBack(id, 600); } catch (IllegalArgumentException e) { refused = true; }
        assert refused;
        // new ReturnDesk(new CashOnDelivery()) does not compile: the error moved from night to build time
        assert !((Object) new CashOnDelivery() instanceof Refunding);
        System.out.println("ok");
    }
}
```

**How small should an interface be?** Cut along the callers, not along the methods. If every caller that charges also refunds, one interface with two methods is right.

## Task 5: a rule that sleeps and reads the clock (D)
**Task.** "Remind customers one day before the appointment. Try three times, wait longer each time. The test for it takes 7 seconds and fails at midnight."

```python
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Callable, Protocol

@dataclass(frozen=True)
class Appointment:
    id: int
    email: str
    at: datetime

class Sender(Protocol):
    def send(self, email: str, text: str) -> None: ...

class Reminder:
    def __init__(self, sender: Sender, now: Callable[[], datetime], sleep: Callable[[float], None], tries: int = 3):
        self._sender, self._now, self._sleep, self._tries = sender, now, sleep, tries

    def run(self, appointments, done: set[int]) -> list[int]:
        """Sends what is due and returns the ids that failed."""
        failed, now = [], self._now()                # read the clock once: one run, one time
        for a in appointments:
            if a.id in done or not now < a.at <= now + timedelta(days=1):
                continue
            if self._try(a):
                done.add(a.id)
            else:
                failed.append(a.id)
        return failed

    def _try(self, a) -> bool:
        for n in range(self._tries):
            try:
                self._sender.send(a.email, f"See you at {a.at:%H:%M}")
                return True
            except ConnectionError:
                if n + 1 < self._tries:
                    self._sleep(2 ** n)              # 1, 2, 4 ... but not after the last try
        return False

class FlakySender:
    def __init__(self, failures):
        self.failures, self.sent = failures, []
    def send(self, email, text):
        if self.failures > 0:
            self.failures -= 1
            raise ConnectionError
        self.sent.append((email, text))

noon = datetime(2026, 5, 1, 12, tzinfo=timezone.utc)
soon = Appointment(1, "a@example.com", noon + timedelta(hours=20))
late = Appointment(2, "b@example.com", noon + timedelta(days=3))

waits, done, sender = [], set(), FlakySender(2)
assert Reminder(sender, lambda: noon, waits.append).run([soon, late], done) == []
assert waits == [1, 2] and done == {1} and len(sender.sent) == 1
assert Reminder(sender, lambda: noon, waits.append).run([soon, late], done) == []
assert len(sender.sent) == 1                         # the second run sends nothing again
waits.clear()
assert Reminder(FlakySender(9), lambda: noon, waits.append).run([soon], set()) == [1]
assert waits == [1, 2]
print("ok")
```

In Python a function is enough as a dependency. There is no need for a `Clock` class with one method.

**Follow-up: "Two servers run it."** `done` is in the memory of one process. Write the row "reminder 1 sent" into a table with a unique key before sending, so only one server wins. See “Beyond one process” in Concurrency.

## When to stop
Interviewers also test the other side: too much. Say no, with a reason, when:
- an interface has one implementation, no outside effect and no test that needs a fake;
- a rule changes once a year, and a `switch` with four lines shows all cases at a glance;
- a class would only pass its call on to another one.

```real
Where: Any service older than two years has one class with 2,000 lines that everybody is afraid of. Interviewers use it as a source for this round.
Problem: A team split such a class into 30 small ones in one large change. The behaviour of a rounding rule changed on the way, and invoices were wrong by one cent for two weeks.
Fix: First fix today's behaviour in tests, including its oddities. Then move one part per change, with the tests green each time. Change behaviour only in a separate step.
Problem: After that, every class had an interface with exactly one implementation. Following one call meant opening eight files.
Fix: Keep interfaces at the borders (database, network, time, other teams). Merge the rest again.
```

@@lesson Mixed rounds: SOLID, algorithms and threads in one task
Senior interviewers like one task that tests several things at the same time. The first version needs an algorithm. The second needs a clean design. The third needs a lock.

## How such a round grows
| Minute | The interviewer says | Tests |
|---|---|---|
| 0 | "Write a cache with a limit." | Data structure, O(1) |
| 15 | "Now some customers want another rule for what to remove." | Open/closed, strategy |
| 25 | "Many threads use it." | Locks, what must be one step |
| 35 | "How do you test it?" | Dependency inversion, fakes |

So write the first version **simply**, but keep the parts that could vary in one place. Do not announce a strategy pattern in minute 2.

```problems
mix-cache | Cache with exchangeable eviction rule, thread-safe | - | Hard core | The cache owns the data and the lock. The policy only knows keys, and each of its methods is O(1). | Loading a missing value takes 200 ms. How do you avoid holding the lock?
mix-expenses | Shared expenses: split rules and fewest payments | - | Hard core | Splitting is a strategy where the parts must add up to the cent. Settling is a greedy algorithm with two heaps. | Is the number of payments always minimal?
mix-routes | Route finder with exchangeable costs | - | Medium core | Dijkstra does not know what a cost means. It gets a function that must never return a negative number. | Road closed: how do you express "not possible"?
mix-logger | Asynchronous logger with levels and several targets | - | Hard core | A bounded queue between callers and one writer thread. Targets are an interface, and one failing target must not stop the others. | The queue is full. Block, drop or grow?
```

## Task 1: a cache with an exchangeable rule
**Task.** `get`, `put`, a capacity. First "least recently used", then "first in, first out", later "least frequently used". Many threads.

| Decision | Principle | Why |
|---|---|---|
| The policy sees keys, never values | S, I | It cannot leak data, and it is easy to test |
| `evict()` returns the key, the cache deletes it | S | Only one class changes the map |
| One lock in the cache, none in the policy | S | Map and policy must change in one step |
| The policy comes in through the constructor | O, D | A new rule needs no change in `Cache` |

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;

interface Policy<K> {                       // not thread-safe: the cache calls it under its lock
    void added(K key);
    void used(K key);
    K evict();                              // removes one key from the policy and returns it
}

class Lru<K> implements Policy<K> {
    private final LinkedHashSet<K> order = new LinkedHashSet<>();
    public void added(K k) { order.add(k); }
    public void used(K k) { order.remove(k); order.add(k); }
    public K evict() { return order.removeFirst(); }
}
class Fifo<K> implements Policy<K> {
    private final ArrayDeque<K> order = new ArrayDeque<>();
    public void added(K k) { order.add(k); }
    public void used(K k) { }
    public K evict() { return order.remove(); }
}
class Lfu<K> implements Policy<K> {
    private final Map<K, Integer> uses = new HashMap<>();
    private final Map<Integer, LinkedHashSet<K>> byUses = new HashMap<>();
    private int min;
    public void added(K k) { uses.put(k, 1); byUses.computeIfAbsent(1, n -> new LinkedHashSet<>()).add(k); min = 1; }
    public void used(K k) {
        int n = uses.merge(k, 1, Integer::sum) - 1;
        LinkedHashSet<K> old = byUses.get(n);
        old.remove(k);
        if (old.isEmpty()) { byUses.remove(n); if (min == n) min++; }
        byUses.computeIfAbsent(n + 1, x -> new LinkedHashSet<>()).add(k);
    }
    public K evict() {
        LinkedHashSet<K> set = byUses.get(min);
        K k = set.removeFirst();
        if (set.isEmpty()) byUses.remove(min);
        uses.remove(k);
        return k;                           // min is set again by added(), which always follows
    }
}

class Cache<K, V> {
    private final int capacity; private final Policy<K> policy;
    private final Map<K, V> data = new HashMap<>();
    private final ReentrantLock lock = new ReentrantLock();
    Cache(int capacity, Policy<K> policy) {
        if (capacity < 1) throw new IllegalArgumentException("capacity");
        this.capacity = capacity; this.policy = policy;
    }
    Optional<V> get(K key) {
        lock.lock();
        try {
            V v = data.get(key);
            if (v != null) policy.used(key);
            return Optional.ofNullable(v);
        } finally { lock.unlock(); }
    }
    void put(K key, V value) {
        Objects.requireNonNull(value);
        lock.lock();
        try {
            if (data.containsKey(key)) { data.put(key, value); policy.used(key); return; }
            if (data.size() == capacity) data.remove(policy.evict());   // before added(): never evict the new one
            data.put(key, value);
            policy.added(key);
        } finally { lock.unlock(); }
    }
    int size() { lock.lock(); try { return data.size(); } finally { lock.unlock(); } }
}

public class Main {
    static String survivors(Policy<String> p) {
        Cache<String, Integer> c = new Cache<>(2, p);
        c.put("a", 1); c.put("b", 2); c.get("a"); c.get("a"); c.get("b"); c.put("c", 3);
        StringBuilder s = new StringBuilder();
        for (String k : List.of("a", "b", "c")) if (c.get(k).isPresent()) s.append(k);
        return s.toString();
    }
    public static void main(String[] args) throws Exception {
        assert survivors(new Lru<>()).equals("bc");
        assert survivors(new Fifo<>()).equals("bc");
        assert survivors(new Lfu<>()).equals("ac");
        for (Policy<Integer> p : List.<Policy<Integer>>of(new Lru<>(), new Fifo<>(), new Lfu<>())) {
            Cache<Integer, Integer> c = new Cache<>(50, p);
            try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
                List<Future<?>> jobs = new ArrayList<>();
                for (int t = 0; t < 8; t++) jobs.add(pool.submit(() -> {
                    ThreadLocalRandom r = ThreadLocalRandom.current();
                    for (int i = 0; i < 20_000; i++) {
                        int k = r.nextInt(200);
                        c.get(k).ifPresent(v -> { if (v != k * 7) throw new AssertionError(); });
                        c.put(k, k * 7);
                    }
                }));
                for (Future<?> f : jobs) f.get(20, TimeUnit.SECONDS);
            }
            assert c.size() == 50;
        }
        System.out.println("ok");
    }
}
```

**The question behind it.** "Can you use a `ConcurrentHashMap` and drop the lock?" Not alone. The map would be safe and the policy would be safe, but not both **together**: between the two calls another thread can remove the key. The invariant "same keys in both" needs one lock. For more speed, split the cache into 16 parts by hash, each with its own lock and policy.

## Task 2: shared expenses
**Task.** Friends share costs, split equally, by exact amounts or by percent. At the end, print who pays whom, with few payments.

**The trap in the first half**: 100 cents for 3 people is 34 + 33 + 33. If each part is rounded alone, a cent disappears.

**The second half** is an algorithm: reduce everything to one balance per person. Then the one who owes most pays the one who gets most. Each payment brings at least one person to zero, so n people need at most n - 1 payments.

```python
import heapq
import random
from collections import defaultdict
from typing import Protocol

class Split(Protocol):
    def parts(self, cents: int) -> dict[str, int]: ...      # must add up to cents

class Weighted:
    """Equal and percent are the same thing: weights."""
    def __init__(self, weights: dict[str, int]):
        if not weights or min(weights.values()) <= 0:
            raise ValueError("weights must be positive")
        self._w = dict(weights)

    def parts(self, cents):
        total, given, seen, out = sum(self._w.values()), 0, 0, {}
        for name, w in self._w.items():
            seen += w
            upto = -(-cents * seen // total)                # round the running sum, not each part
            out[name], given = upto - given, upto
        return out

def equal(*names):
    return Weighted(dict.fromkeys(names, 1))

class Exact:
    def __init__(self, amounts: dict[str, int]):
        self._a = dict(amounts)
    def parts(self, cents):
        if sum(self._a.values()) != cents:
            raise ValueError("amounts do not add up")
        return dict(self._a)

class Ledger:
    def __init__(self):
        self.balance = defaultdict(int)                     # plus: gets money, minus: owes

    def add(self, payer: str, cents: int, split: Split):
        parts = split.parts(cents)                          # may raise: nothing is changed yet
        if sum(parts.values()) != cents:
            raise ValueError("a split lost money")          # do not trust new strategies
        self.balance[payer] += cents
        for name, c in parts.items():
            self.balance[name] -= c

def settle(balance: dict[str, int]) -> list[tuple[str, str, int]]:
    get = [(-c, n) for n, c in balance.items() if c > 0]
    owe = [(c, n) for n, c in balance.items() if c < 0]
    heapq.heapify(get); heapq.heapify(owe)
    out = []
    while get and owe:
        g, to = heapq.heappop(get)
        o, who = heapq.heappop(owe)
        pay = min(-g, -o)
        out.append((who, to, pay))
        if -g > pay: heapq.heappush(get, (g + pay, to))
        if -o > pay: heapq.heappush(owe, (o + pay, who))
    return out

assert equal("a", "b", "c").parts(100) == {"a": 34, "b": 33, "c": 33}
led = Ledger()
led.add("ann", 9000, equal("ann", "bob", "cem"))
led.add("bob", 3000, Exact({"ann": 1000, "cem": 2000}))
print(settle(led.balance))                                  # [('cem', 'ann', 5000)]

rnd = random.Random(3)
for _ in range(300):
    led, names = Ledger(), "abcdef"
    for _ in range(rnd.randrange(1, 12)):
        who = rnd.sample(names, rnd.randrange(1, 7))
        led.add(rnd.choice(names), rnd.randrange(1, 9999), Weighted({n: rnd.randrange(1, 9) for n in who}))
    left = dict(led.balance)
    pays = settle(left)
    assert len(pays) <= max(0, sum(1 for c in left.values() if c) - 1)
    for who, to, c in pays:
        left[who] += c; left[to] -= c
    assert not any(left.values())
```

**Follow-up: "Is that the minimum?"** No, and saying so is worth more than the code. If a group of people adds up to zero among themselves, it needs one payment less. Finding the most such groups is a hard problem (subset sums), solved with bit masks for about 20 people. The greedy answer is good enough for a product.

## Task 3: a route finder
**Task.** Shortest route. Then: fastest. Then: cheapest, without toll roads, for a truck.

A weak answer adds a `switch (mode)` inside Dijkstra. The algorithm only needs one number per road. What it means comes from outside.

```java
import java.util.*;
import java.util.function.ToDoubleFunction;

record Road(String to, double km, double kmh, double toll, double maxTons) {}
record Route(List<String> stops, double cost) {}

class RouteFinder {
    static final double CLOSED = Double.POSITIVE_INFINITY;
    private final Map<String, List<Road>> map;
    RouteFinder(Map<String, List<Road>> map) { this.map = map; }

    Optional<Route> find(String from, String to, ToDoubleFunction<Road> cost) {
        record Step(String at, double cost) {}
        Map<String, Double> best = new HashMap<>(Map.of(from, 0.0));
        Map<String, String> before = new HashMap<>();
        PriorityQueue<Step> open = new PriorityQueue<>(Comparator.comparingDouble(Step::cost));
        open.add(new Step(from, 0));
        while (!open.isEmpty()) {
            Step s = open.remove();
            if (s.cost() > best.get(s.at())) continue;                       // an old entry
            if (s.at().equals(to)) {
                LinkedList<String> stops = new LinkedList<>();
                for (String at = to; at != null; at = before.get(at)) stops.addFirst(at);
                return Optional.of(new Route(stops, s.cost()));
            }
            for (Road r : map.getOrDefault(s.at(), List.of())) {
                double c = cost.applyAsDouble(r);
                if (!(c >= 0)) throw new IllegalArgumentException("cost must be 0 or more: " + c);   // also NaN
                double next = s.cost() + c;
                if (next < best.getOrDefault(r.to(), CLOSED)) {
                    best.put(r.to(), next);
                    before.put(r.to(), s.at());
                    open.add(new Step(r.to(), next));
                }
            }
        }
        return Optional.empty();
    }
}

public class Main {
    public static void main(String[] args) {
        RouteFinder f = new RouteFinder(Map.of(
            "A", List.of(new Road("B", 10, 50, 0, 3.5), new Road("C", 25, 125, 4, 40)),
            "B", List.of(new Road("D", 10, 50, 0, 40)),
            "C", List.of(new Road("D", 5, 100, 0, 40))));
        ToDoubleFunction<Road> km = Road::km, hours = r -> r.km() / r.kmh();
        ToDoubleFunction<Road> truck = r -> r.maxTons() < 12 ? RouteFinder.CLOSED : km.applyAsDouble(r);
        ToDoubleFunction<Road> noToll = r -> r.toll() > 0 ? RouteFinder.CLOSED : hours.applyAsDouble(r);
        assert f.find("A", "D", km).orElseThrow().stops().equals(List.of("A", "B", "D"));
        assert f.find("A", "D", hours).orElseThrow().stops().equals(List.of("A", "C", "D"));
        assert f.find("A", "D", truck).orElseThrow().stops().equals(List.of("A", "C", "D"));
        assert f.find("A", "D", noToll).orElseThrow().stops().equals(List.of("A", "B", "D"));
        assert f.find("D", "A", km).isEmpty();
        boolean refused = false;
        try { f.find("A", "D", r -> -1); } catch (IllegalArgumentException e) { refused = true; }
        assert refused;
        System.out.println("ok");
    }
}
```

**Where Liskov hides here**: "not negative" is part of the contract, although the type `ToDoubleFunction` cannot say it. A cost that breaks it gives wrong routes without any error. So the finder checks it.

## Task 4: an asynchronous logger
**Task.** Log to the console, a file and a server. Callers must not wait for the network. Nothing may be lost at a normal shutdown.

```python
import queue
import threading
from typing import Protocol

LEVELS = {"DEBUG": 10, "INFO": 20, "ERROR": 40}

class Target(Protocol):
    def write(self, line: str) -> None: ...

class AtLeast:
    """A decorator: a target with its own lowest level."""
    def __init__(self, level: str, inner: Target):
        self.lowest, self.inner = LEVELS[level], inner
    def write(self, line):
        if LEVELS[line.split(" ", 1)[0]] >= self.lowest:
            self.inner.write(line)

class Logger:
    _END = object()

    def __init__(self, targets: list[Target], size: int = 1000):
        self._targets = list(targets)
        self._queue = queue.Queue(maxsize=size)
        self._lock = threading.Lock()                # guards closed, dropped, and "closed, then END last"
        self._closed, self.dropped, self.target_errors = False, 0, 0
        self._thread = threading.Thread(target=self._run, name="logger")
        self._thread.start()

    def log(self, level: str, text: str) -> None:
        if level not in LEVELS:
            raise ValueError(level)
        with self._lock:
            if self._closed:
                raise RuntimeError("logger is closed")
            try:
                self._queue.put_nowait(f"{level} {text}")   # never blocks while we hold the lock
            except queue.Full:
                self.dropped += 1                    # a slow log server must not stop the shop

    def _run(self):
        while (line := self._queue.get()) is not self._END:
            for t in self._targets:
                try:
                    t.write(line)
                except Exception:                    # one broken target, the others go on
                    self.target_errors += 1

    def close(self):
        with self._lock:
            if self._closed:
                return
            self._closed = True
        self._queue.put(self._END)                   # after the last line, so all lines are written
        self._thread.join()

class Memory:
    def __init__(self):
        self.lines = []
    def write(self, line):
        self.lines.append(line)

class Broken:
    def write(self, line):
        raise OSError("server away")

everything, errors = Memory(), Memory()
log = Logger([Broken(), everything, AtLeast("ERROR", errors)], size=100_000)
workers = [threading.Thread(target=lambda w=w: [log.log("ERROR" if i % 10 == 0 else "INFO", f"{w}:{i}") for i in range(500)])
           for w in range(8)]
for w in workers: w.start()
for w in workers: w.join()
log.close(); log.close()                             # closing twice is fine
assert len(everything.lines) == 4000 and len(errors.lines) == 400
assert log.target_errors == 4000 and log.dropped == 0
mine = [int(l.split(":")[1]) for l in everything.lines if l.split(" ")[1].startswith("3:")]
assert mine == list(range(500))                      # the order of each caller is kept

gate = threading.Event()
class Slow:
    def write(self, line):
        gate.wait(5)
small = Logger([Slow()], size=2)
for i in range(10): small.log("INFO", str(i))
assert small.dropped >= 7                            # 2 in the queue, at most 1 in the writer
gate.set(); small.close()
print("ok")
```

| When the queue is full | Good for | Danger |
|---|---|---|
| Block the caller | Audit logs | A slow log server stops the service |
| Drop and count | Debug and access logs | Lost lines. Show the number in a metric |
| Grow without a limit | Nothing | The process runs out of memory |

This choice is the core of the task. Ask for it. Then it becomes a parameter.

## Short mixed questions to answer aloud
1. A `Shape` list needs the total area, a drawing and an export. Methods in the classes, or a visitor? *(What grows: kinds of shapes, or operations?)*
2. A search with three ways of ranking and a top 10. Where is the heap, and where is the strategy? *(The heap in the search, the comparison outside.)*
3. A parking lot must find the nearest free spot for 50 entrances at once. *(One heap per size and entrance, one lock, lazy deletion.)*
4. Undo for a text editor with a limit of 100 steps. *(Command, and a deque that drops the oldest.)*
5. A plug-in system loads modules that depend on each other. *(Interface for the plug-in, topological sort for the start, reverse order for the stop.)*
6. A scheduler runs jobs with different repeat rules. *(A heap by time, the rule as a strategy, the clock from outside.)*

## LeetCode problems with a design inside
Solve them first. Then write the solution again so that a second rule can be added without a change in the main class.

```problems
1472 | Design Browser History | design-browser-history | Medium core | One list and a current index. A visit cuts off the forward part by moving the end, without deleting. All steps O(1) or O(steps). | Which class would own "private mode"?
2353 | Design a Food Rating System | design-a-food-rating-system | Medium core | A map from food to (rating, cuisine), and one heap per cuisine with lazy deletion. O(log n) per change. | Split it so that the ranking rule can be exchanged.
1912 | Design Movie Rental System | design-movie-rental-system | Hard | A sorted set of free copies per movie, one sorted set of all rented copies, and a map with prices. Rent and drop only move entries. O(log n).
2043 | Simple Bank System | simple-bank-system | Medium | One method that checks an account, used by all three operations. Check both accounts before you change one. | Make it safe for many threads without deadlock.
355 | Design Twitter | design-twitter | Medium | Users, posts and the feed are three jobs. The feed is a merge of k lists behind its own interface.
```

```real
Where: Machine-coding rounds of 60 to 90 minutes, and the second half of many normal coding rounds.
Problem: A candidate built nine interfaces for the cache in 20 minutes. When the interviewer ran it, `get` did not work yet.
Fix: First a version that runs and passes three checks. Then the change that was asked for. Point at the place where a new rule would go, and write it only if there is time.
Problem: Another solution had a perfect LRU, and a lock inside each part. Under load, keys stayed in the policy after they had left the map.
Fix: Write down the rule that must always hold, "same keys in map and policy". Everything that touches this rule stands under one lock.
```

@@quiz
? A `MetroCard` class has a private balance and a public `setBalance()` without any check. What is missing?
- Polymorphism
+ Real encapsulation
- An abstract parent class
- A factory
! A free setter lets any code break the rule "never below zero". Encapsulation protects data together with its rules, for example through `pay()` and `topUp()`.
? When is an overridden method chosen in Java?
- By the compiler, from the declared type
- When the class file is loaded, from the parent type
+ At run time, from the real type of the object
- By the order of the methods in the file
! Overriding is resolved while the program runs. Overloading is resolved by the compiler, from the parameter types.
? An `Invoice` creates and owns its lines, and a line makes no sense without it. Which relation is this?
+ Composition
- Aggregation
- Dependency
- Realisation
! The parts live and die with the whole. In aggregation, such as a team and its players, the parts can exist alone.
? A subclass counts songs in `add` and `addAll`, and three songs are counted as six. Why?
- The list stores each song twice, once per class
- Java calls constructors twice
- The counter is not thread-safe
+ The parent's `addAll` calls the overridden `add`
! This is the fragile base class problem. A wrapper that only uses public methods does not depend on how the parent works inside.
? Which sentence describes the single responsibility principle best?
- A class should have one public method
+ A class should have one reason to change
- A class should be used by one caller
- A class should have one field
! The reason is usually a person or group that asks for changes. Several methods are fine if they change for the same reason.
? What is the usual smell of a broken open/closed principle?
- A class with only private fields
- A test that runs quickly
+ The same `switch` on a type in many methods
- An interface with one method
! Each new type then means finding and editing every `switch`. Behaviour per type belongs in one class or one map entry.
? You use one class per question type. Which change is now **harder** than with one `switch`?
+ A new operation for all types
- A new question type
- A bug fix in one type
- A test for one type
! Classes make new types easy and new operations expensive. A `switch` is the reverse, and a visitor also turns this around.
? A child class throws "not supported" for a method that the parent promises. Which rule is broken first?
- Single responsibility
- Open/closed
- Don't repeat yourself
+ Liskov substitution
! Code written for the parent now fails with this child. Often the interface is too wide, so splitting it is the fix.
? What may a subtype do without breaking Liskov?
- Refuse inputs that the parent accepts
+ Accept more inputs than the parent
- Return null where the parent never does
- Skip a rule that the parent guarantees
! A subtype may ask for less and promise more, never the other way round.
? In dependency inversion, where does the interface belong?
- In the database package
- In a package for all interfaces
+ With the business code that uses it
- In the test folder
! The high-level side defines what it needs. The detail, such as an SQL class, then depends on that definition.
? What is the difference between dependency injection and dependency inversion?
- They are two names for one idea in two languages
- Inversion needs a framework, injection does not
- Injection is only for tests
+ Injection is a technique, inversion is a design rule
! You can inject a concrete class and still break the rule. Injection is the usual way to supply the abstraction.
? In a UML class diagram, a dashed line with a hollow triangle points to `Api`. What does it mean?
+ The other class implements `Api`
- The other class inherits from the class `Api`
- `Api` owns the other class
- `Api` calls the other class
! Dashed with a triangle is realisation. A solid line with a triangle is inheritance.
? Two checks look the same today but belong to different business rules. What does DRY ask for?
- They must be merged at once, before they can differ
- One must be deleted, and the other one renamed
+ They may stay separate, because DRY is about knowledge
- They must go into a base class
! DRY means each piece of knowledge lives in one place. Code that is equal by chance will soon differ, and a merged version then collects flags.
? What is the main job of a builder?
- To choose between several subclasses from a stored type name
+ To configure one object with many options and check it at the end
- To keep only one instance
- To copy an existing object
! Choosing a class is the job of a factory. Copying is the prototype pattern.
? Cloud storage must always be used with the cloud queue, never with the local one. Which pattern fits?
- Prototype
- Flyweight
- Iterator
+ Abstract factory
! It creates a family of objects that belong together, so a wrong mix is not possible.
? Double-checked locking in Java needs one special keyword on the field. Which one?
- `final`
- `transient`
+ `volatile`
- `static`
! Without `volatile`, another thread may see a reference to an object that is not fully built. With it, the idiom works since Java 5.
? A service runs on four servers. How many instances of its singleton exist?
- Exactly one, because the pattern guarantees it
+ At least four, one per process
- None until all servers agree
- Two, one active and one spare
! A singleton is one per process, more exactly per class loader. Shared numbers need a shared store.
? `new BufferedInputStream(new FileInputStream(f))` is an example of which pattern?
+ Decorator
- Adapter
- Facade
- Bridge
! The wrapper has the same interface as the inner stream and adds buffering. An adapter would change the interface.
? A wrapper has the same interface, and it checks a permission before it calls the real object. What do you call it?
- Facade
- Composite
- Memento
+ Proxy
! A proxy controls access. A decorator has the same shape but its purpose is to add behaviour.
? Why does a transaction annotation in Spring do nothing when a method calls another method of the same object?
- Annotations work only on private methods
- The second call runs on a new thread without a transaction
+ The call does not pass through the proxy
- The inner method must be static
! Spring puts the behaviour in a proxy around the object. A call through `this` stays inside, so the proxy never sees it.
? What is the main difference between strategy and state?
- Strategy needs an abstract class
+ Outside code picks a strategy, but a state moves on by itself
- State works only with two states that take turns
- Strategy cannot be changed at run time
! The class diagrams look alike. States know which one may follow, while strategies do not know each other.
? A closed screen still receives updates and stays in memory. What was forgotten?
+ To unsubscribe the listener
- To make the subject a singleton
- To sort the listeners
- To clone the subject
! The subject holds a reference to each listener. Return an unsubscribe function and call it when the screen closes.
? In an editor, a user presses undo and then types something new. What should happen to the redo stack?
- It is executed first
- It stays as it is
- It is added to the undo stack
+ It is cleared
! The old redo steps were made for a text that no longer exists.
? In a middleware chain, a handler neither answers nor calls `next()`. What does the client see?
- An immediate 404
- The answer of the last handler
+ A request that hangs until a timeout
- A redirect to the start page
! Each handler must end the request or pass it on. Express describes exactly this case.
? What should you do first when you refactor a messy class without tests?
- Add an interface for each public method
+ Write tests that record what it does now
- Delete code that looks unused
- Fix the bugs you see on the way
! Characterization tests show whether the behaviour stays the same. Bug fixes come later in their own commit.
? In a food delivery design, why should the rider not be part of the order status?
- Enums cannot hold more than five values
- A status must never change twice
- Riders are usually stored in another database
+ Cooking and finding a rider happen in parallel
! One status for both needs a value for every combination. With a separate `riderId`, a rider can change without touching the food status.
? In a chess design, which object can decide that a move leaves your own king in check?
- The piece that moves, because it knows its own rules
+ The game, by looking at the board after the move
- The square on which the king stands
- The king, because it knows its position
! The rule depends on all pieces after the move. A bishop can follow its own rules perfectly and still uncover its king. So the game tries the move on a new board and checks whether the king is attacked there.

? Five of the six chess pieces differ only in their directions and in whether they slide. What does this suggest?
- One abstract class with six subclasses is the only correct design
- The pieces should be singletons
+ A small table can replace most of the subclasses
- Each square should know which pieces may enter it
! Classes are useful when behaviour differs. Here only data differs, so a table is shorter and easier to check. The pawn is the exception and gets its own code. Subclasses are also accepted if you can explain the choice.

? A tic-tac-toe board has size n. What is the least work needed to find a winner after a move?
- Look at all n x n cells
- Look at all rows and columns
- It is not possible without a full check
+ Update at most four counters
! A move can only complete lines through its own cell: its row, its column and up to two diagonals. With one counter per player and line, the cost does not depend on n.

? Why should the dice of a board game be passed in from outside?
+ A test can use a fixed list of rolls
- Random numbers are faster that way
- The language does not allow random numbers in a class
- Players could otherwise see the next roll
! With chance inside the class, a test cannot say what must happen. The same idea is used for the clock in a rate limiter and the date in a library.

? A rate limiter removes keys that were idle for 10 seconds, but its bucket needs 60 seconds to fill. What goes wrong?
- Nothing, idle keys do not matter
- The bucket becomes too large
+ A client waits 10 seconds and starts again with a full bucket
- The clock runs backwards
! Forgetting a key means a new, full bucket at the next request. So the idle time must be longer than the time that the bucket needs to fill.

? Eight threads use one limiter with the code "if tokens >= 1 then tokens = tokens - 1", without a lock. What can happen?
- The program always stops with an error
- Fewer requests than allowed pass, never more
- Nothing in Python, because of the GIL
+ More requests than allowed pass
! Two threads can both read the same last token before one of them writes. Reading, comparing and writing must be one step. The GIL protects the interpreter, not a sequence of steps in your code.

? A book is returned while Ben is first in the waiting queue. What should the program do in the same step?
+ Set the copy to "held for Ben"
- Set the copy to "available" and send Ben a mail
- Delete the reservation
- Lend the copy to Ben automatically
! If the copy becomes available first, any visitor can take it before Ben. Holding it is part of giving it back. Ben still has to come, so the hold also needs an end date.

? In C++, a local variable is declared `static` inside a function. Two threads call the function for the first time together. What happens?
- Both create the object, and one is lost
+ One thread creates it, and the other waits
- The behaviour is undefined
- The program does not compile
! Since C++11 the standard promises this. That is why a static local variable is the usual singleton in C++, without a lock of your own.
? A `Cache` uses a `ConcurrentHashMap` and a thread-safe eviction policy. Why can it still break?
- `ConcurrentHashMap` loses writes under load
+ Map and policy change in two steps, and another thread can come between them
- An eviction policy can never be thread-safe
- Reading from the map needs a lock
! Two safe parts do not make a safe whole. The rule "same keys in both" needs one lock around both changes.
? A discount engine runs a list of rules. The total discount may be at most 30%. Where does this limit belong?
- In each rule
- In the last rule of the list
+ In the engine, after all rules
- In the shopping cart
! No single rule knows what the others did. The limit is about the combination, so the class that combines owns it.
? Which test finds Liskov violations best?
- A unit test with mocks for each class
- A test that checks the class with `instanceof`
+ One contract test that runs against every implementation
- A load test
! The contract is the same for all, so the test is too. A new implementation is added to the list and must pass.
? A route finder takes a cost function. It must work for Dijkstra. What must the finder check?
- That the cost is a whole number
- That the function is thread-safe
- That the cost is smaller than the distance
+ That the cost is never negative
! Dijkstra can give wrong answers without an error for negative costs. The type cannot express it, so the code checks it.
? 100 cents are split between three people. Which method never loses a cent?
+ Round the running total, and give each person the difference
- Round each part to the nearest cent
- Round each part down
- Use `double` for the parts
! Rounding alone gives 33 + 33 + 33 = 99. The running total ends exactly at 100.
? A class reads the system clock in a business rule. What is the smallest good change?
- A global variable for the time in tests
- Wait in the test until the time is right
+ Pass a clock, or a function that returns the time, into the constructor
- Move the rule into a static method
! The rule then depends on an abstraction, and the test decides what time it is.
? An interface has `charge`, `refund` and `payout`. How do you decide where to cut it?
- One interface per method, always
+ By what the callers use together
- Alphabetically, to keep it readable
- By the number of implementations
! Interface segregation is about clients. Methods that every caller uses together may stay together.
? The queue of an asynchronous access log is full. What is usually right in a web service?
- Let the queue grow without a limit
- Wait until there is space
- Stop the service
+ Drop the line and count it in a metric
! Access logs are less important than serving users. For audit logs, the answer would be to wait.

@@qa
? {0-1*} What is the difference between encapsulation and abstraction?
! **Abstraction** decides what the outside sees: a simple view, such as `card.pay(fare)`. **Encapsulation** keeps the data and its rules together inside and prevents others from breaking them.

An interface is a tool for abstraction. `private` fields with meaningful methods are a tool for encapsulation. A class with a public setter for each field has little of both.
? {0-1*} Interface or abstract class: how do you decide?
! I start with an interface, because it only says what a type can do, and a Java class can implement many. I add an abstract class when several implementations share fields or a fixed order of steps.

Since Java 8 an interface can have `default` methods, but still no fields per object and no constructor. Both together are common: the interface for callers, the abstract class as a helper for implementers.
? {0-1*} Explain composition over inheritance with an example.
! Say reports differ by schedule and by output. With inheritance I need `DailyPdfReport`, `WeeklyPdfReport`, `DailyEmailReport` and so on. With composition, one `Report` has a `Schedule` and an `Output`, and I can combine them freely.

Composition also uses only public methods, so a change inside the other class does not break mine. I still use inheritance for a true "is a" where the child can replace the parent.
? {0-1*} What is the difference between association, aggregation and composition?
! All three are "has a" links, with rising strength. Association: a doctor knows patients. Aggregation: a team has players, and the players exist without the team. Composition: an invoice owns its lines, and they go away with it.

In code the last two can look the same. The difference is ownership: who creates the part, and what happens to it on delete. In a database, composition often becomes `ON DELETE CASCADE`.
? {0-1*} What do coupling and cohesion mean?
! Coupling is how much one part must know about another. Cohesion is how well the things inside one part belong together. The goal is low coupling and high cohesion.

A practical test: take a typical change request and count the files it touches. Many files mean high coupling. If one class needs "and" twice in its description, cohesion is low.
? {0-1*} What are the SOLID principles? Give one line each.
! **S**: one reason to change. **O**: add behaviour without editing working code. **L**: a subtype works wherever its parent works. **I**: small interfaces, so nobody depends on methods they do not use. **D**: business code depends on an abstraction, and details implement it.

Then give one example you really used. For me the clearest is D: pass the clock and the database in, and tests need neither.
? {1-2} Which SOLID principle is most often misunderstood?
! In my view single responsibility. People read it as "one method per class" and produce many tiny files that always change together. The rule is about **reasons to change**, which means the people or groups who ask for changes.

A close second is dependency inversion, which many people think is the same as using a DI framework.
? {1-2} Is a `switch` always a violation of open/closed?
! No. One `switch` in one place is clear and easy to read. The factory that creates objects from a stored type usually has one.

It becomes a problem when the same `switch` appears in several methods, so a new type means many edits. If the list of types is fixed, a Java `sealed` type with a `switch` is even safer, because the compiler reports a missing case.
? {1-2} Why is a square that extends a rectangle a problem?
! A changeable rectangle promises that width and height are independent. `setWidth(5); setHeight(4)` should give 20. A square must change both, so it gives 16, and code written for rectangles breaks.

It is a problem of behaviour, not of geometry. If both shapes are immutable and only offer `area()`, the conflict disappears.
? {1-2} How would you test that all implementations respect Liskov?
! I write **contract tests** once, against the interface: "after `save(x)`, `find(x.id)` returns it", "an unknown ID gives empty, not null". Each implementation runs the same tests, including the fake that I use in unit tests.

This also finds fakes that behave better than the real database, which is a common reason for green tests and a broken system.
? {1-2} Interface segregation and single responsibility sound the same. Are they?
! They look from two sides. SRP is about the inside of a class: why would it change? ISP is about the caller: does it see methods it never uses?

One class can implement several small interfaces and still have one responsibility. A file store can be `Readable` and `Writable`, and a report screen only receives `Readable`.
? {0-1*} What is dependency injection, and why use it?
! An object receives the things it needs from outside, usually in the constructor, instead of creating them. The benefits: I can pass a fake in a test, change a provider in one place, and see all dependencies in the constructor.

It does not need a framework. In a small program I connect the objects by hand in `main`.
? {1-2} Constructor, setter or field injection?
! Constructor for everything that is required. The object is complete from the start, the fields can be `final`, and a test simply calls the constructor. The Spring team also recommends it.

Setters are for optional parts with a sensible default. Field injection is short, but it hides the dependencies and needs the framework or reflection in tests.
? {2-3} Two beans need each other in their constructors, and the application does not start. What do you do?
! The circle is a design message, so I do not first look for a switch that hides it. Usually both classes use a third idea. I move that part into its own class, and both depend on it.

If one only wants to tell the other that something happened, an event or listener removes one of the arrows. A lazy or setter injection starts the program, but the two classes still cannot be understood alone.
? {0-1*} What is a UML class diagram, and how much of it do you need in an interview?
! It shows classes, their main fields and methods, and the relations between them. I need boxes, a triangle for "is a", a diamond for "owns", and numbers such as 1 and many.

I leave out getters and private details. For a flow I add a sequence diagram, and for a status I add a state diagram. Correct multiplicity matters more than perfect arrow heads.
? {1-2*} What is the Law of Demeter? When do you ignore it?
! A method should talk only to its own fields, its parameters and objects it creates. `order.customer().address().city()` makes the caller depend on three classes, so I would offer `order.deliveryCity()`.

I ignore it for plain data, such as a parsed JSON body, and for fluent chains such as streams or builders. There every call returns the same kind of thing, not a hidden inner part.
? {1-2} When is duplicated code acceptable?
! When the lines are equal by accident. Two forms may both limit a text to 100 characters today for different reasons. If I share that code, the first difference adds a flag, then another.

I wait for the third case. If the same **knowledge** is repeated, such as a tax rate, I remove the duplicate at once.
? {0-1*} What are design patterns, and which groups exist?
! Named solutions for design problems that return often. They give a team a shared language: "put a decorator around it" replaces five minutes of explanation.

The classic groups are **creational** (how objects are created), **structural** (how they are put together) and **behavioural** (how they work together). A pattern is not finished code, and it is not the goal.
? {0-1*} What is the factory pattern, and where does it help?
! It moves the decision "which class do I create?" into one place. Callers ask for `Parsers.forFile(name)` and get an interface, so a new parser changes only the factory.

A simple factory is one function. The factory method pattern lets a subclass decide. I do not use either when there is only one class to create.
? {1-2*} How does abstract factory differ from factory method?
! Factory method creates **one** product, and a subclass decides which. Abstract factory is an object with **several** creation methods, and the products belong together, such as cloud storage with a cloud queue.

It prevents a wrong mix. The price: a new product changes the interface and every factory.
? {1-2*} Why use a builder instead of a constructor?
! With many optional values, constructor calls are hard to read, and two values of the same type are easily swapped. A builder names each value, keeps defaults in one place, and checks everything together in `build()`. The finished object can be immutable.

For two or three required values I keep the constructor. In JavaScript I use an options object.
? {0-1*} What is a singleton, and what are its downsides?
! One instance of a class with a global access point. Downsides: the dependency is hidden, tests share its state, and replacing it is hard. It also does not mean one per system, because every process has its own.

I prefer to create one object at startup and pass it in. In Java, `Runtime.getRuntime()` is a real singleton.
? {1-2*} How do you make a singleton thread-safe in Java?
! Shortest is an `enum` with one value. It is also safe against reflection and serialization. For lazy creation I use a static holder class, because the JVM initialises a class exactly once.

A `synchronized` getter is correct but takes the lock on every call. Double-checked locking works only with a `volatile` field. I would mention it, but not choose it.
? {2-3} Your class holds one instance, but in production you see two. How can that be?
! A singleton is one per class loader. Two web applications in one server, or a plugin system, can load the class twice. Several processes or servers each have their own too.

Reflection and serialization can also create a second object, unless it is an enum. And a naive lazy version can create two under a race. If the program needs one for the whole system, I use a shared store instead.
? {1-2} Shallow copy or deep copy: what goes wrong in the prototype pattern?
! A shallow copy shares nested objects. If I duplicate an invoice template with `{ ...template }` and change a line, I also change the template.

`structuredClone` makes a deep copy of data, but it fails for functions, and class instances lose their methods. In Java I write a copy constructor and decide for each field whether to share or copy. Immutable parts can be shared safely.
? {0-1*} What does the adapter pattern do? Give an example.
! It turns the interface you have into the interface you need, without changing the original. Example: a weather sensor gives Fahrenheit through `readF()`, and my app expects `celsius()`.

In Java, `InputStreamReader` turns a byte stream into characters. A good adapter also translates errors, so vendor types do not reach my code.
? {1-2*} Decorator or subclass: why wrap?
! With compression, encryption and counting as optional extras, subclasses need one class per combination. Decorators have the same interface as the object inside, so I can stack any mix at run time.

The costs: many small objects, longer stack traces, and an order that matters. If there is only one extra that is always used, I put it in the class.
? {1-2*} What is the difference between a decorator and a proxy?
! The structure is the same: same interface, one inner object. The purpose differs. A decorator **adds** behaviour, and the caller often builds the stack on purpose. A proxy **controls access**: check a right, load late, call a remote machine. The caller often does not know it is there.

Caching can be called either. I name the reason, then the pattern.
? {0-1*} What is a facade? Can it become a problem?
! One simple method in front of several parts, such as `admission.admit(patient)` for beds, insurance and billing. Callers no longer repeat the order of the steps.

It becomes a problem when business rules move into it and it knows everything. Then it is a god class. A facade should only connect parts, and the parts should stay usable alone.
? {1-2} When would you use the composite pattern?
! When single items and groups should be treated the same: files and folders, menu entries, product bundles. Both have `total()` or `size()`, and the group asks its children. The caller needs no check for the type.

I mention two risks: a group that contains itself, which I check when adding, and very deep trees, where recursion can overflow the stack.
? {0-1*} Explain the strategy pattern with an example you did not learn from a book.
! A map app ranks routes. "Fastest", "cheapest" and "fewest changes" are three ways to give a route a number. The finder receives one of them and picks the smallest. A new preference is one more function, and the finder stays the same.

In Java, a `Comparator` passed to `sort` is the same idea. In most languages a function is enough.
? {0-1*} How does the observer pattern work, and what can go wrong?
! A subject keeps a list of listeners and calls each one when something happens. It knows only their common interface.

What goes wrong: listeners that never unsubscribe keep memory, one failing listener stops the rest, slow ones block, and people depend on the order. I return an unsubscribe function, catch errors per listener, and send slow work to a queue.
? {1-2} Observer or publish/subscribe?
! In observer, the subject holds its listeners and calls them directly, usually in the same process and at once. In pub/sub, a broker is in the middle. Publisher and subscriber do not know each other and may run at different times.

Pub/sub survives a stopped receiver, but it brings delays, repeated messages and one more system to run. Inside one program I start with observer.
? {1-2} What is the difference between state and strategy?
! Both put behaviour into an object behind an interface. With strategy, code outside picks one, and the strategies know nothing about each other. With state, the object moves from one to the next by itself, and each state knows which moves are allowed.

A sort order is a strategy. Draft, submitted, approved is a state.
? {1-2} When is an enum with a table better than the state pattern?
! When the states differ only in which moves are allowed. One table shows the whole life on one screen, is easy to test, and forbids everything not listed.

When each state has its own rules, such as fees, timers or messages, classes keep them in order. I start with the table and move later, behind the same method `apply(event)`.
? {1-2*} What is the command pattern useful for?
! It turns an action into an object with `run()`, and often `undo()`. Then I can put it in a queue, log it, repeat it, or undo it. An editor history is the classic case. A `Runnable` given to an `Executor` is the everyday one in Java.

For a retry the command must be safe to run twice. Some actions have no undo, so I need an opposite action, such as a refund.
? {1-2*} Template method or strategy?
! Both let one step vary. Template method uses inheritance: the parent has the fixed order, and a subclass fills the steps. Strategy uses composition: the step is passed in and can change at run time.

I use template method when the order must be protected and the steps share data. With more than two or three hooks, I change to strategies.
? {1-2} Where do you meet the chain of responsibility in daily work?
! In web middleware and filters. A request passes the login check, the rate limit and the validation. Each one ends the request or passes it on.

The order is part of the logic, so I test it. I also make protection the default for all routes, because one route placed above the login check is open to everybody.
? {1-2*} When should you **not** use a design pattern?
! When there is no second case yet, when a function or map does the same, or when the team needs more time to read it than to change simple code. My test: which concrete change does this make easier? If I cannot name one, I leave it out.

Adding a pattern later is a normal refactoring, if the code has tests.
? {2-3} You inherit a class with a huge method and no tests, and you must add a feature this week. What is your plan?
! I do not clean everything. I record real inputs and outputs for the path I will touch and make tests from them. Then I extract only the part that I need, behind a small method, and add the feature there.

Refactoring and feature go in separate commits, so a problem is easy to find. For risky code, such as prices, I run old and new side by side and compare before I switch.
? {2-3} In the elevator design, why is "always go to the nearest call" a bad rule?
! It can starve people. If new calls keep appearing near the ground, a person on floor 20 waits without end. LOOK continues in one direction and serves everything on the way, so each call gets its turn.

I also keep the direction of a hall call. A lift that goes up should not stop for someone who wants to go down, except at the end of its trip. The rule sits behind an interface, so it can change for the morning rush.
? {2-3} Two riders accept the same food order at the same moment. Show how your design handles it.
! Choosing and saving must be one step. In one Java process, `rider.compareAndSet(null, riderId)` returns true for exactly one of them. With several servers I use the database: `UPDATE orders SET rider_id = ? WHERE id = ? AND rider_id IS NULL`, and look at the number of changed rows.

The second rider gets "already taken", not an error page. If the first rider sends the request again after a lost answer, I see his own ID in the row and answer "yes, it is yours".
? {2-3} How do you test the move rules of a chess program?
! I count all legal games up to a depth and compare with published numbers: 20 after one move, 400 after two, 8,902 after three and 197,281 after four. Chess programmers call this perft. One wrong rule changes a number.

I also say what it does not cover. From the start position, en passant first appears at depth 5, so that rule needs other positions.
? {1-2*} Design tic-tac-toe for an n x n board. How do you find the winner quickly?
! I keep one counter per player for each row, each column and both diagonals. A move raises at most four counters. If one reaches n, the player wins, so I never scan the board.

All checks, such as "cell is taken" and "the game is over", come before the first change. If the rule is k in a row on a larger board, I count from the new mark in both directions of the four lines.
? {1-2*} Design a rate limiter class. Which interface do you choose?
! `Limiter.tryAcquire(now)` for one key returns a decision with "allowed" and "try again after". A second class, `RateLimiter`, maps keys to limiters, does the locking and removes idle keys. The algorithm is a strategy, so a token bucket and a sliding log can be exchanged.

Time is a parameter, so tests need no waiting. The clock must only go forward, for example `System.nanoTime()`.
? {2-3} A request must pass two limits: 10 per second and 100 per minute. What is the trap?
! If I ask the first limiter and it takes a token, and then the second one refuses, the client has paid for a request that did not happen. So I need two phases under one lock: ask both, and take from both only if both agree.

The alternative is to give the token back, which is harder with a log of times.
? {1-2*} In a library system, why do you need both `Book` and `BookCopy`?
! The library has one title but several copies of it. Title and author belong to the book. Barcode, state and the current loan belong to the copy. With only one class, two people could not borrow the same title.

It also decides the reservation: people wait for the title, and the first copy that comes back is held for them.
? {1-2} Which patterns do you no longer write by hand in your language?
! In Python a strategy is a function, a builder is a call with named arguments, and a singleton is a module. In Java a strategy is a lambda, and a visitor is often a `sealed` interface with a `switch`. In C++ the visitor is `std::variant` with `std::visit`, and the singleton is a static local variable.

I still use the names when I explain the design, because they tell the reason in one word.
? {2-3} What is different about the observer pattern in C++ compared with Java?
! In Java a forgotten listener is a memory leak: the list keeps the object alive. In C++ the object can be destroyed while the list still holds a pointer to it. The next call is then undefined behaviour.

So in C++ I return a subscription object that removes the listener in its destructor, or I keep `std::weak_ptr` in the list and lock it before each call.
? {1-2} You get a 300-line method in the interview and must improve it. What do you do first?
! I say in one sentence what it does, and I ask which change is coming next. Then I write one or two tests for the present behaviour, because refactoring must not change it.

After that I look for reasons to change: calculation, storage, sending, clock. I extract the calculation first. It has no outside effects, so it is the safest step and gives the most testable code. I run the tests after each step.
? {2-3} Design a cache whose eviction rule can be exchanged. Who does what?
! The cache owns the map, the capacity and the lock. The policy only orders keys, with three methods: added, used, evict. `evict` returns the key, and the cache removes the value.

The policy has no lock of its own, because map and policy must change in one step. LRU uses a linked hash set. LFU uses one set per frequency and the smallest frequency. Both are O(1).
? {2-3} Show me a Liskov violation that has nothing to do with shapes.
! A cache in front of a store. The store promises "after a write, a read gives the new value". The cache keeps the old value for 60 seconds. The types match and it compiles, but code that writes and reads back is now wrong.

Two repairs: the cache updates its entry on each write, or the weaker promise gets its own type, so that the caller decides with open eyes.
? {1-2} When does open/closed make code worse?
! When I guess the wrong axis. If I make payment types pluggable and then the currency rules vary, I have the cost of the abstraction and still edit everywhere.

So I wait for the second real case. With a closed set of cases, a sealed type with an exhaustive `switch` is even better: the compiler shows me every place when a case is added.
? {2-3} Friends share expenses. How do you compute few payments, and is the result optimal?
! I reduce all expenses to one balance per person. Then the largest debtor pays the largest creditor, from two heaps, until all are zero. Each payment settles at least one person, so there are at most n - 1. It costs O(n log n).

It is not always the minimum. Groups that add up to zero among themselves save one payment each, and finding the most such groups is NP-hard. For a small group I could do it with bit masks.
? {1-2} How do you add a new rule to a running system without editing old classes?
! The rule implements an existing interface and is registered in one place, such as a list in the start code or in the container. That place is edited, and it is the only one. Nothing is closed against every change.

I run the shared contract test against the new rule. In production, I turn it on with a flag for a small part of the users first.
? {2-3} A logger must never slow the service down. Which decisions do you make?
! Callers only put a line into a bounded queue. One thread writes to the targets, and it catches errors of each target, so a dead log server does not stop the file.

If the queue is full, I drop and count for normal logs, and block for audit logs. At shutdown, I stop accepting lines, write the rest, and wait with a time limit. A crash can still lose what is in memory, and I say that openly.
? {1-2} Do functions replace SOLID?
! They make some of it shorter. A function as a parameter is a strategy and an inverted dependency without an interface file. In Python or modern Java, I use a function when there is one operation and no state.

The questions stay the same: who changes this, what may vary, and what does the caller rely on? A function can break its contract just as a class can.
? {2-3} Dijkstra with a `switch` for shortest, fastest and cheapest: what is your criticism?
! The algorithm needs only one number for each edge. The meaning of this number changes for other reasons and more often. So I pass a cost function in, and "closed for trucks" is an infinite cost.

The contract is that a cost is never negative. The type does not show it, so the finder checks it and fails loudly. Without the check, the result would be a wrong route.
? {1-2} Which SOLID principle do you check first in a code review?
! Dependency inversion at the borders, because it decides if anything can be tested. If a rule creates its own database client or reads the clock, all other improvements are hard to prove.

After that, single responsibility: I read the class name and ask who would request a change. The other three I look for only where there are subtypes or interfaces.

@@sources
- Inversion of control containers and dependency injection, Martin Fowler | https://martinfowler.com/articles/injection.html
- The single responsibility principle, Robert C. Martin | https://blog.cleancoder.com/uncle-bob/2014/05/08/SingleReponsibilityPrinciple.html
- The open closed principle, Robert C. Martin | https://blog.cleancoder.com/uncle-bob/2014/05/12/TheOpenClosedPrinciple.html
- SOLID relevance, Robert C. Martin | https://blog.cleancoder.com/uncle-bob/2020/10/18/Solid-Relevance.html
- The wrong abstraction, Sandi Metz | https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction
- Yagni, Martin Fowler | https://martinfowler.com/bliki/Yagni.html
- Tell don't ask, Martin Fowler | https://martinfowler.com/bliki/TellDontAsk.html
- Class diagrams, Mermaid docs | https://mermaid.js.org/syntax/classDiagram.html
- Java docs: Properties | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Properties.html
- Java docs: Observable (deprecated) | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Observable.html
- Java docs: Executor | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/Executor.html
- Java docs: Comparator | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Comparator.html
- Java docs: AbstractList | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/AbstractList.html
- Java docs: FilterInputStream | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/io/FilterInputStream.html
- Java docs: InputStreamReader | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/io/InputStreamReader.html
- Java docs: Proxy | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/reflect/Proxy.html
- Java docs: Integer | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Integer.html
- Java docs: Calendar | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Calendar.html
- Java docs: HttpRequest | https://docs.oracle.com/en/java/javase/21/docs/api/java.net.http/java/net/http/HttpRequest.html
- Java docs: Runtime | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Runtime.html
- Java docs: FileVisitor | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/nio/file/FileVisitor.html
- Double-checked locking is broken, declaration | https://www.cs.umd.edu/~pugh/java/memoryModel/DoubleCheckedLocking.html
- Spring docs: dependency injection | https://docs.spring.io/spring-framework/reference/core/beans/dependencies/factory-collaborators.html
- Spring docs: bean scopes | https://docs.spring.io/spring-framework/reference/core/beans/factory-scopes.html
- Spring docs: proxying mechanisms | https://docs.spring.io/spring-framework/reference/core/aop/proxying.html
- SLF4J user manual | https://www.slf4j.org/manual.html
- Using middleware, Express docs | https://expressjs.com/en/guide/using-middleware.html
- Custom rules, ESLint docs | https://eslint.org/docs/latest/extend/custom-rules
- Iteration protocols, MDN | https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Iteration_protocols
- structuredClone, MDN | https://developer.mozilla.org/en-US/docs/Web/API/Window/structuredClone
- Introducing Hooks, React | https://legacy.reactjs.org/docs/hooks-intro.html
- Ariane 501 inquiry board report | https://www-users.cse.umn.edu/~arnold/disasters/ariane5rep.html
- kik, left-pad and npm, npm blog | https://blog.npmjs.org/post/141577284765/kik-left-pad-and-npm
- Deconstructing the monolith, Shopify | https://shopify.engineering/deconstructing-monolith-designing-software-maximizes-developer-productivity
- Stripe's payments APIs, the first ten years | https://stripe.com/blog/payment-api-design
- Next.js middleware bypass postmortem, Vercel | https://vercel.com/blog/postmortem-on-next-js-middleware-bypass
- Scientist, GitHub | https://github.blog/developer-skills/application-development/scientist/
- Fulfillment platform re-architecture, Uber | https://www.uber.com/blog/fulfillment-platform-rearchitecture/
- Design patterns interview questions, Educative | https://www.educative.io/blog/design-patterns-interview-questions
- Low-level design interview questions, Hyring | https://hyring.com/jobseeker-toolkit/interview-questions/technical/low-level-design
- Low-level design interview questions, Intellipaat | https://intellipaat.com/blog/interview-question/low-level-design-pattern-interview-questions
- Design patterns interview questions, GUVI | https://www.guvi.in/blog/top-design-patterns-interview-questions/
- Java interview questions: design patterns | https://viacheslavchernyshov.github.io/java-interview-questions-and-answers/questions/02-design-patterns/
- LLD interview questions for Java developers, VamsiLabs | https://vamsilabs.netlify.app/interview/lld-interview-questions/
- Perft results, Chess Programming Wiki | https://www.chessprogramming.org/Perft_Results
- LLD problems with likelihood, system design notes | https://nishchalnishant.gitbook.io/system-design/lld-problems/problems
- Frequently asked low-level design questions, DEV | https://dev.to/the_lazy_coder/most-frequently-asked-low-level-design-interview-questions-for-software-engineers-3p40
- Python docs: functools (lru_cache and threads) | https://docs.python.org/3/library/functools.html
- C++ reference: static local variables | https://en.cppreference.com/w/cpp/language/storage_duration.html
- doocs: LeetCode problem pages with levels | https://github.com/doocs/leetcode
