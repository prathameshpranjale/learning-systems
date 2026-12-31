short: Bytecode is a compact list of simple instructions for a machine that exists only in software. An interpreter is the program that executes them one by one. Python and Java both work this way.
lessons: python/0, java/0, python/15
---
## In plain words
A cook gets a long recipe in a foreign language. Translating every sentence again each time the dish is ordered would be slow. So somebody translates it once into short numbered steps: "take egg", "break egg", "stir". From then on the cook only follows the steps.

Python does the same with your file. **Bytecode** is a list of small, simple instructions that a compiler makes from source code. It is made for a virtual machine, which means a processor that exists only as a program. The **interpreter** is that program: it reads one instruction, does the work, and goes to the next one.

## Why it exists
A program can run in two extreme ways, and both have a problem.

- **Work directly on the text.** The program would have to split the line `total = price * n` into words again on every round of a loop. Most of the time would go into reading, not into calculating.
- **Compile to machine code before the start.** This gives the fastest program. But machine code fits only one kind of processor and operating system. The compiler also needs to know the types to make good code, and in Python the type of `price` is known only while the program runs.

Bytecode is the middle way. The text is analysed once. The result is small, easy to execute, and the same for every processor. Only the interpreter must be ported to a new processor. The price is speed: one small addition costs many machine instructions, because the interpreter must first find out what to do.

## How it works
```flow
source text > tokens > syntax tree > bytecode > interpreter loop
```

1. The compiler reads the source and builds a tree that shows what belongs to what.
2. It walks through the tree and writes instructions. In CPython, the normal Python, each instruction has 2 bytes: one byte for the operation (the **opcode**) and one byte for its argument. An argument above 255 needs a helper instruction, `EXTENDED_ARG`, in front. Some instructions are followed by a few extra bytes, where the interpreter keeps notes for later runs.
3. The interpreter starts a loop. It holds an **instruction pointer**, the position of the next instruction.
4. In each round it reads the opcode, jumps to the C code for this opcode, and moves the pointer forward. This step is called **dispatch**.

### Where the values are
CPython is a **stack machine**. An instruction takes its inputs from the top of a small stack of values and puts its result back there. The instruction therefore does not need to say where its inputs are. Do not mix this stack up with the [[stack-memory|call stack]].

```layers
Local variables | numbered places: 0 price, 1 n, 2 total
Value stack | inputs and results of the current instructions
Instruction pointer | the position of the next instruction
```

These three parts together are the **frame** of one function call. Each call gets its own frame.

### A jump
There is no `if` in bytecode. A comparison leaves true or false on the stack. The next instruction takes this value and either continues, or changes the instruction pointer. A loop is a jump backwards.

## Worked example
The function gives a discount of 10 for totals above 100:

```python
def pay(price, n):
    total = price * n
    if total > 100:
        total = total - 10
    return total
```

Here is `pay(30, 4)`, with simplified instruction names. The top of the stack is on the right.

| Position | Instruction | Stack afterwards | total |
|---|---|---|---|
| 0 | LOAD price | 30 | |
| 1 | LOAD n | 30, 4 | |
| 2 | MUL | 120 | |
| 3 | STORE total | empty | 120 |
| 4 | LOAD total | 120 | 120 |
| 5 | PUSH 100 | 120, 100 | 120 |
| 6 | GT | 1 (true) | 120 |
| 7 | JUMP_IF_FALSE 12 | empty, no jump | 120 |
| 8 | LOAD total | 120 | 120 |
| 9 | PUSH 10 | 120, 10 | 120 |
| 10 | SUB | 110 | 120 |
| 11 | STORE total | empty | 110 |
| 12 | LOAD total | 110 | 110 |
| 13 | RETURN | | |

That is 14 instructions. `pay(10, 4)` gives 40, so position 7 jumps to 12. Positions 8 to 11 are skipped, and only **10** instructions run.

The stack never holds more than 2 values. The compiler can work this out in advance. CPython stores it as `co_stacksize`, and for this function it is 2 as well. So the memory for a call has a known size.

`python -m dis file.py` shows the real bytecode. CPython 3.14 merges the first two loads into one instruction, `LOAD_FAST_BORROW_LOAD_FAST_BORROW`, because this pair is so common.

## In code
This is a simulation of an interpreter for the example. The program is an array of bytes, one opcode and one argument per instruction, as in CPython. The first call prints every step.

