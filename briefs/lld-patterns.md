@@ 0 | OOP foundations for the design round
Simple: Large programs are cut into objects. An object keeps some data together with the actions that may change it. So a rule such as "the balance is never below zero" lives in one place, and other code cannot break it. The plan for one kind of object is called a class.
Like: Medicine in an open box or behind a counter
- hand! > pill pill~ pill~ | The box is open. Everybody takes what they want, and the count is soon wrong. | Public data: any code can change it, and nothing checks the rule
- user > shield-check* > pill | Now a clerk stands at a counter, checks the rule and hands out the medicine. | Encapsulation: only the actions of the class (methods) change the data, and they keep the rule
- file-text > store store store | The same paper works in every pharmacy, however it stores its boxes. | Abstraction and polymorphism: one call, many types
Remember:
- Ask of each class which rule it protects. A public method that sets any value without a check protects nothing.
- Prefer "has a" to "is a". Inheritance builds a class on a parent class and ties it to the inner workings of the parent.
- If a child class replaces (overrides) a method, the real type of the object decides at run time which one runs.
Quiz: 0, 1, 3

@@ 1 | SOLID part 1: single responsibility and open/closed
Simple: Code that many people change breaks easily. Two rules help. First, a class should have one reason to change, so that a new layout cannot break a price. Second, you should be able to add a new kind of thing without editing the code that already works.
Like: One sheet of paper for a whole sports club
- paintbrush > file-text!=fees? | Training times, fees and phone list share one sheet. A new layout damages a fee. | One class with three reasons to change
- file-text=times file-text=fees file-text=phones | Now each group has its own sheet and changes only that one. | Single responsibility
- file-text* > folder file-text~ | A new sport is a new card in the folder. Nobody rewrites the old cards. | Open/closed: new types, old code stays
Breaks: Somebody must still add the new card to the index. In code, the one place that creates the objects changes too, and bug fixes are always allowed.
Remember:
- Ask who would request a change. If three groups could, the class probably has three jobs.
- The smell of a broken open/closed rule is the same `switch` (a choice between cases) on a type in many methods.
- With a class per type, new types are easy and new operations are hard. Ask which of the two will grow.
Quiz: 4, 5, 6

@@ 2 | SOLID part 2: Liskov, interface segregation, dependency inversion
Simple: The parts of a program rely on each other. Three rules keep that safe. A replacement must keep every promise of the original. Nobody should have to promise something they cannot do. And important rules should not depend on one exact tool, such as one database.
Like: A shop and its couriers
- truck truck!=no_returns | The usual courier also takes parcels back. The replacement refuses, and customers are stuck. | Liskov: a subtype (a class built on a parent) breaks the promise of its parent
- clipboard! > clipboard* clipboard* | One contract demanded delivery and returns from all. Now there are two short ones. | Interface segregation: several short interfaces (lists of promised methods)
- store > clipboard* truck truck | The shop writes the contract. Any courier who signs it can do the job. | Dependency inversion: the interface belongs to the business side
Breaks: A courier who cannot do something will say so. The compiler checks only names and types of methods, so broken promises need tests.
Remember:
- A subtype may accept more than its parent, but never less. It must not throw new surprises.
- Cut interfaces by what the callers need, not into one interface per method.
- Injection means that an object receives its parts from outside. Inversion means that it depends on an abstraction.
Quiz: 7, 9, 10

@@ 3 | Class diagrams, DRY, KISS, YAGNI and the Law of Demeter
Simple: Before you write code, draw the parts and show who knows whom. A drawing shows early what is missing. Four short rules then keep the design healthy: keep each piece of knowledge in one place, stay simple, build only what is needed now, and do not reach deep into other parts.
Like: Friends plan a house
- pencil > file-text!=no_door | On the plan they see at once that one room has no door. | A class diagram shows a missing link before any code
- house* construction~ | One wants a hall for guests who may come some day. They leave it out. | YAGNI: do not build for a guessed future
- file-text*=height | The height of the doors stands on one sheet, so two sheets cannot disagree. | DRY: one place for each piece of knowledge
- user > wrench*=caretaker | For water they ask the caretaker. They do not search the cellar themselves. | Law of Demeter: ask your direct neighbour
Breaks: A door and a shelf can have the same height by chance. DRY is about one piece of knowledge, and not about lines that look alike.
Remember:
- Ask "how many?" at both ends of each line. A book and its copies are two classes, or nobody could share a title.
- In class diagrams (UML), the triangle sits at the general type and the diamond at the owner. A filled diamond means "owns".
- Copying once is cheaper than a wrong shared helper. Extract when the third case shows what is really common.
Quiz: 2, 11, 12

