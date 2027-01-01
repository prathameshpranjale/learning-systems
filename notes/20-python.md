# Python From the Inside
> What CPython really does with your code: objects, memory, dicts, the GIL, asyncio, worker processes, and the failures you meet in production.
@@lesson From source text to a running program
"Python is interpreted" is only half of the answer. Python first **compiles** your file to bytecode, a list of small instructions. Then a program written in C, the **interpreter**, executes these instructions one by one. The normal Python that you download is called **CPython**. Everything on these pages is about CPython unless another name is given.

Measured results here come from CPython 3.14.4 on Windows 11, on a laptop with an Intel i5-1235U. Python 3.15 was released on 9 October 2026. Where it differs, the text says so.

## The five steps
```flow
source text > tokens > syntax tree (AST) > bytecode > evaluation loop
```

1. **Tokenizer.** It cuts the text into words and symbols. `total = price * 2` becomes NAME, OP, NAME, OP, NUMBER, NEWLINE. Indentation becomes the special tokens INDENT and DEDENT.
2. **Parser.** It builds a tree that shows what belongs to what. A `SyntaxError` comes from the first two steps, so not a single line of the file has run yet.
3. **Compiler.** It walks through the tree and writes bytecode. It also decides for each name in a function whether it is local, global or from an outer function.
4. **Cache.** For an imported module, the bytecode is stored on disk as a `.pyc` file.
5. **Evaluation loop.** It runs the bytecode.

The tree for `total = price * 2`:

```tree
Assign
  target | Name total
  value | BinOp with operator Mult
    left | Name price
    right | Constant 2
```

## The .pyc file: hit and miss
Compiling costs time, so the result is kept in `__pycache__/shop.cpython-314.pyc`. The number 314 is there because bytecode changes between versions. A 3.13 file is useless for 3.14.

The file starts with a header of 16 bytes:

```fields
magic number (version):4, flags:4, source time:4, source size:4
```

- **Hit:** the magic number, the time and the size of the source match. Python loads the bytecode and skips steps 1 to 3.
- **Miss:** the file does not exist, or something differs. Python compiles again and tries to write a new `.pyc`.
- **Cannot write** (a read-only container): no error. Every start simply compiles again, and starts more slowly.

The script that you start directly, such as `python app.py`, is never cached. Only imported modules are. A `.pyc` makes the **start** faster, not the program itself.

## Reading bytecode line by line
`dis` shows what the compiler wrote:

```python
import dis

def add_tax(price, rate):
    total = price * (1 + rate)
    return total

dis.dis(add_tax)
print(add_tax.__code__.co_stacksize, add_tax.__code__.co_varnames)
```

Output on 3.14 (line numbers removed):

```
RESUME                   0
LOAD_FAST_BORROW         0 (price)
LOAD_SMALL_INT           1
LOAD_FAST_BORROW         1 (rate)
BINARY_OP                0 (+)
BINARY_OP                5 (*)
STORE_FAST               2 (total)
LOAD_FAST_BORROW         2 (total)
RETURN_VALUE
3 ('price', 'rate', 'total')
```

CPython is a **stack machine**. An instruction takes its inputs from the top of a small stack and puts its result back. Here is `add_tax(10.0, 0.2)`:

| Instruction | What it does | Stack after it |
|---|---|---|
| `RESUME` | Marks the start. Checks whether another thread or a signal wants attention | empty |
| `LOAD_FAST_BORROW price` | Puts the local variable number 0 on the stack | 10.0 |
| `LOAD_SMALL_INT 1` | Puts the number 1 on the stack | 10.0, 1 |
| `LOAD_FAST_BORROW rate` | Puts local number 1 on the stack | 10.0, 1, 0.2 |
| `BINARY_OP +` | Takes two values, adds, puts the result back | 10.0, 1.2 |
| `BINARY_OP *` | Takes two values, multiplies | 12.0 |
| `STORE_FAST total` | Takes the value into local number 2 | empty |
| `LOAD_FAST_BORROW total` | Puts it on the stack again | 12.0 |
| `RETURN_VALUE` | Gives the top value to the caller | |

The stack was never deeper than 3. This is the `co_stacksize` that `dis` printed. The compiler knows it in advance, so memory for the call can be reserved in one step.

Two things to remember:

- **Locals are numbered slots.** `LOAD_FAST` is an array access. A global name needs a dictionary lookup (with a cache). This is why code inside a function is faster than the same code at module level.
- **`BINARY_OP` does not know the types.** The compiler cannot see whether `price` is a float or your own class. This is decided at run time, on every execution.

## The frame: memory of one call
Every call gets a **frame**. It contains the slots for locals, the small value stack, the position in the bytecode, and a link to the caller. A traceback is a walk along these links.

```layers
frame of add_tax | slots: price, rate, total; a stack of 3 places; next instruction
frame of checkout | the caller, waiting for the result
frame of the module | names are kept in a dictionary, not in slots
```

Since 3.11 frames lie next to each other in one block of memory per thread, so a call is cheap. In my test, calling an empty function took about 25 ns. The limit is 1,000 nested calls by default (`sys.getrecursionlimit()`). Beyond it you get a `RecursionError`. Python has no tail call optimisation, so turn deep recursion into a loop with your own stack.

## Bytecode that rewrites itself
Since 3.11, CPython has a **specialising adaptive interpreter**. It watches the real types and replaces a general instruction with a special one:

```python
import dis

def add(a, b):
    return a + b

for _ in range(100):
    add(1, 2)
dis.dis(add, adaptive=True)      # BINARY_OP_ADD_INT

for _ in range(1000):
    add("a", "b")
dis.dis(add, adaptive=True)      # BINARY_OP_ADD_UNICODE
```

What happens, step by step:

1. The general `BINARY_OP` runs. A small counter sits next to it in the bytecode.
2. At the second execution, the interpreter looks at the two types. Both are `int`, so it writes `BINARY_OP_ADD_INT` in the same place.
3. **Hit:** the next call checks "still two ints?" and adds directly. No search for the right add function.
4. **Miss:** a string arrives. The check fails, the general version does the work, and a counter goes down. After about 50 misses the interpreter tries to specialise again, here for strings.

```flow
BINARY_OP > sees int + int > BINARY_OP_ADD_INT > misses with str > BINARY_OP_ADD_UNICODE
```

The lesson for your code: functions that always see the same types are faster. You do not need to do anything else for it.

## Is there a JIT?
A **JIT** (just in time) compiler turns hot code into machine code while the program runs. Java has a strong one. CPython has an **experimental** one. Since 3.14 it is inside the official Windows and macOS downloads, but switched off. `PYTHON_JIT=1` turns it on. In a single run of one small loop on my laptop, it saved about 12%.

In 3.15 the documentation reports an average gain of 7 to 8% on x86-64 Linux over the normal interpreter. This is useful, but it is not Java speed. **PyPy** is another Python with a mature JIT. It is often much faster for pure Python loops, but not all C extensions work well with it.

| | Python (CPython) | Java | C++ |
|---|---|---|---|
| Compiled before start | To bytecode, automatically | To bytecode, by `javac` | To machine code |
| Types checked | While running | Mostly by the compiler | By the compiler |
| At run time | Interpreter, small specialised steps | Interpreter, then a JIT for hot methods | The CPU runs it directly |
| Typo in a variable name | `NameError`, when the line runs | Compile error | Compile error |

The last row has a practical effect: in Python, a branch that no test ever runs can contain a typing mistake. That is one reason for tests and type checkers.

```real
Where: A shop starts 200 short jobs per hour, each in a new container. Each job imports a large framework and then works for half a second.
Problem: Most of the time was spent on the start. The image was built with `PYTHONDONTWRITEBYTECODE=1`, a common line in Dockerfiles, and the file system was read-only. So every container compiled every module again.
Fix: Compile while building the image: `python -m compileall` for your code and the packages. Then measure what remains with `python -X importtime app.py`, and move heavy imports that only some jobs need into the function that uses them.
Problem: A rarely used refund branch crashed with a `NameError` three weeks after the release. The variable had been renamed everywhere else. Python had compiled the file without a complaint.
Fix: Run a linter such as Ruff and a type checker in CI. Both find undefined names without running the code. Add at least one test for every branch that moves money.
```
@@lesson Names, objects and identity
In Python, a variable is not a box that contains a value. A **name** is a label. It points to an **object** in memory. Most beginner bugs, and many interview questions, come from this one fact.

## What an object looks like in memory
Everything is an object: a number, a function, a class, a module, even `None`. Each object starts with the same header (called `PyObject` in the C code):

```fields
reference count:8, type pointer:8, the value itself:12
```

This is the integer 7 on a 64-bit machine. The header has 16 bytes, and the value with its own length field needs 12 more. So `sys.getsizeof(7)` is **28 bytes** for a number that fits in one byte in C.

- The **reference count** says how many places point to this object. The next lesson is about it.
- The **type pointer** leads to the type object, such as `int` or `list`. There Python finds how to add, print or hash this thing.

An object has three properties: an **identity** (its address, given by `id(x)`), a **type** (never changes in normal code), and a **value**. If the value can change, the object is **mutable**.

| Immutable | Mutable |
|---|---|
| `int`, `float`, `bool`, `str`, `bytes`, `tuple`, `frozenset`, `None` | `list`, `dict`, `set`, `bytearray`, most of your own classes |

## Assignment never copies
```python
a = [1, 2]
b = a            # a second label on the same object
b.append(3)
print(a)         # [1, 2, 3]
b = b + [4]      # makes a NEW list, and moves the label b
print(a, b)      # [1, 2, 3] [1, 2, 3, 4]
```

```graph
node name a 0 0 user
node name b 0 1 user
node list [1 2 3] 1 0 store
node list [1 2 3 4] 1 1 store
name a -> list [1 2 3]
name b -> list [1 2 3 4]: after b = b + [4]
```

A trap: `b += [4]` is not the same as `b = b + [4]`. For a list, `+=` changes the object in place, so `a` would see the 4 too. For a tuple or a string, `+=` must create a new object.

## How arguments are passed
Not "by value" and not "by reference". Python passes the **object**, and the parameter is a new label on it. Many call this *call by sharing*.

- If the function **changes** the object (`items.append(1)`), the caller sees it.
- If the function **moves its label** (`items = []`), the caller sees nothing.

The three languages differ here, so compare:

```python
def change(items):
    items.append(1)     # changes the shared object
    items = [99]        # moves only the local label

data = []
change(data)
print(data)             # [1]
```

```java
import java.util.*;

public class Pass {
    static void change(List<Integer> items) {
        items.add(1);                  // changes the shared object
        items = new ArrayList<>();     // moves only the local reference
        items.add(99);
    }
    public static void main(String[] args) {
        List<Integer> data = new ArrayList<>();
        change(data);
        System.out.println(data);      // [1]
    }
}
```

```cpp
#include <iostream>
#include <vector>

void by_value(std::vector<int> v) { v.push_back(1); }       // works on a full copy
void by_ref(std::vector<int>& v)  { v.push_back(1); v = {99}; }  // v IS the caller's vector

int main() {
    std::vector<int> a, b;
    by_value(a);
    by_ref(b);
    std::cout << a.size() << " " << b[0] << "\n";   // 0 99
}
```

Java behaves like Python for objects. C++ copies unless you ask for a reference, and through a reference even the assignment reaches the caller.

## The mutable default argument
A default value is created **once**, when Python runs the `def` line. It is then stored in the function object and shared by all calls.

```python
def add(item, cart=[]):
    cart.append(item)
    return cart

print(add("tea"))          # ['tea']
print(add("milk"))         # ['tea', 'milk']   a surprise
print(add.__defaults__)    # (['tea', 'milk'],)

def add_ok(item, cart=None):
    if cart is None:
        cart = []
    cart.append(item)
    return cart

print(add_ok("tea"), add_ok("milk"))   # ['tea'] ['milk']
```

The same trap exists with `def log(msg, at=datetime.now())`: the time is the time of the import. In a web server, a shared default list means that data of one user appears in the request of another.

## `is` against `==`
`==` asks "same value?" and calls `__eq__`. `is` asks "same object?" and compares two addresses. Use `is` only for single objects such as `None`, `True` and `False`.

Why does `is` sometimes work for numbers? Because CPython saves memory:

- **Small integers** from -5 to 256 exist once and are shared. (In 3.15, the range goes up to 1024.)
- **Strings** that look like names (attribute names, constants in the code) are often **interned**: kept once in a table. `sys.intern(s)` does it by hand. This is useful if you hold millions of repeated strings, such as country codes.

```python
import sys
a, b = int("256"), int("256")
c, d = int("257"), int("257")
print(a is b, c is d)                # True False
s = "".join(["user", ":1"])
t = "user:1"
print(s == t, s is t, sys.intern(s) is sys.intern(t))
```

The last line prints `True False True`. These are details of CPython, so never build logic on them.

## Immortal objects
`None`, `True`, small integers and some others are used everywhere. Since 3.12 they are **immortal**: their count is set to a special value, and nobody updates it. `sys.getrefcount(None)` gives 3221225472 here. The reason is not speed for you. If a count never changes, its memory page is never written. So worker processes made by `fork` can really share it, and threads do not fight for it.

## Copy, shallow and deep
A **shallow** copy makes a new outer container with the same inner objects. A **deep** copy copies the inner objects too.

```python
import copy
order = {"id": 1, "items": [{"sku": "A", "qty": 1}]}
shallow = copy.copy(order)          # also: dict(order), order.copy(), order | {}
deep = copy.deepcopy(order)
order["items"][0]["qty"] = 5
print(shallow["items"][0]["qty"], deep["items"][0]["qty"])   # 5 1
```

```graph
node order 0 0
node shallow 0 1
node deep 0 2
node items list 1 0.5 store
node copy of items 1 2 store
order -> items list
shallow -> items list
deep -> copy of items
```

`deepcopy` keeps a memo of objects it has already copied, so cycles do not trap it. It is slow: 24 µs for a small order with 20 lines in my test, against 0.14 µs for the shallow copy. In a hot path, build the new object by hand, or use immutable data that needs no copy.

> A tuple is immutable, but it can contain a mutable list. `t = ([1], 2)`, then `t[0] += [5]` raises a `TypeError` **and** changes the list. The list was extended first. Then the assignment into the tuple failed.

```real
Where: A price service keeps the default settings of every shop in a module-level dictionary. Each request copies it and adds its own discounts.
Problem: After some hours, a discount of 20% from one shop appeared in other shops. The code used `settings = dict(DEFAULTS)`, a shallow copy. The inner dictionary `settings["discounts"]` was still the shared one, and requests wrote into it.
Fix: Make shared configuration read-only: tuples, frozen dataclasses, or `types.MappingProxyType` around each dictionary, also the inner ones. Then a wrong write fails at once with a clear error. Python 3.15 adds a built-in `frozendict`.
Problem: A cache of 8 million rows used far more memory than the raw data. Each row held its own copy of strings such as "delivered" and "INR", read from a CSV file.
Fix: Call `sys.intern` on columns with few different values, or store a small integer or an `Enum`. In numpy, pandas or Polars, use a categorical column.
Story: Meta built immortal objects for Instagram's Django servers, where processes share cached objects. Every read changed a reference count and forced memory pages to be copied. The extra check costs about 2% speed, and they judged the saved memory to be worth it. | https://engineering.fb.com/2023/08/15/developer-tools/immortal-objects-for-python-instagram-meta
```
@@lesson Reference counting and the cycle collector
You never call `free` in Python. Two mechanisms do it for you. **Reference counting** frees most objects at once. A **cycle collector** finds the rest from time to time.

## Reference counting, step by step
Each object stores the number of references to it.

| Event | Count |
|---|---|
| `a = []` creates the list and binds the name | 1 |
| `b = a`, or put it in another container, or pass it to a function that keeps it | +1 |
| `del b`, or `b = other`, or the function returns and its locals disappear | -1 |
| The count reaches 0 | The object is destroyed **now** |

When a list is destroyed, it first lowers the count of everything it contains. If one of these also reaches 0, it is destroyed too, and so on. Deleting one large structure can therefore take a noticeable time, right on the line with `del`.

Try it: press `a = []`, then `b = a`, and remove the names one at a time. Then reset, press **Make a cycle**, delete both names, and see what is left before you run `gc.collect()`.

```viz refcount
```

`sys.getrefcount(x)` shows the count, but reading it takes care. The call itself can hold one more reference. Since 3.14, the interpreter often only "borrows" a local variable for a call (you saw `LOAD_FAST_BORROW`), and then the extra one is missing:

```python
import sys

def demo():
    a = []
    print(sys.getrefcount(a))    # 1 on 3.14, 2 on 3.11
    b = a
    print(sys.getrefcount(a))    # 2 on 3.14, 3 on 3.11
demo()
```

At module level the same lines still print 2 and 3 on 3.14. Look at how the number changes, not at the number itself.

## What it gives you, and what it costs
**Good:** memory comes back at once, in small steps, at a known moment. A file object closes when its last reference disappears.

**Bad:**

- Every assignment and every call writes to memory, even if you only read data.
- Counts are not safe when two threads change them at the same time. This is one main reason for the GIL.
- **Cycles are never freed by counting.**

```java
// Java has no counts. An object lives until a garbage collector run
// finds that nothing can reach it. The moment is not known.
// So files and sockets need try-with-resources, never the collector.
import java.io.*;

public class Close {
    public static void main(String[] args) throws IOException {
        try (var r = new StringReader("hello")) {
            System.out.println((char) r.read());   // h
        }   // closed here, whatever happened
    }
}
```

```cpp
// C++ makes counting optional. shared_ptr counts, unique_ptr has one owner.
#include <iostream>
#include <memory>

int main() {
    auto a = std::make_shared<int>(7);
    {
        auto b = a;
        std::cout << a.use_count() << "\n";   // 2
    }
    std::cout << a.use_count() << "\n";       // 1
}   // count 0: freed here. Two shared_ptr in a cycle leak for ever.
```

## A cycle
```python
import gc, weakref

class Node:
    pass

gc.disable()                 # only so that the demo is predictable
a, b = Node(), Node()
a.other, b.other = b, a      # each one holds the other
probe = weakref.ref(a)       # look at a without holding it
del a, b
print(probe() is None)       # False: no name, still in memory
print(gc.collect() > 0)      # True: the collector found them
print(probe() is None)       # True: gone
gc.enable()
```

Cycles are normal: a parent and its children, an object that stores its own method as a callback, an exception whose traceback leads to a frame that holds the exception.

## How the collector finds a cycle
It only looks at **containers**: lists, dicts, tuples, instances and others that can point to something. An `int` or a `str` can never be part of a cycle. Containers carry 16 extra bytes in front of the header, two pointers that link them into lists.

Example with four objects. A name `x` points to L. L points to M. P and Q point only to each other.

```graph
node x 0 0 user
node L 1 0
node M 2 0
node P 1 1 bad
node Q 2 1 bad
x -> L
L -> M
P -> Q
Q -> P
```

1. **Copy the counts** into a scratch field: L 1, M 1, P 1, Q 1.
2. **Subtract the inner references.** Follow every arrow between the objects of the group and subtract 1 at its end. M becomes 0, Q becomes 0, P becomes 0. L stays 1, because its arrow comes from outside.
3. **Everything above 0 is alive:** L. Then walk from L. M can be reached, so it is alive again.
4. **The rest is garbage:** P and Q. Python calls their finalizers, clears weak references, and breaks the links. The counts fall to 0 and normal freeing does the work.

```cells
real count: L 1, M 1, P 1, Q 1
after step 2: *L 1, M 0, P 0, Q 0
after step 3: *L alive, *M alive, P garbage, Q garbage
```

## Generations: when does it run?
Most objects die young. So objects are sorted into three **generations**, and the young one is checked most often.

1. The collector counts container allocations minus deallocations. Above the threshold (2,000 in 3.14), it checks generation 0.
2. Survivors move to generation 1. After more than 10 checks of generation 0, generation 1 is checked too. Survivors move to generation 2.
3. Generation 2 is checked rarely. Besides its own threshold, the new objects must have grown by more than 25% of the old ones. Otherwise a program that builds a large table would check the whole table again and again.

While it runs, your code in this process stands still. In my test, a full collection with about 2 million tracked objects took 176 ms (`gc.collect()` on 3.14.4).

**The version matters here:**

| Version | Collector |
|---|---|
| Up to 3.13 | Three generations, as described |
| 3.14.0 to 3.14.4 | An **incremental** collector with shorter pauses |
| 3.14.5 and later, 3.15 | Back to the three generations |

The incremental version was removed because production users reported much higher memory use. The free-threaded build has no generations: each run scans everything.

## Tuning in a server
- **`gc.freeze()`** after start-up moves all objects into a permanent group that is never scanned. In my test, the full collection of 176 ms fell to well under 1 ms, because everything was frozen. Call it before `fork` as well, so that the collector does not write into shared pages.
- **`gc.set_threshold(50_000, 10, 10)`** runs it less often. You trade memory for time.
- **`gc.disable()`** is only right if you are sure that you create no cycles, or if the process is short.

Measure first with `gc.callbacks`, which calls your function at the start and end of each run.

## Weak references and `__del__`
A **weak reference** points to an object without raising the count. When the object dies, the weak reference returns `None`. Use `weakref.WeakValueDictionary` for "find it if somebody else still uses it", and a weak link from child to parent to avoid a cycle.

`__del__` runs when the object is destroyed. Do not use it to close things: in a cycle the moment is unknown, at program exit it may not run at all, and an exception inside it is only printed. Use `with`. If you need a safety net, use `weakref.finalize`.

```real
Where: A web API builds a tree of objects for each request (order, items, prices), and every child has a link to its parent. So each request leaves cycles behind, and only the collector frees them.
Problem: The median time was 20 ms, but some requests took 200 ms more. The slow requests were not special. They were the ones during which a full collection ran over all objects of the process, including the framework's own.
Fix: Log the duration with `gc.callbacks` to prove it. After loading the app, call `gc.collect()` and `gc.freeze()`. Raise the first threshold. Make the parent link weak, so that counting alone frees the tree.
Problem: A worker's memory rose during error peaks. The code kept the last 1,000 exceptions in a list for a status page. Each exception has a traceback, the traceback holds the frames, and the frames hold all local variables, including request bodies.
Fix: Store text, not the exception: `traceback.format_exception(e)`. If you must keep the object, use `e.with_traceback(None)`.
Story: Close, a software company, froze start-up objects and raised the threshold from 700 to 50,000. Collector time fell from about 3% to about 0.5% of run time, and p95 latency (the time that 95% of the requests stay under) improved by 80 to 100 ms. | https://making.close.com/posts/taming-the-python-gc/
```
@@lesson Where the memory goes: pymalloc, slots and leaks
A server with 100 MB of real data can use 800 MB in Python. To know why, look at three things: how CPython asks for memory, how large objects are, and who still holds them.

## pymalloc: arenas, pools and blocks
Asking the operating system for every small object would be slow. So CPython has its own allocator, **pymalloc**, for requests up to **512 bytes**. Larger requests go to the C library's `malloc`.

```layers
Arena, 1 MiB | taken from the operating system with mmap or VirtualAlloc (64-bit builds)
Pool, 16 KiB | 64 of them in an arena; all blocks in one pool have the same size
Block, 16 to 512 bytes | 32 size classes in steps of 16; one object lives here
```

What happens for a new object of 41 bytes:

1. Round up to a size class: 48 bytes.
2. **Hit:** take the first free block from a pool of this class that is in use. This is a few instructions, no system call.
3. **No free block:** take an empty pool in an arena and cut it into blocks of 48 bytes.
4. **No empty pool:** get a new arena of 1 MiB from the operating system.

When the object dies, its block goes back to the free list of its pool. If the whole pool is empty, any size class can use it. If the whole **arena** is empty, it goes back to the operating system.

## "I deleted everything, but memory did not go down"
One living object keeps its arena of 1 MiB. I created a million strings of about 250 bytes, then dropped most of them:

```bars
At the start: 8 MB
After 1,000,000 strings: 266 MB
Only 1 of 50 strings kept: 258 MB
All dropped: 9 MB
```

After dropping 98% of the strings, almost nothing came back. An arena holds about 4,000 strings of this size, so nearly every arena still had some living ones. This is **fragmentation**. It is not a leak: Python will reuse the free blocks for new objects. When the last strings were gone, the memory did return.

So a worker that once built a huge list often stays large afterwards, because some small long-living objects were created in the same arenas at the same time. Remedies: read and write large data in pieces (streaming), do the heavy job in a separate process that ends, or restart workers after a number of requests.

The free-threaded build uses another allocator, `mimalloc`, but the idea is the same.

## What objects cost
Measured with `tracemalloc`, so with all hidden parts of the object, but without the small shared numbers inside. pymalloc then rounds each block up to a multiple of 16:

