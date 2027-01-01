# C and C++ From the Inside
> How C and C++ really work: bytes, pointers, stack, heap, objects and undefined behaviour, and what that explains about the systems you design.

@@lesson From source file to running process
C and C++ are translated completely into machine instructions **before** the program runs. There is no interpreter and no virtual machine beside your code at run time. This one fact explains most of the rest: programs start in milliseconds and memory use is under your control, but nobody checks your mistakes while the program runs.

If you never saw C, this is the smallest complete program. `main` is where your code starts, `printf` writes text, and `return 0` tells the operating system that all went well.

```c
#include <stdio.h>

int main(void) {
    printf("hello\n");
    return 0;
}
```

## The four translation steps
```flow
hello.c > Preprocessor > hello.i > Compiler > hello.s > Assembler > hello.o > Linker > hello
```

1. **Preprocessor**: works on text only. `#include <stdio.h>` is replaced by the content of that file, and `#define` names are replaced by their text. A 23-line file of this lesson became 1,938 lines after this step (GCC 13 on Ubuntu).
2. **Compiler**: checks types, optimises, and writes assembly, which is readable text for machine instructions. It sees **one** `.c` file with its headers at a time. This unit is called a **translation unit**.
3. **Assembler**: turns assembly into bytes and writes an **object file** (`.o`). Calls to functions in other files are left open. A list says "put the address of `add` here".
4. **Linker**: joins all object files and libraries, gives every function and global its place, and fills the open addresses.

You can stop after each step with `gcc -E`, `gcc -S` and `gcc -c`.

## Headers: a promise, checked by nobody
The compiler sees only one file, so it must be told that `add` exists somewhere else. A **declaration** says "there is a function with this shape". A **definition** contains the body or the storage. Headers hold declarations, `.c` files hold definitions.

```c
// add.h
#ifndef ADD_H        // include guard: a second #include of this file adds nothing
#define ADD_H
int add(int a, int b);
#endif
```

If the header says two arguments and the library was compiled with three, C compiles and links happily, and fails at run time. The case "ABI break" in the lesson about production cases comes from exactly this gap.

## The linker, hit and miss
The linker keeps a table of **symbols** (names). For each name that is used, it looks for one definition.

| Situation | Message (GNU ld) | Usual cause |
|---|---|---|
| Found once | none | The normal case |
| Not found | `undefined reference to 'add'` | The file or library is missing on the command line, a library stands **before** the object that needs it, or C++ name mangling |
| Found twice | `multiple definition of 'add'` | A function body or a global variable in a header |

**Name mangling**: C++ allows several functions with one name, so the types become part of the symbol. With GCC and Clang on Linux, `int f()` becomes `_Z1fv` and `int f(int)` becomes `_Z1fi`. C code looks for plain `f`. To call C from C++ or the other way round, declare it with `extern "C"`, which switches mangling off for that name.

The **One Definition Rule** (ODR) of C++ says: each function or object has one definition in the program. Classes, templates and `inline` functions may be defined in many files, but the definitions must be identical. If two files define different `struct Config` types with inline functions of the same name, the linker silently keeps one of them. No error, wrong behaviour. Put file-local helpers in an unnamed namespace, or mark them `static`.

## Static or dynamic linking
| | Static (`.a`, `.lib`) | Dynamic (`.so`, `.dll`) |
|---|---|---|
| What happens | Library code is copied into your program | Only the name is stored. The loader finds the file at start |
| Size of a small test program | 785 KB | 16 KB plus a shared libc |
| Security fix in the library | Rebuild every program | Replace one file, restart |
| Typical failure | Old copy stays forever | "cannot open shared object file", or a wrong version is found |
| Design use | One file in a tiny container image | Many processes share the code pages in memory |

Sizes were measured with GCC 13 on Ubuntu 24.04. `ldd program` lists the needed libraries. On Windows, `objdump -p program.exe` shows "DLL Name" lines.

## From file to process
An executable is a file with a map. Linux uses the **ELF** format, Windows uses **PE**. Both hold sections with the same roles:

| Section | Holds | In the file? | Rights in memory |
|---|---|---|---|
| `.text` | Instructions | yes | read, execute |
| `.rodata` (`.rdata` in PE) | Constants, string literals | yes | read |
| `.data` | Globals with a start value | yes | read, write |
| `.bss` | Globals that start as zero | only the size | read, write |

```seq
Shell -> Kernel: execve("./app")
note: The kernel maps text, rodata, data and bss
Kernel -> Loader: start ld-linux
note: The loader maps libc.so and fills in addresses
Loader -> main: _start, then main
main --> Kernel: exit code
```

1. The kernel throws away the old memory of the process and maps the file. Mapping is lazy: a page is read from disk at its first use.
2. The **dynamic loader** maps each shared library and fills a table with the real addresses of functions such as `printf`. The table is the GOT. Calls go through small stubs, the PLT. Filling happens at start, or at the first call of each function.
3. `_start` from the C runtime sets up `argc` and `argv`, runs constructors of C++ global objects, and calls `main`.
4. When `main` returns, `exit` runs handlers and flushes the output buffers. After a crash this does not happen, so the last `printf` lines can be missing. Write important logs to `stderr`, which is not buffered.

## The memory map, seen from inside
```c
// C17. Where does each thing end up?
#include <stdio.h>
#include <stdlib.h>

const char banner[] = "read only";   // .rodata
int hits = 42;                       // .data: has a start value in the file
int table[1000];                     // .bss: only the size is in the file
static int private_count;            // .bss, invisible to other files

int main(void) {                     // .text
    int local = 1;                   // stack
    int *block = malloc(100);        // the pointer is on the stack, the block on the heap
    if (!block) return 1;
    private_count++;
    printf("text   %p\n", (void *)main);
    printf("rodata %p\n", (void *)banner);
    printf("data   %p\n", (void *)&hits);
    printf("bss    %p\n", (void *)table);
    printf("heap   %p\n", (void *)block);
    printf("stack  %p\n", (void *)&local);
    free(block);
    return 0;
}
```

One run on Linux printed:

```
text   0x5affd11f61a9
rodata 0x5affd11f7048
data   0x5affd11f9010
bss    0x5affd11f9040
heap   0x5afffea6e2a0
stack  0x7ffc24ba6b44
```

```layers
Stack 0x7ffc... | local variables and return addresses, grows down
mmap area | shared libraries, large malloc blocks, mapped files
Heap 0x5afff... | small malloc blocks, grows up
.bss, .data | globals
.rodata, .text | constants and code, not writable
```

The numbers change on every run, because of address space layout randomisation. MinGW on Windows shows other addresses, but the same regions.

## Optimisation levels
| Flag (GCC) | Meaning | Use |
|---|---|---|
| `-O0` | Almost none. Every variable lives in memory | Debugging |
| `-Og` | Some, but debugging still works | Daily development |
| `-O2` | Nearly all that does not trade size for speed | Production default |
| `-O3` | More aggressive loop work | Numeric loops, after measuring |
| `-Os` | Prefer small code | Firmware |
| `-Ofast` | `-O3` plus rules that break the standard for floating point | Rarely |

Add `-g` in every build, also in production. It adds debug information in separate sections and does not slow down the code. Without it a crash report has no line numbers.

## Make and CMake
**Make** rebuilds a file when one of its inputs has a newer time stamp. Lines below a rule must start with a tab.

```bash
CC = gcc
CFLAGS = -std=c17 -Wall -Wextra -O2 -g
app: main.o add.o
	$(CC) $^ -o $@
%.o: %.c add.h
	$(CC) $(CFLAGS) -c $< -o $@
clean:
	rm -f app *.o
```

After `touch add.c`, Make compiled only `add.c` and linked again. The trap: a header that is missing in the rule causes no rebuild, and old and new object files disagree about a struct. `gcc -MMD` writes such dependency lists for you. **CMake** does not build. It writes the Makefiles, Ninja files or Visual Studio projects from one description:

```
cmake_minimum_required(VERSION 3.20)
project(shop C CXX)
set(CMAKE_CXX_STANDARD 20)
add_executable(app main.cpp add.cpp)
target_compile_options(app PRIVATE -Wall -Wextra)
```

(Tried with CMake 3.28 and two tiny source files.)

> For system design: a native service is one file that starts in milliseconds, which is why sidecars, proxies and command-line tools are often native. The price is a build for every CPU type and operating system, and a plan for security fixes in linked libraries.

```real
Where: A team ships an image-resizing service written in C++ in a container. It was built on a developer's Ubuntu laptop and copied into a much smaller Alpine image.
Problem: The container stops at once with "not found", although the file is there. The program asks for the loader `ld-linux-x86-64.so.2` of glibc, and Alpine uses another C library, musl.
Fix: Build in the same base image you run in, in a multi-stage Dockerfile. Check with `ldd app` in the final image. Or link statically if licence and library allow it.
Problem: After a change in a shared header, one server crashed in code nobody had touched. The build had reused an old object file with the old struct layout.
Fix: Let the compiler generate header dependencies (`-MMD`, or CMake, which does it for you). Release builds start from an empty directory in CI.
```

@@lesson Types, bytes and how a struct lies in memory
A type in C is a promise about bytes: how many, and how to read them. The same four bytes can be a number, half a price or four letters. The CPU does not know. Only your program does.

## Sizes, and why "long" is a trap
| Type | 64-bit Linux and macOS (LP64) | 64-bit Windows, also MinGW (LLP64) |
|---|---|---|
| `char` | 1 | 1 |
| `short` | 2 | 2 |
| `int` | 4 | 4 |
| `long` | **8** | **4** |
| `long long` | 8 | 8 |
| pointer, `size_t` | 8 | 8 |

The same test program printed these numbers on both systems. A file size in a `long` works on Linux and breaks at 2 GB on Windows. For anything that is stored or sent, use the types of `<stdint.h>`: `int32_t`, `uint64_t`. For sizes in memory use `size_t`.

## Integers: two's complement
With 8 bits, the top bit counts as -128 instead of +128. So `1111 1111` is -128 + 127 = -1, and `1000 0000` is -128. Negate by flipping all bits and adding 1. The same adder then works for signed and unsigned numbers. C++20 and C23 require this format. Before, it was only what every normal machine did.

What happens when a result does not fit:

| Kind | On overflow | Consequence |
|---|---|---|
| Unsigned | Defined: wraps modulo 2^N | `0u - 1` is 4,294,967,295 |
| Signed | **Undefined behaviour** | The compiler may assume it never happens |
| Conversion to a narrow type | High bits are cut (unsigned) | 300 in a byte becomes 44 |

```c
// C17. Sizes, wrap-around, promotion, byte order.
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    printf("char %zu short %zu int %zu long %zu long long %zu pointer %zu\n",
           sizeof(char), sizeof(short), sizeof(int), sizeof(long),
           sizeof(long long), sizeof(void *));

    int8_t minus_one = -1;
    printf("-1 as a byte: 0x%02X\n", (unsigned)(uint8_t)minus_one);

    unsigned int u = 0;
    printf("0u - 1 = %u\n", u - 1);                  // defined: wraps

    uint8_t a = 200, b = 100;
    uint8_t c = (uint8_t)(a + b);
    printf("a + b = %d, stored in a byte = %d\n", a + b, c);

    int neg = -1; unsigned one = 1;
    printf("-1 < 1u is %d\n", (unsigned)neg < one);  // C adds this cast by itself
    printf("-1 < (int)1u is %d\n", neg < (int)one);  // both signed: what you meant

    double sum = 0.1 + 0.2;
    printf("0.1 + 0.2 = %.17f, equal to 0.3: %d\n", sum, sum == 0.3);

    uint32_t x = 0x11223344;
    unsigned char bytes[4];
    memcpy(bytes, &x, 4);
    printf("bytes in memory: %02x %02x %02x %02x\n", bytes[0], bytes[1], bytes[2], bytes[3]);
    return 0;
}
```

Part of the output:

```
-1 as a byte: 0xFF
0u - 1 = 4294967295
a + b = 300, stored in a byte = 44
-1 < 1u is 0
-1 < (int)1u is 1
0.1 + 0.2 = 0.30000000000000004, equal to 0.3: 0
bytes in memory: 44 33 22 11
```

## The two promotion traps
- **Integer promotion**: types smaller than `int` become `int` before any arithmetic. That is why `a + b` is 300 although both are bytes. The loss comes only when you store the result.
- **Usual conversions**: if one side is `int` and the other `unsigned int`, the signed one becomes unsigned. So `-1 < 1u` is false, as the output shows. (The program writes the cast out, because the compiler warns without it.) In `n < strlen(s)` with `n = -1`, the -1 becomes a huge number and the test is false. `-Wextra` warns about it. Loops such as `for (size_t i = n - 1; i >= 0; i--)` never end, because an unsigned value is always at least 0.

A size calculation that overflows is a security bug: `malloc(count * size)` with 32-bit numbers can wrap to a small block, and the following loop writes far behind it. Check with `count > SIZE_MAX / size` first, or use `calloc`, which checks for you.

## Floating point
A `double` has 64 bits and stores (sign) × 1.fraction × 2^exponent:

```fields
sign:1, exponent:11, fraction:52
```

Only sums of powers of two are exact. 0.1 is not one, as 1/3 is not a finite decimal number, so you get the nearest value. About 15 to 17 decimal digits are correct. Never compare results with `==`. Never store money in `double`: use integer cents or a decimal type. Every language in this course has the same behaviour, because the CPU does the arithmetic.

## Endianness: which byte comes first
The number `0x11223344` needs 4 bytes. x86-64 and usual ARM systems store the **lowest** byte at the lowest address (little-endian). Network protocols send the highest byte first (big-endian).

```cells
Address: +0, +1, +2, +3
Little-endian memory: 44, 33, 22, 11
On the network: 11, 22, 33, 44
```

So a port number needs `htons(8080)` before it goes into a socket address. If you forget it, 8080 (`0x1F90`) becomes 36895 (`0x901F`). The rule for design: define the byte order of every binary format, and convert at the border.

## Alignment and padding, byte by byte
A CPU likes a value of 8 bytes at an address divisible by 8. Such a value never lies in two **cache lines**, the blocks of 64 bytes in which the CPU loads memory. So each type has an **alignment**, usually its own size, and the compiler inserts unused bytes, called **padding**.

```c
// C11 or later
#include <stdalign.h>
#include <stddef.h>
#include <stdio.h>

struct Bad  { char kind; double price; short qty; int id; };
struct Good { double price; int id; short qty; char kind; };

int main(void) {
    printf("Bad : size %zu, align %zu, offsets %zu %zu %zu %zu\n",
           sizeof(struct Bad), alignof(struct Bad),
           offsetof(struct Bad, kind), offsetof(struct Bad, price),
           offsetof(struct Bad, qty), offsetof(struct Bad, id));
    printf("Good: size %zu, offsets %zu %zu %zu %zu\n", sizeof(struct Good),
           offsetof(struct Good, price), offsetof(struct Good, id),
           offsetof(struct Good, qty), offsetof(struct Good, kind));
    return 0;
}
```

Trace `struct Bad { char kind; double price; short qty; int id; }` by hand:

1. `kind` goes to offset 0. Next free: 1.
2. `price` needs a multiple of 8. Skip 7 bytes, offset 8. Next free: 16.
3. `qty` needs a multiple of 2. Offset 16. Next free: 18.
4. `id` needs a multiple of 4. Skip 2 bytes, offset 20. Next free: 24.
5. The whole size must be a multiple of the largest alignment, 8, so that arrays work. 24 already fits.

```fields
kind:1, padding:7
price:8
qty:2, pad:2, id:4
```

That is 15 bytes of data and 9 bytes of padding. Sorted from large to small, `struct Good` needs 16 bytes:

```fields
price:8
id:4, qty:2, kind:1, pad:1
```

With 100 million records, this is 2.4 GB against 1.6 GB. Nothing else changed. Also, 64-byte cache lines hold 4 records instead of 2.7.

The program confirms it: `Bad : size 24, align 8, offsets 0 8 16 20` and `Good: size 16, offsets 0 8 12 14`, the same on Linux and Windows.

Padding bytes have no defined content. Do not compare structs with `memcmp`, and do not write a whole struct to a file or a socket: you would store padding, a byte order and a compiler's layout, and might leak old memory.

## Bit fields and unions
- **Bit field**: `unsigned ready : 1;` uses one bit. Order and packing depend on the compiler. Good for flags in memory, bad for file formats. Two threads that change neighbouring bit fields have a data race, because the CPU writes the whole unit.
- **Union**: all members share the same bytes, and the size is that of the largest. You must remember which one is valid, usually with a tag beside it. In C++17 use `std::variant`, which remembers it for you. Reading another member than the one written is allowed in C to look at the bytes, but undefined in C++.

## Strict aliasing
The compiler may assume that an `int *` and a `float *` never point to the same memory. Then it can keep a value in a register instead of loading it again:

```c
int f(int *i, float *x) { *i = 1; *x = 0.0f; return *i; }
```

At `-O2`, GCC 13 returns the constant 1 without reading memory. Called with both pointers on the same variable, the `-O0` build returned 0 and the `-O2` build returned 1. The caller broke the rule, so both are "correct". The allowed ways to look at the bytes of another type are `memcpy` (the compiler turns it into one instruction), `char *` or `unsigned char *`, and `std::bit_cast` in C++20. The Linux kernel is built with `-fno-strict-aliasing` instead.

| | C and C++ | Java | Python |
|---|---|---|---|
| Integer overflow | Signed undefined, unsigned wraps | Always wraps, defined | Never: integers grow |
| Size of `int` | Usually 4 bytes, by platform | 4 bytes, always | An object of 28 bytes or more |
| Field order in memory | As written | Chosen by the JVM | Values are separate objects |

```real
Where: A fintech service stores 200 million ledger entries in memory for fast reports. Each entry is one C++ struct in a big array.
Problem: The machine needed 12.8 GB for data that should take 9.6 GB. Three small fields stood between 8-byte fields, and each of them cost 7 bytes of padding, 64 bytes per entry instead of 48.
Fix: Sort the fields by size, largest first, and add `static_assert(sizeof(Entry) == 48)` so that a later change is noticed at compile time. Tools such as `pahole` print the holes of each struct on Linux.
Problem: A Windows client and a Linux server exchanged a raw struct. It contained a `long`, so the two sides disagreed about every field after it.
Fix: Never send structs. Write each field with a fixed size and byte order, or use a format such as Protocol Buffers.
```

@@lesson Pointers, arrays and strings from zero
Memory is one long row of bytes, and each byte has a number, its **address**. A **pointer** is a variable that holds an address. That is all. Everything difficult about pointers is about two questions: *is there still a valid object at this address?* and *how many of them?* The pointer itself answers neither.

## Address and dereference
```c
int n = 7;
int *p = &n;    // & : "address of n"
*p = 8;         // * : "the object at that address"
```

```cells
Address: 0x1000, 0x1008
Name: n (int), p (int pointer)
Value: 8, 0x1000
```

`p` occupies 8 bytes itself and has its own address. `*p = 8` makes the CPU load `0x1000` from `p` and then write 4 bytes there. The type `int *` tells the compiler to write 4 bytes and to treat them as an integer. `void *` is an address without a type: `malloc` returns one, and you must give it a type before you can read through it.

**NULL** (in C23 and C++ `nullptr`) means "points to nothing". Page 0 is not mapped, so reading through it normally ends the program with a **segmentation fault**: the CPU finds no mapping, the kernel sends the signal SIGSEGV. An *uninitialised* pointer is worse, because it holds an old value that may be a valid address.

## C passes copies
A function gets copies of its arguments. To let it change your variable, pass the address: `add_one(&n)`. To let it change your *pointer*, pass the address of the pointer, `char **`. C++ adds **references**: `void add_one(int &x)`. A reference is another name for an existing object. It cannot be null and cannot be moved to another object. In machine code it is an address as well.

## Pointer arithmetic
`p + 1` moves by one **element**, not by one byte. The compiler multiplies by `sizeof(*p)`. And `a[i]` is defined as `*(a + i)`. This is why indexing costs the same for any `i`, and why nothing checks the limit: the array length does not appear in the formula.

```c
// C17. Pointers from zero.
#include <stdio.h>
#include <string.h>

static void add_one(int *p) { *p += 1; }             // changes the caller's variable
static size_t size_seen(const int a[]) { return sizeof(*a) ; }
static int twice(int x)  { return 2 * x; }
static int square(int x) { return x * x; }
static int apply(int (*f)(int), int x) { return f(x); }
static void skip_spaces(const char **s) { while (**s == ' ') (*s)++; }

int main(void) {
    int n = 7;
    int *p = &n;                       // p holds the address of n
    *p = 8;                            // write through the address
    add_one(&n);
    printf("n = %d\n", n);

    int a[4] = {10, 20, 30, 40};
    int *q = a;                        // decay: same as &a[0]
    printf("q[2] = %d, *(q + 2) = %d\n", q[2], *(q + 2));
    printf("step = %td bytes\n", (char *)(q + 1) - (char *)q);
    printf("&a[3] - &a[1] = %td elements\n", &a[3] - &a[1]);
    printf("sizeof a = %zu, element seen by a function = %zu\n", sizeof a, size_seen(a));

    char s[] = "cat";                  // 4 bytes: c a t \0
    printf("strlen %zu, sizeof %zu\n", strlen(s), sizeof s);

    const char *text = "   hello";
    skip_spaces(&text);                // pointer to pointer: moves our pointer
    printf("%s\n", text);

    int (*ops[2])(int) = {twice, square};
    printf("%d %d\n", apply(ops[0], 5), apply(ops[1], 5));
    return 0;
}
```

```
n = 9
q[2] = 30, *(q + 2) = 30
step = 4 bytes
&a[3] - &a[1] = 2 elements
sizeof a = 16, element seen by a function = 4
strlen 3, sizeof 4
hello
10 25
```

You may form a pointer to any element and to the place just behind the last one, which you must not read. Going further is undefined, even without reading.

## Decay: the array that forgets its length
An array is not a pointer. `int a[4]` is 16 bytes of numbers. But in most expressions an array turns into the address of its first element. This is called **decay**. A parameter written as `int a[4]` is really `int *a`, and `sizeof a` inside that function is 8.

Consequence: a C function that takes an array needs a second argument for the length. Many famous security bugs are a wrong or missing length. C++ gives you `std::span<int>`, which is a pointer and a length together.

## Strings
A C string is an array of `char` that ends with a zero byte.

```cells
char s[] = "cat": c, a, t, *\0
```

- `strlen` walks to the zero byte, so it costs O(n): the time grows with the length n. A loop with `i < strlen(s)` can cost O(n²).
- You need `strlen + 1` bytes for a copy. Forgetting the one is the classic off-by-one.
- `strcpy` and `gets` do not know the size of the target. `gets` was removed in C11. Use `snprintf(dst, sizeof dst, "%s", src)`, which always terminates (if the size is not 0) and tells you by its result whether it cut the text. `strncpy` does **not** always terminate.
- A literal such as `char *s = "cat"` lies in read-only memory. Writing to it usually crashes. Declare it `const char *`.
- A zero byte inside binary data ends the string early. Redis stores the length in front of each string (SDS) for this reason: O(1) length and any bytes allowed.

## Where const belongs
Read from right to left:

| Declaration | Read as | `*p = 1` | `p = q` |
|---|---|---|---|
| `const int *p` | pointer to a constant int | error | ok |
| `int *const p` | constant pointer to an int | ok | error |
| `const int *const p` | both constant | error | error |

`const` promises "I do not change it through this pointer". The object itself may still change by another way.

## Function pointers
Code has addresses too. `int (*f)(int)` is a pointer to a function that takes an `int` and returns an `int`. `qsort` takes one to compare elements. nginx and PostgreSQL use tables of function pointers for their modules and extensions. The Linux kernel uses `struct file_operations`: for each open file, `read` calls the function that the driver put into this struct. It is an interface written by hand. C++ virtual functions build the same table for you.

A call through a pointer has a cost and a risk. The CPU must predict the target, the compiler usually cannot inline, and an attacker who can overwrite the pointer controls the program.

## restrict
`restrict` (C99) is your promise that no other pointer in this function touches the same memory. Without it, a loop `out[i] = a[i] + *b` must reload `*b` each time, because `out[i]` could be `*b`. With it, the value stays in a register and vector instructions need no overlap check. The signature `memcpy(void *restrict, const void *restrict, size_t)` contains the promise, and breaking it is undefined. For overlapping memory use `memmove`.

## Compare
| | C and C++ | Java | Python |
|---|---|---|---|
| A variable of object type is | The object itself, or an address if you ask for it | A reference to a heap object | A reference to a heap object |
| Out of bounds | Undefined, no check | `ArrayIndexOutOfBoundsException` | `IndexError` |
| Address after the object is gone | Dangling pointer | Impossible, the GC keeps it | Impossible |

```real
Where: A payment gateway parses messages from card terminals. A message holds a length byte and then text.
Problem: The code trusted the length byte. A faulty terminal sent 200 with only 20 bytes, and the parser copied 180 bytes of a neighbour's message into the reply.
Fix: Every parser function gets the pointer *and* the end of the received data, and compares each claimed length with what is left. Fuzz the parser: feed it millions of random messages with AddressSanitizer on.
Problem: A helper did `sizeof(buf)` on a parameter. It was 8, the pointer size, so names were cut to 7 letters. Tests used short names.
Fix: Pass the size as an argument, or use `std::span`. GCC warns with `-Wsizeof-array-argument`, which is on by default when the parameter is written as an array.
Story: In February 2017 Google's Project Zero told Cloudflare about corrupted pages. Cloudflare's HTML parser could read past the end of a buffer and put private memory, such as parts of other sites' requests, into pages. The generated code tested for the end with `==` instead of `>=`, and the pointer had jumped over the end. In the worst days about 1 in 3,300,000 requests was affected. | https://blog.cloudflare.com/incident-report-on-memory-leak-caused-by-cloudflare-parser-bug/
```

@@lesson The stack: what one function call costs
The **stack** is a region of memory for function calls. Each thread has its own. A call adds a **frame** with the local variables and the way back, and the return removes it. Allocation is one subtraction from `rsp`, a **register** (a storage place inside the CPU) that holds the address of the top of the stack. So it is almost free, and freeing is automatic. The price: the data dies with the function, and the total size is small.

| | Default size | Change it |
|---|---|---|
| Linux main thread | 8 MB (`ulimit -s` shows 8192 KB) | `ulimit -s` |
| Windows and MinGW main thread | 2 MB in the program built here, 1 MB with Microsoft's linker | Linker option |
| Threads | Linux glibc: like `ulimit -s`. Java: about 1 MB on 64-bit Linux | `pthread_attr_setstacksize`, `-Xss` |

The size is reserved address space. Real memory is used page by page when you touch it.

## Who puts what where: the calling convention
Caller and callee are often compiled separately, so they need a contract. It is part of the **ABI** (application binary interface).

| | System V (Linux, macOS on x86-64) | Microsoft x64 (Windows, MinGW) |
|---|---|---|
| First integer arguments | `rdi`, `rsi`, `rdx`, `rcx`, `r8`, `r9` | `rcx`, `rdx`, `r8`, `r9` |
| More arguments | On the stack | On the stack, after 32 bytes of shadow space |
| Result | `rax` | `rax` |
| Callee must restore | `rbx`, `rbp`, `r12` to `r15` | The same plus `rdi`, `rsi`, `xmm6` to `xmm15` |
| Below `rsp` | 128 bytes "red zone" that small functions may use without reserving | No red zone |

`rsp` must be divisible by 16 at a call to unknown code. In the example below GCC sees `add` in the same file and skips this.

## One call, instruction by instruction
```c
int add(int a, int b) { int sum = a + b; return sum; }
int twice_sum(int a, int b) { return 2 * add(a, b); }
```

GCC 13 on Linux with `-O0`, only the important lines:

```
add:
    push rbp                      ; save the caller's frame pointer
    mov  rbp, rsp                 ; my frame starts here
    mov  DWORD PTR -20[rbp], edi  ; store a
    mov  DWORD PTR -24[rbp], esi  ; store b
    mov  edx, DWORD PTR -20[rbp]
    mov  eax, DWORD PTR -24[rbp]
    add  eax, edx
    mov  DWORD PTR -4[rbp], eax   ; sum
    mov  eax, DWORD PTR -4[rbp]   ; result goes to eax
    pop  rbp
    ret
twice_sum:
    push rbp
    mov  rbp, rsp
    sub  rsp, 8
    ...
    mov  esi, edx                 ; second argument
    mov  edi, eax                 ; first argument
    call add
    add  eax, eax                 ; 2 * result
    leave                         ; rsp = rbp, then pop rbp
    ret
```

Trace `twice_sum(3, 4)`. Say `rsp` is `0x1008` on entry, and the return address lies there.

1. `push rbp`: `rsp` becomes `0x1000`, and the old `rbp` is stored there.
2. `sub rsp, 8`: `rsp` = `0xFF8`. The copies of the arguments are at `0xFFC` and `0xFF8`.
3. `call add`: pushes the address of the next instruction, so `rsp` = `0xFF0`, and jumps.
4. In `add`: `push rbp` makes `rsp` = `0xFE8`. `a` is at `0xFD4`, `b` at `0xFD0` and `sum` at `0xFE4`. All three are **below** `rsp` and nobody reserved them: this is the red zone.
5. `pop rbp`, then `ret` takes the address from the stack and jumps back. `eax` is 7.
6. `add eax, eax` gives 14. `leave` and `ret` go back to the caller.

```layers
0x1008 | return address into the caller of twice_sum
0x1000 | saved rbp of that caller
0xFF8 to 0xFFF | copies of 3 and 4
0xFF0 | return address into twice_sum
0xFE8 | saved rbp of twice_sum
0xFE4 | sum = 7, in the red zone of add
0xFD4, 0xFD0 | a = 3, b = 4, also in the red zone
```

The same call as a sequence:

```seq
twice_sum -> Stack: call pushes the return address
twice_sum -> add: jump, a in edi, b in esi
add -> Stack: push rbp
add -> Stack: pop rbp
Stack --> add: ret takes the return address
add --> twice_sum: result 7 in eax
```

With `-O2` nothing of this is left. The call was **inlined**, and no memory is touched:

```
twice_sum:
    add  edi, esi
    lea  eax, [rdi+rdi]
    ret
```

