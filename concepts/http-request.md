short: An HTTP request is a small message: what to do, with which resource, some headers and an optional body. The response has the same shape and starts with a status code.
lessons: http-https/5, http-https/0, http-https/18, http-https/20
---
## In plain words
Think of a paper form at an office counter. The top line says what you want: "change", "file 42". Below it are small fields such as your name and your language. Then there is an empty line, and after it you may attach pages. The clerk returns a form with the same layout, and its top line says how it went.

HTTP works like this. A client sends one **request** with a method, a target, headers and an optional body. The server answers with one **response** that has a status code, headers and an optional body. The server needs nothing from earlier requests to understand this one.

## Why it exists
A [[tcp-connection]] carries bytes in both directions, and nothing more. It does not know what a "file" or an "error" is, or where one message stops. Two programs that share only TCP must invent all of this for themselves.

The first version of HTTP was one line: `GET /page`. The server sent HTML and closed the connection. The client cannot say which language it reads, the server cannot say "this is an image" or "this page does not exist", and each file costs a new connection.

A common message format solves this for everybody. Because all requests look the same, tools in the middle can work without knowing your application: a [[reverse-proxy]] routes by host and path, a cache stores answers, and a log shows method, target and status.

## How it works
The client opens a connection, or takes an open one, and writes the request. Then it reads the response from the same connection.

```layers
Request line | POST /notes HTTP/1.1: method, target, version
Headers | Host: api.test and others, one "name: value" per line
Empty line | the headers are finished
Body | optional bytes, for example JSON
```

### Request line
The **HTTP method** says what the client wants. Three properties matter more than the names:

| Method | Safe (only reads) | Idempotent (repeating changes nothing more) |
|---|---|---|
| GET, HEAD | Yes | Yes |
| PUT, DELETE | No | Yes |
| POST, PATCH | No | Not promised |

These are promises to everybody on the way. A crawler follows GET links because GET is safe. A proxy may repeat a PUT after a broken connection because it is [[idempotency|idempotent]].

### Headers
A **request header** is a name, a colon and a value. Names ignore upper and lower case. Each HTTP header has its own job: `Host` picks the site, because many sites share one IP address. `Accept` says which formats the client can read. `Content-Type` says what the attached body is.

### Where the body ends
TCP has no message borders, so the receiver needs a rule. This is [[message-framing]]:

1. Read until the empty line, the four bytes CR LF CR LF.
2. If there is `Content-Length: 13`, read exactly 13 more **bytes**.
3. If there is `Transfer-Encoding: chunked`, read chunks. Each one starts with its size, and a chunk of size 0 is the end.
4. If a request has neither, it has no body. The next byte belongs to the next request.

### The response
It has the same shape, but the first line is a status line: `HTTP/1.1 201 Created`. The number is for programs ([[http-status]]), and the words after it are only for people. One rule differs: a response with neither length nor chunks ends when the server closes the connection. A 204, a 304 and every answer to HEAD have no body at all.

## Worked example
This request creates a note. Each line ends with two invisible bytes, CR and LF.

| Part | Bytes |
|---|---|
| `POST /notes HTTP/1.1` | 20 + 2 = 22 |
| `Host: api.test` | 14 + 2 = 16 |
| `Content-Length: 13` | 18 + 2 = 20 |
| empty line | 2 |
| `{"t":"café"}` | 13 |
| **Total** | **73** |

The body has 12 characters but 13 bytes, because `é` needs two bytes in UTF-8. A client that sends 12 here loses the closing brace. Worse, the `}` stays in the connection and becomes the first byte of the next request.

Now the server reads 64 bytes at a time. The first read contains the 60 bytes of the head and 4 bytes of the body. So the server knows all headers, but it must wait: 4 of 13. The second read brings the missing 9 bytes **and** the start of whatever comes next. One read is not one request.

## In code
A small HTTP/1.1 parser, without a network. It receives three requests in pieces of 64 bytes, as a socket could deliver them. It handles only `Content-Length`; a real parser checks far more.

