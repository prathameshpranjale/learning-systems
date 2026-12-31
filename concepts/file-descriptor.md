short: A file descriptor is a small number that stands for an open file, socket or pipe of one process. Behind it stand an open file with a position, and an inode, the real file on disk.
lessons: linux/18, linux/10, linux/23, linux/0
---
## In plain words
You give your coat to a cloakroom and get a ticket with the number 7. You never go to the hooks yourself. You show the ticket, and the staff bring the coat. Number 7 in another theatre means another coat, and a ticket that you return is given to the next guest.

A **file descriptor** (fd) is such a ticket. It is a small number, valid inside one process, that names an open file, socket, pipe or device. The kernel keeps the real object and checks the number on every use.

An **inode** is the coat: the record on disk that describes one file, without its name.

## Why it exists
A program could give the path on every read: "bytes 0 to 4095 of `/srv/data/orders.csv`". Then the kernel would search all the folders and check all the rights again on each call. And if somebody renamed the file between two reads, the program would suddenly read a different file, or none.

So the work is split. `open` does the slow part once: it finds the file, checks the rights and returns a number. After that, `read` and `write` only need the number.

There is a second gain. The kernel does not have to say what is behind the number. The same `read` works for a file, a keyboard, a [[pipe-redirect|pipe]] or a [[socket]]. A program that reads from descriptor 0 does not need to know which one it is.

## How it works
Three tables stand between the number and the data. A program reaches them only through a [[system-call]].

```graph
node App fd 3 0 0
node App fd 5 0 1
node App fd 4 0 2
node Open file 1 1 0.5
node Open file 2 1 2
node Inode 88 2 1 store
node Data blocks 3 1 store
App fd 3 -> Open file 1
App fd 5 -> Open file 1: dup
App fd 4 -> Open file 2
Open file 1 -> Inode 88: offset 6
Open file 2 -> Inode 88: offset 3
Inode 88 -> Data blocks
```

- The **descriptor table** belongs to one [[process]]. Each used number points to an open file.
- The **open file** is made by each call of `open`. It holds the **offset** (the position of the next read or write) and the way it was opened, for example read only.
- The **inode** exists once per file. It holds the owner, the rights, the size, the places of the data, and the number of names. The name itself is **not** there. It stands in the folder, which is a list of "name, inode number".

### What each call does
1. `open(path)` walks the folders, checks the rights, creates a new open file with offset 0, and puts it at the **lowest free number**. The numbers 0, 1 and 2 are normally taken by standard input, output and error, so the first is 3.
2. `read(fd, ...)` follows the number, copies bytes from the offset on, and moves the offset.
3. `dup(fd)` makes a second number for the **same** open file. Both share one offset. `fork` does this for the whole table.
4. `close(fd)` frees the number. The open file disappears when its last number is closed.
5. `unlink(path)`, which `rm` uses, removes a name. The inode and the data are freed only when no name **and** no open file is left.

## Worked example
A file contains `redskyoak`. Each read takes three bytes.

| Call | Returns | Offset of open file 1 | Offset of open file 2 |
|---|---|---|---|
| open | 3 | 0 | |
| open | 4 | 0 | 0 |
| dup(3) | 5 | 0 | 0 |
| read(3) | red | 3 | 0 |
| read(5) | sky | 6 | 0 |
| read(4) | red | 6 | 3 |

Descriptor 5 continues where 3 stopped. Descriptor 4 starts from the beginning.

Now a leak. A service may have 1,024 descriptors, and it normally uses 124. One path in the code forgets `close` after an error, and this happens 5 times per minute. The service has (1,024 - 124) / 5 = 180 minutes. Three hours after the deploy, it fails, and the error appears in a place that has nothing to do with the bug.

## In code
This is a **simulation** of the three tables, with the same calls as in the example. It then closes 3, opens again, and deletes the name while the file is in use.