| Object with `x` and `y` | Bytes for each |
|---|---|
| Class with `__slots__`, or `@dataclass(slots=True)` | 48 |
| Tuple `(x, y)` | 64 |
| `namedtuple` | 72 |
| Normal class | 88 |
| Normal class, after something asked for `obj.__dict__` | 152 |
| Dictionary `{"x": 1, "y": 2}` | 184 |
| pydantic 2 model | 496 |

A `struct` with two 8-byte integers in C++ takes 16 bytes. This is the price of "everything is an object".

`sys.getsizeof(x)` counts only the outer object. For a list of a million strings, it shows about 8 MB of pointers and not the strings.

## `__slots__`: fixed places for attributes
A normal instance must accept new attributes at any time (`p.color = "red"`), so it needs a flexible store. With `__slots__`, you promise the full list of names. Each one gets a fixed place, directly in the object.

```python
class Point:
    __slots__ = ("x", "y")
    def __init__(self, x, y):
        self.x, self.y = x, y

p = Point(1, 2)
try:
    p.color = "red"
except AttributeError as e:
    print(e)
```

- **Good for:** millions of small objects. It also catches typing mistakes in attribute names.
- **Not good for:** classes where libraries add attributes. Weak references need `"__weakref__"` in the list. If a parent class has no `__slots__`, the `__dict__` is back and you gain little.

For ten million points, 88 against 48 bytes means about 960 MB against 480 MB, because pymalloc rounds 88 up to 96. But two numpy arrays need only 160 MB. If you hold this many equal things, the better question is whether they should be objects at all.

## Finding a leak
A Python "leak" is almost always an object that something still references: a module-level dictionary, a list of callbacks, an `lru_cache` without a limit, a closure, or a stored exception. Work in this order:

1. **Is it growing without end?** Plot the memory of one worker over hours. A curve that rises and then stays flat is fragmentation or a cache that filled up. A straight line that never bends is a leak.
2. **Which line allocates it?** Compare two snapshots with `tracemalloc`.
3. **Who holds it?** `gc.get_referrers(obj)` or the package `objgraph` shows the chain.
4. **Not in Python's numbers?** If the process grows but `tracemalloc` sees nothing, the memory belongs to a C extension or to malloc. Use Memray, which also follows native allocations.

```python
import tracemalloc

CACHE = {}

def handle(user_id):
    CACHE[user_id] = f"profile-{user_id}" * 20     # never removed

tracemalloc.start()
before = tracemalloc.take_snapshot()
for i in range(50_000):
    handle(i)
after = tracemalloc.take_snapshot()
top = after.compare_to(before, "lineno")[0]
print(top.traceback[0].lineno, round(top.size_diff / 2**20, 1), "MiB in", top.count_diff, "blocks")
```

Output: `6 16.6 MiB in 50001 blocks`. Line 6 is the one that fills the dictionary. `tracemalloc` slows allocation down, so switch it on for one worker and for a limited time.

> `functools.lru_cache` on a **method** keeps `self` in the cache key. So the object lives as long as its entry. With `maxsize=None`, this is a leak. Cache on a plain function, or use `functools.cached_property`, which stores the value in the instance.

```real
Where: A report service with 8 worker processes in a container with a limit of 4 GB. Workers normally use 250 MB each.
Problem: Every few days the container was killed with exit code 137 (out of memory). One customer exported 2 million rows. The worker built all rows as dictionaries in one list, grew to 1.9 GB, and did not shrink again. After a second export on another worker, the limit was reached.
Fix: Read the rows in blocks of 1,000 with a server-side cursor and write each block to the response. Memory stays flat at any size. As a second safety, restart each worker after some thousand requests with a random part (`max_requests` and `max_requests_jitter` in gunicorn).
Problem: Memory rose by 30 MB per hour, day and night. `tracemalloc` pointed to a metrics library. The code used the full URL as a label, with the order number inside, so every request created a new entry that was kept for ever.
Fix: Use the route pattern (`/orders/{id}`) as the label. Give every in-process cache a maximum size, and export its current size as a metric.
```
@@lesson list, tuple, deque, heapq and bisect
You choose a container by its **cost per operation**. The costs follow from the memory layout, so learn the layout and you can derive the table.

## list: a growing array of pointers
A `list` is one block of memory with 8-byte pointers next to each other. The objects themselves are elsewhere.

```cells
pointers: *→ "tea", *→ "milk", *→ "rice", spare
```

- `items[2]` is a calculation: start + 2 × 8. So it is **O(1)**: the time is the same for any length. **O(n)** means that the time grows with the number of items n, and O(log n) that it grows only a little: double the items, one more step.
- `append` writes into a **spare** place. If no spare place is left, the list must grow.

Growing means: ask for a larger block and, if it cannot be extended in place, copy all pointers. To avoid this on each append, CPython takes about one eighth more than needed. These are the real capacities while appending one item at a time:

```cells
capacity: 4, 8, 16, 24, 32, 40, 52, 64, 76, 92, 108, 128, 148
```

Appending the 5th item grows the block from 4 to 8, the 9th item from 8 to 16, and so on. Because the steps grow with the list, the copying adds up to a constant amount per item on average. This is called **amortised O(1)**. One single append can be slow, but a million of them are cheap. When a list falls below half of its capacity, the block shrinks.

Java's `ArrayList` grows by one half, and C++ `vector` usually by a factor of 1.5 or 2. The idea is the same. The difference is what lies inside: `vector<int>` stores the numbers themselves, while Python and `ArrayList<Integer>` store pointers.

## Why `pop(0)` is a trap
Removing the first element moves all other pointers one place to the left. The cost depends on the length.

```cells
before pop(0): *A, B, C, D, E
after pop(0): B, C, D, E, free
```

Measured with 100,000 elements (rough values; the order of `insert(0)` and `pop(0)` changes from run to run):

```bars
log
list.append: 46 ns
deque.popleft and append: 36 ns
list.insert(0) and pop: 26,000 ns
list.pop(0) and append: 68,000 ns
x in list (not found): 1,026,000 ns
x in set (not found): 21 ns
```

A queue made with `pop(0)` works in the test with ten items, and it stops working in production with 100,000.

## deque: fast at both ends
`collections.deque` is a linked chain of small arrays with 64 places each. Both ends know their position, so adding and removing at either end is O(1). The price: `d[i]` in the middle must walk along the chain, so it is O(n).

`deque(maxlen=100)` keeps only the last 100 items and drops the oldest by itself. This is ideal for "the last N errors" or a sliding window.

## tuple: a fixed list
A tuple has no spare places and cannot change. It is a bit smaller, it can be a dictionary key if all its elements can, and constant tuples are created only once at compile time. Use a tuple for one record with a fixed meaning per position (`(lat, lon)`), and a list for many items of the same kind.

## heapq: always the smallest first
A heap is a normal list in a special order: element `i` is not larger than its children at `2i + 1` and `2i + 2`. So the smallest is always at position 0.

```tree
1
  3
    7
    4
  2
    9
```

The same heap as a list: `[1, 3, 2, 7, 4, 9]`. `heappush` puts the new item at the end and lets it rise. `heappop` takes the first, puts the last on top, and lets it sink. Both touch only one path of the tree, so O(log n).

```python
import heapq

prices = [70, 20, 90, 10, 50]
top = []
for p in prices:                   # the 3 largest, with memory for only 3
    heapq.heappush(top, p)
    if len(top) > 3:
        heapq.heappop(top)
print(sorted(top, reverse=True))   # [90, 70, 50]
print(heapq.nlargest(3, prices))   # the same in one line

jobs = []
heapq.heappush(jobs, (2, 1, {"name": "mail"}))
heapq.heappush(jobs, (1, 2, {"name": "pay"}))
heapq.heappush(jobs, (1, 3, {"name": "log"}))
print(heapq.heappop(jobs)[2])      # {'name': 'pay'}
```

The second number in each job is a running counter. Without it, two jobs with equal priority would be compared by their dictionaries, and that raises a `TypeError`. The counter also keeps the order of arrival. Since 3.14 the module has functions for a largest-first heap too, such as `heapq.heappush_max`.

## bisect: search in a sorted list
`bisect.bisect_left(a, x)` halves the range at each step. In a list of 100,000 items it needs about 17 comparisons and took 170 ns, against 1 ms for `x in a`. But `insort`, which inserts in sorted order, still moves pointers. The search is O(log n), the insert is O(n).

A typical use is a table of limits:

```python
from bisect import bisect_right

limits = [100, 500, 1000]                 # weight in grams
prices = [3, 5, 9, 15]
for w in (99, 100, 750, 5000):
    print(w, prices[bisect_right(limits, w)])   # 3, 5, 9, 15
```

## The complexity table
| Operation | list | deque | set, dict | heap (list) |
|---|---|---|---|---|
| Add at the end | O(1) amortised | O(1) | O(1) average | O(log n) push |
| Add or remove at the front | O(n) | O(1) | not possible | O(log n) for the smallest |
| Read by position | O(1) | O(n) in the middle | not possible | only the smallest, O(1) |
| `x in c` | O(n) | O(n) | O(1) average | O(n) |
| Slice of k items | O(k) | not possible | not possible | O(k) |
| Sort | O(n log n) | copy to a list first | copy first | pop all: O(n log n) |

`sort` uses **Timsort** with a merge rule called Powersort. It looks for parts that are already in order, so sorted or nearly sorted data takes close to O(n). It is **stable**: equal items keep their order. So you can sort by a second key first and by the main key after it.

```real
Where: An import job reads 200,000 product lines from a supplier and removes duplicates before saving.
Problem: The job took 3 seconds with 20,000 lines and 5 minutes with 200,000. Ten times the data, one hundred times the work. The code was `if row_id not in seen: seen.append(row_id)`, with `seen` as a list.
Fix: Use a set for `seen`, or `dict.fromkeys(ids)` if the order must stay. In my test with 5,000 ids, 93 ms became 0.12 ms.
Problem: A worker kept waiting jobs in a list and took the next one with `pop(0)`. With a normal backlog nobody noticed. After an outage the backlog was 400,000 jobs, and the worker spent most of its CPU on moving pointers. So the backlog became even longer.
Fix: `collections.deque` inside one thread, `queue.Queue` between threads, `asyncio.Queue` between tasks. Give each a maximum size, so that a backlog is refused early and does not eat the memory.
```
@@lesson dict and set from the inside
The dictionary is the most important structure in Python. Your variables at module level, the attributes of objects, keyword arguments and JSON are all dictionaries. So its details matter twice: for your own code, and for the speed of the language.

## The compact table
A **hash table** turns a key into a number (its hash) and uses this number to find a place directly, without a search. CPython splits the table into two parts:

- **indices:** a small array with a length that is a power of two. Each cell contains the position of an entry, or "empty".
- **entries:** a dense array with hash, key and value, in the order of insertion.

After `d = {3: "a", 11: "b", 35: "c"}`:

```cells
slot: 0, 1, 2, 3, 4, 5, 6, 7
indices: *1, *2, empty, *0, empty, empty, empty, empty
```

```cells
entries: 0: hash 3 → "a", 1: hash 11 → "b", 2: hash 35 → "c"
```

This layout gives the **insertion order** for free: iterating walks along the entries. The language has guaranteed this order since Python 3.7. It also saves memory, because the empty cells are only one byte each in a small table.

## A lookup, step by step
`d[35]`:

1. Compute `hash(35)`. For a small integer, the hash is the number itself: 35. A string stores its hash after the first calculation.
2. The first slot is the lowest bits: `35 & 7` = 3.
3. Slot 3 says "entry 0". Entry 0 has hash 3, not 35. This is a **collision**: two keys want the same slot.
4. Find the next slot. The rule is `i = (5 * i + perturb + 1) % size`, where `perturb` is the hash, shifted right by 5 bits each time. Here: `35 >> 5` = 1, so `5 * 3 + 1 + 1` = 17, and `17 % 8` = 1.
5. Slot 1 says "entry 2". The hash 35 is equal. Then the key is compared: first "is it the same object?", then `==`. **Hit.** Return "c".

For key 11: slot 3 is taken, `11 >> 5` = 0, `5 * 3 + 0 + 1` = 16, `16 % 8` = 0. So it lives in slot 0. The picture above is correct for all three keys.

**Miss:** if the search reaches an "empty" cell, the key is not in the table. That raises a `KeyError`, or gives the default for `get`.

The `perturb` part brings the upper bits of the hash into play step by step. Without it, all keys with the same low bits would follow the same path.

## Deleting and resizing
A deleted entry leaves a **dummy** mark in the indices. If it became "empty", a search for another key would stop there too early.

The table is allowed to be two thirds full. When this limit is reached, a larger table is built, and all entries are inserted again. Their stored hashes are used, so no key is hashed twice.

| Items | Slots | Limit | Size of the dict (integer keys) |
|---|---|---|---|
| 1 to 5 | 8 | 5 | 224 bytes |
| 6 to 10 | 16 | 10 | 352 bytes |
| 11 to 21 | 32 | 21 | 632 bytes |
| 22 to 42 | 64 | 42 | 1,168 bytes |

If all keys are strings, the entries do not store the hash (the string has it), and the table is smaller: 184 bytes for 1 to 5 items.

A dict does not shrink when you delete keys. It gets a table of the right size at the next resize, which only an insertion can start. A dictionary that was huge once stays huge. Copy it with `d = dict(d)` to get a small one.

> You may not add or remove keys while you iterate: `RuntimeError: dictionary changed size during iteration`. Iterate over `list(d)`, or build a new dictionary.

## Key sharing for objects
Ten thousand `User` objects all have the attributes `id`, `name`, `mail`. It would be a waste to store these names 10,000 times. So the class keeps one shared table of names, and each instance stores only its values. This works best if `__init__` sets all attributes, always in the same order. It works up to 30 attributes.

## The contract of `__hash__` and `__eq__`
1. If `a == b`, then `hash(a) == hash(b)` must be true.
2. The hash must not change while the object is in a dictionary or a set.

What happens if you break rule 2:

```python
class Key:
    def __init__(self, k):
        self.k = k
    def __eq__(self, other):
        return self.k == other.k
    def __hash__(self):
        return hash(self.k)

key = Key(1)
d = {key: "value"}
key.k = 2                          # changed while inside the dict
print(key in d, Key(1) in d)       # False False
print(len(d), list(d.values()))    # 1 ['value']
```

The entry is still there, but nobody can find it. Looking for 2 starts at the wrong slot. Looking for 1 finds the slot, but the key inside is no longer equal to 1. This is why lists and dicts cannot be keys.

If you define `__eq__` without `__hash__`, Python sets `__hash__` to `None`, and the object cannot be a key at all. `@dataclass(frozen=True)` writes both correctly for you. Java has the same rule with `equals` and `hashCode`, but there nothing stops you from forgetting one of them: the object is then a key that nobody finds.

Also note: `1`, `1.0` and `True` are equal and have the same hash. So `{1: "a", 1.0: "b", True: "c"}` is `{1: 'c'}`, one entry with the first key and the last value.

## When all keys collide
The average cost is O(1). If all keys have the same hash, each lookup walks through all others, and filling the table costs O(n²). I gave a class the constant hash 1:

```bars
1,000 keys, same hash: 30 ms
2,000 keys, same hash: 134 ms
```

Twice the keys, more than four times the time. An attacker could do this on purpose: send a JSON object with 100,000 names chosen to collide, and block a CPU with one small request. This is called **hash flooding**.

So Python mixes a random secret into the hash of `str` and `bytes` at each start. This has been on by default since Python 3.3. The effect is easy to see:

```bash
python -c "print(hash('user:42'))"   # -1504055628360371755
python -c "print(hash('user:42'))"   # -4842013622155061361
```

Consequence: **never use `hash()` for something that leaves the process**, such as choosing a shard or a cache key. Each worker would choose differently. Use `hashlib.sha256` or `zlib.crc32`.

Java solves flooding in another way: a bucket of `HashMap` with many collisions becomes a balanced tree.

## set
A set is a similar table with only keys. It grows earlier (at 60% full), checks some neighbouring slots before it jumps, and does **not** keep the insertion order. `a & b` walks through the smaller set and looks up in the larger one, so its cost is the length of the smaller one.

## Useful relatives
- `defaultdict(list)`: creates the value on first access. Even just **reading** `d["x"]` creates the key, which can fill memory. Use `d.get("x")` for a look without a change.
- `Counter`: counts items, with `most_common(10)`.
- `OrderedDict`: still useful for `move_to_end` and `popitem(last=False)`, the two operations of an LRU cache.

```real
Where: A nightly job stores results in 16 Redis shards, and web workers read them. Both choose the shard with `hash(user_id) % 16`, where `user_id` is a string.
Problem: The hit rate was near 6%, although every result was written. Each process had its own random hash secret. So the job wrote to shard 3, and a web worker looked in shard 11. The chance to look in the right one was 1 in 16.
Fix: Use a stable hash: `zlib.crc32(user_id.encode()) % 16`. Better, use consistent hashing (see that lesson in System Design). Add a test that runs the function in two separate processes and compares the results.
Problem: A long-running service kept open sessions in a dictionary. After an attack with 5 million fake sessions, all were deleted, but the dictionary kept its table of more than 100 MB.
Fix: Rebuild it after a large cleanup with `sessions = dict(sessions)`. Better, limit the number of sessions, and keep them outside the process.
```
@@lesson str, bytes, int, float, and the bugs with money and time
These types look simple. They cause a large share of real production bugs, because each has a rule that you do not see on the surface.

## str: Unicode, stored compactly
A `str` is a sequence of **code points**, the numbers that Unicode gives to characters. It is not a sequence of bytes. CPython looks at the largest code point in the string and chooses one width for all characters:

| Largest character | Bytes for each | Size of 10 characters |
|---|---|---|
| ASCII (`a`) | 1 | 51 bytes |
| Up to U+00FF (`é`) | 1 | 67 bytes |
| Up to U+FFFF (`€`, most of Hindi) | 2 | 78 bytes |
| Above (`😀`) | 4 | 100 bytes |

One emoji in a long ASCII text therefore makes the whole text four times larger. In return, `s[i]` is always O(1). Java stores strings with 1 or 2 bytes per unit, so an emoji counts as length 2 there. In Python `len("😀")` is 1. A C++ `std::string` is only bytes: the same emoji has size 4.

## bytes and encoding
Files, sockets and databases transport **bytes**. The rule: decode at the entrance, encode at the exit, and use `str` inside.

```flow
bytes from the network > decode("utf-8") > str in your code > encode("utf-8") > bytes out
```

```python
raw = "Zoë €5".encode("utf-8")
print(len("Zoë €5"), len(raw))          # 6 9
print(raw.decode("latin-1"))             # wrong decoder: garbage, but no error
try:
    raw[:3].decode("utf-8")              # cut in the middle of a character
except UnicodeDecodeError as e:
    print(e.reason)
```

Before Python 3.15, `open("f.csv")` without `encoding` used the setting of the machine. So code that works on Linux (UTF-8) can fail on Windows (often cp1252). Always write `encoding="utf-8"`. Python 3.15 made UTF-8 the default.

## Building a long string
A string cannot change. So `s = s + part` creates a new string and copies everything so far. For n parts this is O(n²).

```bars
log
join of 100,000 parts: 2.8 ms
s += part, only one name: 7.8 ms
s = s + part, a second name exists: 141 ms
```

The second line is fast only because of a trick: if nobody else holds the string, CPython extends it in place. As soon as another name points to it, the trick stops. Collect the parts in a list and call `"".join(parts)`. For a file or a response, write the parts directly and do not build the whole text at all.

## int: no overflow, but not free
Python integers have no upper limit. They are stored as "digits" of 30 bits, so size and time grow with the number.

| | Python | Java | C/C++ |
|---|---|---|---|
| `2**31 - 1` plus 1 | 2147483648 | `int` wraps to -2147483648 | Signed overflow is undefined behaviour |
| Protection | Not needed | `Math.addExact` | Compiler flags, wider types |
| Danger | A huge exponent eats CPU and memory | Silent wrong number | Silent, or worse |

Because converting between very long numbers and text is slow, Python refuses more than 4,300 decimal digits by default, in both directions (`ValueError`). This protects a server from a request with a giant number.

One more difference: `-7 // 2` is **-4** in Python, because it rounds down. Java and C give -3. And `-7 % 3` is 2 in Python, -1 in Java.

## float: 64 bits, base 2
A `float` is the same as `double` in Java and C. It stores a sign, an exponent and 52 bits of fraction:

```fields
sign (1 bit):8, exponent (11 bits):16, fraction (52 bits):52
```

In base 2, 0.1 is an endless fraction, like 1/3 in base 10. So the stored value is only close to 0.1.

```python
print(0.1 + 0.2 == 0.3, 0.1 + 0.2)      # False 0.30000000000000004
print(int(0.29 * 100))                    # 28, not 29
print(round(2.675, 2), round(2.5))        # 2.67 2
total = 0.0
for _ in range(1_000_000):
    total += 0.10
print(total)                              # 100000.00000133288
nan = float("nan")
print(nan == nan, sorted([3, nan, 1, 2])) # False [3, nan, 1, 2]
```

- `round(2.5)` is 2. Python rounds a tie to the **even** neighbour. Many people expect 3.
- `round(2.675, 2)` is 2.67, because the stored number is a little below 2.675.
- `nan` is not equal to itself, so sorting a list that contains it gives a wrong order without an error.
- Whole numbers are exact only up to `2**53`. A larger ID breaks when JavaScript reads it as a number, so send big IDs as strings.
- Since Python 3.12, `sum()` uses a more exact method for floats. `sum([0.1] * 10)` is 1.0, but the loop with `+=` gives 0.9999999999999999.

Compare floats with `math.isclose(a, b)`.

## Money
Use one of two ways, and one only:

1. **Integers in the smallest unit:** 1999 for 19.99. Fast, exact, easy in JSON and in databases.
2. **`Decimal`:** calculates in base 10. Always create it from a **string**.

```python
from decimal import Decimal, ROUND_HALF_UP

print(Decimal(0.1))                       # shows the wrong binary value
price = Decimal("19.99")
tax = (price * Decimal("0.18")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
print(tax, price + tax)                   # 3.60 23.59

def split(cents, people):
    base, rest = divmod(cents, people)
    return [base + (i < rest) for i in range(people)]
print(split(1000, 3))                     # [334, 333, 333]  the sum is still 1000
```

Write down where you round: for each line or for the total. Two systems that round at different places differ by some cents, and somebody will ask why.

## Time
Two kinds of `datetime` exist. A **naive** one has no time zone. An **aware** one has. Comparing the two with `<` or subtracting them raises a `TypeError`. `==` raises nothing and is simply `False`.

- Store moments in UTC: `datetime.now(timezone.utc)`. The old `datetime.utcnow()` returns a naive value and is deprecated since 3.12.
- Convert to the user's zone only for display, with `zoneinfo.ZoneInfo("Asia/Kolkata")`.
- For **future** local events ("every day at 9:00"), store the local time and the zone name, because governments change the rules.
- Measure durations with `time.monotonic()` or `time.perf_counter()`. `time.time()` can jump when the clock is corrected.

```python
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ny = ZoneInfo("America/New_York")
a = datetime(2026, 3, 7, 12, tzinfo=ny)
b = a + timedelta(days=1)                 # adds to the wall clock
print(b.hour, b.astimezone(timezone.utc) - a.astimezone(timezone.utc))   # 12 23:00:00
```

The clock shows noon on both days, but only 23 hours passed, because summer time started in between. A job "24 hours later" and a job "tomorrow at the same time" are two different things.

```real
Where: A subscription service charges monthly in several currencies and sends the totals to an accounting system.
Problem: At the end of the month the totals differed by a few cents in some hundred of 80,000 invoices. Prices were `float`, and the code converted them with `int(price * 100)`. For 0.29 that gives 28.
Fix: Read prices as strings into `Decimal`, or store integers in the smallest unit from the first line of code to the database column (`NUMERIC` or `BIGINT`). Add a test that the parts of each invoice add up to its total.
Problem: Some trials ended one hour early in March, and one report counted orders twice in November. The code used naive local times. When the clock goes back, one local hour happens twice.
Fix: Save UTC, compare UTC, and show local time only at the edge. Turn on the Ruff rules for naive datetimes (`DTZ`). Test with a date on which the clock changes.
```
@@lesson Functions, scopes, closures and decorators
In Python a function is an object like any other. You can store it, pass it and return it. Closures, decorators and most frameworks (Flask, FastAPI, pytest) are built on this.

## What `def` does
`def` is a statement that **runs**. It creates a function object with these parts:

```tree
function object
  __code__ | the bytecode, created once at compile time
  __defaults__ | the default values, created when def runs
  __closure__ | cells with variables of the outer function
  __globals__ | the dictionary of the module where it was defined
```

A call creates a frame, fills the slots with the arguments, and starts the bytecode.