@@ 4 | Creational patterns: factory, builder, singleton, prototype
Simple: A program has to create its objects somewhere. If this happens all over the code, every change is hard. A pattern is a known solution with a name. The patterns here give the creation a fixed place. It chooses the right kind, collects the options, hands out one shared object, or copies an existing one.
Like: Ordering in a pizza shop
- phone > pizza* | You say what you want. The kitchen picks the right recipe. | Factory: decides which class
- list-checks* > pizza | You tick size and extras. The form is checked before baking starts. | Builder: collects options, build() checks them
- chef-hat chef-hat flame* | The shop has one oven, and all cooks use it. | Singleton: one shared instance
- pizza > copy* | "The same as last time, but with olives." | Prototype: copy an object and change a little
Breaks: One oven per shop is not one per city. A singleton exists once in each running program, so several servers have several.
Remember:
- A factory decides which class. A builder collects how one object is configured.
- A singleton hides a dependency and disturbs tests. Better create one object at startup and pass it in.
- A shallow copy shares its inner lists with the original. A change in the copy then damages the original.
Quiz: 13, 14, 16

@@ 5 | Structural patterns: adapter, decorator, facade, proxy and more
Simple: Sometimes a piece of code should fit somewhere else or do a little more, but you do not want to change it. So you put another object around it. Adapter, decorator, proxy and facade are such wrappers. They look alike in code. The difference is the reason.
Like: A day in a foreign hotel
- plug > plug-zap* | Your plug does not fit into the wall. A small adapter sits between them. | Adapter: makes something fit
- shirt > umbrella* | It rains. You put on a jacket and take an umbrella. You are still the same guest. | Decorator: same interface, more behaviour
- id-card > lock* | A guard checks your card before the door opens. | Proxy: same interface, controls access
- bell* car utensils | One sentence at the front desk arranges the taxi and the dinner. | Facade: one simple entrance to many parts
Remember:
- The order of decorators matters. Compress first and then encrypt, because encrypted data hardly compresses.
- When a method calls another method of the same object, it skips the proxy. Extra work there, such as a transaction, is skipped too.
- Explain the reason and not only the name: make it fit, add something, control access, or hide complexity.
Quiz: 17, 18, 19

@@ 6 | Behavioural patterns 1: strategy, observer, command, state
Simple: Objects must work together without knowing too much about each other. Four patterns help with that. You can exchange how a step is done, tell many listeners about one event, store an action so that it can be undone, or let an object behave differently in each phase.
Like: An evening at the theatre
- bus* car~ | You choose how to get there: the cheap bus or the fast cab. | Strategy: someone outside picks the way
- megaphone > users* | "The doors are open." One message, and all your friends go in. | Observer: one event, many listeners
- ticket* > undo-2 | The booking is on a slip. A slip can wait, be repeated or be cancelled. | Command: an action stored as an object
- door-open* door-closed! | You come at seven and go in. You come at midnight and stay outside. | State: same call, different answer in each phase
Breaks: A play that you have seen cannot be undone, and neither can a sent mail. Then you need a new, opposite action.
Remember:
- Outside code picks a strategy. A state moves on by itself and knows which state may follow.
- A listener that never unsubscribes stays in memory. Let every subscription return a function that ends it.
- In an undo history, a new action clears the redo list.
Quiz: 20, 21, 22

@@ 7 | Behavioural patterns 2: template method, chain, iterator and others
Simple: You will meet these patterns mostly in frameworks, which are ready-made programs. One fixes the order of the steps, and you fill in the details. One sends a request through a row of checks, and each check may stop it. Others hand out the next item, put a speaker in the middle, or save a state for later.
Like: From the airport door to the landing
- ticket-check > shield-check* > door-open | First the ticket, then security, then the gate. Each one lets you pass or stops you. | Chain of responsibility, such as middleware
- list-ordered* > plane plane | Every flight follows the same list of steps. Only the details differ. | Template method: fixed order, open steps
- plane plane > radio* | Pilots talk to the tower and not to each other. | Mediator: one object in the middle knows the rules
Breaks: A passenger sees that nobody opens the gate. A web handler that neither answers nor passes on leaves the client waiting without a word.
Remember:
- In a chain, the order has a meaning. A route that stands above the login check is open to everybody.
- For undo, a command stores the small change. A memento stores the whole state, which is simple but may need much memory.
- A visitor is one class per operation. New operations are easy and new types hard. With normal classes it is the other way round.
Quiz: 23