MinGW gives the same two instructions with `ecx` and `edx`. So "a function call is slow" is usually wrong in optimised C. A real call costs roughly 1 to 2 ns. The larger loss is that the optimiser cannot see through it.

Note where the return address is: in normal, writable memory, close to the local arrays. A buffer that overflows can change where the function returns to. The lesson on undefined behaviour continues there.

## What happens when it is full
```c
// C17. Prints the frame size, then runs until the stack ends.
#include <stdint.h>
#include <stdio.h>

static uintptr_t first, last;

__attribute__((noinline)) static int down(int depth) {
    volatile char room[1000];          // 1,000 bytes of locals per call
    room[0] = (char)depth;
    uintptr_t here = (uintptr_t)room;
    if (depth == 0) first = here;
    if (depth == 1) { last = here; printf("one frame: %d bytes\n", (int)(first - last)); fflush(stdout); }
    if (depth % 1000 == 0) { printf("depth %d\n", depth); fflush(stdout); }
    return down(depth + 1) + room[0];
}

int main(void) { return down(0); }
```

The compiler warns about infinite recursion, and the program, built without optimisation, prints `one frame: 1056 bytes` on both systems. On Linux the last line was `depth 7000`, on Windows `depth 1000`. Check: 8 MB / 1,056 = 7,943 frames, and 2 MB / 1,056 = 1,985 frames.

Below the stack of a thread lies a **guard page** without access rights. For the main thread, the kernel keeps a gap instead. The first write there faults, and the kernel kills the process with SIGSEGV (exit code 139 = 128 + 11). There is no exception and no message "stack overflow" in C. A very large local array can jump over the guard page and hit other memory. `-fstack-clash-protection` touches each page to prevent this.

- Recursion depth must have a limit if the input decides it, for example nested JSON. Otherwise a small message can kill the server.
- **Tail calls**: if the call is the last action, `-O2` can turn it into a jump and reuse the frame. The standards do not promise it, so do not depend on it.
- `alloca(n)` and C variable-length arrays take a run-time size from the stack. There is no error result. With a size from outside it is a crash or a security hole.

## Stack or heap
| | Stack | Heap |
|---|---|---|
| Cost | About one instruction | About 10 ns for a pair of `malloc` and `free`, sometimes much more |
| Lifetime | Until the function returns | Until you free it |
| Size | Small, known at compile time | Large, chosen at run time |
| Errors | Overflow, returning the address of a local | Leak, use after free, double free |

Java and Python differ here. Java keeps objects on the heap, except when the JIT compiler proves that an object never leaves a method. Python frames are objects managed by the interpreter, and a recursion limit gives you a clean `RecursionError`.

> For system design: one thread per connection means one stack per connection. 10,000 threads reserve 80 GB of address space with 8 MB stacks. Real memory is much less, but still tens of kilobytes each, plus scheduling. This is one reason why servers use an event loop.

```real
Where: A search service in C++ evaluates filters that users write, such as "(a and (b or c))". The parser calls itself for each bracket.
Problem: A script sent a filter with 200,000 opening brackets. The worker process died with signal 11, and so did every worker that received the retry.
Fix: Count the depth and refuse more than, say, 100 levels with a normal error 400. Limit the request size as well. Do not retry requests that killed a worker.
Problem: A library was used from threads with small 128 KB stacks. One function had a local buffer of 256 KB. It worked in tests on the main thread and crashed in production.
Fix: Large buffers go to the heap or are passed in by the caller. The flag `-Wframe-larger-than=16384` reports large frames at compile time.
```

@@lesson The heap: what malloc and free really do
The **heap** is memory whose size and lifetime you choose at run time. The kernel only gives out whole pages of 4 KB, and asking it is slow. An **allocator** such as `malloc` stands between: it takes large pieces from the kernel and cuts them into small blocks. It is a library in your process, not a part of the kernel.

```c
int *a = malloc(100 * sizeof *a);   // 400 bytes, content undefined
if (a == NULL) return -1;           // out of memory
a[0] = 5;
free(a);                            // give it back exactly once
a = NULL;                           // optional: a later mistake crashes at once
```

`calloc(n, size)` also sets the bytes to zero and checks the multiplication. `realloc(p, size)` changes the size and may move the block. Write `tmp = realloc(p, n)` and check `tmp`: with `p = realloc(p, n)` a failure loses the only pointer to the old block.

In C++, `new T` does two things: get memory, then run the constructor. `delete` runs the destructor, then frees. `new[]` needs `delete[]`. Mixing the families is undefined.

## How free knows the size
You pass only an address. glibc on 64-bit Linux writes 8 bytes **in front of** each block: the chunk size with three flags in the lowest bits. Flag P says that the chunk before is in use. Two `malloc(200)` calls returned addresses 208 bytes apart.

```fields
size 208 and flags:8, your 200 bytes:40, next size and flags:8
```

Chunk sizes are multiples of 16, and 32 is the smallest. Measured with glibc 2.39:

| You ask | Chunk | Usable |
|---|---|---|
| 1 or 24 bytes | 32 | 24 |
| 25 or 40 | 48 | 40 |
| 41 | 64 | 56 |
| 100 | 112 | 104 |
| 1,000 | 1,008 | 1,000 |

So 10 million objects of 1 byte cost 320 MB, not 10 MB. Many tiny blocks are expensive.

## malloc, from the fast hit to the slow miss
glibc keeps free chunks in lists called **bins**, sorted by size. A request goes down this path until something fits:

```graph
node malloc(n) 0 0 user
node tcache 1 0
node fastbins and small bins 2 0
node unsorted and large bins 2 1
node top chunk 1 1
node kernel 0 1 store
malloc(n) -> tcache: always first
tcache -> fastbins and small bins: miss: lock arena
fastbins and small bins -> unsorted and large bins: miss
unsorted and large bins -> top chunk: miss: cut a piece
top chunk -> kernel: too small
```

1. **Hit in tcache.** Each thread has its own small lists, one per size: 64 sizes up to 1,032 bytes, at most 7 chunks each. Taking one is a few instructions without a lock. Last in, first out, so the block is probably still in the CPU cache.
2. **Miss: lock the arena.** An **arena** is a heap with its own lock. New threads get their own arena until there are 8 per core (64-bit default). After that, threads share. Then it looks in the bins of this size.
3. **Search and tidy up.** Recently freed chunks from the unsorted bin are sorted into their bins. A larger chunk is split, and the rest goes back.
4. **Top chunk.** The free end of the heap is cut.
5. **Ask the kernel.** `brk` moves the end of the heap, or `mmap` gives a new region. If the request is 128 KB or more, it gets its own `mmap` here. This limit grows by itself, up to 32 MB, when such blocks are freed.
6. **Page fault.** The kernel only promised the pages. The first write to each page costs a fault, in which it finds and clears 4 KB.

The newest glibc releases changed details: the current manual says that fastbins were removed and gives 16 chunks per tcache list. The idea is the same.

What the levels cost, measured on a laptop (Intel i5-1235U, Linux under WSL 2, GCC 13, `-O2`), one `malloc` and `free` pair:

```bars
log
64 bytes, tcache hit: 10 ns
4 KB, too large for tcache: 30 ns
64 MB, new mmap each time: 10,000 ns
64 MB, mmap and touch every page: 28,000,000 ns
```

The last value is 16,384 page faults, about 1.7 microseconds each. **The memory costs more than the call.** A server that allocates a fresh 64 MB buffer per request spends 28 ms before it does anything. Reuse the buffer.

## free, step by step
1. Read the size in front of the block.
2. If the chunk came from `mmap`, `munmap` returns it to the kernel at once.
3. If the tcache list for this size has room, push the chunk there. Done. Its first bytes now hold a list pointer and a check value.
4. Small chunks (up to 128 bytes by default) then go to a fastbin list of their size, and are not joined yet. Newer glibc versions removed this step.
5. Otherwise take the arena lock. If the neighbour before or behind is free too, join them into one larger chunk (**coalescing**), and put it in the unsorted bin.
6. If the free top of the heap is larger than 128 KB, give it back to the kernel with `brk`.

Step 6 works only at the **end** of the heap.

## Fragmentation: free, but not returned
```c
// C17, Linux. Free half of the memory and watch RSS stay.
#include <malloc.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static long rss_kb(void) {
    char line[256]; long kb = 0;
    FILE *f = fopen("/proc/self/status", "r");
    if (!f) return -1;
    while (fgets(line, sizeof line, f))
        if (sscanf(line, "VmRSS: %ld kB", &kb) == 1) break;
    fclose(f);
    return kb;
}

#define N 200000
static char *p[N];

int main(void) {
    for (int i = 0; i < N; i++) { p[i] = malloc(1000); memset(p[i], 1, 1000); }
    printf("all blocks in use:     RSS %ld MB\n", rss_kb() / 1024);
    for (int i = 0; i < N; i += 2) free(p[i]);
    printf("every second one free: RSS %ld MB\n", rss_kb() / 1024);
    for (int i = 1; i < N; i += 2) free(p[i]);
    printf("all free:              RSS %ld MB\n", rss_kb() / 1024);
    malloc_trim(0);
    printf("after malloc_trim:     RSS %ld MB\n", rss_kb() / 1024);
    return 0;
}
```

```
all blocks in use:     RSS 194 MB
every second one free: RSS 195 MB
all free:              RSS 195 MB
after malloc_trim:     RSS 2 MB
```

RSS is the physical memory that the process holds. Two effects:

- After freeing every second block, each page still holds live data. No page can go back. This is **external fragmentation**. (Internal fragmentation is the rounding inside a chunk.)
- After freeing **everything**, RSS was still 195 MB. Why? The first `printf` and `fopen` had allocated small buffers *after* the big array. They sat at the end of the heap and held it open. With a `puts` and one `rss_kb()` call moved before the loop, RSS fell to 3 MB by itself.

```cells
Heap, end on the right: free, free, free, free, *stdio buffer
```

So a process that shows high memory after a peak does not always leak. `malloc_trim(0)` returns free pages from the middle too, but costs time.

## Which allocator
| Allocator | Structure | Choose it when |
|---|---|---|
| glibc malloc | Thread cache, arenas, headers in front of blocks | Default. Watch RSS with many threads |
| **jemalloc** | Size classes, 4 per doubling. Small objects in slabs with a bitmap. 4 arenas per CPU by default. Unused pages go back after about 10 s | Long-running servers with mixed sizes. Default of Redis on Linux |
| **tcmalloc** | Cache per CPU, then transfer cache, central list and spans of pages | Very many small allocations on many cores |
| Arena, pool | Written by you for one pattern | Lifetimes are known |

jemalloc and the gperftools version of tcmalloc can be tried without a rebuild through `LD_PRELOAD`, if the program does not link its `malloc` statically. The newer Google version with a cache per CPU is normally built into the program.

## An arena by hand
An arena is a big block and an offset. Allocation adds to the offset. There is no single `free`: everything goes at once.

```c
// C11. An arena: allocate by moving one offset, free everything at once.
#include <stdalign.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

typedef struct { unsigned char *base; size_t used, cap; } Arena;

static void *arena_alloc(Arena *a, size_t size) {
    size_t align = alignof(max_align_t);                   // 16 on x86-64
    size_t start = (a->used + align - 1) & ~(align - 1);   // round up
    if (start > a->cap || size > a->cap - start) return NULL;   // full
    a->used = start + size;
    return a->base + start;
}

int main(void) {
    Arena a = { malloc(1024), 0, 1024 };
    if (!a.base) return 1;
    char *x = arena_alloc(&a, 10);
    char *y = arena_alloc(&a, 20);
    printf("x at %td, y at %td, used %zu\n", x - (char *)a.base, y - (char *)a.base, a.used);
    printf("1000 more bytes: %s\n", arena_alloc(&a, 1000) ? "ok" : "NULL, arena full");
    a.used = 0;                                            // frees x and y together
    free(a.base);
    return 0;
}
```

It prints `x at 0, y at 16, used 36` and refuses 1,000 more bytes. Check: 10 bytes for x, rounded up to 16 for y, plus 20 gives 36. The next start would be 48, and 48 + 1,000 = 1,048 is over 1,024.

nginx gives every request such a pool and destroys it when the request is deleted. PostgreSQL has `palloc` with memory contexts that end with a query or transaction. Both can forget a single `free` without a lasting leak. A **pool** for blocks of one size, with a free list, is written in full in the exercise lesson.

> For system design: plan memory for the **peak**, not for the average. A cache node whose data shrinks from 5 GB to 3 GB may keep 5 GB of RSS. The Redis documentation says exactly this.

```real
Where: A C++ API server handles requests in 200 threads inside a container with a limit of 2 GB.
Problem: The live data was 400 MB, but RSS climbed to 1.9 GB after some days, and the container was killed. Blocks were allocated in one thread and freed in another, and glibc had created many arenas with holes.
Fix: Set `MALLOC_ARENA_MAX=2`, or run with jemalloc, and compare RSS over a week. Export the allocator's own numbers (allocated, resident) as metrics, so that fragmentation and leaks look different.
Problem: Latency at the 99th percentile was 40 ms, with an average of 2 ms. The slow requests were those that allocated and touched a fresh 64 MB buffer.
Fix: Keep one buffer per worker and reuse it. Allocate at start, not in the request.
```

@@lesson Memory bugs, and the tools that find them
C and C++ do not check memory use. A mistake can crash at once, crash an hour later in innocent code, give a wrong number, or do nothing until the next compiler version. So you need two skills: know the few types of bugs, and let tools find them.

| Bug | What happens inside | How it shows up |
|---|---|---|
| **Leak** | The last pointer to a block is lost | RSS grows for days, then the OOM killer |
| **Use after free** (dangling pointer) | The block was given to somebody else | Random values, crash in another place |
| **Double free** | The same block enters the free list twice | glibc often aborts. Otherwise two owners get one block |
| **Heap overflow** | The write hits the next chunk and its size field | Crash in a later `malloc` or `free` |
| **Stack overflow of an array** | Overwrites neighbours or the return address | `stack smashing detected`, or an attack |
| **Uninitialised read** | You get what was there before | Works in debug, fails in release |
| **Off by one** | `<=` instead of `<`, or no room for the zero byte | One byte wrong, often unseen |
| **Return of a local's address** | The frame is gone, the next call reuses it | The value changes after another call |
| **Iterator invalidation** | A container moved its data | Like use after free |

## See it move
Choose **Correct** first and press *Next line* until the end. Then try **Leak**, **Use after free**, **Double free** and **Return address of a local**. Before each click, say which box will change. In *Use after free*, wait for the line where `q` gets the same address as `p`. In *Return address of a local*, note that the warning belongs to the line `return &x`, while the damage comes later. *Reset* starts again.

```viz stackheap
```

The last program behaves differently in each compiler. Built with GCC 13, it crashed, because GCC returns a null pointer from such a function. Built with Clang 18, it printed 7 and looked correct. Both warned.

## Why a use after free is so confusing
```seq
Module A -> Allocator: malloc(16) for a user
Allocator --> Module A: block 0x5000
Module A -> Allocator: free(0x5000), but keeps a copy of p
Module B -> Allocator: malloc(16) for a price
Allocator --> Module B: block 0x5000 again
Module A -> Module B: p->id = 7 changes the price
note: Module B crashes. Its code is correct.
```

The thread cache works last in, first out, so the same block often returns with the very next `malloc` of that size. The error appears where the victim is, not where the bug is. That is why you should not hunt such bugs by reading the crash line only.

## AddressSanitizer, and reading its report
**AddressSanitizer** (ASan) is a compiler option. It keeps one **shadow** byte for every 8 bytes of memory, which says whether they may be used. The compiler adds a check before each load and store. Around each block lie forbidden zones, and freed blocks wait in quarantine instead of being reused at once.

This program has the bug:

```c
#include <stdio.h>
#include <stdlib.h>

typedef struct { int id; char name[12]; } User;

static void remove_user(User *u) { free(u); }

int main(void) {
    User *u = malloc(sizeof *u);
    if (!u) return 1;
    u->id = 7;
    remove_user(u);
    printf("%d\n", u->id);
    return 0;
}
```

Built with `gcc -g -fsanitize=address uaf.c`, it stops and prints this (shortened):

```
ERROR: AddressSanitizer: heap-use-after-free on address 0x502000000010
READ of size 4 at 0x502000000010 thread T0
    #0 in main uaf.c:13
0x502000000010 is located 0 bytes inside of 16-byte region
freed by thread T0 here:
    #0 in free
    #1 in remove_user uaf.c:6
    #2 in main uaf.c:12
previously allocated by thread T0 here:
    #0 in malloc
    #1 in main uaf.c:9
=>0x502000000000: fa fa[fd]fd fa fa fa fa
```

Read it line by line:

1. **Type of bug**, and whether it was a READ or a WRITE and of how many bytes. A write is more dangerous.
2. **Where it was used**: line 13.
3. **Where in the block**: 0 bytes inside a 16-byte block, so the field `id`. "0 bytes **after** a region" would mean an off-by-one.
4. **Who freed it**: line 6, called from line 12. This is usually the real bug.
5. **Who allocated it**: line 9.
6. **Shadow bytes**: `fd` is freed memory, `fa` the forbidden zone around heap blocks, `00` fully usable.

The shadow memory at the moment of the bad read, 8 bytes of program memory per cell:

```cells
Memory: zone before, block 0-7, block 8-15, zone after
While in use: fa, 00, 00, fa
After free: fa, *fd, *fd, fa
```

The check before `u->id` finds `fd` instead of `00` and stops the program.

Without ASan, the same program printed `-525413107` and ended with exit code 0. At run time nothing told anybody that something was wrong. In this tiny program GCC 13 can warn at compile time (`-Wall -O1`). Across several files it usually cannot.

## The other tools
| Tool | Finds | Cost | Where it runs |
|---|---|---|---|
| ASan with LeakSanitizer | Use after free, overflow, double free, leaks (Linux) | About 2 times slower | Linux, macOS, MSVC and Clang on Windows |
| UBSan (`-fsanitize=undefined`) | Signed overflow, bad shifts, null, misaligned access | Small | Linux, macOS, Windows with Clang and others. MinGW: only the trap form |
| TSan (`-fsanitize=thread`) | Data races | Roughly 5 to 15 times slower | Linux, macOS, 64-bit |
| MSan (Clang only) | Uninitialised reads | About 3 times slower | Linux, FreeBSD, NetBSD. All libraries must be built with it |
| Valgrind memcheck | Leaks, heap errors, uninitialised values, without a rebuild | 20 to 30 times slower | Linux and others, not Windows |
| `gcc -fanalyzer`, clang-tidy | Some of these without running | Compile time | Everywhere |

**On this MinGW** (GCC 15.2 from MSYS2), linking with `-fsanitize=address`, `undefined`, `thread` or `leak` fails with "cannot find -lasan" and so on, because the runtime libraries are not shipped. `-fsanitize=undefined -fsanitize-trap=undefined` works, since it needs no library: the program stops with an illegal instruction. The practical way on Windows is WSL, where all reports in this topic were made.

(Valgrind was not run here. Its row comes from its documentation.)

ASan and TSan cannot be combined. So CI runs the tests twice. Both see only code that is executed, so they are as good as your tests. **Fuzzing** (libFuzzer, AFL++) creates inputs automatically and looks for new code paths. Fuzzer plus ASan is the standard way to test parsers.

## A leak report
```c
#include <stdlib.h>
#include <string.h>

static char *copy_name(const char *s) {
    char *p = malloc(strlen(s) + 1);
    if (p) strcpy(p, s);
    return p;
}

int main(void) {
    char *n = copy_name("asha");
    n = copy_name("ben");
    free(n);
    return 0;
}
```

```
Direct leak of 5 byte(s) in 1 object(s) allocated from:
    #0 in malloc
    #1 in copy_name leak.c:5
    #2 in main leak.c:11
```

Five bytes are "asha" and the zero byte. **Direct** means that no pointer to the block is left. **Indirect** blocks are reachable only from a leaked block, so fix the direct ones first. A report with **only** indirect leaks means a cycle: in a test, two `shared_ptr` nodes that own each other gave exactly this. A list that grows forever but is still reachable is not reported. For the user it is the same problem, so you also need heap profiles over time.

## Iterator invalidation
```cpp
#include <cstdio>
#include <vector>
int main() {
    std::vector<int> v = {1, 2, 3, 4};
    int& first = v[0];
    v.push_back(5);                 // capacity was 4: moves to a new block
    std::printf("%d\n", first);     // reads the old block
}
```

The vector had room for 4. The fifth element moved everything to a new block, and `first` still points to the old one. ASan reports a heap use after free. Fix: keep the index instead of the reference, or call `reserve` before. In libstdc++, `-D_GLIBCXX_DEBUG` finds wrong use of iterators in test builds.

> Order of work for a crash that appears "at random": 1. run the tests with ASan and UBSan, 2. run them with TSan if there are threads, 3. only then read code.

```real
Where: A chat server in C++ with a list of connected sessions. A session is deleted when the socket closes.
Problem: About once a day a message went to the wrong user. A timer still held a raw pointer to a deleted session, and a new session had been created in the same block.
Fix: Timers hold a `std::weak_ptr` and ask `lock()` before use. A test that closes sockets at random moments runs with ASan in CI and found two more places.
Problem: The team saw the crash only in production and could not repeat it. Release builds had no debug information and no core dumps.
Fix: Build with `-O2 -g`, keep the symbol files for each release, and collect core dumps. In production, turn on GWP-ASan or a similar sampling tool, which some allocators such as tcmalloc contain. It checks only a few allocations, so it costs very little, but it needs many running instances to find a rare bug.
Story: The Chromium project says that around 70% of its high severity security bugs are memory unsafety problems, and that half of those are use-after-free bugs. | https://www.chromium.org/Home/chromium-security/memory-safety/
```

@@lesson Undefined behaviour, attacks and defences
The language standards leave some actions without any meaning: reading past an array, signed overflow, using a dead object, a data race. This is **undefined behaviour** (UB). It does not mean "a random value". The compiler may assume that it never happens. Up to C++23, the C++ standard then promises nothing about the *whole program run*, not even about the steps before. C23 is stricter: what was already visible outside before, such as text on a terminal, must still appear.

| Term | Meaning | Example |
|---|---|---|
| **Implementation-defined** | The compiler chooses and documents it | Size of `long` |
| **Unspecified** | One of several results, not documented | Order of evaluating arguments in `f(a(), b())` |
| **Undefined** | No promise at all | `INT_MAX + 1` |

Why does it exist? If signed numbers never overflow, a loop `for (int i = 0; i < n; i++)` can use a 64-bit counter and vector instructions. If pointers are valid, no check is needed. UB is where the speed of C comes from, and also its danger.

## The optimiser uses your promise against you
Both functions look defensive:

```c
int will_overflow(int x) { return x + 1 < x; }

struct Dev { int flags; };
int poll_dev(struct Dev *d) {
    int f = d->flags;
    if (!d) return -1;
    return f;
}
```

GCC 13 with `-O2` makes this:

```
will_overflow:
    xor eax, eax                  ; always return 0
    ret
poll_dev:
    mov eax, DWORD PTR [rdi]      ; no null check at all
    ret
```

The compiler reasons like this:

1. `x + 1 < x` can only be true after an overflow. Overflow is undefined, so it "cannot happen". The answer is always false.
2. `d->flags` was read before the test. Reading through null is undefined, so `d` is not null. The test is useless and is removed.

```flow
d->flags is read > d cannot be null > if (!d) is always false > the check is deleted
```

No warning appeared for these two functions with `-Wall -Wextra`. The correct test looks **before** the operation: `x == INT_MAX`, or `if (used > INT_MAX - want)`. GCC and Clang also have `__builtin_add_overflow(a, b, &result)`, and C23 has `ckd_add` in `<stdckdint.h>`.

## The same source, different results
```c
// The guard is itself undefined behaviour.
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>

int reserve(int used, int want) {
    if (want < 0) return -1;
    if (used + want < used) return -1;       // meant to catch overflow
    return used + want;
}

int main(int argc, char **argv) {
    int want = argc > 1 ? atoi(argv[1]) : INT_MAX;
    printf("%d\n", reserve(10, want));
    return 0;
}
```

| Build | Prints |
|---|---|
| Clang 18, `-O0` | -1 (the guard works) |
| Clang 18, `-O2` | -2147483639 (the guard is gone) |
| GCC 13, `-O0`, `-O1`, `-O2` | -2147483639 |
| GCC 13, `-O2 -fwrapv` | -1 |

The code did not change. A "stable" program can break when the compiler, a flag or a small nearby edit changes. The option `-fwrapv` gives signed overflow a defined meaning. UBSan prints `signed integer overflow: 2147483647 + 10 cannot be represented in type 'int'`. The Linux kernel does not rely on careful code alone: its Makefile sets `-fno-strict-overflow`, `-fno-delete-null-pointer-checks` and `-fno-strict-aliasing`.

Another one: a C++ function that promises an `int` but has a path without `return`. Since GCC 8, the compiler assumes that control never reaches that end. In a small test with GCC 13 `-O2`, the function printed its log line again and again until the test was stopped, because no `ret` instruction existed and execution ran into the next code. The only sign was the warning `-Wreturn-type`. Treat it as an error: `-Werror=return-type`.

## From bug to attack, as a concept
A buffer overflow writes past an array. On the stack, the saved return address lies a little further up.

```layers
Higher addresses | caller's frame
Return address | where ret will jump
Saved rbp | old frame pointer
Canary | random value, if the protection is on
char name[8] | the write starts here and moves up
```

If the input is longer than the array, the input decides what stands in the return address. Early attacks put machine code into the buffer and jumped to it. A read overflow is quieter: it sends memory with keys and passwords out, as Heartbleed did. A use after free gives similar power, if the attacker can fill the freed block with own data that the program then treats as an object with function pointers.

## The defences, and what each one stops
| Defence | How it works | Stops | Limit |
|---|---|---|---|
| **Stack canary** `-fstack-protector-strong` | A random value before the return address. Checked before `ret` | Linear stack overflow | Not reads, not the heap, not if the value leaks |
| **NX** (W^X, DEP) | Data pages are not executable | Code placed in a buffer | Reusing existing code pieces (ROP) |
| **ASLR** with PIE | Random addresses at every start | Knowing where to jump | One leaked pointer reveals the layout. `fork` copies the layout |
| **FORTIFY** `-D_FORTIFY_SOURCE=3` | `strcpy`, `memcpy` and others check sizes the compiler knows | Many simple overflows | Only known sizes, needs `-O1` or more |
| **RELRO** | Function address table becomes read-only | Overwriting table entries | Nothing else |
| **CFI**, Intel CET, ARM PAC | Indirect jumps may land only at marked places. A shadow stack protects returns | Many reuse attacks | Needs support of CPU, OS and libraries |
| **Sandbox** (seccomp, containers) | Fewer rights after a break-in | Damage | Not the bug itself |

The canary in real assembly: at the start, `mov rax, QWORD PTR fs:40` loads the value and stores it in the frame. At the end, it is compared, and `call __stack_chk_fail` runs if it changed. This program writes past `name`:

```c
#include <stdio.h>
#include <string.h>

int main(int argc, char **argv) {
    char name[8];
    const char *in = argc > 1 ? argv[1] : "12345678";
    strcpy(name, in);
    printf("%s\n", name);
    return 0;
}
```

Built with `-O0`: with 30 characters it printed `*** stack smashing detected ***: terminated` and ended with code 134 (128 + 6, SIGABRT). With exactly 8 characters it printed them and ended **normally**, although the zero byte was written outside the array. The canary on Linux starts with a zero byte, so nothing changed. The FORTIFY build stopped this case too: `*** buffer overflow detected ***`. ASan reports it with the line. So the defences limit the damage. They do not replace the fix.

Ubuntu's GCC enables the canary, PIE, CET and FORTIFY (with optimisation) by default. Do not switch them off for speed without measuring.

## Rules that prevent most UB
- Initialise every variable. Compile with `-Wall -Wextra` and treat warnings as errors in CI.
- Check sizes before arithmetic, and use unsigned or 64-bit types for sizes.
- In C++, own memory with containers and smart pointers, pass `std::span`.
- Run tests with UBSan and ASan on every change.
- The C++26 draft calls reading an uninitialised local variable "erroneous" instead of undefined: still a bug, but the compiler may no longer delete code because of it. Memory from `new` is not covered. (C++26 is not published: its first ISO approval vote failed in October 2026, and a second one is planned.) Up to C++23, and in C, it is normally undefined.

```real
Where: A game backend checks purchases: `if (coins - price < 0) reject();` with signed 32-bit numbers.
Problem: With a very negative price from a modified client, the subtraction overflowed. The optimised build did not reject, the debug build did, and the testers used the debug build.
Fix: Validate the input range first (price between 1 and 1,000,000). Then compare without arithmetic: `if (price > coins)`. Test the same build that you ship.
Problem: After a compiler upgrade, a function with a missing `return` ran into other code. The warning had been there for years, between 3,000 other warnings.
Fix: Bring the number of warnings to zero, then fail the build on new ones. During an upgrade, run all tests with UBSan first.
Story: In 2009 a change to the Linux tun driver read `tun->sk` before the test `if (!tun)`. GCC removed the test, and the harmless-looking line became a way to take over the kernel. | https://lwn.net/Articles/342330/
```

@@lesson C++ objects: constructors, RAII, copy and move
C++ adds one idea that changes daily work: an object can run code when it is born and when it dies, and the moment of death is **known**. A garbage collector frees memory at some time. A C++ destructor runs at the closing brace.

## Constructor and destructor
A **constructor** turns raw memory into a valid object. A **destructor** (`~Name`) runs at the end of its life and gives back what the object owns.

- Members are built in the order in which they are **declared** in the class, not in the order of the initialiser list. Then the body runs.
- Destruction is the exact reverse: body, members from last to first, then base classes.
- Local objects are destroyed in reverse order at the end of the block.
- If a constructor throws, the destructor of this object does not run. Members that were finished are destroyed.

## RAII
**Resource Acquisition Is Initialization** is an unhelpful name for a good rule: *tie each resource to an object, take it in the constructor, release it in the destructor.* Memory, files, locks, sockets and database transactions are all resources.

