short: TCP delivers a stream of bytes without borders. Message framing is the rule that tells the reader where one message ends and the next begins, usually with a length in front.
lessons: tcp-udp/5, tcp-udp/13, http-https/6, http-https/20
---
## In plain words
Someone sends you a long text without spaces: "meetmeatnoonbringthekeys". All letters arrived, in the right order, and still you must guess where the words end. Spaces would solve it. So would a number before each word: "4meet2me2at".

A TCP connection has the same gap. It brings all bytes in the right order, but it does not remember in which pieces you sent them. **Message framing** is the agreement between sender and reader that marks the borders of messages inside a stream of bytes. A message together with its mark is called a **frame**.

## Why it exists
You write to a [[socket]] twice: `send("hello")` and `send("ok")`. The reader may get `hellook` in one read, or `he` and `llook`, or any other cut. All of this is correct. TCP cuts the stream into segments by size and timing, the network delays some of them, and `recv()` returns what is in the buffer at that moment.

On your laptop each send usually arrives as one read, because the messages are small and the network is idle. So the wrong code passes all tests. In production the messages are larger, the sender is faster, and the reader is sometimes busy. Then messages are joined or cut, and the parser fails with errors that nobody can repeat.

[[udp]] does not have this problem. One send is one datagram, and one read returns one datagram.

## How it works
There are three common ways to mark the end.

| Way | Example | Good | Bad |
|---|---|---|---|
| Fixed size | Every message has 64 bytes | Simplest reader | Wastes space, hard to change |
| Delimiter | A line ends with `\n` | Easy to read and to type | The data must not contain the mark, or must escape it |
| Length prefix | 4 bytes with the length, then the body | Any content, the reader knows the size early | The sender must know the size before it starts |

The **length prefix** is the usual choice for binary protocols. The number has a fixed form, very often 4 bytes with the highest byte first. This order is called **big-endian** or network byte order.

```fields
Length = 5:32, Body h e l l o:40
Length = 2:32, Body o k:16
```

The reader keeps a buffer for each connection and repeats this after **every** read:

1. Add the new bytes to the end of the buffer.
2. Are fewer than 4 bytes there? Stop and wait for the next read.
3. Read the length. Is it larger than the allowed maximum? Close the connection.
4. Is the body incomplete? Stop and wait.
5. Take out the message and handle it. Go back to step 2, because another message may already be there.

```flow
read bytes > add to buffer > length complete? > size allowed? > body complete? > one message
```

Steps 2 and 4 handle messages that are cut. The loop in step 5 handles messages that are joined. Beginners often forget the loop. Then the last message stays in the buffer until more data arrives.

## Worked example
The sender writes `hello` and `ok`. With their prefixes these are 9 + 6 = 15 bytes. The reader gets them in three reads.

```cells
Read 1: 0, 0, 0
Read 2: 5, h, e, l, l
Read 3: o, 0, 0, 0, 2, o, k
```

| After read | In the buffer | What the reader knows | Result |
|---|---|---|---|
| 1 | 3 bytes | The length is not complete | Wait |
| 2 | 8 bytes | Length 5, but only 4 bytes of the body | Wait |
| 3 | 15 bytes | First frame complete, 15 - 9 = 6 left | `hello` |
| 3, loop | 6 bytes | Length 2, body complete, 0 left | `ok` |

Three reads and two messages. The numbers have no fixed relation, and correct code never expects one.

**The cost** is small: 4 bytes for each message. For messages of 200 bytes that is 2%.

## In code
The program builds one stream with three messages: `hi`, an empty one, and the word `grün`, which has 4 letters but 5 bytes. Then it plays the network and cuts the stream into pieces of different sizes. It prints the size of each message in bytes.