@@ 8 | Choosing a pattern, lookalikes and refactoring a bad class
Simple: Pattern names do not help if you cannot choose. Start with what hurts in the code, such as the same condition in many methods, and take the smallest change that helps. Improving old code without changing what it does is called refactoring. You do it in small steps.
Like: Repairing a bus that drives every day
- bus > clipboard-list* | Before the work starts, you write down what works today, even the odd things. | Tests that record the present behaviour
- wrench > bus check* | You repair one part. Then you drive a short way and check that all still works. | Extract one part, run the tests, go on
- wrench* > paintbrush~=later | A wish for new colours has to wait until the repair is done. | Change behaviour later, in its own commit (one saved change)
Breaks: On a bus you see a missing door. In code, a lost rule shows up late. So let old and new code run side by side and compare the results.
Remember:
- Check first that the pain is real. One `switch` in one place needs no pattern.
- No tests? Record real inputs and outputs first, and compare after each step.
- Never mix a refactoring and a new feature in one commit.
Quiz: 24

@@ 9 | Two full design rounds: elevator and food delivery order
Simple: In both tasks you turn a short story into classes, and in both the trap is to mix two things. For lifts: which lift comes, and where that lift goes next. For a food order: how far the food is, and which rider has the order. Keep each pair apart.
Like: The two traps in small steps
- user=at_5 > arrow-down | A lift is going up to floor 6. Somebody on floor 5 wants to go down.
- arrow-up=6 > arrow-down*=5 | The lift passes 5, serves 6 first, turns, and then stops at 5.
- cooking-pot* bike* | Now the food order. The food is cooked while the app looks for a rider.
- tag=status user=rider | So the status describes only the food. The rider is a separate field.
Remember:
- Choosing a lift and moving a lift belong in two classes, because they change for different reasons.
- "Nearest first" can leave a far floor waiting forever. Go on in one direction while there are calls, then turn.
- Save a new status only if the old one is still the same. Otherwise two requests can overwrite each other.
Quiz: 25

@@ 11 | Design round: chess
Simple: Most people put all chess rules into the pieces. But one piece alone cannot know whether a move leaves its own king in danger. So the design has three layers. The movement rules know the directions, the board knows where everything stands, and the game knows whose turn it is.
Like: One move passes three questions
- castle=rook | A rook wants to move. May it go in this direction? The movement rules say yes.
- grid-3x3 > octagon-alert* | Is something in the way? The board knows, and the rook cannot jump over it.
- copy* > crown | Is my king safe afterwards? The game tries the move on a new board and looks.
- check* > history | The king is safe, so the move counts. The old board is kept for undo.
Remember:
- Put each rule where the knowledge is: in the piece, in the board or in the game.
- Look at the data first. Five of six pieces differ only in directions and in whether they slide, so a table is enough.
- A method that returns a new board makes the king check simple, and undo is one step back in the list.
Quiz: 26, 27

@@ 12 | Design round: two small games in 20 minutes
Simple: Tic-tac-toe and snake and ladder look easy, so the interviewer watches the details. Do you check a move before you change anything? Does the game end cleanly? And can you test it without luck, although one of the games uses dice?
Like: Three details that decide
- grid-3x3 > x* plus=max_4 | A mark can finish only lines through its own cell. So you update at most four counters, not the whole board.
- trending-up=ladder trending-down=snake > table* | A ladder jumps up and a snake jumps down. For the rules, both are one table from start to end.
- dice-5~ > list-ordered* | The dice comes from outside. In a test, a fixed list of rolls takes its place.
Remember:
- Do all checks before you change the state. A move that is refused must leave the game as it was.
- Pass chance and time in from outside. Then a test decides what happens.
- Do not print in the game logic. Return a result, so that a screen or a test can use it.
Quiz: 28, 29

