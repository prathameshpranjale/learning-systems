short: The call stack is the memory where each running function keeps its local variables and the address to return to. A call adds a frame, a return removes it, and the total size is limited.
lessons: c-cpp/3, java/2
---
## In plain words
You read a letter and find a word that you do not know. You lay the letter on the desk and open a dictionary on top of it. The explanation contains another unknown word, so you put a second book on top. When a book has answered your question, you remove it, and below it you find the page where you stopped.

The **call stack** works the same way. It is a region of memory in which each function call gets its own part, a **stack frame**, on top of the frame of its caller. The frame holds the local variables and the place where the caller continues. The last frame added is always the first one removed.

## Why it exists
Each function needs memory for its variables. The simplest plan is one fixed place per function. Early Fortran systems did this. It breaks as soon as a function calls itself, because the second call overwrites the variables of the first. It also breaks with threads, when two of them run the same function.

A second plan is to ask a general allocator for memory at each call. This works, but costs a search and some bookkeeping each time.

The stack uses one observation: calls end in the opposite order in which they start. So no search is needed. "Allocate" means move one number down, and "free" means move it back.

## How it works
The processor has a register for the end of the stack, the **stack pointer** (`rsp` on x86-64). On all common systems the stack grows toward lower addresses.

```layers
main | its locals, highest address
return address | where main continues
checkout | locals of checkout
return address | where checkout continues
price | locals of price, the stack pointer is here
free space | next call goes here
guard page | no access allowed, lowest address
```

### One call
1. The caller puts the arguments into registers. When there are too many, the rest go on the stack.
2. The `call` instruction pushes the address of the next instruction, the **return address**, and jumps.
3. The function subtracts the size of its locals from the stack pointer. The frame now exists. Nothing is cleared, so a variable without a start value holds old bytes.
4. The function runs. It finds each local at a fixed distance from the stack pointer.
5. It puts the result into a register and moves the stack pointer back.
6. The `ret` instruction takes the return address from the stack and jumps there.

The old frame is not erased. Its bytes stay until the next call writes over them. This is why a [[pointer]] to a local variable of a finished function sometimes *seems* to work.

### Limits
Each [[thread]] has its own stack. The main thread of a Linux process usually gets up to 8 MB, a Windows program built with Microsoft's tools 1 MB. This is address space. The system adds physical memory only when a page is touched for the first time ([[page-fault]]).

Below the stack of a thread lies a **guard page** that nobody may touch. Too many frames run into it, and the program gets a **stack overflow**. A guard page is often only 4 KB, so a very large local array could jump over it. The option `-fstack-clash-protection` of GCC and Clang prevents this by touching each page in order.

## Worked example
The function `sum(n)` returns `n + sum(n - 1)`, and `sum(0)` returns 0. Assume that each call uses 48 bytes (0x30), with the return address included. The stack pointer starts at 0x2000.

| Event | Stack pointer | Frames of `sum` |
|---|---|---|
| before the call | 0x2000 | 0 |
| call `sum(3)` | 0x1FD0 | 1 |
| call `sum(2)` | 0x1FA0 | 2 |
| call `sum(1)` | 0x1F70 | 3 |
| call `sum(0)` | 0x1F40 | 4 |
| return 0 | 0x1F70 | 3 |
| return 1 + 0 = 1 | 0x1FA0 | 2 |
| return 2 + 1 = 3 | 0x1FD0 | 1 |
| return 3 + 3 = 6 | 0x2000 | 0 |

No addition happens on the way down. All four frames must exist at the same time, because each one waits for the result of the next.

Now the limit. 8 MB is 8,388,608 bytes. Divided by 48, that is about **174,762** calls. With a stack of 1 MB it is about 21,845. So the same code works for `n` = 100,000 on the first system and dies on the second.

## In code
First, a small [[recursion]] shows when frames appear and vanish. Then the same sum for one million uses a list on the heap as its own stack. A recursion of that depth would fail in most of these languages.

```python
frames = 0

def total(n):
    global frames
    frames += 1
    print("  " * frames + f"call total({n}), frames: {frames}")
    result = 0 if n == 0 else n + total(n - 1)   # this frame waits here
    print("  " * frames + f"return {result}")
    frames -= 1
    return result

def total_own_stack(n):
    waiting, result, most = [], 0, 0
    while n > 0:                                 # the way down
        waiting.append(n)
        n -= 1
    most = len(waiting)
    while waiting:                               # the way back
        result += waiting.pop()
    return result, most

print("total(3) =", total(3))
result, most = total_own_stack(1_000_000)
print("own stack:", result, "with", most, "waiting entries")
```

```java
import java.util.ArrayDeque;

public class Main {
    static int frames = 0;

    static long total(int n) {
        frames++;
        String indent = "  ".repeat(frames);
        System.out.println(indent + "call total(" + n + "), frames: " + frames);
        long result = n == 0 ? 0 : n + total(n - 1);   // this frame waits here
        System.out.println(indent + "return " + result);
        frames--;
        return result;
    }

    static void totalOwnStack(int n) {
        var waiting = new ArrayDeque<Integer>();       // lives on the heap
        for (; n > 0; n--) waiting.push(n);            // the way down
        int most = waiting.size();
        long result = 0;
        while (!waiting.isEmpty()) result += waiting.pop();   // the way back
        System.out.println("own stack: " + result + " with " + most + " waiting entries");
    }

    public static void main(String[] args) {
        System.out.println("total(3) = " + total(3));
        totalOwnStack(1_000_000);
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>

int frames = 0;

long long total(int n) {
    frames++;
    std::string indent(2 * frames, ' ');
    std::cout << indent << "call total(" << n << "), frames: " << frames << "\n";
    long long result = n == 0 ? 0 : n + total(n - 1);   // this frame waits here
    std::cout << indent << "return " << result << "\n";
    frames--;
    return result;
}

void total_own_stack(int n) {
    std::vector<int> waiting;                 // the elements live on the heap
    for (; n > 0; n--) waiting.push_back(n);  // the way down
    size_t most = waiting.size();
    long long result = 0;
    while (!waiting.empty()) {                // the way back
        result += waiting.back();
        waiting.pop_back();
    }
    std::cout << "own stack: " << result << " with " << most << " waiting entries\n";
}

int main() {
    long long small = total(3);
    std::cout << "total(3) = " << small << "\n";
    total_own_stack(1'000'000);
}
```

