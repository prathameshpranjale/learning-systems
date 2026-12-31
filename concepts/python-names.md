short: A Python variable is a name that points to an object, not a box with a value inside. Assignment moves the name and never copies the object. This explains shared lists, "is" against "==", and arguments.
lessons: python/1, python/6, python/21
---
## In plain words
Think of a suitcase with a paper label on a string. You can tie a second label to the same suitcase. Now two labels lead to one suitcase. If somebody puts a shirt in, both label owners find the shirt. If you cut your label off and tie it to another suitcase, the first suitcase does not change.

In Python the suitcase is an **object** and the label is a **name**. An assignment such as `b = a` ties a second label to the same object. It never copies. An object that can change after its creation, such as a list, is **mutable**. An object that cannot change, such as a number or a string, is **immutable**.

## Why it exists
In C, `int x` is a box: a place in memory with a fixed size and type. `y = x` copies the content of one box into the other. This is simple for a number. It is a problem for a list with a million entries: each assignment and each function call would copy the whole list.

Python gives every value a place of its own, and names only point to it. This has three advantages:

- An assignment costs the same for a small number and for a huge list.
- A name can point to any type, because the type belongs to the object and not to the name.
- A function can receive a large structure without a copy.

The price is **aliasing**: two names for one object. A change through one name is visible through the other. If you do not expect it, you search for a long time, because the line that changed the data does not mention the name that you look at.

## How it works
Every object has three properties:

- **Identity:** which object it is. `id(x)` gives a number for it. In CPython, the normal Python, this is its memory address.
- **Type:** for example `list` or `str`. It decides which operations are possible.
- **Value:** the content.

There are two very different actions, and they look similar in code:

1. **Rebind the name:** `b = something`. The label moves. No object changes.
2. **Mutate the object:** `b.append(3)`, `b[0] = 9`, or `user.name = "Eva"` for an object with attributes. The object changes. All names that point to it see the change.

After `a = [1, 2]`, `b = a`, `b.append(3)` and then `b = b + [4]`:

```graph
node a 0 0 user
node b 0 1 user
node list 1 2 3 1 0 store
node list 1 2 3 4 1 1 store
a -> list 1 2 3: points to
b --> list 1 2 3: until the last line
b -> list 1 2 3 4: now
```

`append` changed the shared list. `b + [4]` built a new list, and the `=` tied the label `b` to it.

### Containers hold references too
A list does not contain its elements. It contains references, one per place. The same object can stand in many places, and a list can even contain itself.

### Function calls
A call is an assignment to the parameter names. If the function mutates the object, the caller sees it. If the function rebinds its parameter, only the local label moves. This is called **call by sharing**.

### Equal or identical
`==` compares values. `is` compares identities. Two suitcases with the same content are equal, but they are not the same suitcase.

## Worked example
A program needs a grid with 2 rows and 3 columns, filled with zeros. This looks right:

```python
grid = [[0] * 3] * 2
grid[0][1] = 7
print(grid)          # [[0, 7, 0], [0, 7, 0]]
```

One write changed two rows. Count the list objects to see why.

| Step | List objects | What happens |
|---|---|---|
| `[0] * 3` | 1 | One row R with three references to the number 0 |
| `[R] * 2` | 2 | An outer list with two references, both to R |
| `grid[0][1] = 7` | 2 | Follow place 0 to R, then change place 1 of R |
| read `grid[1]` | 2 | Follow place 1 to R as well: 0, 7, 0 |

```cells
outer list: row R, row R
row R: 0, *7, 0
```

A correct grid has **3** list objects, not 2. A comprehension runs `[0] * 3` once per row, so each row is a new list:

```python
grid = [[0] * 3 for _ in range(2)]
grid[0][1] = 7
print(grid)          # [[0, 7, 0], [0, 0, 0]]
```

Why is `[0] * 3` harmless? All three places point to the same number 0. But a number cannot change. `row[1] = 7` moves the reference in place 1 to another object. Sharing is dangerous only together with mutation.

## In code
Six small experiments. Each language uses its own kind of shared reference. The last experiment shows the famous **mutable default argument**: a list that is created once and used by all calls.

```python
def show(items):
    return "-".join(map(str, items))

def yes(condition):
    return "yes" if condition else "no"

def change(items):
    items.append(9)            # mutates the shared object
    items = [0]                # moves only the local name

def add(item, cart=[]):        # the list is created ONCE, when Python runs "def"
    cart.append(item)
    return cart

a = [1, 2]
b = a                          # a second name, not a copy
b.append(3)
print("alias:", show(a), "same", yes(a is b))
b = b + [4]                    # a new list, and b moves to it
print("rebind:", show(a), "and", show(b), "same", yes(a is b))
c = a.copy()
print("copy: equal", yes(a == c), "same", yes(a is c))
change(a)
print("call:", show(a))
grid = [[0] * 3] * 2           # two references to one row
grid[0][1] = 7
print("grid:", show(grid[0]), "and", show(grid[1]))
add("tea")
print("default:", show(add("milk")))
```

