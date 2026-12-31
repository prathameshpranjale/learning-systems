short: Two people edit the same text at the same moment. OT corrects the position of each edit, a CRDT gives each letter a permanent ID. Both make sure that all copies end with the same text.
lessons: case-studies/21, distributed-systems/5
---
## In plain words
You and a friend each have a printed copy of the same list. Your friend writes: "Cross out line 5." But in the meantime you have added a new line at the top. If you cross out line 5 on your paper, you hit the wrong one. You can calculate: "I added one line above, so my friend means line 6." Or every line gets a permanent name at the start, and your friend writes "cross out line K7".

The first way is **operational transformation** (OT): change the position in an edit to account for edits that its author had not seen. The second way is a **CRDT** (conflict-free replicated data type): data with stable IDs and a merge rule, so that every order of merging gives the same result.

## Why it exists
A shared editor must show your own letter at once, without asking a server. So each copy changes alone for a short time, and two edits can be **concurrent**: neither author knew of the other edit.

Simple answers fail. Saving the whole text means that the last save deletes the other person's work. A lock lets only one person type. Sending only the change, such as "insert at 3", is small and fast, but the position is only right in the text that the author saw.

So the goal has two parts. **Convergence**: all copies that have received the same edits show the same text. **Intention**: the edit does what its author meant. Deleting everything also converges, so the first part alone is not enough.

## How it works
### OT: correct the position
The function `transform(op, done)` answers: "`done` was already applied, and the author of `op` did not know it. What must `op` look like now?"

| Already done | My edit is behind it | Same position |
|---|---|---|
| One letter inserted | Move 1 to the right | My delete: move 1 right. My insert: a fixed rule, such as the lower user number comes first |
| One letter deleted | Move 1 to the left | My delete: do nothing, the letter is gone. My insert: no change |

An edit in front of the finished one does not change.

How does the server know what an author had not seen? It numbers all edits: 1, 2, 3. This number is the **revision**. A client sends "insert `l` at 3, based on revision 7". If the server is already at 9, it transforms the edit over 8 and 9 and stores it as 10. A client has unfinished work too: letters that are on the screen but not yet confirmed. It transforms each arriving edit over them, and them over the arriving edit. Many clients keep only one message on the way, which makes this simpler.

```seq
Asha -> Asha: show insert l at 3
Ben -> Ben: show delete at 0
Ben -> Server: delete at 0
Asha -> Server: insert l at 3
note: the server took Ben first, so Asha's edit moves to 2
Server -> Ben: insert l at 2
Server -> Asha: delete at 0
```

### CRDT: names, not positions
Each letter gets an ID that nobody else can create: a counter plus the number of the user. An insert says "letter `l`, ID 51, behind letter 30". A delete marks the letter as dead. The mark is called a **tombstone**. The letter must stay, because a late edit may still refer to it.

```tree
start
  H, ID 52
  h, ID 10 (dead)
    e, ID 20
      l, ID 30
        l, ID 51
        o, ID 40
          ?, ID 62
          !, ID 61
```

To show the text, walk through the tree from top to bottom and skip dead letters. Letters with the same parent stand in order of their ID, largest first. That is why Asha's `l` (51) stands before `o` (40): a newer letter goes directly behind its parent. If a parent has not arrived yet, the insert waits for it. Merging two copies is the union of their letters and their tombstones. A union does not depend on the order, and doing it twice changes nothing.

The counter is a Lamport clock: a new ID is always larger than all IDs its author has seen. See [[vector-clock|Lamport and vector clocks]].

## Worked example
Both start with `helo`. Asha inserts the missing `l` at position 3. Ben deletes the `h` at position 0. The program below prints both rows.

| Copy | First | Then, position unchanged | Then, transformed |
|---|---|---|---|
| Asha | insert at 3: `hello` | delete at 0: `ello` | delete at 0: `ello` |
| Ben | delete at 0: `elo` | insert at 3: `elol` | insert at **2**: `ello` |

The same start with IDs. The letters h, e, l, o have the IDs 10, 20, 30, 40. The last digit is the user, and 0 is the original text.

| User | Edit | Sent as |
|---|---|---|
| Asha (1) | second l | ID 51, `l`, behind 30 |
| Asha (1) | ! at the end | ID 61, `!`, behind 40 |
| Ben (2) | removes h | dead: 10 |
| Ben (2) | H at the start | ID 52, `H`, behind the start |
| Ben (2) | ? at the end | ID 62, `?`, behind 40 |