```python
LIMIT = 1000

def encode(body):
    return len(body).to_bytes(4, "big") + body

class Decoder:
    def __init__(self):
        self.buffer = b""

    def feed(self, chunk):
        self.buffer += chunk
        messages = []
        while len(self.buffer) >= 4:                  # a loop: several may be ready
            size = int.from_bytes(self.buffer[:4], "big")
            if size > LIMIT:
                raise ValueError("refused, too large")
            if len(self.buffer) < 4 + size:
                break                                 # the body is not complete yet
            messages.append(self.buffer[4:4 + size])
            self.buffer = self.buffer[4 + size:]
        return messages

def run(stream, cut):
    decoder, sizes, reads = Decoder(), [], 0
    for i in range(0, len(stream), cut):
        sizes += [len(m) for m in decoder.feed(stream[i:i + cut])]
        reads += 1
    print(f"cut {cut}: {reads} reads, messages", *sizes, f"| left over {len(decoder.buffer)}")

stream = b"".join(encode(t.encode()) for t in ["hi", "", "gr\u00fcn"])
print("stream:", len(stream), "bytes")
for cut in (19, 1, 3):
    run(stream, cut)
run(stream[:16], 16)                                  # the connection ends too early
try:
    Decoder().feed(b"\xff" * 4)
except ValueError as e:
    print("length ff ff ff ff:", e)
```

```java
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    static final int LIMIT = 1000;

    static byte[] encode(String text) {
        byte[] body = text.getBytes(StandardCharsets.UTF_8);
        return ByteBuffer.allocate(4 + body.length).putInt(body.length).put(body).array();
    }
    static class Decoder {
        byte[] buffer = new byte[0];
        List<byte[]> feed(byte[] chunk) {
            int old = buffer.length;
            buffer = Arrays.copyOf(buffer, old + chunk.length);
            System.arraycopy(chunk, 0, buffer, old, chunk.length);
            List<byte[]> messages = new ArrayList<>();
            while (buffer.length >= 4) {                    // a loop: several may be ready
                int size = ByteBuffer.wrap(buffer).getInt();
                if (size < 0 || size > LIMIT)               // int is signed: ff ff ff ff is -1
                    throw new IllegalArgumentException("refused, too large");
                if (buffer.length < 4 + size) break;        // the body is not complete yet
                messages.add(Arrays.copyOfRange(buffer, 4, 4 + size));
                buffer = Arrays.copyOfRange(buffer, 4 + size, buffer.length);
            }
            return messages;
        }
    }
    static void run(byte[] stream, int cut) {
        Decoder decoder = new Decoder();
        StringBuilder sizes = new StringBuilder();
        int reads = 0;
        for (int i = 0; i < stream.length; i += cut, reads++) {
            byte[] chunk = Arrays.copyOfRange(stream, i, Math.min(i + cut, stream.length));
            for (byte[] m : decoder.feed(chunk)) sizes.append(" ").append(m.length);
        }
        System.out.println("cut " + cut + ": " + reads + " reads, messages" + sizes
            + " | left over " + decoder.buffer.length);
    }
    public static void main(String[] args) {
        var out = new ByteArrayOutputStream();
        for (String t : List.of("hi", "", "gr\u00fcn")) out.writeBytes(encode(t));
        byte[] stream = out.toByteArray();
        System.out.println("stream: " + stream.length + " bytes");
        for (int cut : new int[] {19, 1, 3}) run(stream, cut);
        run(Arrays.copyOf(stream, 16), 16);                 // the connection ends too early
        try {
            new Decoder().feed(new byte[] {-1, -1, -1, -1});
        } catch (IllegalArgumentException e) {
            System.out.println("length ff ff ff ff: " + e.getMessage());
        }
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

constexpr uint32_t LIMIT = 1000;

std::string encode(const std::string& body) {
    auto n = static_cast<uint32_t>(body.size());
    std::string head;
    for (int shift : {24, 16, 8, 0}) head += static_cast<char>(n >> shift & 0xFF);
    return head + body;
}

struct Decoder {
    std::string buffer;

    std::vector<std::string> feed(const std::string& chunk) {
        buffer += chunk;
        std::vector<std::string> messages;
        while (buffer.size() >= 4) {                   // a loop: several may be ready
            uint32_t size = 0;
            for (int i = 0; i < 4; i++) size = size << 8 | static_cast<uint8_t>(buffer[i]);
            if (size > LIMIT) throw std::length_error("refused, too large");
            if (buffer.size() < 4 + size) break;       // the body is not complete yet
            messages.push_back(buffer.substr(4, size));
            buffer.erase(0, 4 + size);
        }
        return messages;
    }
};

void run(const std::string& stream, size_t cut) {
    Decoder decoder;
    std::string sizes;
    int reads = 0;
    for (size_t i = 0; i < stream.size(); i += cut, reads++)
        for (auto& m : decoder.feed(stream.substr(i, cut))) sizes += " " + std::to_string(m.size());
    std::cout << "cut " << cut << ": " << reads << " reads, messages" << sizes
              << " | left over " << decoder.buffer.size() << "\n";
}

int main() {
    std::string stream = encode("hi") + encode("") + encode("gr\xC3\xBCn");
    std::cout << "stream: " << stream.size() << " bytes\n";
    for (size_t cut : {19, 1, 3}) run(stream, cut);
    run(stream.substr(0, 16), 16);                     // the connection ends too early
    try {
        Decoder().feed("\xFF\xFF\xFF\xFF");
    } catch (const std::length_error& e) {
        std::cout << "length ff ff ff ff: " << e.what() << "\n";
    }
}
```

