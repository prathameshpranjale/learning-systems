short: A copy duplicates everything that an object owns. A move hands the owned memory to another object and leaves the source empty. Moves make it cheap to pass large objects around by value.
lessons: c-cpp/7, c-cpp/10, c-cpp/19, python/1
---
## In plain words
You want to give a friend the contents of your storage room. You can buy everything again and fill a second room. That is a **copy**: expensive, but both of you have everything. Or you can hand over the key. That is a **move**: it takes a second, no matter how full the room is. Afterwards only your friend has the room.

In C++ many objects are only a small "key": a pointer, a size, and a capacity. The data lies elsewhere, on the heap. A copy duplicates the data. A move passes the pointer on and leaves the source without data. **Move semantics** are the language rules that decide which of the two happens.

## Why it exists
In C++ `b = a` means "b gets its own value". For a vector with a million numbers this is a new allocation and a million copied numbers. That is right if you still need `a`. But often you do not:

- A function builds a large result and returns it.
- A full vector gets a bigger block and must transfer its elements.
- A message goes into a queue, and the sender never looks at it again.

Before C++11, the program often copied the data here and destroyed the original a moment later. Programmers avoided it with plain pointers and lost clear ownership.

There is a second reason. Some objects must not be copied at all: a lock, an open file, a `unique_ptr`. Two owners would release the same resource twice, see [[raii]]. A move still lets you pass them on, because there is one owner at every moment.

## How it works
```cells
Before: a: pointer to block 1, b: empty
Copy: a: pointer to block 1, *b: pointer to block 2
Move: *a: empty, *b: pointer to block 1
```

### Two functions, one name
A class can have two constructors that take an object of the same type:

- `Message(const Message& o)` is the **copy constructor**. It may only read `o`.
- `Message(Message&& o)` is the **move constructor**. It may empty `o`.

The type `Message&&` is an **rvalue reference**. It accepts only expressions whose value is no longer needed.

### How the compiler chooses
1. Is the source a temporary, such as the result of a call? It is an **rvalue**, and nobody can use it later. The move version fits.
2. Does the source have a name, such as `a`? It is an **lvalue**. Someone may read it later, so the compiler takes the copy version.
3. You know that you do not need `a` any more? Write `std::move(a)`. This function moves nothing. It is only a cast to an rvalue, so that the compiler takes the move version.
4. The class has no move version? Then the copy version is used, without a warning.

### What the move constructor must do
It takes the pointer and sets the pointer in the source to null. The second half is essential. The source still exists, and its destructor will run. If it still held the pointer, the block would be freed twice.

## Worked example
A `std::vector<int>` with 1,000 numbers. On common 64-bit systems the vector itself is 24 bytes: three pointers. The numbers need 1,000 × 4 = 4,000 bytes on the heap.

| Statement | Allocations | Bytes written | `a` afterwards |
|---|---|---|---|
| `auto b = a;` | 1 | 24 + 4,000 | still 1,000 numbers |
| `auto b = std::move(a);` | 0 | 24 for `b`, 24 to empty `a` | empty |

Now a message passes 3 stages, for example reader, queue and worker. By copy this is 3 × 4,000 = 12,000 bytes and 3 allocations. By move it is about 3 × 48 = 144 bytes and no allocation. With 1,000,000 numbers, the copies cost 12 MB and the moves still 144 bytes.

The gain has a limit. A `struct` with 4,000 bytes of plain numbers *inside* the object has no pointer to pass on. Its move is a copy of 4,000 bytes.

## In code
A message with 1,000 numbers passes three stages, once by copy and once by move. A counter shows how many numbers were copied. The last line shows the third possibility, an **alias**: a second name for the same object.

```python
class Message:
    copied = 0

    def __init__(self, body):
        self.body = body

    def copy(self):
        Message.copied += len(self.body)
        return Message(list(self.body))      # new list, same numbers

    def move(self):
        body, self.body = self.body, []      # take the list, leave an empty one
        return Message(body)

def report(way, source, target):
    print(f"{way}: copied {Message.copied}, source {len(source.body)}, target {len(target.body)}")
    Message.copied = 0

m = Message([1] * 1000)
c = m.copy().copy().copy()
report("3 copies", m, c)
c.body[0] = 7
print("after a change in the copy, the source has", m.body[0])

t = m.move().move().move()
report("3 moves", m, t)

alias = t                                    # plain assignment: one object, two names
alias.body[0] = 9
print("after a change through the alias, the source has", t.body[0])
```

