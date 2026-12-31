short: A copy that is not made until it is needed. Both sides share the same data at first. Only when one side writes does the system copy that one piece, so an unchanged piece is never copied.
lessons: cpu-memory/11, linux/10, python/13, containers/9
---
## In plain words
A teacher gives the class a story of 100 pages. Copying it for each pupil would take all morning, so everybody reads the same book. One pupil wants to write a note on page 12. Now the teacher copies page 12, only this page and only for this pupil. The other 99 pages stay shared.

**Copy-on-write** (COW) works like this. A "copy" at first shares the data with the original. The real copy of a piece happens at the first write to it. It looks as if a full copy had existed from the start.

## Why it exists
In Unix, a new [[process]] is made with `fork`, which creates a copy of the running one. Early systems really copied all the memory. Then the child usually called `exec` at once to start another program, and the whole copy was thrown away.

A second need came later: a **snapshot**. A database wants to write its data to disk as it was at one moment, while clients continue to change it. A full copy would need twice the memory. A lock would stop all clients.

Both cases have the same pattern: a copy is asked for, but most of it is never changed. So do the cheap part now and the expensive part only where it is needed.

## How it works
The kernel uses the page table and the [[page-fault]] for this. Each frame, a block of 4 KiB of RAM, has a counter: how many page tables use it?

1. On `fork`, the kernel copies the **page table**, not the data. Parent and child now point to the same frames. The counters go up.
2. It marks the private pages as **read-only in both** processes. It must be both, because a write by the parent would also be visible to the child.
3. Reads continue at full speed.
4. One side writes. The processor sees "read-only" and calls the kernel.
5. The kernel knows that the region itself allows writing. So this is not an error but a COW page. It copies the frame, points the writer to the copy and allows writing there.
6. The instruction runs again and succeeds.

After the child has written to page 1:

```graph
node Parent 0 0
node Child 0 2
node Old frame 2 0 store
node Shared frame 2 1 store
node New copy 2 2 store
Parent -> Old frame: page 1
Parent -> Shared frame: page 2
Child -> Shared frame: page 2
Child -> New copy: page 1
```

### The last user does not copy
Suppose the child has made its own copy, or it has ended. Then only the parent uses the old frame. When the parent writes, a copy would be useless. The kernel sees that nobody else needs the frame and only allows writing again. This costs a fault, but no copy.

## Worked example
A cache server uses 8 GiB of memory. It forks a child, which writes a snapshot to disk for 40 seconds. During this time, clients cause 5,000 writes per second to random places.

**The fork.** 8 GiB / 4 KiB = 2,097,152 pages. Each entry has 8 bytes, so the kernel copies about 16 MiB of page table. The server cannot answer during this step.

**The copies.** 40 × 5,000 = 200,000 writes. If each one hits a different page, the kernel copies 200,000 × 4 KiB = 781 MiB.

| Case | Pages copied | Extra memory |
|---|---|---|
| No writes | 0 | about 16 MiB for the table |
| 200,000 random writes | at most 200,000 | at most 781 MiB |
| 200,000 writes to the same 100 pages | 100 | 400 KiB |
| All pages are changed | 2,097,152 | 8 GiB |

So the extra memory depends on how many **different** pages are written, not on the number of writes. A server that changes everything during the snapshot needs double the memory.

## In code
Windows has no `fork`, so this is a **simulation**. Four pages, frames with a counter, and a parent and a child. The child keeps the view of the moment of the fork, although the parent goes on writing.

```python
frames = []                                 # each frame: [value, users]
copies = 0

def new_frame(value):
    frames.append([value, 1])
    return len(frames) - 1

def fork(table):
    for f in table:
        frames[f][1] += 1                   # share the frame
    return table.copy()                     # copy only the table

def write(table, page, value):
    global copies
    f = table[page]
    if frames[f][1] > 1:                    # somebody else still needs the old value
        frames[f][1] -= 1
        table[page] = f = new_frame(frames[f][0])
        copies += 1
    frames[f][0] = value

def show(step):
    used = sum(users > 0 for _, users in frames)
    print(f"{step}: {used} frames in use, {copies} copies")

def view(table):
    return " ".join(frames[f][0] for f in table)

parent = [new_frame(v) for v in "ABCD"]
show("start")
child = fork(parent)
show("after fork")
write(parent, 0, "X")
write(parent, 0, "Y")
show("parent writes page 0 twice")
write(child, 0, "Z")
show("child writes page 0")
write(parent, 1, "W")
show("parent writes page 1")
print("parent sees", view(parent))
print("child sees", view(child))
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static class Frame {
        String value;
        int users = 1;
        Frame(String value) { this.value = value; }
    }

    static final List<Frame> frames = new ArrayList<>();
    static int copies = 0;

    static Frame newFrame(String value) {
        Frame f = new Frame(value);
        frames.add(f);
        return f;
    }
    static Frame[] fork(Frame[] table) {
        for (Frame f : table) f.users++;            // share the frame
        return table.clone();                       // copy only the table, not the frames
    }
    static void write(Frame[] table, int page, String value) {
        Frame f = table[page];
        if (f.users > 1) {                          // somebody else still needs the old value
            f.users--;
            table[page] = f = newFrame(f.value);
            copies++;
        }
        f.value = value;
    }

    static void show(String step) {
        long used = frames.stream().filter(f -> f.users > 0).count();
        System.out.println(step + ": " + used + " frames in use, " + copies + " copies");
    }
    static String view(Frame[] table) {
        return Arrays.stream(table).map(f -> f.value).collect(Collectors.joining(" "));
    }

    public static void main(String[] args) {
        Frame[] parent = Stream.of("A", "B", "C", "D").map(Main::newFrame).toArray(Frame[]::new);
        show("start");
        Frame[] child = fork(parent);
        show("after fork");
        write(parent, 0, "X");
        write(parent, 0, "Y");
        show("parent writes page 0 twice");
        write(child, 0, "Z");
        show("child writes page 0");
        write(parent, 1, "W");
        show("parent writes page 1");
        System.out.println("parent sees " + view(parent));
        System.out.println("child sees " + view(child));
    }
}
```