```java
import java.util.*;
import java.util.stream.Collectors;

public class Main {
    static final List<String> DEFAULT_CART = new ArrayList<>();   // created once

    static String show(List<?> items) {
        return items.stream().map(String::valueOf).collect(Collectors.joining("-"));
    }
    static String yes(boolean condition) { return condition ? "yes" : "no"; }

    static void change(List<Integer> items) {
        items.add(9);                          // mutates the shared object
        items = new ArrayList<>(List.of(0));   // moves only the local reference
    }
    static List<String> add(String item) {     // Java has no default values: use an overload
        DEFAULT_CART.add(item);
        return DEFAULT_CART;
    }

    public static void main(String[] args) {
        List<Integer> a = new ArrayList<>(List.of(1, 2)), b = a;   // two names, one list
        b.add(3);
        System.out.println("alias: " + show(a) + " same " + yes(a == b));
        b = new ArrayList<>(b);
        b.add(4);
        System.out.println("rebind: " + show(a) + " and " + show(b) + " same " + yes(a == b));
        var c = new ArrayList<>(a);
        System.out.println("copy: equal " + yes(a.equals(c)) + " same " + yes(a == c));
        change(a);
        System.out.println("call: " + show(a));
        var grid = Collections.nCopies(2, new ArrayList<>(List.of(0, 0, 0)));   // one row, twice
        grid.get(0).set(1, 7);
        System.out.println("grid: " + show(grid.get(0)) + " and " + show(grid.get(1)));
        add("tea");
        System.out.println("default: " + show(add("milk")));
    }
}
```

```cpp
#include <iostream>
#include <memory>
#include <sstream>
#include <string>
#include <vector>

template <class T> using Ref = std::shared_ptr<std::vector<T>>;   // behaves like a Python name
template <class T> Ref<T> make(std::vector<T> v) {
    return std::make_shared<std::vector<T>>(std::move(v));
}
template <class T> std::string show(const Ref<T>& items) {
    std::ostringstream out;
    for (size_t i = 0; i < items->size(); ++i) out << (i ? "-" : "") << (*items)[i];
    return out.str();
}
const char* yes(bool condition) { return condition ? "yes" : "no"; }

void change(Ref<int> items) {
    items->push_back(9);             // mutates the shared object
    items = make<int>({0});          // moves only the local pointer
}
Ref<std::string> add(const std::string& item) {
    static auto cart = make<std::string>({});   // created once, like a Python default
    cart->push_back(item);
    return cart;
}

int main() {
    auto a = make<int>({1, 2}), b = a;          // copies the pointer, not the vector
    b->push_back(3);
    std::cout << "alias: " << show(a) << " same " << yes(a == b) << "\n";
    b = make(*b);                               // *b copies the vector itself
    b->push_back(4);
    std::cout << "rebind: " << show(a) << " and " << show(b) << " same " << yes(a == b) << "\n";
    auto c = make(*a);
    std::cout << "copy: equal " << yes(*a == *c) << " same " << yes(a == c) << "\n";
    change(a);
    std::cout << "call: " << show(a) << "\n";
    std::vector<Ref<int>> grid(2, make<int>({0, 0, 0}));    // two pointers to one row
    (*grid[0])[1] = 7;
    std::cout << "grid: " << show(grid[0]) << " and " << show(grid[1]) << "\n";
    add("tea");
    std::cout << "default: " << show(add("milk")) << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
	"strings"
)

type List struct{ items []any } // a *List behaves like a Python name for a list

func list(items ...any) *List { return &List{items} }
func (l *List) add(item any)  { l.items = append(l.items, item) }
func (l *List) copy() *List   { return &List{slices.Clone(l.items)} }
func (l *List) String() string { // Println calls this
	return strings.ReplaceAll(strings.Trim(fmt.Sprint(l.items), "[]"), " ", "-")
}

func yes(condition bool) string {
	if condition {
		return "yes"
	}
	return "no"
}

func change(items *List) string {
	items.add(9)    // mutates the shared object
	items = list(0) // moves only the local pointer
	return items.String()
}

var defaultCart = list() // created once

func add(item string) *List { // Go has no default values
	defaultCart.add(item)
	return defaultCart
}

func main() {
	a := list(1, 2)
	b := a // copies the pointer, not the list
	b.add(3)
	fmt.Println("alias:", a, "same", yes(a == b))
	b = b.copy()
	b.add(4)
	fmt.Println("rebind:", a, "and", b, "same", yes(a == b))
	c := a.copy()
	fmt.Println("copy: equal", yes(slices.Equal(a.items, c.items)), "same", yes(a == c))
	change(a)
	fmt.Println("call:", a)
	grid := slices.Repeat([]*List{list(0, 0, 0)}, 2) // two pointers to one row
	grid[0].items[1] = 7
	fmt.Println("grid:", grid[0], "and", grid[1])
	add("tea")
	fmt.Println("default:", add("milk"))
}
```

