short: Two ways for a server to send news without being asked. SSE is one HTTP response that never ends. WebSocket turns an HTTP connection into a channel for both directions.
lessons: http-https/12, http-https/22, api-design/4
---
## In plain words
You wait for a parcel. You can call the shop every five minutes: "Is it there?" That is polling. You can stay on the phone while the clerk tells you each step, and you only listen. That is **Server-Sent Events (SSE)**. Or you have an open line on which both of you speak whenever you want. That is **WebSocket**.

In exact words: SSE is a normal HTTP response of the type `text/event-stream` that stays open and carries text events from the server to the client. WebSocket is a protocol of its own. It starts with an HTTP request and then sends small messages in both directions over the same connection.

## Why it exists
In HTTP only the client can start. An [[http-request]] goes out, one response comes back, and that is all. If a price changes on the server, the page does not learn about it.

The first solution was **polling**: ask again every few seconds. Most answers say "nothing new", and the news still arrives late. Then came **long polling**: the server holds the request until there is news, answers, and the client asks again. This is fast, but each message costs a complete request with all its headers.

An open connection removes both costs. The question is then only whether one direction is enough.

## How it works
### SSE: a response without an end
```seq
Browser -> Server: GET /prices, Accept: text/event-stream
Server --> Browser: 200, Content-Type: text/event-stream
Server --> Browser: id: 1, data: 101
Server --> Browser: id: 2, data: 99
note: The connection breaks. The browser waits and connects again
Browser -> Server: GET /prices, Last-Event-ID: 2
Server --> Browser: id: 3, data: 104
```

An event is a few lines of text, and an **empty line** ends it. The browser class `EventSource` reads this format, reconnects by itself, and tells the server the last ID that it received completely.

### WebSocket: HTTP opens the door, then leaves
```seq
Browser -> Server: GET /chat, Upgrade: websocket
Server --> Browser: 101 Switching Protocols
Browser -> Server: frame: "hello"
Server --> Browser: frame: "hi"
Server --> Browser: frame: "are you there?"
Browser -> Server: close frame
```

The request also carries a random `Sec-WebSocket-Key`. The server adds a fixed text from the standard to it, hashes both with SHA-1, and returns the result in `Sec-WebSocket-Accept`. This is no login. It only proves that the server really speaks WebSocket and did not answer by accident.

After the status `101`, the [[tcp-connection]] no longer carries HTTP. It carries **frames**. A frame is a small header with a type and a length, and then the data. TCP itself knows no messages, only bytes, so the length is necessary. See [[message-framing]].

| | SSE | WebSocket |
|---|---|---|
| Direction | Server to client | Both |
| Data | UTF-8 text | Text or binary |
| Reconnects | By itself after a break, not after an HTTP error | You write it |
| Missed messages | `Last-Event-ID`, if the server keeps old events | You write it |
| Proxies | See a long HTTP response | Must support the upgrade |

## Worked example
### One frame by hand
The browser sends the text `Hi`. It must **mask** its data: each byte is combined by XOR with one byte of a random key. The key here is `1a 2b 3c 4d`.

| Bytes | Meaning |
|---|---|
| `81` | Last part of the message, type 1 = text |
| `82` | Mask bit (`80`) + length 2 |
| `1a 2b 3c 4d` | The key |
| `52 42` | `48` XOR `1a` = `52`, and `69` XOR `2b` = `42` |

These are 8 bytes for 2 letters. The server sends its answers without a mask: `81 02 48 69`, 4 bytes.

The length field has only 7 bits. Values up to 125 are the length itself. 126 means that the real length follows in 2 more bytes, and 127 means 8 more bytes.

### What polling costs
A page has 20,000 viewers, and a new score arrives every 10 seconds. One poll costs about 1,000 bytes for both headers.

| | Requests or events per second | Traffic | Average delay |
|---|---|---|---|
| Polling every 4 s | 20,000 / 4 = 5,000 | 5 MB/s | 2 s |
| SSE, 50 bytes per event | 20,000 / 10 = 2,000 | 0.1 MB/s | Only the network |

## In code
A simulation without a network. First a WebSocket client frame is built, and the server removes the mask. Then an SSE client reads a stream that breaks in the middle of event 3, and connects again.