```java
import java.util.Arrays;

public class Main {
    static class Message {
        static int copied = 0;
        int[] body;
        Message(int[] body) { this.body = body; }

        Message copy() {
            copied += body.length;
            return new Message(body.clone());     // new array, same numbers
        }
        Message move() {
            var taken = new Message(body);        // take the array, leave an empty one
            body = new int[0];
            return taken;
        }
    }

    static void report(String way, Message source, Message target) {
        System.out.println(way + ": copied " + Message.copied + ", source " + source.body.length
                + ", target " + target.body.length);
        Message.copied = 0;
    }

    public static void main(String[] args) {
        int[] ones = new int[1000];
        Arrays.fill(ones, 1);
        var m = new Message(ones);
        var c = m.copy().copy().copy();
        report("3 copies", m, c);
        c.body[0] = 7;
        System.out.println("after a change in the copy, the source has " + m.body[0]);

        var t = m.move().move().move();
        report("3 moves", m, t);

        var alias = t;                            // plain assignment: one object, two names
        alias.body[0] = 9;
        System.out.println("after a change through the alias, the source has " + t.body[0]);
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <utility>
#include <vector>

struct Message {
    static inline std::size_t copied = 0;
    std::vector<int> body;

    explicit Message(std::vector<int> b) : body(std::move(b)) {}
    Message(const Message& o) : body(o.body) { copied += body.size(); }
    Message(Message&& o) noexcept : body(std::exchange(o.body, {})) {}   // take it, leave empty
    Message& operator=(const Message&) = delete;                         // not needed here
    ~Message() = default;
};

void report(const std::string& way, const Message& source, const Message& target) {
    std::cout << way << ": copied " << Message::copied << ", source " << source.body.size()
              << ", target " << target.body.size() << "\n";
    Message::copied = 0;
}

int main() {
    Message m(std::vector<int>(1000, 1));
    Message c1 = m, c2 = c1, c3 = c2;             // the sources have names: copies
    report("3 copies", m, c3);
    c3.body[0] = 7;
    std::cout << "after a change in the copy, the source has " << m.body[0] << "\n";

    Message t1 = std::move(m), t2 = std::move(t1), t3 = std::move(t2);
    report("3 moves", m, t3);                     // m is empty because our constructor says so

    Message& alias = t3;                          // an alias must be written as a reference
    alias.body[0] = 9;
    std::cout << "after a change through the alias, the source has " << t3.body[0] << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
)

type Message struct{ body []int }

var copied int

func (m *Message) Copy() *Message {
	copied += len(m.body)
	return &Message{slices.Clone(m.body)} // new array, same numbers
}

func (m *Message) Move() *Message {
	taken := &Message{m.body} // take the slice, leave an empty one
	m.body = nil
	return taken
}

func report(way string, source, target *Message) {
	fmt.Printf("%s: copied %d, source %d, target %d\n",
		way, copied, len(source.body), len(target.body))
	copied = 0
}

func main() {
	m := &Message{slices.Repeat([]int{1}, 1000)}
	c := m.Copy().Copy().Copy()
	report("3 copies", m, c)
	c.body[0] = 7
	fmt.Println("after a change in the copy, the source has", m.body[0])

	t := m.Move().Move().Move()
	report("3 moves", m, t)

	alias := *t // copies the struct, but both slices share one array
	alias.body[0] = 9
	fmt.Println("after a change through the alias, the source has", t.body[0])
}
```

```js
class Message {
  static copied = 0;
  constructor(body) { this.body = body; }

  copy() {
    Message.copied += this.body.length;
    return new Message([...this.body]);      // new array, same numbers
  }
  move() {
    const taken = new Message(this.body);    // take the array, leave an empty one
    this.body = [];
    return taken;
  }
}

function report(way, source, target) {
  console.log(`${way}: copied ${Message.copied}, source ${source.body.length}, ` +
    `target ${target.body.length}`);
  Message.copied = 0;
}

const m = new Message(Array(1000).fill(1));
const c = m.copy().copy().copy();
report('3 copies', m, c);
c.body[0] = 7;
console.log('after a change in the copy, the source has', m.body[0]);

const t = m.move().move().move();
report('3 moves', m, t);

const alias = t;                             // plain assignment: one object, two names
alias.body[0] = 9;
console.log('after a change through the alias, the source has', t.body[0]);
```