Parameters have five kinds. This signature shows all: `def f(a, /, b, *args, c, **kwargs)`.

| Part | Meaning |
|---|---|
| `a, /` | By position only |
| `b` | By position or by name |
| `*args` | Collects further positional arguments in a tuple |
| `c` (after `*args` or `*`) | By name only |
| `**kwargs` | Collects further named arguments in a dictionary |

Make options "by name only": `def charge(user, amount, *, dry_run=False)`. Nobody can then write `charge(u, 5, True)`, which no reader understands.

## Where Python looks for a name: LEGB
1. **L**ocal: the function itself.
2. **E**nclosing: outer functions.
3. **G**lobal: the module.
4. **B**uilt-in: `len`, `print` and so on.

The compiler decides the kind **for the whole function**. If a name is assigned anywhere inside, it is local everywhere inside:

```python
total = 10

def show():
    try:
        print(total)          # looks global, but is local
    except UnboundLocalError as e:
        print(e)
    total = 1

show()
```

To assign to an outer name, declare it: `global total` for the module, `nonlocal count` for an enclosing function. For reading, you need neither.

A class body is not part of LEGB for its methods. Inside a method, `x` never means the class attribute `x`. Write `self.x` or `ClassName.x`.

## Closures: a function with a backpack
An inner function can use variables of the outer function, even after the outer one has returned. How is this possible, if the frame is gone? The compiler sees that the variable is shared and puts it into a **cell**, a small object of its own. Both functions point to the cell.

```python
def counter():
    n = 0
    def inc():
        nonlocal n
        n += 1
        return n
    return inc

c = counter()
c(); c()
print(c.__code__.co_freevars, c.__closure__[0].cell_contents)   # ('n',) 2
```

```graph
node counter (finished) 0 0
node inc 0 1
node cell n = 2 1 0.5 store
counter (finished) --> cell n = 2
inc -> cell n = 2: lives on through the cell
```

The cell holds the **variable**, not its value at that moment. This is **late binding**, and it surprises people in loops:

```python
late = [lambda: i for i in range(3)]
print([f() for f in late])                # [2, 2, 2]
fixed = [lambda i=i: i for i in range(3)]
print([f() for f in fixed])               # [0, 1, 2]
```

All three functions share one cell, and at the end of the loop it contains 2. The fix uses a default value, which is evaluated at the `lambda` line. `functools.partial(f, i)` works too.

Compare how the others avoid it. Java allows only variables that never change after the assignment. C++ makes you say what to capture: `[i]` copies, `[&i]` refers.

```java
import java.util.*;
import java.util.function.*;

public class Capture {
    public static void main(String[] args) {
        List<Supplier<Integer>> fs = new ArrayList<>();
        for (int i = 0; i < 3; i++) {
            int copy = i;              // "i" itself does not compile in the lambda
            fs.add(() -> copy);
        }
        for (var f : fs) System.out.print(f.get() + " ");   // 0 1 2
        System.out.println();
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <vector>

int main() {
    std::vector<std::function<int()>> fs;
    for (int i = 0; i < 3; i++)
        fs.push_back([i] { return i; });   // [&i] would dangle: i is gone after the loop
    for (auto& f : fs) std::cout << f() << " ";   // 0 1 2
    std::cout << "\n";
}
```

## Decorators
`@log` above `def pay()` means exactly `pay = log(pay)`. A decorator takes a function and returns the thing that will replace it.

```python
import functools, time

def retry(times, wait=0.0):                    # 1. takes the settings
    def decorate(fn):                          # 2. takes the function
        @functools.wraps(fn)                   # keeps name, docstring, signature
        def wrapper(*args, **kwargs):          # 3. runs at every call
            for attempt in range(1, times + 1):
                try:
                    return fn(*args, **kwargs)
                except ConnectionError:
                    if attempt == times:
                        raise
                    time.sleep(wait * 2 ** (attempt - 1))
        return wrapper
    return decorate

calls = 0

@retry(times=3)
def fetch():
    global calls
    calls += 1
    if calls < 3:
        raise ConnectionError("no answer")
    return "ok"

print(fetch(), calls, fetch.__name__)          # ok 3 fetch
```

**When does what run?** Levels 1 and 2 run once, at import. Level 3 runs at each call. So a slow or failing line in level 2 breaks the import of the module.

With two decorators, the lower one is applied first and the upper one is outside:

```flow
call > @require_login > @cache > your function
```

Here every caller must log in. In the other order, the cache is outside: it could give a stored answer to somebody who is not logged in. **The order of decorators is a security question.**

Two more traps:

- Without `functools.wraps`, all functions are named `wrapper` in logs, and Flask refuses the second route because the names are equal.
- A normal decorator around an `async def` function gets a coroutine object back, not the result. Timing or `try` around the call then measures and catches nothing. Write an `async def wrapper` that uses `await`.

## What a call costs, and what to do about it
A call to an empty function took 25 ns in my test. A decorator adds at least one more call, and packs and unpacks `*args` and `**kwargs`. For a web request of 20 ms, this is nothing. For a function called 10 million times in a loop, one extra decorator adds a second or more. So keep decorators at the borders (routes, jobs, clients) and out of inner loops.

`functools` has ready tools for common cases:

| Tool | What it does | Take care |
|---|---|---|
| `partial(f, x)` | Fixes some arguments now, the rest comes later | Reads worse than a small `def` if overused |
| `lru_cache(maxsize=1000)` | Remembers results by argument | Arguments must be hashable. The result is shared, so do not change it. No expiry time |
| `cached_property` | Computes an attribute once for each object | No lock since 3.12: two threads may both compute it |
| `singledispatch` | Chooses a function by the type of the first argument | A dictionary of functions is often easier to follow |
| `wraps` | Copies name and docstring to a wrapper | Always use it |

`lru_cache` is safe to call from several threads. But if two threads ask for the same missing key at the same moment, both may run the function. The cache protects its own structure, not your database from a double query.

```real
Where: A payment module uses decorators for login, permissions, retries, metrics and caching. New developers add a route by copying the stack of lines above another function.
Problem: A route had `@cache_for(60)` above `@require_role("admin")`. After an admin opened the page, everybody who asked in the next minute got the stored admin page.
Fix: Put checks outside, caching inside. Include the user or role in the cache key. Better, hide the correct order in one combined decorator, `@admin_page(cache=60)`, so that nobody has to remember it.
Problem: `@retry` was used on a function that charges a card. The provider was slow, the client timed out, the decorator tried again, and the customer paid twice.
Fix: Retry only operations that can be repeated safely, and send the same idempotency key with every attempt. Let the decorator catch a short list of errors, never all exceptions.
```
@@lesson Iterators, generators, context managers and exceptions
These four belong together. All of them are about the question "who controls when the next piece of code runs?"

## What a `for` loop really does
An **iterable** can give you an iterator (`__iter__`). An **iterator** gives the next item (`__next__`) and raises `StopIteration` at the end. The loop is only a short form:

```python
it = iter(["a", "b"])      # what "for x in [...]" does first
while True:
    try:
        x = next(it)
    except StopIteration:
        break
    print(x)
```

A list is iterable, and each loop gets a new iterator. An iterator can be used **once**. This is a frequent bug: a generator is passed to a function that loops twice, and the second loop sees nothing.

## Generators: a frame that stays alive
A function with `yield` does not run when you call it. It returns a generator object, and this object **owns its frame**: local variables, position, value stack.

```python
import inspect

def running_total():
    total = 0
    while True:
        value = yield total
        if value is None:
            return
        total += value

g = running_total()
print(inspect.getgeneratorstate(g))   # GEN_CREATED: nothing has run
print(next(g))                        # 0, runs up to the first yield
print(g.send(5), g.send(10))          # 5 15
print(g.gi_frame.f_locals)            # {'total': 15, 'value': 10}
g.close()                             # raises GeneratorExit at the yield
print(inspect.getgeneratorstate(g))   # GEN_CLOSED
```

```seq
caller -> generator: next(g)
note: The frame runs until yield and then freezes
generator --> caller: value 0
caller -> generator: send(5)
note: The frame continues after yield, with value = 5
generator --> caller: value 5
```

Suspending costs almost nothing: no thread, no system call, only a return with the frame kept on the heap. `async` functions use the same machine, as you will see in the lesson on asyncio.

## Why it matters: constant memory
```bars
log
List of 1,000,000 numbers, only the pointers: 8,448,728 bytes
Generator for the same numbers: 200 bytes
```

A chain of generators processes one item at a time through all steps:

```python
def lines():                          # imagine a file of 50 GB
    for i in range(1, 7):
        yield f"{i},{i * 100}"

rows = (line.split(",") for line in lines())
large = (int(amount) for _, amount in rows if int(amount) > 200)
print(sum(large))                     # 300 + 400 + 500 + 600 = 1800
```

```flow
lines() > split > filter > sum
```

`sum` asks for one number, and this request travels back through the chain to the file. This is called **pull**. `yield from other()` passes on all items of another generator. For blocks, use `itertools.batched(rows, 1000)` (since 3.12).

A generator holds its frame, and so everything in the frame: an open file, a database cursor. If nobody finishes it, these stay open until it is destroyed.

## Three things that go wrong with generators
1. **Late errors.** The body runs only at the first `next()`. If a generator function checks its arguments, the error appears far away from the wrong call. Check in a normal function that then returns the generator.
2. **Late lookup.** `g = (x * rate for x in data)` reads `rate` when an item is requested, not when the line is written. If `rate` changes in between, the results change.
3. **Shared use.** Two threads that call `next()` on the same generator can get `ValueError: generator already executing`. Put items in a `queue.Queue` for several workers.

There is a design idea behind this. A generator moves the loop out of the function: the producer knows how to get items, the consumer decides how many it wants. So reading, filtering and writing can be tested separately, and memory stays constant. Stream processing systems work in the same way on a larger scale.

## Comprehensions
`[f(x) for x in data if x]` builds a list at once. With round brackets you get a generator. Do not use a comprehension only for its side effects, and do not put more than two `for` inside one. Since 3.12, list comprehensions are inlined into the function and no longer create a hidden function call. The loop variable still does not leak out.

## Context managers: cleanup that always runs
`with open(p) as f:` means:

1. Call `__enter__`. Its result goes to `f`.
2. Run the block.
3. Call `__exit__`, in **every** case: normal end, `return`, `break`, or an exception. If `__exit__` returns a true value, the exception is swallowed.

The short way to write one is a generator with one `yield`:

```python
from contextlib import contextmanager

class FakeDB:
    def execute(self, sql): print(sql)

@contextmanager
def transaction(db):
    db.execute("BEGIN")
    try:
        yield db
    except BaseException:
        db.execute("ROLLBACK")
        raise                       # never swallow it silently
    else:
        db.execute("COMMIT")

try:
    with transaction(FakeDB()) as db:
        db.execute("UPDATE stock")
        raise ValueError("no stock left")
except ValueError as e:
    print("caller sees:", e)
```

It prints BEGIN, UPDATE stock, ROLLBACK, and then the error. `BaseException` is used here on purpose, so that a cancelled asyncio task (`CancelledError`) also rolls back.

C++ does the same with destructors (RAII): the object cleans up when its block ends. Java has try-with-resources. Go has `defer`.

Typical uses beyond files: hold a lock (`with lock:`), measure a duration, change a setting in a test and put it back, open a trace span, borrow a connection from a pool. The common part is always a pair: **take and give back**. Whenever you write two calls that must come as a pair, write a context manager.

## Exceptions: what they cost
Since 3.11 a `try` block costs nearly nothing as long as nothing is raised. The compiler writes a table "for these instructions, jump there", and it is read only when an exception happens.

```bars
Empty function: 25 ns
The same with try: 27 ns
raise and except inside: 130 ns
int("12"): 54 ns
int("bad"), caught: 723 ns
```

So asking for forgiveness (`try: d[k]`) is fine if failures are rare. If half of the inputs are bad, check first.

Rules that save you at night:

- Catch only what you can handle. `except Exception: pass` hides your own typing mistakes.
- A bare `except:` also catches `KeyboardInterrupt`, `SystemExit` and `CancelledError`, so the program cannot be stopped.
- Keep the cause: `raise PaymentFailed(order_id) from err`. The log then shows both errors.
- `return` inside `finally` throws away a running exception. Since 3.14 the compiler warns about it.
- `else` runs only if nothing was raised. It keeps the `try` part small.
- **Exception groups** (3.11) carry several errors at the same time, for example from parallel tasks. `except*` picks the kinds you want.

```real
Where: A bank exports all transactions of a company as a CSV file. The largest customers have 40 million rows.
Problem: The first version read everything into a list and died at about 6 GB. The second one used a generator, but `rows = fetch_rows()` was first counted with `len(list(rows))` for a log line. The export was then empty, because the generator was already used up.
Fix: Stream from a server-side cursor, count while writing, and log the number at the end. In reviews, look for generators that are used twice.
Problem: Connections disappeared from the pool. A function did `conn = pool.get()` and `pool.put(conn)`, and an exception between the two lines skipped the second. After 20 errors, the pool was empty and every request waited.
Fix: Use `with pool.connection() as conn:` everywhere, and forbid the pair of calls in reviews. Watch the metric "connections in use". It should fall back to its base value at night.
```
@@lesson Classes: attribute lookup, descriptors, MRO and metaclasses
What happens when you write `order.total`? The answer explains properties, methods, `super()`, ORMs such as Django's, and most of what is called "Python magic".

## A class is an object with a dictionary
The `class` statement **runs** its body like a function. The names created there go into a dictionary, and then `type(name, bases, namespace)` creates the class object. Methods are normal functions in this dictionary.

```graph
node order 0 1
node class Order 1 1
node class Base 2 1
node own values (id 7) 0 0 store
node total, pay() 1 0 store
node save() 2 0 store
order -> class Order: type
class Order -> class Base: parent
order -> own values (id 7)
class Order -> total, pay()
class Base -> save()
```

## Attribute lookup, step by step
For `obj.x`, Python does this:

1. Search `x` in the class and its parents, in the order of the MRO (see below).
2. **Found, and it is a data descriptor** (an object with `__get__` and `__set__`, such as a `property`)? Call its `__get__`. Finished.
3. Look into the instance itself. **Found?** Return it.
4. Did step 1 find something? If it has `__get__` (a function, for example), call it. If not, return it as it is.
5. Is there a `__getattr__` method? Call it. It is the last chance.
6. Raise `AttributeError`.

```flow
data descriptor in class > instance value > other class attribute > __getattr__ > AttributeError
```

You can see all three levels:

```python
class Data:                               # has __set__, so it wins
    def __get__(self, obj, owner): return "from data descriptor"
    def __set__(self, obj, value): pass

class NonData:                            # no __set__, so the instance wins
    def __get__(self, obj, owner): return "from non-data descriptor"

class K:
    a, b, c = Data(), NonData(), "class value"

k = K()
print(k.b, "|", k.c)                      # from non-data descriptor | class value
k.__dict__.update(a="inst", b="inst", c="inst")
print(k.a, "|", k.b, "|", k.c)            # from data descriptor | inst | inst
```

**Hit and miss:** this walk would be slow for each access. So the class keeps a version number, and the specialised bytecode remembers "for this version, the value is at place 1". If the version is still the same, one comparison is enough. If somebody changes the class (monkey patching), the version changes, and the slow path runs again. In my test, reading an attribute took 16 ns, a property 40 ns, a method call 44 ns.

## Why `self` appears
A function has a `__get__`. When you read `order.pay`, step 4 calls it, and it returns a **bound method**: the function together with `order`. The call then puts `order` in the first place. So `order.pay(5)` is `Order.pay(order, 5)`.

| Defined as | First argument | Use |
|---|---|---|
| Normal method | The instance (`self`) | Works with the state of one object |
| `@classmethod` | The class (`cls`) | Other ways to construct: `Order.from_json(text)` |
| `@staticmethod` | Nothing | A helper that belongs here only by topic |
| `@property` | The instance, without brackets | A computed or checked attribute |

## A descriptor that you can use
Descriptors move a rule into one place. This is how the fields of an ORM work:

```python
class Positive:
    def __set_name__(self, owner, name):
        self.name = "_" + name            # Python calls this when the class is built
    def __get__(self, obj, owner):
        return self if obj is None else getattr(obj, self.name)
    def __set__(self, obj, value):
        if value <= 0:
            raise ValueError(f"{self.name[1:]} must be positive, not {value}")
        setattr(obj, self.name, value)

class Item:
    price = Positive()
    qty = Positive()
    def __init__(self, price, qty):
        self.price, self.qty = price, qty

print(Item(5, 2).price)
try:
    Item(5, 0)
except ValueError as e:
    print(e)                              # qty must be positive, not 0
```

## The MRO, worked out by hand
With several parents, Python needs one fixed order, the **method resolution order**. It is calculated by the **C3** rule: a class comes before its parents, and the parents keep the order in which you wrote them.

Take `class B(A)`, `class C(A)`, `class D(B, C)`. The lists of the parents are `B A object` and `C A object`. Merge them with the list of direct parents `B C`:

1. Candidate `B`: it is not in the rest (all except the first element) of any list. Take it. Result: `D B`.
2. Candidate `A` from the first list: it is in the rest of `C A object`. Skip it for now.
3. Candidate `C`: free. Take it. Result: `D B C`.
4. Now `A` is free, then `object`. Result: **`D B C A object`**.

```cells
MRO of D: *D, B, C, A, object
```

`super().save()` does **not** mean "my parent". It means "the next class in the MRO of the object". Inside `B`, for an object of type `D`, the next one is `C`, although `B` knows nothing about `C`:

```python
class A:
    def go(self): print("A")
class B(A):
    def go(self): print("B", end=" "); super().go()
class C(A):
    def go(self): print("C", end=" "); super().go()
class D(B, C):
    def go(self): print("D", end=" "); super().go()

D().go()                                  # D B C A, and A only once
try:
    type("Wrong", (A, B), {})             # A before its own child B
except TypeError as e:
    print(e)
```

So every class in such a family must call `super()`, with the same signature. If one forgets it, the chain stops there. Java avoids the question: one parent class, many interfaces. C++ needs `virtual` inheritance, or `D` contains two `A` parts.

## Creating an instance
`Order(7)` calls `Order.__new__`, which creates the empty object, and then `__init__`, which fills it. You need `__new__` only for immutable types (a subclass of `str`), or to return an existing object.

There is no real `private`. `_name` is a request to others. `__name` is renamed to `_Order__name`, which only prevents accidents with subclasses.

## Metaclasses, and why you rarely need one
The class of a class is its **metaclass**, normally `type`. With your own one, you can change how classes are built. Django models and the old plugin systems do this. For nearly all cases, `__init_subclass__` is enough:

```python
class Exporter:
    kinds = {}
    def __init_subclass__(cls, kind, **kwargs):
        super().__init_subclass__(**kwargs)
        Exporter.kinds[kind] = cls         # each subclass registers itself

class Csv(Exporter, kind="csv"): ...
class Pdf(Exporter, kind="pdf"): ...
print(Exporter.kinds["pdf"].__name__)      # Pdf
```

## Dunder methods worth knowing
| You write | Python calls | Note |
|---|---|---|
| `print(x)`, `f"{x!r}"` | `__str__`, `__repr__` | Always write `__repr__`. It appears in logs |
| `x == y`, `d[x]` | `__eq__`, `__hash__` | A key needs both. With only `__eq__`, the object cannot be a key |
| `x < y`, `sorted` | `__lt__` | `sorted` needs only this one |
| `len(x)`, `if x` | `__len__`, `__bool__` | An object with length 0 is false |
| `x[k]`, `k in x`, `for i in x` | `__getitem__`, `__contains__`, `__iter__` | |
| `with x`, `x()` | `__enter__`, `__exit__`, `__call__` | |

Python looks these up on the **class**, not on the instance. So `obj.__len__ = ...` has no effect on `len(obj)`.

```real
Where: A CRM has a base class for all records. It writes an audit entry in `save()`. Several mixins add behaviour: soft delete, versions, search index.
Problem: After a new mixin was added, audit entries were missing for one record type. Its `save()` did not call `super().save()`, so everything after it in the MRO was skipped, without an error.
Fix: Make a rule that each mixin calls `super()`, and test it: save one object of each class and check the audit table. Print `Record.__mro__` when something is skipped. If a class needs more than two mixins, use separate objects and call them.
Problem: A list page became slow after a harmless change. `customer.balance` had become a property that runs a database query. The template used it in a loop with 200 rows, so 200 queries ran.
Fix: Keep properties cheap. Anything that waits for a network or a disk should be a method with a verb, such as `load_balance()`, so that the reader sees the cost.
```
@@lesson Dataclasses, type hints, protocols and pydantic
Type hints look like Java types, but they work in a different way. The important question for each tool is: **does it check something while the program runs?**

## What runs and what does not
```python
def double(n: int) -> int:
    return n * 2

print(double("ab"))              # abab   no error at all
print(double.__annotations__)    # {'n': <class 'int'>, 'return': <class 'int'>}
```

```flow
your source with hints > mypy or Pyright: checks, before the start > CPython: ignores the hints
your source with hints > pydantic: reads the hints at import > checks real data at run time
```

CPython stores hints and ignores them. A separate tool reads your source code before it runs: **mypy**, **Pyright** or another checker. Libraries such as pydantic read the hints at run time and choose to act on them.

| | When | What a wrong type causes |
|---|---|---|
| Type hint alone | Never checked | Nothing, or a strange error later |
| mypy, Pyright | In the editor and in CI | A failed build |
| `@dataclass` | Uses hints only to find the fields | Nothing |
| pydantic model | When the object is created | `ValidationError` |
| Java, C++ types | At compile time | The program is not built |

Since Python 3.14, annotations are evaluated only when somebody asks for them. So a class can mention a class that is defined further down, without quotes. Code that reads `__annotations__` still works. The new module `annotationlib` helps tools to read names that do not exist yet.

## Dataclasses
`@dataclass` reads the fields and writes `__init__`, `__repr__` and `__eq__` for you, as real Python code, once at import.

```python
from dataclasses import dataclass, field, replace

@dataclass(frozen=True, slots=True, kw_only=True)
class Money:
    cents: int
    currency: str = "INR"

@dataclass(slots=True)
class Cart:
    owner: str
    items: list[Money] = field(default_factory=list)    # a new list for each cart

    def __post_init__(self):
        if not self.owner:
            raise ValueError("owner is needed")

a = Money(cents=500)
print(a, a == Money(cents=500), {a: "usable as a key"}[Money(cents=500)])
print(replace(a, cents=700))
print(Cart("asha").items is Cart("ben").items)           # False
```

- `frozen=True`: attributes cannot be changed, and the object gets a hash. This fits a **value object** (see OOP foundations in Low-Level Design).
- `slots=True`: less memory, as measured in the lesson on memory.
- `items: list = []` is refused with a `ValueError`. Dataclasses protect you from the mutable default here.

## ABC or Protocol
Both describe "what an object must be able to do".

**ABC** (abstract base class): the class must inherit from it. Creating an object without the needed method fails at run time: `Can't instantiate abstract class ... without an implementation for abstract method`.

**Protocol**: nothing to inherit. Every class with the right methods fits. The checker tests this, not the running program. This is "duck typing" with a check.

```python
from abc import ABC, abstractmethod
from typing import Protocol

class Sender(Protocol):
    def send(self, to: str, text: str) -> None: ...

class Sms:                               # does not know Sender
    def send(self, to: str, text: str) -> None:
        print("sms to", to)

def remind(s: Sender) -> None:           # mypy accepts Sms here
    s.send("asha", "Your order is ready")
remind(Sms())

class Store(ABC):
    @abstractmethod
    def get(self, key): ...
try:
    Store()
except TypeError as e:
    print(e)
```

Use a Protocol at the border to code that you do not control, and for small fakes in tests. Use an ABC when you offer shared code together with the contract. A Java `interface` is close to the ABC, because `implements` is needed. A C++ `concept` is close to the Protocol, but it is checked at compile time.

## Hints that help most
- `str | None` instead of a silent `None`. The checker forces you to handle it.
- `Literal["paid", "open"]` or an `Enum` for a fixed list of values.
- `TypedDict` for a dictionary with known keys, for example a JSON answer.
- `NewType("UserId", int)`, so that nobody passes an order ID in the place of a user ID.
- `Sequence` and `Mapping` for parameters (accept much), `list` and `dict` for results (promise clearly).
- `Any` switches the check off, and it spreads. One untyped library function returns `Any`, and everything calculated from it is unchecked too.

## pydantic: checking at the border
JSON from outside can contain anything. A pydantic model checks **and converts** it when the object is created:

