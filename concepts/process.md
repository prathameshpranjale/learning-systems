short: A process is a running program with its own memory, its own open files and a number, the PID. New ones are made with fork, get a new program with exec, and end in two steps: exit and wait.
lessons: linux/10, linux/2, linux/19, linux/11
---
## In plain words
Think of a recipe and a kitchen. The recipe is a text on paper. It does nothing alone. When somebody cooks it, there is a kitchen with ingredients, open pots and a place in the recipe where the cook is now. Two people can cook the same recipe in two kitchens, and a burnt pot in one does not hurt the other.

A program is the recipe: a file on disk. A **process** is one running copy of a program, together with its private memory, its open files, its user and its current place in the code. The kernel, which is the core of the operating system, knows each process by a number, the **PID**.

## Why it exists
Early computers ran one program at a time, and it owned the machine. With several programs in one memory, one wrong write destroys the data of another, and one endless loop stops everything.

The process solves both problems. Each process has its own [[virtual-memory]], so an address in one process means nothing in another. And the kernel can take the CPU away from one process and give it to the next. If a process crashes, the kernel takes back its memory and files, and the others continue.

Unix then made an unusual choice: creating a process and starting a program are **two** separate steps. The reason becomes clear below.

## How it works
The kernel keeps a record for each process: PID, PID of the parent (PPID), user, memory map, table of open files, signal settings and state. Four [[system-call|system calls]] move a process through its life.

```seq
Shell -> Kernel: fork()
Kernel --> Shell: returns 4321, the PID of the child
Kernel --> Child: returns 0
Child -> Kernel: execve("/usr/bin/sort")
note: same PID, new program
Child -> Kernel: exit(0)
note: Child is a zombie now
Kernel --> Shell: SIGCHLD
Shell -> Kernel: wait()
Kernel --> Shell: 4321 ended with status 0
```

1. **fork** makes a child that is a copy of the caller. Both continue after the same line. Only the return value differs: 0 in the child, the PID of the child in the parent.
2. **exec** replaces the program inside the process. Code, heap and stack are new. The PID, the parent, the current folder and the open files stay.
3. **exit** ends the process. The kernel frees the memory and closes the files. It keeps a small record with the exit status.
4. **wait** lets the parent read this status. Only then does the record disappear.

### Why two steps to start a program?
Between fork and exec, the child still runs the code of the parent. There it can change its own settings: send its output to a file, change the user, set limits. Then it calls exec, and the new program finds everything prepared. This is how a shell implements [[pipe-redirect|redirection]], and `sort` needs no code for it.

### Zombie and orphan
A **zombie process** has ended, but its parent has not called wait. It uses no CPU and nearly no memory, only a PID and its record. You cannot kill it, because it is already dead.

An **orphan** is the opposite case: the parent ended first. The kernel gives the child a new parent, normally PID 1, which collects the status later. A service manager can also ask for this role. It is then called a **subreaper**.

## Worked example
A C program calls `fork();` on three lines, one after the other. How many processes exist afterwards?

Each process that reaches a line runs it, so each line doubles the number.

| After line | Processes | New in this line |
|---|---|---|
| start | 1 | |
| 1 | 2 | 1 |
| 2 | 4 | 2 |
| 3 | 8 | 4 |

The result is 8 processes, 7 of them new.

Now the cost. A process uses 2 GiB of memory. Does fork copy 2 GiB? No. It copies the **page table**, the list that says where each page is. With pages of 4 KiB there are 2 GiB / 4 KiB = 524,288 pages. Each entry has 8 bytes, so fork copies about 4 MiB. The pages stay shared until one side writes. This is [[copy-on-write]].

## In code
Windows has no fork, so these programs are a **simulation**: a small process table with the four calls. The variable `n` stands for the memory of a process. Watch `n`, the zombie, and the new parent of process 103.

