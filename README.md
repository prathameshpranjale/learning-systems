# Learning Systems

Open `index.html` in a browser (double-click it). It works offline.

- `notes/`: all lessons, quizzes and interview questions as plain Markdown. You can read and edit these.
- `app/`: the interface, plus `vendor/sql-asm.js` (sql.js 1.10.3, MIT licence) for the SQL lab.
- `tools/build.js`: rebuilds the app after you edit the notes. Run `node tools/build.js`.

Progress is stored in the browser you use, also the “Solved” marks of the coding problems and the “Understood” marks of the concepts. Clearing site data or changing browser resets it.

## Note format
`@@lesson Title` starts a lesson, `@@quiz` a quiz and `@@qa` the interview questions.
In a quiz, `?` is the question, `-` a wrong option, `+` the correct one and `!` the explanation.
Each interview question starts with a level: `? {0-1} ...`, `{1-2}` or `{2-3}` years. Add `*` (`{0-1*}`) if it is asked often.
`@@sources` lists the pages used: `- Name | https://...`

Add new lessons and questions at the end of their section. Progress is stored by position, so reordering mixes it up.
Check one file with `node tools/build.js --check 02-dns.md`.

## Coding problems
A fence with `problems` lists them, one per line: `146 | LRU Cache | lru-cache | Medium core | key idea | follow-up`.
The parts are the LeetCode number, the title, the last part of the LeetCode address, the level (`Easy`, `Medium` or `Hard`, then `core` for “Do first”, then `premium`), the key idea and an optional follow-up.
A task that is not on LeetCode has a short id of its own, such as `t-pool`, and `-` instead of the address.
The page “Coding problems” collects them from all lessons. “Solved” is stored by number or id, so rows may move. The same problem in two lessons needs the same title, address and level.

## Plain words
Each lesson opens with a brief in plain words: a few simple sentences and a short picture story. It ends with three points to remember and a quick check. The texts are in `briefs/<topic>.md`, and `briefs/GUIDE.md` explains the format and how to review them. The build attaches them by lesson number and title, and stops if they do not match.
`node tools/build.js --quiz dns` lists the lessons and quiz questions of a topic, `node tools/build.js --brief dns` checks its file.
Answers of the quick check are saved in `due`. A question comes back in the daily review after 3, 7, 21 and then 60 days, or the next day after a mistake.

## Check the site
`node tools/check.mjs d` opens every lesson and concept in headless Chrome (`d` desktop, `t` tablet in the dark theme, `p` phone). It plays each sequence diagram to its end, looks for errors and for pages that are too wide, and tries the quick check and the daily review. `node tools/check.mjs p 1/3` checks one third, so that parts can run at the same time.

## Concepts
A concept page explains one idea in depth. `concepts/_graph.txt` lists all concepts, one per line: id, name, topic, what it builds on, see also, and the words that open it. “Go deeper” is worked out from “builds on”.
`concepts/<id>.md` is the page. `concepts/lru.md` is a good example. Each page has the same eight sections and the same program in Python, Java, C++, Go and JavaScript, followed by one `output` block, because all of them print the same.
Write `[[lru]]` or `[[lru|eviction]]` to link to a concept. Known words in lessons become links by themselves. `~word` works only in the home topic, `word@sql,java` only in these topics, and `word=` has no plural. If a word means something else in a topic, add a line to `concepts/_words.txt`.
Check one page with `node tools/build.js --concept lru`. The build writes `app/concepts.js` (names, links, short texts) and `app/c/<topic>.js` (the pages, loaded when they are needed).

## Run it on localhost
Double-click `start.bat`, or run `node tools/serve.js`, then open http://localhost:4321.
Progress at this address is separate from progress saved when opening `index.html` directly.

## Visuals
Diagrams are fenced blocks in the notes: `seq`, `flow`, `graph`, `layers`, `bars`, `fields`, `timeline`, `tree` and `cells` (see `tools/diagrams.js`).
Each lesson ends with a `real` card: `Where:`, `Problem:`, `Fix:` and an optional `Story: text | https://source`.
Interactive visuals use a fence with `viz` and a name, such as `viz joins`. They live in `app/viz.js`, `app/viz-deep.js` (the low-level topics) and `app/viz-dsa.js` (the algorithms, one shared step player).
In these files, each line that starts with two spaces and `V.name = ` makes the name available to the notes. The logic is in `L`, so it can be tested without a page.

### Moving diagrams

`step` lines inside a `graph`, `cells` or `timeline` block turn it into a diagram that plays, with one caption for each step. The rules are in `briefs/LESSONS.md`. `node tools/build.js --steps <file.md>` prints every step as text, so that it can be compared with the lesson.

## Accounts (optional)

`app/sync.js` copies progress to one Firestore record for each person who signs in with Google. The browser always keeps its own copy, and the site works without an account and as a local file. `app/firebase-config.js` holds the public address of the Firebase project; `null` turns accounts off. `firebase/firestore.rules` holds the access rules. They take effect only after they are published in the Firebase console. Never put a service account key into this folder. The record holds only progress, no name or email address. Saving is automatic, at most every 30 seconds, and only one tab of a browser saves at a time.

## Code blocks
Blocks tagged `python`, `java`, `cpp`, `c`, `go`, `js` or `rust` get a language label and coloured keywords on a dark panel (see `tools/highlight.js`). `sql`, `json` and `bash` blocks get a label too, but never become language tabs.
Put blocks in different languages directly after each other, with only blank lines between them, and they become tabs. The chosen language is remembered for all lessons.
All other blocks (`bash`, `sql`, `yaml`, `dockerfile`, no tag) stay plain.

## Menu and page list
The study plan is the list `PLAN` at the top of `app/app.js`. It decides the order and headings of the menu, the home page and the mock test. A new topic needs its id there: the file name without the number, such as `caching` for `16-caching.md`. Topics without a notes file are skipped. `SHORT` holds the short names for the menu, and `MAP` decides where a topic stands in the drawing on the home page.
A lesson with four or more `##` headings gets an “On this page” list. It is at the side on wide screens and folded at the top on small ones.

## Theme
The course is drawn as one system with seven areas. Each area has a colour (`data-zone` in `app/app.js`), and that colour follows its topics through the menu, the home page, the lessons and the quiz. Everything else is neutral.
All colours, sizes and spaces are variables at the top of `app/style.css`, once for each theme. Use these variables in new diagrams and visuals, never a fixed colour.
Three meanings stay the same everywhere: amber is "look here now", red is a mistake or a loss, green is right. Red and green always come with a word, a sign or another border too.
The fonts (Mona Sans, JetBrains Mono) are inside `app/fonts.css` and the icons (Lucide) inside `app/icons.js`, so the site needs no internet. Their licences are in `app/licenses`.
Ctrl+K or `/` opens the search.