```python
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field, ValidationError

class OrderIn(BaseModel):
    model_config = ConfigDict(extra="forbid")      # unknown fields are an error
    sku: str = Field(min_length=1, max_length=40)
    qty: int = Field(gt=0, le=100)
    price: Decimal

print(OrderIn(sku="A1", qty="3", price="9.99"))    # "3" becomes 3
try:
    OrderIn(sku="", qty=0, price="free", admin=True)
except ValidationError as e:
    for err in e.errors():
        print(err["loc"], err["type"])
```

The second call reports **all four** problems at once, which is right for an API client.

What happens inside: at import, pydantic turns the hints into a schema and builds a validator in Rust from it. At each call, only the Rust validator runs. So the import is slow (0.2 s here, with the start of Python) and the check is fast.

```flow
JSON bytes > pydantic model at the border > plain typed objects inside > pydantic model for the answer
```

Choose the places on purpose:

- **At the border** (HTTP body, message from a queue, configuration): always validate.
- **Inside:** do not validate again. Use dataclasses. A model with two fields needs about 500 bytes, a dataclass with slots 48.
- **Assignment** is not checked by default: `order.qty = -5` works, unless you set `validate_assignment=True`.
- `"3"` becoming `3` may be wrong for you. `strict=True` refuses it.
- Always set `response_model` in FastAPI, so that an internal field such as a password hash cannot leave by accident.

```real
Where: A travel site takes bookings from partners as JSON. Six teams work on the same Python code base.
Problem: A partner sent `"adults": "2 "` with a space, and later `null`. The code compared the string with a number 14 calls deeper. The error message showed a line that had nothing to do with the cause.
Fix: Validate the whole message at the entrance with a model. By default, pydantic turns `"2 "` into 2 and refuses `null`; with `strict=True` it refuses both. Answer 422 with the list of wrong fields, and pass typed objects inwards. Keep one test for each broken message that a partner ever sent.
Problem: The team wanted types, but the first mypy run showed 9,000 errors, so nobody turned it on.
Fix: Check strictly only for new and changed modules, and keep a list of old modules that are excluded. Make the list shorter each week. Start with the modules that everybody imports.
Story: Dropbox brought type checking to almost 4 million lines of Python in about three years. At the end of 2016 about 420,000 lines were annotated. Incremental checks that took a minute fell to seconds with a daemon, and compiling mypy itself made clean runs about 4 times faster. | https://dropbox.tech/application/our-journey-to-type-checking-4-million-lines-of-python
```
@@lesson The GIL, threads, free threading and subinterpreters
Threads, locks and races in general are the subject of the topic Concurrency (start with "Race conditions: how two correct threads give a wrong result" and "Thread pools: how many workers, and what happens when they are all busy"). This lesson covers what is special in Python.

## What the GIL is
The **global interpreter lock** is one lock for the whole interpreter. A thread must hold it to run Python bytecode. So in one process, only one thread runs Python code at any moment, no matter how many cores you have.

**Why does it exist?** Every `x = y` changes a reference count. If two threads change the same count at the same time without protection, one change gets lost, and an object is freed too early or never. A lock for each object would have made normal single-threaded code slower. One big lock is simple and fast for a single thread, and it makes C extensions easy to write.

## How a thread gets it and gives it back
**Voluntarily:** before a call that waits, C code releases the GIL and takes it again afterwards. This happens for network and file operations, `time.sleep`, waiting for a lock, and database drivers. Also for long calculations in C that touch no Python objects: `hashlib` with larger data, `zlib`, and many numpy operations.

**By force:** thread B waits for the GIL. After **5 ms** (`sys.getswitchinterval()`), it sets a flag. Thread A checks this flag at the start of functions and at the end of each loop round, and then lets go.

```timeline
unit ms
Thread A, calculates: 0-5 runs; 10-15 runs
Thread B, calculates: 0-5! waits, sets the flag; 5-10 runs; 10-15! waits
```

```timeline
unit ms
Thread A, network: 0-1 Python; 1-40 waits for the network, GIL free; 40-41 Python
Thread B, network: 1-2 Python; 2-42 waits for the network, GIL free; 42-43 Python
```

In the first picture, two threads need as long as doing both jobs one after the other. In the second, two requests overlap almost completely. **So threads help when the work is waiting, and do not help when the work is Python calculation.**

## Measured
Four equal pieces of pure Python calculation, on the laptop with 12 logical cores:

```bars
One after another: 0.50 s
4 threads: 0.52 s
4 processes, already started: 0.21 s
4 subinterpreters, already started: 0.20 s
```

And 100 waits of 0.1 seconds:

```bars
log
One after another (calculated): 10 s
100 threads: 0.14 s
asyncio: 0.12 s
```

Four processes gave 2.4 times and not 4 times, because the cores of this laptop are not equal and other programs were running.

## One busy thread slows the others down
A small server thread answers one byte with one byte. Alone, a round trip takes 0.1 ms. Then a second thread starts a calculation in a loop:

```bars
Echo thread alone: 0.1 ms
Linux, plus one calculating thread: 10.7 ms
Windows, plus one calculating thread: 31 ms
```

The threads give up the GIL at each network call. To continue, they must wait until the calculating thread lets go, 5 ms each time. One round trip needs this twice: once for the answering thread and once for the asking one. That is the 10.7 ms on Linux (Python 3.12 in WSL, same laptop). On Windows (Python 3.14) it was three times as long, probably because its system timer is coarse. This is called the **convoy effect**. In a web server with threads, one request that builds a large report makes all other requests in that process slow.

## The GIL does not make your code correct
Between two bytecode instructions, another thread may run. A single operation of a built-in type is safe, for example `L.append(x)`, `D[k] = v` and `L.pop()`. Two operations together are not:

| Not atomic | Why |
|---|---|
| `count = count + step()` | Read, call, write. Another thread can write in between |
| `if key not in d: d[key] = make()` | Two threads can both see "not in" |
| `D[x] = D[x] + 1` | Read and write are two steps |

With four threads and one million additions each, `counter = counter + one()` ended between 2.8 and 3.3 million on my machine, not at 4 million. With a plain `counter += 1`, nothing was lost, because CPython 3.14 checks the flag only at calls and loop ends. **This is luck, not a promise.** Another version or the free-threaded build behaves differently. Use a `threading.Lock`, or give each thread its own counter and add them at the end.

## The build without a GIL
A second build of CPython has no GIL. It is called **free-threaded** (`python3.14t`).

| Version | Status |
|---|---|
| 3.13 | Experimental |
| 3.14 | Officially supported, but not the default |
| 3.15 | Still a separate build. C extensions can target one stable interface (`abi3t`) |

How it survives without the big lock:

- **Biased reference counting:** each object has an owner thread, which counts with cheap normal operations. Other threads use a second, atomic counter. Most objects are only used by one thread.
- **A small lock in each list, dict and set**, and lock-free reading in many cases.
- **Immortal and deferred objects:** counts of shared functions and constants are not touched all the time.
- **The cycle collector stops all threads** for a moment, and it has no generations.

The price: on average about 1% slower for one thread on macOS with ARM, and about 8% on x86-64 Linux, plus more memory. If you import a C extension that is not marked as ready, the GIL is switched on again and you get a warning. Check with `sys._is_gil_enabled()`.

**What it means for you:** calculation in threads can use all cores. But every race that was rare before is now common. Test your packages first, and keep the normal build for ordinary web services.

## Subinterpreters
One process can hold several interpreters, and since 3.12 each can have **its own GIL**. Since 3.14 there is a module for it, `concurrent.interpreters`, and a pool: `InterpreterPoolExecutor`. They share almost no objects (exceptions are immortal ones such as `None`, and `memoryview` buffers). Data is copied between them, or sent through a queue. The idea is "processes inside one process": real parallel work with a lower price for communication. The limits today: many C extensions do not support it, and starting one is not yet cheap.

## Which one to choose
| Work | Choice |
|---|---|
| Many waits, async libraries available | `asyncio` |
| Some waits, blocking libraries | `ThreadPoolExecutor` |
| Calculation in pure Python | `ProcessPoolExecutor` |
| Calculation on arrays | numpy, Polars. They release the GIL or have their own threads |
| Calculation in a web request | A job queue, outside the web process |

```python
from concurrent.futures import ThreadPoolExecutor
import threading, time

lock = threading.Lock()
done = 0

def fetch(i):
    global done
    time.sleep(0.05)            # waits: the GIL is free
    with lock:                  # shared state: always protected
        done += 1
    return i * i

start = time.perf_counter()
with ThreadPoolExecutor(max_workers=10) as pool:
    results = list(pool.map(fetch, range(20)))
print(results[:4], done, round(time.perf_counter() - start, 1), "s")   # [0, 1, 4, 9] 20 0.1 s
```

```real
Where: A Flask service with 4 processes and 8 threads each. Most requests wait for a database. One endpoint creates PDF invoices in pure Python, 2 seconds of calculation each.
Problem: When an accountant downloaded 30 invoices, the health check of the same process took longer than its limit of 1 second. The platform restarted healthy servers, and the remaining ones got even more load.
Fix: Send the invoices to a queue with worker processes, and let the browser ask for the result. Until that is ready, limit the endpoint to one request at a time per process with a semaphore, and answer 503 for the rest.
Problem: A team changed from 4 to 64 threads to make image filters faster. The throughput did not change, the latency became worse, and the memory grew.
Fix: Look at CPU per process first. If one process stays at 100% of **one** core, the GIL is the limit, and more threads cannot help. Use processes, about as many as cores.
```
@@lesson asyncio from the inside: loop, task, await, cancellation
The lesson "The event loop and the four server models" in Concurrency explains the general idea. Here you see how Python does it, because then its rules follow by themselves.

## A coroutine is a generator in disguise
Calling an `async def` function runs nothing. It returns a **coroutine object** with its own frame, like a generator. Somebody must push it. This program drives a coroutine by hand, without any event loop:

```python
class Pause:
    def __await__(self):
        answer = yield "please wait"      # leaves ALL coroutines at once
        return answer

async def inner():
    print("inner starts")
    value = await Pause()
    print("inner got", value)
    return value * 2

async def outer():
    return await inner() + 1

c = outer()                               # nothing is printed
print("the loop receives:", c.send(None))
try:
    c.send(20)                            # wake it up with an answer
except StopIteration as stop:
    print("result:", stop.value)          # 41
```

`await` between coroutines is like a normal call. Only at the very bottom, somebody `yield`s, and the whole chain freezes. Then control is back at the one who pushed.

## The four parts
```layers
Event loop | one thread; a queue of callbacks that are ready, a heap of timers, and the operating system's list of sockets
Task | pushes one coroutine; you create it with create_task
Future | an empty box for a later result; tasks that wait for it are in its list
Coroutine | your code, with its frozen frame
```

One round of the loop:

1. How long until the next timer? If callbacks are ready: zero.
2. Ask the operating system for sockets that are ready (epoll on Linux, kqueue on macOS, I/O completion ports on Windows), and wait at most that long.
3. Put the callbacks of ready sockets and expired timers into the ready queue.
4. Run everything that is in the queue now, one after another. Go to 1.

## One `await`, traced
`data = await reader.read(100)`:

```seq
Loop -> Task: run one step
Task -> Coroutine: send(None)
Coroutine -> Socket: read, no data yet
Coroutine --> Task: yields a Future
note: The task writes "wake me" into the Future and returns to the loop
Loop -> Socket: is anything ready?
Socket --> Loop: data arrived
note: The Future gets the result and puts the task into the ready queue
Loop -> Task: run one step
Task -> Coroutine: send(None), the read returns the data
```

**Hit:** if the data is already in the buffer, `await` returns at once and does not visit the loop at all. So `await` means "I may pause here", not "I will pause here". A loop that only awaits ready things never lets anybody else run. Add `await asyncio.sleep(0)` in such a loop.

In my test, awaiting an empty coroutine took 80 ns. A full round through the loop took 2.4 µs. A sleeping task needed about 1.2 KB of memory.

## Together or one after another
```python
import asyncio, time

async def call(name, seconds):
    await asyncio.sleep(seconds)
    return name

async def main():
    t = time.perf_counter()
    await call("a", 0.1); await call("b", 0.1)
    print("one after another", round(time.perf_counter() - t, 1))   # 0.2

    t = time.perf_counter()
    async with asyncio.TaskGroup() as tg:
        a = tg.create_task(call("a", 0.1))
        b = tg.create_task(call("b", 0.1))
    print("together", round(time.perf_counter() - t, 1), a.result(), b.result())   # 0.1 a b

asyncio.run(main())
```

`await` alone gives no parallel waiting. You get it only by creating **tasks**.

**Keep a reference to your tasks.** The loop holds only a weak one. `asyncio.create_task(send_mail())` without a variable can disappear in the middle. A `TaskGroup` keeps them for you.

## When one of them fails
| | `TaskGroup` (3.11) | `gather` |
|---|---|---|
| One task fails | The others are cancelled, and it waits for them | The error is raised at once, **the others continue unseen** |
| Error you get | `ExceptionGroup`, catch it with `except*` | The first error |
| "Give me what worked" | Catch errors inside each task | `return_exceptions=True` |

Use `TaskGroup` as the default.

## Cancellation
`task.cancel()` does not stop a task. It asks: on the next round of the loop, a `CancelledError` is raised at the `await` where the task is waiting. Your `finally` and `with` blocks run, and the error travels up.

- `CancelledError` is a `BaseException`, so `except Exception` does not catch it. If you catch it for cleanup, **raise it again**. Otherwise timeouts and task groups do not work any more.
- A coroutine that calculates without `await` cannot be cancelled.
- **A connection may be in the middle of an answer.** If you give it back to the pool in this state, the next user reads the rest of the old answer. Good libraries close such a connection. The story below shows what happens if not.

Timeouts are built on cancellation:

```python
import asyncio

async def slow():
    try:
        await asyncio.sleep(10)
    finally:
        print("cleanup runs")

async def main():
    try:
        async with asyncio.timeout(0.05):
            await slow()
    except TimeoutError:                 # outside the with block
        print("timeout")

    limit = asyncio.Semaphore(3)         # at most 3 calls at the same time
    now = peak = 0
    async def job():
        nonlocal now, peak
        async with limit:
            now += 1; peak = max(peak, now)
            await asyncio.sleep(0.01)
            now -= 1
    await asyncio.gather(*(job() for _ in range(20)))
    print("peak", peak)                  # 3
asyncio.run(main())
```

Set a timeout for every call to another service. Without a limit such as a `Semaphore`, a loop over 10,000 URLs opens 10,000 connections.

## Blocking the loop
There is one thread. If your code calculates or calls a blocking function, **nothing else** runs: no other request, no timer, no health check. A ticker that should run every 50 ms, while another coroutine calls `time.sleep(0.3)`:

```timeline
unit ms
Loop: 0-60 ticks; 60-360! time.sleep(0.3) blocks everything; 360-500 ticks
```

The ticker showed gaps of 63, **300**, 62, 62 ms. (On Windows, 50 ms become 63 because of the coarse system timer.)

How to find it: `asyncio.run(main(), debug=True)` logs `Executing <Task ...> took 0.201 seconds` for each step above 100 ms. In production, measure the **loop lag**: a task sleeps for 1 second again and again and records how much too late it wakes up. Since 3.14, `python -m asyncio ps PID` shows all tasks of a running process and what they wait for.

How to fix it:

| Blocking work | Fix |
|---|---|
| A library without async (requests, a normal DB driver) | An async library (httpx, asyncpg), or `await asyncio.to_thread(f, x)` |
| Calculation of more than some milliseconds | A process pool with `loop.run_in_executor`, or a job queue |
| `time.sleep` | `await asyncio.sleep` |

`to_thread` does not make Python calculation faster. The GIL is still there, but the loop at least gets its turn now and then.

## Races without threads
Only one coroutine runs at a time, but others run **at each `await`**. This account ends at -60:

```python
import asyncio
balance = 100

async def withdraw(amount):
    global balance
    if balance >= amount:              # check
        await asyncio.sleep(0)         # for example, writing a log entry
        balance -= amount              # act: the check may be old

async def main():
    await asyncio.gather(withdraw(80), withdraw(80))
    print(balance)                     # -60
asyncio.run(main())
```

Between check and act there must be no `await`, or you need an `asyncio.Lock`. With several processes, only the database can protect the value.

```real
Where: A chat service in Python answers many users at the same time. Each request reads the user's profile through a shared pool of Redis connections.
Problem: The p99 latency (the time that 99% of the requests stay under) jumped every few minutes for all users. One endpoint checked passwords with bcrypt, a slow hash function (300 ms of calculation on purpose) directly in an `async def`. During a login wave, the loop stood still.
Fix: `await asyncio.to_thread(check_password, ...)`. The Python package `bcrypt` releases the GIL while it calculates. Add an alert on loop lag above 100 ms.
Problem: Mails were sometimes never sent, without an error in the log. The task was created without keeping a reference, and its exception was never read.
Fix: Put background tasks into a set and remove them with `add_done_callback`. For work that must happen, do not use a task in memory at all. Use a queue or an outbox table.
Story: On 20 March 2023 some ChatGPT users saw data of others. When a request was cancelled after it was sent to Redis and before the answer was read, the asyncio client of redis-py kept the connection, and an unrelated request could get the old answer. Payment data of 1.2% of the Plus users who were active in a certain nine-hour window may have been visible. | https://openai.com/index/march-20-chatgpt-outage/
```
@@lesson multiprocessing: start methods, pickling, pools, shared memory
Processes are the classic way around the GIL. Each one has its own interpreter, its own memory and its own GIL. The price is paid at the start, and each time data crosses the border.

## Three ways to start a process
| | `spawn` | `fork` | `forkserver` |
|---|---|---|---|
| What happens | A fresh Python starts and imports your module again | The process is copied as it is | A small clean helper process is asked to fork |
| Speed | Slow (0.6 s here for one process) | Fast | Fast after the first one |
| Safe with threads | Yes | **No** | Yes, the helper has one thread |
| Available | Everywhere | Unix | Unix |

The default has changed, and this breaks code during upgrades:

| System | Up to 3.7 | 3.8 to 3.13 | From 3.14 |
|---|---|---|---|
| Linux | fork | fork | **forkserver** |
| macOS | fork | spawn | spawn |
| Windows | spawn | spawn | spawn |

With `fork`, a child has all global variables of the parent, for example a loaded model. With the other two, it has only what the import of your module creates. Everything else must be passed as an argument or loaded in an `initializer`. So after an upgrade to 3.14 on Linux, a worker can fail with "name is not defined" or with a pickle error. If you really need the old way, ask for it: `multiprocessing.get_context("fork")`.

## Why fork and threads do not fit
`fork` copies all memory, including **locks in the state "taken"**. But it copies only the one thread that called it. If another thread held a lock at that moment, no thread exists in the child that could ever release it.

```seq
Thread 2 -> Lock: acquire (writes a log line)
Main thread -> Child: fork()
note: The child has a copy of the lock, marked as taken
Thread 2 -> Lock: release, in the parent only
Child -> Child lock: acquire
note: The child waits for ever, with 0% CPU
```

I tried it on Linux with Python 3.12: a parent thread held a lock during the fork. The child had only 1 thread, and `lock.acquire(timeout=3)` returned `False`. The parent got the same lock without a problem. The lock can be hidden in a library: logging, a database driver, or the DNS code of the system. Since 3.12, Python gives a `DeprecationWarning` when you fork while several threads exist.

## A pool, step by step
```python
from concurrent.futures import ProcessPoolExecutor
import math

def is_prime(n):
    if n < 2:
        return False
    return all(n % d for d in range(2, math.isqrt(n) + 1))

if __name__ == "__main__":                       # needed for spawn and forkserver
    numbers = range(1_000_000, 1_000_400)
    with ProcessPoolExecutor(max_workers=4) as pool:
        flags = list(pool.map(is_prime, numbers, chunksize=50))
    print(sum(flags))                            # 32
```

1. The parent starts 4 processes. Each imports your file. Without the `if __name__` line, each child would run the main program again.
2. `map` cuts the numbers into 8 pieces of 50.
3. For each piece, the parent **pickles** the function name and the arguments to bytes, and writes them into a pipe.
4. A free worker reads and unpickles them, calculates, pickles the result, and sends it back.
5. The parent unpickles the results and gives them out in the right order.

```flow
parent > pickle > pipe > unpickle > work > pickle > pipe > unpickle > parent
```

## When the border costs more than the work
`abs(x)` for 20,000 small numbers:

```bars
log
Normal loop: 2.3 ms
Pool.map, large pieces: 7.0 ms
Pool.imap, one number per message: 3,734 ms
```

The last one is over 1,000 times slower than no pool at all. A rule of thumb: one piece of work should take at least some milliseconds, better 100 ms. Set `chunksize` for small items.

Large data hurts too. I sent an array of 100 MB to four tasks:

```bars
Pickled for each task: 1,080 ms
Shared memory, only the name is sent: 145 ms
```

`multiprocessing.shared_memory.SharedMemory` is a block that several processes see at the same time. A numpy array can use it as its storage. Two duties come with it: protect writes with a lock, and call `unlink()` exactly once at the end. Otherwise the block can stay after the program ends. Often there is an easier way: send a **file path** or an ID, and let each worker read its own part.

## What can be pickled
Functions are pickled **by name**. So a `lambda` or a function inside a function fails: `Can't pickle <function <lambda> ...>: it's not found as __main__.<lambda>`. Open files, sockets, locks and database connections cannot be sent either. Create them inside each worker, with `initializer=`.

> **Never unpickle data from a stranger.** A pickle is a small program. An object can say "to build me, call this function with these arguments", and `pickle.loads` does it.

```python
import pickle

class Evil:
    def __reduce__(self):
        return (print, ("this ran during loads()",))   # could be os.system

pickle.loads(pickle.dumps(Evil()))
```

Use JSON, Protobuf, or Safetensors for model weights. This also concerns `joblib`, old `torch.save` files, and a shared Redis cache with pickled values: whoever can write there can run code in your servers.

## Memory after a fork
In theory, a forked child shares all memory with its parent until somebody writes (copy-on-write, see the CPU topic). But in Python **reading is writing**, because of the reference counts. A parent on Linux (Python 3.12) held 2 million small objects. The child only looped over them and changed nothing:

```bars
Child's own memory after the fork: 0 MB
After reading every object: 92 MB
```

The parent used 172 MB, so over half was copied by only reading. A large numpy array does not have this problem: it has one count for the whole block. `gc.freeze()` before the fork avoids the additional writes of the cycle collector.

## Failures
- A worker is killed (for example, out of memory): `ProcessPoolExecutor` raises `BrokenProcessPool` for everything that is still open. The pool cannot be used again. The older `multiprocessing.Pool` replaces the worker, but **the lost task never returns**, and `map` waits for ever.
- `process.terminate()` runs no `finally` block, and can leave a queue broken or a lock taken. Let workers end by themselves: send a "stop" message.
- Memory grows in the workers: `max_tasks_per_child=100` replaces each one after 100 tasks.

```real
Where: A service creates preview images for uploaded documents. A web process with several threads starts a process pool for the CPU work.
Problem: About once a day, one worker hung for ever with 0% CPU. A thread of the metrics library was writing a log line at the very moment of the fork, so the child got a taken logging lock.
Fix: Use `forkserver` or `spawn` through `get_context`, and create the pool at start-up, before any thread exists. To confirm such a case, run `py-spy dump --pid PID`: the stack ends in `acquire`.
Problem: A pool made a price calculation slower, not faster. Each task received the complete price list of 60 MB as an argument.
Fix: Load the list once for each worker in the `initializer`, and send only product IDs, 500 per task.
```
@@lesson Imports, packages, environments and the supply chain
An import looks like a declaration. In reality it **runs a program**. This explains slow starts, circular import errors, and why installing a package is a security decision.

## `import shop`, step by step
1. **Hit:** is `shop` in the dictionary `sys.modules`? Then bind the name and stop. This is why a second import costs almost nothing, and why a module is a natural singleton within a process.
2. **Miss:** ask the finders: built-in modules first, then the folders in `sys.path`, in order. The first match wins.
3. Create an empty module object and put it into `sys.modules` **before** running it.
4. Run the code of the file from top to bottom (from the `.pyc`, if it is valid).
5. If it fails, remove the module from `sys.modules`, and raise the error.
6. Bind the name in your module.

```flow
sys.modules? > sys.path, folder by folder > new empty module > run the file > bind the name
```

`sys.path` begins with the folder of the script you started. So a file of yours named `random.py` or `email.py` hides the one from the standard library. The error message then comes from a completely different place. Since 3.13, Python often adds a hint to such errors.

Threads are safe here: each module has its own import lock, so it runs only once.

## Circular imports
`a.py` contains `from b import g`, and `b.py` contains `from a import f`:

```seq
main -> a: import a, runs the first line
a -> b: from b import g, runs b
b -> a: from a import f
note: a is in sys.modules, but still empty. f does not exist yet
a --> b: ImportError: cannot import name f
```

`import a` instead of `from a import f` often works, because `a.f` is looked up later, when a function is called. Ways out, best first:

