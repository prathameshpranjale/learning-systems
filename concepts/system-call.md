short: A system call is a controlled jump from a program into the kernel. The program uses it to ask for things that it may not do itself: read a file, send data, start a thread, get memory.
lessons: concurrency/1, linux/10, linux/22
---
## In plain words
In a bank, you do not walk into the vault. You fill in a form with a number for the kind of request, and push it through the window. A clerk checks the form, checks your account, does the work behind the glass, and gives you a result. You never touch the money directly, and the rules cannot be skipped.

The program is the customer. The kernel, the core of the operating system, is the clerk. A **system call**, or syscall, is the form: a request with a number and some arguments. The CPU moves to a mode with more rights, runs kernel code at one fixed entry point, and then returns to the program.

## Why it exists
Imagine that every program could talk to the disk directly. One bug could overwrite the files of all users. A program could read the memory of another one, or switch off the timer and keep the CPU forever.

So the CPU has at least two levels of rights:

- In **user mode**, instructions that control hardware or memory maps are forbidden.
- In **kernel mode**, everything is allowed.

Your [[process|process]] runs in user mode. But it still needs files and networks. A normal function call into the kernel would be unsafe, because the caller could jump past the checks. The CPU therefore offers a special instruction that does two things as one step: it raises the rights **and** jumps to an address that only the kernel can choose.

## How it works
This is `write(1, "hello", 5)` on Linux with an x86-64 CPU:

```seq
Program -> C library: write(1, buf, 5)
C library -> Kernel: rax = 1, then syscall
note: The CPU is in kernel mode now
Kernel -> Kernel: look up number 1
Kernel -> Kernel: check descriptor and address
Kernel -> Driver: copy 5 bytes
Driver --> Kernel: done
Kernel --> C library: rax = 5, user mode again
C library --> Program: 5
```

1. The C library puts the **number** of the call into the register `rax`. For `write` it is 1. The arguments go into `rdi`, `rsi`, `rdx`, `r10`, `r8` and `r9`, so there are at most six.
2. The instruction `syscall` changes the mode and jumps to the kernel entry.
3. The kernel saves the user registers and changes to a separate kernel stack.
4. It uses the number as an index into the **system call table** and calls that function.
5. The function checks everything. A pointer from a program can be wrong or hostile, so the kernel copies the data with special functions that notice bad addresses.
6. The result goes into `rax`. A value from -1 to -4095 means an error. The C library turns -9 into the return value -1 and `errno = EBADF`.

### It may sleep, or not
If the result is ready, the same [[thread|thread]] simply returns. This is only a **mode switch**. If the data is not there yet, for example in `read` on an empty socket, the kernel puts the thread to sleep and runs another one. Only then is there also a [[context-switch]].

## Worked example
A program writes 100 log lines of 20 bytes. Assume 0.2 µs for one entry into the kernel, a typical size on a modern machine.

| Version | System calls | Cost of the entries |
|---|---|---|
| One call per byte | 2,000 | 400 µs |
| One call per line | 100 | 20 µs |
| Buffer of 512 bytes | 4 | 0.8 µs |

Why 4? Here the program sends only complete lines. A buffer of 512 bytes holds 25 of them, because 25 × 20 = 500. And 100 / 25 = 4. A real buffer often fills up to the last byte and cuts a line in two. The result is the same: 2,000 / 512 = 3.9, so 4 calls.

The bytes are the same in all versions. Only the number of trips changes. This is why `BufferedWriter` in Java and `bufio.Writer` in Go collect data first. `stdout` in C does it too when it goes to a file or a pipe. On a terminal it normally sends each line. The price: if the process is killed, lines that are still in the buffer are lost.

## In code
This is a **simulation**: a small kernel with a mode, a table of calls and checks. It shows what a direct access does, how errors come back, and what a buffer saves.

```python
class Kernel:
    def __init__(self):
        self.mode, self.entries, self.device = "user", 0, 0
        self.table = {1: self.write}            # number -> function

    def hardware(self, count):
        if self.mode != "kernel":
            return "protection fault"           # the CPU refuses, not the kernel
        self.device += count
        return "ok"

    def write(self, fd, addr, count):
        if fd not in (1, 2):
            return -9                           # EBADF: not an open file
        if addr < 0 or addr + count > len(memory):
            return -14                          # EFAULT: never trust a pointer
        self.hardware(count)
        return count

    def syscall(self, number, *args):
        self.mode = "kernel"
        self.entries += 1
        call = self.table.get(number)
        result = call(*args) if call else -38   # ENOSYS: no such call
        self.mode = "user"
        return result

memory = bytearray(4096)
k = Kernel()
print("direct access:", k.hardware(5))
print("write:", k.syscall(1, 1, 0, 5))
print("bad descriptor:", k.syscall(1, 77, 0, 5))
print("bad address:", k.syscall(1, 1, 4094, 5))
print("bad number:", k.syscall(999, 1, 0, 5))

def log(size):                                  # 100 lines of 20 bytes, buffer of this size
    k.entries, lines = 0, size // 20            # complete lines that fit
    for first in range(0, 100, lines):
        k.syscall(1, 1, 0, 20 * min(lines, 100 - first))    # one trip for many lines
    print(f"buffer {size}: {k.entries} entries")

log(20)
log(512)
```