```python
LOAD, PUSH, STORE, MUL, SUB, GT, JUMP_IF_FALSE, RETURN = range(8)
NAMES = ["LOAD", "PUSH", "STORE", "MUL", "SUB", "GT", "JUMP_IF_FALSE", "RETURN"]

CODE = bytes([
    LOAD, 0, LOAD, 1, MUL, 0, STORE, 2,                # total = price * n
    LOAD, 2, PUSH, 100, GT, 0, JUMP_IF_FALSE, 12,      # if total > 100:
    LOAD, 2, PUSH, 10, SUB, 0, STORE, 2,               #     total = total - 10
    LOAD, 2, RETURN, 0,                                # return total
])

def run(price, n, trace):
    slots, stack, at, count = [price, n, 0], [], 0, 0
    while True:
        op, arg = CODE[2 * at], CODE[2 * at + 1]       # fetch and decode
        here, at, count = at, at + 1, count + 1
        if op == LOAD:
            stack.append(slots[arg])
        elif op == PUSH:
            stack.append(arg)
        elif op == STORE:
            slots[arg] = stack.pop()
        elif op == JUMP_IF_FALSE:
            if stack.pop() == 0:
                at = arg                               # a jump only changes the position
        elif op == RETURN:
            print("result", stack.pop(), "after", count, "instructions")
            return
        else:
            b, a = stack.pop(), stack.pop()            # the right operand is on top
            stack.append(a * b if op == MUL else a - b if op == SUB else int(a > b))
        if trace:
            print(here, NAMES[op], arg, "[" + " ".join(map(str, stack)) + "]")

run(30, 4, True)
run(10, 4, False)
```

```java
import java.util.*;
import java.util.stream.Collectors;

public class Main {
    enum Op { LOAD, PUSH, STORE, MUL, SUB, GT, JUMP_IF_FALSE, RETURN }

    static final byte[] CODE = {       // each opcode is the position of its name in Op
        0, 0, 0, 1, 3, 0, 2, 2,        // total = price * n
        0, 2, 1, 100, 5, 0, 6, 12,     // if total > 100:
        0, 2, 1, 10, 4, 0, 2, 2,       //     total = total - 10
        0, 2, 7, 0                     // return total
    };

    static void run(int price, int n, boolean trace) {
        int[] slots = {price, n, 0};
        var stack = new ArrayList<Integer>();
        int at = 0, count = 0;
        while (true) {
            Op op = Op.values()[CODE[2 * at]];         // fetch and decode
            int arg = CODE[2 * at + 1], here = at++;
            count++;
            switch (op) {
                case LOAD -> stack.add(slots[arg]);
                case PUSH -> stack.add(arg);
                case STORE -> slots[arg] = stack.removeLast();
                case JUMP_IF_FALSE -> { if (stack.removeLast() == 0) at = arg; }
                case RETURN -> {
                    System.out.println("result " + stack.removeLast() + " after " + count
                        + " instructions");
                    return;
                }
                case MUL, SUB, GT -> {
                    int b = stack.removeLast(), a = stack.removeLast(); // the right one is on top
                    stack.add(op == Op.MUL ? a * b : op == Op.SUB ? a - b : a > b ? 1 : 0);
                }
            }
            if (trace) System.out.println(here + " " + op + " " + arg + " ["
                + stack.stream().map(String::valueOf).collect(Collectors.joining(" ")) + "]");
        }
    }

    public static void main(String[] args) {
        run(30, 4, true);
        run(10, 4, false);
    }
}
```