```python
class Inode:
    def __init__(self, data):
        self.data, self.names, self.opens = data, 1, 0

class OpenFile:
    def __init__(self, inode):
        self.inode, self.offset, self.refs = inode, 0, 0
        inode.opens += 1

fds = {0: None, 1: None, 2: None}         # stdin, stdout, stderr
folder = {"words.txt": Inode("redskyoak")}

def install(file):
    fd = 0
    while fd in fds:                      # the lowest free number
        fd += 1
    fds[fd] = file
    file.refs += 1
    return fd

def open_(name): return install(OpenFile(folder[name]))
def dup(fd): return install(fds[fd])      # same open file, same offset

def read(fd, n):
    f = fds[fd]
    f.offset += n
    return f.inode.data[f.offset - n:f.offset]

def close(fd):
    f = fds.pop(fd)
    f.refs -= 1
    if f.refs == 0:
        f.inode.opens -= 1
        if f.inode.opens == 0 and f.inode.names == 0:
            print("data freed")

print("open", open_("words.txt"), "open", open_("words.txt"), "dup", dup(3))
print("read 3:", read(3, 3))
print("read 5:", read(5, 3))
print("read 4:", read(4, 3))
close(3)
print("close 3, open", open_("words.txt"))
node = folder.pop("words.txt")            # rm removes the name only
node.names -= 1
print("rm: names", node.names, "open files", node.opens)
print("read 5:", read(5, 3))
for fd in (3, 4, 5):
    close(fd)
```

```java
import java.util.*;

public class Main {
    static class Inode {
        final String data; int names = 1, opens = 0;
        Inode(String data) { this.data = data; }
    }
    static class OpenFile {
        final Inode inode; int offset = 0, refs = 0;
        OpenFile(Inode inode) { this.inode = inode; inode.opens++; }
    }

    static final OpenFile[] fds = new OpenFile[16];           // 0, 1, 2 stay reserved
    static final Map<String, Inode> folder = new HashMap<>();

    static int install(OpenFile file) {
        int fd = 3;
        while (fds[fd] != null) fd++;                         // the lowest free number
        fds[fd] = file;
        file.refs++;
        return fd;
    }
    static int open(String name) { return install(new OpenFile(folder.get(name))); }
    static int dup(int fd) { return install(fds[fd]); }       // same open file, same offset

    static String read(int fd, int n) {
        OpenFile f = fds[fd];
        f.offset += n;
        return f.inode.data.substring(f.offset - n, f.offset);
    }
    static void close(int fd) {
        OpenFile f = fds[fd];
        fds[fd] = null;
        if (--f.refs == 0 && --f.inode.opens == 0 && f.inode.names == 0)
            System.out.println("data freed");
    }

    public static void main(String[] args) {
        String name = "words.txt";
        folder.put(name, new Inode("redskyoak"));
        System.out.println("open " + open(name) + " open " + open(name) + " dup " + dup(3));
        for (int fd : new int[] {3, 5, 4}) System.out.println("read " + fd + ": " + read(fd, 3));
        close(3);
        System.out.println("close 3, open " + open(name));
        Inode node = folder.remove(name);                     // rm removes the name only
        node.names--;
        System.out.println("rm: names " + node.names + " open files " + node.opens);
        System.out.println("read 5: " + read(5, 3));
        for (int fd = 3; fd <= 5; fd++) close(fd);
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <memory>
#include <string>

struct Inode {
    std::string data;
    int names = 1, opens = 0;
    explicit Inode(std::string d) : data(std::move(d)) {}
    ~Inode() { std::cout << "data freed\n"; }     // no name and no open file is left
};
struct OpenFile {
    std::shared_ptr<Inode> inode;
    size_t offset = 0;
    explicit OpenFile(std::shared_ptr<Inode> i) : inode(std::move(i)) { inode->opens++; }
    ~OpenFile() { inode->opens--; }               // runs when the last number is closed
};

std::map<int, std::shared_ptr<OpenFile>> fds;
std::map<std::string, std::shared_ptr<Inode>> folder;

int install(std::shared_ptr<OpenFile> file) {
    int fd = 3;                                   // 0, 1, 2 stay reserved
    while (fds.count(fd)) fd++;                   // the lowest free number
    fds[fd] = std::move(file);
    return fd;
}
int open_(const std::string& name) { return install(std::make_shared<OpenFile>(folder.at(name))); }
int dup_(int fd) { return install(fds.at(fd)); }  // same open file, same offset

std::string read_(int fd, size_t n) {
    OpenFile& f = *fds.at(fd);
    f.offset += n;
    return f.inode->data.substr(f.offset - n, n);
}

int main() {
    folder["words.txt"] = std::make_shared<Inode>("redskyoak");
    int a = open_("words.txt"), b = open_("words.txt");
    std::cout << "open " << a << " open " << b << " dup " << dup_(a) << "\n";
    for (int fd : {3, 5, 4}) std::cout << "read " << fd << ": " << read_(fd, 3) << "\n";
    fds.erase(3);
    std::cout << "close 3, open " << open_("words.txt") << "\n";
    Inode& node = *folder["words.txt"];
    node.names--;
    folder.erase("words.txt");                    // rm removes the name only
    std::cout << "rm: names " << node.names << " open files " << node.opens << "\n";
    std::cout << "read 5: " << read_(5, 3) << "\n";
    for (int fd : {3, 4, 5}) fds.erase(fd);
}
```