`!` and `?` have the same parent, 40. The larger ID comes first, so both copies show `Hello?!`. Eight letters are stored, seven are visible.

## In code
OT for single letters. The program first repeats the example above. Then it tries all 81 pairs of single edits on `helo` in both orders, and counts how often both copies are equal.

```python
def apply(text, op):                       # op: (position, letter, user), "" means delete
    p, ch, _ = op
    return text if p < 0 else text[:p] + ch + text[p + (ch == ""):]

def transform(op, done):
    (p, ch, user), (q, other, by) = op, done
    if p < 0 or q < 0: return op           # -1: nothing to do
    if other:                              # a letter was inserted at q
        moves = q < p or (q == p and (not ch or by < user))
        return (p + 1, ch, user) if moves else op
    if q < p: return (p - 1, ch, user)
    return (-1, ch, user) if q == p and not ch else op   # both deleted the same letter

def edit(i, ch, user):                     # 0 to 4: insert there, 5 to 8: delete at 0 to 3
    return (i, ch, user) if i < 5 else (i - 5, "", user)

TEXT = "helo"
asha, ben = (3, "l", 1), (0, "", 2)
print("asha's copy:", apply(apply(TEXT, asha), transform(ben, asha)))
print("ben's copy, position unchanged:", apply(apply(TEXT, ben), asha))
print("ben's copy, transformed:", apply(apply(TEXT, ben), transform(asha, ben)))

raw = good = 0
for i in range(9):
    for j in range(9):
        a, b = edit(i, "X", 1), edit(j, "Y", 2)
        ta, tb = apply(TEXT, a), apply(TEXT, b)
        raw += apply(ta, b) == apply(tb, a)
        good += apply(ta, transform(b, a)) == apply(tb, transform(a, b))
print(f"equal copies: {raw} of 81 without transform, {good} of 81 with it")
```

```java
public class Main {
    record Op(int p, String ch, int user) {                    // "" means delete, p = -1 nothing
        Op at(int q) { return new Op(q, ch, user); }
    }
    static String apply(String t, Op op) {
        if (op.p < 0) return t;
        int p = Math.min(op.p, t.length());                    // a wrong position can be too large
        int next = op.ch.isEmpty() ? Math.min(p + 1, t.length()) : p;
        return t.substring(0, p) + op.ch + t.substring(next);
    }
    static Op transform(Op op, Op done) {
        if (op.p < 0 || done.p < 0) return op;
        boolean delete = op.ch.isEmpty();
        if (!done.ch.isEmpty()) {                              // a letter was inserted
            boolean moves = done.p < op.p || (done.p == op.p && (delete || done.user < op.user));
            return moves ? op.at(op.p + 1) : op;
        }
        if (done.p < op.p) return op.at(op.p - 1);
        return done.p == op.p && delete ? op.at(-1) : op;      // both deleted the same letter
    }
    static Op edit(int i, String ch, int user) {   // 0 to 4: insert there, 5 to 8: delete at 0 to 3
        return i < 5 ? new Op(i, ch, user) : new Op(i - 5, "", user);
    }

    public static void main(String[] args) {
        String text = "helo";
        Op asha = new Op(3, "l", 1), ben = new Op(0, "", 2);
        System.out.println("asha's copy: " + apply(apply(text, asha), transform(ben, asha)));
        System.out.println("ben's copy, position unchanged: " + apply(apply(text, ben), asha));
        System.out.println("ben's copy, transformed: "
            + apply(apply(text, ben), transform(asha, ben)));

        int raw = 0, good = 0;
        for (int i = 0; i < 9; i++) for (int j = 0; j < 9; j++) {
            Op a = edit(i, "X", 1), b = edit(j, "Y", 2);
            String ta = apply(text, a), tb = apply(text, b);
            if (apply(ta, b).equals(apply(tb, a))) raw++;
            if (apply(ta, transform(b, a)).equals(apply(tb, transform(a, b)))) good++;
        }
        System.out.printf("equal copies: %d of 81 without transform, %d of 81 with it%n",
            raw, good);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>
using std::string;

struct Op { int p; string ch; int user; };                     // "" means delete, p = -1 nothing

string change(string t, const Op& op) {
    if (op.p < 0) return t;
    int p = std::min(op.p, static_cast<int>(t.size()));        // a wrong position can be too large
    return op.ch.empty() ? t.erase(p, 1) : t.insert(p, op.ch);
}
Op transform(Op op, const Op& done) {
    if (op.p < 0 || done.p < 0) return op;
    bool del = op.ch.empty();
    if (!done.ch.empty()) {                                    // a letter was inserted
        if (done.p < op.p || (done.p == op.p && (del || done.user < op.user))) op.p++;
    } else if (done.p < op.p) op.p--;
    else if (done.p == op.p && del) op.p = -1;                 // both deleted the same letter
    return op;
}
Op edit(int i, const string& ch, int user) {       // 0 to 4: insert there, 5 to 8: delete at 0 to 3
    return i < 5 ? Op{i, ch, user} : Op{i - 5, "", user};
}

int main() {
    const string text = "helo";
    Op asha{3, "l", 1}, ben{0, "", 2};
    std::cout << "asha's copy: " << change(change(text, asha), transform(ben, asha)) << "\n"
              << "ben's copy, position unchanged: " << change(change(text, ben), asha) << "\n"
              << "ben's copy, transformed: " << change(change(text, ben), transform(asha, ben))
              << "\n";
    int raw = 0, good = 0;
    for (int i = 0; i < 9; i++) for (int j = 0; j < 9; j++) {
        Op a = edit(i, "X", 1), b = edit(j, "Y", 2);
        string ta = change(text, a), tb = change(text, b);
        raw += change(ta, b) == change(tb, a);
        good += change(ta, transform(b, a)) == change(tb, transform(a, b));
    }
    std::cout << "equal copies: " << raw << " of 81 without transform, " << good
              << " of 81 with it\n";
}
```