```python
class Proc:
    def __init__(self, parent, prog, n):
        self.parent, self.prog, self.n = parent, prog, n
        self.state, self.status = "running", 0

table = {1: Proc(0, "init", 0), 100: Proc(1, "sh", 1)}
next_pid = 101

def fork(pid):
    global next_pid
    child, next_pid = next_pid, next_pid + 1
    table[child] = Proc(pid, table[pid].prog, table[pid].n)   # a copy, not a reference
    return child

def exit_(pid, status):
    table[pid].state, table[pid].status = "zombie", status    # the record stays
    for p in table.values():
        if p.parent == pid:
            p.parent = 1                                      # orphans go to PID 1

def wait(pid):
    for child in sorted(table):
        if table[child].parent == pid and table[child].state == "zombie":
            return child, table.pop(child).status             # now the record goes

a = fork(100)
table[a].n = 2
print(f"fork: 100 has n={table[100].n}, {a} has n={table[a].n}")
table[a].prog, table[a].n = "sort", 0                         # exec: same PID, fresh memory
print(f"exec: {a} runs {table[a].prog}, parent {table[a].parent}")
exit_(a, 3)
print(f"exit: {a} is a {table[a].state}")
print("wait: got %d with status %d" % wait(100))
b = fork(100)
c = fork(b)
exit_(b, 0)
print(f"orphan: {c} has parent {table[c].parent}")
for pid, p in sorted(table.items()):
    print(pid, p.prog, p.state)
```

```java
import java.util.TreeMap;

public class Main {
    static class Proc {
        int parent, n, status;
        String prog, state = "running";
        Proc(int parent, String prog, int n) { this.parent = parent; this.prog = prog; this.n = n; }
    }

    static final TreeMap<Integer, Proc> table = new TreeMap<>();
    static int nextPid = 101;

    static int fork(int pid) {
        Proc p = table.get(pid);
        table.put(nextPid, new Proc(pid, p.prog, p.n));       // a copy, not a reference
        return nextPid++;
    }

    static void exit(int pid, int status) {
        table.get(pid).state = "zombie";                      // the record stays
        table.get(pid).status = status;
        for (Proc p : table.values()) if (p.parent == pid) p.parent = 1;  // orphans go to PID 1
    }

    static String waitFor(int pid) {
        for (var e : table.entrySet()) {
            Proc p = e.getValue();
            if (p.parent != pid || !p.state.equals("zombie")) continue;
            table.remove(e.getKey());                         // now the record goes
            return "got " + e.getKey() + " with status " + p.status;
        }
        return "nothing";
    }

    public static void main(String[] args) {
        table.put(1, new Proc(0, "init", 0));
        table.put(100, new Proc(1, "sh", 1));
        int a = fork(100);
        Proc child = table.get(a);
        child.n = 2;
        System.out.println("fork: 100 has n=" + table.get(100).n + ", " + a + " has n=" + child.n);
        child.prog = "sort"; child.n = 0;                     // exec: same PID, fresh memory
        System.out.println("exec: " + a + " runs " + child.prog + ", parent " + child.parent);
        exit(a, 3);
        System.out.println("exit: " + a + " is a " + child.state);
        System.out.println("wait: " + waitFor(100));
        int b = fork(100), c = fork(b);
        exit(b, 0);
        System.out.println("orphan: " + c + " has parent " + table.get(c).parent);
        table.forEach((pid, p) -> System.out.println(pid + " " + p.prog + " " + p.state));
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>

struct Proc {
    int parent = 0;
    std::string prog;
    int n = 0;
    std::string state = "running";
    int status = 0;
};

std::map<int, Proc> table;
int next_pid = 101;

int fork_(int pid) {
    Proc child = table.at(pid);                   // a copy, not a reference
    child.parent = pid;
    table[next_pid] = child;
    return next_pid++;
}
void exit_(int pid, int status) {
    table[pid].state = "zombie";                  // the record stays
    table[pid].status = status;
    for (auto& [id, p] : table) if (p.parent == pid) p.parent = 1;   // orphans go to PID 1
}
void wait_(int pid) {
    for (auto it = table.begin(); it != table.end(); ++it) {
        if (it->second.parent != pid || it->second.state != "zombie") continue;
        std::cout << "wait: got " << it->first << " with status " << it->second.status << "\n";
        table.erase(it);                          // now the record goes
        return;
    }
}

int main() {
    table[1].prog = "init";
    table[100] = {1, "sh", 1};
    int a = fork_(100);
    table[a].n = 2;
    std::cout << "fork: 100 has n=" << table[100].n << ", " << a << " has n=" << table[a].n << "\n";
    table[a].prog = "sort"; table[a].n = 0;       // exec: same PID, fresh memory
    std::cout << "exec: " << a << " runs " << table[a].prog
              << ", parent " << table[a].parent << "\n";
    exit_(a, 3);
    std::cout << "exit: " << a << " is a " << table[a].state << "\n";
    wait_(100);
    int b = fork_(100), c = fork_(b);
    exit_(b, 0);
    std::cout << "orphan: " << c << " has parent " << table[c].parent << "\n";
    for (auto& [pid, p] : table) std::cout << pid << " " << p.prog << " " << p.state << "\n";
}
```