```python
def frame(text, key):                         # client frame for texts up to 125 bytes
    data = text.encode()
    head = bytes([0x81, 0x80 | len(data)])    # last part + text, mask bit + length
    return head + key + bytes(b ^ key[i % 4] for i, b in enumerate(data))

def unmask(f):
    n, key = f[1] & 0x7F, f[2:6]
    return bytes(b ^ key[i % 4] for i, b in enumerate(f[6:6 + n])).decode()

f = frame("price?", bytes([0x1A, 0x2B, 0x3C, 0x4D]))   # real code: a random key per frame
print("frame:", f.hex(" "))
print("server reads:", unmask(f))

EVENTS = [(1, "101"), (2, "99"), (3, "104"), (4, "103")]   # the server keeps old events

def stream(last_id):
    return "".join(f"id: {i}\ndata: {d}\n\n" for i, d in EVENTS if i > last_id)

def read(text, last_id):
    *complete, rest = text.split("\n\n")      # the rest has no empty line: not an event yet
    for block in complete:
        fields = dict(line.split(": ", 1) for line in block.split("\n"))
        last_id = int(fields["id"])
        print("event", last_id, "=", fields["data"])
    if rest:
        print("thrown away:", len(rest), "characters")
    return last_id

last = read(stream(0)[:45], 0)                # the connection breaks after 45 characters
print("reconnect with Last-Event-ID:", last)
last = read(stream(last), last)
```

```java
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    static byte[] frame(String text, byte[] key) {        // for texts up to 125 bytes
        byte[] data = text.getBytes(StandardCharsets.UTF_8), f = new byte[6 + data.length];
        f[0] = (byte) 0x81;                               // last part of the message + text
        f[1] = (byte) (0x80 | data.length);               // mask bit + length
        System.arraycopy(key, 0, f, 2, 4);
        for (int i = 0; i < data.length; i++) f[6 + i] = (byte) (data[i] ^ key[i % 4]);
        return f;
    }

    static String unmask(byte[] f) {
        byte[] data = new byte[f[1] & 0x7F];
        for (int i = 0; i < data.length; i++) data[i] = (byte) (f[6 + i] ^ f[2 + i % 4]);
        return new String(data, StandardCharsets.UTF_8);
    }

    static final String[] EVENTS = {"101", "99", "104", "103"};   // the server keeps old events

    static String stream(int lastId) {
        var out = new StringBuilder();
        for (int id = lastId + 1; id <= EVENTS.length; id++)
            out.append("id: " + id + "\ndata: " + EVENTS[id - 1] + "\n\n");
        return out.toString();
    }

    static int read(String text, int lastId) {
        int start = 0;
        for (int end; (end = text.indexOf("\n\n", start)) >= 0; start = end + 2) {
            String[] lines = text.substring(start, end).split("\n");
            lastId = Integer.parseInt(lines[0].substring(4));              // after "id: "
            System.out.println("event " + lastId + " = " + lines[1].substring(6));
        }
        int rest = text.length() - start;                 // no empty line: not an event yet
        if (rest > 0) System.out.println("thrown away: " + rest + " characters");
        return lastId;
    }

    public static void main(String[] args) {
        byte[] f = frame("price?", new byte[]{0x1A, 0x2B, 0x3C, 0x4D}); // real code: random key
        System.out.println("frame: " + HexFormat.ofDelimiter(" ").formatHex(f));
        System.out.println("server reads: " + unmask(f));
        int last = read(stream(0).substring(0, 45), 0);   // breaks after 45 characters
        System.out.println("reconnect with Last-Event-ID: " + last);
        read(stream(last), last);
    }
}
```

