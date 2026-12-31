short: Redirection connects a standard stream of a program to a file. A pipe connects the output of one program to the input of the next, through a small buffer in the kernel that slows the faster side down.
lessons: linux/10, linux/1, linux/11
---
## In plain words
In a restaurant kitchen, the cook puts plates on a small shelf, and the waiter takes them away. The shelf has room for a few plates. If it is full, the cook waits. If it is empty, the waiter waits. Neither needs to know the other's name, and no plate is stored in the cellar.

A **pipe** is this shelf: a small buffer in the kernel with one end for writing and one end for reading. **Redirection** is the decision, made before the program starts, where its output goes and where its input comes from: the screen, a file or a pipe.

## Why it exists
Suppose each program had to open its own output file. Then `sort`, `grep` and a thousand others would each need options for files, screens and printers. To combine two programs, you would write the full result of the first to a temporary file and then start the second. This costs disk space, and the second program can start only when the first has finished.

Unix gives every program three open streams instead, and somebody else decides what they are connected to:

| Number | Name | Use |
|---|---|---|
| 0 | stdin | Input |
| 1 | stdout | The result |
| 2 | stderr | Error messages and progress |

stderr is separate, so that an error message does not land in the middle of the data.

## How it works
### Redirection
A stream is a [[file-descriptor]], a number that points to an open file. To run `sort < in.txt > out.txt`, the shell does this:

1. It calls fork. The child is still a copy of the shell.
2. The child opens `in.txt` and makes it number 0. It opens `out.txt` and makes it number 1.
3. The child calls exec. `sort` starts and uses 0 and 1 as always. It never sees the `<` or `>`.

The tool for "make it number 1" is the [[system-call]] `dup2(a, b)`: number b now points to the same open file as a. `2>&1` is exactly `dup2(1, 2)`. It copies where 1 points **at this moment**. It does not tie the two together for the future.

### A pipe
For `gen | sort`, the shell calls `pipe()` and gets two descriptors, a read end and a write end. It starts two children. One gets the write end as number 1, the other gets the read end as number 0.

```graph
node gen 0 0
node Pipe 64 KiB 1 0 queue
node sort 2 0
node Terminal 1 1
gen -> Pipe 64 KiB: stdout
Pipe 64 KiB -> sort: stdin
gen --> Terminal: stderr
sort --> Terminal: stdout, stderr
```

Both programs run at the same time. The kernel handles four situations:

| Situation | What happens |
|---|---|
| Buffer full | The writer sleeps until there is room |
| Buffer empty, a write end is open | The reader sleeps |
| Buffer empty, **no** write end is open | The reader gets "end of file" |
| Somebody writes, no read end is open | The signal SIGPIPE, or the error EPIPE if the signal is ignored |

The first row is [[backpressure]]: the fast side is slowed down, and memory use stays small even for 100 GB of data.

## Worked example
You want to search only the **error messages** of a build, and throw the normal output away:

```bash
make 2>&1 > /dev/null | grep warning
```

Follow the two numbers from left to right. The shell connects the pipe first, and then it applies the redirections.

| Step | 1 points to | 2 points to |
|---|---|---|
| Start | terminal | terminal |
| The pipe is connected | pipe | terminal |
| `2>&1` | pipe | pipe |
| `> /dev/null` | /dev/null | pipe |

So `grep` receives only stderr. With the other order, `> /dev/null 2>&1`, both would end in `/dev/null`, and `grep` would get nothing.

Now the buffer. A writer makes 1,024 KiB per second, and a reader takes 256 KiB per second. The buffer holds 64 KiB. It fills with 1,024 - 256 = 768 KiB per second, so it is full after 64 / 768 = 0.083 seconds. From then on, the writer runs at the speed of the reader. A larger buffer would change only when this happens, not the final speed.

## In code
This is a **simulation** of the kernel's side: a pipe with room for 4 bytes. A real call would sleep where the program prints "waits". The six bytes stand for a **large** write, of more than 4,096 bytes on Linux: the kernel puts in what fits, and the writer sleeps until the rest has room. A small write goes in completely or waits.