1. Move the shared part into a third module that both import. A cycle usually shows that two modules are one, or three.
2. Import only for types: `if TYPE_CHECKING: from shop import Order`.
3. Import inside the function. This is acceptable as an exception.

## Side effects and start time
Everything at module level runs at import: a connection to a database, reading a file, starting a thread. Tests and small scripts then pay for it too, and a fork copies it. Put it into functions, and call them in one place at the start.

The time to start Python and import a package, best of three runs on my laptop:

```bars
Python alone: 124 ms
pydantic: 218 ms
Starlette: 443 ms
numpy: 521 ms
Flask: 1,026 ms
```

(These include reading many small files on Windows. On a Linux server the numbers are smaller, but the order is similar.) `python -X importtime -c "import app"` shows each module. For a command-line tool or a serverless function, this is often the largest part of the waiting time. Python 3.15 adds `lazy import json`: the file is loaded when the name is first used.

## Modules, packages, environments
- A **module** is one file. A **package** is a folder of modules, normally with `__init__.py`.
- `if __name__ == "__main__":` is true only in the file that you start. The same file, when imported, has its module name there.
- A **virtual environment** (`python -m venv .venv`) is a folder with its own `site-packages` and a link to one Python. "Activating" only puts it first in `PATH`. It isolates packages, not the operating system.
- A **wheel** is a finished package: unpack it and it is installed. A **source distribution** (sdist) must be built first, and building runs code from the author.
- Wheels with C code are built per Python version, system and processor: `cp314-manylinux...x86_64`. If there is none for yours, pip tries to compile it. This is the usual reason for "it works on my machine, but the Docker build fails". Alpine Linux uses another C library (musl) and needs its own wheels.

## Declared and locked versions
Two files with two jobs:

| File | Says | Written by |
|---|---|---|
| `pyproject.toml` | What you need: `httpx>=0.28,<1` | You |
| Lock file (`uv.lock`, `poetry.lock`, `pylock.toml`, or the output of `pip-compile`) | Exactly which version of **every** package, also indirect ones, with a hash | A tool |

Without a lock file, the same commit can give another program tomorrow. `pylock.toml` is the common format for all tools, defined by PEP 751 in 2025. In CI and in the image, install only from the lock file. With pip, `--require-hashes` refuses every file with a wrong or missing hash.

A **library** should allow wide ranges, because it lives together with others. An **application** should lock everything.

## Attacks through packages
| Attack | How it works | Defence |
|---|---|---|
| Typing error (typosquatting) | `reqeusts` contains malicious code | Copy names from the official page, review new dependencies |
| Dependency confusion | Your internal package name is registered publicly with a higher version | One index that you control. Do not use `--extra-index-url` for private names |
| Stolen account or build system | A real package gets a bad release | Lock file with hashes. Wait some days before you take new versions |
| Code in the build | An sdist runs code during the installation | `--only-binary :all:` |

`--extra-index-url` is dangerous because pip treats all indexes as equal and takes the best version from any of them.

Also useful: `pip-audit` finds known weaknesses, automatic update requests keep you from falling two years behind, and a CI job without secrets limits what a bad package can steal.

```real
Where: A company with 40 Python services, a shared internal package called `acme-auth`, and a CI system that builds images on each commit.
Problem: On a Monday, all builds failed, although nobody had changed anything. An indirect dependency had released a new major version during the weekend, and only the direct ones were fixed in `requirements.txt`.
Fix: Generate a complete lock file and install only from it. Update by a weekly merge request that runs all tests. Keep a mirror of the packages, so that a removed version does not stop you.
Problem: A security review found that nobody had registered the name `acme-auth` on PyPI. Anybody could have done it, and CI used `--extra-index-url`.
Fix: Point `--index-url` to one internal index that decides for each name where it comes from. Reserve your names publicly too.
Story: Between 25 and 30 December 2022, `pip` installed a false `torchtriton` package for users of PyTorch nightly on Linux. Somebody had uploaded the same name to PyPI, and PyPI was preferred. It read files such as SSH keys and sent them away through DNS queries. | https://pytorch.org/blog/compromised-nightly-dependency/
```
@@lesson Performance, and when to choose Python
Python code is often fast enough, because it waits for a database most of the time. When it is not, guessing is expensive. Measure, find the one place, and choose the smallest change that solves it.

## Why a Python loop is slow
`s += x * x` for one million numbers takes 49 ms here, so 49 ns for each round. In C, a round takes under 1 ns. Where do the 49 ns go?

1. The loop asks the list iterator for the next object: read a pointer, raise a count.
2. `x * x`: decode the instruction, check both types, read the values from two objects, multiply, **create a new object** for the result.
3. `s + ...`: the same again, and another new object. The old sum is destroyed.
4. Jump back. Look whether another thread wants the GIL.

The multiplication itself is a tiny part. The rest is the price of "every value is an object". It is called **boxing**. In addition, the objects lie scattered in memory. Adding 2 million floats in the order in which they were created took 16 ms. After shuffling the list, the same sum took 68 ms, only because of cache misses (see the topic CPU Caches).

```bars
for loop: 49 ms
sum() with a generator: 62 ms
sum() with a list comprehension: 78 ms
numpy, (a * a).sum(): 3.4 ms
numpy array in a for loop: 99 ms
```

The last line is the classic mistake: numpy with a Python loop is the **slowest**, because each element must be packed into a new object.

## Find the place: profilers
| Tool | How it works | Use it for |
|---|---|---|
| `time.perf_counter()` | A clock | One suspicion |
| `timeit` | Repeats a line many times | Comparing two small variants |
| `cProfile` | Records every call | A script on your machine. It makes calls slower, so many small functions look too expensive |
| `py-spy` | Looks at a running process from outside, some hundred times a second | **Production.** No change, no restart |
| `profiling.sampling` (3.15) | A sampling profiler inside the standard library | The same idea, without an extra package |
| Memray, `tracemalloc` | Record allocations | Memory |

A real `cProfile` output, shortened. `report()` compares 3,000 IDs with a list of 3,000 allowed IDs:

```
ncalls  tottime  cumtime  function
     1    0.000    0.107  report
     1    0.104    0.104  slow_lookup
  1501    0.001    0.003  <genexpr>
  1500    0.001    0.002  tax
```

`tottime` is the time in the function itself, `cumtime` includes everything it calls. Read `cumtime` from the top to find the way, and `tottime` to find the culprit. Here `slow_lookup` runs `if i in allowed` on a list. With `set(allowed)`, the report took 1.5 ms instead of 104 ms.

For a server: `py-spy dump --pid 4711` prints the stack of every thread now, which is perfect for "it hangs". `py-spy record -o out.svg --pid 4711 --duration 30` draws a flame graph: wide means much time.

## The order of remedies
```flow
less work > better algorithm > fewer round trips > built-ins > numpy > compiled code > more machines
```

| Slow pattern | Better | Measured here |
|---|---|---|
| `x in list` in a loop | `set` or `dict` | 104 ms to 1.5 ms |
| The same calculation again and again | `lru_cache` | `fib(25)`: 10 ms to 0.007 ms |
| `s = s + part` | `"".join(parts)` | 141 ms to 2.8 ms |
| `list.pop(0)` | `deque.popleft()` | 68 µs to 0.04 µs |
| Loop over numbers | numpy | 49 ms to 3.4 ms |
| One query per row | One query with a JOIN or `IN` | See the next lesson |

Small tricks such as storing `math.sqrt` in a local name gave only 11% here (62 to 55 ms). Since 3.11 the interpreter does most of this for you.

## numpy: why it is fast
An `ndarray` is a small header and **one block of raw values**. A million `int64` need 8 MB. The same list needs 40 MB: 8 MB for pointers and 32 MB for objects (28 bytes each, rounded up to 32).

```fields
header (type and shape and strides):8, value 0:3, value 1:3, value 2:3, value 3:3
```

- The loop runs in compiled C, with one type check for the whole array, and the CPU handles several values with one instruction.
- **Strides** say how many bytes to jump for the next element in each direction. A transpose or a slice changes only the strides and copies nothing. It is a **view**: if you change the view, you change the original.
- Order matters. Summing a 4,000 × 4,000 matrix row by row took 17 ms, column by column 158 ms.
- Traps: `int64` overflows silently, unlike a Python integer. `a * b + c` creates temporary arrays. And a tiny array is slower than a list, because each numpy call has a fixed cost.

## Compiled code
When numpy does not fit, move the hot function into another language:

| Way | Effort | Fits |
|---|---|---|
| Numba (`@njit`) | One line | Number loops over arrays |
| Cython | Python with C types | Existing Python code, step by step |
| PyO3 (Rust), pybind11 (C++) | A real second language | Parsers, large libraries. pydantic does this |
| `ctypes`, `cffi` | No build with Python needed | Calling an existing C library |

The function in C:

```c
#include <stddef.h>
#include <stdint.h>

int64_t sum_squares(const int64_t *a, size_t n) {
    int64_t s = 0;
    for (size_t i = 0; i < n; i++)
        s += a[i] * a[i];
    return s;
}

int main(void) { int64_t a[] = {1, 2, 3}; return sum_squares(a, 3) == 14 ? 0 : 1; }
```

Called through `ctypes` on the same million numbers, it took 0.75 ms against 49 ms for the Python loop. One rule decides if this pays off: **cross the border rarely**. One call with a million numbers is excellent. A million calls with one number would be slower than plain Python.

## When to choose Python in a design
**Good fit:** web APIs that mostly wait for databases and other services, data pipelines, machine learning, automation, and new products where the speed of change matters most.

**Poor fit:** a few microseconds of latency, heavy calculation per request that no library covers, hundreds of thousands of connections with real work on each, phones, and very small memory.

**How to scale around the limits:**

1. Processes instead of threads for CPU work. More pods instead of larger ones.
2. Move CPU work out of the request into a queue.
3. Let the database, Redis, numpy or Polars do the loop.
4. Write one hot service in Go, Java, Rust or C++, and leave the other thirty in Python.

A calculation for the interview: a request uses 10 ms of CPU in Python. One core then gives at most 100 requests per second. For 2,000 requests per second at 60% load, you need 2,000 / 100 / 0.6 = 34 cores. In a language that needs 2 ms, you need 7. If a core costs 25 dollars a month, the difference is 27 × 25 = 675 dollars. Compare this with the monthly cost of developers who must learn and run a second language. At 50 times the traffic, the answer changes.

```real
Where: A logistics company calculates delivery routes each night with a Python program. With more customers, 2 hours became 9 hours, and the trucks waited.
Problem: The team planned a rewrite in Go for three months. Nobody had measured. `py-spy` showed after ten minutes that 80% of the time went into one function, which computed the same distances between the same places again and again.
Fix: Store the distance matrix once in a numpy array. The run took 1.5 hours. Later, the inner loop went into Numba. The rest of the program stayed as it was.
Problem: After "everything to pandas", an API became slower. It built a data frame with 5 rows for each request.
Fix: Use numpy and pandas for thousands of rows or more. For a handful, dictionaries and dataclasses are faster and easier to read. Measure with real sizes.
```
@@lesson Python in web services: WSGI, ASGI, workers and pools
This lesson follows one request from the socket to your function. Then it calculates how many workers, threads and database connections you need. These numbers are a favourite topic in system design interviews.

## Two contracts between server and framework
A Python framework does not talk to sockets itself. A server does this and calls the framework through a fixed interface.

**WSGI** (since 2003, used by Flask and classic Django): one function call per request. The call returns when the response is ready.

**ASGI** (FastAPI, Starlette, modern Django): an `async` function which receives and sends messages. So it can also do WebSockets, long streams, and thousands of waiting requests.

Both are small enough to write by hand:

```python
import asyncio

def wsgi_app(environ, start_response):
    start_response("200 OK", [("Content-Type", "text/plain")])
    return [f"hello {environ['PATH_INFO']}".encode()]

async def asgi_app(scope, receive, send):
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": f"hello {scope['path']}".encode()})

# What a server does with them, without the network:
print(wsgi_app({"PATH_INFO": "/a"}, lambda status, headers: print(status)))

async def server():
    async def send(message): print(message["type"])
    await asgi_app({"type": "http", "path": "/b"}, None, send)
asyncio.run(server())
```

## The way of a request
```seq
Client -> Load balancer: HTTPS request
Load balancer -> Worker: HTTP over a kept connection
Worker -> Framework: calls the app
Framework -> Your view: after middleware, routing and validation
Your view -> Database: query with a connection from the pool
Database --> Your view: rows
Your view --> Client: response, back through all layers
```

In **Django**, a request goes through the middleware from top to bottom, then to the view, the ORM and the template, and back through the middleware from bottom to top. In **FastAPI**, Starlette does the routing, FastAPI resolves the dependencies (`Depends`), pydantic checks the body, your function runs, and pydantic writes the response.

## gunicorn: one arbiter, many workers
gunicorn uses the **pre-fork** model. A parent process, the arbiter, opens the socket, forks the workers and watches them. It never touches a request. Every worker takes connections from the same socket.

| Worker type | Requests at the same time in one process | Choose it for |
|---|---|---|
| `sync` | 1 | Short CPU work behind a proxy |
| `gthread` | Number of threads | Flask and Django with a database. A good default |
| ASGI (uvicorn) | Thousands of waiting ones | FastAPI, WebSockets, slow external APIs |
| `gevent` | Many, by replacing blocking calls | Old code with much waiting. Some libraries do not work with it |

For uvicorn under gunicorn, install the package `uvicorn-worker`. The older module `uvicorn.workers` is deprecated. Recent gunicorn versions also have an ASGI worker of their own (`--worker-class asgi`). `uvicorn --workers 4` can also manage processes by itself. In Kubernetes, many teams run a single process in each pod and let the platform do the rest.

Settings to know, with gunicorn's defaults:

| Setting | Default | Meaning |
|---|---|---|
| `timeout` | 30 s | A worker that gives no sign of life for so long is killed and replaced |
| `graceful_timeout` | 30 s | Time to finish requests after a stop signal |
| `max_requests` | 0 (off) | Restart a worker after so many requests, against slow memory growth |
| `max_requests_jitter` | 0 | A random part, so that not all workers restart together |
| `preload_app` | off | Load the app before the fork. Saves memory, but see the traps of fork |

With `sync`, a request that takes 31 seconds kills the worker. The log says `WORKER TIMEOUT`. A higher timeout hides this. The better answer is a job queue.

## `def` or `async def` in FastAPI
- `async def` runs **directly on the event loop**. It must never block.
- `def` runs in a pool of **40 threads**. It may block.

I sent 100 requests at the same time to a small **Starlette** app in one uvicorn process. FastAPI is built on Starlette and uses the same thread pool. Each request waits 0.1 seconds:

```bars
log
async def with await asyncio.sleep: 0.14 s
def with time.sleep, 40 threads: 0.38 s
async def with time.sleep: 10.15 s
```

The second value fits the theory: 100 requests in 40 threads need 3 rounds of 0.1 s, plus some overhead. In the third case, everything ran one after another. A small `/ping` request sent at the same time was answered in 1 ms, 9 ms, and **10,098 ms**.

So: if the library is blocking (most classic database drivers, `requests`), write `def`. An `async def` with one blocking call is worse than no async at all.

## How many workers? A calculation
A request needs 40 ms: 10 ms of CPU and 30 ms of waiting for the database. The pod has 4 CPUs.

1. **Limit by CPU:** one process uses at most one core, because of the GIL. 1,000 / 10 = 100 requests per second for each process.
2. **Processes:** 4, one for each core. Maximum 400 per second. Plan for 60%: **240 per second**, so 60 for each process.
3. **Threads:** by Little's law (requests in progress = requests per second × seconds for each), 60 × 0.04 s = 2.4 requests are in progress in each process. Peaks need more, so take 8 threads.
4. **Memory:** 4 × 250 MB = 1 GB, plus reserve for peaks. Limit the pod to 1.5 GB.

gunicorn's rule of thumb is `2 × cores + 1` for `sync` workers. It assumes that a worker waits about half of the time. Do not use it without a look at your own ratio of CPU and waiting.

> `os.cpu_count()` in a container returns the CPUs of the **host**. On a node with 64 cores, the formula gives 129 workers in a pod with 2 CPUs. Python's developers decided not to read the container limit. Set the number yourself, or set `PYTHON_CPU_COUNT` (3.13). See the lesson on what languages see inside a limit in Docker and Containers.

## Database connections: multiply before you deploy
Each **process** has its own pool. SQLAlchemy allows 5 connections plus 10 in overflow, so 15 for each engine.

```flow
6 pods > × 4 processes > × 15 connections > 360 connections
```

PostgreSQL allows 100 by default. The service works in tests, and it fails on the first busy day with `too many clients already`. During a rolling update, old and new pods exist together, so for a moment it can be up to twice as much.

What you do:

- Limit the pool to what the threads can use. 8 threads need at most 8 connections: `pool_size=8, max_overflow=0`. This gives 6 × 4 × 8 = 192. It is better than 360, but still more than 100, so the next step is needed too.
- Put **PgBouncer** in between: many client connections, few real ones.
- Create the engine **after** the fork. Two processes that share one socket read each other's answers. SQLAlchemy recommends `engine.dispose(close=False)` in the child.
- Set `pool_timeout` to a few seconds. The default of 30 seconds only makes the queue longer.
- Django opens one connection for each thread, and by default a new one for each request (`CONN_MAX_AGE = 0`). Under ASGI, use a real pool instead, such as the one for PostgreSQL that Django has since 5.1.

**Pool exhaustion**, step by step: all connections are in use, the next request waits, its thread is blocked, soon all threads are blocked, and the health check fails too. The usual cause is not a small pool but a long hold: a slow query, or a call to another service **while a transaction is open**.

## The N+1 problem
```python
import sqlite3

db = sqlite3.connect(":memory:")
db.executescript("""
CREATE TABLE customers(id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE orders(id INTEGER PRIMARY KEY, customer_id INTEGER);
INSERT INTO customers VALUES (1, 'Asha'), (2, 'Ben');
INSERT INTO orders VALUES (10, 1), (11, 2), (12, 1);
""")
count = 0
def run(sql, *args):
    global count
    count += 1
    return db.execute(sql, args).fetchall()

for order_id, customer_id in run("SELECT id, customer_id FROM orders"):
    run("SELECT name FROM customers WHERE id = ?", customer_id)
print("queries:", count)                     # 4: 1 + N

count = 0
run("SELECT o.id, c.name FROM orders o JOIN customers c ON c.id = o.customer_id")
print("queries:", count)                     # 1
```

In an ORM, the second query hides behind an attribute: `order.customer.name`. With 200 orders and 1 ms for each round trip, the page needs 201 ms instead of 1 or 2 ms. The database is not slow, and the slow query log stays empty.

- Django: `select_related("customer")` makes a JOIN, for one object. `prefetch_related("items")` makes one more query with `IN`, for lists.
- SQLAlchemy: `joinedload` and `selectinload`.
- Protect yourself: a test that counts queries (`assertNumQueries` in Django), and the number of queries per request as a metric.

## A clean stop
A deployment sends **SIGTERM** to the process. It should stop accepting, finish what is running, close the pools, and exit.

1. The platform takes the pod out of the load balancer. This takes a few seconds, so wait about 5 seconds before you stop accepting.
2. gunicorn tells its workers to finish, for at most `graceful_timeout`.
3. Your shutdown code runs (`lifespan` in FastAPI): send the last metrics, close the pools.
4. After the grace period of the platform (30 seconds in Kubernetes by default), SIGKILL follows. So 5 + `graceful_timeout` must be **less** than 30. Set it to 20.

Start the server with the exec form in the Dockerfile, `CMD ["gunicorn", ...]`. With the shell form, a shell can be process 1, and it does not pass on the signal. The lesson "PID 1: signals, zombies and a clean stop" in Docker and Containers shows the details. Also set `PYTHONUNBUFFERED=1`, or the last log lines can be lost in a buffer.

```real
Where: A ticket shop with FastAPI, SQLAlchemy and PostgreSQL. 10 pods with 4 processes each. Normal traffic is 300 requests per second.
Problem: At the start of a concert sale, the answers became slow, then all pods were restarted in turn. The code opened a transaction, called the payment provider (2 seconds), and then committed. Each payment kept a connection for 2 seconds.
Fix: Three steps: reserve the seat and commit, call the provider without any connection, then store the result in a second short transaction. The time a connection is held fell from 2 s to 10 ms, so the same pool can serve 200 times as many payments.
Problem: One new endpoint was `async def` but used the blocking `requests` library for an address check. When the address service became slow, all endpoints of the process stood still, and also `/health`.
Fix: Use `httpx.AsyncClient` with a timeout of 1 second, one client for the whole process. In CI, let Ruff look for blocking calls in async functions (the `ASYNC` rules).
```
@@lesson Background jobs with Celery, and eight production incidents
The first half shows how a job survives a crash, or does not. The second half is a list of the typical Python incidents, each with symptom, cause, proof and fix.

## The path of a job
```graph
node Web app 0 0
node Broker 1 0 queue
node Worker parent 2 0
node Child 1 3 0
node Child 2 3 1
node Result store 1 1 store
Web app -> Broker: message: task name + arguments
Broker -> Worker parent: fetches ahead
Worker parent -> Child 1: runs the task
Worker parent -> Child 2
Child 2 -> Result store: result (optional)
```

`send_invoice.delay(42)` does not run anything. It writes a small message with the task name and the arguments to a **broker** (RabbitMQ or Redis). A worker takes it and calls the function in one of its child processes.

**Send IDs, not objects.** An order as an argument is a copy from the past. When the job runs, the order may be cancelled. Send 42 and load it again.

**Send after the commit.** If the message is sent inside a transaction, a fast worker can look for order 42 before it is visible. In Django, use `transaction.on_commit`. If the job must not be lost, even if the process dies between commit and send, you need the outbox pattern (see Microservices).

## When is a message finished? The ack
The **ack** tells the broker that it can forget the message.