```go
package main

import "fmt"

type inode struct {
	data         string
	names, opens int
}
type openFile struct {
	node         *inode
	offset, refs int
}

var fds [16]*openFile // 0, 1, 2 stay reserved
var folder = map[string]*inode{"words.txt": {"redskyoak", 1, 0}}

func install(f *openFile) int {
	fd := 3
	for fds[fd] != nil { // the lowest free number
		fd++
	}
	fds[fd] = f
	f.refs++
	return fd
}
func open(name string) int {
	folder[name].opens++
	return install(&openFile{node: folder[name]})
}
func dup(fd int) int { return install(fds[fd]) } // same open file, same offset
func read(fd, n int) string {
	f := fds[fd]
	f.offset += n
	return f.node.data[f.offset-n : f.offset]
}
func closeFd(fd int) {
	f := fds[fd]
	fds[fd] = nil
	if f.refs--; f.refs == 0 {
		if f.node.opens--; f.node.opens == 0 && f.node.names == 0 {
			fmt.Println("data freed")
		}
	}
}
func main() {
	fmt.Println("open", open("words.txt"), "open", open("words.txt"), "dup", dup(3))
	fmt.Printf("read 3: %s\nread 5: %s\nread 4: %s\n", read(3, 3), read(5, 3), read(4, 3))
	closeFd(3)
	fmt.Println("close 3, open", open("words.txt"))
	node := folder["words.txt"]
	delete(folder, "words.txt") // rm removes the name only
	node.names--
	fmt.Println("rm: names", node.names, "open files", node.opens)
	fmt.Println("read 5:", read(5, 3))
	for fd := 3; fd <= 5; fd++ {
		closeFd(fd)
	}
}
```

```js
const fds = ['stdin', 'stdout', 'stderr'];
const folder = new Map([['words.txt', { data: 'redskyoak', names: 1, opens: 0 }]]);

function install(file) {
  let fd = 0;
  while (fds[fd]) fd++; // the lowest free number
  fds[fd] = file;
  file.refs++;
  return fd;
}

function open(name) {
  const inode = folder.get(name);
  inode.opens++;
  return install({ inode, offset: 0, refs: 0 });
}

const dup = (fd) => install(fds[fd]); // same open file, same offset

function read(fd, n) {
  const f = fds[fd];
  f.offset += n;
  return f.inode.data.slice(f.offset - n, f.offset);
}

function close(fd) {
  const f = fds[fd];
  fds[fd] = undefined;
  if (--f.refs === 0 && --f.inode.opens === 0 && f.inode.names === 0) console.log('data freed');
}

console.log('open', open('words.txt'), 'open', open('words.txt'), 'dup', dup(3));
for (const fd of [3, 5, 4]) console.log(`read ${fd}:`, read(fd, 3));
close(3);
console.log('close 3, open', open('words.txt'));
const node = folder.get('words.txt');
folder.delete('words.txt'); // rm removes the name only
node.names--;
console.log('rm: names', node.names, 'open files', node.opens);
console.log('read 5:', read(5, 3));
for (const fd of [3, 4, 5]) close(fd);
```