```go
package main

import (
	"encoding/binary"
	"errors"
	"fmt"
)

const limit = 1000

func encode(body string) []byte {
	head := binary.BigEndian.AppendUint32(nil, uint32(len(body)))
	return append(head, body...)
}

type decoder struct{ buffer []byte }

func (d *decoder) feed(chunk []byte) (messages []string, err error) {
	d.buffer = append(d.buffer, chunk...)
	for len(d.buffer) >= 4 { // a loop: several may be ready
		size := binary.BigEndian.Uint32(d.buffer)
		if size > limit {
			return messages, errors.New("refused, too large")
		}
		if len(d.buffer) < 4+int(size) {
			break // the body is not complete yet
		}
		messages = append(messages, string(d.buffer[4:4+size]))
		d.buffer = d.buffer[4+size:]
	}
	return messages, nil
}

func run(stream []byte, cut int) {
	d, sizes, reads := decoder{}, "", 0
	for i := 0; i < len(stream); i += cut {
		messages, _ := d.feed(stream[i:min(i+cut, len(stream))])
		for _, m := range messages {
			sizes += fmt.Sprintf(" %d", len(m))
		}
		reads++
	}
	fmt.Printf("cut %d: %d reads, messages%s | left over %d\n", cut, reads, sizes, len(d.buffer))
}

func main() {
	stream := append(append(encode("hi"), encode("")...), encode("gr\u00fcn")...)
	fmt.Println("stream:", len(stream), "bytes")
	for _, cut := range []int{19, 1, 3} {
		run(stream, cut)
	}
	run(stream[:16], 16) // the connection ends too early
	_, err := (&decoder{}).feed([]byte{255, 255, 255, 255})
	fmt.Println("length ff ff ff ff:", err)
}
```

```js
const LIMIT = 1000;

function encode(text) {
  const body = Buffer.from(text, 'utf8'), head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);            // bytes, not text.length
  return Buffer.concat([head, body]);
}

class Decoder {
  buffer = Buffer.alloc(0);

  feed(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const messages = [];
    while (this.buffer.length >= 4) {         // a loop: several may be ready
      const size = this.buffer.readUInt32BE(0);
      if (size > LIMIT) throw new RangeError('refused, too large');
      if (this.buffer.length < 4 + size) break; // the body is not complete yet
      messages.push(this.buffer.subarray(4, 4 + size));
      this.buffer = this.buffer.subarray(4 + size);
    }
    return messages;
  }
}

function run(stream, cut) {
  const decoder = new Decoder(), sizes = [];
  let reads = 0;
  for (let i = 0; i < stream.length; i += cut, reads++) {
    sizes.push(...decoder.feed(stream.subarray(i, i + cut)).map(m => m.length));
  }
  console.log(`cut ${cut}: ${reads} reads, messages ${sizes.join(' ')}` +
    ` | left over ${decoder.buffer.length}`);
}

const stream = Buffer.concat(['hi', '', 'gr\u00fcn'].map(encode));
console.log(`stream: ${stream.length} bytes`);
for (const cut of [19, 1, 3]) run(stream, cut);
run(stream.subarray(0, 16), 16);              // the connection ends too early
try {
  new Decoder().feed(Buffer.from([255, 255, 255, 255]));
} catch (e) {
  console.log(`length ff ff ff ff: ${e.message}`);
}
```