```go
package main

import (
	"fmt"
	"strings"
)

var frames = 0

func total(n int) int {
	frames++
	indent := strings.Repeat("  ", frames)
	fmt.Printf("%scall total(%d), frames: %d\n", indent, n, frames)
	result := 0
	if n > 0 {
		result = n + total(n-1) // this frame waits here
	}
	fmt.Printf("%sreturn %d\n", indent, result)
	frames--
	return result
}

func totalOwnStack(n int) {
	var waiting []int
	for ; n > 0; n-- { // the way down
		waiting = append(waiting, n)
	}
	most, result := len(waiting), 0
	for len(waiting) > 0 { // the way back
		last := len(waiting) - 1
		result += waiting[last]
		waiting = waiting[:last]
	}
	fmt.Println("own stack:", result, "with", most, "waiting entries")
}

func main() {
	fmt.Println("total(3) =", total(3))
	totalOwnStack(1_000_000)
}
```

```js
let frames = 0;

function total(n) {
  frames++;
  const indent = '  '.repeat(frames);
  console.log(`${indent}call total(${n}), frames: ${frames}`);
  const result = n === 0 ? 0 : n + total(n - 1); // this frame waits here
  console.log(`${indent}return ${result}`);
  frames--;
  return result;
}

function totalOwnStack(n) {
  const waiting = [];                     // lives on the heap
  for (; n > 0; n--) waiting.push(n);     // the way down
  const most = waiting.length;
  let result = 0;
  while (waiting.length > 0) result += waiting.pop(); // the way back
  console.log('own stack:', result, 'with', most, 'waiting entries');
}

console.log('total(3) =', total(3));
totalOwnStack(1_000_000);
```

```output
  call total(3), frames: 1
    call total(2), frames: 2
      call total(1), frames: 3
        call total(0), frames: 4
        return 0
      return 1
    return 3
  return 6
total(3) = 6
own stack: 500000500000 with 1000000 waiting entries
```

**What differs between the languages.** The result of a too deep recursion is different everywhere. Python stops at 1,000 frames by default with a `RecursionError`. Java throws a `StackOverflowError`, and Node a `RangeError`. All three can be caught. In C and C++ the process is killed, without an exception. In Go the stack grows up to 1 GB on 64-bit systems, and then the whole program ends. No `recover` can stop that.

## What goes wrong
- **Recursion depth comes from the input.** A JSON text with 200,000 opening brackets kills a recursive parser. Count the depth and refuse more than a fixed limit, or use your own stack as above.
- **A large local array.** `char buffer[4'000'000];` works on a main thread with 8 MB and crashes on a thread with a smaller stack. Put large buffers on the [[heap-memory|heap]].
- **Returning the address of a local.** The frame is gone, and the next call overwrites it. Compilers warn in simple cases. Return the value itself.
- **Too many threads.** 5,000 threads with 1 MB each reserve about 5 GB of address space, and the touched part is real memory. Use a pool, or something lighter such as a [[coroutine]].

| Choose | When |
|---|---|
| Stack | Small data, size known, needed only until the function returns |
| Heap | Large data, size known only at run time, or it must outlive the function |

## One level deeper
**A system can move stacks.** A thread of the operating system has a fixed maximum size. Go starts each goroutine with a small stack, typically 2 KB. Compiled code checks at the start of most functions whether enough room is left. If not, the runtime allocates a stack of double size, copies all frames, and corrects the pointers into them. Virtual threads in Java save their frames as objects on the heap while they wait. Both make a million waiting tasks possible.

**The compiler decides what is really on the stack.** With optimisation, many locals live only in registers, and small functions are inserted into their caller, so they have no frame. In Go, `return &x` is legal: *escape analysis* sees that `x` outlives the function and places it on the heap.

**The return address is a target.** It lies in writable memory near your arrays. A write past the end of a local array can change where the function returns. Compilers therefore put a secret value, the **canary**, between the arrays and the return address and check it before `ret`. Newer processors also keep a second, protected copy of return addresses, the *shadow stack*.

**Profilers read the stack.** They follow the chain of frames to learn who called whom. Compilers often drop the register that makes this chain easy (`-fomit-frame-pointer`). Since Fedora 38 and Ubuntu 24.04, these systems build their packages with this register kept, because good profiles are worth the small cost.

## Check yourself
? What is in a stack frame?
! The return address, saved registers of the caller, and those local variables that do not fit into registers. Some arguments can be there too.

? Why is stack allocation faster than `malloc`?
! It only subtracts a number from a register. There is no search, no list and no lock, and the memory at the top of the stack is usually already in the processor cache.

? A recursive function works in all tests on the main thread. In a worker thread it crashes with the same input. What do you suspect?
! The worker has a smaller stack. Find out its size and the frame size. Then limit the depth, move large locals to the heap, or give the thread a larger stack.

? A function returns the address of a local variable. The caller prints the correct value once, and then garbage. Why?
! Returning does not erase the frame. The first read may still find the old bytes. The call that prints uses the same memory for its own frames, so the next read sees other data. It was undefined behaviour from the first read on.