```go
package main

import "fmt"

type Op struct {
	p    int    // -1: nothing to do
	ch   string // "" means delete
	user int
}

func apply(t string, op Op) string {
	p := min(op.p, len(t)) // a wrong position can be too large
	if p < 0 {
		return t
	} else if op.ch == "" {
		return t[:p] + t[min(p+1, len(t)):]
	}
	return t[:p] + op.ch + t[p:]
}

func transform(op, done Op) Op {
	del := op.ch == ""
	switch {
	case op.p < 0 || done.p < 0:
	case done.ch != "": // a letter was inserted
		if done.p < op.p || (done.p == op.p && (del || done.user < op.user)) {
			op.p++
		}
	case done.p < op.p:
		op.p--
	case done.p == op.p && del:
		op.p = -1 // both deleted the same letter
	}
	return op
}

func edits(c string, u int) []Op { // 5 places to insert, 4 letters to delete
	return []Op{{0, c, u}, {1, c, u}, {2, c, u}, {3, c, u}, {4, c, u},
		{0, "", u}, {1, "", u}, {2, "", u}, {3, "", u}}
}

func main() {
	text, asha, ben := "helo", Op{3, "l", 1}, Op{0, "", 2}
	fmt.Println("asha's copy:", apply(apply(text, asha), transform(ben, asha)))
	fmt.Println("ben's copy, position unchanged:", apply(apply(text, ben), asha))
	fmt.Println("ben's copy, transformed:", apply(apply(text, ben), transform(asha, ben)))
	raw, good := 0, 0
	for i := range 81 {
		a, b := edits("X", 1)[i/9], edits("Y", 2)[i%9]
		ta, tb := apply(text, a), apply(text, b)
		if apply(ta, b) == apply(tb, a) {
			raw++
		}
		if apply(ta, transform(b, a)) == apply(tb, transform(a, b)) {
			good++
		}
	}
	fmt.Printf("equal copies: %d of 81 without transform, %d of 81 with it\n", raw, good)
}
```