```cpp
#include <cstdio>
#include <iostream>
#include <string>
#include <vector>
using std::string;

string frame(const string& text, const string& key) {     // for texts up to 125 bytes
    string f{char(0x81), char(0x80 | text.size())};       // last part + text, mask bit + length
    f += key;
    for (size_t i = 0; i < text.size(); i++) f += char(text[i] ^ key[i % 4]);
    return f;
}

string unmask(const string& f) {
    string text(f[1] & 0x7F, ' ');
    for (size_t i = 0; i < text.size(); i++) text[i] = char(f[6 + i] ^ f[2 + i % 4]);
    return text;
}

const std::vector<string> EVENTS{"101", "99", "104", "103"};   // the server keeps old events

string stream(size_t last_id) {
    string out;
    for (size_t id = last_id + 1; id <= EVENTS.size(); id++)
        out += "id: " + std::to_string(id) + "\ndata: " + EVENTS[id - 1] + "\n\n";
    return out;
}

int read_events(const string& text, int last_id) {
    size_t start = 0;
    for (size_t end; (end = text.find("\n\n", start)) != string::npos; start = end + 2) {
        const size_t line = text.find('\n', start);
        last_id = std::stoi(text.substr(start + 4, line - start - 4));       // after "id: "
        std::cout << "event " << last_id << " = "
                  << text.substr(line + 7, end - line - 7) << "\n";          // after "data: "
    }
    if (start < text.size())                              // no empty line: not an event yet
        std::cout << "thrown away: " << text.size() - start << " characters\n";
    return last_id;
}

int main() {
    const string f = frame("price?", "\x1A\x2B\x3C\x4D"); // real code: a random key per frame
    std::cout << "frame:";
    for (unsigned char c : f) { char hex[4]; std::snprintf(hex, 4, " %02x", c); std::cout << hex; }
    std::cout << "\nserver reads: " << unmask(f) << "\n";
    const int last = read_events(stream(0).substr(0, 45), 0);   // breaks after 45 characters
    std::cout << "reconnect with Last-Event-ID: " << last << "\n";
    read_events(stream(last), last);
}
```

```go
package main

import (
	"fmt"
	"strings"
)

func frame(text string, key [4]byte) []byte { // client frame for texts up to 125 bytes
	f := append([]byte{0x81, 0x80 | byte(len(text))}, key[:]...) // text, mask bit + length, key
	for i := range len(text) {
		f = append(f, text[i]^key[i%4])
	}
	return f
}

func unmask(f []byte) string {
	data := make([]byte, f[1]&0x7F)
	for i := range data {
		data[i] = f[6+i] ^ f[2+i%4]
	}
	return string(data)
}

var events = []string{"101", "99", "104", "103"} // the server keeps old events

func stream(lastID int) string {
	out := ""
	for i, data := range events[lastID:] {
		out += fmt.Sprintf("id: %d\ndata: %s\n\n", lastID+i+1, data)
	}
	return out
}

func read(text string, lastID int) int {
	for {
		block, rest, found := strings.Cut(text, "\n\n")
		if !found { // no empty line: not an event yet
			if text != "" {
				fmt.Println("thrown away:", len(text), "characters")
			}
			return lastID
		}
		data := ""
		fmt.Sscanf(block, "id: %d\ndata: %s", &lastID, &data)
		fmt.Println("event", lastID, "=", data)
		text = rest
	}
}

func main() {
	f := frame("price?", [4]byte{0x1A, 0x2B, 0x3C, 0x4D}) // real code: a random key per frame
	fmt.Printf("frame: % x\nserver reads: %s\n", f, unmask(f))
	last := read(stream(0)[:45], 0) // the connection breaks after 45 characters
	fmt.Println("reconnect with Last-Event-ID:", last)
	read(stream(last), last)
}
```

```js
function frame(text, key) {                     // client frame for texts up to 125 bytes
  const data = Buffer.from(text);
  const head = [0x81, 0x80 | data.length];      // last part + text, mask bit + length
  return Buffer.from([...head, ...key, ...data.map((b, i) => b ^ key[i % 4])]);
}

function unmask(f) {
  const n = f[1] & 0x7f, key = f.subarray(2, 6);
  return Buffer.from(f.subarray(6, 6 + n).map((b, i) => b ^ key[i % 4])).toString();
}

const f = frame('price?', [0x1a, 0x2b, 0x3c, 0x4d]);   // real code: a random key per frame
console.log('frame:', f.toString('hex').match(/../g).join(' '));
console.log('server reads:', unmask(f));

const EVENTS = [[1, '101'], [2, '99'], [3, '104'], [4, '103']];   // the server keeps old events

const stream = lastId => EVENTS.filter(([id]) => id > lastId)
  .map(([id, data]) => `id: ${id}\ndata: ${data}\n\n`).join('');

function read(text, lastId) {
  const blocks = text.split('\n\n');
  const rest = blocks.pop();                    // no empty line: not an event yet
  for (const block of blocks) {
    const fields = Object.fromEntries(block.split('\n').map(line => line.split(': ')));
    lastId = Number(fields.id);
    console.log('event', lastId, '=', fields.data);
  }
  if (rest) console.log('thrown away:', rest.length, 'characters');
  return lastId;
}

const last = read(stream(0).slice(0, 45), 0);   // the connection breaks after 45 characters
console.log('reconnect with Last-Event-ID:', last);
read(stream(last), last);
```