| | Ack before the work (Celery's default) | Ack after the work (`acks_late=True`) |
|---|---|---|
| Worker dies in the middle | The job is **lost** | The job runs **again** |
| You need | Jobs that may get lost | Jobs that may run twice: **idempotent** |

There is a trap in the second column: if only the child process is killed (out of memory, for example), Celery still sends the ack. If the job should come back in this case too, set `task_reject_on_worker_lost=True`. But a job that always kills its worker will then come back for ever, so limit the number of tries.

## Redis and the visibility timeout
The Redis lists that Celery uses have no ack of their own. Celery notes when a message was given to a worker. If there is no ack within the **visibility timeout** (default **1 hour**), the message is given to somebody else.

```timeline
unit min
Worker 1: 0-90 a job that takes 90 minutes, with late ack
Worker 2: 60-150! gets the same job again after 60 minutes
```

The same happens with `countdown` and `eta`: a job planned for 3 hours later is held by a worker without an ack, and it runs several times. Remedies: cut long jobs into short ones. Keep plans for the future in a database table that a periodic task reads. Raise the timeout only if you accept that jobs of a crashed worker come back later.

## Retries that do not make it worse
- `autoretry_for=(ConnectionError,)`, `retry_backoff=True` waits up to 1, 2, 4, 8 seconds, at most 10 minutes. Randomness (jitter) is on by default: the real wait is a random time up to that value, so that 1,000 failed jobs do not come back in the same second.
- By default there are 3 retries. After that, the job is marked as failed. Store it where a person will look.
- Never retry an error that cannot improve, such as a wrong address.
- Set `soft_time_limit` (an exception inside the task) and `time_limit` (the process is killed). Without them, a hanging connection blocks a child for ever.

## Fetching ahead
A worker takes more messages than it can run at once: 4 for each child by default. This is good for many tiny jobs. With long jobs, several messages wait behind a slow one (four with the default early ack, three with late acks), while another worker is idle. For long jobs, use `worker_prefetch_multiplier=1` together with late acks, and separate queues for short and long jobs.

This is the pattern for a job that may run twice:

```python
import sqlite3

db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE sent(order_id INTEGER PRIMARY KEY)")

def send_invoice(order_id):
    with db:                                     # one transaction
        row = db.execute("INSERT INTO sent VALUES (?) ON CONFLICT DO NOTHING", (order_id,))
        if row.rowcount == 0:
            return "already done"
        # write the mail into an outbox table here, in the same transaction
        return "queued once"

print(send_invoice(42), "/", send_invoice(42))   # queued once / already done
```

A worker gets **SIGTERM** during a deployment and finishes its running tasks (warm shutdown). If the platform waits only 30 seconds and the task needs 5 minutes, SIGKILL ends it. So set a longer grace period for workers than for web servers.

## Eight incidents
**1. Memory grows without end**
- Symptom: the memory of each worker rises in a straight line, and then the container ends with exit code 137.
- Cause: a dictionary, an `lru_cache(maxsize=None)`, a list of callbacks, or metric labels with IDs.
- Confirm: two `tracemalloc` snapshots, 10 minutes apart. If they show nothing, use Memray, because the memory is in C code.
- Fix: a maximum size for every cache. `max_requests` only as a safety net.

**2. The event loop is blocked**
- Symptom: all endpoints of one process are slow at the same moment, also `/health`. CPU is low, or one core is full.
- Cause: a blocking call or a calculation inside `async def`.
- Confirm: `py-spy dump` shows the main thread inside `requests`, `time.sleep`, or a JSON of 50 MB. The loop lag metric jumps.
- Fix: an async library, `to_thread`, or a queue.

**3. A child process hangs after a fork**
- Symptom: a worker never finishes, with 0% CPU, seldom and at random.
- Cause: a lock that another thread held during the fork.
- Confirm: `py-spy dump --pid` on the child ends in `acquire`.
- Fix: `forkserver` or `spawn`. No threads before the fork.

**4. The connection pool is exhausted**
- Symptom: `QueuePool limit of size 5 overflow 10 reached`, and the database itself is bored.
- Cause: a slow external call inside a transaction, or connections that are not given back.
- Confirm: in PostgreSQL, `pg_stat_activity` shows many sessions `idle in transaction`.
- Fix: short transactions, `with` for every session, `idle_in_transaction_session_timeout`.

**5. Time zones**
- Symptom: `can't compare offset-naive and offset-aware datetimes`, or a report is wrong by some hours, or by one hour twice a year.
- Cause: `datetime.now()` without a zone on servers with different settings.
- Confirm: search the code for `now()` and `utcnow(`. Look at a row that was written near midnight.
- Fix: aware UTC values everywhere, `timestamptz` in PostgreSQL.

**6. Money and floats**
- Symptom: totals differ by one cent, and only for some amounts.
- Cause: `float`, or rounding at two different places.
- Confirm: calculate one wrong invoice by hand with `Decimal`.
- Fix: integers in the smallest unit or `Decimal`, and one written rule for rounding.

**7. Pickle from an untrusted place**
- Symptom: a security report, or an unknown process that was started by your worker.
- Cause: `pickle.loads` on data from a cache, a queue, a cookie or a downloaded model.
- Confirm: search for `pickle`, `joblib`, `torch.load` and `yaml.load`. Who can write to the source?
- Fix: JSON or Safetensors, a password and network rules for Redis. Celery uses JSON by default, so keep it.

**8. A dependency breaks the build or the program**
- Symptom: a new image fails, but the code has not changed.
- Cause: an indirect package without a fixed version.
- Confirm: compare `pip freeze` of the last good image with the new one.
- Fix: go back to the last good image first. Then introduce a complete lock file.

## The first five minutes
```flow
what changed? > one process or all? > CPU, memory or waiting? > py-spy dump > act: roll back, restart, limit
```

Take the `py-spy dump` **before** you restart. After the restart, the proof is gone. In containers, `py-spy` needs the permission `SYS_PTRACE`, so prepare it before you need it.

```real
Where: A shop sends receipts, builds monthly statements and resizes images with Celery and Redis.
Problem: In January, 3,000 customers received their yearly statement up to five times. The job ran for 70 to 300 minutes with late acks, and the visibility timeout was one hour.
Fix: Create one short job for each customer, and store "statement 2025 for customer 9 is sent" in a table with a unique key. Now a second delivery changes nothing.
Problem: Password mails arrived 40 minutes late, because 200,000 image jobs were in the same queue before them.
Fix: Separate queues with their own workers for urgent, normal and bulk jobs. Alert on the age of the oldest message in the urgent queue.
Story: In February 2024, JFrog reported around 100 harmful AI models on Hugging Face. One contained a pickle that opened a connection to the attacker and gave a shell on the computer of the person who loaded it. | https://jfrog.com/blog/data-scientists-targeted-by-malicious-hugging-face-ml-models-with-silent-backdoor/
```
@@lesson Testing, and Python in the coding round
A test that checks the wrong thing gives false safety. A coding solution that hides an O(n²) step fails at the last example. Both topics are about knowing what your code really does.

## pytest: fixtures
A **fixture** prepares something and cleans it up. The test asks for it by the name of its parameter. The part after `yield` always runs, even if the test failed.

```flow
collect tests > run fixtures up to yield > run the test > run the code after yield
```

| Scope | Created | Use for |
|---|---|---|
| `function` (default) | For each test | Everything that a test changes |
| `module` | For each file | A slow, read-only thing |
| `session` | Once | Starting a database in a container |

The usual design for a database: start it once (`session`), and open a transaction for each test (`function`) that is rolled back at the end. So tests are fast and do not see each other's data.

## Mock where the name is looked up
`shop.py`:

```python
import httpx

def fetch_rate(currency):
    return httpx.get(f"https://rates.example/{currency}").json()["rate"]

def price_in(amount, currency):
    return round(amount * fetch_rate(currency), 2)
```

`test_shop.py`:

```python
from unittest.mock import create_autospec, patch
import pytest
import shop

@pytest.fixture
def cart():
    items = []
    yield items              # the test runs here
    items.clear()

def test_cart_starts_empty(cart):
    assert cart == []

@pytest.mark.parametrize("amount, expected", [(10, 20.0), (0, 0.0)])
def test_price(amount, expected):
    with patch("shop.fetch_rate", return_value=2.0) as rate:
        assert shop.price_in(amount, "EUR") == expected
    rate.assert_called_once_with("EUR")

def test_wrong_call_is_noticed():
    fake = create_autospec(shop.fetch_rate, return_value=2.0)
    with pytest.raises(TypeError):
        fake("EUR", "one argument too many")
```

`patch` replaces a **name in a module**, not a function in general. If `checkout.py` contains `from shop import fetch_rate`, it has its own name for the function. Then you must patch `checkout.fetch_rate`. Patching `shop.fetch_rate` changes nothing there, and the test calls the real service.

```graph
node checkout.fetch_rate 0 0
node shop.fetch_rate 0 1
node real function 1 0.5
checkout.fetch_rate -> real function
shop.fetch_rate -> real function
```

- A plain `Mock` accepts everything, also calls that would fail in reality. Use `create_autospec` or `autospec=True`.
- Mock only at the border (HTTP, time, payment). If a test mocks five internal functions, it repeats the code and finds no bugs.
- A better way for your own code: pass the dependency as a parameter, and give the test a small fake class.

## Async and property tests
An `async def test_...` needs a plugin such as `pytest-asyncio` or `anyio`. Without one, use `asyncio.run(...)` inside a normal test. Give every async test a timeout, because a forgotten event otherwise hangs the whole run.

A **property test** does not check one example. It checks a rule for many random inputs, such as "decode(encode(x)) gives x". The library Hypothesis does this well and reduces a failure to the smallest example. The idea in plain Python:

```python
import random

def encode(parts):
    return "".join(f"{len(p)}:{p}" for p in parts)

def decode(text):
    out = []
    while text:
        size, rest = text.split(":", 1)
        out.append(rest[:int(size)])
        text = rest[int(size):]
    return out

rnd = random.Random(7)                       # fixed seed: a failure can be repeated
for _ in range(500):
    parts = ["".join(rnd.choices("ab:1 ", k=rnd.randrange(6))) for _ in range(rnd.randrange(5))]
    assert decode(encode(parts)) == parts
print("500 cases ok")
```

Good properties: there and back again, "sorting twice changes nothing", "the parts add up to the total", "the fast version equals the slow, simple one".

## Coding round: the hidden cost
| You write | Real cost | Better |
|---|---|---|
| `if x in some_list` in a loop | O(n) each time | `set` |
| `q.pop(0)` | O(n) | `deque` |
| `s[1:]` in a recursion | O(n) copy each time | Pass an index |
| `result = result + [x]` in a loop or recursion | O(n) copy each time | `append`, or `+=`, which extends in place |
| `sorted(x)[:k]` | O(n log n) | `heapq.nsmallest(k, x)`: O(n log k) |
| `min(list)` in a loop | O(n) each time | A heap |
| `[[0] * m] * n` | **Wrong:** n times the same row | `[[0] * m for _ in range(n)]` |
| Deep recursion (over 1,000) | `RecursionError` | Your own stack |

Know these from the standard library: `Counter`, `defaultdict`, `deque`, `heapq`, `bisect`, `itertools.accumulate`, `itertools.pairwise`, `functools.cache`, `zip(*matrix)` for a transpose, `divmod`, `math.gcd`. Say the cost aloud when you use them.

## Two small classes with a lock
The versions in several languages are in the lesson "Classic problems 2: print in order, rate limiter, LRU cache, once-only" in Concurrency. Here is the short Python way:

```python
from collections import OrderedDict
import threading, time

class LRUCache:
    def __init__(self, capacity):
        if capacity < 1:
            raise ValueError("capacity must be at least 1")
        self._cap = capacity
        self._data = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key, default=None):
        with self._lock:
            if key not in self._data:
                return default                    # miss
            self._data.move_to_end(key)           # hit: now the newest
            return self._data[key]

    def put(self, key, value):
        with self._lock:
            self._data[key] = value
            self._data.move_to_end(key)
            if len(self._data) > self._cap:
                self._data.popitem(last=False)    # throw away the oldest

class TokenBucket:
    def __init__(self, rate, burst, clock=time.monotonic):
        self._rate, self._burst, self._clock = rate, burst, clock
        self._tokens, self._last = burst, clock()
        self._lock = threading.Lock()

    def allow(self):
        with self._lock:
            now = self._clock()
            self._tokens = min(self._burst, self._tokens + (now - self._last) * self._rate)
            self._last = now
            if self._tokens < 1:
                return False
            self._tokens -= 1
            return True

c = LRUCache(2)
c.put("a", 1); c.put("b", 2); c.get("a"); c.put("c", 3)
print(c.get("a"), c.get("b"), c.get("c"))         # 1 None 3

t = [0.0]                                         # a clock that the test controls
b = TokenBucket(rate=2, burst=3, clock=lambda: t[0])
print([b.allow() for _ in range(4)])              # [True, True, True, False]
t[0] = 1.0
print([b.allow() for _ in range(3)])              # [True, True, False]
```

Why is a lock needed, with the GIL? `get` consists of a check, a move and a read. Another thread can remove the key in between. And the limit is per process: with 4 workers, 4 buckets exist. For one limit over all servers, use Redis.

The clock as a parameter is a good detail to mention: the test needs no `sleep`.

## A small design round: a parking lot
Rules: spots for bikes, cars and trucks. A small vehicle may use a larger spot. Price per started hour.

```python
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import Protocol
import heapq, math, threading

class Size(Enum):
    BIKE = 1
    CAR = 2
    TRUCK = 3

@dataclass(frozen=True, slots=True)
class Ticket:
    id: int
    plate: str
    spot: int
    start: datetime

class Pricing(Protocol):
    def cents(self, stay: timedelta) -> int: ...

class Hourly:
    def __init__(self, cents_per_hour: int):
        self._rate = cents_per_hour
    def cents(self, stay: timedelta) -> int:
        return math.ceil(stay / timedelta(hours=1)) * self._rate

class LotFull(Exception):
    pass

class ParkingLot:
    def __init__(self, spots: dict[int, Size], pricing: Pricing,
                 clock=lambda: datetime.now(timezone.utc)):
        self._free = {s: [] for s in Size}            # one heap per size: nearest spot first
        for number, size in spots.items():
            heapq.heappush(self._free[size], number)
        self._size_of = dict(spots)
        self._pricing, self._clock = pricing, clock
        self._open: dict[int, Ticket] = {}
        self._next_id = 1
        self._lock = threading.Lock()

    def park(self, plate: str, size: Size) -> Ticket:
        with self._lock:                              # find and take in one step
            for s in Size:
                if s.value >= size.value and self._free[s]:
                    spot = heapq.heappop(self._free[s])
                    break
            else:
                raise LotFull(size.name)
            ticket = Ticket(self._next_id, plate, spot, self._clock())
            self._next_id += 1
            self._open[ticket.id] = ticket
            return ticket

    def leave(self, ticket_id: int) -> int:
        with self._lock:
            ticket = self._open.pop(ticket_id)        # KeyError: unknown or used twice
            heapq.heappush(self._free[self._size_of[ticket.spot]], ticket.spot)
        return self._pricing.cents(self._clock() - ticket.start)

now = [datetime(2026, 1, 1, 9, tzinfo=timezone.utc)]
lot = ParkingLot({1: Size.BIKE, 2: Size.CAR}, Hourly(300), clock=lambda: now[0])
t1 = lot.park("AB-1", Size.CAR)
t2 = lot.park("CD-2", Size.BIKE)
try:
    lot.park("EF-3", Size.CAR)
except LotFull as e:
    print("full:", e)                                 # full: CAR
now[0] += timedelta(minutes=61)
print(t1.spot, t2.spot, lot.leave(t1.id))             # 2 1 600
```

Points to say: money in cents, time in UTC, 61 minutes are two started hours, the price rule can be exchanged (strategy), parking costs O(log n), and one lock is enough for one entrance system. For many entrances with several servers, the free spots move into a database with a conditional update.

```real
Where: A team of 12 with 4,000 tests. A complete run took 25 minutes and failed at random about twice a day.
Problem: The random failures came from tests that shared a user created by a `session` fixture. One test changed the user's country, and the next one failed if it came later in the order.
Fix: Shared fixtures only for things that nobody changes. Everything else per test, inside a transaction that is rolled back. Run the tests in random order (`pytest-randomly`) to find hidden dependencies early.
Problem: All tests passed, but the release failed at the first payment. The mock had accepted `charge(amount=..., curency=...)` with a typing mistake, which the real client refused.
Fix: `autospec=True` for all mocks, and one contract test against the test system of the provider each night.
```
@@lesson Mock interview: Python in depth
Answer aloud before you read. The interviewer picks one sentence from your answer and goes deeper.

## Chain 1: the slow API
**Our FastAPI service has 200 ms latency at night and 5 seconds at noon. CPU is at 30%. Where do you look?**
Low CPU and high latency means waiting. I ask what each request waits for: a database connection, another service, or the event loop itself. I look at the time to get a connection from the pool, and at the loop lag.

**Loop lag is 4 seconds.**
Then something blocks the loop. I run `py-spy dump` on a worker at noon, a few times. If the main thread is always inside the same function, that is the culprit.

**It is in `requests.post`, inside an `async def`.**
One waiting call stops every request in the process. As a quick fix, I change the endpoint to `def`, so it runs in a thread. The proper fix is `httpx.AsyncClient` with a timeout.

**Why was it fine at night?**
At night, one request at a time was blocked for 200 ms, and nobody else was waiting. At noon, the waiting times add up, because the requests go one after another.

A weak answer: "I add more pods," before asking what the requests wait for.

## Chain 2: the GIL
**What is the GIL?**
One lock for the interpreter. Only the thread that holds it runs Python bytecode. It protects the reference counts and other inner data.

**So are threads useless in Python?**
No. The lock is released while a thread waits for the network or a disk, and in many C functions. In a service that mostly waits, threads work well.

**Then I do not need locks in my own code?**
You do. The GIL can change hands between two bytecode instructions. `if key not in d: d[key] = make()` can run twice. A single `append` is safe, a check followed by an action is not.

**We have 3.14. Is the GIL gone?**
Not in the normal build. There is a separate free-threaded build. It is officially supported since 3.14, a bit slower for one thread, and some C extensions switch the GIL on again. I would test it for CPU work in threads, and not for a normal web service.

A weak answer: "Python cannot do two things at the same time."

## Chain 3: memory
**A worker starts with 250 MB and has 1.4 GB after two days. What do you do?**
First I look at the shape of the curve. A straight line suggests a leak. A jump that stays suggests one large request and fragmentation.

**It is a jump, at 14:05 yesterday.**
I look in the access log for that minute. Probably an export that built a large list. The objects are gone, but the arenas cannot be given back while a few small objects still live in them.

**How would you prove it?**
I repeat the same request in a test, and measure the memory before and after it. A second run of the same request should not grow it much further, because Python uses the free blocks again. A real leak grows each time.

**And the fix?**
Stream the export in blocks. Then the peak never happens. `max_requests` is my safety net, not my fix.

A weak answer: "I call `gc.collect()`." It frees only cycles. It does not help with living references or fragmentation.

## Chain 4: dict
**How does a dict find a key?**
It calculates the hash, takes the lowest bits as an index into a small table, and finds the position of the entry there. Then it compares the stored hash and the key.

**And if another key is already there?**
It is a collision. It tries the next place by a formula which also uses the upper bits of the hash. An empty place means that the key does not exist.

**What is the worst case?**
O(n), if all hashes are equal. Python randomises string hashes for each process, so an attacker cannot prepare such keys.

**We use `hash(user_id) % 8` to choose a Redis shard.**
With a string, this gives a different shard in each process. I would use `crc32` or SHA-256, and consistent hashing if the number of shards can change.

A weak answer: "Lookup is always O(1)."

## Chain 5: sizing
**2,000 requests per second. Each needs 15 ms of CPU and 60 ms of waiting. How many pods with 2 cores?**
One core gives 1,000 / 15, about 66 per second. At 60% load, I plan with 40. So I need 2,000 / 40 = 50 cores, or 25 pods with 2 processes each.

**Threads for each process?**
40 per second × 0.075 s = 3 in progress on average. I take 8, for peaks.

**The database allows 200 connections.**
50 processes × 8 threads = 400 at most. That is too many. On average only 50 × 3 = 150 requests are in progress, and not all are in a query. I put PgBouncer in between with 100 real connections, and limit each pool.

**CPU is the expensive part. What would you do about it?**
Profile. 15 ms is a lot for an API. It is often JSON, ORM objects for rows that are never shown, or validation done twice. If 15 ms become 7.5 ms, I save half of the pods, which is cheaper than another language.

A weak answer: "`2 × cores + 1` workers," without asking what the requests do.

## Chain 6: a job that runs twice
**Customers got the same invoice twice. You use Celery with Redis.**
How long does the job take, and are late acks on? If it takes more than an hour, Redis gives it to a second worker, because the visibility timeout is over.

**It takes two minutes.**
Then maybe a worker died after sending and before the ack, or the code retried after a timeout, although the first mail had been sent.

**Can you make it exactly once?**
Not across a mail provider. I store "invoice 42 is sent" with a unique key and pass an idempotency key to the provider. A small gap remains, and there I choose: rather twice than never for an invoice.

**Would you switch to early acks?**
Then a crash loses the invoice, and nobody notices. A duplicate is annoying. A missing one costs money.

A weak answer: "Kafka would solve it."

> At the end, name one thing you would measure first and one risk you would accept. It shows that you decide, and do not only list facts.

@@lesson Coding round: implement it in Python
In a Python interview you are often asked to build a piece of the language or its library yourself: a decorator, a cache, an iterator. The interviewer wants to see closures, generators and `asyncio` in use, not a sorting algorithm.

## The tasks
Try each one for 25 minutes. Then compare it with the solution below.

```problems
py-retry | Retry decorator with backoff, for sync and async functions | - | Hard core | Three levels of functions: settings, function, call. Choose the async wrapper with inspect.iscoroutinefunction. | How do you stop a million clients from retrying at the same moment?
py-ttl-cache | lru_cache with a time limit, from scratch | - | Medium core | An OrderedDict from key to (value, end time). The clock is a parameter, so tests need no sleep. | Two threads ask for the same missing key. What happens?
py-context | A transaction as a context manager, both ways | - | Medium core | `__exit__` gets the exception and returns False to pass it on. With @contextmanager, the yield needs try and except. | How do you write it for async with?
py-pipeline | A lazy pipeline for a file that does not fit in memory | - | Medium core | Each stage is a generator that takes an iterable and yields. Only one line and one batch are in memory. | Where is the file closed if the reader stops early?
py-descriptor | Reusable validation with a descriptor | - | Medium | `__set_name__` tells the field its name, `__set__` checks and stores in the instance dictionary. | Why does the value not live in the descriptor itself?
py-flatten | Flatten a nested list lazily, at any depth | - | Medium core | A stack of iterators. It has no recursion limit and looks at one element at a time. | Support hasNext without losing an element.
py-pool | Async worker pool with a limit and results in order | - | Hard core | A semaphore in each task limits the running ones. A TaskGroup cancels the rest after an error. | The input has ten million items. Why is one task per item wrong now?
```

## Retry with backoff, for both kinds of functions
A simple retry decorator is in the lesson about functions. The interview version must also wait longer each time, work with `async def`, and retry only errors that can go away.

```python
import asyncio, functools, inspect, random, time

def retry(times=3, base=0.1, cap=5.0, on=(ConnectionError, TimeoutError), sleep=time.sleep, asleep=asyncio.sleep):
    if times < 1:
        raise ValueError("times must be at least 1")

    def pause(attempt):                                  # full jitter: 0 up to base * 2^attempt
        return random.uniform(0, min(cap, base * 2 ** attempt))

    def decorate(fn):
        if inspect.iscoroutinefunction(fn):
            @functools.wraps(fn)
            async def wrapper(*args, **kwargs):
                for attempt in range(times):
                    try:
                        return await fn(*args, **kwargs)     # await inside the try
                    except on:
                        if attempt == times - 1:
                            raise                            # keeps the original traceback
                    await asleep(pause(attempt))
        else:
            @functools.wraps(fn)
            def wrapper(*args, **kwargs):
                for attempt in range(times):
                    try:
                        return fn(*args, **kwargs)
                    except on:
                        if attempt == times - 1:
                            raise
                    sleep(pause(attempt))
        return wrapper
    return decorate

calls = []

@retry(times=3, base=0.001)
def flaky():
    calls.append("sync")
    if len(calls) < 3:
        raise ConnectionError("down")
    return "ok"

@retry(times=2, base=0.001)
async def broken():
    calls.append("async")
    raise TimeoutError("slow")

@retry()
def bug():
    calls.append("bug")
    raise KeyError("no retry for this")

print(flaky(), calls)
calls.clear()
for action in (lambda: asyncio.run(broken()), bug):
    try:
        action()
    except Exception as e:
        print(type(e).__name__, calls)
```

```
ok ['sync', 'sync', 'sync']
TimeoutError ['async', 'async']
KeyError ['async', 'async', 'bug']
```

**Points to say aloud**
- If you wrap an `async def` with the sync version, `fn()` only creates a coroutine. It never fails inside the `try`, so nothing is ever retried.
- `asyncio.CancelledError` is not in the list, so a cancelled task stops at once.
- Random waiting (jitter) spreads the clients. Without it, all of them come back at the same moment.
- Retry only what is safe to do twice.

## A cache with a size and a time limit
`functools.lru_cache` has no expiry time. Interviewers ask for the version that has one.

```python
import functools, threading, time
from collections import OrderedDict

def ttl_cache(maxsize=128, ttl=60.0, clock=time.monotonic):
    def decorate(fn):
        data, lock, gap = OrderedDict(), threading.Lock(), object()
        stats = {"hits": 0, "misses": 0}

        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            key = (args, gap, tuple(sorted(kwargs.items())))    # gap: f(("a", 1)) is not f(a=1)
            with lock:
                entry = data.get(key)
                if entry and entry[1] > clock():
                    data.move_to_end(key)
                    stats["hits"] += 1
                    return entry[0]
                stats["misses"] += 1
            value = fn(*args, **kwargs)                         # outside the lock: it may be slow
            with lock:
                data[key] = (value, clock() + ttl)
                data.move_to_end(key)
                while len(data) > maxsize:
                    data.popitem(last=False)
            return value

        def clear():
            with lock:
                data.clear()

        wrapper.cache_clear, wrapper.stats = clear, stats
        return wrapper
    return decorate

now = [0.0]                                                     # a clock that the test controls

@ttl_cache(maxsize=2, ttl=10, clock=lambda: now[0])
def load(user, *, lang="en"):
    print("  loading", user)
    return f"{user}/{lang}"

load(1); load(1)
now[0] = 11
load(1)                                                         # too old: loaded again
load(2); load(3); load(1)                                       # 1 was the oldest and had to go
print(load.stats)
```

```
  loading 1
  loading 1
  loading 2
  loading 3
  loading 1
{'hits': 1, 'misses': 5}
```

**Follow-ups**
- *Two threads miss at the same time?* Both call `fn`. The cure is one lock or one future per key, so that the second thread waits for the first.
- *Unhashable arguments?* `TypeError`, as with `lru_cache`. That is better than a wrong key.
- *Why `monotonic`?* The wall clock can jump back, and then entries live too long.
- *Expired entries that nobody asks for?* They stay until the size limit pushes them out. Say it, and offer a cleanup.

## A context manager, both ways
**Task.** Changes to a dictionary must be undone if the block fails.

```python
from contextlib import contextmanager

class Transaction:
    def __init__(self, data):
        self.data = data

    def __enter__(self):
        self.backup = dict(self.data)
        return self.data

    def __exit__(self, kind, error, trace):
        if kind is not None:
            self.data.clear()
            self.data.update(self.backup)
        return False                         # False: the exception goes on

@contextmanager
def transaction(data):
    backup = dict(data)
    try:
        yield data                           # the block runs here
    except BaseException:                    # also KeyboardInterrupt and cancellation
        data.clear()
        data.update(backup)
        raise                                # without this line the error is swallowed

for make in (Transaction, transaction):
    stock = {"tea": 5}
    with make(stock) as s:
        s["tea"] -= 1
    try:
        with make(stock) as s:
            s["tea"] = 0
            raise ValueError("payment failed")
    except ValueError as e:
        print(make.__name__, stock, "-", e)
```

```
Transaction {'tea': 4} - payment failed
transaction {'tea': 4} - payment failed
```

- The most common mistake in the generator version is a `yield` without `try`. The code after it then never runs after an error.
- `dict(data)` is a shallow copy. A list inside would keep its changes. Ask if the values can be changed.
- Use the class if the object has state or methods, and the generator for a few lines.

## A lazy pipeline
**Task.** A log of 50 GB. Send the slow requests to a database in batches.

```python
from itertools import batched, islice

def parse(lines):
    for number, line in enumerate(lines, 1):
        try:
            path, ms = line.split()
            yield path, int(ms)
        except ValueError:
            print("  skip line", number)

def slow(rows, limit):
    return (row for row in rows if row[1] > limit)

def source(n):
    try:
        for i in range(n):
            yield "broken" if i == 2 else f"/p{i} {i * 100}"
        print("  source: read to the end")
    finally:
        print("  source: closed")

lines = source(1_000_000)
batches = batched(slow(parse(lines), 300), 2)       # nothing has run yet
for batch in islice(batches, 2):
    print(batch)
lines.close()                                       # we stopped early: close it ourselves
```

```
  skip line 3
(('/p4', 400), ('/p5', 500))
(('/p6', 600), ('/p7', 700))
  source: closed
```

Only eight of a million lines were read. Each stage asks the one before for the next item.

*Who closes the file if we stop early?* In CPython, the generator is closed when its last reference goes away. Do not depend on that. Open the file with `with` **outside** the pipeline, or call `close()`.

## Validation with a descriptor
**Task.** `price` must be positive, `name` must not be empty. Write each rule once and use it in many classes.

```python
class Checked:
    def __init__(self, test, message):
        self.test, self.message = test, message

    def __set_name__(self, owner, name):
        self.name = name

    def __get__(self, obj, owner=None):
        if obj is None:
            return self                              # Product.price gives the descriptor
        try:
            return obj.__dict__[self.name]
        except KeyError:
            raise AttributeError(self.name) from None

    def __set__(self, obj, value):
        if not self.test(value):
            raise ValueError(f"{self.name} {self.message}, got {value!r}")
        obj.__dict__[self.name] = value              # in the object, not in the descriptor

positive = lambda: Checked(lambda v: isinstance(v, int) and v > 0, "must be a positive integer")

class Product:
    name = Checked(lambda v: isinstance(v, str) and v.strip() != "", "must not be empty")
    cents = positive()
    stock = positive()

    def __init__(self, name, cents, stock):
        self.name, self.cents, self.stock = name, cents, stock

a, b = Product("tea", 300, 5), Product("rice", 150, 9)
print(a.cents, b.cents)
try:
    a.cents = -1
except ValueError as e:
    print(e, "| still", a.cents)
```

```
300 150
cents must be a positive integer, got -1 | still 300
```

One descriptor object serves **all** products, because it lives in the class. If it stored the value in itself, `a.cents` would change when `b` is created. That is the bug interviewers wait for. Also: `isinstance(True, int)` is true, so `True` passes. Ask if that matters.

## Flatten a nested list
This is LeetCode 341 with plain lists. The recursive version with `yield from` is three lines, but it stops at a depth of about 1,000.

```python
def flatten_short(items):
    for x in items:
        if isinstance(x, list):
            yield from flatten_short(x)
        else:
            yield x

class Flatten:
    def __init__(self, items):
        self.stack = [iter(items)]
        self.ready = []                    # at most one value, found by has_next

    def has_next(self):
        while self.stack and not self.ready:
            for x in self.stack[-1]:       # takes one element
                if isinstance(x, list):
                    self.stack.append(iter(x))
                else:
                    self.ready.append(x)
                break
            else:
                self.stack.pop()           # this list is finished
        return bool(self.ready)

    def __iter__(self):
        return self

    def __next__(self):
        if not self.has_next():
            raise StopIteration
        return self.ready.pop()

data = [1, [2, [], [3, [4]]], [[]], 5]
print(list(flatten_short(data)), list(Flatten(data)))

deep = [7]
for _ in range(50_000):
    deep = [deep]
print(list(Flatten(deep)))
try:
    list(flatten_short(deep))
except RecursionError:
    print("RecursionError")
while deep and isinstance(deep, list):     # take it apart step by step
    deep = deep[0]
```

```
[1, 2, 3, 4, 5] [1, 2, 3, 4, 5]
[7]
RecursionError
```

`has_next` may be called several times in a row. It must not lose a value, so the value waits in `ready`. Empty lists are why the work belongs in `has_next` and not in `next`. The cost is O(1) per element on average, and the memory is the depth.

## An async worker pool
**Task.** Fetch many pages, at most n at once, results in the order of the input, and stop everything after the first error.

```python
import asyncio

async def map_limited(fn, items, limit):
    items = iter(items)
    results = {}
    count = 0

    async def worker():
        nonlocal count
        for item in items:                       # all workers share one iterator
            index, count = count, count + 1      # no await between: no other worker can come in
            results[index] = await fn(item)

    async with asyncio.TaskGroup() as group:     # an error cancels the other workers
        for _ in range(limit):
            group.create_task(worker())
    return [results[i] for i in range(count)]

running = peak = 0

async def fetch(n):
    global running, peak
    running += 1
    peak = max(peak, running)
    try:
        await asyncio.sleep(0.001 * (5 - n % 5))
        if n == 99:
            raise RuntimeError("page 99 is gone")
        return n * n
    finally:
        running -= 1

print(asyncio.run(map_limited(fetch, range(8), limit=3)), "peak", peak)
try:
    asyncio.run(map_limited(fetch, [1, 99, 2], limit=3))
except* RuntimeError as group:
    print(group.exceptions, "running", running)
```

```
[0, 1, 4, 9, 16, 25, 36, 49] peak 3
(RuntimeError('page 99 is gone'),) running 0
```

The short answer is a semaphore and `gather`. But it creates one task per item, so ten million items mean ten million tasks in memory. With workers there are only `limit` tasks, and the input is read as it is needed.

**Follow-ups**: *Time limit per item?* `async with asyncio.timeout(5)` around the call. *One error must not stop the rest?* Catch it in the worker and store it as the result. *Why is there no lock around `count`?* Tasks switch only at an `await`.

## Mistakes that cost points
- No `functools.wraps`, so every function is called `wrapper`.
- `except Exception: pass`. It hides the bug that you will be asked about next.
- `time.sleep` in an async function. The whole loop stands still.
- A real `sleep` in the test. Pass the clock or the sleep function as a parameter.

## Problems on LeetCode
Solve these in Python, with the language feature that is named in the key idea.

```problems
341 | Flatten Nested List Iterator | flatten-nested-list-iterator | Medium core | A generator with yield from is three lines, but it must be able to look ahead for hasNext.
146 | LRU Cache | lru-cache | Medium core | OrderedDict with move_to_end is short. Be ready to write the linked list by hand as well.
722 | Remove Comments | remove-comments | Medium | A state machine over the characters: normal, line comment, block comment. No regular expression.
```

```real
Where: Shared helper packages in a company: retry, caching, transactions and limits are written once and used by all services.
Problem: A helper decorator was written for normal functions. Later a team put it on `async def` functions. Nothing failed, but no call was ever tried again, and it was noticed only during an outage of the partner.
Fix: Check with `inspect.iscoroutinefunction` and return the matching wrapper. Test the helper with a sync and an async function that fail twice.
Problem: After a short outage, all clients retried after exactly 1, 2 and 4 seconds. The partner went down again at each wave.
Fix: Random waiting times, a limit for the number of attempts, and no retry in more than one layer.
```

@@lesson What does this print, and why? Python
Interviewers show five lines and ask for the output. The answer matters less than the rule behind it. Cover the output, say your guess and the reason, then compare. All outputs below come from Python 3.14.

## 1. Plus-equals on a class attribute
```python
class Basket:
    count = 0
    items = []

    def add(self, x):
        self.count += 1
        self.items += [x]

a, b = Basket(), Basket()
a.add("tea")
b.add("rice")
print(a.count, b.count, Basket.count)
print(a.items, b.items, Basket.items)
```

```
1 1 0
['tea', 'rice'] ['tea', 'rice'] ['tea', 'rice']
```

**Why.** `self.count += 1` reads the class attribute and then **stores in the instance**. For the list, `+=` first changes the shared list in place, and then stores the same list in the instance.

**Correct.** Create both in `__init__`: `self.count, self.items = 0, []`.

## 2. An error, and still a change
```python
t = (1, [2])
try:
    t[1] += [3]
except TypeError as e:
    print("TypeError:", e)
print(t)
```

```
TypeError: 'tuple' object does not support item assignment
(1, [2, 3])
```

**Why.** `t[1] += [3]` has three steps: read `t[1]`, extend the list in place (this works), store the result in `t[1]` (this fails).

**Correct.** `t[1].append(3)` or `t[1].extend([3])`: no assignment to the tuple. Better: do not keep lists in tuples.

## 3. A generator that sees the future
```python
source = [1, 2, 3, 4]
allowed = {1, 2}
g = (x for x in source if x in allowed)
source = [2, 3, 30]
allowed = {3, 4}
print(list(g))
```

```
[3, 4]
```

**Why.** The first iterable (`source`) is evaluated at once, when the generator is made. Everything else, also `allowed`, is looked up when the generator runs.

**Correct.** Use a list if the inputs can change, or a function that takes both as arguments.

## 4. Deleting while iterating
```python
nums = [1, 2, 2, 3, 2, 2]
for n in nums:
    if n == 2:
        nums.remove(n)
print(nums)
```

```
[1, 3, 2, 2]
```

**Why.** The loop keeps an index. After a removal, everything moves one place to the left, and the next element is skipped. `remove` also deletes the **first** 2, not the one you look at.

**Correct.** `nums = [n for n in nums if n != 2]`, or `nums[:] = ...` if others hold the same list. A dict or a set raises `RuntimeError` here, a list stays silent.

## 5. Three keys, one entry
```python
d = {1: "int", True: "bool", 1.0: "float"}
print(d, len(d))
print({0, False, 0.0}, [True, 1].count(1))
```

```
{1: 'float'} 1
{0} 2
```

**Why.** `1 == True == 1.0`, and all three have the same hash. So it is one key. The **first key** stays, the **last value** wins.

**Correct.** If types must stay apart, use `(type(k), k)` as the key. `functools.lru_cache` has `typed=True` for this.

## 6. Comparisons in a chain
```python
print(1 < 3 == True)
print((1 < 3) == True)
print(False == False in [False])
```

```
False
True
True
```

**Why.** `a < b == c` means `a < b and b == c`. So the first line asks `3 == True`. `in` and `is` are part of the chain too: the third line is `False == False and False in [False]`.

**Correct.** Use a chain only for ranges, such as `0 <= i < n`. Never compare with `True`.

## 7. The scope of a class body
```python
x = 1

class A:
    x = 2
    first = [i for i in range(x)]
    second = [x for i in range(2)]

print(A.first, A.second)
```

```
[0, 1] [1, 1]
```

**Why.** A class body is not an enclosing scope for functions, and a comprehension behaves like a function. Only its **first iterable** is evaluated in the class body. So `range(x)` sees 2, and the `x` in front sees the global 1.

**Correct.** Calculate it outside the class, or in `__init_subclass__` or a method with `cls.x`.

## 8. return, then finally
```python
def number():
    x = 1
    try:
        return x
    finally:
        x = 2

def things():
    x = [1]
    try:
        return x
    finally:
        x.append(2)

print(number(), things())
```

```
1 [1, 2]
```

**Why.** `return x` first evaluates `x` and keeps the object. Then `finally` runs. A new assignment to the name does not matter any more, but a change **inside** the kept object does.

**Correct.** Use `finally` only for cleaning up, never for results.

## 9. The name that disappears
```python
def check():
    e = "start"
    try:
        int("x")
    except ValueError as e:
        pass
    return e

try:
    print(check())
except UnboundLocalError as err:
    print(type(err).__name__)
```

```
UnboundLocalError
```

**Why.** At the end of `except ... as e`, Python deletes `e`. Otherwise the exception would hold its traceback, and the traceback all local variables: a reference cycle.

**Correct.** Store it under another name inside the block: `last_error = e`.

## 10. zip eats one too many
```python
a, b = iter([1, 2, 3, 4]), iter([10, 20])
print(list(zip(a, b)), next(a))

a, b = iter([1, 2, 3, 4]), iter([10, 20])
print(list(zip(b, a)), next(a))
```

```
[(1, 10), (2, 20)] 4
[(10, 1), (20, 2)] 3
```

**Why.** `zip` takes one item from each iterator, from left to right. In the first case it takes 3 from `a`, sees that `b` is empty, and throws the 3 away.

**Correct.** Put the shorter one first, use `zip(..., strict=True)` to get an error, or `itertools.zip_longest`.

## 11. Not equal to itself
```python
nan = float("nan")
print(nan == nan, nan in [nan], [nan] == [nan])
print(float("nan") in [float("nan")])
print(sorted([3, nan, 1]), max(nan, 1), max(1, nan))
```

```
False True True
False
[3, nan, 1] nan 1
```

**Why.** `nan` is equal to nothing. But containers check `is` first and only then `==`, so the **same** object is found. Every comparison with `nan` is false, so `sorted` and `max` give results that depend on the order.

**Correct.** Remove it first with `math.isnan(x)`.

## 12. A return that returns nothing
```python
def rows(cached):
    if cached:
        return [1, 2]
    yield 3

print(list(rows(False)), list(rows(True)))
```

```
[3] []
```

**Why.** One `yield` anywhere makes the whole function a generator. `return [1, 2]` then only ends it. The list lands in `StopIteration.value`, and nobody looks there.

**Correct.** `yield from [1, 2]` and then `return`, or two functions.

## How to answer
1. Say which rule applies, before you say the output.
2. If you are not sure, say what it depends on. "I would never write this, because ..." is a good last sentence.
3. Name the correct version without being asked.

```real
Where: Code reviews. Each of these snippets also exists in larger form in real services, usually with more lines between the two halves.
Problem: A function returned a cached list or a generator, as in number 12. When the cache was warm, the export was empty. No error, no log line, only customers who missed their data.
Fix: Split the function: one part that decides, one part that yields. A type hint `Iterator[Row]` lets the type checker find the wrong `return`.
```

@@quiz
? What does CPython execute?
- The source text, line by line
+ Bytecode that was compiled from the source
- Machine code made before the start
- The syntax tree
! The source is compiled to bytecode automatically. The evaluation loop runs this bytecode. A `.pyc` file only saves the compilation for the next start.
? A `.pyc` file cannot be written because the file system is read-only. What happens?
- The import fails with an `OSError`
- Python uses the last valid version
- The program runs slower for its whole life
+ It works, but each start compiles the module again
! The cache only saves compile time at the start. The speed of the running code is the same.
? What does `BINARY_OP_ADD_INT` in a disassembly tell you?
+ The interpreter saw two integers here and chose a special fast version
- You wrote type hints with `int`
- The JIT compiler produced machine code
- Integer overflow is possible at this point
! The specialising interpreter rewrites general instructions after it has seen the real types. If another type arrives, it falls back to the general version.
? `a = [1]; b = a; b += [2]`. What is `a`?
- `[1]`
- An error, because `b` is another list
+ `[1, 2]`
- `[2]`
! Both names point to one list, and `+=` on a list changes it in place. With `b = b + [2]`, `a` would stay `[1]`.
? A function has the parameter `cart=[]`. When is this list created?
- At each call without an argument
+ Once, when the `def` line runs
- When the first item is added
- At each call, but only in threads
! The default is stored in the function object and shared by all calls. Use `None` and create the list inside.
? Which test is a correct use of `is`?
- `if count is 1000`
- `if name is "admin"`
- `if price is 0.0`
+ `if result is None`
! `is` compares identity. `None` exists only once. For numbers and strings, sharing is a detail of CPython, so use `==`.
? What happens at the moment when a reference count falls to 0?
+ The object is destroyed at once
- It is marked and destroyed at the next collection
- It moves to generation 1
- It stays until the memory is needed
! Reference counting frees immediately. The collector is needed only for cycles.
? Two objects point to each other and nothing else points to them. What is true?
- Their counts are 0, so they are gone
- They are lost until the process ends
+ Their counts are 1, and the cycle collector can free them
- Python raises a `ReferenceError`
! Each one holds the other, so counting alone never reaches 0. The collector subtracts the inner references and sees that nothing comes from outside.
? You run Python 3.14.6. Which cycle collector does it have?
- The incremental one from 3.14.0
+ Three generations, as in 3.13
- None, since 3.14 uses only counting
- A concurrent one, as in Java
! The incremental collector was in 3.14.0 to 3.14.4. It was taken back in 3.14.5, after reports of high memory use.
? A program deletes 98% of a million small strings. Why does the process stay almost as large?
- `del` does not lower the counts of strings
- The strings are immortal
- The operating system refuses to take memory back
+ A few living strings keep nearly every arena in use
! An arena of 1 MiB goes back only when it is completely empty. The free blocks are used again for new objects.
? What does `__slots__` change?
- It makes the object immutable
+ Attributes get fixed places, without a flexible store for each instance
- It stores the attributes on disk
- It makes the class safe for threads
! You save memory (48 against 88 bytes for two attributes here) and lose the possibility to add new attributes.
? Which operation on a list with 100,000 items is O(n)?
- `items[50_000]`
- `items.append(x)`
+ `items.pop(0)`
- `items.pop()`
! All other pointers must move one place to the left. Use a `deque` for a queue.
? You need the 10 largest of 50 million numbers from a file. What is best?
- Read all, `sorted(...)[-10:]`
- A `set` with all numbers
- `max()` ten times
+ A heap that never holds more than 10 numbers
! It reads the numbers once and needs memory for 10. Each number costs at most O(log 10).
? Why does a Python dict keep the insertion order?
+ The entries lie in a dense array in the order of insertion, and a small index table points to them
- It sorts the keys by hash
- It is a linked list with a tree beside it
- Each entry stores a time stamp
! This is a result of the compact layout. The language has guaranteed it since Python 3.7.
? You change an attribute that is used in `__hash__` while the object is a key in a dict. What happens?
- The dict moves the entry by itself
- A `RuntimeError` is raised
+ The entry stays, but lookups do not find it any more
- The entry is deleted
! The table still has the entry at the place for the old hash. So keys must not change.
? Why does `hash("user:42")` differ between two starts of Python?
- The address of the string is used
- The hash contains the current time
- Strings are hashed only on the first access
+ A random secret is mixed in, against collision attacks
! Use `hashlib` or `zlib.crc32` if several processes must agree on the value.
? What is `round(2.5)` in Python 3?
- 3
+ 2
- 2.5
- An error
! Ties go to the even neighbour. For money, use `Decimal` with an explicit rule such as `ROUND_HALF_UP`.
? Which value is safest for a price?
+ An integer number of cents
- `float` with `round(x, 2)` at the end
- `Decimal(19.99)`
- A string that is converted to `float` for calculations
! `Decimal(19.99)` starts from a float and takes its error over. `Decimal("19.99")` would be right too.
? `fs = [lambda: i for i in range(3)]`. What does `fs[0]()` return?
- 0
- An error, because `i` does not exist any more
+ 2
- 3
! The closure holds the variable, not its value at that moment. After the loop, `i` is 2. `lambda i=i: i` fixes it.
? When does the body of a generator function start to run?
- When you call the function
+ At the first `next()`
- When the generator is assigned to a name
- When the module is imported
! The call only creates the generator object. So errors in the arguments also appear late.
? A `with` block ends because of an exception. What does Python do?
- It skips `__exit__`
- It calls `__exit__` only if there is a `finally`
- It calls `__enter__` again
+ It calls `__exit__` with the exception, and then the exception continues
! If `__exit__` returns a true value, the exception is swallowed. Otherwise it travels on.
? `total` is a `property` of the class, and somebody writes `total` into `obj.__dict__`. What does `obj.total` return?
+ The result of the property
- The value from `obj.__dict__`
- An `AttributeError`
- The one that was created last
! A property is a data descriptor, and data descriptors in the class come before the instance.
? `class D(B, C)`, and `B` and `C` both inherit from `A`. What does `super().go()` inside `B` call for an object of type `D`?
- `A.go`
- `D.go`
+ `C.go`
- `object.go`
! The MRO is D, B, C, A, object. `super()` means the next class in the MRO of the object.
? `def f(n: int)` is called as `f("x")`. What does CPython do?
- It raises a `TypeError` before the call
+ It runs the function with the string
- It converts the string to a number
- It writes a warning
! Hints are stored, not checked. mypy or Pyright finds this before the start. pydantic checks when a model is created.
? Which work gets faster with threads in the normal build?
- Adding numbers in a Python loop
- Parsing text with your own Python code
- Recursive Fibonacci
+ Downloading 50 files
! While a thread waits for the network, it does not hold the GIL. Pure Python calculation cannot run in parallel in one process.
? After about how long does a waiting thread ask a calculating one to give up the GIL?
+ 5 ms
- 5 µs
- 100 ms
- Never, only `time.sleep` releases it
! This is `sys.getswitchinterval()`. The running thread then lets go at the next check point.
? Is `counter = counter + step()` safe in several threads, because of the GIL?
- Yes, one line is always atomic
- Yes, if `counter` is an `int`
+ No, another thread can write between the read and the write
- Only with fewer threads than cores
! Read, call and write are separate steps. Use a lock.
? What is true for the free-threaded build in 3.14?
- It is the default on Linux
+ It is officially supported, but a separate build
- It removes the need for locks in your code
- It makes one thread faster
! Single-threaded code is a bit slower. Races that were rare become common, so locks matter more.
? An `async def` endpoint calls `time.sleep(1)`. What happens to other requests in this process?
- Nothing, they run in other threads
- They get status 503
- Only requests to the same endpoint wait
+ All of them wait
! There is one thread for the loop. Only `await` gives the control back.
? How do you call two async functions at the same time and stop the second if the first fails?
- `await a(); await b()`
+ Create both tasks in an `asyncio.TaskGroup`
- `asyncio.gather(a(), b())` with the default settings
- Start two event loops
! `gather` reports the first error but lets the other one run on. A `TaskGroup` cancels it and waits for it.
? What should you do after catching `asyncio.CancelledError` for cleanup?
+ Raise it again
- Return `None`
- Call `task.cancel()` once more
- Convert it to a `ValueError`
! If you swallow it, timeouts and task groups do not work correctly any more.
? What is the default start method of `multiprocessing` on Linux since Python 3.14?
- `fork`
- `spawn`
+ `forkserver`
- `vfork`
! Before that it was `fork`, which is dangerous as soon as threads exist. On Windows and macOS, it is `spawn`.
? A pool with `imap` over 20,000 very small calculations is 1,000 times slower than a loop. Why?
- The processes share one GIL
- The operating system limits the number of processes
- The results must be sorted
+ Each number is pickled and sent through a pipe
! Send large pieces (`chunksize`), so that the work is worth the transport.
? What can happen when you call `pickle.loads` on data from a stranger?
- Only a wrong object, never more
+ Any code of the attacker can run
- The data is checked against a schema
- It fails, because the signature is missing
! A pickle can name a function to call. Use JSON or another plain data format.
? What does a lock file with hashes protect you from?
- Bugs in the versions you chose
- A slow start
+ Getting different files than the ones you tested
- Attacks on your own source code
! It fixes the version and the content of each package. It does not make a chosen version good.
? 6 pods run 4 processes each, with SQLAlchemy's default pool (5 plus 10 overflow). How many connections are possible?
- 15
- 90
- 240
+ 360
! 6 × 4 × 15 = 360. Each process has its own pool.
? A request needs 20 ms of CPU. How many requests per second can one Python process handle at most?
+ 50
- 20
- 200
- It depends on the number of threads
! 1,000 / 20 = 50. With the GIL, a process uses one core for Python code, whatever the number of threads.
? A FastAPI endpoint must use a blocking database driver. What is the simplest correct way?
- `async def` with the blocking call
+ A normal `def`
- `async def` with `asyncio.sleep(0)` before the call
- More uvicorn workers
! FastAPI runs `def` endpoints in a thread pool with 40 threads by default, so the loop stays free.
? A Celery job takes 90 minutes with late acks and Redis as the broker. What happens with the default settings?
- It is stopped after 60 minutes
- Nothing special
+ After 60 minutes, a second worker gets the same job
- The result is lost
! The visibility timeout is one hour. Use shorter jobs and make them idempotent.
? `checkout.py` contains `from shop import fetch_rate`. Which name must a test of `checkout` patch?
- `shop.fetch_rate`
- `fetch_rate`
- `httpx.get`, always
+ `checkout.fetch_rate`
! Patch the name where it is looked up. The import gave `checkout` its own name for the function.
? A retry decorator for normal functions is put on an `async def` function. The function raises `TimeoutError`. What happens?
- It is retried as usual
- The decorator raises a `TypeError` at import
+ It is never retried
- The event loop retries it
! Calling an `async def` function only creates a coroutine. The error comes later, at the `await`, outside the `try` of the decorator.
? What is printed by `t = (1, [2])`, then `t[1] += [3]` in a `try` that catches `TypeError`, then `print(t)`?
- `(1, [2])`
+ `(1, [2, 3])`
- `(1, [3])`
- Nothing, the tuple is deleted
! The list is extended in place first. Only the last step, storing it in the tuple, fails.
? What is `len({1: "a", True: "b", 1.0: "c"})`?
+ 1
- 2
- 3
- A `TypeError`
! The three keys are equal and have the same hash. The first key stays, and the last value wins.
? A validation descriptor stores the value in `self.value`. What is wrong?
- It is too slow
- `__set_name__` is not called any more
- The value cannot be read
+ All objects of the class share one value
! The descriptor lives in the class, so there is only one. Store the value in the dictionary of the object.
? A function contains `if cached: return [1, 2]` and further down a `yield`. What does `list(f())` give if `cached` is true?
- `[1, 2]`
- `[[1, 2]]`
+ `[]`
- A `SyntaxError`
! A `yield` anywhere makes it a generator. `return` with a value only ends it.
? You must process ten million items with asyncio, 50 at a time. Which design is best?
- One task per item and a semaphore of 50
+ 50 workers that share one iterator
- `gather` over all items
- 50 threads with one event loop each
! With one task per item, ten million tasks are in memory. Workers take the next item only when they are free.

@@qa
? {0-1} Is Python compiled or interpreted?
! Both. CPython compiles the source to bytecode, automatically and in memory, and for imported modules it keeps the result in a `.pyc` file. Then an interpreter runs the bytecode. Newer versions also specialise the bytecode while it runs, and there is an experimental JIT compiler that is off by default in 3.14.
? {0-1*} What is the difference between mutable and immutable types?
! A mutable object can change its value after it was created: `list`, `dict`, `set`. An immutable one cannot: `int`, `str`, `tuple`. Every "change" of a string creates a new object.

It matters in three places: shared references (a change through one name is visible through the other), dictionary keys (must be hashable, which in practice means unchangeable), and default arguments.
? {0-1} What is the difference between `==` and `is`?
! `==` compares values through `__eq__`. `is` asks whether both names point to the same object. Use `is` for `None`. `a is b` can be true for small integers because CPython shares some of them (-5 to 256 in 3.14), but no program should depend on it.
? {0-1*} How are arguments passed in Python, by value or by reference?
! Neither. The function gets a new name for the same object. If it changes the object (`items.append(1)`), the caller sees it. If it assigns a new object to the parameter, the caller sees nothing.
? {0-1*} What is the difference between a list and a tuple?
! A list can grow and change, and it keeps spare places for new items. A tuple is fixed, slightly smaller, and can be a dictionary key if all its elements are hashable. I use a tuple for one record with fixed positions, and a list for many items of the same kind.
? {0-1*} What is the difference between a shallow and a deep copy?
! A shallow copy creates a new outer container, but the inner objects are shared. A deep copy copies them too, and remembers what it has already copied, so cycles are no problem.

`dict(d)`, `list(l)` and `l[:]` are shallow. `copy.deepcopy` is much slower, 24 µs against 0.14 µs for a small order in my test.
? {0-1*} What are `*args` and `**kwargs`?
! In a definition, `*args` collects extra positional arguments in a tuple, and `**kwargs` collects extra named ones in a dictionary. In a call, they do the opposite: they unpack. Decorators use both to pass on everything unchanged. In normal functions, explicit parameters are better, because mistakes are noticed.
? {0-1*} Explain the LEGB rule.
! Python looks for a name in the local function, then in enclosing functions, then in the module (global), and then in the built-ins.

If a name is assigned anywhere in a function, it is local in the whole function. Reading it earlier raises `UnboundLocalError`. `global` and `nonlocal` change that.
? {0-1} Why is a mutable default argument dangerous?
! The default is created once, when `def` runs, and all calls share it. A list as a default collects the items of all calls, in a web server even from different users. Use `None` as the default and create the list in the function.
? {0-1*} What is a decorator?
! A function that takes a function and returns a replacement. `@log` above `def pay` means `pay = log(pay)`. The decorator itself runs once, when the module is imported. The wrapper runs at each call.

I use `functools.wraps` to keep the name and the docstring. Typical uses are login checks, retries, caching and metrics. The order matters: a cache outside a login check would give private data to strangers.
? {0-1*} What is a generator, and when do you use one?
! A function with `yield`. Calling it returns an object that keeps its frame, runs to the next `yield`, and freezes there. So it produces values one by one with constant memory.

I use it for large files, for database rows and for pipelines. A generator can be used only once, and `len` does not work.
? {0-1*} What is the difference between an iterable and an iterator?
! An iterable can give an iterator (`__iter__`), such as a list. An iterator gives the next value (`__next__`) until `StopIteration`, and it is then used up. A list can be looped over many times, because each loop gets a new iterator.
? {0-1*} What is a context manager?
! An object with `__enter__` and `__exit__`, used by `with`. `__exit__` runs in every case, also after an exception or a `return`. So it is right for files, locks, transactions and connections. With `contextlib.contextmanager`, a generator with one `yield` in `try/finally` is enough.
? {0-1*} What are dunder methods?
! Methods with two underscores on each side, which Python calls for you: `len(x)` calls `__len__`, `x == y` calls `__eq__`, `with x` calls `__enter__`. They let your classes work with the language. If you write `__eq__`, think about `__hash__` as well.
? {0-1*} What is the difference between a module and a package?
! A module is one file with code. A package is a folder with modules, normally with an `__init__.py`. On PyPI, the word "package" means something that you can install, which can contain several import packages.
? {0-1} What does `if __name__ == "__main__":` do?
! The block runs only if the file is started directly, not if it is imported. It is required for `multiprocessing` with `spawn` or `forkserver`, because each child imports the main file again.
? {0-1} What is a virtual environment and why do you need one?
! A folder with its own installed packages, linked to one Python version. Two projects can use different versions of the same package. It does not isolate the operating system, so libraries in C and the Python version itself still differ between machines. A container solves that part.
? {0-1} What is the difference between `sort()` and `sorted()`?
! `list.sort()` sorts the list in place and returns `None`. `sorted(x)` takes any iterable and returns a new list. Both are stable and O(n log n), and close to O(n) for data that is almost sorted.
? {0-1} What is the difference between `@staticmethod` and `@classmethod`?
! A class method gets the class as its first argument. It is good for other constructors, such as `Order.from_json(text)`, and works with subclasses. A static method gets nothing. It is a normal function that is stored in the class.
? {1-2*} How does Python manage memory?
! Three layers. Small objects up to 512 bytes come from pymalloc, which divides arenas of 1 MiB into pools and blocks. Each object has a reference count and is freed when it reaches 0. A cycle collector finds groups of objects that hold only each other.

In production, the surprise is that memory does not always return to the system: an arena is only given back when it is completely empty.
? {1-2*} What is the GIL, and why does it exist?
! A lock that a thread must hold to run Python bytecode. It protects reference counts and inner structures, keeps single-threaded code fast, and makes C extensions simple.

The result: threads do not speed up Python calculation, but they do help with waiting, because the lock is released during I/O. For calculation, I use processes, numpy or the free-threaded build.
? {1-2*} When do you choose threads, processes or asyncio?
! - Many waits and async libraries: asyncio.
- Some waits with blocking libraries: a thread pool.
- Python calculation: processes, with large pieces of work.

In a web service, long calculation goes to a job queue, not into the request.
? {1-2*} How do `async` and `await` work?
! Calling an `async def` function creates a coroutine and runs nothing. A task pushes it. At `await`, if the result is not there yet, the chain of coroutines freezes and gives a future to the event loop. The loop runs other tasks. When the socket is ready, it wakes the task up.

Everything runs in one thread. So a blocking call stops all tasks.
? {1-2} How do you find a blocking call in an async service?
! I measure the loop lag: a task sleeps for one second and records how late it wakes up. When the lag rises, I run `py-spy dump` on the process and read the main thread. In tests, asyncio's debug mode logs each step longer than 100 ms.
? {1-2} What is the difference between `gather` and `TaskGroup`?
! With `gather`, the first error is raised at once, and the other tasks continue without anybody watching. A `TaskGroup` cancels the others, waits for them, and then raises an `ExceptionGroup`. I use `TaskGroup` as the default, and `gather(return_exceptions=True)` if partial results are useful.
? {1-2} How is a dict implemented?
! A hash table in two parts: a small index array and a dense array of entries with hash, key and value in the order of insertion. The low bits of the hash give the first slot. After a collision, a formula with the higher bits gives the next one. At two thirds full, the table grows.

Lookup is O(1) on average, O(n) if all hashes collide.
? {1-2} What are the rules for `__eq__` and `__hash__`?
! Equal objects must have equal hashes, and the hash must not change while the object is in a dict or a set. If you define only `__eq__`, the object is not hashable. A frozen dataclass writes both.
? {1-2*} What is the MRO?
! The order in which Python searches classes for an attribute. C3 calculates it: a class before its parents, and parents in the written order. For `D(B, C)` with a common parent `A`, it is D, B, C, A, object.

`super()` means the next class in this order for the object at hand, not simply the parent. So every class in the family should call `super()`.
? {1-2} What is a descriptor?
! An object in a class with `__get__`, and perhaps `__set__`. Python calls it when the attribute is read or written. `property`, methods, `classmethod` and the fields of ORMs work in this way. With `__set__`, it comes before the values of the instance. Without it, the instance comes first.
? {1-2} What does `__slots__` do, and when would you use it?
! It gives each named attribute a fixed place and removes the flexible store. With two attributes, an instance took 48 instead of 88 bytes in my test. I use it for millions of small objects. For really many numbers, numpy arrays are better still.
? {1-2} A closure in a loop always uses the last value. Why?
! It holds the variable, not the value. All functions share one cell, and after the loop it contains the last value. A default argument (`lambda i=i: ...`) or `functools.partial` fixes the value.
? {1-2} Why should money not be a float?
! 0.1 has no exact form in base 2. Errors are small, but they add up, and `int(0.29 * 100)` is 28. I store integers in the smallest unit, or use `Decimal` created from strings, and write down where rounding happens.
? {1-2} What is a naive datetime?
! One without a time zone. `<` between it and an aware one raises a `TypeError` (`==` is just `False`), and its meaning depends on the server. I create `datetime.now(timezone.utc)`, store UTC, and convert for display. For future local events, I store the local time together with the zone name.
? {1-2} Type hints are not checked at run time. Why use them?
! A checker finds errors in the editor and in CI, before a customer does. They document the code and make refactoring safer. At the border, where data comes from outside, hints are not enough. There I validate with pydantic.
? {1-2} ABC or Protocol?
! An ABC needs inheritance and refuses to create incomplete objects at run time. A Protocol accepts every class with the right methods, and only the type checker tests it. I use a Protocol for code that I do not own and for small fakes in tests.
? {1-2} WSGI or ASGI?
! WSGI is one call per request and occupies a thread or a process for the whole time. ASGI is asynchronous: one process can hold thousands of waiting requests, WebSockets and streams. For a normal application with a database, WSGI with threads is simple and good. If you wait much for slow services, ASGI needs less memory.
? {1-2} How do you fix N+1 queries in an ORM?
! First I make them visible: the number of queries per request. Then I load the related rows in advance. In Django, `select_related` makes a JOIN, and `prefetch_related` makes one more query with `IN`. A test with `assertNumQueries` keeps it fixed.
? {1-2} How do you find a memory leak in Python?
! I look at the curve of one worker first. If it rises without end, I compare two `tracemalloc` snapshots to find the line that allocates, and use `gc.get_referrers` or `objgraph` to see who holds the objects. If `tracemalloc` shows nothing, the memory is in a C extension, and I use Memray.
? {1-2} Why is numpy faster than a loop?
! The values lie next to each other as plain numbers, the loop runs in compiled C, and the type is checked once for each array. A Python loop follows a pointer, checks types and creates a new object for every value. My example: 3.4 ms against 49 ms. A Python loop **over** a numpy array is even slower than over a list.
? {1-2*} Implement an LRU cache in Python.
! With an `OrderedDict`: `get` calls `move_to_end(key)`, `put` inserts at the end and calls `popitem(last=False)` when the cache is too large. Both are O(1). For threads, a lock goes around each method, because each consists of several steps. For functions, `functools.lru_cache` is ready to use. If the interviewer wants it by hand: a dictionary plus a doubly linked list.
? {1-2} A circular import fails. What do you do?
! A module is entered into `sys.modules` before its code has finished. So the second module sees it half empty. The best fix is to move the common part into a third module. For types only, I use `TYPE_CHECKING`. An import inside a function is the emergency solution.
? {1-2} Why is `pickle` dangerous?
! A pickle can contain the instruction "call this function with these arguments". So loading data from a stranger is the same as running their code. This also concerns model files and a shared cache. I use JSON, Protobuf or Safetensors.
? {2-3} How many workers would you run for a Python API?
! I calculate. One process gives 1,000 / (CPU ms per request) requests per second at most. I take one process per core and plan for about 60% load. Threads come from Little's law: requests per second × time per request, with a reserve for peaks. Then I check the memory and the total number of database connections.

I set the number by hand, because `os.cpu_count()` shows the CPUs of the host in a container.
? {2-3} Your pods open too many database connections. What do you do?
! Pods × processes × pool size is the maximum. I first limit the pool to the number of threads, without overflow. Then I shorten the time a connection is held: no external calls inside a transaction. If this is not enough, PgBouncer shares a few real connections among many clients.
? {2-3} What changes with the free-threaded build?
! Threads can run Python code on several cores. Inside, reference counts are divided into a fast part for the owner thread and an atomic part for others, and containers have small locks. One thread becomes a bit slower, and memory use rises.

It is supported since 3.14 but not the default. My plan: check the extensions, run the tests under load, and first use it for a service with much calculation. Code that was safe only by luck must get locks.
? {2-3} Why can a child process hang after `fork`?
! `fork` copies the memory, with locks in their current state, but only the calling thread. A lock that another thread held stays locked for ever in the child. Typical places are logging and database drivers. Solution: `forkserver`, the default on Linux since 3.14, or `spawn`.
? {2-3} Worker processes share memory after a fork. Why does it still grow?
! Because reading an object changes its reference count, and that writes to the page. The system then copies the page for the child. In my test, a child that only looped over 2 million objects got 92 MB of its own. `gc.freeze()` before the fork avoids the part that the collector causes. Large data should be one block, such as a numpy array or a file mapped into memory.
? {2-3} The garbage collector causes latency peaks. What can you do?
! First prove it with `gc.callbacks`, which gives the duration of each run. Then: `gc.collect()` and `gc.freeze()` after the start, so that the framework's objects are not scanned again. A higher first threshold. Fewer cycles, for example with weak links to parents. I also check the version, because 3.14.0 to 3.14.4 had another collector.
? {2-3} A Celery job runs twice. Why, and what do you do?
! Reasons: a worker died before a late ack, the job ran longer than the visibility timeout of Redis (one hour by default), or the sender tried again. "At least once" is the normal guarantee, so the job must tolerate it: a unique key in the database in the same transaction as the effect, and an idempotency key for external services.
? {2-3} How do you stop a Python web server without losing requests?
! On SIGTERM: leave the load balancer, wait some seconds, stop accepting, finish running requests, close the pools, exit. The sum of the times must be shorter than the grace period of the platform, 30 seconds by default in Kubernetes. The server must get the signal itself, so I use the exec form of `CMD`.
? {2-3} When would you not choose Python for a service?
! When each request needs much calculation that no library covers, when latency must be far below a millisecond, or when memory is very small. I would calculate it: CPU time per request × traffic = cores, and compare the cost with that of a second language in the team. Often only one of many services needs the change.
? {2-3} How do you protect a Python project against bad packages?
! A lock file with hashes for all packages, also the indirect ones. One internal index, not `--extra-index-url`. Wheels only, because building a source package runs its code. New versions some days later, through a reviewed merge request. A build job without secrets that it does not need.
? {2-3} An asyncio service gives one user the data of another. How is that possible?
! One known way: a request is cancelled after the command was sent on a shared connection and before the answer was read. If the connection goes back to the pool, the next user reads the old answer. A connection in an unknown state must be closed. Other candidates are a global variable for the current user (use `contextvars`), a mutable default argument, and a cache key without the user.
? {1-2} Write a decorator that works on both sync and async functions. What is the difficulty?
! The wrapper must be of the same kind as the function. I check `inspect.iscoroutinefunction(fn)` once, when decorating, and return either a normal wrapper or an `async def` wrapper that awaits inside its `try`.

If I use the normal wrapper for a coroutine function, the call returns at once, so timing measures nothing and errors are never seen.
? {1-2} How would you add an expiry time to `lru_cache`?
! I write my own decorator: an `OrderedDict` from the arguments to the value and its end time, a lock, and a clock as a parameter. A read checks the time and moves the key to the end. A write removes the oldest entries above the limit.

A known trick is to pass `int(time.time() // 60)` as an extra argument to a cached function. It is short, but all entries expire at the same moment.
? {1-2} What does `__exit__` return, and what happens if you get it wrong?
! A true value means "the exception is handled", so it disappears. `None` or `False` lets it go on. A method that ends with `return True` by habit hides every error in the block.

In a `@contextmanager` function it is the other way round: the exception is raised at the `yield`, and it is swallowed if I catch it and do not raise it again.
? {1-2} `self.total += 1`, and `total` is a class attribute. What happens?
! It reads the class attribute, adds one and stores the result in the instance. The class attribute does not change, and every object starts from it.

With a list, `self.items += [x]` changes the shared list as well, because `+=` on a list works in place. That is why state belongs in `__init__`.
? {1-2} When is each part of a generator expression evaluated?
! The first iterable at once, everything else when I iterate. So `(x for x in data if x > limit)` keeps the old `data` but uses the `limit` that is valid later.

It also means that an error in the first iterable appears where the generator is made, and an error in the condition much later, where it is used.
? {1-2} Why do `nan == nan` and `nan in [nan]` give different answers?
! By the floating point standard, `nan` is not equal to anything. But containers ask "is it the same object, or equal?", and the first part is true.

In practice this breaks `sorted`, `max`, `set` and grouping. I remove `nan` at the border of the system.
? {2-3} Flatten a list that is nested 100,000 levels deep.
! Recursion fails at about 1,000 levels. I keep my own stack of iterators: take the next element from the top one, push an iterator if it is a list, and pop when it is finished.

It is lazy, costs O(1) per element on average, and needs memory only for the depth.
? {2-3} Limit an async program to 20 calls at once. Semaphore or workers?
! For some hundred items, a semaphore in each task is short and clear. For a very large or endless input I use 20 workers that read from one iterator or a bounded queue, because tasks also cost memory.

Both run in a `TaskGroup`, so an error cancels the rest. And each call gets its own timeout, or 20 hanging calls stop everything.
? {2-3} Where is a file closed if a generator reads it and the consumer stops early?
! The generator is paused inside its `with` block. The block ends when the generator is closed: by `close()`, or in CPython when the last reference goes away. With a traceback or a cycle that can be much later.

So I open the file outside and pass it in, or I use `contextlib.closing(gen)`. For async generators it is more important, because cleaning up needs a running loop: `contextlib.aclosing`.
? {2-3} Your TTL cache is correct, but the database gets 500 equal queries when an entry expires. Why?
! All requests miss at the same moment, and each one loads the value. This is a cache stampede.

I keep one lock or future per key: the first caller loads, the others wait for its result. Between several servers I also spread the end times randomly, or refresh shortly before the end in the background.

@@sources
- What's New in Python 3.14 | https://docs.python.org/3/whatsnew/3.14.html
- What's New in Python 3.15 | https://docs.python.org/3/whatsnew/3.15.html
- CPython internals: the garbage collector | https://github.com/python/cpython/blob/3.14/InternalDocs/garbage_collector.md
- CPython internals: the interpreter | https://github.com/python/cpython/blob/3.14/InternalDocs/interpreter.md
- CPython 3.14.4 source, dictobject.c | https://github.com/python/cpython/blob/v3.14.4/Objects/dictobject.c
- CPython 3.14.4 source, listobject.c | https://github.com/python/cpython/blob/v3.14.4/Objects/listobject.c
- Python documentation: gc | https://docs.python.org/3/library/gc.html
- Python documentation: sys | https://docs.python.org/3/library/sys.html
- Python documentation: memory management and pymalloc | https://docs.python.org/3/c-api/memory.html
- Python documentation: free threading | https://docs.python.org/3/howto/free-threading-python.html
- Python documentation: thread safety guarantees | https://docs.python.org/3/library/threadsafety.html
- Python FAQ: which operations are atomic | https://docs.python.org/3/faq/library.html
- PEP 703, making the GIL optional | https://peps.python.org/pep-0703/
- Python documentation: asyncio tasks | https://docs.python.org/3/library/asyncio-task.html
- Python documentation: multiprocessing | https://docs.python.org/3/library/multiprocessing.html
- Python documentation: concurrent.futures | https://docs.python.org/3/library/concurrent.futures.html
- CPython issue on cpu_count and container limits | https://github.com/python/cpython/issues/80235
- Meta: immortal objects | https://engineering.fb.com/2023/08/15/developer-tools/immortal-objects-for-python-instagram-meta
- Close: taming the Python GC | https://making.close.com/posts/taming-the-python-gc/
- Dropbox: type checking 4 million lines | https://dropbox.tech/application/our-journey-to-type-checking-4-million-lines-of-python
- OpenAI: March 20 ChatGPT outage | https://openai.com/index/march-20-chatgpt-outage/
- PyTorch: compromised nightly dependency | https://pytorch.org/blog/compromised-nightly-dependency/
- PyPI: analysis of the Ultralytics attack | https://blog.pypi.org/posts/2024-12-11-ultralytics-attack-analysis/
- pip: secure installs | https://pip.pypa.io/en/stable/topics/secure-installs/
- Specification of pylock.toml | https://packaging.python.org/en/latest/specifications/pylock-toml/
- JFrog: malicious models on Hugging Face | https://jfrog.com/blog/data-scientists-targeted-by-malicious-hugging-face-ml-models-with-silent-backdoor/
- PythonSpeed: fork, threads and stuck pools | https://pythonspeed.com/articles/python-multiprocessing/
- gunicorn: design | https://gunicorn.org/design/
- gunicorn: settings | https://gunicorn.org/reference/settings/
- uvicorn: deployment | https://uvicorn.dev/deployment/
- FastAPI: concurrency and async | https://fastapi.tiangolo.com/async/
- Starlette: thread pool | https://www.starlette.io/threadpool/
- Django: databases | https://docs.djangoproject.com/en/5.2/ref/databases/
- Django: asynchronous support | https://docs.djangoproject.com/en/5.2/topics/async/
- SQLAlchemy: connection pooling | https://docs.sqlalchemy.org/en/20/core/pooling.html
- Celery: tasks | https://docs.celeryq.dev/en/stable/userguide/tasks.html
- Celery: Redis as broker | https://docs.celeryq.dev/en/stable/getting-started/backends-and-brokers/redis.html
- Celery: workers | https://docs.celeryq.dev/en/stable/userguide/workers.html
- Celery: optimizing | https://docs.celeryq.dev/en/stable/userguide/optimizing.html
- Interview questions: GeeksforGeeks | https://www.geeksforgeeks.org/python/python-interview-questions/
- Interview questions: DataCamp | https://www.datacamp.com/blog/top-python-interview-questions-and-answers
- Interview questions: roadmap.sh | https://roadmap.sh/questions/python
- Interview questions: Toptal | https://www.toptal.com/developers/python/interview-questions
- Interview questions: techinterview.org, Python | https://www.techinterview.org/post/3233460381/python-interview-questions/
- Interview questions: Yakhyo, Python core | https://yakhyo.github.io/blog/2026/05/python-core-interview-questions/