```cpp
#include <iostream>
#include <vector>

enum Op : unsigned char { LOAD, PUSH, STORE, MUL, SUB, GT, JUMP_IF_FALSE, RETURN };
const char* const NAMES[] = {
    "LOAD", "PUSH", "STORE", "MUL", "SUB", "GT", "JUMP_IF_FALSE", "RETURN"};

const unsigned char CODE[] = {
    LOAD, 0, LOAD, 1, MUL, 0, STORE, 2,              // total = price * n
    LOAD, 2, PUSH, 100, GT, 0, JUMP_IF_FALSE, 12,    // if total > 100:
    LOAD, 2, PUSH, 10, SUB, 0, STORE, 2,             //     total = total - 10
    LOAD, 2, RETURN, 0,                              // return total
};

void run(int price, int n, bool trace) {
    int slots[] = {price, n, 0}, at = 0, count = 0;
    std::vector<int> stack;
    auto pop = [&] { int v = stack.back(); stack.pop_back(); return v; };
    while (true) {
        int op = CODE[2 * at], arg = CODE[2 * at + 1], here = at++;   // fetch and decode
        ++count;
        switch (op) {
            case LOAD: stack.push_back(slots[arg]); break;
            case PUSH: stack.push_back(arg); break;
            case STORE: slots[arg] = pop(); break;
            case JUMP_IF_FALSE: if (pop() == 0) at = arg; break;      // only the position changes
            case RETURN:
                std::cout << "result " << pop() << " after " << count << " instructions\n";
                return;
            default: {
                int b = pop(), a = pop();                             // the right operand is on top
                stack.push_back(op == MUL ? a * b : op == SUB ? a - b : a > b);
            }
        }
        if (!trace) continue;
        std::cout << here << " " << NAMES[op] << " " << arg << " [";
        for (size_t i = 0; i < stack.size(); ++i) std::cout << (i ? " " : "") << stack[i];
        std::cout << "]\n";
    }
}

int main() {
    run(30, 4, true);
    run(10, 4, false);
}
```

```go
package main

import "fmt"

const LOAD, PUSH, STORE, MUL, SUB, GT, JUMP_IF_FALSE, RETURN = 0, 1, 2, 3, 4, 5, 6, 7

var names = []string{"LOAD", "PUSH", "STORE", "MUL", "SUB", "GT", "JUMP_IF_FALSE", "RETURN"}

var code = []byte{
	LOAD, 0, LOAD, 1, MUL, 0, STORE, 2, // total = price * n
	LOAD, 2, PUSH, 100, GT, 0, JUMP_IF_FALSE, 12, // if total > 100:
	LOAD, 2, PUSH, 10, SUB, 0, STORE, 2, //     total = total - 10
	LOAD, 2, RETURN, 0, // return total
}

func run(price, n int, trace bool) {
	slots, stack, at := []int{price, n, 0}, []int{}, 0
	pop := func() int {
		v := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		return v
	}
	for count := 1; ; count++ {
		op, arg, here := code[2*at], int(code[2*at+1]), at // fetch and decode
		at++
		switch op {
		case LOAD:
			stack = append(stack, slots[arg])
		case PUSH:
			stack = append(stack, arg)
		case STORE:
			slots[arg] = pop()
		case JUMP_IF_FALSE:
			if pop() == 0 {
				at = arg // a jump only changes the position
			}
		case RETURN:
			fmt.Println("result", pop(), "after", count, "instructions")
			return
		default:
			b, a := pop(), pop() // the right operand is on top
			greater := min(max(a-b, 0), 1) // 1 if a > b, otherwise 0
			stack = append(stack, map[byte]int{MUL: a * b, SUB: a - b, GT: greater}[op])
		}
		if trace {
			fmt.Println(here, names[op], arg, stack)
		}
	}
}

func main() {
	run(30, 4, true)
	run(10, 4, false)
}
```

```js
const NAMES = ['LOAD', 'PUSH', 'STORE', 'MUL', 'SUB', 'GT', 'JUMP_IF_FALSE', 'RETURN'];
const [LOAD, PUSH, STORE, MUL, SUB, GT, JUMP_IF_FALSE, RETURN] = NAMES.keys();

const CODE = Uint8Array.of(
  LOAD, 0, LOAD, 1, MUL, 0, STORE, 2,              // total = price * n
  LOAD, 2, PUSH, 100, GT, 0, JUMP_IF_FALSE, 12,    // if total > 100:
  LOAD, 2, PUSH, 10, SUB, 0, STORE, 2,             //     total = total - 10
  LOAD, 2, RETURN, 0,                              // return total
);

function run(price, n, trace) {
  const slots = [price, n, 0], stack = [];
  let at = 0, count = 0;
  while (true) {
    const op = CODE[2 * at], arg = CODE[2 * at + 1], here = at++; // fetch and decode
    count++;
    switch (op) {
      case LOAD: stack.push(slots[arg]); break;
      case PUSH: stack.push(arg); break;
      case STORE: slots[arg] = stack.pop(); break;
      case JUMP_IF_FALSE: if (stack.pop() === 0) at = arg; break; // only the position changes
      case RETURN:
        console.log('result', stack.pop(), 'after', count, 'instructions');
        return;
      default: {
        const b = stack.pop(), a = stack.pop();                   // the right operand is on top
        stack.push(op === MUL ? a * b : op === SUB ? a - b : Number(a > b));
      }
    }
    if (trace) console.log(`${here} ${NAMES[op]} ${arg} [${stack.join(' ')}]`);
  }
}

run(30, 4, true);
run(10, 4, false);
```