```cpp
// C++17. The destructor runs on every way out, including an exception.
#include <cstdio>
#include <memory>
#include <stdexcept>

struct FileCloser { void operator()(std::FILE* f) const { std::fclose(f); std::puts("  closed"); } };
using File = std::unique_ptr<std::FILE, FileCloser>;

void work(bool fail) {
    File f(std::fopen("raii_demo.txt", "w"));
    if (!f) throw std::runtime_error("no file");
    std::fputs("hello", f.get());
    if (fail) throw std::runtime_error("disk full");
    std::puts("  finished");
}

int main() {
    std::puts("normal:");
    work(false);
    std::puts("failing:");
    try { work(true); } catch (const std::exception& e) { std::printf("  caught: %s\n", e.what()); }
    std::printf("size of File: %zu\n", sizeof(File));
}
```

```
normal:
  finished
  closed
failing:
  closed
  caught: disk full
size of File: 8
```

```timeline
unit steps
Normal way: 0-1 open; 1-3 write; 3-4 finished; 4-5 destructor closes
Exception: 0-1 open; 1-2 write; 2-3! throw; 3-4 destructor closes; 4-5 catch runs
```

The file was closed on both ways out, and there is no `fclose` in `work`. The wrapper costs nothing: 8 bytes, the same as the raw pointer.

| Language | Release at a known time |
|---|---|
| C++ | Destructor, always, nothing to remember at the place of use |
| C | By hand, often with `goto cleanup` |
| Java | `try (var f = ...)`, must be written each time |
| Python | `with open(...) as f:`, must be written each time |
| Rust | `Drop`, the same idea as C++ |

## Copy and move, step by step
An object that owns a heap block consists of a small part (pointer, size) and the block. What should `b = a` do? Copying only the pointer is a **shallow copy**: two owners, and later a double free. This is exactly what the compiler generates for a raw pointer member.

- **Copy**: allocate a new block, copy the content. Both objects are independent. Cost O(n).
- **Move**: take the pointer and set the source to empty. Cost: a few assignments. Right when the source is no longer needed.

```graph
node a 0 0 box
node Block 0x5000 2 0 memory-stick
node b 0 1 box
node Block 0x6000 2 1 memory-stick
a -> Block 0x5000
b -> Block 0x6000
b -> Block 0x5000
start a: size 3, to 0x5000
start Block 0x5000: 1, 2, 3
start b: size 0, to null
step The object a owns a block with three numbers. The object b is empty. | *a | *Block 0x5000 | ~Block 0x6000
step Copy, b = a. First b gets a block of its own, because two owners of one block would free it twice. | +Block 0x6000 | Block 0x6000: ~empty, ~empty, ~empty | b: size 3, *to 0x6000
step Then all elements are copied. With a million elements, this takes time. | Block 0x6000: *1, *2, *3
step Now the same start, but with a move: b = std::move(a). | b: size 0, to null | Block 0x6000: - | ~Block 0x6000
step Only the address goes over to b. No element is copied. | b -> Block 0x5000 | b: size 3, *to 0x5000
step Then a is set to empty. So the block has one owner again, and it is freed once. | a: size 0, *to null
```

How does the compiler choose? By the kind of expression. An **lvalue** has a name and lives on (`a`). An **rvalue** is about to disappear (`a + b`, `make()`). A parameter of type `T&&`, an **rvalue reference**, accepts only rvalues. So `Buffer(Buffer&&)` is chosen for temporaries.

`std::move(a)` **moves nothing**. It is a cast that says "treat `a` as an rvalue". The move constructor does the work. Afterwards `a` is valid but with unspecified content for library types: you may assign to it or destroy it.

```cpp
// C++17. A class that owns memory: the rule of five by hand.
#include <algorithm>
#include <cstddef>
#include <cstdio>
#include <utility>

class Buffer {
    std::size_t n_ = 0;
    int* p_ = nullptr;
public:
    explicit Buffer(std::size_t n) : n_(n), p_(new int[n]{}) {}
    ~Buffer() { delete[] p_; }

    Buffer(const Buffer& o) : n_(o.n_), p_(new int[o.n_]) {       // copy: new block, same values
        std::copy(o.p_, o.p_ + n_, p_);
    }
    Buffer(Buffer&& o) noexcept                                    // move: take the pointer
        : n_(std::exchange(o.n_, 0)), p_(std::exchange(o.p_, nullptr)) {}

    Buffer& operator=(Buffer o) noexcept {                         // by value: copy or move happens here
        std::swap(n_, o.n_);
        std::swap(p_, o.p_);
        return *this;                                              // o destroys our old block
    }
    int& operator[](std::size_t i) { return p_[i]; }
    std::size_t size() const { return n_; }
    const int* data() const { return p_; }
};

int main() {
    Buffer a(3);
    a[0] = 42;
    const int* block = a.data();
    Buffer b = a;                       // copy
    Buffer c = std::move(a);            // move
    std::printf("b has its own block: %d\n", b.data() != block);
    std::printf("c took a's block:    %d\n", c.data() == block);
    std::printf("a is empty:          %d\n", a.size() == 0 && a.data() == nullptr);
    b = c;                              // copy, then swap
    b = Buffer(1);                      // built directly in the parameter, then swap
    std::printf("b has size %zu, c[0] = %d\n", b.size(), c[0]);
}
```

The output shows 1 for all three checks, then `b has size 1, c[0] = 42`. The assignment takes its parameter by value, so the copy or move happens at the call, and then two swaps. This **copy-and-swap** form handles `a = a` and does not damage the target if the allocation throws.

## Which function runs when
```cpp
// C++17. Which special member runs when?
#include <cstdio>
#include <utility>
#include <vector>

struct T {
    T()                      { std::puts("  construct"); }
    T(const T&)              { std::puts("  copy"); }
    T(T&&) noexcept          { std::puts("  move"); }
    T& operator=(const T&)   { std::puts("  copy assign"); return *this; }
    T& operator=(T&&) noexcept { std::puts("  move assign"); return *this; }
    ~T()                     { std::puts("  destroy"); }
};

T make()  { return T{}; }          // no copy, no move: guaranteed since C++17
T named() { T t; return t; }       // usually elided too (NRVO), but not guaranteed

int main() {
    std::puts("T a = make();");          T a = make();
    std::puts("T b = named();");         T b = named();
    std::puts("T c = a;");               T c = a;
    std::puts("T d = std::move(a);");    T d = std::move(a);
    std::puts("c = std::move(d);");      c = std::move(d);
    std::puts("end of main");
}
```

| Statement | Prints | Why |
|---|---|---|
| `T a = make();` | construct | Returning a temporary creates it directly in `a`. Guaranteed since C++17 |
| `T b = named();` | construct | The compiler built the local `t` directly in `b` (NRVO). Allowed, not guaranteed |
| `T c = a;` | copy | `a` has a name |
| `T d = std::move(a);` | move | The cast makes it an rvalue |
| `c = std::move(d);` | move assign | `c` exists already, so it is assignment |

This **copy elision** is why `return std::move(t);` is a mistake: it blocks NRVO and forces a move. Write `return t;`.

## Rule of 0, 3 and 5
Five special functions matter here: destructor, copy constructor, copy assignment, move constructor, move assignment. (The default constructor is the sixth.)

- **Rule of 3** (before C++11): if you write one of the first three, you need all three.
- **Rule of 5**: the same with the two move functions. If you declare a destructor or a copy function, the compiler does not generate moves, and "moves" silently become copies.
- **Rule of 0**: best. Give the class only members that manage themselves (`std::vector`, `std::string`, `std::unique_ptr`) and write none of the five. The C++ Core Guidelines state it as C.20: "If you can avoid defining default operations, do".

To forbid copies, as for a socket: `Socket(const Socket&) = delete;`.

## noexcept on moves is not decoration
When a `std::vector` grows, it transfers its elements to a new block. If a move threw in the middle, half of the elements would be gone from the old block. So the vector moves only if the move is marked `noexcept`, and copies otherwise. (A type that cannot be copied is moved anyway, without this safety.)

```cpp
// C++17. vector copies on growth when the move could throw.
#include <cstdio>
#include <vector>

template <bool Safe> struct Item {
    static inline int copies = 0, moves = 0;
    Item() = default;
    Item(const Item&) { copies++; }
    Item(Item&&) noexcept(Safe) { moves++; }
};

template <bool Safe> void test(const char* name) {
    std::vector<Item<Safe>> v;
    for (int i = 0; i < 1000; i++) v.emplace_back();
    std::printf("%-20s copies %d, moves %d\n", name, Item<Safe>::copies, Item<Safe>::moves);
}

int main() { test<false>("move may throw:"); test<true>("noexcept move:"); }
```

```
move may throw:      copies 1023, moves 0
noexcept move:       copies 0, moves 1023
```

1,023 is 1 + 2 + 4 + ... + 512, one transfer for each growth up to capacity 1,024. For elements with large buffers, one missing word turns a cheap growth into gigabytes of copying.

```real
Where: A trading service in C++ keeps messages in a `std::vector<Message>`. Each one owns about 2 KB of text on the heap.
Problem: After somebody added a destructor for logging, throughput fell by a third. The destructor had switched off the generated move functions, and each growth and each hand-over copied 2 KB per message.
Fix: Remove the destructor, or declare all five. A line `static_assert(std::is_nothrow_move_constructible_v<Message>);` makes the build fail if it happens again.
Problem: An early `return` in a 200-line function skipped `pthread_mutex_unlock`. The service stopped once a week, always with one lock held by nobody.
Fix: Use `std::lock_guard` for each lock. The Core Guidelines rule CP.20 says it: use RAII, never plain lock and unlock.
```

@@lesson Smart pointers, exceptions and who owns what
A raw pointer says where an object is, but not who must delete it. A **smart pointer** is a small class with a destructor that answers this. Ownership becomes a part of the type.

| Type | Meaning | Size (64-bit) | Choose it when |
|---|---|---|---|
| `std::unique_ptr<T>` | One owner. Can be moved, not copied | 8 bytes | Default for heap objects |
| `std::shared_ptr<T>` | Several owners. The last one deletes | 16 bytes plus control block | The end of life is really unclear, for example across threads |
| `std::weak_ptr<T>` | Looks at a shared object without owning it | 16 bytes | Caches, back pointers, timers |
| `T*` or `T&` | No ownership, just access | 8 bytes | Function parameters |

`std::make_unique<T>(args)` creates the object. A `unique_ptr` with the default deleter compiles to practically the same code as a raw pointer with a `delete` at each exit. So there is no performance reason for a naked `new`. Core Guidelines rule R.11: avoid calling `new` and `delete` explicitly.

## shared_ptr inside: the control block
A `shared_ptr` holds two pointers: to the object, and to a **control block** with two counters and the deleter.

```graph
node shared_ptr a 0 0
node shared_ptr b 0 2
node Control block 1 1 store
node Object 2 1 store
node weak_ptr w 1 2
shared_ptr a -> Object
shared_ptr a -> Control block: strong 2
shared_ptr b -> Control block
weak_ptr w --> Control block: weak 1
Control block -> Object: deletes
```

1. **Copy**: strong count + 1. The operation is atomic, because copies may live in different threads.
2. **Destroy**: strong count - 1. If it reaches 0, the object is destroyed at once.
3. **weak_ptr**: raises only the weak count. `lock()` tries to raise the strong count, but only if it is not 0. You get a `shared_ptr` or an empty one, never a dead object.
4. When both counts are 0, the control block is freed too.

What it costs, on the laptop with GCC 13:

```
shared_ptr(new int): 2 allocations
make_shared:         1 allocation
copy raw pointer 0.3 ns, copy shared_ptr 19 ns
```

19 ns for a copy and its destruction without any competition. If many cores copy the *same* pointer, its cache line travels between them and the cost grows many times. (False sharing and cache coherence have their own lessons in the CPU topic.) So pass `const T&` to a function that only uses the object, not a `shared_ptr` by value.

**make_shared trade-off**: one allocation holds control block and object, which is faster and close in memory. But the memory of the object can only be freed together with the block. One surviving `weak_ptr` keeps a dead 10 MB object's memory allocated. Its destructor did run, though.

**What is thread-safe?** The counters, yes. The object, no. And two threads that use *the same* `shared_ptr` variable, one of them writing, have a data race. Use a copy per thread or `std::atomic<std::shared_ptr<T>>` (C++20).

## Cycles: the leak that smart pointers cannot see
If A owns B and B owns A, both counts stay at 1 for ever.

```cpp
// C++17. Counts, sizes and a cycle.
#include <cstdio>
#include <memory>

struct Node {
    std::shared_ptr<Node> next;
    std::weak_ptr<Node> prev;          // change to shared_ptr and the nodes leak
    ~Node() { std::puts("  node destroyed"); }
};

int main() {
    std::printf("raw %zu, unique_ptr %zu, shared_ptr %zu\n",
                sizeof(int*), sizeof(std::unique_ptr<int>), sizeof(std::shared_ptr<int>));
    std::weak_ptr<Node> watch;
    {
        auto a = std::make_shared<Node>();
        auto b = std::make_shared<Node>();
        a->next = b;                   // strong
        b->prev = a;                   // weak
        watch = a;
        std::printf("a strong %ld, b strong %ld\n", a.use_count(), b.use_count());
        if (auto locked = watch.lock()) std::printf("lock() worked, count now %ld\n", locked.use_count());
    }
    std::printf("after the block: expired = %d\n", watch.expired());
}
```

```graph
node outside pointer 0 0
node Node a 1 0 store
node Node b 2 0 store
outside pointer --> Node a: gone
Node a -> Node b: next, strong
Node b --> Node a: prev, weak
```

With the `weak_ptr` as written, both nodes are destroyed and the watcher is expired. If `prev` is a `shared_ptr`, neither "node destroyed" line appears. Rule: ownership goes in one direction (parent to child), back pointers are weak. Python has the same problem with reference counts, and adds a cycle collector. C++ has none.

Two more traps: `shared_ptr<T> b(a.get());` creates a **second** control block, so the object is deleted twice. And inside a class, use `std::enable_shared_from_this` to get a `shared_ptr` to `this`.

## Exceptions: what happens after throw
```cpp
// C++17. Unwinding, and what an exception costs.
#include <chrono>
#include <cstdio>
#include <stdexcept>

struct Guard { const char* n; ~Guard() { std::printf("  ~%s\n", n); } };

void inner() { Guard g{"inner"}; throw std::runtime_error("boom"); }
void outer() { Guard g{"outer"}; inner(); std::puts("  never printed"); }

__attribute__((noinline)) int by_code(int i)  { return i < 0 ? -1 : 0; }
__attribute__((noinline)) int by_throw(int i) { if (i >= 0) throw i; return 0; }

int main() {
    try { outer(); } catch (const std::exception& e) { std::printf("  caught %s\n", e.what()); }

    using clk = std::chrono::steady_clock;
    volatile int sink = 0;
    const int n = 100000;
    auto t0 = clk::now();
    for (int i = 0; i < n; i++) sink = by_code(-1 - i);
    auto t1 = clk::now();
    for (int i = 0; i < n; i++) try { sink = by_throw(i); } catch (int e) { sink = e; }
    auto t2 = clk::now();
    auto ns = [&](auto d) { return std::chrono::duration<double, std::nano>(d).count() / n; };
    std::printf("error code %.1f ns, throw and catch %.0f ns (last %d)\n", ns(t1 - t0), ns(t2 - t1), sink);
}
```

```
  ~inner
  ~outer
  caught boom
```

1. `throw` allocates the exception object in a separate place.
2. The runtime walks up the stack **without** changing it, and looks in tables from the compiler for a matching `catch`. If there is none, it calls `std::terminate`, and the process aborts.
3. It walks again and runs the destructors of each frame. This is **stack unwinding**, and the reason why RAII is needed: a plain `free` after the throwing line never runs.
4. It jumps to the `catch` block.

The normal path has almost no cost, because the tables are only read when something is thrown. The throwing path is slow: 1 to 2 microseconds for one throw and catch on Linux and 3 microseconds with MinGW, against about 1 to 3 ns for a returned error code. So exceptions fit rare failures, not a normal "not found" inside a loop. For those, return `std::optional` or `std::expected` (C++23).

| Guarantee | Promise after an exception |
|---|---|
| **No-throw** | It never throws: destructors, `swap`, moves |
| **Strong** | Everything is as before the call: `vector::push_back` with copyable or `noexcept` types |
| **Basic** | No leak, object usable, content may differ |

`noexcept` means: if an exception tries to leave, terminate. Destructors are `noexcept` by default. A destructor that throws during unwinding ends the program. Never let an exception leave through C code or a thread function: the first is undefined or fatal, the second calls `std::terminate`.

> For system design: decide what a crash means. A process that terminates on an impossible state and is restarted by the platform is often safer than one that goes on with damaged data.

```real
Where: A video platform's upload service. A `Session` holds a `shared_ptr` to a `Connection`, and the connection stores a callback.
Problem: Memory grew by 2 GB per day. The callback had captured the `shared_ptr` of the session, so session and connection kept each other alive after the user left.
Fix: Capture a `std::weak_ptr` in the callback and call `lock()` in it. Count living sessions in a metric, and compare it with open sockets: both lines must move together.
Problem: A hot path passed `shared_ptr` by value through eight functions. The profiler showed 12% of the CPU in atomic increments of one configuration object.
Fix: Pass `const Config&` down the call chain, and hold one `shared_ptr` at the top while the request runs.
```

@@lesson Virtual functions, templates and lambdas in memory
C++ has two ways to say "the same call, different behaviour". **Virtual functions** decide while the program runs. **Templates** decide while it is compiled. This lesson shows what each one becomes in memory.

## The vtable
A class with a `virtual` function gets one table per class, the **vtable**, with the addresses of its virtual functions. Each object gets a hidden pointer to the table of its class, the **vptr**, usually as its first 8 bytes.

```cpp
// C++17. The hidden pointer, dispatch, slicing.
#include <cstdio>
#include <memory>

struct Plain  { long long id; };
struct Shape  { long long id = 1; virtual double area() const { return 0; } virtual ~Shape() = default; };
struct Square : Shape {
    double side = 3;
    double area() const override { return side * side; }
};

double by_value(Shape s)       { return s.area(); }   // copies only the Shape part
double by_ref(const Shape& s)  { return s.area(); }

int main() {
    std::printf("Plain %zu, Shape %zu, Square %zu bytes\n", sizeof(Plain), sizeof(Shape), sizeof(Square));
    Square q;
    std::printf("by value %.0f, by reference %.0f\n", by_value(q), by_ref(q));
    std::unique_ptr<Shape> p = std::make_unique<Square>();
    std::printf("through a base pointer %.0f\n", p->area());
}
```

```
Plain 8, Shape 16, Square 24 bytes
by value 0, by reference 9
through a base pointer 9
```

```graph
node Square object 0 0
node vtable of Square 1 0 store
node Square area() 2 0
node Shape object 0 1
node vtable of Shape 1 1 store
node Shape area() 2 1
Square object -> vtable of Square: vptr
vtable of Square -> Square area(): slot 0
Shape object -> vtable of Shape: vptr
vtable of Shape -> Shape area(): slot 0
```

A virtual call `s->area()` with GCC 13 at `-O2`:

```
mov  rax, QWORD PTR [rdi]     ; 1. load the vptr from the object
call [QWORD PTR [rax]]        ; 2. load slot 0 and call it
```

The caller does not know which function runs. The object decides.

## What a virtual call costs
Three possible costs: loading the object's vptr (a cache miss if the object is cold), loading the slot, and a jump whose target the CPU must predict. The largest cost is usually the one you do not see: the compiler cannot inline.

Measured per call, on a tiny function that adds 1:

```bars
Inlined: 0.4 ns
Virtual, always the same type: 1.8 ns
Virtual, two types in random order: 8.1 ns
```

Random types cause branch mispredictions. If the function itself takes 100 ns, none of this matters. `final` on a class or function lets the compiler call directly (**devirtualisation**).

## Three classic mistakes
- **Slicing.** `by_value(Shape s)` copies only the `Shape` part of a `Square`, with the vptr of `Shape`. The result above is 0 instead of 9. Pass polymorphic objects by reference or pointer.
- **No virtual destructor.** `delete base_pointer;` on a derived object is undefined if the base destructor is not virtual. Usually only the base part is destroyed, and members of the derived class leak. The rule (C.35): a base class destructor is public and virtual, or protected and non-virtual.
- **Virtual call in a constructor.** While `Shape`'s constructor runs, the vptr points to the table of `Shape`. The derived part does not exist yet, so the derived version is not called.

## Multiple inheritance
An object with two polymorphic bases contains both parts, each with its own vptr. Converting `Derived*` to the second base **changes the address**, and a small stub (thunk) in the table corrects `this`. With a common grandparent (the "diamond") you get two copies, unless you use `virtual` inheritance, which adds one more indirection. In practice: inherit from several pure interfaces if needed, and from at most one class with data.

## Templates: a separate function for each type
`largest<int>` and `largest<double>` are two functions. The compiler writes them when they are used (**instantiation**), so the body must be visible, and templates live in headers.

```cpp
// C++20. CRTP, a concept, constexpr.
#include <array>
#include <concepts>
#include <cstdio>
#include <string>

template <class Derived> struct Printable {          // CRTP: the base knows the derived type
    void print() const { std::printf("%s\n", static_cast<const Derived*>(this)->text().c_str()); }
};
struct User : Printable<User> { std::string text() const { return "user 7"; } };

template <class T> concept Number = std::integral<T> || std::floating_point<T>;
template <Number T> T largest(T a, T b) { return a > b ? a : b; }

constexpr std::array<int, 5> squares() {
    std::array<int, 5> r{};
    for (int i = 0; i < 5; i++) r[i] = i * i;
    return r;
}
constexpr auto table = squares();                    // computed by the compiler
static_assert(table[4] == 16);

int main() {
    User{}.print();
    std::printf("%d %.1f %d\n", largest(3, 9), largest(2.5, 1.0), table[3]);
    // largest(std::string("a"), std::string("b"));  // error: constraint not satisfied
}
```

| Technique | What it does |
|---|---|
| **CRTP** | The base is a template over the derived class and casts `this`. Like virtual, but resolved at compile time, no vptr, no common base type |
| **Concept** (C++20) | Names what a type must support. A wrong type gives one clear error: "no matching function", with "requires Number" |
| **constexpr** | May run in the compiler. A `constexpr` variable must. The table costs nothing at run time |
| **consteval** (C++20) | Must run in the compiler |
| **inline** | Today it means "the same definition may appear in several files", needed for functions in headers. The optimiser decides about real inlining by itself |

| | Virtual | Template |
|---|---|---|
| Decision | At run time | At compile time |
| Mixed types in one container | Yes | No, unless with `std::variant` |
| Inlining | Rare | Normal |
| Price | Indirect call, 8 bytes per object | Longer builds, larger program |
| Use in a system | Plugins, types from configuration | Hot loops, containers |

Java generics are different: one compiled version for all types, with type information removed. Java's JIT, though, can inline a virtual call when it has seen only one type at that place, and undo it later. A C++ compiler must decide before the program runs. It can do it when it sees the exact type, with `final`, with link-time optimisation, or by guessing a likely type from profile data or the class tree.

## Lambdas: an object with a call operator
A lambda is a small unnamed class. Its captures are the members.

```cpp
int limit = 10;
auto by_copy = [limit](int x) { return x < limit; };   // member int, 4 bytes
auto by_ref  = [&limit](int x) { return x < limit; };  // member pointer, 8 bytes
```

A call through `auto` or a template can be inlined, which is why `std::sort` with a lambda is usually faster than C's `qsort` with a function pointer. For 2 million random `int` values the laptop needed about 170 ms against 350 ms. `std::function` can store any callable, but adds an indirect call and, for larger captures, a heap allocation.

**Dangling captures** are the lambda version of a dangling pointer:

```cpp
#include <cstdio>
#include <functional>

std::function<int()> make_counter() {
    int n = 41;
    return [&n] { return ++n; };      // bug: n dies when the function returns
}

int main() {
    auto f = make_counter();
    std::printf("%d\n", f());
}
```

`n` dies when `make_counter` returns. ASan reports `stack-use-after-return` in the lambda. Clang 18, and GCC 13 without optimisation, gave **no warning** with `-Wall -Wextra`. Only at `-O2` did GCC say that `n` is used uninitialised. Capture by value: `[n]() mutable { return ++n; }`. Rule F.53 of the Core Guidelines: avoid capturing by reference in lambdas that will be used non-locally, including returned, stored on the heap, or passed to another thread. `[this]` is a reference as well: if the object can die first, capture a `weak_ptr`.

> For system design: polymorphism at run time belongs at the edges, where configuration or plugins choose. Inside the loop over a million rows, choose once outside and call a specialised loop. Analytical databases do exactly this, by working on batches of column values.

```real
Where: A game server updates 300,000 objects 30 times per second through `std::vector<Entity*>` and a virtual `update()`.
Problem: The update took 25 ms of the 33 ms budget. The objects were spread over the heap and types came in random order, so nearly each call missed the cache and the branch prediction.
Fix: Keep one vector of values per type and loop over each type separately. The virtual call moves outside the loop. Measure before and after with a profiler.
Problem: A plugin interface had no virtual destructor. Each reload of a plugin leaked its buffers, about 40 MB.
Fix: Add `virtual ~Plugin() = default;`. GCC warns with `-Wdelete-non-virtual-dtor`, which is part of `-Wall`. Both sides must be recompiled, because the table layout changes.
```

@@lesson The standard library inside: containers and their real cost
Complexity in big O tells you how the work grows. The memory layout tells you how long one step takes. For most sizes in a real program, the second one decides.

## Overview
| Container | Inside | Find | Insert | Choose it when |
|---|---|---|---|---|
| `vector` | One block: pointer to begin, end, end of capacity | O(n), sorted O(log n) | End O(1) amortised, middle O(n) | **Default** |
| `deque` | Table of pointers to fixed blocks | O(n) | Both ends O(1) | Queues |
| `list` | One heap node per element, two pointers | O(n) | O(1) at a known place | You need stable addresses and `splice`, as in an LRU |
| `map`, `set` | Red-black tree, one node per element | O(log n) | O(log n) | Sorted order, ranges, `lower_bound` |
| `unordered_map` | Bucket array, chains of nodes | O(1) average, O(n) worst | O(1) average | Lookup by key |
| `priority_queue` | Binary heap in a vector | Top O(1) | O(log n) | Schedulers, top k |
| `span`, `string_view` | Pointer and length, owns nothing | | | Parameters |

## vector: hit and miss
```cpp
// C++17, libstdc++
#include <cstdio>
#include <deque>
#include <list>
#include <map>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

int main() {
    std::vector<int> v;
    std::size_t cap = 0;
    std::printf("capacity:");
    for (int i = 0; i < 1000; i++) { v.push_back(i); if (v.capacity() != cap) std::printf(" %zu", cap = v.capacity()); }
    std::unordered_map<int, int> m;
    std::size_t b = m.bucket_count();
    std::printf("\nbuckets: %zu", b);
    for (int i = 0; i < 1000; i++) { m[i] = i; if (m.bucket_count() != b) std::printf(" %zu(at %zu)", b = m.bucket_count(), m.size()); }
    std::printf("\nsizeof: vector %zu string %zu list %zu deque %zu map %zu unordered_map %zu string_view %zu\n",
                sizeof(std::vector<int>), sizeof(std::string), sizeof(std::list<int>), sizeof(std::deque<int>),
                sizeof(std::map<int, int>), sizeof(m), sizeof(std::string_view));
    for (std::size_t n : {15, 16}) {
        std::string s(n, 'x');
        auto p = reinterpret_cast<const char*>(&s);
        std::printf("%zu chars: %s\n", n, s.data() >= p && s.data() < p + sizeof s ? "inside the object" : "on the heap");
    }
}
```

```
capacity: 1 2 4 8 16 32 64 128 256 512 1024
buckets: 1 13(at 1) 29(at 14) 59(at 30) 127(at 60) 257(at 128) 541(at 258) 1109(at 542)
sizeof: vector 24 string 32 list 24 deque 80 map 48 unordered_map 56 string_view 16
15 chars: inside the object
16 chars: on the heap
```