```output
stream: 19 bytes
cut 19: 1 reads, messages 2 0 5 | left over 0
cut 1: 19 reads, messages 2 0 5 | left over 0
cut 3: 7 reads, messages 2 0 5 | left over 0
cut 16: 1 reads, messages 2 0 | left over 6
length ff ff ff ff: refused, too large
```

**What differs between the languages.** The length must count bytes. `"grün".length` is 4 in Java and JavaScript, so encode the text first and measure then. In Java an `int` is signed: the length `ff ff ff ff` becomes -1 and passes a check that only asks "is it larger than the limit?". Go users can write `io.ReadFull` to read exactly 4 bytes and then exactly the body.

## What goes wrong
- **One read is treated as one message.** It works in tests and fails under load. Test the reader with one byte at a time, and with everything in one piece.
- **No maximum size.** A broken or hostile client sends a length of 4 GB, and the server reserves memory or waits forever. Check the length before you reserve anything.
- **Two sides count differently.** One side includes the 4 bytes of the prefix in the length, the other does not. The first message works or fails, and everything after it is nonsense. Write down one example in bytes for both teams.
- **The connection continues after an error.** After one wrong length, the reader does not know where the next message starts. Usually there is no way back. Close the connection.
- **The end of the stream inside a message is ignored.** Bytes are left in the buffer when the peer closes. Report an error, because the last message is lost.

## One level deeper
Real protocols use the same few ideas:

| Protocol | Frame |
|---|---|
| HTTP/1.1 | Headers end with an empty line, then `Content-Length` or chunks with their own sizes |
| HTTP/2 | 9-byte header with a 24-bit length. The default maximum is 16,384 bytes |
| gRPC | 1 byte for compression, 4 bytes for the length |
| PostgreSQL | 1 byte for the type, 4 bytes for the length, which includes these 4 bytes |
| Redis | `$5\r\nhello\r\n`: a length and a delimiter together |

**Cost of the buffer.** If you remove each small message from the front of a large buffer, every removal may move all the rest. With many messages in one read, the work grows with the square of the size. The Python, Java and C++ programs above do this to stay short. Good readers keep a read position and move the rest only once for each read.

**Framing is a security border.** If a proxy and a server disagree about where one HTTP request ends, an attacker can hide a second request inside the first. This is called **request smuggling**. It is a pure framing error.

**The subtle point: a timeout breaks the framing of a shared connection.** You send question 1, wait 2 seconds and give up. You send question 2 on the same connection. Now the late answer 1 arrives, and your program takes it for answer 2. So after a timeout, close the connection and do not return it to the [[connection-pool]]. The other cure is an id in every message, so that each answer names its question.

What stands inside the frame is a separate decision. See [[serialization]].

## Check yourself
? You call `send()` twice with 100 bytes each. Which sizes can the reader see?
! Any cut of the 200 bytes: one read of 200, two of 100, 50 and 150, and so on. Only the order and the total are fixed.

? Why must the reader loop after each read?
! One read can bring several complete messages. Without the loop, the second stays in the buffer until more bytes arrive, which may never happen.

? When is a delimiter better than a length prefix?
! When people read and type the protocol, or when the sender does not know the size before it starts. Log lines and JSON with one object per line are good examples. The data must not contain the raw delimiter.

? After a slow night, users sometimes see the data of other users. The service uses a pool of raw TCP connections and a 2-second timeout. What is your first suspicion?
! After a timeout, the connection goes back to the pool with an unread answer on its way. The next request reads that old answer. Close connections after a timeout, and put a request id into each message and check it.