```go
package main

import "fmt"

type proc struct {
	parent, n, status int
	prog, state       string
}

var table = map[int]*proc{1: {0, 0, 0, "init", "running"}, 100: {1, 1, 0, "sh", "running"}}
var nextPid = 101

func fork(pid int) int {
	table[nextPid] = &proc{pid, table[pid].n, 0, table[pid].prog, "running"} // a copy
	nextPid++
	return nextPid - 1
}

func exit(pid, status int) {
	table[pid].state, table[pid].status = "zombie", status // the record stays
	for _, p := range table {
		if p.parent == pid {
			p.parent = 1 // orphans go to PID 1
		}
	}
}

func wait(pid int) {
	for id := 1; id < nextPid; id++ {
		if p := table[id]; p != nil && p.parent == pid && p.state == "zombie" {
			fmt.Printf("wait: got %d with status %d\n", id, p.status)
			delete(table, id) // now the record goes
			return
		}
	}
}

func main() {
	a := fork(100)
	table[a].n = 2
	fmt.Printf("fork: 100 has n=%d, %d has n=%d\n", table[100].n, a, table[a].n)
	table[a].prog, table[a].n = "sort", 0 // exec: same PID, fresh memory
	fmt.Printf("exec: %d runs %s, parent %d\n", a, table[a].prog, table[a].parent)
	exit(a, 3)
	fmt.Printf("exit: %d is a %s\n", a, table[a].state)
	wait(100)
	b := fork(100)
	c := fork(b)
	exit(b, 0)
	fmt.Printf("orphan: %d has parent %d\n", c, table[c].parent)
	for id := 1; id < nextPid; id++ {
		if p := table[id]; p != nil {
			fmt.Println(id, p.prog, p.state)
		}
	}
}
```

```js
const table = new Map([
  [1, { parent: 0, prog: 'init', n: 0, state: 'running', status: 0 }],
  [100, { parent: 1, prog: 'sh', n: 1, state: 'running', status: 0 }],
]);
let nextPid = 101;

function fork(pid) {
  table.set(nextPid, { ...table.get(pid), parent: pid }); // a copy, not a reference
  return nextPid++;
}

function exit(pid, status) {
  Object.assign(table.get(pid), { state: 'zombie', status }); // the record stays
  for (const p of table.values()) if (p.parent === pid) p.parent = 1; // orphans go to PID 1
}

function wait(pid) {
  for (const [id, p] of table) {
    if (p.parent !== pid || p.state !== 'zombie') continue;
    table.delete(id); // now the record goes
    return `got ${id} with status ${p.status}`;
  }
}

const a = fork(100);
const child = table.get(a);
child.n = 2;
console.log(`fork: 100 has n=${table.get(100).n}, ${a} has n=${child.n}`);
Object.assign(child, { prog: 'sort', n: 0 }); // exec: same PID, fresh memory
console.log(`exec: ${a} runs ${child.prog}, parent ${child.parent}`);
exit(a, 3);
console.log(`exit: ${a} is a ${child.state}`);
console.log(`wait: ${wait(100)}`);
const b = fork(100);
const c = fork(b);
exit(b, 0);
console.log(`orphan: ${c} has parent ${table.get(c).parent}`);
for (const [pid, p] of table) console.log(pid, p.prog, p.state);
```

