short: equals says when two objects count as the same. hashCode gives a number that helps a hash table find them fast. Both must follow the same rule, or a map loses its entries.
lessons: java/6, java/8, java/22
---
## In plain words
A cloakroom has 16 hooks. The number of the hook follows from your name. When you come back, the clerk works out the hook again, goes there and compares the names on the coats. If the rule gives another hook on the second visit, your coat is there, but nobody finds it.

`hashCode` chooses the hook. `equals` compares the names. The rule between them is short: **if two objects are equal, they must have the same hash code**. Then a hash table looks in the right place and recognises what it finds.

## Why it exists
What does "the same" mean? For two variables that point to one object, the answer is clear. That is **identity**, `==` in Java. But often two separate objects describe the same thing: seat 7 in show 1, read once from the database and once from a request. A program wants to treat them as one. That is **equality of value**, and only the author of the class knows which fields count.

Without your own `equals`, Java uses the version of the class `Object`, which compares identity. Then a set accepts the same seat twice.

`equals` alone would be enough for a list, where a search compares every element. A [[hash-table]] is fast because it does **not** compare every element. It needs a number that leads to the right place. This is why there are two methods, and why they must agree.

## How it works
### What a lookup does
```flow
key.hashCode() > choose the bucket > compare the stored hash > equals > found
```

1. The map calls `hashCode()` and computes a **bucket**, one of the places in its array.
2. It looks only at the entries in this bucket.
3. `HashMap` stores the full hash of each entry. If the stored hash is different, the entry is skipped.
4. If the hash is the same, `equals` decides.

So `equals` is never asked if the hash codes differ. No correct `equals` can repair a wrong `hashCode`.

### The contract
For `equals` in Java:

- **Reflexive**: `x.equals(x)` is true.
- **Symmetric**: if `x.equals(y)`, then `y.equals(x)`.
- **Transitive**: if x equals y and y equals z, then x equals z.
- **Consistent**: the answer stays the same while the objects do not change.
- `x.equals(null)` is false.

For `hashCode`: equal objects have equal codes, and the code stays the same while the fields used by `equals` do not change.

The other direction is **not** required. Different objects may share a code. This is a collision. It costs time, but the result stays correct, because `equals` still decides.

### Writing them
Choose the fields that identify the thing. Use the same fields in both methods, and make them `final`. The shortest way is a **record**: `record Seat(int show, int number) {}`. The compiler creates both methods from all fields.

## Worked example
Take a class with `hashCode` = 31 × show + number, and a `HashMap` with 16 buckets. For such small codes, the bucket is the code modulo 16.

| Step | Code | Bucket | Result |
|---|---|---|---|
| add seat (1, 7) | 31 + 7 = 38 | 38 mod 16 = 6 | Stored in bucket 6 with hash 38 |
| find an equal seat (1, 7) | 38 | 6 | Same hash, `equals` is true: found |
| change the **stored** object to number 8 | | still 6 | The map is not told |
| find seat (1, 8) | 31 + 8 = 39 | 39 mod 16 = 7 | Bucket 7 is empty: not found |
| find seat (1, 7) | 38 | 6 | Same hash, but `equals` compares 7 with 8: not found |

The last two rows are the interesting ones. The object is in the map, and **neither the new nor the old value finds it**. It cannot be removed by key either. Only `clear()` or a walk through all entries with an iterator still gets rid of it, so this is also a small [[memory-leak]].

When the table grows to 32 buckets, nothing gets better. `HashMap` uses the stored hash 38 again and never calls `hashCode` a second time for this entry: 38 mod 32 = 6.

## In code
Three questions to a set of cinema seats. Is an equal seat found if the key means identity? Is it found if the key means value? And what happens after the number of the seat changes?

