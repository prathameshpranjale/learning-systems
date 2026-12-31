short: Normalization splits tables until each fact is stored in exactly one place. Then an update cannot leave two different versions of the same fact.
lessons: sql/5, sql/4, sql/12
---
## In plain words
You write the phone number of your dentist on ten different notes. The dentist gets a new number. You correct nine notes and forget one. Now two numbers exist, and in a year you will not know which one is right. If the number stood in one address book, and the notes said only "call the dentist", you would change one line.

**Normalization** is the same idea for tables. You look at which columns decide which other columns, and split a table until every fact is stored once, in the table where it belongs. The steps on the way are called **normal forms**.

## Why it exists
A wide table looks practical. All data is in one row, and no join is needed. The trouble starts with writes. Here is the sign-up list of a gym:

| member | email | class | title | trainer | phone | joined |
|---|---|---|---|---|---|---|
| 1 | ines@example.com | Y1 | Yoga | Lena | 555-01 | 3 May |
| 2 | omar@example.com | Y1 | Yoga | Lena | 555-01 | 4 May |
| 1 | ines@example.com | B2 | Boxing | Lena | 555-01 | 9 May |
| 2 | omar@example.com | S3 | Swimming | Paul | 555-02 | 9 May |

- **Update anomaly.** Lena's phone stands in three rows. An update that misses one leaves two answers.
- **Insert anomaly.** A new class without members has no row, so you cannot store it.
- **Delete anomaly.** Omar leaves the swimming class. With his row, the only record of Paul's phone is gone.

The cause is always the same: the table mixes facts about different things.

## How it works
The tool is the **functional dependency**. `trainer -> phone` means: if two rows have the same trainer, they must have the same phone. This is a rule of the business. You find it by asking people, not by looking at today's rows.

The next idea is the **closure**. Start with some columns, and add everything that they decide, again and again, until nothing new appears. If the closure contains all columns, the start is a key. This gives the candidate keys from the [[relational-model]].

```flow
List the dependencies > Find the keys > Find arrows that start elsewhere > Split there
```

The normal forms ask where an arrow starts:

| Form | Forbidden | Example |
|---|---|---|
| 1NF | Several values in one cell | `Yoga, Boxing` |
| 2NF | A non-key column depends on a **part** of a key | `member -> email` |
| 3NF | A non-key column depends on another non-key column | `trainer -> phone` |
| BCNF | Any arrow whose start does not contain a complete key | see "One level deeper" |

The forms build on each other. A table in 3NF is also in 2NF, and an arrow that breaks 2NF breaks the higher forms too.

To repair an arrow `X -> A`, move `A` into a table with the key `X`, and keep `X` in the old table as a foreign key.

```graph
node members 0 0 store
node signups 1 0 store
node classes 2 0 store
node trainers 3 0 store
signups -> members: member
signups -> classes: class
classes -> trainers: trainer
```

## Worked example
Give each column of the gym table a letter: **M**ember, **E**mail, **C**lass, **T**itle, t**R**ainer, **P**hone, **J**oined. The dependencies are:

- `M -> E`
- `C -> T` and `C -> R`
- `R -> P`
- `MC -> J`

**Find the key.** Compute the closure of M and C:

| Step | Rule | Closure |
|---|---|---|
| start | | M C |
| 1 | M -> E | M C E |
| 2 | C -> T, C -> R | M C E T R |
| 3 | R -> P | M C E T R P |
| 4 | MC -> J | M C E T R P J |

All seven columns, so MC is a key. M alone reaches only M E, and C alone reaches C T R P. No smaller key exists.

**Judge the arrows.** `M -> E`, `C -> T` and `C -> R` start at a part of the key: they break 2NF. `R -> P` starts outside the key: it breaks 3NF. `MC -> J` is fine.

**Split.** Members (M, E), classes (C, T, R), trainers (R, P), signups (M, C, J).

**Count.** Take 1,000 members, 40 classes, 10 trainers and 5,000 sign-ups. In the wide table, a trainer's phone stands on average in 5,000 / 10 = **500 rows**. After the split it stands in one. A new phone number is one write in place of 500.

## In code
The program does the steps above by itself. It gets the columns as letters and the dependencies as text, finds the keys with closures, and names the lowest normal form that each arrow breaks. The split itself is given by hand: the four small tables are checked in the same way as the wide one. The last table, `advice`, is explained in "One level deeper". A set of columns is a number in which each bit stands for one column.