```java
public class Main {
    static final byte[] memory = new byte[4096];
    static String mode = "user";
    static int entries = 0, device = 0;

    static String hardware(int count) {
        if (!mode.equals("kernel")) return "protection fault";  // the CPU refuses
        device += count;
        return "ok";
    }

    static int write(int fd, int addr, int count) {
        if (fd != 1 && fd != 2) return -9;                      // EBADF: not an open file
        if (addr < 0 || addr + count > memory.length) return -14; // EFAULT: never trust a pointer
        hardware(count);
        return count;
    }

    static int syscall(int number, int fd, int addr, int count) {
        mode = "kernel";
        entries++;
        int result = switch (number) {                          // the system call table
            case 1 -> write(fd, addr, count);
            default -> -38;                                     // ENOSYS: no such call
        };
        mode = "user";
        return result;
    }

    static void log(int size) {               // 100 lines of 20 bytes, buffer of this size
        entries = 0;
        int lines = size / 20;                // complete lines that fit
        for (int first = 0; first < 100; first += lines)
            syscall(1, 1, 0, 20 * Math.min(lines, 100 - first)); // one trip for many lines
        System.out.println("buffer " + size + ": " + entries + " entries");
    }

    public static void main(String[] args) {
        System.out.println("direct access: " + hardware(5));
        System.out.println("write: " + syscall(1, 1, 0, 5));
        System.out.println("bad descriptor: " + syscall(1, 77, 0, 5));
        System.out.println("bad address: " + syscall(1, 1, 4094, 5));
        System.out.println("bad number: " + syscall(999, 1, 0, 5));
        log(20);
        log(512);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>

constexpr int MEMORY = 4096;                     // size of the user memory
enum class Mode { user, kernel };
Mode mode = Mode::user;
int entries = 0, device = 0;

std::string hardware(int count) {
    if (mode != Mode::kernel) return "protection fault";   // the CPU refuses
    device += count;
    return "ok";
}

int sys_write(int fd, int addr, int count) {
    if (fd != 1 && fd != 2) return -9;                     // EBADF: not an open file
    if (addr < 0 || addr + count > MEMORY) return -14;     // EFAULT: never trust a pointer
    hardware(count);
    return count;
}

int syscall(int number, int fd, int addr, int count) {
    mode = Mode::kernel;
    entries++;
    int result = number == 1 ? sys_write(fd, addr, count)  // the system call table
                             : -38;                        // ENOSYS: no such call
    mode = Mode::user;
    return result;
}

void log_lines(int size) {                // 100 lines of 20 bytes, buffer of this size
    entries = 0;
    int lines = size / 20;                // complete lines that fit
    for (int first = 0; first < 100; first += lines)
        syscall(1, 1, 0, 20 * std::min(lines, 100 - first));   // one trip for many lines
    std::cout << "buffer " << size << ": " << entries << " entries\n";
}

int main() {
    std::cout << "direct access: " << hardware(5) << "\n";
    std::cout << "write: " << syscall(1, 1, 0, 5) << "\n";
    std::cout << "bad descriptor: " << syscall(1, 77, 0, 5) << "\n";
    std::cout << "bad address: " << syscall(1, 1, 4094, 5) << "\n";
    std::cout << "bad number: " << syscall(999, 1, 0, 5) << "\n";
    log_lines(20);
    log_lines(512);
}
```

```go
package main

import "fmt"

const memory = 4096 // size of the user memory
var kernelMode, entries, device = false, 0, 0
var table = map[int]func(fd, addr, count int) int{1: write}

func hardware(count int) string {
	if !kernelMode {
		return "protection fault" // the CPU refuses, not the kernel
	}
	device += count
	return "ok"
}

func write(fd, addr, count int) int {
	if fd != 1 && fd != 2 {
		return -9 // EBADF: not an open file
	}
	if addr < 0 || addr+count > memory {
		return -14 // EFAULT: never trust a pointer
	}
	hardware(count)
	return count
}

func syscall(number, fd, addr, count int) int {
	kernelMode = true
	defer func() { kernelMode = false }()
	entries++
	if table[number] == nil {
		return -38 // ENOSYS: no such call
	}
	return table[number](fd, addr, count)
}

func logLines(size int) { // 100 lines of 20 bytes, buffer of this size
	entries = 0
	lines := size / 20 // complete lines that fit
	for first := 0; first < 100; first += lines {
		syscall(1, 1, 0, 20*min(lines, 100-first)) // one trip for many lines
	}
	fmt.Printf("buffer %d: %d entries\n", size, entries)
}

func main() {
	fmt.Println("direct access:", hardware(5))
	fmt.Println("write:", syscall(1, 1, 0, 5))
	fmt.Println("bad descriptor:", syscall(1, 77, 0, 5))
	fmt.Println("bad address:", syscall(1, 1, 4094, 5))
	fmt.Println("bad number:", syscall(999, 1, 0, 5))
	logLines(20)
	logLines(512)
}
```