```output
0 LOAD 0 [30]
1 LOAD 1 [30 4]
2 MUL 0 [120]
3 STORE 2 []
4 LOAD 2 [120]
5 PUSH 100 [120 100]
6 GT 0 [1]
7 JUMP_IF_FALSE 12 []
8 LOAD 2 [120]
9 PUSH 10 [120 10]
10 SUB 0 [110]
11 STORE 2 []
12 LOAD 2 [110]
result 110 after 14 instructions
result 40 after 10 instructions
```

**What differs between the languages.** The five programs do the same work, but they are executed differently. C++ and Go are compiled to machine code, so here one interpreter runs on the processor. Python runs bytecode, so the Python version is an interpreter inside an interpreter. Java and JavaScript also begin with bytecode, but their engines translate hot code to machine code while it runs. See [[jit]]. Java's `byte` is signed and ends at 127, so an argument of 200 would need `& 0xff`.

## What goes wrong
- **An old `.pyc` file is used.** Python stores the bytecode of imported modules in `__pycache__`. By default it compares only the time (in seconds) and the size of the source. Some build tools set the same time on every file. A change that keeps the size, such as `10` to `20`, is then not seen. Fix: `python -m compileall --invalidation-mode checked-hash src`. Python then compares a hash of the content. (`src` is your source folder. Without a folder, subfolders are not compiled.)
- **Every start is slow.** In a container with a read-only file system, the `.pyc` files cannot be written, and Python compiles your modules again at every start. There is no error message. Fix: run `python -m compileall src` while you build the image.
- **"It compiled, so the names are right."** The compiler checks only the grammar. A typing mistake in a rare branch gives a `NameError` only when this line runs. Fix: a linter and tests.
- **UnboundLocalError.** The compiler decides once per function which names are local. If a function assigns `limit` anywhere, `limit` is local everywhere in it, also in lines above. Fix: use another name, or `global` or `nonlocal` if you really mean the outer one.

## One level deeper
**Real bytecode changes itself.** The instruction `BINARY_OP` must work for numbers, strings and your own classes. Since version 3.11, CPython watches the types that arrive. If `price * n` sees two integers again and again, it writes `BINARY_OP_MULTIPLY_INT` in the same place. This version makes a cheap check and then multiplies directly. If the check fails, the general version does the work. This is called **specialisation**. You can see it with `dis.dis(pay, adaptive=True)` after some calls.

**Stack or registers.** The JVM and CPython use a stack. Lua 5 and the first stage of V8, the JavaScript engine in Node, use registers: numbered places that an instruction names directly. A register machine needs fewer, but longer instructions. Fewer instructions mean fewer dispatches, and dispatch is expensive because the [[cpu-pipeline|processor must guess]] the next jump.

**Portable does not mean stable.** A Java class file from an old version runs on a newer JVM. That is a promise. Python makes no such promise: the bytecode may change with every minor version such as 3.13 to 3.14. The file name therefore contains the version, as in `shop.cpython-314.pyc`.

**Trust.** The JVM verifies a class file from outside before it runs. For example, it proves that the stack cannot run empty. CPython has no such check, and wrong bytecode can crash the process. So a `.pyc` file from a stranger is as dangerous as any other program.

**The very good answer:** "interpreted" and "compiled" describe an implementation, not a language. CPython compiles and then interprets. PyPy runs the same Python code with a JIT compiler.

## Check yourself
? Is Python compiled or interpreted?
! Both. CPython first compiles the source to bytecode. Then an interpreter, written in C, executes this bytecode. No machine code is made by default.

? What does a `.pyc` file make faster, and what not?
! It makes the start faster, because reading, analysing and compiling the source is skipped. The code itself runs at the same speed, because the same bytecode is executed.

? Why is `a + b` in CPython much slower than in C++?
! The C++ compiler knows the types and writes one machine instruction. The interpreter reads the opcode, jumps to its code, checks the types of both objects, adds, and usually creates a new object for the result. Specialisation makes the type check cheaper but does not remove the rest.

? A function crashes with UnboundLocalError in its first line, `print(limit)`, although `limit` exists in the module. Why?
! Somewhere later the function assigns to `limit`. The compiler saw this and made `limit` a local variable for the whole function. In the first line this local place is still empty, so the module's value is never looked at.