```python
class Parser:
    def __init__(self):
        self.buf = b""

    def feed(self, piece):
        print("read", len(piece), "bytes")
        self.buf += piece
        while self.step():        # one read can finish several requests
            pass

    def step(self):
        end = self.buf.find(b"\r\n\r\n")
        if end < 0:
            print("  wait: headers not complete")
            return False
        first, *lines = self.buf[:end].decode("ascii").split("\r\n")
        method, target, _ = first.split(" ")
        head = {}
        for line in lines:
            name, value = line.split(":", 1)
            head[name.lower()] = value.strip()    # names ignore case
        if "host" not in head or {"content-length", "transfer-encoding"} <= head.keys():
            print("  400: unclear request, close the connection")
            return False
        start, need = end + 4, int(head.get("content-length", 0))
        if len(self.buf) - start < need:
            print(f"  wait: body {len(self.buf) - start} of {need} bytes")
            return False
        body = self.buf[start:start + need]
        print(f"  {method} {target} host={head['host']}",
              f"body={need} bytes, {len(body.decode())} characters")
        self.buf = self.buf[start + need:]        # the rest is the next request
        return True

wire = ("POST /notes HTTP/1.1\r\nHost: api.test\r\nContent-Length: 13\r\n\r\n"
        '{"t":"caf\u00e9"}'
        "GET /notes/7?full=1 HTTP/1.1\r\nhost: api.test\r\n\r\n"
        "POST /x HTTP/1.1\r\nHost: api.test\r\nContent-Length: 4\r\n"
        "Transfer-Encoding: chunked\r\n\r\n").encode()
p = Parser()
for i in range(0, len(wire), 64):
    p.feed(wire[i:i + 64])
```

```java
import java.io.ByteArrayOutputStream;
import java.util.*;
import static java.nio.charset.StandardCharsets.*;

public class Main {
    static byte[] buf = {};

    static void feed(byte[] piece) {
        System.out.println("read " + piece.length + " bytes");
        var all = new ByteArrayOutputStream();
        all.writeBytes(buf);
        all.writeBytes(piece);
        buf = all.toByteArray();
        while (step()) { }                         // one read can finish several requests
    }

    static boolean step() {
        // ISO_8859_1 maps one byte to one char, so positions in the text are byte positions
        int end = new String(buf, ISO_8859_1).indexOf("\r\n\r\n");
        if (end < 0) return say("wait: headers not complete");
        String[] lines = new String(buf, 0, end, US_ASCII).split("\r\n");
        String[] first = lines[0].split(" ");
        var head = new TreeMap<String, String>(String.CASE_INSENSITIVE_ORDER);
        for (int i = 1; i < lines.length; i++) {
            String[] kv = lines[i].split(":", 2);
            head.put(kv[0], kv[1].strip());
        }
        boolean both = head.containsKey("content-length") && head.containsKey("transfer-encoding");
        if (!head.containsKey("host") || both)
            return say("400: unclear request, close the connection");
        int start = end + 4, need = Integer.parseInt(head.getOrDefault("content-length", "0"));
        if (buf.length - start < need)
            return say("wait: body " + (buf.length - start) + " of " + need + " bytes");
        String body = new String(buf, start, need, UTF_8);
        say(first[0] + " " + first[1] + " host=" + head.get("host")
            + " body=" + need + " bytes, " + body.length() + " characters");
        buf = Arrays.copyOfRange(buf, start + need, buf.length);  // the rest is the next request
        return true;
    }
    static boolean say(String s) { System.out.println("  " + s); return false; }

    public static void main(String[] args) {
        byte[] wire = ("POST /notes HTTP/1.1\r\nHost: api.test\r\nContent-Length: 13\r\n\r\n"
            + "{\"t\":\"caf\u00e9\"}"
            + "GET /notes/7?full=1 HTTP/1.1\r\nhost: api.test\r\n\r\n"
            + "POST /x HTTP/1.1\r\nHost: api.test\r\nContent-Length: 4\r\n"
            + "Transfer-Encoding: chunked\r\n\r\n").getBytes(UTF_8);
        for (int i = 0; i < wire.length; i += 64)
            feed(Arrays.copyOfRange(wire, i, Math.min(i + 64, wire.length)));
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <map>
#include <sstream>
#include <string>

std::string buf;                                    // a std::string is a row of bytes

bool say(const std::string& s) { std::cout << "  " << s << "\n"; return false; }

bool step() {
    size_t end = buf.find("\r\n\r\n");
    if (end == std::string::npos) return say("wait: headers not complete");
    std::istringstream lines(buf.substr(0, end));
    std::string method, target, version, line;
    lines >> method >> target >> version;
    std::getline(lines, line);                      // finish the request line
    std::map<std::string, std::string> head;
    while (std::getline(lines, line)) {
        if (line.back() == '\r') line.pop_back();
        size_t colon = line.find(':');
        std::string name = line.substr(0, colon);
        for (char& c : name) if (c >= 'A' && c <= 'Z') c += 32;   // names ignore case
        head[name] = line.substr(line.find_first_not_of(' ', colon + 1));
    }
    bool sized = head.contains("content-length");
    if (!head.contains("host") || (sized && head.contains("transfer-encoding")))
        return say("400: unclear request, close the connection");
    size_t start = end + 4, need = sized ? std::stoul(head["content-length"]) : 0;
    if (buf.size() - start < need)
        return say("wait: body " + std::to_string(buf.size() - start) + " of "
                   + std::to_string(need) + " bytes");
    std::string body = buf.substr(start, need);     // in UTF-8, bytes 10xxxxxx only continue
    auto chars = std::ranges::count_if(body, [](char c) { return (c & 0xC0) != 0x80; });
    say(method + " " + target + " host=" + head["host"] + " body=" + std::to_string(need)
        + " bytes, " + std::to_string(chars) + " characters");
    buf.erase(0, start + need);                     // the rest is the next request
    return true;
}

int main() {
    std::string wire = "POST /notes HTTP/1.1\r\nHost: api.test\r\nContent-Length: 13\r\n\r\n"
        "{\"t\":\"caf\xC3\xA9\"}"
        "GET /notes/7?full=1 HTTP/1.1\r\nhost: api.test\r\n\r\n"
        "POST /x HTTP/1.1\r\nHost: api.test\r\nContent-Length: 4\r\n"
        "Transfer-Encoding: chunked\r\n\r\n";
    for (size_t i = 0; i < wire.size(); i += 64) {
        std::string piece = wire.substr(i, 64);
        std::cout << "read " << piece.size() << " bytes\n";
        buf += piece;
        while (step()) { }                          // one read can finish several requests
    }
}
```