```python
def check(name, cols, rules):
    def bits(s): return sum(1 << cols.index(c) for c in s)
    def text(m): return "".join(c for i, c in enumerate(cols) if m >> i & 1)
    fds = [(bits(r[:r.index(">")]), bits(c)) for r in rules.split() for c in r[r.index(">") + 1:]]

    def closure(m):
        old = -1
        while old != m:                       # repeat until nothing new appears
            old = m
            for x, a in fds:
                if m & x == x: m |= a
        return m

    full, keys = (1 << len(cols)) - 1, []
    for m in range(1, full + 1):              # a subset always has a smaller number
        if closure(m) == full and not any(m & k == k for k in keys):
            keys.append(m)
    prime = 0
    for k in keys: prime |= k                 # all columns that belong to some key

    print(f"{name}({cols}) keys:", *map(text, keys))
    for x, a in fds:
        if closure(x) == full: verdict = "ok"
        elif a & prime: verdict = "breaks BCNF"
        elif any(x & k == x for k in keys): verdict = "breaks 2NF"
        else: verdict = "breaks 3NF"
        print(f"  {text(x)} -> {text(a)}: {verdict}")

check("wide", "MECTRPJ", "M>E C>TR R>P MC>J")
check("members", "ME", "M>E")
check("classes", "CTR", "C>TR")
check("trainers", "RP", "R>P")
check("signups", "MCJ", "MC>J")
check("advice", "SCT", "SC>T T>C")
```

```java
import java.util.*;

public class Main {
    record Rule(int x, int a) {}

    static int bits(String cols, String s) {
        return s.chars().map(c -> 1 << cols.indexOf(c)).sum();
    }
    static String text(String cols, int m) {
        var sb = new StringBuilder();
        for (int i = 0; i < cols.length(); i++) if ((m >> i & 1) == 1) sb.append(cols.charAt(i));
        return sb.toString();
    }
    static int closure(int m, List<Rule> rules) {
        for (int old = -1; old != m; ) {              // repeat until nothing new appears
            old = m;
            for (Rule r : rules) if ((m & r.x()) == r.x()) m |= r.a();
        }
        return m;
    }

    static void check(String name, String cols, String ruleText) {
        var rules = new ArrayList<Rule>();
        for (String r : ruleText.split(" ")) {
            String[] side = r.split(">");
            for (String c : side[1].split(""))
                rules.add(new Rule(bits(cols, side[0]), bits(cols, c)));
        }
        int full = (1 << cols.length()) - 1, prime = 0;
        var keys = new ArrayList<Integer>();
        for (int m = 1; m <= full; m++) {             // a subset always has a smaller number
            final int set = m;
            if (closure(m, rules) == full && keys.stream().noneMatch(k -> (set & k) == k))
                keys.add(m);
        }
        for (int k : keys) prime |= k;                // all columns that belong to some key

        System.out.print(name + "(" + cols + ") keys:");
        for (int k : keys) System.out.print(" " + text(cols, k));
        System.out.println();
        for (Rule r : rules) {
            String verdict = closure(r.x(), rules) == full ? "ok"
                : (r.a() & prime) != 0 ? "breaks BCNF"
                : keys.stream().anyMatch(k -> (r.x() & k) == r.x()) ? "breaks 2NF" : "breaks 3NF";
            System.out.printf("  %s -> %s: %s%n", text(cols, r.x()), text(cols, r.a()), verdict);
        }
    }

    public static void main(String[] args) {
        check("wide", "MECTRPJ", "M>E C>TR R>P MC>J");
        check("members", "ME", "M>E");
        check("classes", "CTR", "C>TR");
        check("trainers", "RP", "R>P");
        check("signups", "MCJ", "MC>J");
        check("advice", "SCT", "SC>T T>C");
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

using Set = unsigned;                                  // one bit per column
struct Rule { Set x, a; };

Set closure(Set m, const std::vector<Rule>& rules) {
    for (Set old = ~m; old != m;) {                    // repeat until nothing new appears
        old = m;
        for (auto& r : rules) if ((m & r.x) == r.x) m |= r.a;
    }
    return m;
}

void check(const std::string& name, const std::string& cols, const std::string& text) {
    auto bits = [&](const std::string& s) {
        Set m = 0;
        for (char c : s) m |= 1u << cols.find(c);
        return m;
    };
    auto show = [&](Set m) {
        std::string s;
        for (size_t i = 0; i < cols.size(); i++) if (m >> i & 1) s += cols[i];
        return s;
    };
    std::vector<Rule> rules;
    std::istringstream in(text);
    for (std::string r; in >> r;) {
        auto cut = r.find('>');
        for (char c : r.substr(cut + 1)) rules.push_back({bits(r.substr(0, cut)), bits({c})});
    }
    const Set full = (1u << cols.size()) - 1;
    std::vector<Set> keys;
    Set prime = 0;                                     // all columns that belong to some key
    for (Set m = 1; m <= full; m++) {                  // a subset always has a smaller number
        bool bigger = std::ranges::any_of(keys, [&](Set k) { return (m & k) == k; });
        if (closure(m, rules) == full && !bigger) { keys.push_back(m); prime |= m; }
    }
    std::cout << name << "(" << cols << ") keys:";
    for (Set k : keys) std::cout << " " << show(k);
    std::cout << "\n";
    for (auto& r : rules) {
        bool part = std::ranges::any_of(keys, [&](Set k) { return (r.x & k) == r.x; });
        std::cout << "  " << show(r.x) << " -> " << show(r.a) << ": "
                  << (closure(r.x, rules) == full ? "ok" : r.a & prime ? "breaks BCNF"
                      : part ? "breaks 2NF" : "breaks 3NF") << "\n";
    }
}

int main() {
    check("wide", "MECTRPJ", "M>E C>TR R>P MC>J");
    check("members", "ME", "M>E");
    check("classes", "CTR", "C>TR");
    check("trainers", "RP", "R>P");
    check("signups", "MCJ", "MC>J");
    check("advice", "SCT", "SC>T T>C");
}
```

