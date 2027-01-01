# How to make a lesson easy to follow

The reader is a beginner with modest English who wants to reach interview level. They read one lesson from top to bottom. They may open any lesson directly. Nothing may be lost: a lesson keeps all its facts, but each fact arrives when the reader is ready for it.

## 1. Improve the explanation
Read the lesson as this reader and stop at each place where you would be lost. The usual causes, and the cure:

| Cause | Cure |
|---|---|
| A word is used before it is explained | Explain it in the same sentence, in a few words |
| A step is missing between two sentences | Add the step: "because", "so", "this means" |
| A rule or a table comes before any example | Put one small, concrete example with real values in front |
| The reason is missing | Say which problem this solves, or what goes wrong without it |
| One paragraph holds several ideas | Split it. One idea for each paragraph |
| A list of terse notes | Turn the important ones into full sentences |

Leave good paragraphs alone. Do not make a lesson longer than it needs to be: at most about 15% more text. Short sentences, everyday words, active voice, no dashes as punctuation, no "simply", "just", "basically".

Never change: titles and order of lessons, quiz questions, interview questions, sources, code that you have not run, and facts (unless you checked a primary source).

## 2. Add movement where something moves
A diagram that plays helps when the lesson is about **something that travels, a state that changes, a race, or a failure over time**. It does not help for lists of commands, comparisons, calculations or coding rounds, or where a `seq` or `viz` block already shows the same thing. Most topics have 4 to 8 good places. It is right to add none to a lesson.

Prefer to give steps to a diagram that is already there. Replace a static `graph`, `cells` or `timeline` if the moving one shows the same and more. Place it directly after the sentence that raises the question, and let the next text continue from it.

Each diagram tells **one** story: a normal start, then the event, then the result, and often the fix. The reader must see the cause before the effect. Each caption says what happens and why it matters. It never only repeats the picture.

### A graph with steps
```
node App 1 0 0 server
node Stock row 1 0.5 store
node App 2 0 1 server
App 1 -> Stock row
App 2 -> Stock row
start Stock row: stock 1
step App 1 reads the row. One piece is left. | Stock row -> App 1: 1 | App 1: read 1
step App 2 reads the same row before App 1 has written. | Stock row -> App 2: 1 | App 2: read 1
step App 2 writes its old result and sells a piece that does not exist. | App 2 -> Stock row: write 0 | App 2: !sold
```
It stands in a fence named `graph`.

- `node Name column row picture`. Columns 0 to 2, rows 0 to 3, halves are allowed. Names have at most 18 characters and words of at most 11 letters. Pictures: `store`, `queue`, `user`, or a name from `tools/pics.js`. Two columns look best on a phone. An arrow may not cross a box.
- `A -> B` above the steps draws a way (`-->` dashed). Messages travel on it in both directions. These lines have no label.
- `start Name: a, b` is what a node holds before the first step.
- `step Caption. | action | action`. 3 to 9 steps, one or two sentences with at most 150 characters.

| Action | Meaning |
|---|---|
| `A -> B: text` | A message travels, text up to 20 characters |
| `A -x B: text` | The message gets lost on the way |
| `Name: a, *b, !c, ~d` | The node now holds exactly these items (up to 6, 18 characters each). `*` important, `!` wrong, `~` faint |
| `Name: -` | The node is empty now |
| `*Name` | Look here, in this step only |
| `!Name`, `~Name`, `+Name` | Broken, gone, normal again. This stays until you change it |

An item list replaces the old one, so repeat the items that stay. Work out the whole state after each step.

### A timeline with steps
Add lines such as `step 7 The dangerous gap: double load, old capacity.` to a `timeline` block. 7 is the time on its axis. The times grow. 3 to 9 steps.

### Cells with steps
When the rows of a `cells` block are states one after the other, add one `step Caption.` line for each row, in the same order. 3 to 9 rows.

## 3. Check
- `node tools/build.js --check 06-sql.md` checks the file.
- `node tools/build.js --steps 06-sql.md` prints every moving diagram as text, with the full state after each step. Read it line by line against the lesson: is the order possible? Is every value right? Is the cause shown before the effect? Does a failed part stay broken until it is repaired? Does nothing appear twice that exists once?
- A wrong animation is worse than none. If you are not sure, leave it out.