```python
class Pipe:
    def __init__(self, room):
        self.room, self.data, self.writers, self.readers = room, "", 1, 1

    def write(self, text):
        if self.readers == 0:
            return "EPIPE"                      # nobody will ever read this
        part = text[:self.room - len(self.data)]
        self.data += part
        return f"{len(part)} bytes" + (", writer waits" if part != text else "")

    def read(self, n):
        if self.data:
            part, self.data = self.data[:n], self.data[n:]
            return part                         # may be less than n
        return "reader waits" if self.writers else "end of file"

p = Pipe(4)
p.writers += 1                                  # a child inherited the write end
print("write abcdef:", p.write("abcdef"))
print("read 3:", p.read(3))
print("write ef:", p.write("ef"))
print("read 9:", p.read(9))
p.writers -= 1
print("one writer closed:", p.read(9))
p.writers -= 1
print("all writers closed:", p.read(9))

q = Pipe(4)
q.readers -= 1
print("write without a reader:", q.write("x"))
```

```java
public class Main {
    static class Pipe {
        final int room;
        String data = "";
        int writers = 1, readers = 1;
        Pipe(int room) { this.room = room; }

        String write(String text) {
            if (readers == 0) return "EPIPE";               // nobody will ever read this
            int n = Math.min(text.length(), room - data.length());
            data += text.substring(0, n);
            return n + " bytes" + (n < text.length() ? ", writer waits" : "");
        }

        String read(int max) {
            if (data.isEmpty()) return writers > 0 ? "reader waits" : "end of file";
            int n = Math.min(max, data.length());           // may be less than max
            String part = data.substring(0, n);
            data = data.substring(n);
            return part;
        }
    }

    public static void main(String[] args) {
        Pipe p = new Pipe(4);
        p.writers++;                                        // a child inherited the write end
        System.out.println("write abcdef: " + p.write("abcdef"));
        System.out.println("read 3: " + p.read(3));
        System.out.println("write ef: " + p.write("ef"));
        System.out.println("read 9: " + p.read(9));
        p.writers--;
        System.out.println("one writer closed: " + p.read(9));
        p.writers--;
        System.out.println("all writers closed: " + p.read(9));

        Pipe q = new Pipe(4);
        q.readers--;
        System.out.println("write without a reader: " + q.write("x"));
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <string>

struct Pipe {
    size_t room;
    std::string data = "";
    int writers = 1, readers = 1;

    std::string write(const std::string& text) {
        if (readers == 0) return "EPIPE";            // nobody will ever read this
        size_t n = std::min(text.size(), room - data.size());
        data += text.substr(0, n);
        return std::to_string(n) + " bytes" + (n < text.size() ? ", writer waits" : "");
    }

    std::string read(size_t max) {
        if (data.empty()) return writers > 0 ? "reader waits" : "end of file";
        std::string part = data.substr(0, max);      // may be less than max
        data.erase(0, part.size());
        return part;
    }
};

int main() {
    Pipe p{4};
    p.writers++;                                     // a child inherited the write end
    std::cout << "write abcdef: " << p.write("abcdef") << "\n";
    std::cout << "read 3: " << p.read(3) << "\n";
    std::cout << "write ef: " << p.write("ef") << "\n";
    std::cout << "read 9: " << p.read(9) << "\n";
    p.writers--;
    std::cout << "one writer closed: " << p.read(9) << "\n";
    p.writers--;
    std::cout << "all writers closed: " << p.read(9) << "\n";

    Pipe q{4};
    q.readers--;
    std::cout << "write without a reader: " << q.write("x") << "\n";
}
```

```go
package main

import "fmt"

type pipe struct {
	room             int
	data             string
	writers, readers int
}

func (p *pipe) write(text string) string {
	if p.readers == 0 {
		return "EPIPE" // nobody will ever read this
	}
	n := min(len(text), p.room-len(p.data))
	p.data += text[:n]
	if n < len(text) {
		return fmt.Sprint(n, " bytes, writer waits")
	}
	return fmt.Sprint(n, " bytes")
}

func (p *pipe) read(limit int) string {
	if p.data == "" && p.writers > 0 {
		return "reader waits"
	}
	if p.data == "" {
		return "end of file"
	}
	n := min(limit, len(p.data)) // may be less than the limit
	part := p.data[:n]
	p.data = p.data[n:]
	return part
}

func main() {
	p := &pipe{4, "", 1, 1}
	p.writers++ // a child inherited the write end
	fmt.Println("write abcdef:", p.write("abcdef"))
	fmt.Println("read 3:", p.read(3))
	fmt.Println("write ef:", p.write("ef"))
	fmt.Println("read 9:", p.read(9))
	p.writers--
	fmt.Println("one writer closed:", p.read(9))
	p.writers--
	fmt.Println("all writers closed:", p.read(9))

	q := &pipe{4, "", 1, 0}
	fmt.Println("write without a reader:", q.write("x"))
}
```