```python
class IdentitySeat:                      # no __eq__: every object equals only itself
    def __init__(self, show, number):
        self.show, self.number = show, number

class Seat(IdentitySeat):
    def __eq__(self, other):
        return isinstance(other, Seat) and (self.show, self.number) == (other.show, other.number)

    def __hash__(self):                  # the same fields as in __eq__
        return hash((self.show, self.number))

def answer(found):
    return "found" if found else "not found"

a, b = IdentitySeat(1, 7), IdentitySeat(1, 7)
print("identity:", answer(b in {a}))

a, b = Seat(1, 7), Seat(1, 7)
seats = {a}
print("value:", answer(b in seats))
seats.add(b)                             # equal, so the set does not grow
print("size after a second add:", len(seats))

a.number = 8                             # the set still keeps it under the old hash
print("after a change:", answer(a in seats))
```

```java
import java.util.*;

public class Main {
    static class IdentitySeat {                 // inherits equals from Object: identity
        final int show, number;
        IdentitySeat(int show, int number) { this.show = show; this.number = number; }
    }

    static class Seat {
        final int show;
        int number;                             // not final: this is the mistake
        Seat(int show, int number) { this.show = show; this.number = number; }

        @Override public boolean equals(Object o) {
            return o instanceof Seat s && show == s.show && number == s.number;
        }
        @Override public int hashCode() {       // the same fields as in equals
            return 31 * show + number;
        }
    }

    static String answer(boolean found) { return found ? "found" : "not found"; }

    public static void main(String[] args) {
        var byIdentity = new HashSet<>(List.of(new IdentitySeat(1, 7)));
        System.out.println("identity: " + answer(byIdentity.contains(new IdentitySeat(1, 7))));

        var a = new Seat(1, 7);
        var seats = new HashSet<>(List.of(a));
        System.out.println("value: " + answer(seats.contains(new Seat(1, 7))));
        seats.add(new Seat(1, 7));              // equal, so the set does not grow
        System.out.println("size after a second add: " + seats.size());

        a.number = 8;                           // the set still keeps it under the old hash
        System.out.println("after a change: " + answer(seats.contains(a)));
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <unordered_set>

struct Seat {
    int show, number;
    bool operator==(const Seat&) const = default;    // compares all fields
};

template <> struct std::hash<Seat> {
    size_t operator()(const Seat& s) const noexcept {    // the same fields as in ==
        return 31 * std::hash<int>{}(s.show) + std::hash<int>{}(s.number);
    }
};

const char* answer(bool found) { return found ? "found" : "not found"; }

int main() {
    Seat a{1, 7}, b{1, 7};
    std::unordered_set<const Seat*> by_identity{&a};     // a pointer as key: the address counts
    std::cout << "identity: " << answer(by_identity.contains(&b)) << "\n";

    std::unordered_set<Seat> seats{a};                   // stores a copy of a
    std::cout << "value: " << answer(seats.contains(b)) << "\n";
    seats.insert(b);                                     // equal, so the set does not grow
    std::cout << "size after a second add: " << seats.size() << "\n";

    a.number = 8;                                        // changes a, not the copy in the set
    std::cout << "after a change: " << answer(seats.contains(a)) << "\n";
}
```

```go
package main

import "fmt"

type Seat struct{ show, number int } // == compares all fields, and a map uses the same rule

func answer(found bool) string {
	if found {
		return "found"
	}
	return "not found"
}

func main() {
	a, b := Seat{1, 7}, Seat{1, 7}
	byIdentity := map[*Seat]bool{&a: true} // a pointer as key: the address counts
	fmt.Println("identity:", answer(byIdentity[&b]))

	seats := map[Seat]bool{a: true} // stores a copy of a
	fmt.Println("value:", answer(seats[b]))
	seats[b] = true // equal, so the map does not grow
	fmt.Println("size after a second add:", len(seats))

	a.number = 8 // changes a, not the copy in the map
	fmt.Println("after a change:", answer(seats[a]))
}
```