```cpp
#include <iostream>
#include <memory>
#include <string>
#include <vector>

struct Frame {
    char value;
    static inline int in_use = 0, copies = 0;
    explicit Frame(char v) : value(v) { in_use++; }
    Frame(const Frame& other) : value(other.value) { in_use++; copies++; }
    Frame& operator=(const Frame&) = delete;
    ~Frame() { in_use--; }
};
using Table = std::vector<std::shared_ptr<Frame>>;   // shared_ptr counts the users of a frame

void write(Table& table, int page, char value) {
    auto& f = table[page];
    if (f.use_count() > 1)                           // somebody else still needs the old value
        f = std::make_shared<Frame>(*f);
    f->value = value;
}

void show(const std::string& step) {
    std::cout << step << ": " << Frame::in_use << " frames in use, "
              << Frame::copies << " copies\n";
}

void view(const std::string& name, const Table& table) {
    std::cout << name << " sees";
    for (auto& f : table) std::cout << " " << f->value;
    std::cout << "\n";
}

int main() {
    Table parent;
    for (char v : {'A', 'B', 'C', 'D'}) parent.push_back(std::make_shared<Frame>(v));
    show("start");
    Table child = parent;                            // fork: copies the pointers, not the frames
    show("after fork");
    write(parent, 0, 'X');
    write(parent, 0, 'Y');
    show("parent writes page 0 twice");
    write(child, 0, 'Z');
    show("child writes page 0");
    write(parent, 1, 'W');
    show("parent writes page 1");
    view("parent", parent);
    view("child", child);
}
```

```go
package main

import (
	"fmt"
	"slices"
)

type frame struct {
	value string
	users int
}

type table []*frame

var inUse, copies int

func newFrame(value string) *frame {
	inUse++
	return &frame{value, 1}
}

func (t table) fork() table {
	for _, f := range t {
		f.users++ // share the frame
	}
	return slices.Clone(t) // copy only the table, not the frames
}

func (t table) write(page int, value string) {
	if old := t[page]; old.users > 1 { // somebody else still needs the old value
		old.users--
		t[page] = newFrame(old.value)
		copies++
	}
	t[page].value = value
}

func show(step string) {
	fmt.Printf("%s: %d frames in use, %d copies\n", step, inUse, copies)
}

func main() {
	parent := table{newFrame("A"), newFrame("B"), newFrame("C"), newFrame("D")}
	show("start")
	child := parent.fork()
	show("after fork")
	parent.write(0, "X")
	parent.write(0, "Y")
	show("parent writes page 0 twice")
	child.write(0, "Z")
	show("child writes page 0")
	parent.write(1, "W")
	show("parent writes page 1")
	fmt.Println("parent sees", parent[0].value, parent[1].value, parent[2].value, parent[3].value)
	fmt.Println("child sees", child[0].value, child[1].value, child[2].value, child[3].value)
}
```

```js
const frames = [];
let copies = 0;

function newFrame(value) {
  const f = { value, users: 1 };
  frames.push(f);
  return f;
}
function fork(table) {
  for (const f of table) f.users++;        // share the frame
  return [...table];                       // copy only the table, not the frames
}
function write(table, page, value) {
  if (table[page].users > 1) {             // somebody else still needs the old value
    table[page].users--;
    table[page] = newFrame(table[page].value);
    copies++;
  }
  table[page].value = value;
}
const view = table => table.map(f => f.value).join(' ');
const show = step => {
  const used = frames.filter(f => f.users > 0).length;
  console.log(`${step}: ${used} frames in use, ${copies} copies`);
};

const parent = [...'ABCD'].map(newFrame);
show('start');
const child = fork(parent);
show('after fork');
write(parent, 0, 'X');
write(parent, 0, 'Y');
show('parent writes page 0 twice');
write(child, 0, 'Z');
show('child writes page 0');
write(parent, 1, 'W');
show('parent writes page 1');
console.log('parent sees', view(parent));
console.log('child sees', view(child));
```