@@ 13 | Design round: a rate limiter as a library
Simple: A rate limiter refuses a user who calls too often. To write one as a class, you solve three problems: how you divide the jobs, how the time comes in, and what happens when several threads, the workers inside a program, ask at the same moment.
Like: A jar with tokens for rides
- user > coins*=2 | A child has a jar with two tokens. Each ride costs one. | Token bucket: a short burst is allowed
- hourglass > coins=+1 | After some time a new token comes, but the jar never holds more than two. | The bucket fills at a fixed rate
- x! clock* | The jar is empty. The helper says no, and when to come back. | The answer holds "allowed" and the waiting time
- user user coins!=1 | Two helpers look at the same time, see one token, and both say yes. | A race: reading and taking must be one step
Breaks: Nobody fills a token bucket in the background. At the next request, the program calculates how many tokens came since the last one.
Remember:
- Read, compare and subtract must happen as one step, or more requests pass than allowed.
- Use a clock that only goes forward. The normal clock can be corrected and jump back.
- Forget idle users only after the time a bucket needs to fill. Otherwise they come back to a full bucket too early.
Quiz: 30, 31

@@ 14 | Design round: a library with loans, reservations and fines
Simple: A library seems easy until a book comes back while somebody is waiting for it. If the program marks it as free, even for a moment, another visitor can take it. So there must be a third state between "free" and "on loan": held for one person.
Like: One copy, three people
- book > user=Asha | Asha borrows the only copy for 14 days.
- user=Ben > list-ordered* | Ben wants the same title and joins the waiting line for it.
- book > lock*=for_Ben | Asha brings the book back. In the same step it is held for Ben.
- user=Chen > hand! | Chen asks at the desk before Ben comes, and does not get it.
Remember:
- People borrow a copy, but they wait for a title. So a copy has a state, and the waiting line belongs to the title.
- A hold needs an end date. If Ben never comes, the next person in the line must get the book.
- Calculate a fine when the book comes back and store it. A later price change must not touch it.
Quiz: 32

@@ 15 | Patterns in Python, Java and C++: what the language already gives you
Simple: A pattern is a known solution with a name. Many patterns filled a gap in the languages of 1994. Python, Java and C++ have closed many of these gaps, so several classes can now be one line. The names are still useful. They tell others why the code looks as it does.
Like: A phone replaces a bag of tools
- camera map flashlight calculator | Travellers used to carry a tool for each job. | Patterns written by hand, with a class for each part
- smartphone* | Today one phone does all of it. | Language features: a function is a strategy, `yield` is an iterator
- user > camera* | For a wedding, people still bring a real camera. | With many optional fields, the builder class still wins in Java
Breaks: A phone works the same everywhere. Languages differ: a forgotten listener is a leak in Java and Python, but in C++ it can mean a call to a destroyed object.
Remember:
- Say the name of the pattern and its usual form in your language. In Python, a strategy is a function.
- In C++, a `static` variable inside a function is created once. Other threads wait until it is ready.
- In Java, write no `default` in a `switch` over a sealed type. Then a missing case does not compile.
Quiz: 33

@@ 16 | SOLID coding round: five classes to repair
Simple: You get code that works but is hard to change, and you have to repair it. Three things decide the grade. Do you name the problem before you type? Do you keep the behaviour? Do you stop in time? Too many small classes are a mistake as well.
Like: A checkout gets repaired
- shopping-cart! > credit-card database mail | One method adds the tax, charges the card, saves the order and sends the mail.
- eye > check*=test | You say what is wrong, and write a test for what the code does today.
- list-ordered* > plug plug plug | One short method keeps the order of the steps. Card, database and mail come in from outside.
Remember:
- Pass the clock, the waiting and the mail sender in from outside. Then the test needs no network and no time.
- Write one test for the promises of an interface, a contract test. Run it against every class that implements it.
- Keep interfaces at the borders, such as database, network and time. A plain calculation needs none.
Quiz: 35, 36, 39

@@ 17 | Mixed rounds: SOLID, algorithms and threads in one task
Simple: Some interview tasks grow while you work. You write a small store with limited space, called a cache. Then the interviewer wants another rule for what to remove. Then many threads, workers inside one program, use it at once. Start with a version that runs, and keep what may change in one place.
Like: A cache grows in four steps
- box=full > trash-2 | The cache is full. It removes the entry that was not used for the longest time.
- box > shuffle*=rule | Somebody wants another rule. Now a separate policy object names the key to remove.
- users > lock* | Many threads come. One lock covers the data and the policy together.
- check* check* | The last question is how you test it: each rule alone, then eight threads at once.
Remember:
- Two parts that are safe alone are not safe together. If both must hold the same keys, one lock covers both.
- Do not round each share of a bill alone. Round the running total, and no cent gets lost.
- Check what is passed in. A route finder must refuse a negative cost, or it gives wrong routes without an error.
Quiz: 34, 37, 38