```js
const answer = found => (found ? 'found' : 'not found');

class Seat {
  constructor(show, number) { this.show = show; this.number = number; }
  // Set and Map know no equals method, so build a simple value that stands for the object
  key() { return `${this.show}/${this.number}`; }
}

const a = new Seat(1, 7), b = new Seat(1, 7);
const byIdentity = new Set([a]);         // objects as keys: only identity counts
console.log('identity:', answer(byIdentity.has(b)));

const seats = new Set([a.key()]);        // strings compare by value
console.log('value:', answer(seats.has(b.key())));
seats.add(b.key());                      // equal, so the set does not grow
console.log('size after a second add:', seats.size);

a.number = 8;                            // the string in the set does not change
console.log('after a change:', answer(seats.has(a.key())));
```

```output
identity: not found
value: found
size after a second add: 1
after a change: not found
```

**What differs between the languages.** The last line looks the same everywhere, but the reason is not. Java and Python store a **reference** to your object, so the change damages the set. Go, C++ and JavaScript (with a string key) store a **copy**: the set is healthy and still contains seat 7. Python helps in one case: a class with `__eq__` but without `__hash__` cannot be a key at all, and you get a `TypeError`.

## What goes wrong
- **Only `equals` is written.** Equal objects get different codes and land in different buckets. The set holds duplicates. Fix: always write both, or use a record.
- **A field in the key changes.** Shown above. Fix: use immutable keys. Put the state into the map value.
- **`equals(Seat other)` in place of `equals(Object other)`.** This is a new method next to the old one, and collections never call it. Fix: write `@Override`. The compiler then reports the mistake.
- **A constant hash code.** `return 1;` is legal, but all entries share one bucket and lookups get slow. `HashMap` turns a long bucket into a tree, which helps fully only if the keys are `Comparable`. Fix: use all identifying fields.
- **Arrays as record fields.** Arrays compare by identity, so two records with equal arrays are not equal. Fix: use `List`.

| Choose | When |
|---|---|
| Identity | The object is a thing with its own life: a connection, a thread |
| Value, all fields | Small data: money, a date, a pair of IDs |
| Value, only the key | Things from a database, with an ID that never changes |

## One level deeper
**Subclasses break symmetry.** `Point` compares x and y. `ColorPoint` adds a colour and compares it too. Then `point.equals(colorPoint)` is true and the reverse is false. If you ignore the colour in mixed comparisons, you lose transitivity: red equals plain, plain equals blue, but red is not equal to blue. Comparing `getClass()` keeps the contract, but then no `ColorPoint` ever equals a `Point`, and code that expects any `Point` gets surprises. Better: make the class `final`, or let `ColorPoint` contain a `Point`. This is a good argument for [[composition]].

**Database entities.** With JPA, the ID is often created by the database when the object is saved. If `hashCode` uses this ID, it changes at that moment. Common ways out are a business key, an ID that the program creates itself, or a constant hash code per class.

**Three kinds of "same".** `BigDecimal` `2.0` and `2.00` are not `equals`, because the scale differs, but `compareTo` returns 0. So a `HashSet` keeps both and a `TreeSet` keeps one. To find an element, sorted collections use only the comparison, never `equals` or `hashCode`.

**Hash codes are not addresses and not IDs.** An `int` has about 4.3 billion values. With only about 77,000 random codes, the chance of at least one collision is already 50%. Never use a hash code as a unique key. Also do not store it: `Object.hashCode` may differ in each run, and Python changes the [[hash-function|hash]] of strings for each process.

## Check yourself
? Two objects have the same hash code. Are they equal?
! Not necessarily. Different objects may share a code. Only the reverse is required: equal objects must have equal codes.

? You write `equals` but forget `hashCode`. What happens in a `HashSet`?
! Two equal objects usually have different codes, so the set looks in different places. It stores both, and `contains` with an equal object normally returns false.

? A list says that it contains a seat. A `HashSet` with the same object says no. How is this possible?
! The list compares each element with `equals`. The set goes to a bucket by hash code. Either `hashCode` does not fit `equals`, or a field was changed after the object was added.

? Why does a record make a good map key?
! Its fields are final, and the compiler creates `equals` and `hashCode` from the same fields. It is only safe if the field types themselves are immutable. A record with a changing list has the old problem again.