```js
class Pipe {
  constructor(room) { Object.assign(this, { room, data: '', writers: 1, readers: 1 }); }

  write(text) {
    if (this.readers === 0) return 'EPIPE'; // nobody will ever read this
    const part = text.slice(0, this.room - this.data.length);
    this.data += part;
    return `${part.length} bytes${part === text ? '' : ', writer waits'}`;
  }

  read(max) {
    if (!this.data) return this.writers > 0 ? 'reader waits' : 'end of file';
    const part = this.data.slice(0, max); // may be less than max
    this.data = this.data.slice(max);
    return part;
  }
}

const p = new Pipe(4);
p.writers++; // a child inherited the write end
console.log('write abcdef:', p.write('abcdef'));
console.log('read 3:', p.read(3));
console.log('write ef:', p.write('ef'));
console.log('read 9:', p.read(9));
p.writers--;
console.log('one writer closed:', p.read(9));
p.writers--;
console.log('all writers closed:', p.read(9));

const q = new Pipe(4);
q.readers--;
console.log('write without a reader:', q.write('x'));
```

```output
write abcdef: 4 bytes, writer waits
read 3: abc
write ef: 2 bytes
read 9: def
one writer closed: reader waits
all writers closed: end of file
write without a reader: EPIPE
```

**What differs between the languages.** A C++ program is ended silently by SIGPIPE. Python ignores the signal and raises `BrokenPipeError`. Go ends the program if descriptor 1 or 2 is broken, and returns an error for all others. In Java, an ordinary output stream throws an `IOException`, but `System.out` hides the error. Only `System.out.checkError()` shows it, so a Java program can go on writing for nobody. In Node, `write` on a stream, such as the stdin of a child process, returns `false` when the stream's own buffer is full. If you ignore that, the data collects in the memory of your program, and the backpressure is lost.

## What goes wrong
- **The parent hangs.** It starts a child with two pipes and reads stdout to the end first. The child writes more than 64 KiB to stderr, blocks, and never finishes stdout. Both wait forever. Read both streams at the same time, or join them. In Python, `communicate()` does it.
- **The reader never ends.** Someone still holds a write end, often the parent itself or a background child. Close the ends that you do not use directly after fork.
- **`sort data.txt > data.txt` gives an empty file.** The shell empties the file before `sort` starts. Use `sort -o data.txt data.txt`, or write to a new file and rename it.
- **An error in the middle is lost.** The exit code of a pipeline is the code of the last command. In bash, `set -o pipefail` reports a failure of any part.
- **`sudo echo 1 > /etc/file` is denied.** Your own shell opens the file, not sudo. Use `echo 1 | sudo tee /etc/file`.

## One level deeper
On Linux, the buffer is a ring of 16 pages of 4 KiB, so 65,536 bytes. A program can change it with `fcntl` and `F_SETPIPE_SZ`, without special rights up to 1 MiB by default. A user with very many pipes gets smaller ones.

Writes of up to 4,096 bytes (`PIPE_BUF`) are **atomic**: they arrive in one piece, even with several writers. Longer writes can be mixed. A pipe also has no message borders. Two writes of 10 bytes can arrive as one read of 20. A program that needs messages must mark them itself, as with TCP. See [[message-framing]].

There is a second buffer, and many people confuse the two. The C library collects output **inside the program**. For a terminal it sends each line, and for a pipe it waits for a full block. So `tail -f app.log | grep ERROR | cut -c1-80` seems to hang, because `grep` holds its lines back. The pipe is innocent. Use `grep --line-buffered`.

Each byte in a pipe is normally copied twice: from the writer to the kernel, and from the kernel to the reader. The Linux call `splice` can move pages between a file and a pipe without a copy through the program.

## Check yourself
? What is the difference between `a > b` and `a | b`?
! In the first, b is a file, and the output of a is written to it. In the second, b is a program. It runs at the same time as a and reads the output of a as its input.

? Why do error messages still appear on the screen with `job > out.txt`?
! `>` changes only number 1, stdout. Errors go to number 2, stderr, which still points to the terminal. Use `job > out.txt 2>&1` to send both to the file.

? `cat big.log | head -5` stops at once, although the file has 50 GB. Why?
! `head` ends after five lines, and the read end closes. The next write of `cat` gets SIGPIPE, and `cat` ends. Because of the small buffer, `cat` had read only a little more than `head` needed.

? A program starts a child, reads its stdout, and hangs only when the child reports many errors. Explain it.
! The child fills the pipe for stderr, which nobody reads. After 64 KiB it blocks in `write`. The parent waits for the end of stdout, which never comes. Read both pipes at the same time, or send stderr into stdout.