```js
const show = items => items.join('-');
const yes = condition => (condition ? 'yes' : 'no');

function change(items) {
  items.push(9);               // mutates the shared object
  items = [0];                 // moves only the local name
  return items;
}

const defaultCart = [];        // created once
function add(item, cart = defaultCart) { // "cart = []" would make a new array for each call
  cart.push(item);
  return cart;
}

const a = [1, 2];
let b = a;                     // a second name, not a copy
b.push(3);
console.log('alias:', show(a), 'same', yes(a === b));
b = [...b, 4];                 // a new array, and b moves to it
console.log('rebind:', show(a), 'and', show(b), 'same', yes(a === b));
const c = [...a];
const equal = a.length === c.length && a.every((x, i) => x === c[i]);
console.log('copy: equal', yes(equal), 'same', yes(a === c));
change(a);
console.log('call:', show(a));
const grid = Array(2).fill([0, 0, 0]);   // two references to one row
grid[0][1] = 7;
console.log('grid:', show(grid[0]), 'and', show(grid[1]));
add('tea');
console.log('default:', show(add('milk')));
```

```output
alias: 1-2-3 same yes
rebind: 1-2-3 and 1-2-3-4 same no
copy: equal yes same no
call: 1-2-3-9
grid: 0-7-0 and 0-7-0
default: tea-milk
```

**What differs between the languages.** Java and JavaScript objects behave like Python objects, but the operators differ. Java's `==` means "same object" and `equals` means "same value". JavaScript has no built-in comparison for the content of arrays. C++ copies by default, and Go copies structs and arrays, so sharing needs a visible [[pointer]]. Go slices and maps are the exception: after `b := a`, both slices use the same elements. A default value is evaluated once in Python, but at every call in JavaScript and C++. Therefore the trap is built by hand there.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| Data of one user appears in the request of another | A mutable default such as `cart=[]`, shared by all calls | `cart=None`, and create the list inside the function |
| One change appears in several rows | `[row] * n` repeats the reference | A comprehension that builds each row |
| `x is 1000` is sometimes true, sometimes false | `is` asks for the same object | `==` for values. `is` only for `None` and other single objects |
| A copied settings dictionary still changes the original | `dict(d)` and `d.copy()` are **shallow**: the inner objects are shared | `copy.deepcopy(d)`, or immutable inner data |
| `sorted_list` is `None` | `items.sort()` mutates and returns `None` | `sorted(items)` returns a new list |

A rule that avoids most of these: a function either changes its argument and returns nothing, or returns a new object and leaves the argument alone.

## One level deeper
**`+=` is both actions at once.** `x += y` asks the object to change itself (`__iadd__`) and then assigns the result to `x`. A list changes in place, so all other names see it. A tuple, a string and a number cannot, so a new object is made. This explains an odd case: with `t = ([1], 2)`, the line `t[0] += [5]` changes the list **and** raises a `TypeError`. The first half worked, and the assignment into the tuple failed.

**Immutable is only one level deep.** A tuple promises that its references do not move. It does not promise anything about the objects behind them. So `([1], 2)` has no hash and cannot be a key in a dict.

**Why `is` seems to work for numbers.** CPython creates small integers at the start and reuses them: from -5 to 256 up to version 3.14, and from -5 to 1024 since 3.15. It also merges equal constants of one function, and it **interns** many strings, which means that it keeps one shared copy. These are savings of the implementation, not rules of the language.

**An identity can be reused.** `id(x)` is unique only among objects that are alive at the same time. When an object is freed, the next object can get the same address. So never use `id` as a key in a cache unless the cache also keeps the object alive.

**The object lives as long as somebody points to it.** `del x` removes a name, not an object. When the last reference is gone, the object is freed. See [[reference-counting]]. And because an inner function captures the name and not its value, loops with functions give another surprise. See [[closure]].

## Check yourself
? What happens in `b = a` if `a` is a list with a million elements?
! The name `b` now points to the same list. Nothing is copied, so it takes the same short time as for an empty list.

? Does Python pass arguments by value or by reference?
! Neither fits exactly. The parameter becomes a new name for the caller's object. Changes to the object are visible outside. Assigning to the parameter is not.

? What is the difference between `x = x + [1]` and `x += [1]` for a list?
! The first builds a new list and moves `x` to it, so other names keep the old list. The second extends the existing list, so all names that point to it see the new element.

? A function `def log(text, at=datetime.now())` writes the same time for every message. Why?
! The default value is computed once, when Python runs the `def` line, usually during the import. All calls share this one object. Use `at=None` and ask for the time inside the function.