```go
package main

import (
	"fmt"
	"slices"
	"strings"
)

type Rule struct{ x, a int } // sets of columns, one bit per column

func closure(m int, rules []Rule) int {
	for old := -1; old != m; { // repeat until nothing new appears
		old = m
		for _, r := range rules {
			if m&r.x == r.x {
				m |= r.a
			}
		}
	}
	return m
}

func check(name, cols, text string) {
	bits := func(s string) (m int) {
		for _, c := range s {
			m |= 1 << strings.IndexRune(cols, c)
		}
		return m
	}
	show := func(m int) string {
		return strings.Map(func(c rune) rune {
			if m&bits(string(c)) == 0 {
				return -1 // drop this letter
			}
			return c
		}, cols)
	}
	var rules []Rule
	for _, r := range strings.Fields(text) {
		left, right, _ := strings.Cut(r, ">")
		for _, c := range right {
			rules = append(rules, Rule{bits(left), bits(string(c))})
		}
	}
	fmt.Printf("%s(%s) keys:", name, cols)
	full, prime, keys := 1<<len(cols)-1, 0, []int{}
	for m := 1; m <= full; m++ { // a subset always has a smaller number
		bigger := slices.ContainsFunc(keys, func(k int) bool { return m&k == k })
		if closure(m, rules) == full && !bigger {
			keys, prime = append(keys, m), prime|m // prime: columns that belong to some key
			fmt.Print(" ", show(m))
		}
	}
	fmt.Println()
	for _, r := range rules {
		verdict := "breaks 3NF"
		if closure(r.x, rules) == full {
			verdict = "ok"
		} else if r.a&prime != 0 {
			verdict = "breaks BCNF"
		} else if slices.ContainsFunc(keys, func(k int) bool { return r.x&k == r.x }) {
			verdict = "breaks 2NF"
		}
		fmt.Printf("  %s -> %s: %s\n", show(r.x), show(r.a), verdict)
	}
}

func main() {
	check("wide", "MECTRPJ", "M>E C>TR R>P MC>J")
	check("members", "ME", "M>E")
	check("classes", "CTR", "C>TR")
	check("trainers", "RP", "R>P")
	check("signups", "MCJ", "MC>J")
	check("advice", "SCT", "SC>T T>C")
}
```

```js
function check(name, cols, ruleText) {
  const bits = s => [...s].reduce((m, c) => m | (1 << cols.indexOf(c)), 0);
  const text = m => [...cols].filter((_, i) => (m >> i) & 1).join('');
  const rules = ruleText.split(' ').flatMap(r => {
    const [left, right] = r.split('>');
    return [...right].map(c => ({ x: bits(left), a: bits(c) }));
  });
  const closure = m => {
    for (let old = -1; old !== m;) {          // repeat until nothing new appears
      old = m;
      for (const { x, a } of rules) if ((m & x) === x) m |= a;
    }
    return m;
  };

  const full = (1 << cols.length) - 1, keys = [];
  for (let m = 1; m <= full; m++) {           // a subset always has a smaller number
    if (closure(m) === full && !keys.some(k => (m & k) === k)) keys.push(m);
  }
  const prime = keys.reduce((p, k) => p | k, 0);   // all columns that belong to some key

  console.log(`${name}(${cols}) keys:`, ...keys.map(text));
  for (const { x, a } of rules) {
    const verdict = closure(x) === full ? 'ok'
      : a & prime ? 'breaks BCNF'
      : keys.some(k => (x & k) === x) ? 'breaks 2NF' : 'breaks 3NF';
    console.log(`  ${text(x)} -> ${text(a)}: ${verdict}`);
  }
}

check('wide', 'MECTRPJ', 'M>E C>TR R>P MC>J');
check('members', 'ME', 'M>E');
check('classes', 'CTR', 'C>TR');
check('trainers', 'RP', 'R>P');
check('signups', 'MCJ', 'MC>J');
check('advice', 'SCT', 'SC>T T>C');
```