```output
3 copies: copied 3000, source 1000, target 1000
after a change in the copy, the source has 1
3 moves: copied 0, source 0, target 1000
after a change through the alias, the source has 9
```

**What differs between the languages.** The same line `x = y` means different things. In C++ it copies the value. In Python, and for objects in Java and JavaScript, it copies only the reference, so both names show the same object, see [[python-names]]. Go is in between: a struct is copied field by field, but a slice field is a small header that points to a shared array. This is a **shallow copy**. A **deep copy** duplicates everything below as well.

## What goes wrong
- **Use after a move.** `queue.push(std::move(msg)); log(msg.size());` compiles. Types of the standard library are then "valid but unspecified": you may assign a new value or destroy them, but you must not rely on the content. Some types promise more: a `std::vector` is empty after a move into a new vector, and a `unique_ptr` is null. The clang-tidy check `bugprone-use-after-move` finds many cases.
- **A silent copy from `const`.** `const std::string s = ...; f(std::move(s));` copies. A move must change the source, and `const` forbids that, so the copy version is chosen.
- **Moves that disappeared.** You add a destructor to a class, perhaps only for a log line. The compiler then no longer generates the move functions, and each "move" is a copy. Best is the **rule of zero**: use members that manage themselves, and write none of these functions.
- **`return std::move(result);`** looks fast and is often slower. For a plain `return result;`, the compiler can build the object directly in the place of the caller, without a copy or a move. The cast prevents that. If it cannot do so, a local variable is moved anyway.
- **A missing `noexcept`.** When a `std::vector` grows, it copies elements whose move could throw, if they can be copied. An error in the middle would otherwise leave half of them in each block. Mark move constructors `noexcept`.

| Parameter type | Use it when |
|---|---|
| `const T&` | The function only reads the object |
| `T` by value, then `std::move` into a member | The function keeps its own copy. Callers can copy or move into it |
| `T&&` | The function always takes the content away |

## One level deeper
**Short strings.** `std::string` stores short texts inside the object itself: up to 15 characters in GCC's library. There is no heap block to pass on, so moving a short string copies its characters.

**The double meaning of `&&`.** In a template `template <class T> void f(T&& x)`, the parameter accepts lvalues and rvalues. This is a **forwarding reference**. Use `std::forward<T>(x)` there. `std::move(x)` would empty an object that the caller still needs. And inside any function, a parameter of type `T&&` has a name, so it is itself an lvalue. You need another `std::move` to pass it on.

**A move is not free of cleanup.** In C++ the destructor of the source still runs. So each class needs an "empty" state, and each destructor tests for it. A [[smart-pointer|unique_ptr]] uses null.

**Rust chose differently.** An assignment moves by default, except for simple types such as integers, which are copied. The bytes of the small object are copied, and the compiler forbids any later use of the source. No destructor runs for it, and no empty state is necessary. Copies of owning types must be written as `.clone()`.

## Check yourself
? What does `std::move(a)` do on its own?
! Nothing at run time. It is a cast that marks `a` as an object whose content may be taken. The move constructor or move assignment does the work.

? Why must a move constructor set the pointer in the source to null?
! The source is still destroyed later. If it still held the pointer, two destructors would free the same block.

? You move a `std::array<int, 1000>`. How much faster is it than a copy?
! Not at all. The numbers are inside the object, and there is no pointer to pass on. A move helps only for types that own something outside of themselves.

? After a small change, a service spends 30% of its time in `memcpy`, called from `std::vector::push_back`. The element class got a new destructor. Explain.
! The destructor switched off the generated move functions. When the vector grows, it now copies each element with all its data. Remove the destructor, or declare the five functions and mark the moves `noexcept`.

? In Python you write `b = a` for a list and change `b`. Why does `a` change too, and what is the C++ equivalent?
! Assignment in Python gives the same object a second name. The C++ equivalent is a reference, `auto& b = a;`. For an independent list, write `a.copy()`, or `copy.deepcopy(a)` if the elements can change as well.