```js
const memory = new Uint8Array(4096);
let mode = 'user', entries = 0, device = 0;

function hardware(count) {
  if (mode !== 'kernel') return 'protection fault'; // the CPU refuses, not the kernel
  device += count;
  return 'ok';
}

function write(fd, addr, count) {
  if (fd !== 1 && fd !== 2) return -9;              // EBADF: not an open file
  if (addr < 0 || addr + count > memory.length) return -14; // EFAULT: never trust a pointer
  hardware(count);
  return count;
}

const table = new Map([[1, write]]);                // number -> function

function syscall(number, ...args) {
  mode = 'kernel';
  entries++;
  const call = table.get(number);
  const result = call ? call(...args) : -38;        // ENOSYS: no such call
  mode = 'user';
  return result;
}

console.log('direct access:', hardware(5));
console.log('write:', syscall(1, 1, 0, 5));
console.log('bad descriptor:', syscall(1, 77, 0, 5));
console.log('bad address:', syscall(1, 1, 4094, 5));
console.log('bad number:', syscall(999, 1, 0, 5));

function log(size) {                                // 100 lines of 20 bytes
  const lines = Math.floor(size / 20);              // complete lines that fit
  entries = 0;
  for (let first = 0; first < 100; first += lines) {
    syscall(1, 1, 0, 20 * Math.min(lines, 100 - first)); // one trip for many lines
  }
  console.log(`buffer ${size}: ${entries} entries`);
}

log(20);
log(512);
```

```output
direct access: protection fault
write: 5
bad descriptor: -9
bad address: -14
bad number: -38
buffer 20: 100 entries
buffer 512: 4 entries
```

**What differs between the languages.** In real programs, the difference is who makes the call and how you see an error. C and C++ go through the C library and return -1 with `errno`. Python raises `OSError`, Java throws `IOException`, Node gives an error with a `code` such as `EBADF`. On Linux, Go normally runs the `syscall` instruction itself, without the C library, and returns an `error` value.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| High CPU time in `sy`, low speed | Very many tiny reads or writes | Buffer, or use `readv`, `writev` and `sendfile` |
| A file or message is cut | `write` may accept fewer bytes than you gave | Loop until all bytes are written |
| Error `EINTR` | A [[signals\|signal]] interrupted a waiting call | Try again. Python and Go do this for you |
| "Operation not permitted" only in a container | A right of root (a *capability*) is missing, or a filter for system calls (*seccomp*) blocks the call | Add only this one capability, or allow this one call in the profile |
| A program hangs with no CPU use | It sleeps inside a call | `strace -p PID` shows which one |

## One level deeper
**Some calls never enter the kernel.** Programs ask for the time very often. Linux therefore maps a small piece of code and data into each process, the **vDSO**. `clock_gettime` usually runs there completely in user mode and costs some tens of nanoseconds. `strace` does not show such a call.

**The entry became more expensive in 2018.** The Meltdown attack could read kernel memory from user mode. On affected CPUs, Linux now keeps two page tables per process and changes them at each entry and exit (page table isolation). Newer CPUs have a repair in hardware. See [[speculative-execution|speculative execution]].

**Fewer trips is the common idea** behind many designs. [[epoll|epoll]] asks about thousands of sockets in one call. `io_uring` goes further: program and kernel share two ring buffers, so one call can hand over many operations. With `mmap`, you read a file like memory, and a [[page-fault|page fault]] enters the kernel only when a page is not mapped yet.

**The table is also a security border.** All containers of a machine use the same kernel, through the same table of more than 300 calls. Docker's default seccomp profile blocks about 44 of them.

The subtle point: a system call is not the only way into the kernel. A page fault and an interrupt also enter it, but the program did not ask.

## Check yourself
? What is the difference between a system call and a normal function call?
! A function call stays in user mode and jumps to any address. A system call raises the rights of the CPU and can only enter the kernel at one fixed point. The kernel then checks the arguments before it acts.

? Is `printf` a system call?
! No. It is a library function that formats text into a buffer. Later the library calls `write`, which is the system call. Many `printf` calls can end in one `write`.

? Does every system call cause a context switch?
! No. It always changes the mode. The thread changes only if the call must wait, or if the scheduler decides that another thread should run.

? A tool that copies a file uses 90% of its CPU time in the kernel and is very slow. `strace -c` shows 40 million calls of `read`. What happened?
! It reads very few bytes per call, probably one at a time without a buffer. Read blocks of 64 KB or more, or use `copy_file_range` or `sendfile`, which copy inside the kernel.