```output
start: 4 frames in use, 0 copies
after fork: 4 frames in use, 0 copies
parent writes page 0 twice: 5 frames in use, 1 copies
child writes page 0: 5 frames in use, 1 copies
parent writes page 1: 6 frames in use, 2 copies
parent sees Y W C D
child sees Z B C D
```

**What differs between the languages.** In C++, `shared_ptr` already contains the counter, and `use_count() > 1` is the whole test. This test is safe here only because one thread runs. Python has a counter too, but temporary references change it, so the program keeps its own. Java, Go and JavaScript have none. In all versions, the child is the last user of the old frame when it writes page 0, so it needs no copy. In Java, `CopyOnWriteArrayList` uses a simpler rule: **every** write copies the whole array.

## What goes wrong
- **No memory left during a snapshot.** A server uses 20 GB of 24 GB. During the snapshot most pages change, and the [[oom-killer]] ends a process. Keep free memory for the copies, or take the snapshot on a replica.
- **The fork itself is refused.** Linux may count the possible copies in advance. A large process then gets "Cannot allocate memory" on `fork`, although it would write very little. Strict accounting (`vm.overcommit_memory=2`) does this. The default 0 compared the request with the free memory until Linux 5.1. Since 5.2 it refuses only if a single region is larger than all RAM plus swap. Redis recommends 1, which never refuses for this reason.
- **Python workers slowly lose the sharing.** Each object in CPython contains its reference counter. For most objects, even reading changes the counter, so the page is written and copied. Since Python 3.12, a few objects such as `None` and small integers have a fixed counter. Large data is better kept in a few big buffers, such as numpy arrays or shared memory.
- **Slow writes after the fork.** Each first write to a page now costs a fault and a copy. Latency rises for some seconds, although the child does all the disk work.

| Choose | When |
|---|---|
| Copy-on-write | Large data, few changes, a stable view is needed |
| Full copy at once | Small data, or nearly everything will change anyway |
| Sharing without copies | All sides must see the changes: shared memory |

## One level deeper
**Fork is still not free.** Copying the page table grows with the size of the process. If the goal is only to start another program, `vfork` or `posix_spawn` can avoid it, because the child borrows the memory of the parent until `exec`.

**Huge pages.** With pages of 2 MiB, the table is much smaller, so the fork is faster. But older Linux kernels copied the whole 2 MiB for a write of one byte. Since Linux 5.8, the kernel splits a transparent huge page and copies 4 KiB.

**It can be wrong in dangerous ways.** "Dirty COW" (CVE-2016-5195) was a race in this code of the Linux kernel. A normal user could write to files that were read-only for him, and so become root. It was fixed in October 2016, after about nine years in the kernel.

**The same idea outside of memory:**

- **File systems.** Btrfs and ZFS never overwrite a block of data in place by default. They write a new block and then change the pointers. A snapshot only keeps the old pointers.
- **Container layers.** With [[overlayfs]], a container shares the files of its image. The first change copies the file, and it copies the **whole** file. A change of one byte in a 2 GB file is expensive.
- **Databases.** [[mvcc]] also keeps old versions for readers, but it works with rows. PostgreSQL writes a new row version for each update, even if nobody reads the old one.

The subtle point is the size of the piece. Small pieces copy less, but need more bookkeeping. Large pieces have small tables, but one byte can cost megabytes. So ask first: what is the unit of the copy?

## Check yourself
? What does `fork` copy, and what does it share?
! It copies the page table and the records of the kernel for the process. The memory pages themselves are shared and marked read-only until one side writes.

? Why must the pages be read-only for the parent too?
! Otherwise the parent could change a shared frame without a fault, and the child would see the change. The child must keep the state of the moment of the fork.

? A process has 10 GB and forks. The child changes one byte in each of 1,000 different pages. How much memory is copied?
! 1,000 × 4 KiB, about 4 MB, plus the page table of about 20 MB. The number of changed bytes does not matter. The number of touched pages does.

? A web server in Python loads 2 GB of objects and forks 8 workers. After an hour, the machine uses far more than 2 GB, although the workers only read. Why?
! Reading an object usually changes its reference counter, which is a write to its page. Page by page, each worker gets its own copy. `gc.freeze()` before the fork reduces the writes of the garbage collector, but not those of the reference counters. Big buffers without many small objects stay shared.