```go
package main

import (
	"bytes"
	"fmt"
	"strconv"
	"strings"
	"unicode/utf8"
)

var buf []byte

func step() bool {
	raw, rest, ok := bytes.Cut(buf, []byte("\r\n\r\n"))
	if !ok {
		fmt.Println("  wait: headers not complete")
		return false
	}
	lines := strings.Split(string(raw), "\r\n")
	first := strings.Split(lines[0], " ")
	head := map[string]string{}
	for _, line := range lines[1:] {
		name, value, _ := strings.Cut(line, ":")
		head[strings.ToLower(name)] = strings.TrimSpace(value) // names ignore case
	}
	length, sized := head["content-length"]
	_, chunked := head["transfer-encoding"]
	if head["host"] == "" || sized && chunked {
		fmt.Println("  400: unclear request, close the connection")
		return false
	}
	need, _ := strconv.Atoi(length) // no header: 0
	if len(rest) < need {
		fmt.Printf("  wait: body %d of %d bytes\n", len(rest), need)
		return false
	}
	fmt.Printf("  %s %s host=%s body=%d bytes, %d characters\n",
		first[0], first[1], head["host"], need, utf8.RuneCount(rest[:need]))
	buf = rest[need:] // the rest is the next request
	return true
}

func main() {
	wire := []byte("POST /notes HTTP/1.1\r\nHost: api.test\r\nContent-Length: 13\r\n\r\n" +
		"{\"t\":\"caf\u00e9\"}" + "GET /notes/7?full=1 HTTP/1.1\r\nhost: api.test\r\n\r\n" +
		"POST /x HTTP/1.1\r\nHost: api.test\r\nContent-Length: 4\r\n" +
		"Transfer-Encoding: chunked\r\n\r\n")
	for i := 0; i < len(wire); i += 64 {
		piece := wire[i:min(i+64, len(wire))]
		fmt.Println("read", len(piece), "bytes")
		buf = append(buf, piece...)
		for step() { // one read can finish several requests
		}
	}
}
```

```js
let buf = Buffer.alloc(0);

function step() {
  const end = buf.indexOf('\r\n\r\n');            // a Buffer counts bytes, a string does not
  if (end < 0) return say('wait: headers not complete');
  const [first, ...lines] = buf.toString('latin1', 0, end).split('\r\n');
  const [method, target] = first.split(' ');
  const head = {};
  for (const line of lines) {
    const colon = line.indexOf(':');
    head[line.slice(0, colon).toLowerCase()] = line.slice(colon + 1).trim(); // names ignore case
  }
  if (!head.host || (head['content-length'] && head['transfer-encoding'])) {
    return say('400: unclear request, close the connection');
  }
  const start = end + 4, need = Number(head['content-length'] ?? 0);
  if (buf.length - start < need) return say(`wait: body ${buf.length - start} of ${need} bytes`);
  const body = buf.toString('utf8', start, start + need);
  say(`${method} ${target} host=${head.host} body=${need} bytes, ${[...body].length} characters`);
  buf = buf.subarray(start + need);               // the rest is the next request
  return true;
}
function say(text) { console.log('  ' + text); return false; }

const wire = Buffer.from(
  'POST /notes HTTP/1.1\r\nHost: api.test\r\nContent-Length: 13\r\n\r\n' +
  '{"t":"caf\u00e9"}' +
  'GET /notes/7?full=1 HTTP/1.1\r\nhost: api.test\r\n\r\n' +
  'POST /x HTTP/1.1\r\nHost: api.test\r\nContent-Length: 4\r\n' +
  'Transfer-Encoding: chunked\r\n\r\n');
for (let i = 0; i < wire.length; i += 64) {
  const piece = wire.subarray(i, i + 64);
  console.log('read', piece.length, 'bytes');
  buf = Buffer.concat([buf, piece]);
  while (step()) { }                              // one read can finish several requests
}
```