```output
fork: 100 has n=1, 101 has n=2
exec: 101 runs sort, parent 100
exit: 101 is a zombie
wait: got 101 with status 3
orphan: 103 has parent 1
1 init running
100 sh running
102 sh zombie
103 sh running
```

**What differs between the languages.** On Linux, C++ can call `fork` and `execve` directly, and Python offers `os.fork`. Java (`ProcessBuilder`), Go (`exec.Command`) and Node (`child_process.spawn`) only offer "start this program", because a bare fork is unsafe in a runtime with many threads. In Go you must call `Wait` after `Start`, or the ended child stays a zombie. Node's `child_process.fork` starts a new Node process. It is not the system call.

## What goes wrong
- **Zombies pile up.** A parent starts helpers and never waits. In the end, fork fails. Fix the parent, or restart it: PID 1 then adopts and collects the zombies.
- **Fork in a program with threads.** Only the thread that called fork exists in the child. If another [[thread]] held a lock at that moment, the lock stays closed forever in the child. Call exec soon after fork, and do little in between.
- **The same text appears twice.** The parent printed into a buffer in its own memory and then forked. Both copies write the buffer later. Flush before fork.
- **Memory jumps after fork.** A busy server forks to save a snapshot. Each page that it changes meanwhile is copied. Leave free memory for this.
- **The app is PID 1 in a container.** It must now collect orphans, but it was not written for that. Use a small init, for example `docker run --init`.

## One level deeper
Inside Linux, a process and a thread are the same kind of object, a **task**. The system call `clone` takes flags that say what the new task shares with the old one. Share memory, files and signal handlers, and you get a thread. Share nothing, and you get what fork makes. More flags give the task a private view of PIDs or the network: these are [[namespaces]], the base of containers.

Even with copy-on-write, fork has a cost for large processes, because of the page table. `posix_spawn` avoids it: in glibc, the child borrows the memory of the parent until it calls exec. Python changed the default start method of `multiprocessing` on Linux in version 3.14, from fork to a clean helper process (`forkserver`), because fork and threads fit badly together.

The status from `wait` contains two facts: the exit code, or the number of the signal that ended the process. A shell shows a death by signal as 128 plus the number. So 137 means 128 + 9, SIGKILL, often sent by the [[oom-killer]].

PIDs are limited and used again. The kernel's classic limit is 32,768, and 64-bit systems can raise it to about 4 million. So a PID in an old file may belong to a stranger today. A **pidfd**, a file descriptor that refers to one exact process, solves this.

## Check yourself
? What is the difference between a program and a process?
! A program is a file with code. A process is a running copy of it with its own memory, open files, user and PID. One program can run as many processes.

? What does fork return, and why are there two answers?
! After fork there are two processes, and the call returns in both. The child gets 0. The parent gets the PID of the child, so that it can wait for it. If fork fails, the parent gets -1 and there is no child.

? Which things survive exec?
! The PID, the parent, the user (without setuid), the current folder, and the open files that are not marked close-on-exec. The memory with code, heap and stack is replaced.

? `ps` shows 3,000 processes in state Z, and `kill -9` does not help. What do you do?
! They are already dead and wait for their parent. The PPID names it. Fix that program so that it calls wait. Restarting the parent clears the zombies, because PID 1 adopts them and collects their status.

? A server with 20 GB of memory forks to write a snapshot. Why is the fork itself not free, and why can memory use still grow afterwards?
! Fork must copy the page table: about 5 million entries of 8 bytes, around 40 MB. The data is shared at first. While the child writes the snapshot, the parent changes pages, and each changed page is copied. With many writes, much of the 20 GB can exist twice.