```js
const apply = (t, { p, ch }) => // '' means delete, p = -1 nothing
  p < 0 ? t : t.slice(0, p) + ch + t.slice(ch ? p : p + 1);

function transform(op, done) {
  if (op.p < 0 || done.p < 0) return op;
  if (done.ch) { // a letter was inserted
    const moves = done.p < op.p || (done.p === op.p && (!op.ch || done.user < op.user));
    return moves ? { ...op, p: op.p + 1 } : op;
  }
  if (done.p < op.p) return { ...op, p: op.p - 1 };
  return done.p === op.p && !op.ch ? { ...op, p: -1 } : op; // both deleted the same letter
}

const edit = (i, ch, user) => // 0 to 4: insert there, 5 to 8: delete at 0 to 3
  i < 5 ? { p: i, ch, user } : { p: i - 5, ch: '', user };

const text = 'helo';
const asha = { p: 3, ch: 'l', user: 1 }, ben = { p: 0, ch: '', user: 2 };
console.log("asha's copy:", apply(apply(text, asha), transform(ben, asha)));
console.log("ben's copy, position unchanged:", apply(apply(text, ben), asha));
console.log("ben's copy, transformed:", apply(apply(text, ben), transform(asha, ben)));

let raw = 0, good = 0;
for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
  const a = edit(i, 'X', 1), b = edit(j, 'Y', 2);
  const ta = apply(text, a), tb = apply(text, b);
  if (apply(ta, b) === apply(tb, a)) raw++;
  if (apply(ta, transform(b, a)) === apply(tb, transform(a, b))) good++;
}
console.log(`equal copies: ${raw} of 81 without transform, ${good} of 81 with it`);
```

```output
asha's copy: ello
ben's copy, position unchanged: elol
ben's copy, transformed: ello
equal copies: 12 of 81 without transform, 81 of 81 with it
```

**What differs between the languages.** "Position 3" is not the same everywhere. Python counts code points, Java and JavaScript count UTF-16 units, Go and `std::string` count bytes. One simple emoji takes 1, 2 or 4 places. If a JavaScript client and a Go server exchange positions, agree on one unit.

## What goes wrong
- **Copies differ for ever, without an error.** One missed or repeated edit is enough. Number the edits, give each an ID for [[idempotency]], and compare a hash of the text from time to time.
- **The tie rule is not the same everywhere.** "The one that arrived first wins" is different on each copy. Use a value that travels with the edit, such as the user number.
- **A CRDT document only grows.** Each letter needs an ID, and tombstones stay. A tombstone may go only when every copy has seen the delete.
- **Same text, but nonsense.** Two people repair the same word, and the result has both repairs. Equal does not mean good.
- **Used for the wrong data.** Two regions can both sell the last seat, and a CRDT counter then agrees on -1. A limit needs one decider for each seat, such as one leader. See [[raft]].

| Choose | When |
|---|---|
| Last write wins per field | Forms, properties of an object: two edits of one field are rare |
| OT with a server | Online text editor, and a server sees every edit |
| CRDT | Long offline work, or copies that merge without a server |

## One level deeper
**OT needs one or two guarantees.** The first, called TP1, is what the program tests: after two concurrent edits, both orders give the same text. The second, TP2, concerns three: an edit must come out the same if it is transformed over the other two in either order. Our `transform` breaks TP2. Text `abc`: user 1 inserts X at 2, user 2 inserts Y at 1, user 3 deletes the b. If the delete comes last, the text is `aYXc`. If it comes first, both inserts land at position 1, the tie rule puts user 1 first, and the text is `aXYc`. This is a *false tie*: X and Y were never at the same place, the delete only made it look so.

With a server this does no harm. Everybody follows the server's one order, and a client only has to swap its own unconfirmed edits with the server's edits. That is always a case of two sides, so TP1 is enough. Without a server you need TP2, and researchers later found counterexamples to many published solutions.

**CRDTs have their own subtle problem.** If two people type a word at the same place, some algorithms mix the letters: "cat" and "dog" become "cdaotg". This is called interleaving. In our tree, known as RGA, each letter hangs behind the previous one, so words that are typed forwards stay together.

**Real systems.** Google described OT as the basis of Google Docs in 2010. Yjs and Automerge are CRDT libraries. Yjs stores a run of letters typed together as one item, so the cost is far below one ID per letter. Figma took a middle way: its server keeps the last value for each property of each object, without OT and without a full CRDT.

All of them give [[eventual-consistency]]: the copies become equal when all edits have arrived.

## Check yourself
? Why is "insert at position 3" not enough information?
! The position belongs to the text that the author saw. An edit before that place moves it.

? Why may a CRDT not simply remove a deleted letter?
! Another copy may send "insert behind this letter" later. Without the tombstone nobody knows where that place is.

? Two users report different text in the same document, only in documents with emoji. What do you suspect?
! Different units for positions. The browser counts UTF-16 units, the server probably counts bytes or code points. After an emoji all positions differ.

? Your OT works with a server. A colleague wants to send edits directly between browsers to save time. What is the risk?
! Edits then arrive in different orders, and the transform must also satisfy TP2. Most simple transforms do not. Keep the server order, or change to a CRDT.