```output
open 3 open 4 dup 5
read 3: red
read 5: sky
read 4: red
close 3, open 3
rm: names 0 open files 3
read 5: oak
data freed
```

**What differs between the languages.** For real files, Python (`with`), Java (try-with-resources), Go (`defer f.Close()`) and C++ (destructors, see [[raii]]) each have a form that closes in every path. Node's `fs.openSync` returns the plain number, and you must call `closeSync` yourself, best in `finally`. In Python, new descriptors are not inherited by a new program since version 3.4. In C you must ask for that with `O_CLOEXEC`.

## What goes wrong
- **"Too many open files" (EMFILE).** The process reached its limit. Count with `ls /proc/PID/fd | wc -l`. If the number only grows, find the leak. A higher limit only delays the failure.
- **A deleted log still fills the disk.** `df` shows a full disk, `du` finds nothing. A process holds the file open. Find it with `lsof +L1`, then restart it or let it open its log again.
- **Use after close.** One thread closes number 7. Another thread still uses 7, which now belongs to a new connection. Data goes to the wrong client. Let exactly one part of the code own each descriptor.
- **An inherited socket.** A server starts a helper program, and the helper keeps the listening socket. After a restart, the port is "already in use". Mark descriptors as close-on-exec.
- **No space, although `df -h` shows space.** Many small files used up all inodes. `df -i` shows it.

## One level deeper
A descriptor is an index into an array of pointers in the kernel, so the lookup is very fast. The kernel must return the lowest free number, and it keeps a bitmap to find it.

Every process has two limits. The **soft** limit counts, and a program may raise it up to the **hard** limit. Under current systemd, services get 1,024 soft and 524,288 hard by default. The low soft limit protects old programs: the call `select` can only handle numbers below 1,024. Programs with many connections use [[epoll]] and raise the soft limit themselves.

`close` does not mean "safe on disk". A write first lands in the [[page-cache]], and `close` does not wait for the disk. Only `fsync` does. For the same reason, the safe way to replace a file is: write a new file, fsync it, rename it over the old name, and fsync the folder. Readers with the old descriptor keep the old inode and never see a half-written file.

A subtle point: rights are checked at `open`. A later `chmod` does not stop a process that already has the descriptor. This makes descriptors a kind of key. A process with many rights can open a file and pass the descriptor over a Unix socket to a process with few rights.

## Check yourself
? Why is the first file that a program opens usually number 3?
! `open` returns the lowest free number, and 0, 1 and 2 are already used for standard input, output and error.

? Two processes open the same log file. Do they share the position?
! No, each `open` creates its own open file with its own offset. They would write over each other. In append mode, each write goes to the current end of the file. After `fork` or `dup`, the position is shared.

? What does an inode contain, and what is missing?
! Owner, group, mode, size, times, number of names and the places of the data. The name is missing. It stands in the folder, so one inode can have several names.

? You deleted a 40 GB log, but `df` still shows a full disk. Why?
! `rm` removed only the name. A process still has the file open, so the inode and the data stay. `lsof +L1` shows which one. When it closes the file or ends, the space is free.

? A service fails every three days with EMFILE. A colleague raises the limit from 1,024 to 65,536. What do you say?
! If the count grows steadily, it is a leak, and the new limit only moves the failure to more than six months later. Look at `/proc/PID/fd` to see what is open: many equal files or many sockets in state CLOSE-WAIT show which code forgets to close.