- **Hit** (`size < capacity`): `push_back` writes the element and raises the size.
- **Miss** (full): allocate a larger block (libstdc++ doubles, Microsoft's library uses 1.5), move or copy all elements, free the old block. **Every pointer, reference and iterator into the vector is now dangling.**

Because of doubling, n insertions cause fewer than 2n moves in total, so one costs O(1) on average. But a single one can take long: with 100 million elements it copies hundreds of megabytes. If you know the size, call `reserve(n)`. `clear()` keeps the capacity. `shrink_to_fit()` asks for it to be given back.

| Operation | What becomes invalid |
|---|---|
| `vector::push_back` with growth | Everything |
| `vector::push_back` without growth | Only `end()` |
| `vector::erase` | From the erased element to the end |
| `deque` push at an end | Iterators, but not references |
| `list`, `map` insert | Nothing |
| `list`, `map` erase | Only the erased element |
| `unordered_map` insert with rehash | Iterators, but not references and pointers |

Erasing in a loop: `it = v.erase(it);`, or since C++20 `std::erase_if(v, pred);`.

## string and its small buffer
A `std::string` in libstdc++ has 32 bytes: pointer, length, and 16 bytes that hold either a short text or the capacity. Up to 15 characters fit **inside** the object without any allocation. This is the **small string optimisation** (SSO). The 16th character costs a heap block. Copying or moving a short string copies those bytes, so a moved short string has a new address.

`std::string_view` is pointer plus length and never copies. It is right for parameters, and dangerous as a member or a return value:

```cpp
#include <cstdio>
#include <string>
#include <string_view>
std::string host() { return "a-long-host-name.example.internal"; }
int main() {
    std::string_view v = host();            // the string dies at the semicolon
    for (char c : v) std::putchar(c);
}
```

ASan reports `heap-use-after-free`. Second trap: a view has no zero byte at its end, so do not pass `v.data()` to a C function.

## unordered_map: hit, miss, rehash
Find a key:

1. Compute the hash. For `int`, libstdc++ uses the number itself.
2. Bucket = hash % number of buckets. libstdc++ uses prime numbers of buckets, as the output shows.
3. Go to the first node of this bucket and compare keys along the chain. **Hit**: found, usually after 1 or 2 nodes. **Miss**: the chain ends or the next node belongs to another bucket.
4. **Insert**: allocate a node. If elements / buckets would exceed `max_load_factor` (1.0), build a larger bucket array first and hang all nodes into it. This **rehash** is O(n) in one single insertion, a latency spike.

```graph
node bucket 0 0 0
node bucket 1 0 1
node bucket 2 0 2
node key 13 1 0
node key 26 2 0
node key 2 1 2
bucket 0 -> key 13
key 13 -> key 26
bucket 2 -> key 2
```

With 13 buckets, keys 13 and 26 collide: both give 0. If an attacker can choose keys that all collide, each operation becomes O(n). Python and many other languages use a hash with a secret random key for strings for this reason. The C++ library does not. Redis avoids the rehash spike by moving a few buckets with each operation.

The node design is forced by the standard, because references must stay valid. Flat tables (`absl::flat_hash_map`, `boost::unordered_flat_map`, `std::flat_map` in C++23 as sorted vectors) keep elements in arrays and are often faster, but move elements.

## map: find, insert, balance
Each node of a `map` holds the key and value, three pointers (left, right, parent) and a **colour**, red or black. With libstdc++ this is 40 bytes for two `int` values, plus the malloc header.

```tree
20 black
  10 black
  30 black
    25 red
    40 red
```

- **Find 25, a hit**: 25 > 20, go right. 25 < 30, go left. Found after 3 nodes.
- **Find 27, a miss**: 20, 30, 25, then right of 25 is empty. The key does not exist. A miss always walks to the bottom.
- **Insert 27**: it goes to that empty place as a **red** node. Its parent 25 is red too, which is forbidden. The parent's sibling 40 is also red, so **recolour**: 25 and 40 become black, 30 becomes red. 30's parent 20 is black, so it ends here.
- If the sibling were black or missing, a few pointers would be turned instead (**rotation**).

```tree
20 black
  10 black
  30 red
    25 black
      27 red (right)
    40 black
```

The two rules (no red node has a red child, every path down has the same number of black nodes) keep the longest path at most twice as long as the shortest. So the height is at most about 2 log₂ n. The nodes never move in memory, and that is why iterators stay valid.

## deque: a table of blocks
A `deque` in libstdc++ stores elements in blocks of 512 bytes, so 128 `int` values each, and keeps a table of pointers to the blocks.

```cells
Table: free, *block A, *block B, free
Block A: ..., 7, 8, 9
Block B: 10, 11, 12, ...
```

- **Index i**: add the position of the first element inside its block. The result divided by 128 gives the block, the remainder the place in it. Example: the first element is at place 125 and i = 5. 125 + 5 = 130, so block 1, place 2. That is two memory reads instead of one.
- **push_front, hit**: there is room before the first element. Write there. Nothing moves.
- **push_front, miss**: allocate a new block and put its address in the table. If the table is full, build a larger table. Only the pointers are copied, never the elements. So references stay valid, but iterators, which know the table, do not.

## priority_queue: a heap in a vector
The children of index i are at 2i + 1 and 2i + 2, and a parent is never smaller than its children. So the largest element is at index 0. Push 10 into 9, 7, 8, 3:

```cells
1. Append at index 4: 9, 7, 8, 3, *10
2. Parent is index 1, 7 is smaller, swap: 9, *10, 8, 3, 7
3. Parent is index 0, 9 is smaller, swap: *10, 9, 8, 3, 7
```

At most log₂ n swaps. `pop` moves the last element to the top and lets it sink towards the larger child. There are no pointers, so it is compact. You cannot change a priority inside it: push the new version and ignore the old one when it comes out. For the smallest first, use `std::greater<>`.

## Measured: the layout wins
```cpp
// C++17. Same work, different memory layout.
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <list>
#include <map>
#include <numeric>
#include <random>
#include <unordered_map>
#include <vector>

template <class F> double ns_each(std::size_t ops, F f) {
    double best = 1e18;
    for (int r = 0; r < 5; r++) {
        auto t = std::chrono::steady_clock::now();
        f();
        best = std::min(best, std::chrono::duration<double, std::nano>(std::chrono::steady_clock::now() - t).count() / double(ops));
    }
    return best;
}

int main() {
    const int n = 1000000;
    std::mt19937 rng(42);
    std::vector<int> keys(n);
    std::iota(keys.begin(), keys.end(), 0);
    std::shuffle(keys.begin(), keys.end(), rng);

    std::vector<int> v(keys);
    std::list<int> fresh(keys.begin(), keys.end());
    std::list<int> shuffled(fresh);
    shuffled.sort();                              // relinks the nodes, so the order no longer matches memory
    volatile long long sink = 0;
    auto sum = [&](const auto& c) { long long s = 0; for (int x : c) s += x; sink = s; };
    std::printf("sum, per element: vector %.2f ns, fresh list %.2f ns, shuffled list %.2f ns\n",
                ns_each(n, [&] { sum(v); }), ns_each(n, [&] { sum(fresh); }), ns_each(n, [&] { sum(shuffled); }));

    for (int size : {100, 10000, 1000000}) {
        std::map<int, int> tree;
        std::unordered_map<int, int> hash;
        std::vector<std::pair<int, int>> flat;
        for (int i = 0; i < size; i++) { int k = keys[i]; tree[k] = i; hash[k] = i; flat.push_back({k, i}); }
        std::sort(flat.begin(), flat.end());
        std::vector<int> ask(500000);
        for (auto& a : ask) a = keys[rng() % unsigned(size)];
        double t = ns_each(ask.size(), [&] { long long s = 0; for (int k : ask) s += tree.find(k)->second; sink = s; });
        double h = ns_each(ask.size(), [&] { long long s = 0; for (int k : ask) s += hash.find(k)->second; sink = s; });
        double f = ns_each(ask.size(), [&] { long long s = 0; for (int k : ask) s += std::lower_bound(flat.begin(), flat.end(), std::pair<int, int>{k, -1})->second; sink = s; });
        std::printf("%7d keys, find: map %.0f ns, unordered_map %.0f ns, sorted vector %.0f ns\n", size, t, h, f);
    }
}
```

Laptop, i5-1235U, GCC 13, `-O2`, best of 5. Sum over 1,000,000 `int`, time per element:

```bars
log
vector: 0.2 ns
list, nodes in memory order: 3 ns
list, nodes in random order: 110 ns
```

All three are O(n). The random list is about 500 times slower, because each step waits for main memory, and the next address is only known after the previous load. A list fresh after filling looks harmless. After weeks of insertions and deletions it looks like the third line.

Find a random key that exists, time per lookup:

| Keys | `map` | `unordered_map` | Sorted `vector` with `lower_bound` |
|---|---|---|---|
| 100 | 34 ns | 10 ns | 35 ns |
| 10,000 | 106 ns | 17 ns | 83 ns |
| 1,000,000 | 1,100 ns | 29 to 65 ns | 200 ns |

From 100 to 1,000,000 keys, log₂ n grows only 3 times (from about 7 to 20 steps), but the time of `map` grows 30 times. The steps became cache misses. The `int` keys with a trivial hash are the best case for `unordered_map`. With long string keys the distance is smaller.

## Smaller parts worth knowing
- `std::sort` is introsort in the common libraries: quicksort that changes to heapsort when it goes too deep, and to insertion sort for small parts. O(n log n) worst case, **not stable**. Use `std::stable_sort` to keep equal elements in order. The comparison must be a strict order: with `<=` instead of `<` the behaviour is undefined, and real programs crash in it.
- `map[key]` **inserts** a default value if the key is missing. For a test use `find`, or `contains` (C++20).
- `optional<T>`: a value or nothing. `variant<A, B>`: exactly one of several types, with a tag. `expected<T, E>` (C++23): a value or an error. All three store the value inside, without a heap allocation.
- **Ranges** (C++20): `v | std::views::filter(f) | std::views::take(10)` builds a view that computes elements when you ask. It refers to `v`, so `v` must live longer.
- `vector<bool>` stores bits, and `v[0]` is not a real `bool&`.

```real
Where: A pricing service keeps 5 million products in a `std::unordered_map` and answers in under 1 ms.
Problem: Every few hours one request took 700 ms. The map had reached its load factor and rehashed during that request, with a lock held.
Fix: Call `reserve(8'000'000)` at start. For data that is replaced every hour, build a new map in the background and swap a pointer to it.
Problem: A `string_view` key into a request buffer was stored in a long-living cache. After the request, the cache contained rubbish keys and never hit again.
Fix: Containers that outlive the request own their keys as `std::string`. Look up with a view without a copy by using a transparent hash and comparison (C++20).
```

@@lesson Threads in C++: the parts that are special here
What races, locks, condition variables and memory ordering are is explained in the topic on concurrency. Here is what C++ adds: the classes, the rules for object lifetime, and the penalty. In Java a data race gives strange values, but the JVM stays intact. In C and C++ a **data race is undefined behaviour**: two threads touch the same non-atomic object, at least one writes, and nothing orders them.

```cpp
#include <cstdio>
#include <thread>

int counter = 0;

int main() {
    auto work = [] { for (int i = 0; i < 100000; i++) counter++; };
    std::thread a(work), b(work);
    a.join();
    b.join();
    std::printf("%d\n", counter);
}
```

Expected 200,000. Three runs without optimisation printed 190884, 200000 and 161149. The second run is the dangerous one: the test passed. ThreadSanitizer finds the race even in a run with the right result:

```
WARNING: ThreadSanitizer: data race
  Read of size 4 at 0x55555555801c by thread T2:
    #0 operator() race.cpp:7
  Previous write of size 4 at 0x55555555801c by thread T1:
    #0 operator() race.cpp:7
  Location is global 'counter' of size 4
```

It names both accesses, both threads and the variable.

## Threads and their lifetime
| Class | At its destructor |
|---|---|
| `std::thread` | If you did neither `join()` nor `detach()`: `std::terminate`, the process dies |
| `std::jthread` (C++20) | Asks the thread to stop (`stop_token`) and joins. Use this one |

`detach()` is almost always wrong: the thread may use objects that `main` is already destroying. Arguments are **copied** into the thread. For a reference write `std::ref(x)`, and `x` must live long enough. An exception that leaves the thread function terminates the process.

## Lock wrappers
| Wrapper | Use |
|---|---|
| `lock_guard` | One mutex, until the end of the block |
| `scoped_lock` | Several mutexes at once without deadlock |
| `unique_lock` | Can be unlocked early. Needed for a condition variable |
| `shared_lock` with `shared_mutex` | Many readers |

Trap: `std::unique_lock<std::mutex>(m);` without a name does not lock anything. C++ reads it as the declaration of a new, empty lock called `m`. And `std::scoped_lock{m};` creates a temporary that unlocks at the semicolon. Always give the lock a name.

A `condition_variable` can wake up for no reason, so always wait with a condition: `cv.wait(lock, [&]{ return ready; })`.

## Atomics: publish with release, read with acquire
```cpp
// C++20. Publish data with release, read it with acquire.
#include <atomic>
#include <cstdio>
#include <string>
#include <thread>

std::string payload;                  // a normal, non-atomic object
std::atomic<bool> ready{false};

int main() {
    std::jthread consumer([] {
        while (!ready.load(std::memory_order_acquire)) std::this_thread::yield();
        std::printf("%s\n", payload.c_str());          // safe: sees the full write
    });
    std::jthread producer([] {
        payload = "order 42 is paid";                   // 1. write the data
        ready.store(true, std::memory_order_release);   // 2. publish it
    });
}
```

```seq
Producer -> Memory: write payload (plain)
Producer -> Memory: ready = true (release)
Consumer -> Memory: load ready (acquire)
Memory --> Consumer: true
note: Everything before the release is visible after this acquire
Consumer -> Memory: read payload, safe
```

| Order | Promise | Typical use |
|---|---|---|
| `relaxed` | The operation itself is atomic, nothing about other data | Counters for metrics |
| `release` (store), `acquire` (load) | What was written before the store is visible after the load that sees it | Handing over data |
| `seq_cst` | One global order of all such operations. **Default** | When in doubt |

On x86-64, an acquire load and a release store are normal `mov` instructions. The order still matters, because the **compiler** may reorder too. On ARM servers the CPU also reorders, so a wrong `relaxed` can work for years on x86 and fail after a move to ARM. `volatile` is **not** for threads: it gives neither atomicity nor order between threads. It is for hardware registers and signal flags. (In Java, `volatile` does mean what you need. The same word, another meaning.)

## False sharing and alignas
Two variables on one 64-byte cache line are one unit for the hardware. See the lesson on false sharing in the topic CPU, caches and memory. The C++ tool against it is `alignas(64)`:

```cpp
// C++20. Two threads, two counters: on one cache line, then on two.
#include <atomic>
#include <chrono>
#include <cstdio>
#include <thread>

struct Same  { std::atomic<long> a{0}, b{0}; };
struct Apart { alignas(64) std::atomic<long> a{0}; alignas(64) std::atomic<long> b{0}; };

template <class T> double run() {
    static T t;
    const int n = 20000000;
    auto start = std::chrono::steady_clock::now();
    {
        std::jthread x([&] { for (int i = 0; i < n; i++) t.a.fetch_add(1, std::memory_order_relaxed); });
        std::jthread y([&] { for (int i = 0; i < n; i++) t.b.fetch_add(1, std::memory_order_relaxed); });
    }
    return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
}

int main() {
    double same = run<Same>(), apart = run<Apart>();
    std::printf("sizes %zu and %zu bytes\nsame line %.0f ms, own lines %.0f ms, ratio %.1f\n",
                sizeof(Same), sizeof(Apart), same, apart, same / apart);
}
```

```
sizes 16 and 128 bytes
same line 640 ms, own lines 145 ms, ratio 4.4
```

`std::hardware_destructive_interference_size` in `<new>` names the value, but GCC warns that it can change with tuning flags, so many projects write 64. Apple's ARM processors use 128.

## A thread pool by hand
Starting a thread costs tens of microseconds. A pool keeps threads waiting for jobs.

```cpp
// C++20. A fixed thread pool with clean shutdown.
#include <condition_variable>
#include <cstdio>
#include <functional>
#include <future>
#include <memory>
#include <mutex>
#include <queue>
#include <stdexcept>
#include <thread>
#include <type_traits>
#include <utility>
#include <vector>

class ThreadPool {
    std::mutex m_;
    std::condition_variable cv_;
    std::queue<std::function<void()>> jobs_;
    bool stop_ = false;
    std::vector<std::jthread> workers_;            // last member: joined first on destruction

    void run() {
        for (;;) {
            std::function<void()> job;
            {
                std::unique_lock lock(m_);
                cv_.wait(lock, [this] { return stop_ || !jobs_.empty(); });
                if (jobs_.empty()) return;         // stopping, and nothing left to do
                job = std::move(jobs_.front());
                jobs_.pop();
            }                                      // unlock before running the job
            job();
        }
    }
public:
    explicit ThreadPool(unsigned n) {
        for (unsigned i = 0; i < n; i++) workers_.emplace_back([this] { run(); });
    }
    ~ThreadPool() {
        { std::lock_guard lock(m_); stop_ = true; }
        cv_.notify_all();
    }
    template <class F> auto submit(F f) {
        using R = std::invoke_result_t<F>;
        auto task = std::make_shared<std::packaged_task<R()>>(std::move(f));
        auto result = task->get_future();
        {
            std::lock_guard lock(m_);
            if (stop_) throw std::runtime_error("pool is stopping");
            jobs_.push([task] { (*task)(); });
        }
        cv_.notify_one();
        return result;
    }
};

int main() {
    ThreadPool pool(4);
    std::vector<std::future<int>> out;
    for (int i = 1; i <= 5; i++) out.push_back(pool.submit([i] { return i * i; }));
    auto bad = pool.submit([]() -> int { throw std::runtime_error("job failed"); });
    for (auto& f : out) std::printf("%d ", f.get());
    try { bad.get(); } catch (const std::exception& e) { std::printf("| %s\n", e.what()); }
}
```

```graph
node submit 0 0 user
node job queue 1 0 queue
node worker 1 2 0
node worker 2 2 1
node future 1 1 store
submit -> job queue: push, notify one
job queue -> worker 1: pop under the lock
job queue -> worker 2
worker 2 -> future: result or exception
```

It prints `1 4 9 16 25 | job failed`. Points an interviewer looks for:

- The job runs **outside** the lock, otherwise only one runs at a time.
- `wait` has a condition with `stop_`, so waiting workers can leave.
- The destructor sets `stop_` under the lock, wakes all, and then the `jthread` members join. `workers_` is the last member, so it is destroyed first, while the queue still exists.
- Exceptions travel through the `future` to the caller. Without `packaged_task`, one failing job would terminate the process.
- What is missing for production: a **limit** for the queue. Without it, overload becomes memory growth. The bounded queue in the exercise lesson adds this. Also, if starting a thread fails in the constructor, the threads already started wait forever, because nobody sets `stop_`.

How many threads? For pure computing, about the number of cores. Inside a container, `std::thread::hardware_concurrency()` often reports the cores the scheduler shows to the process, not the CPU quota. Make it a setting.

## Coroutines in outline
A C++20 **coroutine** is a function that can pause. Its local variables live in a **coroutine frame**, usually on the heap. `co_yield` and `co_await` save the position and return to the caller, and `resume()` continues.

```cpp
// C++20. The smallest useful coroutine: a generator.
#include <coroutine>
#include <cstdio>
#include <exception>
#include <utility>

class Numbers {
public:
    struct promise_type {
        int value = 0;
        Numbers get_return_object() { return Numbers(std::coroutine_handle<promise_type>::from_promise(*this)); }
        std::suspend_always initial_suspend() noexcept { return {}; }
        std::suspend_always final_suspend() noexcept { return {}; }
        std::suspend_always yield_value(int v) noexcept { value = v; return {}; }
        void return_void() noexcept {}
        void unhandled_exception() { std::terminate(); }
    };
    explicit Numbers(std::coroutine_handle<promise_type> h) : h_(h) {}
    Numbers(Numbers&& o) noexcept : h_(std::exchange(o.h_, {})) {}
    Numbers& operator=(Numbers&&) = delete;
    ~Numbers() { if (h_) h_.destroy(); }           // frees the coroutine frame
    bool next() { h_.resume(); return !h_.done(); }
    int value() const { return h_.promise().value; }
private:
    std::coroutine_handle<promise_type> h_;
};

Numbers count_to(int n) { for (int i = 1; i <= n; i++) co_yield i; }

int main() {
    Numbers n = count_to(3);
    while (n.next()) std::printf("%d ", n.value());
    std::puts("done");
}
```

It prints `1 2 3 done`. The language gives only the mechanism. Scheduler and network code come from a library such as Asio. Compared with threads: a frame of some hundred bytes instead of a stack, and a switch like a function call. The same warning as for lambdas: a reference parameter can dangle after the first pause.

```real
Where: A metrics library in a C++ web server counts requests per endpoint, with one atomic counter per thread in a plain array.
Problem: With 32 threads the server got slower than with 8. `perf c2c` showed one cache line fought over by all cores: 8 counters of 8 bytes shared each line.
Fix: `struct alignas(64) Slot { std::atomic<long> n; };`, one slot per thread, added up only when the metrics page is read.
Problem: The service aborted at each shutdown. A global object was destroyed while a detached thread was still writing to it.
Fix: No detached threads. The owner holds `jthread` objects, asks them to stop, and joins them before the data goes away.
```

@@lesson Systems programming: files, sockets, processes and signals
C is the language of the Linux system interface. A **system call** switches into the kernel, and its C wrapper returns -1 on failure and puts the reason into `errno`. Java, Python and Go make the same calls below their libraries. If you know the calls, `strace` output and many production errors become readable. The samples in this lesson need Linux. They were run on Ubuntu 24.04.

## File descriptors
A **file descriptor** is a small number: the index into a table that the kernel keeps for your process. 0, 1 and 2 are input, output and errors. Files, sockets, pipes, timers and epoll objects all use it.

```graph
node Process table 0 0
node Open file 1 0
node inode or socket 2 0 store
node Second process 0 1
Process table -> Open file: fd 3
Second process -> Open file: fd 3 after fork
Open file -> inode or socket: position, flags
```

`dup` and `fork` make two descriptors that share **one** open file, with one position. A descriptor that is never closed is a leak like memory, and ends with `EMFILE`, "too many open files". Always open with `O_CLOEXEC`, or a program that you start inherits your sockets.

## read and write do not do what you think
`read(fd, buf, 4096)` means "give me **up to** 4096 bytes".

| Result | Meaning | What to do |
|---|---|---|
| n > 0 | n bytes, maybe fewer than asked | Continue with what you have |
| 0 | End of file, or the peer closed the connection | Stop |
| -1, `EINTR` | A signal came first | Try again |
| -1, `EAGAIN` | Non-blocking and nothing there now | Wait with epoll |
| -1, other | A real error | Report, close |

`write` can also accept only a part, because a socket's send buffer is full. TCP is a stream of bytes without message borders: two `send` calls may arrive in one `read`, or one in three. So a protocol needs a length or a separator, and the reader needs a loop.

```c
// gnu17, Linux. Copy a file with correct read and write loops.
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <unistd.h>

static int write_all(int fd, const char *buf, size_t n) {
    while (n > 0) {
        ssize_t w = write(fd, buf, n);
        if (w < 0) {
            if (errno == EINTR) continue;     // a signal arrived, nothing was written: try again
            return -1;
        }
        buf += w;                             // partial write: move forward by what was accepted
        n -= (size_t)w;
    }
    return 0;
}

static int copy(int in, int out) {
    char buf[65536];
    for (;;) {
        ssize_t r = read(in, buf, sizeof buf);
        if (r == 0) return 0;                 // end of file, or the peer closed
        if (r < 0) {
            if (errno == EINTR) continue;
            return -1;
        }
        if (write_all(out, buf, (size_t)r) != 0) return -1;
    }
}

int main(int argc, char **argv) {
    if (argc != 3) { fprintf(stderr, "usage: copyfile FROM TO\n"); return 2; }
    int in = open(argv[1], O_RDONLY | O_CLOEXEC);
    if (in < 0) { perror(argv[1]); return 1; }
    int out = open(argv[2], O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0644);
    if (out < 0) { perror(argv[2]); close(in); return 1; }
    int failed = copy(in, out);
    if (failed) perror("copy");
    if (close(out) != 0) { perror("close"); failed = 1; }   // late write errors show up here
    close(in);
    return failed ? 1 : 0;
}
```

The result of `close` is checked for the output file, because some file systems report a failed write only there. `write` alone puts data into the page cache, not on the disk. For that you need `fsync`, see the topic on storage engines.

## mmap: a file as memory
`mmap` connects a file with an address range. Reading an address causes a page fault, and the kernel puts the right page of the page cache there. No copy into your buffer, no `read` calls.

```c
// gnu17, Linux. Count lines through a memory-mapped file.
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

int main(int argc, char **argv) {
    if (argc != 2) return 2;
    int fd = open(argv[1], O_RDONLY | O_CLOEXEC);
    struct stat st;
    if (fd < 0 || fstat(fd, &st) != 0) { perror(argv[1]); return 1; }
    if (st.st_size == 0) { puts("0 lines"); return 0; }      // mmap of length 0 fails
    size_t n = (size_t)st.st_size;
    char *p = mmap(NULL, n, PROT_READ, MAP_PRIVATE, fd, 0);
    if (p == MAP_FAILED) { perror("mmap"); return 1; }
    close(fd);                                                // the mapping stays valid
    size_t lines = 0;
    for (char *c = p, *end = p + n; (c = memchr(c, '\n', (size_t)(end - c))); c++) lines++;
    printf("%zu lines\n", lines);
    munmap(p, n);
    return 0;
}
```

| | `read` | `mmap` |
|---|---|---|
| Copy | Kernel to your buffer | None |
| Good for | Sequential reading, clear errors | Random access, sharing between processes |
| I/O error | Return value -1 | Signal SIGBUS in the middle of your code |
| Control | You decide when to wait | Any access may block the thread |

If another process shortens the file while you read it, you get SIGBUS as well.

## fork and exec
`fork` copies the process. The copy shares all memory pages until one side writes (**copy-on-write**). `exec` replaces the program in the process and keeps its number.

```c
// gnu17, Linux. What a shell does for "date +%Y".
#include <stdio.h>
#include <sys/wait.h>
#include <unistd.h>

int main(void) {
    pid_t pid = fork();
    if (pid < 0) { perror("fork"); return 1; }
    if (pid == 0) {                                   // child: fork returned 0
        execlp("date", "date", "+%Y", (char *)NULL);
        perror("exec");                               // only reached if exec failed
        _exit(127);
    }
    int status;
    if (waitpid(pid, &status, 0) < 0) { perror("waitpid"); return 1; }
    if (WIFEXITED(status)) printf("child exited with %d\n", WEXITSTATUS(status));
    else if (WIFSIGNALED(status)) printf("child killed by signal %d\n", WTERMSIG(status));
    return 0;
}
```

```
2026
child exited with 0
```

1. `fork` returns twice: 0 in the child, the child's number in the parent.
2. The child calls `exec`. If this returns, it failed.
3. The parent calls `waitpid` and gets the exit code. Without it, the child stays as a **zombie**: finished, but still in the table.

In a program with several threads, only the thread that called `fork` exists in the child. A lock held by another thread stays locked forever. So between `fork` and `exec` call only async-signal-safe functions, or use `posix_spawn`. Redis uses `fork` for snapshots: the child writes the old state, while copied pages cost the parent time and memory.

## Signals
A signal interrupts your program at any instruction. The handler may then run in the middle of `malloc`. Only a short list of functions is allowed there, and `printf` and `malloc` are not among them. So the handler sets a flag:

```c
// gnu17, Linux. Ask the program to stop; the handler only sets a flag.
#include <signal.h>
#include <stdio.h>
#include <unistd.h>

static volatile sig_atomic_t stopping;
static void on_term(int sig) { (void)sig; stopping = 1; }

int main(void) {
    struct sigaction sa = {0};
    sa.sa_handler = on_term;
    sigemptyset(&sa.sa_mask);
    sigaction(SIGTERM, &sa, NULL);
    alarm(5);                          // safety net for this demo
    if (fork() == 0) { sleep(1); kill(getppid(), SIGTERM); _exit(0); }
    while (!stopping) pause();         // a real server would block in epoll_wait
    puts("finishing open work, then exit");
    return 0;
}
```

This is what happens at each deployment: the orchestrator sends SIGTERM, waits (30 seconds in Kubernetes by default) and then sends SIGKILL, which cannot be caught. One small gap: a signal between the test of the flag and `pause()` is only noticed later. Real servers use `signalfd` or a pipe in the event loop, or `sigsuspend`. A write to a closed socket sends SIGPIPE, which kills the process by default. Servers ignore it or use `MSG_NOSIGNAL`.

## A small epoll server
One thread, many connections. How epoll and event loops work is in the topic on concurrency. This is the code behind the picture:

```c
// gnu17, Linux. One thread, many connections: sends back what it receives.
#define _GNU_SOURCE                       // for accept4
#include <errno.h>
#include <netinet/in.h>
#include <stdio.h>
#include <sys/epoll.h>
#include <sys/socket.h>
#include <unistd.h>

static int watch(int ep, int fd) {
    struct epoll_event ev = { .events = EPOLLIN, .data.fd = fd };
    return epoll_ctl(ep, EPOLL_CTL_ADD, fd, &ev);
}

int main(void) {
    int ls = socket(AF_INET, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    int on = 1;
    setsockopt(ls, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
    struct sockaddr_in addr = { .sin_family = AF_INET, .sin_port = htons(7007),
                                .sin_addr.s_addr = htonl(INADDR_LOOPBACK) };
    if (ls < 0 || bind(ls, (struct sockaddr *)&addr, sizeof addr) || listen(ls, 128)) { perror("listen"); return 1; }
    int ep = epoll_create1(EPOLL_CLOEXEC);
    if (ep < 0 || watch(ep, ls)) { perror("epoll"); return 1; }

    struct epoll_event ev[64];
    for (;;) {
        int n = epoll_wait(ep, ev, 64, -1);              // sleeps until something is ready
        if (n < 0) { if (errno == EINTR) continue; perror("epoll_wait"); return 1; }
        for (int i = 0; i < n; i++) {
            int fd = ev[i].data.fd;
            if (fd == ls) {                              // new connections
                int c;
                while ((c = accept4(ls, NULL, NULL, SOCK_NONBLOCK | SOCK_CLOEXEC)) >= 0)
                    if (watch(ep, c)) close(c);
                continue;
            }
            char buf[4096];
            ssize_t r = read(fd, buf, sizeof buf);
            if (r > 0) {
                ssize_t w = send(fd, buf, (size_t)r, MSG_NOSIGNAL);
                if (w != r) close(fd);                   // simplified, see below
            } else if (r == 0 || (errno != EAGAIN && errno != EINTR)) {
                close(fd);                               // also removes it from epoll
            }
        }
    }
}
```

```seq
Kernel -> Loop: epoll_wait returns: fd 4 and fd 9 are ready
Loop -> Kernel: accept4 on the listening socket fd 4
Loop -> Kernel: read fd 9
Kernel --> Loop: 5 bytes
Loop -> Kernel: send 5 bytes
Loop -> Kernel: epoll_wait, sleep again
```

A test with 200 open connections got 200 correct answers. What is simplified: if `send` accepts only a part, this server closes the connection. A real one keeps the rest in a buffer per connection, asks epoll for `EPOLLOUT`, and continues when there is room. It also limits this buffer. Otherwise a client that never reads fills your memory: this is **backpressure** at its lowest level.

```real
Where: A log collector in C accepts lines over TCP and writes them to files.
Problem: In the office network it worked. Over the internet, some lines were cut or glued together. The code expected one message per `read`.
Fix: Collect bytes in a buffer per connection and take out complete lines up to the newline. Test with a client that sends one byte at a time.
Problem: After two weeks the service refused connections with "Too many open files", although only 300 clients were connected. An error path returned without `close`.
Fix: Count the entries in `/proc/PID/fd` as a metric. In C++ wrap the descriptor in a small RAII class. Raise the limit only after the leak is fixed.
```

@@lesson Performance: what makes native code fast, measured
C and C++ are not fast because their operations are special. An addition is one instruction in Java's JIT code as well. They are fast because you decide where the data lies, when memory is allocated, and because the compiler has minutes to optimise instead of milliseconds. So most of the gain comes from data layout, and you can lose it again with a careless design.

All numbers here: i5-1235U laptop, Linux under WSL 2, GCC 13, `-O2`, other programs running. Read them as ratios.

```cpp
// C++17. Branches, layout and loop order, measured.
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <random>
#include <vector>

template <class F> double best_ms(F f) {
    double best = 1e18;
    for (int r = 0; r < 7; r++) {
        auto t = std::chrono::steady_clock::now();
        f();
        best = std::min(best, std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t).count());
    }
    return best;
}

struct Order { long id; double price; char note[48]; };    // 64 bytes

int main() {
    volatile double sink = 0;
    const std::size_t n = 4000000;
    std::mt19937 rng(7);
    std::vector<int> v(n);
    for (auto& x : v) x = int(rng() % 256);
    auto big = [&] { long s = 0; for (int x : v) if (x >= 128) { s += x; __asm__ volatile("" : "+r"(s)); } sink = double(s); };
    double random = best_ms(big);
    std::sort(v.begin(), v.end());
    double sorted = best_ms(big);
    std::printf("if on random data %.1f ms, on sorted data %.1f ms\n", random, sorted);

    std::vector<Order> rows(n, Order{1, 2.0, {}});
    std::vector<double> prices(n, 2.0);
    double aos = best_ms([&] { double s = 0; for (auto& o : rows) s += o.price; sink = s; });
    double soa = best_ms([&] { double s = 0; for (double p : prices) s += p; sink = s; });
    std::printf("sum of prices: 64-byte structs %.1f ms, plain array %.1f ms\n", aos, soa);

    const std::size_t d = 4096;
    std::vector<float> grid(d * d, 1.0f);
    double byrow = best_ms([&] { float s = 0; for (std::size_t r = 0; r < d; r++) for (std::size_t c = 0; c < d; c++) s += grid[r * d + c]; sink = double(s); });
    double bycol = best_ms([&] { float s = 0; for (std::size_t c = 0; c < d; c++) for (std::size_t r = 0; r < d; r++) s += grid[r * d + c]; sink = double(s); });
    std::printf("4096 x 4096 grid: by row %.0f ms, by column %.0f ms\n", byrow, bycol);
    std::printf("(check %d)\n", sink > 0);
}
```

## Branch prediction
The CPU starts the next instructions before it knows the result of an `if`. It guesses from history. A wrong guess throws away the started work, usually given as 15 to 20 cycles.

```bars
if (x >= 128) on random data: 20 ms
The same on sorted data: 1.5 ms
```

The program adds the same 4 million numbers in both cases. On random data about half of the elements pass the test, and the guess is wrong about every second time: 2 million misses in 18.5 ms, about 9 ns each. At 4 GHz this would be about 35 cycles, more than the usual figure. The difference between the two runs contains other effects too, and the laptop was busy and not at a fixed clock speed. So take the ratio (13 to 1) from this test, not the penalty. On sorted data the answer changes only once.

What you can do: replace the branch by arithmetic (`s += x * (x >= 128)`; the compiler often does this itself, and the sample had to prevent it), sort or group the data, and move rare cases out of the loop. `[[likely]]` in C++20 changes the code layout, not the predictor.

## Data layout
```bars
Sum of prices in 64-byte structs: 14 ms
Sum of prices in a plain array: 3 ms
```

Both add 4 million `double` values. With an **array of structs**, each cache line of 64 bytes brings one price and 56 bytes that nobody reads: 256 MB of traffic. With a **struct of arrays**, one line brings 8 prices: 32 MB. This is the same reason why analytical databases store columns.

Walking a 4096 × 4096 grid by row took 12 ms, by column about 225 ms, 18 times more. Why this happens inside the cache is explained in the topic CPU, caches and memory. In C the rule is simple: the **last** index should move fastest.

## Inlining and LTO
Inlining copies the body of a function into the caller. It saves the call, but its real value is that the optimiser now sees both together. Across `.c` files the compiler cannot do this, because it sees one file at a time. **Link-time optimisation** (`-flto`) postpones the work until linking. For `main` in one file, returning `add(1, 2) - 3`, and `add` in another (stack adjustment left out):

```
Without -flto                 With -flto
  mov  esi, 2                   xor eax, eax
  mov  edi, 1                   ret
  call add
  sub  eax, 3
  ret
```

**PGO** (profile-guided optimisation) goes one step further: build with `-fprofile-generate`, run a typical load, build again with `-fprofile-use`. The compiler then knows hot functions and likely branches. (No PGO gain was measured here.) Large programs such as browsers, compilers and CPython releases use both. The training load must look like production, or it optimises the wrong path.

## SIMD: one instruction, many values
A vector register of 256 bits holds 8 `int` or `float` values.

```cells
Register a: 1, 2, 3, 4, 5, 6, 7, 8
Register b: 10, 20, 30, 40, 50, 60, 70, 80
One vpaddd: 11, 22, 33, 44, 55, 66, 77, 88
```

The compiler does this alone for simple loops (`-O3`, in newer GCC also `-O2`). With `-O3 -march=x86-64-v3` it used 32-byte vectors for both functions here:

```c
#include <stdint.h>
uint32_t sum(const uint32_t *a, int n) { uint32_t s = 0; for (int i = 0; i < n; i++) s += a[i]; return s; }
float fsum(const float *a, int n) { float s = 0; for (int i = 0; i < n; i++) s += a[i]; return s; }
```

But for `fsum` it then added the 8 values one after the other with eight `vaddss`, because floating-point addition depends on the order and the compiler may not change your result. `-ffast-math` allows it, and also breaks NaN checks. What stops vectorisation: pointers that might overlap (use `restrict`), calls that are not inlined, early exits (GCC can handle some since version 14), and linked data. `-fopt-info-vec-missed` tells you why.

`-march=native` creates instructions of the build machine. On an older server the program dies with "illegal instruction". Choose a fixed level for your fleet.

## Zero-copy
Sending a file with `read` and `send` copies each byte from the page cache into your buffer and back into the kernel. `sendfile(socket, file, ...)` leaves out your process.

```flow
read + send: page cache > your buffer > socket buffer > network card
sendfile: page cache > network card
```

nginx uses it for static files (`sendfile on`, the default is off), and Kafka for sending stored log data to consumers. TLS normally breaks it, because the encryption happens in the process. If the kernel encrypts (kTLS), it can work again: nginx supports this since 1.21.4 with OpenSSL 3.0. Kafka does not, so it does not use `sendfile` with TLS. Inside a program, zero-copy means views (`span`, `string_view`) instead of new strings, with the lifetime danger you know by now.

## Finding the hot spot
Never optimise from a feeling. On Linux, the usual steps are:

```bash
perf stat ./app                    # cycles, instructions, cache and branch misses
perf record -g ./app               # samples the call stack, by default thousands of times a second
perf report                        # which functions
perf script | stackcollapse-perf.pl | flamegraph.pl > out.svg
```

(`perf` was not installed on the test machine, so no output is shown.) In a **flame graph**, each box is a function, its width is its share of samples, and the boxes above it are the functions it called. Look for wide boxes at the top. Left to right is alphabetical, not time. Compile with `-g -fno-omit-frame-pointer`, or the stacks are broken.

A CPU profile does not show waiting. If the service is slow and the CPU is idle, look at locks, disk and other services.

| Symptom in `perf stat` | Likely cause | First idea |
|---|---|---|
| Less than 1 instruction per cycle, many cache misses | Data spread in memory | Arrays instead of nodes |
| Many branch misses | Unpredictable conditions | Group data, remove branches |
| Much time in `malloc` or `free` | Allocation per item | Reuse, arena, `reserve` |
| Much time in the kernel | Many small system calls | Larger buffers, batching |

Traps in measurements: `-O0` builds, a compiler that removes the unused result, too short runs, laptops that change their clock speed.

```real
Where: An ad server must answer in 10 ms. It scores 2,000 candidates per request in C++.
Problem: The scoring took 6 ms. `perf` showed that a third of the time was `malloc`: each candidate created three short-lived strings and a vector.
Fix: One arena per request, `string_view` for the names, and one array per feature. The time fell to about 1.5 ms without changing the algorithm.
Problem: A build with `-march=native` from a new CI machine crashed on a tenth of the servers with SIGILL. These had an older processor.
Fix: Compile for a fixed level such as `x86-64-v2`. For the few hot functions, build several versions and choose at start (`target_clones` in GCC).
```

@@lesson C, C++ or Rust: choosing, calling from Python and Java, and who uses them
## The three native languages
| | C | C++ | Rust |
|---|---|---|---|
| Cleanup | By hand | Destructors (RAII) | Destructors, and the compiler checks ownership |
| Use after free | Possible | Possible | Compile error in safe code |
| Data race | Undefined | Undefined | Compile error in safe code |
| Out of bounds | Undefined | Undefined with `[]`, exception with `.at()` | Panic: a controlled stop |
| Generic code | Macros, `void *` | Templates | Generics with traits |
| Stable binary interface | Yes, the common language of all others | In practice per compiler | Only through `extern "C"` |
| Learning | Small language, hard to use safely | Very large language | Strict compiler, slow start |
| Typical place | Kernels, embedded, small libraries | Databases, browsers, games, trading | New network services, tools, new parts of kernels |

How does Rust do it? Each value has one owner. You may have many readers **or** one writer, never both, and no reference may live longer than the value. The compiler (borrow checker) proves it. So the program below does not compile, while the C++ version from the lesson on memory bugs compiles without a warning:

```rust
let mut v = vec![1, 2, 3, 4];
let first = &v[0];
v.push(5);              // error: v is borrowed by first
println!("{first}");
```

`unsafe` blocks allow a few extra actions, for example calling C or reading through a raw pointer. They do not turn off the borrow checker. Rust does not prevent leaks, deadlocks or logic errors. (The Rust sample was not compiled here.)

Is it worth it? Android wrote new code mainly in memory-safe languages. Google reports that memory safety problems fell from 76% of Android's vulnerabilities in 2019 to 24% in 2024, although most old code stayed. New code has the most bugs, so changing the language of **new** code already helps.

## Calling C from Python
A native library speaks the C ABI. **ctypes** loads it at run time:

```c
// C17. Built as a shared library and called from Python.
#include <stdint.h>

#ifdef _WIN32
#define API __declspec(dllexport)
#else
#define API
#endif

API int add(int a, int b) { return a + b; }
API int64_t sum(const int32_t *a, int64_t n) {
    int64_t s = 0;
    for (int64_t i = 0; i < n; i++) s += a[i];
    return s;
}
```

This is the Python side:

```python
import ctypes, sys, time
from array import array

lib = ctypes.CDLL(sys.argv[1])
lib.add.argtypes = [ctypes.c_int, ctypes.c_int]
lib.add.restype = ctypes.c_int
lib.sum.argtypes = [ctypes.POINTER(ctypes.c_int32), ctypes.c_int64]
lib.sum.restype = ctypes.c_int64            # forget this and the result is cut to a C int

def py_add(a, b):
    return a + b

def cost(f, n=300_000):
    t = time.perf_counter()
    for _ in range(n):
        f(1, 2)
    return (time.perf_counter() - t) / n * 1e9

print(f"Python function {cost(py_add):.0f} ns, C through ctypes {cost(lib.add):.0f} ns per call")

data = array("i", range(1_000_000))
view = (ctypes.c_int32 * len(data)).from_buffer(data)     # shares the memory, no copy
t = time.perf_counter(); a = sum(data); t_py = time.perf_counter() - t
t = time.perf_counter(); b = lib.sum(view, len(data)); t_c = time.perf_counter() - t
print(f"sum of 1,000,000 ints: Python {t_py*1e3:.2f} ms, one C call {t_c*1e3:.3f} ms, equal: {a == b}")
```

```
Python function 60 ns, C through ctypes 600 ns per call
sum of 1,000,000 ints: Python 15 ms, one C call 0.45 ms
```

```bars
log
Python adds two numbers: 60 ns
JNI or FFM call from Java: 25 ns
ctypes call from Python: 600 ns
C sums 1,000,000 values: 450,000 ns
Python sums 1,000,000 values: 15,000,000 ns
```

(Rounded from two runs with Python 3.12 on Linux. Python 3.14 on Windows gave about 1,000 ns per `ctypes` call.) The border is expensive: each call converts the arguments and the result. So a tiny C function called a million times makes the program **slower**, and one call with a million values makes it 30 times faster. This is the design of NumPy: few calls, large arrays.

| Way | Work | Call cost | Remember |
|---|---|---|---|
| `ctypes` | No compiler needed | High | Wrong `argtypes` or `restype` crash or cut values |
| C extension, pybind11, Cython | Build for each platform | Much lower | You must handle reference counts, or a tool does it |

`ctypes.CDLL` releases the GIL during the call, so other Python threads run. A crash in the library ends the whole Python process: no exception, no traceback.

## Calling C from Java
**JNI** is the old way: a `native` method in Java, and a C function with a generated name.

```c
#include <jni.h>

JNIEXPORT jint JNICALL Java_Fast_add(JNIEnv *env, jclass cls, jint a, jint b) {
    (void)env;
    (void)cls;
    return a + b;
}
```

The **Foreign Function and Memory API** (final since JDK 22) needs no C code:

```java
import java.lang.foreign.*;
import java.lang.invoke.MethodHandle;

public class Fast {
    static native int add(int a, int b);          // JNI: implemented in fastjni.c

    static final MethodHandle ADD;                // FFM: no C glue code needed
    static {
        System.load(System.getProperty("fast.jni"));
        Linker linker = Linker.nativeLinker();
        SymbolLookup lib = SymbolLookup.libraryLookup(System.getProperty("fast.lib"), Arena.global());
        ADD = linker.downcallHandle(lib.find("add").orElseThrow(),
            FunctionDescriptor.of(ValueLayout.JAVA_INT, ValueLayout.JAVA_INT, ValueLayout.JAVA_INT));
    }

    static int plain(int a, int b) { return a + b; }

    public static void main(String[] args) throws Throwable {
        final int n = 50_000_000;
        for (int round = 0; round < 3; round++) { // the first rounds warm up the JIT
            int x = 0;
            long t0 = System.nanoTime();
            for (int i = 0; i < n; i++) x = plain(x, i);
            long t1 = System.nanoTime();
            for (int i = 0; i < n; i++) x = add(x, i);
            long t2 = System.nanoTime();
            for (int i = 0; i < n; i++) x = (int) ADD.invokeExact(x, i);
            long t3 = System.nanoTime();
            System.out.printf("Java %.2f ns, JNI %.1f ns, FFM %.1f ns (%d)%n",
                (t1 - t0) / (double) n, (t2 - t1) / (double) n, (t3 - t2) / (double) n, x);
        }
    }
}
```

```
Java 0.68 ns, JNI 30.5 ns, FFM 24.2 ns
```

(JDK 25 on Windows, third round. In the three rounds JNI was between 22 and 31 ns, FFM between 19 and 25.) The thread must change its state, so that the garbage collector knows it is in native code. The collector moves objects, so C cannot keep a plain address of a Java array. You copy, pin it for a moment, or use memory outside the heap. Such memory is invisible in heap dumps and is counted by the container limit.

## Known systems, and what the language explains
| System | Language | What this explains |
|---|---|---|
| Redis | C | Commands run on one thread, so the data structures need no locks. Own strings with a length. jemalloc by default, because of fragmentation |
| nginx | C | A few worker processes with event loops. A memory pool per request. A crash kills one worker, and the master starts a new one |
| PostgreSQL | C | One process per connection, joined by shared memory. So connections are expensive and you need a pooler. `palloc` contexts instead of single frees. An extension in C runs inside the server and can crash it |
| CPython | C | Each object has a reference count, and the GIL protects it. Objects up to 512 bytes come from its own allocator, pymalloc |
| Linux | C, some Rust | Tables of function pointers as interfaces. No exceptions, no standard library |
| JVM (HotSpot) | C++ | The heap is not all of its memory: threads, compiled code and metadata come on top |
| Chrome, MySQL, ClickHouse, LLVM | C++ | Large code bases that need speed and abstraction |

## When to choose C or C++ in a system design
```flow
Is the limit really the CPU or memory? > Does a library or database already solve it? > Can one small part be native? > Only then a native service
```

**Good reasons**: hard latency limits, where a pause of a garbage collector is not allowed. Heavy computing on large arrays. Small devices. A library that many languages must call. Memory cost at large scale: if 1,000 servers become 400, that pays for engineers.

**Bad reasons**: "C++ is fast" for a service that waits for a database 95% of the time. If 10 ms of a request are 9.5 ms waiting and 0.5 ms code, making the code 10 times faster saves 0.45 ms, 4.5%.

The usual answer in an interview: the business service in Java, Go or Python, and the hot part in a native component that somebody maintains (database, cache, proxy, codec, model runtime). If you must write a native part, keep it small, isolate it in its own **process** when it handles data from outside, and consider Rust for new code.

```real
Where: A document platform in Python must create preview images from files that users upload.
Problem: The first version called a C library inside the web process. A broken file crashed the process, and all other requests on it failed.
Fix: Move the conversion to separate worker processes with a queue, a time limit, a memory limit and no network access. A crash now costs one job. A file that kills a worker twice is put aside.
Problem: A team rewrote a slow Python loop as a C function called per item. The program became slower than before.
Fix: Change the interface: pass the whole array once. The measured border cost of about 600 ns per call is paid once instead of a million times.
Story: Google's security team writes that memory safety issues were 76% of Android's vulnerabilities in 2019 and 24% in 2024 (projected to the full year), after new code moved to memory-safe languages. | https://security.googleblog.com/2024/09/eliminating-memory-safety-vulnerabilities-Android.html
```

@@lesson Production cases: from the symptom to the line of code
Six cases. The first two are public and verified. The other four are typical scenarios, reproduced with small programs.

## Case 1: Heartbleed, a missing comparison
OpenSSL 1.0.1 to 1.0.1f, fixed on 7 April 2014 (CVE-2014-0160). TLS has a "heartbeat" message: "here are n bytes, send them back". The message contains the text *and* the claimed length. The server copied the claimed length without comparing it with what had arrived.

```seq
Client -> Server: heartbeat, 5 bytes "hello", length says 5
Server --> Client: "hello"
Attacker -> Server: heartbeat, 1 byte, length says 65535
Server --> Attacker: 1 byte plus about 64 KB of its own heap
note: No crash, no log line. Repeat as often as you like
```

The leaked heap could contain passwords, session cookies and private keys. A harmless model of the mistake, where all data lies in one struct of our own:

```c
// C17. A small model of the Heartbleed mistake: trust the length inside the message.
#include <stdio.h>
#include <string.h>

static struct { unsigned char record[8]; char secret[24]; } mem = { {0}, "PRIVATE KEY: 4711" };

// message: 1 byte claimed length, then the payload
static int reply(const unsigned char *msg, size_t received, unsigned char *out, int checked) {
    if (received < 1) return -1;
    size_t claimed = msg[0];
    if (checked && claimed > received - 1) return -1;          // the fix: compare with what arrived
    memcpy(out, msg + 1, claimed);
    return (int)claimed;
}

int main(void) {
    const unsigned char *raw = (const unsigned char *)&mem;    // the whole struct is one valid object here
    unsigned char out[64] = {0};
    memcpy(mem.record, "\x18hi", 3);                           // claims 24 bytes, sends 2
    int n = reply(raw, 3, out, 0);
    printf("without the check, %d bytes: ", n);
    for (int i = 0; i < n; i++) putchar(out[i] ? out[i] : '.');
    printf("\nwith the check: %d\n", reply(raw, 3, out, 1));
    return 0;
}
```

```
without the check, 24 bytes: hi.....PRIVATE KEY: 4711
with the check: -1
```

The real fix has the same form: `if (1 + 2 + payload + 16 > s->s3->rrec.length) return 0;`. One type byte, two length bytes, the payload and at least 16 bytes of padding must fit into the received record.

**Lessons**: a length from outside is a claim, not a fact. A read overflow leaves no trace, so you must assume that keys are lost: replace certificates *and* keys, end all sessions. Tests with only correct messages cannot find it. A fuzzer with ASan can.

## Case 2: CrowdStrike, 19 July 2024
A security sensor for Windows, partly in the kernel, reads rules from content files that are updated far more often than the program. The code supplied **20** input values, but a definition said 21. As long as the rules used a wildcard for number 21, nobody read it. On that day a rule compared the 21st value. The interpreter read behind the end of the array of 20 pointers, got an invalid address and used it. In kernel mode this stops the whole machine. The file was released at 04:09 UTC and withdrawn at 05:27 UTC, but machines that had crashed needed repair by hand.

| What was missing (from the root cause analysis) | General rule |
|---|---|
| Runtime bounds check in the interpreter | Check the index where you use it |
| Compile-time check of the number of fields | `static_assert` that two definitions agree |
| Tests used a wildcard in the 21st field | Test each field with a real value |
| No staged rollout for this type of content | **Configuration is code**: canary first, then small groups |

## Case 3: a crash, investigated step by step
The service died with exit code 139. That is 128 + 11, signal SIGSEGV. A **core dump** is a copy of the process memory at that moment.

1. **Is there a core?** `ulimit -c` must not be 0. `/proc/sys/kernel/core_pattern` says where it goes. With systemd use `coredumpctl list`. In a container, the pattern of the *host* counts.
2. **Get the exact binary** with its debug information. A rebuilt one may not match. Compare the build ID with `file` or `readelf -n`.
3. **Open it**: `gdb ./crash core`. The small program for this walk-through:

```c
#include <stdio.h>
#include <stdlib.h>

typedef struct { int id; const char *city; } Customer;
typedef struct { int number; Customer *customer; } Order;

static Customer *find_customer(int id) {
    static Customer known = {1, "Pune"};
    return id == 1 ? &known : NULL;
}

static void print_label(const Order *o) {
    printf("order %d to %s\n", o->number, o->customer->city);
}

int main(void) {
    for (int i = 1; i <= 2; i++) {
        Order o = {100 + i, find_customer(i)};
        print_label(&o);
    }
    return 0;
}
```

The session (shortened) shows:

```
Program terminated with signal SIGSEGV, Segmentation fault.
#0  print_label (o=0x7fffffffd8f0) at crash.c:13
(gdb) bt
#0  print_label (o=0x7fffffffd8f0) at crash.c:13
#1  main () at crash.c:19
(gdb) print *o
$1 = {number = 102, customer = 0x0}
(gdb) print $_siginfo._sifields._sigfault.si_addr
$3 = (void *) 0x8
(gdb) x/i $pc
=> mov    0x8(%rax),%rdx
(gdb) info registers rax
rax            0x0
```

What to do with it:

- **Read it.** `bt` shows the path. `customer` is null. The faulting address is **8**, not 0: `city` is at offset 8 in `Customer`, after a 4-byte `id` and 4 bytes of padding. A small faulting address means "null pointer plus offset of a field".
- **Find the cause, not the line.** `find_customer` may return NULL for an unknown id, and `main` did not check. Fix it there.
- **Look at the neighbours**: `thread apply all bt` for the other threads. If the stack looks absurd, or the crash is inside `malloc`, the heap was damaged *earlier*. Then the core shows a victim. Go to ASan.

| Clue | Think of |
|---|---|
| Address below about 4,096 | Null plus field offset |
| Crash inside `malloc` or `free` | Earlier overflow or double free |
| Address looks like text, `0x6f6c6c6568` is "hello" | A string has overwritten a pointer |
| Exit code 134 | `abort`: assert, canary, glibc check, uncaught exception |
| Exit code 132 | Illegal instruction: wrong CPU level, or a UBSan trap |
| Exit code 137 | SIGKILL, often the memory limit. No core |

## Case 4: a slow leak
RSS grows by 40 MB a day and never falls. First find out which of three things it is:

```timeline
unit h
Cache filling up: 0-10 grows; 10-24 flat
Fragmentation: 0-6 grows; 6-24 grows less and less
Leak: 0-24! grows in a straight line with the traffic
```

- Compare RSS with the allocator's "allocated" number. If only RSS grows, it is fragmentation. If both grow, objects are kept.
- Send twice the traffic to one instance. A leak per request grows twice as fast.
- Run a replay of traffic under LeakSanitizer, or use the heap profiler of jemalloc or tcmalloc: take a profile after 1 hour and after 5, and look at the **difference**. The call stack that grew is your answer.
- LeakSanitizer reports nothing? Then the memory is still reachable: a map without eviction, or a `shared_ptr` cycle (which *is* reported when nothing else points to it).

Until the fix, a planned restart at night is an honest temporary measure, if somebody owns the ticket.

## Case 5: an ABI break
The library team adds a field in the middle of a public struct. Source code stays compatible, so nobody sees a problem. Only the shared library is replaced:

```c
struct Config {
    int timeout_ms;
#ifdef VERSION_2
    int retries;                 // new field in the middle
#endif
    int port;
};
int port_of(const struct Config *c);
```

The application was compiled with version 1 and writes `port` at offset 4. The new library reads `port` at offset 8:

```fields
timeout_ms:4, port = 8080:4
```

```fields
timeout_ms:4, retries (reads 8080):4, port (reads what lies behind):4
```

The test printed `app wrote 8080, library read 1101150720`. No error from compiler, linker or loader. Rules for a stable library: never change a public struct. Hide it behind a pointer that only the library creates (opaque pointer, in C++ "pimpl"). Add new functions instead of changing old ones, and raise the major version (soname) if you must break. C++ is harder still: adding a virtual function or a member changes the layout.

A large real example: GCC 5.1 introduced a new `std::string` and `std::list`, because C++11 forbids the old copy-on-write strings and requires lists to know their size. Both versions live in one library, and the new one has `__cxx11` in its symbol names. If you see `undefined reference` with `std::__cxx11::basic_string`, two parts were built with different settings of `_GLIBCXX_USE_CXX11_ABI`.

## Case 6: it broke with the new compiler
After an upgrade, a check for overflow does nothing, or a function without `return` runs into the next one. "The compiler has a bug" is the first thought and is almost always wrong.

1. Build with `-fsanitize=undefined,address` and run the tests. It usually ends here.
2. Compare `-O0` and `-O2`. If only one fails, suspect undefined behaviour.
3. Try `-fwrapv`, `-fno-strict-aliasing`, `-fno-delete-null-pointer-checks` one at a time. The one that "fixes" it names the type of bug.
4. Narrow it down: build half of the files with the old flags, then half of that.
5. Fix the code. Keep the flag only as a short bridge.

GCC's own porting guide for version 4.8 warns of this: loops with undefined behaviour can become endless loops, and its example is a signed multiplication that overflows.

```real
Where: A company runs a native payment terminal service on 3,000 devices in shops.
Problem: A configuration update with one more field crashed all devices at 9:00. They restarted, read the same file and crashed again, in a loop.
Fix: Validate the file in a separate step before it replaces the old one. Keep the last good version, and go back to it after two failed starts. Update 1% of the devices first and wait.
Problem: There was no core dump from any device, because the disk was read-only.
Fix: On a crash, a small helper process writes signal, address, build ID and stack to a reserved area, and sends it at the next start.
Story: Heartbleed allowed anybody to read up to 64 KB of server memory per request, as often as they wanted. The code was in the wild from 14 March 2012 to the fix on 7 April 2014, so about two years. | https://www.heartbleed.com/
```

@@lesson Interview exercises with full solutions
Write each one on paper first. Then compare. The code was compiled with GCC without warnings and run with AddressSanitizer and UBSan; the two with threads also with ThreadSanitizer.

Before you write, say these four things: who owns the memory, what happens with an empty input, what happens on failure, and the cost.

## memmove, linked list, bits
**memcpy or memmove?** `memcpy` requires that the areas do not overlap. `memmove` allows it. Copy "abcd" two places to the right inside one buffer, going forwards:

```cells
Start: a, b, c, d, e, f
Forwards, wrong: a, b, *a, *b, *a, *b
Backwards, right: a, b, *a, *b, *c, *d
```

Going forwards, `c` and `d` are overwritten before they are read. So: target before source, copy forwards. Target behind source, copy backwards.

**Reverse a list**: three pointers and four lines. Save `next` before you overwrite it.

**Bits**: `x & (x - 1)` removes the lowest set bit. Example: 12 is `1100`, 11 is `1011`, and the AND is `1000`. So a power of two becomes 0, and counting how often you can do it counts the bits.

```c
// C17. memmove, bit tricks and list reversal.
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static void *my_memmove(void *dst, const void *src, size_t n) {
    unsigned char *d = dst;
    const unsigned char *s = src;
    if ((uintptr_t)d < (uintptr_t)s) {
        for (size_t i = 0; i < n; i++) d[i] = s[i];          // forwards
    } else {
        for (size_t i = n; i > 0; i--) d[i - 1] = s[i - 1];  // backwards
    }
    return dst;
}

typedef struct Node { int val; struct Node *next; } Node;

static Node *reverse(Node *head) {
    Node *prev = NULL;
    while (head) {
        Node *next = head->next;   // 1. remember the rest
        head->next = prev;         // 2. turn the arrow around
        prev = head;               // 3. move both forward
        head = next;
    }
    return prev;
}

static int popcount(uint32_t x) { int n = 0; while (x) { x &= x - 1; n++; } return n; }
static int is_power_of_two(uint32_t x) { return x != 0 && (x & (x - 1)) == 0; }
static uint32_t set_bit(uint32_t x, int i)    { return x | (UINT32_C(1) << i); }
static uint32_t clear_bit(uint32_t x, int i)  { return x & ~(UINT32_C(1) << i); }
static uint32_t toggle_bit(uint32_t x, int i) { return x ^ (UINT32_C(1) << i); }
static uint32_t swap_bytes(uint32_t x) {
    return x >> 24 | (x >> 8 & 0xFF00) | (x << 8 & 0xFF0000) | x << 24;
}

int main(void) {
    char a[] = "abcdef", b[] = "abcdef";
    my_memmove(a + 2, a, 4);
    my_memmove(b, b + 2, 4);
    assert(strcmp(a, "ababcd") == 0 && strcmp(b, "cdefef") == 0);

    Node n3 = {3, NULL}, n2 = {2, &n3}, n1 = {1, &n2};
    for (Node *n = reverse(&n1); n; n = n->next) printf("%d ", n->val);
    assert(reverse(NULL) == NULL);

    assert(popcount(0xF0F0) == 8 && is_power_of_two(64) && !is_power_of_two(0) && !is_power_of_two(6));
    assert(set_bit(8, 0) == 9 && clear_bit(9, 3) == 1 && toggle_bit(1, 1) == 3);
    assert(swap_bytes(0x11223344) == 0x44332211);
    puts("ok");
    return 0;
}
```

**Follow-up questions**: Why compare as `uintptr_t`? Comparing pointers into different objects with `<` is undefined in C. Why `UINT32_C(1) << i`? `1 << 31` shifts into the sign bit of an `int`, which is undefined in C. How is a real `memcpy` faster? It copies 16 or 32 bytes per step with vector registers. Reversing costs O(n) time and O(1) memory; a recursive version needs O(n) stack.

## A fixed-size memory pool
The idea: a free block has no user data, so its own bytes can hold the pointer to the next free block. The free list costs no extra memory. Get and put are O(1).

```graph
node head 0 0
node block 0 1 0
node block 1 2 0
node block 2 3 0
node NULL 4 0
head -> block 0
block 0 -> block 1
block 1 -> block 2
block 2 -> NULL
```

```c
// C11. A fixed-size pool: free blocks hold the list that links them.
#include <assert.h>
#include <stdalign.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

typedef struct Free { struct Free *next; } Free;
typedef struct { unsigned char *mem; Free *head; size_t block, count; } Pool;

static int pool_init(Pool *p, size_t size, size_t count) {
    size_t al = alignof(max_align_t);
    if (size < sizeof(Free)) size = sizeof(Free);
    if (count == 0 || size > SIZE_MAX - al) return 0;           // the rounding must not wrap
    p->block = (size + al - 1) / al * al;                       // keep every block aligned
    if (p->block > SIZE_MAX / count) return 0;                  // block * count must not wrap
    p->count = count;
    p->head = NULL;
    p->mem = malloc(p->block * count);
    if (!p->mem) return 0;
    for (size_t i = count; i-- > 0;) {                          // link all blocks, first one on top
        Free *f = (Free *)(p->mem + i * p->block);
        f->next = p->head;
        p->head = f;
    }
    return 1;
}
static void *pool_get(Pool *p) {
    Free *f = p->head;
    if (f) p->head = f->next;        // hit: pop
    return f;                        // miss: NULL, the pool is empty
}
static void pool_put(Pool *p, void *block) {
    if (!block) return;
    size_t off = (size_t)((uintptr_t)block - (uintptr_t)p->mem);
    assert(off < p->block * p->count && off % p->block == 0);   // catches foreign pointers
    Free *f = block;
    f->next = p->head;
    p->head = f;
}
static void pool_destroy(Pool *p) { free(p->mem); p->mem = NULL; p->head = NULL; }

int main(void) {
    Pool p;
    if (!pool_init(&p, 24, 2)) return 1;
    void *a = pool_get(&p), *b = pool_get(&p);
    printf("block %zu, distance %td, third: %s\n", p.block, (char *)b - (char *)a, pool_get(&p) ? "ok" : "NULL");
    pool_put(&p, a);
    printf("reused: %d\n", pool_get(&p) == a);
    pool_destroy(&p);
    return 0;
}
```

It prints `block 32, distance 32, third: NULL`, then `reused: 1`. A request of 24 bytes becomes 32, because each block must be aligned to 16.

**Follow-ups**: *Empty pool?* Return NULL, or allocate another big chunk and link its blocks. *Threads?* One lock, or one pool per thread, as tcache does. A lock-free list has the ABA problem. *Double put?* Not detected here. A debug build can fill free blocks with a pattern and check it. *When not?* If sizes vary widely.

To turn this into `my_malloc`, add three things: a header with the size in front of each block, splitting of large free blocks, and joining of free neighbours in `free`. The lesson on the heap shows how glibc does it.

## shared_ptr
```cpp
// C++17. shared_ptr with a separate control block. No weak_ptr, no custom deleter.
#include <atomic>
#include <cassert>
#include <cstdio>
#include <thread>
#include <utility>

template <class T> class Shared {
    T* p_ = nullptr;
    std::atomic<long>* n_ = nullptr;
    void drop() {
        // acq_rel: our writes are visible to whoever deletes, and we see theirs
        if (n_ && n_->fetch_sub(1, std::memory_order_acq_rel) == 1) { delete p_; delete n_; }
    }
public:
    Shared() = default;
    explicit Shared(T* p) try : p_(p), n_(p ? new std::atomic<long>(1) : nullptr) {} catch (...) { delete p; }
    Shared(const Shared& o) noexcept : p_(o.p_), n_(o.n_) { if (n_) n_->fetch_add(1, std::memory_order_relaxed); }
    Shared(Shared&& o) noexcept : p_(std::exchange(o.p_, nullptr)), n_(std::exchange(o.n_, nullptr)) {}
    Shared& operator=(Shared o) noexcept { std::swap(p_, o.p_); std::swap(n_, o.n_); return *this; }
    ~Shared() { drop(); }
    T& operator*() const { return *p_; }
    T* operator->() const { return p_; }
    explicit operator bool() const { return p_ != nullptr; }
    long use_count() const { return n_ ? n_->load(std::memory_order_relaxed) : 0; }
};

struct Probe { static inline int alive = 0; Probe() { alive++; } ~Probe() { alive--; } };

int main() {
    {
        Shared<Probe> a(new Probe), b = a, c = std::move(a);
        assert(!a && b.use_count() == 2);
        b = b;                                             // self-assignment is safe
        std::thread t([b] { for (int i = 0; i < 100000; i++) { Shared<Probe> x = b; } });
        for (int i = 0; i < 100000; i++) { Shared<Probe> x = c; }
        t.join();
        assert(b.use_count() == 2 && Probe::alive == 1);
    }
    assert(Probe::alive == 0);
    std::puts("ok");
}
```

**Points to say aloud**
- The counter lives on the heap, because all owners must see the same one. A `static` member would be shared by all objects of the type.
- Increment can be `relaxed`: you already hold a reference, so the object cannot die. The decrement must be `acq_rel`: the thread that deletes must see all writes that other threads made before they let go.
- Assignment by value handles self-assignment and exceptions.
- If the counter cannot be allocated, the constructor deletes `p`. Otherwise it would leak.
- Missing: `weak_ptr` (needs a second counter), custom deleter, conversion from derived to base.

## A string class
```cpp
// C++17. A small string class.
#include <cassert>
#include <cstdio>
#include <cstring>
#include <utility>

class String {
    std::size_t len_ = 0;
    char* s_;
public:
    String(const char* s = "") : len_(std::strlen(s)), s_(new char[len_ + 1]) { std::memcpy(s_, s, len_ + 1); }
    String(const String& o) : len_(o.len_), s_(new char[o.len_ + 1]) { std::memcpy(s_, o.c_str(), len_ + 1); }
    String(String&& o) noexcept : len_(std::exchange(o.len_, 0)), s_(std::exchange(o.s_, nullptr)) {}
    String& operator=(String o) noexcept { std::swap(len_, o.len_); std::swap(s_, o.s_); return *this; }
    ~String() { delete[] s_; }

    std::size_t size() const { return len_; }
    const char* c_str() const { return s_ ? s_ : ""; }     // a moved-from String is empty
    friend String operator+(const String& a, const String& b) {
        String r;
        char* p = new char[a.len_ + b.len_ + 1];
        std::memcpy(p, a.c_str(), a.len_);
        std::memcpy(p + a.len_, b.c_str(), b.len_ + 1);
        delete[] r.s_;
        r.s_ = p;
        r.len_ = a.len_ + b.len_;
        return r;
    }
};

int main() {
    String a("inter"), b("view");
    String c = a + b;
    String d = c;                 // copy
    a = std::move(c);             // move: c is empty now
    String e = c;                 // copying a moved-from String must work too
    assert(e.size() == 0 && std::strcmp(e.c_str(), "") == 0);
    c = c + d;                    // still usable
    assert(std::strcmp(a.c_str(), "interview") == 0 && a.size() == 9);
    assert(std::strcmp(c.c_str(), "interview") == 0 && d.c_str() != c.c_str());
    std::puts("ok");
}
```

**Follow-ups**: *Why `len + 1`?* The zero byte. *Why is a moved-from string special?* Its pointer is null, so `c_str()` returns an empty literal. The copy constructor must read through `c_str()` as well. With `o.s_` it would read through null. *How would you add SSO?* Keep a small array in the object, and let the pointer point to it for short texts. Then a move of a short string must copy the bytes, and the pointer must be set to the new object's own buffer. That second part is the usual bug.

## LRU cache
A cache with a fixed size removes the entry that was not used for the longest time. Both operations in O(1): the hash map finds the node, the list keeps the order.

```graph
node map key 1 0 0
node map key 2 0 1
node newest 1 0
node oldest 2 1
map key 1 -> newest: iterator
map key 2 -> oldest: iterator
newest -> oldest
```

```cpp
// C++17. LRU cache: a list for the order, a hash map to find the node.
#include <cassert>
#include <cstdio>
#include <list>
#include <optional>
#include <string>
#include <unordered_map>
#include <utility>

template <class K, class V> class Lru {
    std::size_t cap_;
    std::list<std::pair<K, V>> items_;                                     // front = newest
    std::unordered_map<K, typename std::list<std::pair<K, V>>::iterator> at_;
public:
    explicit Lru(std::size_t cap) : cap_(cap) {}
    Lru(const Lru&) = delete;             // a copied map would point into the other list
    Lru& operator=(const Lru&) = delete;
    std::optional<V> get(const K& k) {
        auto it = at_.find(k);
        if (it == at_.end()) return std::nullopt;                          // miss
        items_.splice(items_.begin(), items_, it->second);                 // hit: relink, no allocation
        return it->second->second;
    }
    void put(const K& k, V v) {
        if (cap_ == 0) return;
        if (auto it = at_.find(k); it != at_.end()) {
            it->second->second = std::move(v);
            items_.splice(items_.begin(), items_, it->second);
            return;
        }
        if (items_.size() == cap_) { at_.erase(items_.back().first); items_.pop_back(); }
        items_.emplace_front(k, std::move(v));
        at_[k] = items_.begin();
    }
};

int main() {
    Lru<int, std::string> c(2);
    c.put(1, "a"); c.put(2, "b");
    assert(c.get(1) == "a");      // 1 is now the newest
    c.put(3, "c");                // evicts 2
    assert(!c.get(2) && c.get(1) == "a" && c.get(3) == "c");
    c.put(1, "z");
    assert(c.get(1) == "z");
    std::puts("ok");
}
```

This is one of the few places where `std::list` is right: iterators stay valid when nodes move, and `splice` only changes pointers. Copying the cache is forbidden: the generated copy would hold iterators into the *other* object's list. **Follow-ups**: *Thread-safe?* `get` changes the order, so it needs an exclusive lock, not a reader lock. For more throughput, split into shards by hash. *Expiry?* Store a time in the entry and check it at `get`. The mechanisms of eviction are compared in the caching topic.

## Thread-safe bounded queue
```cpp
// C++20. Bounded queue: blocks when full, blocks when empty, can be closed.
#include <cassert>
#include <condition_variable>
#include <cstdio>
#include <mutex>
#include <optional>
#include <queue>
#include <thread>

template <class T> class BoundedQueue {
    std::mutex m_;
    std::condition_variable not_empty_, not_full_;
    std::queue<T> q_;
    const std::size_t cap_;
    bool closed_ = false;
public:
    explicit BoundedQueue(std::size_t cap) : cap_(cap) {}
    bool push(T v) {
        std::unique_lock lock(m_);
        not_full_.wait(lock, [&] { return closed_ || q_.size() < cap_; });
        if (closed_) return false;
        q_.push(std::move(v));
        lock.unlock();
        not_empty_.notify_one();
        return true;
    }
    std::optional<T> pop() {
        std::unique_lock lock(m_);
        not_empty_.wait(lock, [&] { return closed_ || !q_.empty(); });
        if (q_.empty()) return std::nullopt;       // closed and drained
        T v = std::move(q_.front());
        q_.pop();
        lock.unlock();
        not_full_.notify_one();
        return v;
    }
    void close() {
        { std::lock_guard lock(m_); closed_ = true; }
        not_empty_.notify_all();
        not_full_.notify_all();
    }
};

int main() {
    BoundedQueue<int> q(4);
    long long sums[2] = {};
    {
        std::jthread c1([&] { while (auto v = q.pop()) sums[0] += *v; });
        std::jthread c2([&] { while (auto v = q.pop()) sums[1] += *v; });
        for (int i = 1; i <= 10000; i++) q.push(i);
        q.close();
    }
    assert(sums[0] + sums[1] == 50005000);
    assert(!q.push(1));
    std::puts("ok");
}
```

Check of the result: 1 + 2 + ... + 10,000 = 10,000 × 10,001 / 2 = 50,005,000.

**Follow-ups**: *Why two condition variables?* With one, a `notify_one` could wake a producer when a consumer was needed, and all sleep. *Why unlock before notify?* The woken thread would otherwise wake up and wait for the lock at once. Both ways are correct. *Why `optional`?* The consumer must be able to tell "closed" from a value. *Why bounded?* When consumers are slower, the producer has to wait instead of filling the memory.

## Mistakes that cost points
| Mistake | Say instead |
|---|---|
| `malloc` without a check | "I return NULL to the caller if it fails" |
| `delete` for `new[]` | "Array form, array delete. Or better `std::vector`" |
| Copy constructor forgotten | "The class owns memory, so I need the rule of five" |
| `if` before `cv.wait` | "A loop or a predicate, because of spurious wake-ups" |
| `mid = (lo + hi) / 2` | `lo + (hi - lo) / 2`, because the sum can overflow |

```real
Where: A message broker written in C++ creates and deletes 2 million small message headers per second.
Problem: The profile showed 18% of the CPU in `malloc` and `free`, because headers were created in one thread and freed in another. This misses the thread cache.
Fix: A pool of fixed 128-byte headers per producer. Consumers return blocks in batches of 64 through a queue. The share fell to about 2%.
Problem: After the change, ASan no longer found use-after-free errors in headers, because the pool never gives memory back to `malloc`.
Fix: A build option replaces the pool with plain `malloc` in tests. Or mark free blocks with `ASAN_POISON_MEMORY_REGION`.
```

@@lesson Mock interview: C and C++ for a system designer
Answer aloud before you read. The interviewer takes one word from your answer and goes one level deeper.

## Chain 1: a crash in production
**Our C++ service dies about once a day with exit code 139. What do you do first?**
139 is 128 plus signal 11, a segmentation fault. I check whether we have a core dump and the debug symbols of exactly this build. Then `bt` in gdb shows the stack and the line.

**The crash is inside `malloc`. Is glibc broken?**
Very unlikely. `malloc` found damaged lists. Something wrote past a block or used it after `free`, perhaps minutes earlier. The core shows the victim, not the cause.

**So how do you find the cause?**
I run the tests and a replay of traffic with AddressSanitizer. It stops at the first bad access and shows three stacks: use, free, allocation. If that finds nothing and there are threads, I run ThreadSanitizer.

**We cannot reproduce it outside production.**
Then I turn on a sampling tool such as GWP-ASan on many instances. The overhead is small, because it checks only a few allocations. Or I run one canary with the ASan build and little traffic. I also look at what changed on the day it started.

A weak answer: "I add null checks around the line where it crashed."

## Chain 2: memory that never falls
**RSS is 5 GB after a peak, although we deleted most of the data. A leak?**
Not necessarily. The allocator returns pages only when a whole page is free, and part of its memory only from the end of the heap. If objects are spread, each page holds one survivor.

**How do you tell the difference?**
I compare the allocator's allocated bytes with RSS. If allocated fell and RSS did not, it is fragmentation. If allocated grows with traffic, it is a leak.

**It is fragmentation. What now?**
First, plan memory for the peak. Then try jemalloc, limit the number of arenas, and give data with the same lifetime its own arena, which is freed as one piece.

**Would Java solve this?**
A compacting collector moves objects together, so this type of fragmentation goes away. I pay with extra heap space and pauses. C++ cannot move objects behind my back, because pointers are real addresses.

A weak answer: "I restart it every night," as the final solution.

## Chain 3: ownership
**When do you use `shared_ptr`?**
When I cannot say who finishes last, for example a buffer that several threads send. Otherwise `unique_ptr` for the owner and references for the users.

**What does copying one cost?**
An atomic increment, and an atomic decrement later. About 20 ns for the pair on a laptop without competition. It becomes much more if many cores share the same counter, because the cache line moves between them.

**Is `shared_ptr` thread-safe?**
The counters are. The object is not. And one `shared_ptr` variable written by one thread and read by another is a data race.

**Can memory still leak?**
Yes, with a cycle. A parent owns the child, the child must hold a `weak_ptr` to the parent.

A weak answer: "I use `shared_ptr` everywhere, then nothing can go wrong."

## Chain 4: vector or list?
**You insert often in the middle of 1,000 elements. Which container?**
I would start with `vector`. Moving 500 small elements is one `memmove` of a few kilobytes, which takes well under a microsecond.

**But the list inserts in O(1).**
Only when I already have the position. Finding it means walking through nodes, and each may be a cache miss. In a test with a million elements, walking a shuffled list was about 500 times slower per element than a vector.

**When is `list` right?**
When I need stable iterators and move nodes between places, as in an LRU cache together with a hash map.

**Your `unordered_map` has a spike of 700 ms. Why?**
A rehash: it built a new bucket array and linked all nodes again in one insertion. I call `reserve`, or build the new table in the background.

A weak answer: "The list, because O(1) is better than O(n)."

## Chain 5: undefined behaviour
**What does `INT_MAX + 1` give?**
In C and C++, nothing defined. The machine would wrap, but the compiler may assume that it never happens and remove code that depends on it.

**Show me where this hurts.**
A guard such as `if (a + b < a)`. The compiler reduces it to `b < 0`, and the overflow check is gone. I write `if (b > INT_MAX - a)` for non-negative values, or use `__builtin_add_overflow`.

**Why doesn't the language define it?**
It allows faster loops, and older machines behaved differently. `-fwrapv` defines it for one build. Java defines it, Rust panics in debug builds and wraps in release builds by default.

**Can I trust a program with one harmless case of it?**
Only until the next compiler or flag. I treat UBSan messages as errors.

A weak answer: "It becomes negative, I tried it."

## Chain 6: the design decision
**Our recommendation service in Python is too slow. Should we rewrite it in C++?**
I measure first. If 90% of the time is waiting for the database, C++ changes nothing. If it is CPU, I look for the hot function.

**It is CPU: scoring takes 80% of the time.**
Then I move the scoring into a native library or use an existing one such as NumPy, and pass whole arrays. One call per item would be slower, because the border costs hundreds of nanoseconds. With 80% native and 20 times faster, the total falls to 0.2 + 0.04, about a quarter.

**The library parses files from users. Any worry?**
Yes. A bug there can crash the process or let somebody in. I run it in a separate sandboxed process with limits, fuzz it, and I would consider Rust for new code.

**And if we need 5 ms at the 99.9th percentile?**
Then a native service makes sense: no collector pauses, memory allocated at start, one arena per request, and data in arrays. I would also check how much the network and the kernel add, since 5 ms leaves little room for a second hop.

A weak answer: "C++ is the fastest language, so yes."

@@lesson Coding round: implement it in C and C++
In C and C++ the interviewer watches one thing above all: who owns the memory, also when something fails in the middle. The lesson "Interview exercises with full solutions" has `memmove`, a pool, `shared_ptr`, a string, an LRU cache and a blocking queue. Here are the harder ones that follow.

## The tasks
Try each one for 30 minutes. Then compare.

```problems
cpp-vector | vector with the strong exception guarantee | - | Hard core | Raw memory plus construct and destroy. Build the new block completely, then swap it in. Move only if the move cannot throw. | Why must push_back(v[0]) work while the vector grows?
cpp-unique | unique_ptr with a deleter, and a function wrapper | - | Hard core | unique_ptr: no copy, move with exchange. The wrapper hides the type behind a virtual call: type erasure. | How does std::function avoid the heap for small lambdas?
c-atoi | atoi with overflow checks | - | Medium core | Check against the limit before you multiply. After the overflow it is too late. | What does strtol do that atoi cannot?
c-malloc | malloc with a free list and joining | - | Hard core | A header with size and state in front of each block. First fit, split, and join with both neighbours on free. | How do you find the left neighbour in O(1)?
cpp-spsc | Lock-free ring buffer for one producer and one consumer | - | Hard core | Each index has one writer. Release after writing the data, acquire before reading it. | What changes with two producers?
cpp-split | Split a string without copying | - | Medium | string_view into the original text. The caller must keep that text alive. | How do you forbid a call with a temporary?
c-hashmap | Generic hash map in C | - | Hard | Open addressing, keys and values as bytes, hash and compare as function pointers. Deleted slots need a mark or a shift back. | Which pointers become invalid when the table grows?
```

## A vector that survives exceptions
`new T[n]` would call n constructors for elements that do not exist yet. So the memory is raw, and the objects are built one by one.

```cpp
#include <cassert>
#include <cstdio>
#include <memory>
#include <stdexcept>
#include <string>
#include <type_traits>
#include <utility>

template <class T>
class Vec {
    T* data_ = nullptr;
    std::size_t size_ = 0, cap_ = 0;
    using Alloc = std::allocator<T>;

public:
    Vec() = default;
    Vec(const Vec& o) {
        if (o.size_ == 0) return;
        data_ = Alloc{}.allocate(o.size_);
        try { std::uninitialized_copy(o.data_, o.data_ + o.size_, data_); }     // cleans up its own elements
        catch (...) { Alloc{}.deallocate(data_, o.size_); throw; }
        size_ = cap_ = o.size_;
    }
    Vec(Vec&& o) noexcept
        : data_(std::exchange(o.data_, nullptr)), size_(std::exchange(o.size_, 0)), cap_(std::exchange(o.cap_, 0)) {}
    Vec& operator=(Vec o) noexcept { swap(o); return *this; }                   // copy or move, then swap
    ~Vec() {
        std::destroy(data_, data_ + size_);
        if (data_) Alloc{}.deallocate(data_, cap_);
    }
    void swap(Vec& o) noexcept { std::swap(data_, o.data_); std::swap(size_, o.size_); std::swap(cap_, o.cap_); }

    template <class... A>
    T& emplace_back(A&&... args) {
        if (size_ < cap_) {
            T* p = std::construct_at(data_ + size_, std::forward<A>(args)...);
            ++size_;                                                            // only after success
            return *p;
        }
        std::size_t cap = cap_ ? cap_ * 2 : 4;
        T* fresh = Alloc{}.allocate(cap);
        T* added = nullptr;
        try {
            added = std::construct_at(fresh + size_, std::forward<A>(args)...); // first: args may point into data_
            if constexpr (std::is_nothrow_move_constructible_v<T> || !std::is_copy_constructible_v<T>)
                std::uninitialized_move(data_, data_ + size_, fresh);
            else
                std::uninitialized_copy(data_, data_ + size_, fresh);           // the old block stays complete
        } catch (...) {
            if (added) std::destroy_at(added);
            Alloc{}.deallocate(fresh, cap);
            throw;                                                              // *this is unchanged
        }
        std::destroy(data_, data_ + size_);
        if (data_) Alloc{}.deallocate(data_, cap_);
        data_ = fresh; cap_ = cap; ++size_;
        return *added;
    }
    void push_back(const T& v) { emplace_back(v); }
    void push_back(T&& v) { emplace_back(std::move(v)); }
    T& operator[](std::size_t i) { return data_[i]; }
    std::size_t size() const { return size_; }
};

struct Bomb {                                   // throws at the copy that we choose
    static inline int alive = 0, until = 1000;
    int id;
    explicit Bomb(int i) : id(i) { ++alive; }
    Bomb(const Bomb& o) : id(o.id) { if (--until == 0) throw std::runtime_error("copy failed"); ++alive; }
    ~Bomb() { --alive; }
};

int main() {
    Vec<std::string> v;
    v.push_back("a long text that does not fit into the object itself");
    for (int i = 0; i < 4; ++i) v.push_back(v[0]);          // an element of itself, also while growing
    assert(v.size() == 5 && v[4] == v[0]);
    Vec<std::string> copy = v, moved = std::move(v);
    assert(copy.size() == 5 && moved.size() == 5 && v.size() == 0);

    {
        Vec<Bomb> b;
        for (int i = 0; i < 4; ++i) b.emplace_back(i);
        Bomb::until = 3;                                    // the third copy while growing fails
        try { b.emplace_back(4); } catch (const std::exception& e) { std::printf("%s: ", e.what()); }
        std::printf("size %zu, last %d, alive %d\n", b.size(), b[3].id, Bomb::alive);
    }
    std::printf("alive at the end: %d\n", Bomb::alive);
}
```

```
copy failed: size 4, last 3, alive 4
alive at the end: 0
```

**Points to say aloud**
- **Strong guarantee**: the push works, or nothing has changed. So all work that can fail happens in the new block.
- The new element is built **before** the old ones are moved. `v.push_back(v[0])` would otherwise copy from an object that is already empty.
- Doubling gives O(1) per push on average. Growing by a fixed number gives O(n²) for n pushes.

## unique_ptr and a function wrapper
```cpp
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <type_traits>
#include <utility>

template <class T, class D = std::default_delete<T>>
class Unique {
    T* p_ = nullptr;
    [[no_unique_address]] D del_{};                          // an empty deleter costs no bytes
public:
    explicit Unique(T* p = nullptr, D d = {}) noexcept : p_(p), del_(std::move(d)) {}
    Unique(const Unique&) = delete;
    Unique& operator=(const Unique&) = delete;
    Unique(Unique&& o) noexcept : p_(o.release()), del_(std::move(o.del_)) {}
    Unique& operator=(Unique&& o) noexcept {
        if (this != &o) { reset(o.release()); del_ = std::move(o.del_); }
        return *this;
    }
    ~Unique() { if (p_) del_(p_); }
    T* release() noexcept { return std::exchange(p_, nullptr); }
    void reset(T* p = nullptr) noexcept { T* old = std::exchange(p_, p); if (old) del_(old); }   // store first
    T* get() const noexcept { return p_; }
    T& operator*() const { return *p_; }
    T* operator->() const noexcept { return p_; }
    explicit operator bool() const noexcept { return p_ != nullptr; }
};

template <class> class Fn;                                   // only the form R(A...) exists
template <class R, class... A>
class Fn<R(A...)> {
    struct Base { virtual ~Base() = default; virtual R call(A...) = 0; };
    template <class F> struct Holder final : Base {          // one class per lambda type
        F f;
        explicit Holder(F g) : f(std::move(g)) {}
        R call(A... a) override { return f(std::forward<A>(a)...); }
    };
    Unique<Base> impl_;
public:
    template <class F> requires (!std::is_same_v<std::remove_cvref_t<F>, Fn>)
    Fn(F&& f) : impl_(new Holder<std::remove_cvref_t<F>>(std::forward<F>(f))) {}
    R operator()(A... a) const { return impl_->call(std::forward<A>(a)...); }
};

int main() {
    auto give_back = [](char* p) { std::puts("given back once"); std::free(p); };     // memory from C needs free
    {
        Unique<char, decltype(give_back)> a(static_cast<char*>(std::malloc(16)), give_back);
        Unique<char, decltype(give_back)> b = std::move(a);
        assert(!a && b);
    }
    static_assert(sizeof(Unique<int>) == sizeof(int*));

    Unique<int> seven(new int(7));
    Fn<int(int)> add = [p = std::move(seven)](int x) { return x + *p; };   // std::function refuses this lambda
    Fn<int(int)> moved = std::move(add);
    std::printf("%d\n", moved(35));
}
```

```
given back once
42
```

- **Type erasure**: `Fn<int(int)>` is one type, but it can hold every callable. The type is hidden behind a virtual call.
- `std::function` needs callables that can be copied. `std::move_only_function` (C++23) does not, like our version.
- Real implementations keep small lambdas inside the object. A buffer of some 16 to 32 bytes saves the allocation.
- In `reset`, the new pointer is stored first. The deleter may run code that looks at this object again.

## atoi with overflow
LeetCode 8. The rule: check **before** you calculate, because a signed overflow is undefined behaviour.

```c
#include <assert.h>
#include <ctype.h>
#include <limits.h>
#include <stdio.h>

static int my_atoi(const char *s) {
    while (isspace((unsigned char)*s)) s++;          // a negative char would be undefined behaviour here
    int sign = 1;
    if (*s == '+' || *s == '-') sign = *s++ == '-' ? -1 : 1;
    int n = 0;                                       // built as a negative number: INT_MIN fits, +2^31 does not
    for (; *s >= '0' && *s <= '9'; s++) {
        int d = *s - '0';
        if (n < (INT_MIN + d) / 10) return sign == 1 ? INT_MAX : INT_MIN;
        n = n * 10 - d;
    }
    if (sign == -1) return n;
    return n == INT_MIN ? INT_MAX : -n;
}

int main(void) {
    assert(my_atoi("  -042x9") == -42);
    assert(my_atoi("+-1") == 0 && my_atoi("") == 0);
    assert(my_atoi("2147483647") == INT_MAX && my_atoi("2147483648") == INT_MAX);
    assert(my_atoi("-2147483648") == INT_MIN && my_atoi("-2147483649") == INT_MIN);
    assert(my_atoi("99999999999999999999") == INT_MAX);
    printf("%d %d\n", my_atoi("-2147483647"), my_atoi("2147483646"));
}
```

```
-2147483647 2147483646
```

`n >= (INT_MIN + d) / 10` means exactly `n * 10 - d >= INT_MIN`, without calculating something too large. Division cuts towards zero, which is the right direction for negative numbers. Simpler and also fine: a `long long`, with a check after each digit. *In real code* use `strtol` and look at `errno` and the end pointer: `atoi` cannot report an error.

## A small malloc
```c
#include <assert.h>
#include <stdalign.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef struct Block {
    size_t size;                                      // bytes after the header
    struct Block *prev, *next;                        // neighbours in memory
    int used;
} Block;

#define ALIGN alignof(max_align_t)
#define UP(n) (((n) + ALIGN - 1) / ALIGN * ALIGN)
#define HEAD UP(sizeof(Block))

static alignas(max_align_t) unsigned char heap[4096];
static Block *first;

static void heap_init(void) {
    first = (Block *)heap;
    *first = (Block){sizeof heap - HEAD, NULL, NULL, 0};
}
static void *my_malloc(size_t n) {
    if (n == 0 || n > sizeof heap) return NULL;       // also stops an overflow in UP
    n = UP(n);
    for (Block *b = first; b; b = b->next) {          // first fit
        if (b->used || b->size < n) continue;
        if (b->size >= n + HEAD + ALIGN) {            // the rest is worth a block of its own
            Block *rest = (Block *)((unsigned char *)b + HEAD + n);
            *rest = (Block){b->size - n - HEAD, b, b->next, 0};
            if (rest->next) rest->next->prev = rest;
            b->next = rest;
            b->size = n;
        }
        b->used = 1;
        return (unsigned char *)b + HEAD;
    }
    return NULL;
}
static void swallow_next(Block *b) {                  // b and its right neighbour are both free
    Block *n = b->next;
    b->size += HEAD + n->size;
    b->next = n->next;
    if (b->next) b->next->prev = b;
}
static void my_free(void *p) {
    if (!p) return;
    Block *b = (Block *)((unsigned char *)p - HEAD);
    assert(b->used && "double free or a wrong pointer");
    b->used = 0;
    if (b->next && !b->next->used) swallow_next(b);
    if (b->prev && !b->prev->used) swallow_next(b->prev);
}

int main(void) {
    heap_init();
    void *a = my_malloc(1000), *b = my_malloc(1000), *c = my_malloc(1000);
    assert(a && b && c && (uintptr_t)b % ALIGN == 0);
    memset(b, 0xFF, 1000);
    my_free(a);
    my_free(c);
    printf("2000 bytes with b in the middle: %s\n", my_malloc(2000) ? "yes" : "no");
    my_free(b);                                       // joins with both sides
    printf("free again: one block of %zu bytes: %s\n", first->size, first->next ? "no" : "yes");
    printf("%s\n", my_malloc(4000) ? "4000 bytes fit" : "4000 bytes do not fit");
}
```

```
2000 bytes with b in the middle: no
free again: one block of 4064 bytes: yes
4000 bytes fit
```

- The first test shows **fragmentation**: enough free bytes in total, but not in one piece.
- `prev` finds the left neighbour in O(1). Real allocators store the size at the end of a free block instead (a boundary tag), which costs no memory in used blocks.
- First fit is O(number of blocks). glibc keeps lists by size, so most calls need a few steps.
- For threads: one lock is correct and slow. A cache per thread solves most calls without a lock.

## A ring buffer without a lock
**Task.** One thread writes, one thread reads. No mutex.

```cpp
#include <atomic>
#include <cassert>
#include <cstddef>
#include <cstdio>
#include <optional>
#include <thread>
#include <utility>

template <class T, std::size_t N>
class Spsc {
    static_assert(N >= 2 && (N & (N - 1)) == 0, "power of two");
    T slots_[N]{};
    alignas(64) std::atomic<std::size_t> head_{0};           // written by the consumer only
    alignas(64) std::atomic<std::size_t> tail_{0};           // written by the producer only
public:
    bool push(T v) {
        auto t = tail_.load(std::memory_order_relaxed);      // my own index
        if (t - head_.load(std::memory_order_acquire) == N) return false;      // full
        slots_[t & (N - 1)] = std::move(v);
        tail_.store(t + 1, std::memory_order_release);       // publishes the slot
        return true;
    }
    std::optional<T> pop() {
        auto h = head_.load(std::memory_order_relaxed);
        if (tail_.load(std::memory_order_acquire) == h) return std::nullopt;   // empty
        T v = std::move(slots_[h & (N - 1)]);
        head_.store(h + 1, std::memory_order_release);       // gives the slot back
        return v;
    }
};

int main() {
    static Spsc<int, 1024> q;
    constexpr int n = 1'000'000;
    std::thread producer([&] {
        for (int i = 0; i < n; ++i) while (!q.push(i)) std::this_thread::yield();
    });
    long long sum = 0;
    for (int i = 0; i < n;) {
        if (auto v = q.pop()) { assert(*v == i); sum += *v; ++i; }
        else std::this_thread::yield();
    }
    producer.join();
    std::printf("%lld %s\n", sum, sum == 1LL * n * (n - 1) / 2 ? "ok" : "wrong");
}
```

```
499999500000 ok
```

```seq
Producer -> Slot: write the value
Producer -> tail: store with release
note: whoever sees the new tail also sees the value
Consumer -> tail: load with acquire
Consumer -> Slot: read the value
Consumer -> head: store with release, the slot is free
```

- With `relaxed` everywhere it works on most Intel machines by luck, and fails on ARM.
- The indexes only grow, and `t - h` is right even when they wrap around, because they are unsigned.
- `alignas(64)` keeps both indexes on different cache lines. Otherwise the two threads fight for one line (false sharing).
- **Two producers** would both read the same `tail` and write the same slot. Then you need a compare-and-swap and a sequence number per slot, or a mutex. Offer the mutex first.

## Split without copies
```cpp
#include <cassert>
#include <concepts>
#include <cstdio>
#include <string>
#include <string_view>
#include <vector>

std::vector<std::string_view> split(std::string_view text, char sep) {
    std::vector<std::string_view> parts;
    for (std::size_t start = 0;;) {
        std::size_t end = text.find(sep, start);
        parts.push_back(text.substr(start, end - start));     // npos - start: substr cuts at the end
        if (end == std::string_view::npos) return parts;
        start = end + 1;
    }
}
template <std::same_as<std::string> S>                       // fits only a temporary std::string
std::vector<std::string_view> split(S&&, char) = delete;

int main() {
    std::string line = "id,,name,";
    for (auto p : split(line, ',')) std::printf("[%.*s]", static_cast<int>(p.size()), p.data());
    std::puts("");
    assert(split("", ',').size() == 1);
    // split(std::string("a,b"), ',');   // error: use of deleted function
}
```

```
[id][][name][]
```

A `string_view` is a pointer and a length. It is not ended by a zero byte, so `printf("%s", p.data())` would print too much. The parts live only as long as `line`. The deleted overload makes the compiler refuse a temporary string.

## A generic hash map in C
C has no templates. So the map works with bytes, sizes and two function pointers.

```c
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    size_t key_size, value_size, count, slots;       // slots: a power of two
    uint64_t (*hash)(const void *);
    int (*same)(const void *, const void *);
    unsigned char *used, *data;                      // data: key and value next to each other
} Map;

static unsigned char *slot(const Map *m, size_t i) { return m->data + i * (m->key_size + m->value_size); }

static int map_init(Map *m, size_t slots, size_t ks, size_t vs, uint64_t (*h)(const void *), int (*eq)(const void *, const void *)) {
    *m = (Map){ks, vs, 0, slots, h, eq, calloc(slots, 1), calloc(slots, ks + vs)};
    if (m->used && m->data) return 1;
    free(m->used); free(m->data);
    return 0;
}
static void map_free(Map *m) { free(m->used); free(m->data); *m = (Map){0}; }

static size_t find(const Map *m, const void *key) {  // the slot of the key, or the free slot for it
    size_t i = m->hash(key) & (m->slots - 1);
    while (m->used[i] && !m->same(slot(m, i), key)) i = (i + 1) & (m->slots - 1);
    return i;
}
static void *map_get(const Map *m, const void *key) {
    size_t i = find(m, key);
    return m->used[i] ? slot(m, i) + m->key_size : NULL;
}
static int map_put(Map *m, const void *key, const void *value) {
    if ((m->count + 1) * 4 > m->slots * 3) {         // at least a quarter stays free, or find never ends
        Map big;
        if (!map_init(&big, m->slots * 2, m->key_size, m->value_size, m->hash, m->same)) return 0;
        for (size_t i = 0; i < m->slots; i++)
            if (m->used[i]) map_put(&big, slot(m, i), slot(m, i) + m->key_size);
        map_free(m);
        *m = big;
    }
    size_t i = find(m, key);
    if (!m->used[i]) { m->used[i] = 1; m->count++; memcpy(slot(m, i), key, m->key_size); }
    memcpy(slot(m, i) + m->key_size, value, m->value_size);
    return 1;
}
static void map_remove(Map *m, const void *key) {
    size_t i = find(m, key), mask = m->slots - 1;
    if (!m->used[i]) return;
    m->count--;
    for (size_t j = (i + 1) & mask; m->used[j]; j = (j + 1) & mask) {
        size_t home = m->hash(slot(m, j)) & mask;
        if (((j - home) & mask) >= ((j - i) & mask)) {               // j may stand in the gap i
            memcpy(slot(m, i), slot(m, j), m->key_size + m->value_size);
            i = j;
        }
    }
    m->used[i] = 0;
}

static uint64_t hash_int(const void *p) { uint32_t x; memcpy(&x, p, 4); return x * 0x9E3779B97F4A7C15u >> 32; }
static int same_int(const void *a, const void *b) { return memcmp(a, b, sizeof(int)) == 0; }

int main(void) {
    enum { KEYS = 5000 };
    static int real[KEYS];                           // a simple model to compare with, 0 = missing
    Map m;
    if (!map_init(&m, 8, sizeof(int), sizeof(int), hash_int, same_int)) return 1;
    srand(1);
    for (int step = 1; step <= 300000; step++) {
        int k = rand() % KEYS;
        if (rand() % 3) { assert(map_put(&m, &k, &step)); real[k] = step; }
        else { map_remove(&m, &k); real[k] = 0; }
    }
    size_t count = 0;
    for (int k = 0; k < KEYS; k++) {
        int v = 0, *p = map_get(&m, &k);
        if (p) { memcpy(&v, p, sizeof v); count++; }
        assert(v == real[k]);
    }
    printf("same as the model: %s\n", count == m.count ? "yes" : "no");
    map_free(&m);
}
```

```
same as the model: yes
```

- **Removing** is the trap. If you only mark the slot as free, the search stops there and later keys are lost. Either leave a "deleted" mark, or move the following entries back, as here.
- `map_get` returns a pointer into the table. The next `map_put` may grow the table, and then the pointer is dangling.
- The values are read with `memcpy`, because a slot may not be aligned for every type.
- Struct keys: `memcmp` also compares the padding bytes. Pass your own compare function.

## Mistakes that cost points
- No answer to "what happens if this line throws, or returns NULL?"
- A move constructor without `noexcept`, so `std::vector` copies.
- `volatile` as a tool for threads.
- `int` for sizes, and a check after the overflow.

## Problems on LeetCode
Solve these in C++ or C, and say for each pointer who owns it.

```problems
8 | String to Integer (atoi) | string-to-integer-atoi | Medium core | Skip spaces, read the sign, and check for overflow before you multiply. Signed overflow is undefined behaviour.
2502 | Design Memory Allocator | design-memory-allocator | Medium core | A sorted list of free blocks, first fit. Freeing an id returns all its blocks and joins free neighbours. A small malloc.
1206 | Design Skiplist | design-skiplist | Hard | Towers of random height. Think about who owns the nodes, and about the destructor.
146 | LRU Cache | lru-cache | Medium core | std::list plus unordered_map of iterators. splice moves a node without any allocation.
```

```real
Where: Trading, audio, games and network drivers: one thread receives data, another one works on it, and nobody may wait for a lock.
Problem: A home-made ring buffer used `volatile` indexes. It ran for years on x86 servers. On the first ARM servers, a few messages per hour contained old data.
Fix: Atomic indexes with release and acquire. The test runs on ARM as well, and with ThreadSanitizer on Linux.
Problem: An allocator for an embedded device passed all tests, but after ten days a request for 2 KB failed, with 30 KB free.
Fix: Join free neighbours, and use separate pools for the common sizes. A test that runs millions of random requests shows the fragmentation in minutes.
```

@@lesson What does this print, and why? C and C++
In these languages there are three possible answers: a fixed output, an output that depends on the compiler, and **undefined behaviour**, where no output is promised at all. Saying which of the three you see is half of the answer. The outputs below come from GCC 15 on Windows, 64 bits.

## 1. Default arguments and virtual functions
```cpp
#include <cstdio>

struct Base {
    virtual ~Base() = default;
    virtual void show(int n = 1) { std::printf("Base %d\n", n); }
};
struct Child : Base {
    void show(int n = 2) override { std::printf("Child %d\n", n); }
};
int main() {
    Child c;
    Base& b = c;
    b.show();
    c.show();
}
```

```
Child 1
Child 2
```

**Why.** The function is chosen at run time, but the default argument is filled in by the compiler from the **declared** type. So the body of `Child` runs with the default of `Base`.

**Correct.** Never repeat or change a default in an override. Better: a normal public function with the default that calls a virtual one without.

## 2. Round or curly brackets
```cpp
#include <cstdio>
#include <string>
#include <vector>

int main() {
    std::vector<int> a(3, 1), b{3, 1};
    std::vector<std::string> c{3}, d{3, "x"};
    std::string s(3, 'a'), t{3, 'a'};
    std::printf("%zu %zu %zu %zu %zu %zu\n", a.size(), b.size(), c.size(), d.size(), s.size(), t.size());
}
```

```
3 2 3 3 3 2
```

**Why.** With `{}`, a constructor that takes an `initializer_list` wins if the elements can be converted. `b` has the elements 3 and 1. A 3 is not a string, so `c` and `d` fall back to the constructors with a count. `t` contains the character with code 3 and an `a`.

**Correct.** Round brackets for a count, curly ones for a list of elements.

## 3. The bool that is not a bool
```cpp
#include <cstdio>
#include <vector>

int main() {
    std::vector<bool> v{true, false};
    auto x = v[0];
    bool y = v[0];
    v[0] = false;
    std::printf("%d %d\n", static_cast<int>(x), static_cast<int>(y));
}
```

```
0 1
```

**Why.** `vector<bool>` packs eight values into a byte. `v[0]` returns a small helper object that points to the bit. `auto` keeps that object, so `x` shows the new value.

**Correct.** Write `bool`, or use `std::vector<char>` or `std::bitset`. The same trap exists with matrix libraries: `auto r = a * b;` may hold a calculation, not a result.

## 4. The hidden overload
```cpp
#include <cstdio>

struct Base {
    void set(double) { std::puts("double"); }
    void set(const char*) { std::puts("text"); }
};
struct Child : Base {
    void set(int) { std::puts("int"); }
};
struct Fixed : Base {
    using Base::set;
    void set(int) { std::puts("int"); }
};
int main() {
    Child c;
    Fixed f;
    c.set(2.9);
    f.set(2.9);
    // c.set("tea");   // error: no conversion from const char* to int
}
```

```
int
double
```

**Why.** The compiler looks for the **name** first, in the nearest scope. It finds `set` in `Child` and stops. The versions in `Base` are not even considered.

**Correct.** `using Base::set;` brings them back. The option `-Wconversion` reports the lost decimals.

## 5. The order of members
```cpp
// broken: reads n before it has a value
#include <cstdio>

struct Buffer {
    int bytes;
    int n;
    explicit Buffer(int count) : n(count), bytes(n * 4) {}
};
int main() {
    Buffer b(10);
    std::printf("%d\n", b.bytes);
}
```

**No output is promised.** Members are initialised in the order of their **declaration**: first `bytes`, then `n`. The order in the list means nothing. So `n * 4` reads a value that does not exist yet, and that is undefined behaviour.

**Correct.** Declare in the order you need, and use the parameter: `bytes(count * 4)`. `-Wall` includes `-Wreorder`, which reports it.

## 6. A text becomes true
```cpp
#include <cstdio>
#include <string>

void log(bool) { std::puts("bool"); }
void log(const std::string&) { std::puts("string"); }

int main() {
    log("disk full");
    log(std::string("disk full"));
}
```

```
bool
string
```

**Why.** The literal turns into a `const char*`. From there to `bool` is a **standard** conversion. To `std::string` it is a **user-defined** one, by a constructor. Standard conversions always win.

**Correct.** Add an overload for `const char*` or `std::string_view`, or make the first one a template that accepts only `bool`: `void log(std::same_as<bool> auto b)`.

## 7. A move that copies
```cpp
#include <cstdio>
#include <utility>

struct T {
    T() = default;
    T(const T&) { std::puts("copy"); }
    T(T&&) noexcept { std::puts("move"); }
};
void take(T&& t) {
    [[maybe_unused]] T a = t;
    [[maybe_unused]] T b = std::move(t);
}
int main() {
    const T fixed;
    [[maybe_unused]] T x = std::move(fixed);
    take(T{});
}
```

```
copy
copy
move
```

**Why.** `std::move` only changes the type. From a `const T` it makes a `const T&&`, and that fits only the copy constructor. And inside `take`, `t` **has a name**, so it is an lvalue, although its type is `T&&`.

**Correct.** Do not mark objects as `const` if you want to move from them. Write `std::move(t)` at the last use.

## 8. An exception in the constructor
```cpp
#include <cstdio>
#include <stdexcept>

struct Part {
    const char* name;
    explicit Part(const char* n) : name(n) { std::printf("+%s ", name); }
    ~Part() { std::printf("-%s ", name); }
};
struct Car {
    Part engine{"engine"};
    Part wheels{"wheels"};
    Car() { throw std::runtime_error("no paint"); }
    ~Car() { std::printf("~Car "); }
};
int main() {
    try { Car c; } catch (const std::exception& e) { std::printf("| %s\n", e.what()); }
}
```

```
+engine +wheels -wheels -engine | no paint
```

**Why.** An object exists only when its constructor has finished. So `~Car` never runs. The members were finished, and they are destroyed in reverse order.

**Correct.** Never hold a raw `new` in a constructor that can still fail. Give each resource its own member, such as `std::unique_ptr`.

## 9. A macro that counts twice
```c
#include <stdio.h>

#define MAX(a, b) ((a) > (b) ? (a) : (b))
#define DOUBLE(x) x + x

int main(void) {
    int i = 5;
    int m = MAX(i++, 3);
    printf("%d %d %d\n", m, i, 10 * DOUBLE(2));
}
```

```
6 7 22
```

**Why.** A macro copies text. `i++` stands in the comparison and again in the result. This is defined, because `?` separates the two. And `10 * 2 + 2` is 22.

**Correct.** A `static inline` function. If it must be a macro: brackets around each argument and around the whole, and never an argument with a side effect.

## 10. Three addresses, one number
```c
#include <stdio.h>

int main(void) {
    int a[2][3] = {{1, 2, 3}, {4, 5, 6}};
    char *base = (char *)a;
    printf("%d %d %d\n", (int)((char *)(a[0] + 1) - base), (int)((char *)(a + 1) - base), (int)((char *)(&a + 1) - base));
    printf("%d %d\n", *(*(a + 1) + 2), (int)(sizeof a / sizeof a[0]));
    int *p = (int *)(&a + 1);
    printf("%d\n", p[-1]);
}
```

```
4 12 24
6 2
6
```

**Why.** All three start at the same address, but the **type** decides the step: an `int` (4 bytes), a row of three (12), the whole array (24). `&a + 1` points just behind the array, so `p[-1]` is the last element.

**Correct.** The last line is a favourite of interviewers, not of colleagues. Write `a[1][2]`.

## 11. sizeof does not run
```c
#include <stdio.h>
#include <string.h>

static int calls;
static int next(void) { return ++calls; }

int main(void) {
    int i = 1;
    size_t s = sizeof(i = 5) + sizeof(next());
    char text[] = "ab\0cd";
    const char *p = text;
    printf("%d %d %d\n", (int)s, i, calls);
    printf("%d %d %d\n", (int)sizeof text, (int)strlen(text), (int)(sizeof 'a' + sizeof p));
}
```

```
8 1 0
6 2 12
```

**Why.** `sizeof` needs only the **type**, so the assignment and the call never happen. (The one exception is an array with a variable length.) `text` has 6 bytes with the last zero, but `strlen` stops at the first one. And in C, `'a'` is an `int` with 4 bytes. In C++ it is a `char` with 1.

**Correct.** No side effects inside `sizeof`, and none inside `assert` either: with `NDEBUG`, the whole expression is gone.

## 12. Two changes in one call
```c
// broken: i is changed twice without an order
#include <stdio.h>

int main(void) {
    int i = 1;
    printf("%d %d\n", i++, i++);
    int j = 1;
    j = j++ + ++j;
    printf("%d\n", j);
}
```

**No output is promised.** In C, two changes of the same variable without a **sequence point** between them are undefined behaviour. The comma between arguments is not a sequence point. In C++17, the arguments of a call no longer overlap, so the first line has an unspecified order there, but `j++ + ++j` stays undefined.

**Correct.** One change per statement. If the interviewer insists on a number, say: "GCC warns with `-Wsequence-point`, which is part of `-Wall`. I would fix the line."

## How to answer
1. First look for undefined behaviour. If you find it, name the rule and stop predicting.
2. Then ask what the compiler decides (types, overloads, defaults) and what happens at run time (virtual calls).
3. Name the warning or the tool that finds the mistake.

```real
Where: Code that moves to a new compiler or a new processor. The programs that "always worked" are the ones with an unclear order or a wrong type.
Problem: After a compiler upgrade, a parser returned fields in the wrong order. A function was called as `make(read(), read())`, and the new compiler evaluated the arguments in another order.
Fix: Two variables, two lines. The build uses `-Wall -Wextra -Werror`, and the tests run with two compilers.
```

@@quiz
? Which step reports `undefined reference to 'add'`?
- The preprocessor
- The compiler
+ The linker
- The loader
! The compiler accepted the declaration. The linker looked for a definition in all object files and libraries and found none.
? Where does the global `int table[1000];` without a start value go?
+ In `.bss`: the file stores only its size
- In `.data`: the file stores 4,000 zero bytes
- In `.rodata`
- On the heap
! Zero-initialised globals need no bytes in the file. The kernel gives zeroed pages at start.
? How many bytes does `long` have on 64-bit Windows with MinGW?
- 8, as on Linux
+ 4
- 16
- It depends on the optimisation level
! Windows uses LLP64: `long` stays at 4 bytes and `long long` has 8. Use `int64_t` when the size matters.
? What is `sizeof(struct { char a; double b; char c; })` on x86-64?
- 10
- 16
- 17
+ 24
! 1 + 7 padding + 8 + 1 + 7 padding. The size must be a multiple of the largest alignment, 8.
? `uint8_t a = 200, b = 100;` What does `a + b` give in the expression itself?
- 44
+ 300
- 255
- Undefined behaviour
! Both become `int` before the addition. The value is cut to 44 only when it is stored in a byte.
? `int n = -1; size_t len = 5;` Is `n < len` true?
- Yes, -1 is smaller than 5
- It does not compile
+ No, `n` becomes a huge unsigned number
- It is undefined
! The signed value is converted to the unsigned type. `-Wextra` warns about the comparison.
? `int *p` holds `0x1000`. What is `p + 2`?
- `0x1002`
- `0x1004`
+ `0x1008`
- `0x1010`
! Pointer arithmetic counts elements. Two `int` values have 8 bytes.
? Inside `void f(int a[100])`, what is `sizeof a` on a 64-bit system?
- 400
- 100
- 4
+ 8
! The parameter is a pointer. The array decayed at the call.
? How many bytes does `malloc` need for a copy of the C string "cat"?
- 3
+ 4
- 8
- 24
! Three letters and the terminating zero byte. The allocator then rounds up internally.
? What does `int *const p` mean?
+ `p` always points to the same place, and the int may change
- The int may not change, and `p` may move
- Neither may change
- `p` can never be null
! Read from right to left: `p` is a constant pointer to an int.
? Which registers carry the first two integer arguments on Linux x86-64?
- `rcx` and `rdx`
- `rax` and `rbx`
+ `rdi` and `rsi`
- They are always on the stack
! That is the System V convention. Windows uses `rcx` and `rdx`.
? What does the `call` instruction store on the stack?
- All registers
+ The address of the instruction after the call
- The arguments
- The size of the new frame
! `ret` takes this address back and jumps to it. This is why overwriting it is so valuable to an attacker.
? A program recurses without end in C on Linux. What do you normally see?
- A `StackOverflowError`
- The stack grows until memory is full
- The recursion stops at depth 1,000
+ SIGSEGV, exit code 139
! The first write into the guard page below the stack faults. C has no exception for this.
? What is the first place where glibc's `malloc` looks for a small block?
- The top of the heap
- The kernel, with `brk`
+ The free list of the current thread (tcache)
- The unsorted bin
! It needs no lock. Only on a miss does it take the arena lock and search the bins.
? You freed all blocks, and RSS stays at 195 MB. What is a possible reason without any leak?
+ One small living block at the end of the heap prevents `brk` from shrinking it
- `free` only works at the end of the process
- RSS never falls in Linux
- The blocks were freed twice
! In the lesson, small stdio buffers held the heap open. `malloc_trim(0)` returned the pages.
? Why is a `malloc` of 64 MB so expensive when you use the memory?
- The search in the free lists takes long
- The block must be continuous in physical memory
- `malloc` fills it with zeros itself
+ Each page causes a page fault at its first use
! 16,384 pages of 4 KB. The call itself took about 10 microseconds, touching all pages about 28 ms.
? ASan reports `heap-use-after-free`. Which part of the report usually shows the real bug?
- The line of the READ
+ The stack under "freed by"
- The shadow bytes
- The process number
! The use is often correct code. The question is who released the block too early.
? What is a memory leak?
- Memory that is read before it is written
- A pointer to a block that was freed
+ An allocated block that nobody can free any more
- Free memory that the allocator keeps
! The last pointer to it is gone, or the program has forgotten it in a growing structure.
? Which tool finds data races?
- AddressSanitizer
+ ThreadSanitizer
- MemorySanitizer
- `nm`
! It records which accesses are ordered by locks and atomics, and reports pairs that are not.
? A function reads `d->flags` and tests `if (!d)` afterwards. What may the compiler do?
- Move the test before the read
- Report an error
+ Remove the test
- Insert a crash with a message
! After the read, `d` "cannot be null", because reading through null is undefined. This happened in the Linux tun driver.
? What does a stack canary detect?
- Every read past an array
- A use after free
- An overflow on the heap
+ A write that ran over the value in front of the return address
! It is checked before the function returns. Reads and heap errors pass unnoticed.
? What does `std::move(x)` do by itself?
- It copies `x` and clears it
- It moves the memory of `x`
+ It casts `x` so that a move constructor may be chosen
- It calls the destructor of `x`
! The move constructor or assignment does the work. Without one, a copy is made.
? You add a destructor with a log line to a class. What can happen to moves?
+ They silently become copies, because no move functions are generated any more
- They become faster
- The class no longer compiles
- Nothing
! Declaring a destructor stops the generation of the move functions. Declare all five, or none.
? Why does a growing `vector` copy elements that have a move constructor?
- Because the elements are too small
- Because `reserve` was not called
- Moves are only for temporaries
+ The move constructor is not marked `noexcept`
! If a move failed half-way, the old block would already be damaged. A copy leaves it intact.
? How large is a `std::shared_ptr<int>` on a 64-bit system, without its control block?
- 8 bytes
+ 16 bytes
- 24 bytes
- 4 bytes
! One pointer to the object and one to the control block.
? Parent and child hold a `shared_ptr` to each other. What fixes the leak?
- Calling `reset()` in both destructors
- Using `make_shared`
+ The child holds a `weak_ptr` to the parent
- Using atomic counters
! In a cycle the destructors never run, so they cannot help.
? How does a virtual call find its function?
- By searching the class name in a hash table
+ Through a pointer in the object to a table of function addresses
- The linker decides it
- By testing the type with `if`
! Load the vptr, load the slot, call. The two loads and the unpredictable jump are the cost.
? `void draw(Shape s)` gets a `Circle`. What happens?
- `Circle::draw` data is kept, because of the vtable
- It does not compile
+ Only the `Shape` part is copied
- The circle is moved into the function
! This is slicing. Pass by reference or pointer.
? Which `push_back` on a `vector` makes all iterators invalid?
- Every one
- None
- Only the first
+ The one that finds size equal to capacity
! The elements move to a new block. Without growth only `end()` changes.
? A `std::string` with 10 characters in libstdc++: how many heap allocations?
+ None
- One
- Two
- It depends on the content
! Up to 15 characters fit into the object itself: the small string optimisation.
? One insertion into an `unordered_map` with millions of elements takes very long. Why?
- The tree is balanced again
- All chains are sorted
+ The table grows and all nodes are linked into new buckets
- The hash function is calculated for all threads
! A rehash is O(n). Call `reserve` if you know the size.
? What does `std::map` give you that `std::unordered_map` does not?
- Faster lookup for large sizes
+ Keys in sorted order and range queries
- Less memory per element
- Thread safety
! It is a balanced tree. The price is O(log n) steps, often one cache miss each.
? Which memory order fits the store of a flag that says "the data is ready"?
- `relaxed`
- `acquire`
+ `release`
- `volatile`
! The reader loads the flag with `acquire` and then sees all writes made before the store.
? What happens when a `std::thread` is destroyed without `join` or `detach`?
- It is joined automatically
- It continues in the background
- An exception is thrown
+ The program calls `std::terminate`
! `std::jthread` in C++20 asks the thread to stop and joins.
? `read` on a TCP socket returns 0. What does it mean?
- There is no data at the moment
- An error, look at `errno`
+ The other side has closed the connection
- The buffer was too small
! "No data now" on a non-blocking socket is -1 with `EAGAIN`.
? What may a signal handler safely do?
- Call `printf`
+ Set a `volatile sig_atomic_t` flag
- Call `malloc`
- Lock a mutex
! It can interrupt any instruction, also the middle of `malloc` or a held lock.
? Why was a sum over sorted data 13 times faster in the branch test?
- Sorted data fills fewer cache lines
- The compiler sorts faster
+ The CPU could predict the `if`
- Sorted numbers are added in one step
! The same data and the same additions. On random data about every second guess was wrong, and each one throws away started work.
? A tiny C function is called one million times from Python through `ctypes`. What do you expect?
- About 50 times faster than Python
- The same speed
- It cannot work without the GIL
+ It may be slower than a Python function
! The call border cost about 600 ns against 60 ns for a Python function. Pass whole arrays in one call.
? A library adds a field in the middle of a public struct and replaces only the `.so` file. What happens to old programs?
- The linker reports an error
+ They exchange wrong values without any message
- The loader refuses to start
- Nothing, C is compatible
! Offsets are fixed when the program is compiled. Use opaque pointers and a new major version.
? What was the mistake in Heartbleed?
- A weak encryption algorithm
- A password in the source code
+ The claimed length was not compared with the received length
- A double free
! `memcpy` then copied up to 64 KB of neighbouring memory into the answer.
? A core dump shows a fault at address `0x8`. What is the likely cause?
+ A field at offset 8 was read through a null pointer
- The stack is full
- A double free
- The program was compiled for another CPU
! Null plus the offset of the field. The offset even tells you which field.
? `Base` has `virtual void show(int n = 1)`, `Child` overrides it with `int n = 2`. What does a call through a `Base&` to a `Child` use?
- The body of `Base` with 1
- The body of `Child` with 2
+ The body of `Child` with 1
- It does not compile
! The function is chosen at run time, the default argument by the compiler from the declared type.
? Why does a good `push_back` build the new element before it moves the old ones?
- To save memory
+ The argument may be an element of the same vector
- The allocator requires this order
- Moving is slower than copying
! `v.push_back(v[0])` would read from an element that was already moved away.
? What is the size of `std::vector<int> v{3, 1};`?
- 3
+ 2
- 1
- 4
! Curly brackets prefer the constructor with a list. `v(3, 1)` would give three ones.
? In a ring buffer for one producer and one consumer, which order does the producer need when it stores `tail`?
- `relaxed`
- `acquire`
+ `release`
- None, a `volatile` index is enough
! Release makes sure that the value in the slot is visible to everybody who reads the new `tail` with acquire.
? A constructor throws in its body. What is destroyed?
- Nothing
- The object, by its destructor
+ The members that were already built, in reverse order
- Only members that are pointers
! The object never existed, so its own destructor does not run. A raw pointer member would leak.
? A hash map with open addressing marks a removed slot simply as free. What goes wrong?
- The table grows too early
- Nothing
- The hash function changes
+ Later keys of the same chain are not found any more
! The search stops at a free slot. Use a "deleted" mark or move the following entries back.

@@qa
? {0-1*} What are the stages from a C source file to a running program?
! The preprocessor expands includes and macros. The compiler translates one file to assembly and optimises it. The assembler writes an object file. The linker joins object files and libraries and fills in the addresses.

At start, the kernel maps the program into memory, and the dynamic loader maps the shared libraries. Then the C runtime calls `main`.

It helps with errors: "no such file" for a header comes from the preprocessor, "undefined reference" from the linker, and "cannot open shared object file" from the loader.
? {0-1*} What is the difference between the stack and the heap?
! The stack holds the local variables of function calls. Allocating means moving one register, and the memory is free again when the function returns. It is small, 8 MB for the main thread on Linux by default, and each thread has its own.

The heap holds blocks whose size and lifetime I choose at run time. `malloc` and `free` cost about 10 ns in the good case and much more in the bad one. I am responsible for freeing, so leaks and dangling pointers belong to the heap.

I use the stack for small data that dies with the function, and the heap for large data or data that must live longer.
? {0-1*} What is a pointer, and how is it different from an array?
! A pointer is a variable that holds an address. An array is a block of elements. `sizeof` shows the difference: for `int a[10]` it is 40, for a pointer 8 on a 64-bit system.

In most expressions the array turns into the address of its first element. That is why `a[i]` and `*(a + i)` are the same, and why a function that takes an array does not know its length. I pass the length as well, or `std::span` in C++20.
? {0-1} What is the difference between a pointer and a reference in C++?
! A reference is another name for an existing object. It must be set at its creation, cannot be null and always means the same object. A pointer can be null, can be changed to another object and supports arithmetic.

I use `const T&` for parameters that I only read, `T&` for ones I change, and a pointer when "no object" is a valid case. Both can dangle.
? {0-1*} What do malloc, calloc, realloc and free do?
! `malloc(n)` returns n bytes with undefined content, or NULL. `calloc(count, size)` checks the multiplication for overflow and sets all bytes to zero. `realloc(p, n)` changes the size, may move the block and copies the content. `free(p)` returns the block, and `free(NULL)` does nothing.

The classic mistake is `p = realloc(p, n)`. If it fails, the old block is lost. I store the result in a second variable first.
? {0-1*} What is the difference between new and malloc?
! `new T(args)` allocates memory of the right size **and** runs the constructor. It returns a typed pointer and throws `std::bad_alloc` on failure. `malloc` only returns raw bytes and NULL on failure.

`delete` runs the destructor and frees, `free` only frees. They must not be mixed. In modern C++ I write neither: `std::make_unique`, `std::vector` and `std::string` do it for me.
? {0-1*} What is a memory leak, and how do you find one?
! A block that was allocated and can never be freed, because no pointer to it is left. In a broader sense also a structure that only grows. In a server I notice it as memory that rises in a straight line with the traffic.

To find it: LeakSanitizer or Valgrind in tests, which print the stack of the allocation. In production two heap profiles from jemalloc or tcmalloc, and I look at the difference. To prevent it: RAII, so that each resource has an owner with a destructor.
? {0-1*} What is a dangling pointer?
! A pointer to an object that no longer exists: the block was freed, the function with the local variable has returned, or a vector has moved its elements. Using it is undefined behaviour.

It is dangerous because it often works at first. The allocator then gives the block to somebody else, and I change foreign data. I avoid it with clear ownership, and I find it with AddressSanitizer. Setting the pointer to NULL helps only for this one copy.
? {0-1*} What does the static keyword mean?
! It depends on the place:

- A **local** variable: it lives as long as the program and keeps its value between calls.
- A **global** variable or function: it is visible only in this file. Another file can use the same name.
- A **class member** in C++: it belongs to the class, not to an object. A static function has no `this`.

Since C++11 the first start of a local static is thread-safe. Later changes to it are not.
? {0-1*} What do const int*, int* const and const int* const mean?
! I read from right to left. `const int *p`: I cannot change the int through `p`, but `p` can move. `int *const p`: `p` is fixed, but the int may change. With both, nothing may change.

`const` in a parameter is a promise to the caller and prevents mistakes at compile time. It does not mean that the value can never change by another way.
? {0-1*} What is structure padding?
! The compiler puts each member at an address that fits its alignment, usually its own size, and fills gaps with unused bytes. The total size is a multiple of the largest alignment.

Example: `char, double, char` needs 1 + 7 + 8 + 1 + 7 = 24 bytes. Sorted as `double, char, char` it needs 16. With millions of objects this decides how much memory and how many cache lines I need. I never send a struct as raw bytes, because padding and byte order differ between systems.
? {0-1*} What is the difference between a struct and a union?
! In a struct each member has its own place, so the size is at least the sum. In a union all members share the same bytes, and the size is about that of the largest.

A union saves memory when only one alternative is valid at a time. I must store which one, usually in a tag beside it. In C++17 I use `std::variant`, which keeps the tag and calls the right destructor.
? {0-1*} What is the difference between C and C++?
! C has functions, structs and manual memory management. C++ adds classes with constructors and destructors, RAII, templates, overloading, exceptions, references and a large standard library.

Most C compiles as C++, but not all: C++ needs a cast from `void *`, and reading a union member that was not written is allowed in C only. C has a stable binary interface, so it is the common language between all others.
? {0-1*} What is the difference between a struct and a class in C++?
! Only the defaults. In a `struct`, members and inheritance are public, in a `class` private. Both can have constructors, methods and virtual functions.

By convention I use `struct` for plain data without rules, and `class` when the object must protect a condition, for example "size is never larger than capacity".
? {1-2*} What is RAII?
! Each resource is tied to an object: the constructor takes it, the destructor gives it back. The destructor runs on each way out of the block, also after an exception or an early `return`.

Examples are `std::unique_ptr` for memory, `std::lock_guard` for a mutex, `std::fstream` for a file. The benefit is that forgetting is impossible at the place of use. Java's try-with-resources and Python's `with` do the same, but must be written each time.
? {1-2*} Explain unique_ptr, shared_ptr and weak_ptr.
! `unique_ptr` is the only owner. It can be moved, not copied, and costs nothing more than a raw pointer. It is my default.

`shared_ptr` counts its owners in a control block on the heap. The last one deletes the object. Copies need atomic operations, so it is slower.

`weak_ptr` observes a shared object without keeping it alive. I call `lock()` and get a `shared_ptr` or an empty one. I use it for back pointers and caches, and to break cycles.
? {1-2} How can shared_ptr leak memory?
! With a cycle. A points to B and B points to A, both with `shared_ptr`. When the outside pointers are gone, both counts are still 1, so no destructor ever runs.

I decide who owns whom. The parent holds a `shared_ptr` or `unique_ptr` to the child, the child a `weak_ptr` to the parent. A hidden form is a callback that captures a `shared_ptr` to the object that stores the callback.
? {1-2*} What are move semantics and rvalue references?
! Copying an object that owns a heap block means a new block and copying all bytes. If the source is not needed any more, it can hand over its pointer instead. This is a move.

An rvalue reference `T&&` is the parameter type that accepts temporaries, so the compiler can select the move constructor. `std::move(x)` is only a cast that allows it for a named object. Afterwards I only assign to `x` or let it be destroyed. Move functions should be `noexcept`, otherwise `vector` copies when it grows.
? {1-2*} What is the rule of three, five and zero?
! If a class manages a resource and needs its own destructor, copy constructor or copy assignment, it needs all three. Otherwise the generated copy duplicates the pointer, and the block is freed twice. Since C++11 the two move functions belong to it: five.

The best is zero: I build the class from members that manage themselves, such as `std::vector` and `std::unique_ptr`, and write none of them.
? {1-2*} How do virtual functions work?
! Each class with virtual functions has a table of function addresses, the vtable. Each object has a hidden pointer to the table of its class. A call loads this pointer, loads the address from a fixed slot and jumps there. So the object's real type decides at run time.

It costs 8 bytes per object, two loads and an indirect jump. More important: the compiler usually cannot inline. On my test this was about 2 ns against 0.4 ns, and 8 ns with random types.
? {1-2*} Why should a base class have a virtual destructor?
! If I delete a derived object through a base pointer and the destructor is not virtual, the behaviour is undefined. In practice only the base destructor runs, and members of the derived class leak.

The rule: public and virtual if the class is used through base pointers, or protected and non-virtual if nobody should delete it that way. A class that is not a base needs none.
? {1-2} What is object slicing?
! I pass or store a derived object **by value** as its base type. Only the base part is copied, the additional members and the derived behaviour are lost. `std::vector<Shape>` slices each `Circle` that I add.

I use references or pointers, for example `std::vector<std::unique_ptr<Shape>>`, or `std::variant` if the set of types is fixed.
? {1-2*} When do you use map and when unordered_map?
! `std::map` is a red-black tree: O(log n), keys in order, range queries, references stay valid. `std::unordered_map` is a hash table with chains: O(1) on average, no order, O(n) in the worst case and during a rehash.

For lookups by key I take `unordered_map` and call `reserve`. For "all orders between two dates" I take `map`. For small or rarely changed data a sorted `vector` is simple and close to `map` or faster. In a test with 1,000,000 `int` keys, a lookup took about 1,100 ns in `map` and 30 to 65 ns in `unordered_map`.
? {1-2} What is iterator invalidation?
! An operation on a container makes existing iterators, pointers or references unusable. When a `vector` grows beyond its capacity, all of them dangle. `erase` invalidates everything from that position on. In `list` and `map` only the erased element is affected.

In a loop I write `it = v.erase(it)`, or `std::erase_if` in C++20. If I must keep a position in a vector, I keep an index.
? {1-2*} What is undefined behaviour? Give examples.
! Actions for which the standard gives no meaning: signed overflow, access outside an array, use after free, reading an uninitialised variable, a data race. The compiler may assume that they never happen and optimise with this assumption.

So the effect can be far away. A check `if (a + b < a)` disappears, because without overflow it can only be true for a negative `b`. I use UBSan and ASan in CI, and I check before the operation, not after it.
? {1-2*} What happens on integer overflow in C?
! Unsigned types wrap modulo 2^N, which is defined. Signed overflow is undefined. Small types are first converted to `int`, so two bytes with 200 and 100 give 300, and the loss comes when I store it in a byte.

The dangerous place is a size: `count * size` wraps to a small number, `malloc` succeeds, and the loop writes past the block. I test `count > SIZE_MAX / size` or use `calloc`.
? {1-2*} What does volatile mean? Is it enough for threads?
! It tells the compiler that each read and write must really happen, because the value can change from outside. I need it for hardware registers and for a flag that a signal handler sets.

It is not enough for threads. It gives no atomic operations and no order for other data. For threads I use `std::atomic` or a mutex. In Java the word means something stronger, close to a sequentially consistent atomic.
? {1-2*} What is a buffer overflow, and how do you prevent it?
! A write or read past the end of an array. On the stack a write can reach the return address, so an attacker may control where the function returns. A read can reveal secrets, as in Heartbleed.

I prevent it by passing sizes with each buffer, checking lengths from outside against the received data, and using `std::string`, `std::vector` and `std::span`. ASan and fuzzing find the rest. Canary, ASLR and non-executable memory limit the damage.
? {1-2*} What is a function pointer, and where is it used?
! A variable with the address of a function: `int (*f)(int)`. `qsort` takes one for the comparison. Tables of them build interfaces in C, as in the Linux kernel's `file_operations` or nginx modules. It is the same idea as a vtable.

The cost is that the compiler usually cannot inline the call. In C++ a lambda passed to a template can be inlined, which is one reason why `std::sort` is often faster than `qsort`.
? {1-2*} What is endianness, and when do you care?
! The order of the bytes of a number in memory. x86 and usual ARM systems store the lowest byte first. Network protocols send the highest byte first.

I care when bytes leave the process: files, sockets, shared memory with other hardware. I convert with `htonl` and `ntohl`, or write each byte with shifts, which is independent of the machine. Inside a program I do not need to know it.
? {1-2} What is the difference between static and dynamic linking?
! With static linking the library code is copied into my program: one file, no version surprises, but every security fix needs a new build. With dynamic linking the loader maps the shared library at start: smaller files, shared memory, one place to patch, but a missing or wrong version breaks the start.

For a small container I may link statically. On a server with many programs I prefer shared libraries. In both cases I need a list of the versions I ship.
? {1-2} What is a header guard, and what is the One Definition Rule?
! A header guard (`#ifndef`, `#define`, `#endif`, or `#pragma once`) prevents the same header from being included twice in one file.

It does not prevent two `.c` files from both containing a definition. The One Definition Rule says a function or global may be defined once in the program. So headers contain declarations. In C++, `inline` functions, templates and classes may appear in several files, but must be identical.
? {1-2*} What is the difference between SFINAE and C++20 concepts?
! Both limit which types a template accepts. SFINAE is a rule: if inserting a type gives an invalid declaration, this candidate is silently ignored. People built conditions from it with `std::enable_if`, which is hard to read.

A concept names the requirement: `template <std::integral T>`. The code says what it means, the error message names the failed requirement, and overloads can be ordered from general to special.
? {1-2*} What is the difference between std::move and std::forward?
! `std::move` always casts to an rvalue: "I am done with this object". `std::forward<T>` is for templates with a parameter `T&&` that accepts everything. It passes the argument on as it came: a temporary stays an rvalue, a named object stays an lvalue.

Factories such as `std::make_unique` use it, so that the constructor sees the same kind of arguments as the caller gave.
? {1-2} Why does free() not need the size of the block?
! The allocator knows it. glibc writes the chunk size into the 8 bytes before the block. jemalloc and tcmalloc find it through the address, because each page belongs to one size class.

This also explains why `free(p + 1)` is fatal: the allocator reads its information from a wrong place. And why an overflow damages the heap: it overwrites the size of the next chunk.
? {2-3} Walk me through what malloc(100) does in glibc.
! The request plus 8 bytes for the size is rounded up to 112. First the thread cache for this size is checked. On a hit the block is taken from a list without a lock, within a few nanoseconds.

On a miss the thread locks its arena and looks in the bins, sorting recently freed chunks on the way. If nothing fits, it cuts a piece from the top of the heap. If that is too small, it asks the kernel with `brk` or `mmap`.

The memory is still only a promise. The first write to a new page causes a page fault, and the kernel provides a zeroed page.
? {2-3} Why would you write your own allocator or memory pool?
! When I know more than the general allocator. If a million objects have the same size, a pool with a free list needs no size search and no header. If many objects die together, for example all of one request, an arena frees them in one step.

Benefits: speed, no fragmentation between lifetimes, data close together. nginx pools and PostgreSQL memory contexts work this way. Costs: more code, and tools such as ASan see less. So I first measure that `malloc` is really a hot spot, and then try jemalloc.
? {2-3} A program crashes with a segmentation fault only sometimes in production. What do you do?
! I make sure that core dumps are written and that I have the debug symbols of the exact build. In gdb I look at `bt`, the faulting address and all threads. A small address means a null pointer with an offset. A crash inside `malloc` means earlier damage.

Then I look for the cause with tools: tests and replayed traffic under ASan and UBSan, and TSan if threads are involved. If it does not appear, the production instances run with a sampling checker such as GWP-ASan.

In parallel I reduce the harm: roll back if it started with a release, and make sure one bad request is not retried on every server.
? {2-3*} What is strict aliasing?
! The compiler may assume that pointers to different types do not refer to the same memory, apart from character types. So it can keep values in registers. If I read a `float` through an `int *`, I break this rule, and an optimised build may use an old value.

To look at the bytes of another type I use `memcpy`, which costs nothing after optimisation, or `std::bit_cast` in C++20. Projects like the Linux kernel switch the rule off with `-fno-strict-aliasing`.
? {2-3*} What does restrict do?
! It is a C99 promise from me to the compiler: during the life of this pointer, the object is accessed only through it. Then the compiler can keep values in registers and use vector instructions without checking for overlap.

If the promise is wrong, the behaviour is undefined. `memcpy` has `restrict` parameters, which is why overlapping areas need `memmove`. C++ has no standard `restrict`, but compilers offer `__restrict`.
? {2-3} What makes C++ code cache-friendly?
! Data that is used together lies together, and is read in order. `std::vector` instead of `std::list`, objects by value instead of pointers to single heap blocks, small structs without holes, and hot fields separate from cold ones.

For loops that need one field of many objects, a separate array for each field helps. In my test, adding one value from 64-byte structs took more than four times as long as from a plain array. For threads, I keep counters of different threads on different lines with `alignas(64)`.
? {2-3*} What does the C++ memory model give you with atomics?
! It defines when a write in one thread is visible in another. Without synchronisation, two accesses of which one is a write are a data race, and that is undefined.

`release` on a store and `acquire` on the load that reads it create an order: everything written before the store is visible after the load. `relaxed` gives only atomicity, enough for counters. `seq_cst` is the default and adds one global order. I start with a mutex or the default and use weaker orders only after measuring.
? {2-3} How does exception handling work, and what does it cost?
! The compiler writes tables that say which cleanup and which `catch` belong to each code region. On `throw`, the runtime walks up the stack to find a handler, then runs the destructors of all frames in between, then enters the handler.

The path without an exception costs almost nothing. A throw costs one to a few microseconds, about a thousand times a returned error code. So I use exceptions for rare failures and `std::optional` or `std::expected` for normal negative results. Some teams switch them off for predictable latency.
? {2-3} What is copy elision?
! The compiler builds the returned object directly in the place of the caller's variable, so neither copy nor move happens. For `return T{};` this is guaranteed since C++17. For a named local, `T t; return t;`, it is allowed and usual, but not guaranteed. If it is not done, the object is moved.

So I return large objects by value without fear. And I do not write `return std::move(t);`, because it prevents the elision.
? {2-3} make_shared or shared_ptr(new T): what is the difference?
! `make_shared` puts object and control block into one allocation: faster and close together. The separate form needs two.

The disadvantage of one block: its memory is only returned when the last `weak_ptr` is gone too. For very large objects with long-living weak pointers, I use the separate form. I also need it for a custom deleter.
? {2-3} Memory of a service stays high after a peak. Is it a leak?
! I compare what the allocator says is in use with RSS. If "in use" fell and RSS did not, it is not a leak. Pages can only be returned when they are completely free, and the heap end can be blocked by one small object.

I plan for the peak, try jemalloc, limit arenas, and separate short-lived from long-lived data. If "in use" itself grows with the traffic, I look for a leak with two heap profiles.
? {2-3} What is an ABI, and how do you break it?
! The agreement on the binary level: sizes, field offsets, registers for arguments, symbol names, vtable layout. Programs and shared libraries that were compiled separately depend on it.

I break it by adding a field to a public struct, changing a parameter type in C, adding a virtual function in the middle, or using another standard library setting. Nothing warns me, because the source still compiles. For stable libraries I expose only functions and opaque pointers with C linkage, and I raise the major version for a break.
? {2-3} Two threads increment two different counters and are slow. Why?
! The counters probably lie on the same 64-byte cache line. The hardware moves the whole line between the cores for each write, although the data is different. This is false sharing. In my test it was about four times slower.

I put each counter on its own line with `alignas(64)`, or let each thread count locally and add up at the end.
? {2-3} What is dangerous about capturing by reference in a lambda?
! The lambda stores an address. If it runs after the function has returned, for example in another thread or as a callback, the variable is gone. The compiler often gives no warning.

For lambdas that leave the function I capture by value, or move the object in: `[p = std::move(p)]`. Capturing `this` is the same problem. If the object can die first, I capture a `weak_ptr` and check it.
? {2-3} fork in a program with many threads: what is the problem?
! Only the calling thread exists in the child. If another thread held a lock, for example the one inside `malloc`, it stays locked in the child forever. So after `fork` I may call only async-signal-safe functions until `exec`.

`posix_spawn` avoids most of it. For large processes, copying the page tables also takes time, and pages written afterwards are copied. Redis shows this during snapshots.
? {2-3} How would you make a native parser for user files safe?
! Several layers. In the code: check every length against the bytes that are left, no recursion without a limit, limits for total size and memory. In testing: a fuzzer with ASan and UBSan that runs all the time, with old crash files as start.

In operation: a separate process without network and with few rights, limits for time and memory, and no endless retry of a file that kills workers. For new code I would propose Rust or another memory-safe language.
? {2-3} When would you choose C++ for a service?
! When I have measured that CPU time, memory or pauses decide the result: trading, game servers, video, search engines, storage. Or when the code must run as a library inside other programs.

Not when the service mostly waits for a database. Then the language changes a few percent, and I pay with longer development, harder hiring and memory bugs. Often the best answer is a normal service in Go, Java or Python that uses native components, and Rust as an alternative for new native code.
? {2-3} What is the difference between C++ and Rust in memory safety?
! Both free memory at a known time through destructors. C++ trusts me with lifetimes. Rust's compiler checks them: one owner, many readers or one writer, and no reference that lives longer than the value. Use after free and data races do not compile in safe code. Array access is checked at run time.

Rust has `unsafe` for the parts that cannot be proved, and leaks and deadlocks are still possible. C++ has far more existing libraries and code. For an existing C++ system I add tools and move new, exposed parts, such as parsers, first.
? {1-2} Implement `unique_ptr`. Which parts matter?
! Copy constructor and copy assignment are deleted. The move takes the pointer and leaves null behind, and it is `noexcept`. The destructor calls the deleter only if the pointer is not null.

`reset` stores the new pointer before it deletes the old one, and the move assignment must survive a move to itself. An empty deleter should cost no memory, for example with `[[no_unique_address]]`.
? {1-2} Why does `push_back` double the capacity?
! Growing by a factor makes the total copy work proportional to n, so one push costs O(1) on average. Growing by a fixed number would cost O(n²) in total.

The factor is a choice: 2 in GCC and Clang, 1.5 in MSVC. A smaller factor wastes less memory and can reuse old blocks. If I know the number, I call `reserve`.
? {1-2} Write `atoi` without undefined behaviour.
! Skip spaces, read one sign, then the digits. Before each step I check that `n * 10 + digit` still fits, by comparing with the limit divided by ten. A check after the multiplication is too late, because signed overflow is undefined.

I build the number as a negative one, because `INT_MIN` has no positive partner. And I cast to `unsigned char` before `isspace`.
? {1-2} When does `std::move` copy?
! When the object is `const`, or when the type has no move constructor. `std::move` is only a cast. `const T&&` does not fit `T(T&&)`, so the copy constructor is taken, without a warning.

The other way round, a parameter `T&& t` is an lvalue inside the function. I must write `std::move(t)` again.
? {1-2} A constructor throws. Is there a leak?
! The destructor of the object does not run, but finished members and base classes are destroyed. So members that manage themselves are safe, and a raw `new` stored in a pointer member leaks.

That is the reason for one resource per class, and for `make_unique` instead of `new`.
? {1-2} What is the danger of `std::string_view`?
! It does not own the text. If the string dies or reallocates, the view points to old memory. The typical bugs are a view of a temporary and a view that is stored in a class.

I use it for parameters, not for members or return values, unless the lifetime is clear. And it has no zero byte at the end, so it does not fit C functions.
? {2-3} Design a small `malloc`.
! A header in front of each block with its size and state. `malloc` rounds up for the alignment, looks for a free block, and splits it if the rest is useful. `free` marks the block and joins it with free neighbours on both sides.

Then I discuss the cost: lists by size against the long search, a tag at the end of a block to find the left neighbour, and a cache per thread against the lock.
? {2-3} What is type erasure, and how does `std::function` use it?
! One type on the outside, many types inside. The wrapper holds a pointer to a base with a virtual `call`, and a template class derived from it stores the real lambda.

The price is an indirect call that is rarely inlined, and an allocation for larger lambdas. Small ones are kept inside the object. For a parameter that is only called, a template is faster.
? {2-3} Your lock-free queue for one producer and one consumer gets a second producer. What breaks?
! Both producers read the same tail, write to the same slot, and one value is lost. It is a data race as well.

The simple cures are one queue per producer, or a mutex around `push`. A real multi-producer queue needs a compare-and-swap for the place and a sequence number in each slot, so that the consumer does not read a slot that is reserved but not yet written.
? {2-3} How do you write a generic container in C, and what do you lose against templates?
! With `void *`, element sizes and function pointers for hash and compare, or with macros that generate the code for each type. The first is one piece of machine code, the second is fast and hard to debug.

With `void *` the compiler cannot check types, and each compare is an indirect call. I also have to care for alignment, and document that pointers into the table are invalid after it grows.

@@sources
- C reference: arithmetic types, cppreference.com | https://en.cppreference.com/w/c/language/arithmetic_types
- std::shared_ptr, cppreference.com | https://en.cppreference.com/w/cpp/memory/shared_ptr
- C++ Core Guidelines | https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines
- Options that control optimization, GCC manual | https://gcc.gnu.org/onlinedocs/gcc/Optimize-Options.html
- Porting to GCC 8 (missing return) | https://gcc.gnu.org/gcc-8/porting_to.html
- Porting to GCC 4.8 (loops with undefined behaviour) | https://gcc.gnu.org/gcc-4.8/porting_to.html
- Dual ABI, libstdc++ manual | https://gcc.gnu.org/onlinedocs/libstdc++/manual/using_dual_abi.html
- x64 calling convention, Microsoft Learn | https://learn.microsoft.com/en-us/cpp/build/x64-calling-convention
- malloc.c, glibc 2.39 source | https://raw.githubusercontent.com/bminor/glibc/glibc-2.39/malloc/malloc.c
- Memory allocation tunables, glibc manual | https://sourceware.org/glibc/manual/latest/html_node/Memory-Allocation-Tunables.html
- mallopt(3), Linux manual page | https://man7.org/linux/man-pages/man3/mallopt.3.html
- jemalloc manual | https://jemalloc.net/jemalloc.3.html
- TCMalloc design | https://google.github.io/tcmalloc/design.html
- AddressSanitizer, Clang documentation | https://clang.llvm.org/docs/AddressSanitizer.html
- Valgrind quick start | https://valgrind.org/docs/manual/quick-start.html
- Memory optimization, Redis documentation | https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/
- nginx development guide (pools) | https://nginx.org/en/docs/dev/development_guide.html
- C-language functions, PostgreSQL documentation | https://www.postgresql.org/docs/current/xfunc-c.html
- How connections are established, PostgreSQL documentation | https://www.postgresql.org/docs/current/connect-estab.html
- Memory management, Python C API | https://docs.python.org/3/c-api/memory.html
- Foreign Function and Memory API, Oracle | https://docs.oracle.com/en/java/javase/22/core/foreign-function-and-memory-api.html
- The Heartbleed bug | https://www.heartbleed.com/
- OpenSSL fix for Heartbleed, commit | https://github.com/openssl/openssl/commit/96db9023b881d7cd9f379b0c154650d6c108e9a3
- Cloudflare parser bug, incident report | https://blog.cloudflare.com/incident-report-on-memory-leak-caused-by-cloudflare-parser-bug/
- CrowdStrike Channel File 291, root cause analysis | https://crowdstrike.com/wp-content/uploads/2024/08/Channel-File-291-Incident-Root-Cause-Analysis-08.06.2024.pdf
- GWP-ASan, LLVM documentation | https://llvm.org/docs/GwpAsan.html
- Indeterminate and erroneous values, C++ working draft | https://eel.is/c++draft/basic.indet
- C++26 status after the November 2026 meeting, Herb Sutter | https://herbsutter.com/2026/11/21/c26-is-done-again-trip-report-november-2026-iso-c-standards-meeting-buzios-brazil/
- Design (sendfile and TLS), Kafka documentation | https://kafka.apache.org/41/design/design/
- Unsafe Rust, The Rust Programming Language | https://doc.rust-lang.org/book/ch20-01-unsafe-rust.html
- CrowdStrike preliminary post incident review | https://www.crowdstrike.com/en-us/blog/falcon-content-update-preliminary-post-incident-report/
- Fun with NULL pointers, LWN | https://lwn.net/Articles/342330/
- Memory safety, Chromium project | https://www.chromium.org/Home/chromium-security/memory-safety/
- Eliminating memory safety vulnerabilities at the source, Google | https://security.googleblog.com/2024/09/eliminating-memory-safety-vulnerabilities-Android.html
- C++ interview questions, CoddyKit | https://www.coddykit.com/interview-questions/cpp.md
- C interview questions, CoddyKit | https://www.coddykit.com/interview-questions/c.md
- C programming interview questions, Hyring | https://hyring.com/jobseeker-toolkit/interview-questions/technical/c-programming
- C++ interview questions, Devinterview | https://github.com/Devinterview-io/cpp-interview-questions
- Interview questions: Coddy, C++ | https://coddy.tech/interview-questions/cpp
- Interview questions: PVS-Studio on its own C++ interviews | https://pvs-studio.com/en/blog/posts/cpp/0722/
- Interview questions: FACE Prep, C | https://faceprep.in/article/commonly-asked-technical-interview-questions-on-c-programming/