```output
read 64 bytes
  wait: body 4 of 13 bytes
read 64 bytes
  POST /notes host=api.test body=13 bytes, 12 characters
  GET /notes/7?full=1 host=api.test body=0 bytes, 0 characters
  wait: headers not complete
read 64 bytes
  wait: headers not complete
read 12 bytes
  400: unclear request, close the connection
```

**What differs between the languages.** Python separates `bytes` from `str`, and Go strings are bytes, so `len` is right for `Content-Length` when you use it on bytes. In Java and JavaScript the length of a string counts UTF-16 units, not bytes: for `"é"` it is 1. Use `getBytes(UTF_8).length` or `Buffer.byteLength(text)`. In real projects use an HTTP library, not your own parser.

## What goes wrong
- **`Content-Length` counts characters.** English tests pass, and the first name with an accent breaks. If the number is too small, JSON is cut. If it is too large, the server waits until its [[timeout]].
- **A GET changes data.** A link such as `/items/7/delete` is opened by a crawler or a link preview, and the item is gone. Use POST or DELETE for changes.
- **A POST is repeated after a lost answer.** The order exists twice. The client cannot know whether the server did the work, so send an [[idempotency|idempotency key]].
- **Secrets in the URL.** `?token=...` ends up in access logs and browser history. Put credentials in the `Authorization` header or in a cookie.
- **Headers grow too large.** Cookies and tokens add up until the server answers 400 or 431. Node.js accepts 16 KiB of headers by default, and Apache 8,190 bytes for each header line.

## One level deeper
**The meaning is separate from the bytes.** RFC 9110 defines methods, headers and status codes. RFC 9112 defines the text form of HTTP/1.1. HTTP/2 and HTTP/3 send the same meaning as binary frames: the request line becomes the fields `:method`, `:path`, `:scheme` and `:authority`. Your handler sees little difference, but the framing rules above disappear, because each frame carries its length. See [[head-of-line-blocking]].

**Two lengths are an attack.** Suppose a request has both `Content-Length` and `Transfer-Encoding`. The proxy in front follows one, the server behind it follows the other. They disagree about where the request ends, and the leftover bytes become the start of another user's request. This is **request smuggling**. RFC 9112 allows a server to reject such a request, or to follow `Transfer-Encoding` only, and it must close the connection after the answer.

**A body does not have to be complete before the answer.** A server can answer 413 (body too large) after the headers. A client with a big upload can send `Expect: 100-continue` and wait for the status 100 before it sends the body.

**HTTP is stateless, the connection is not.** One connection can carry requests of many users when a proxy reuses it. Never attach a login to the TCP connection. Each request must prove who sent it.

## Check yourself
? Which four parts does an HTTP/1.1 request have?
! The request line with method, target and version. The headers. One empty line. An optional body. Lines end with CR LF.

? Why is `Host` required, although the client already knows the IP address?
! Many sites share one IP address, and TCP tells the server only the address and the port. `Host` names the site. In HTTP/2 the field `:authority` has this job.

? What is the difference between safe and idempotent?
! A safe request only reads. An idempotent one may change data, but sending it twice leaves the server in the same state as sending it once. DELETE is idempotent and not safe.

? An API works for English text. For some users the server answers "unexpected end of JSON". What do you check first?
! The `Content-Length` of the client. It probably counts characters. Text with accents or Hindi letters has more bytes than characters, so the server cuts the body. Encode to UTF-8 first, then count the bytes.

? Your server calls `read()` once and parses the result as one request. It works on your laptop and fails in production. Why?
! TCP delivers a stream of bytes, not messages. On a real network a request can arrive in several pieces, or two requests in one piece. Keep a buffer, look for the end of the headers, and then count the body.