```output
frame: 81 86 1a 2b 3c 4d 6a 59 55 2e 7f 14
server reads: price?
event 1 = 101
event 2 = 99
thrown away: 12 characters
reconnect with Last-Event-ID: 2
event 3 = 104
event 4 = 103
```

**What differs between the languages.** All five need `& 0x7F` to remove the mask bit from the length. In Java a byte is signed, so a byte such as `0x81` reads as -127 until you write `& 0xFF`. In C++ a `char` may be signed too. For SSE, the normal HTTP server of each language is enough. For WebSocket, Java and Node have a client built in, but servers normally use a library, such as `ws` for Node or `websockets` for Python.

## What goes wrong
- **Events arrive in groups or not at all.** A proxy collects the response before it passes it on. In Nginx, turn off `proxy_buffering` for this path or send the header `X-Accel-Buffering: no`.
- **The connection dies after 60 quiet seconds.** That is the default read timeout of Nginx. Every 20 to 30 seconds, let the server send a ping frame, or a comment line such as `: ping` for SSE. JavaScript in a browser cannot send ping frames.
- **SSE stays dead after a deployment.** `EventSource` reconnects after a broken connection. If the answer is an error such as 502, or has the wrong content type, it gives up. Listen for `error`, check for `readyState` 2 (closed), and create a new `EventSource` after a pause.
- **The site hangs with seven open tabs.** With HTTP/1.1 a browser opens about six connections per host, and each SSE stream uses one. Use HTTP/2.
- **Another website opens your WebSocket.** The browser sends cookies with the upgrade request, and [[cors]] does not apply to it. The server must check the `Origin` header.

| Choose | When |
|---|---|
| Polling | News every few minutes, or a delay does not matter |
| SSE | Only the server speaks: prices, progress, text from a language model |
| WebSocket | Both sides speak often: chat, games, shared editing |

## One level deeper
**Masking is not encryption.** The key stands in the same frame. It protects old proxies: without it, a hostile page could choose bytes that look like an HTTP request, and a proxy might store a false answer. For secrecy use `wss://`, which runs over TLS.

**One slow client can kill the server.** A phone in a tunnel stops reading, and unsent messages pile up in your memory. Give each client a queue with a limit. When it is full, drop old values or close the connection. This is [[backpressure]].

**Connections belong to one server.** If two users of a chat are connected to different servers, the message must pass through a shared channel, such as Redis pub/sub. An idle connection is cheap when an [[event-loop]] or light threads wait for it, so the memory per user matters more than processor time.

**Deployments move everybody.** A restart sends all clients back at the same moment. Let them wait a random time first, and close connections in small groups.

**With HTTP/2 there is no `Upgrade`.** A WebSocket is then opened with a special `CONNECT` request and becomes one stream among others (RFC 8441).

## Check yourself
? What is the most important difference between SSE and WebSocket?
! The direction. SSE carries text from the server to the client inside a normal HTTP response. WebSocket carries text and binary data in both directions, with its own protocol after the upgrade.

? How does an SSE client avoid losing events when the connection breaks?
! The browser sends the last complete ID in `Last-Event-ID` when it reconnects. The server sends everything after it. This works only if the server gives IDs and keeps recent events.

? You build a chat with SSE. How does the user send a message?
! With a normal POST request. SSE brings the messages of the others. This is often easier to run than WebSocket.

? In development the live prices come one by one. In production they come in groups of 30. Why?
! Something between server and browser buffers the response: a proxy, or a compression step that waits for more data. Switch off buffering for this path, and flush after each event.