```output
wide(MECTRPJ) keys: MC
  M -> E: breaks 2NF
  C -> T: breaks 2NF
  C -> R: breaks 2NF
  R -> P: breaks 3NF
  MC -> J: ok
members(ME) keys: M
  M -> E: ok
classes(CTR) keys: C
  C -> T: ok
  C -> R: ok
trainers(RP) keys: R
  R -> P: ok
signups(MCJ) keys: MC
  MC -> J: ok
advice(SCT) keys: SC ST
  SC -> T: ok
  T -> C: breaks BCNF
```

**What differs between the languages.** The bit operators are the same everywhere, but their priority is not. In Python and Go, `m & x == x` means `(m & x) == x`. In Java, C++ and JavaScript the comparison comes first, so the brackets are necessary. Java refuses to compile without them. C++ and JavaScript accept the wrong version, although `-Wall` warns in C++.

## What goes wrong
- **History is "normalized" away.** An invoice reads the price from `products`. The price changes, and old invoices change too. The price on the day of sale is a different fact, so it belongs in the invoice line.
- **A list in one cell.** `tags = 'red,blue'` breaks 1NF. A search for one tag must read every row, and no foreign key can check the values. Use a table with one row per tag.
- **A generated id hides the problem.** Somebody adds an `id` to the wide table. The key has one column now, so 2NF seems to be fine. But (member, class) is still a candidate key, and the normal forms look at all of them. The phone still stands in 500 rows.
- **Too many small tables.** Country codes, titles and yes/no values each get a table, and one page needs twelve joins. A short fixed list can be a `CHECK` constraint.
- **Dependencies guessed from data.** Today each trainer has one phone. Next month somebody has two. Ask about the rule before you split.

| Choose | When |
|---|---|
| 3NF or BCNF | The default for tables that the application writes to |
| Copies on purpose, see [[denormalization]] | A measured read problem, with a plan for keeping the copies correct |

## One level deeper
**The exact rule.** Take each arrow `X -> A` where A is not already a part of X. 3NF asks for one of two things: X contains a key, or A belongs to some candidate key. BCNF removes the second excuse. X must contain a key, always. A set of columns that contains a key is called a **superkey**.

**Where the two differ.** Take `advice(student, course, teacher)`. Each teacher gives one course, so `T -> C`. A student has one teacher per course, so `SC -> T`. The keys are SC and ST. The arrow `T -> C` does not start at a key, but C belongs to one. So the table is in 3NF and not in BCNF, and the course of a teacher is still stored many times.

**The price of BCNF.** Split it into `(teacher, course)` and `(student, teacher)`. Each fact now stands once. But the rule "one teacher per student and course" touches both tables, and no simple key can enforce it. This is why 3NF exists: you can always reach 3NF without losing a rule. For BCNF you cannot.

**A split must be lossless.** After a [[sql-join|join]], you must get exactly the old rows back. This works when the shared column is a key of one of the two parts. A split into (member, class) and (class, joined) shares only `class`, and the join invents pairs that never existed.

**Speed.** Normal forms are about correct writes, not about slow reads. Small rows even help, because more of them fit into one page of the [[buffer-pool]]. A join over an index is often cheap enough.

## Check yourself
? What is the goal of normalization in one sentence?
! Each fact is stored in one place, so that inserts, updates and deletes cannot create contradictions.

? A table has the key (order, product) and a column `product_name`. Which normal form is broken?
! 2NF. The name depends only on `product`, which is a part of the key. Move it to a table `products`.

? Can a table with a key of only one column break 2NF?
! No, if that column is its only candidate key. Such a key has no smaller part. It can still break 3NF, when one non-key column decides another.

? A report shows two different phone numbers for the same trainer. What does this tell you about the schema?
! The phone is stored in several rows, and an update did not reach all of them. Move trainers into their own table with the trainer as the key. Before that, find the trainers with more than one number, and ask which one is right.

? Your table is in 3NF but not in BCNF. Do you split it?
! It depends on what you lose. If the split keeps all rules enforceable, yes. If a rule would then need two tables, it may be better to stay in 3NF and accept a little repetition.
