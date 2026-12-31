short: gRPC lets a program call a function on another machine. A schema file defines the functions, a compiler writes the client and server code, and HTTP/2 carries the small binary messages.
lessons: api-design/20, api-design/10, api-design/4, microservices/5
---
## In plain words
In an office you can write a letter to another department, with your own words and your own form. Or you can use the internal phone: you pick a name from the list, the line is already open, and the person answers in a fixed way. You can also stay on the line while news comes in.

**gRPC** is such a phone system for programs. It is a framework for **remote procedure calls**: your code calls a function, and the function runs in another [[process]], usually on another machine. The list of functions is a contract file, and code for both sides is generated from it.

## Why it exists
A team with 40 services and plain JSON over HTTP writes the same things again and again: build the URL, turn the object into text, set a [[timeout]], read the status, turn the text into an object. Each client does it slightly differently. A wrong field name shows up only at run time.

gRPC moves this work into generated code and a shared library:

- **One contract.** The `.proto` file names every function, its request and its reply.
- **Small messages.** The usual format is Protobuf. See [[serialization]].
- **Many calls on one connection.** HTTP/2 mixes them, so a slow call does not block the next one at the HTTP level.
- **Streams.** One call can carry many messages, in one direction or in both.
- **Deadlines and cancelling** are part of every call.

Compare it with [[rest]]: REST is about resources and works with any HTTP client. gRPC is about functions and needs the generated client.

## How it works
```
service BusTracker {
  rpc GetBus   (BusId) returns (Position);
  rpc WatchBus (BusId) returns (stream Position);
}
```

The word `stream` can stand on either side. That gives four types of call: one request and one reply (**unary**), server streaming, client streaming, and both directions.

### One call on the wire
Each call is one HTTP/2 **stream**, which is a numbered row of frames inside the shared connection. A frame is a small labelled block of bytes.

```seq
Client -> Server: HEADERS: POST /BusTracker/WatchBus, grpc-timeout: 500m
Client -> Server: DATA: request message, end of my side
Server --> Client: HEADERS: status 200, application/grpc
Server --> Client: DATA: message 1
Server --> Client: DATA: message 2
Server --> Client: HEADERS (trailers): grpc-status: 0
```

1. The path names the service and the function. The method is always POST.
2. Each message gets a prefix of five bytes: one byte says whether it is compressed, and four bytes hold its length.
3. The result comes **last**, in the **trailers**. These are headers after the body.

Why last? A stream can send 1,000 messages and then fail. The HTTP status was sent long before. So HTTP says 200, and the real result is `grpc-status`. A call that fails at once sends this status in its first and only headers. 0 is OK, 4 is DEADLINE_EXCEEDED, 14 is UNAVAILABLE.

### The channel
In the client, a **channel** is the long-lived object that holds the connections to a service. The generated client (the **stub**) uses it. Create the channel once and share it.

## Worked example
**The prefix.** A message has the three bytes `08 AC 02`. On the wire it becomes eight bytes:

```fields
Compressed? 00:1, Length 00 00 00 03:4, Message 08 AC 02:3
```

**The deadline.** The client allows 800 ms. Each trip over the network takes 10 ms.

| Time | What happens | `grpc-timeout` sent |
|---|---|---|
| 0 ms | The client calls Orders | `800m` |
| 10 ms | Orders receives it and starts its own work | |
| 260 ms | Orders has used 250 ms since the call arrived. It calls Stock with the rest | `550m` |
| 270 ms | Stock starts, and it would need 600 ms | |
| 800 ms | The client gives up: status 4 | |
| 820 ms | Stock stops: 270 + 550 | |

Without the header, and if nobody passes on the cancel signal of the client, Stock would work until 870 ms for nobody.

The header holds the **time left**, not a clock time. So the clocks of the machines need not agree. The price is a small error: the trip itself is not counted, so each server stops a little later than its caller.

## In code
A simulation of server streaming, without a network. The server puts the five-byte prefix before each message and checks the deadline on a simulated clock. The body arrives in pieces of 7 bytes, and the client must find the messages again.

```python
import struct

def serve(timeout_ms):
    """One position every 40 ms. Returns the body and the status for the trailers."""
    body, clock = b"", 0
    for stop in (4, 5, 6):
        clock += 40
        if clock > timeout_ms:
            return body, 4                      # DEADLINE_EXCEEDED: stop, nobody waits
        message = f"stop {stop}".encode()
        body += struct.pack(">BI", 0, len(message)) + message   # flag, length (big endian)
    return body, 0

def call(timeout_ms):
    print(f"grpc-timeout: {timeout_ms}m")
    body, status = serve(timeout_ms)
    buffer, chunks = b"", 0
    for i in range(0, len(body), 7):            # pieces do not follow message borders
        buffer += body[i:i + 7]
        chunks += 1
        while len(buffer) >= 5:
            size = struct.unpack(">BI", buffer[:5])[1]
            if len(buffer) < 5 + size:
                break                           # the rest of the message is still on its way
            print(" ", buffer[5:5 + size].decode())
            buffer = buffer[5 + size:]
    print(f"  {len(body)} bytes in {chunks} chunks, http 200, grpc-status {status}")

call(500)
call(100)
```

```java
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;

public class Main {
    record Reply(byte[] body, int status) {}

    /** One position every 40 ms. Returns the body and the status for the trailers. */
    static Reply serve(int timeoutMs) {
        var body = new ByteArrayOutputStream();
        int clock = 0;
        for (int stop = 4; stop <= 6; stop++) {
            clock += 40;
            if (clock > timeoutMs) return new Reply(body.toByteArray(), 4);  // DEADLINE_EXCEEDED
            byte[] message = ("stop " + stop).getBytes(StandardCharsets.UTF_8);
            body.writeBytes(ByteBuffer.allocate(5 + message.length)       // big endian by default
                .put((byte) 0).putInt(message.length).put(message).array());
        }
        return new Reply(body.toByteArray(), 0);
    }

    static void call(int timeoutMs) {
        System.out.println("grpc-timeout: " + timeoutMs + "m");
        Reply reply = serve(timeoutMs);
        byte[] body = reply.body();
        var buffer = ByteBuffer.allocate(1024);
        int chunks = 0;
        for (int i = 0; i < body.length; i += 7) {       // pieces do not follow message borders
            buffer.put(body, i, Math.min(7, body.length - i));
            chunks++;
            buffer.flip();                               // from filling to reading
            while (buffer.remaining() >= 5) {
                int size = buffer.getInt(buffer.position() + 1);
                if (buffer.remaining() < 5 + size) break;    // the rest is still on its way
                byte[] message = new byte[size];
                buffer.position(buffer.position() + 5).get(message);
                System.out.println("  " + new String(message, StandardCharsets.UTF_8));
            }
            buffer.compact();                            // keep the unread part
        }
        System.out.printf("  %d bytes in %d chunks, http 200, grpc-status %d%n",
            body.length, chunks, reply.status());
    }

    public static void main(String[] args) {
        call(500);
        call(100);
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <string>

struct Reply { std::string body; int status; };

std::string frame(const std::string& message) {
    std::string out(1, '\0');                            // flag: not compressed
    auto size = static_cast<uint32_t>(message.size());
    for (int shift = 24; shift >= 0; shift -= 8)         // the highest byte goes first
        out += static_cast<char>(size >> shift & 255);
    return out + message;
}

// One position every 40 ms. Returns the body and the status for the trailers.
Reply serve(int timeout_ms) {
    std::string body;
    int clock = 0;
    for (int stop = 4; stop <= 6; ++stop) {
        clock += 40;
        if (clock > timeout_ms) return {body, 4};        // DEADLINE_EXCEEDED: nobody waits
        body += frame("stop " + std::to_string(stop));
    }
    return {body, 0};
}

void call(int timeout_ms) {
    std::cout << "grpc-timeout: " << timeout_ms << "m\n";
    auto [body, status] = serve(timeout_ms);
    std::string buffer;
    int chunks = 0;
    for (size_t i = 0; i < body.size(); i += 7) {        // pieces do not follow message borders
        buffer += body.substr(i, 7);
        ++chunks;
        while (buffer.size() >= 5) {
            uint32_t size = 0;
            for (size_t k = 1; k < 5; ++k) size = size << 8 | static_cast<uint8_t>(buffer[k]);
            if (buffer.size() < 5 + size_t{size}) break; // the rest is still on its way
            std::cout << "  " << buffer.substr(5, size) << "\n";
            buffer.erase(0, 5 + size_t{size});
        }
    }
    std::cout << "  " << body.size() << " bytes in " << chunks
              << " chunks, http 200, grpc-status " << status << "\n";
}

int main() {
    call(500);
    call(100);
}
```

```go
package main

import (
	"encoding/binary"
	"fmt"
)

// One position every 40 ms. Returns the body and the status for the trailers.
func serve(timeoutMs int) (body []byte, status int) {
	clock := 0
	for stop := 4; stop <= 6; stop++ {
		clock += 40
		if clock > timeoutMs {
			return body, 4 // DEADLINE_EXCEEDED: stop, nobody waits
		}
		message := fmt.Sprint("stop ", stop)
		body = append(body, 0) // flag: not compressed
		body = binary.BigEndian.AppendUint32(body, uint32(len(message)))
		body = append(body, message...)
	}
	return body, 0
}

func call(timeoutMs int) {
	fmt.Printf("grpc-timeout: %dm\n", timeoutMs)
	body, status := serve(timeoutMs)
	var buffer []byte
	chunks := 0
	for i := 0; i < len(body); i += 7 { // pieces do not follow message borders
		buffer = append(buffer, body[i:min(i+7, len(body))]...)
		chunks++
		for len(buffer) >= 5 {
			end := 5 + int(binary.BigEndian.Uint32(buffer[1:5]))
			if len(buffer) < end {
				break // the rest of the message is still on its way
			}
			fmt.Println(" ", string(buffer[5:end]))
			buffer = buffer[end:]
		}
	}
	fmt.Printf("  %d bytes in %d chunks, http 200, grpc-status %d\n", len(body), chunks, status)
}

func main() {
	call(500)
	call(100)
}
```

```js
// One position every 40 ms. Returns the body and the status for the trailers.
function serve(timeoutMs) {
  const frames = [];
  let clock = 0;
  for (const stop of [4, 5, 6]) {
    clock += 40;
    if (clock > timeoutMs) return { body: Buffer.concat(frames), status: 4 }; // DEADLINE_EXCEEDED
    const message = Buffer.from(`stop ${stop}`);
    const prefix = Buffer.alloc(5);             // byte 0 stays 0: not compressed
    prefix.writeUInt32BE(message.length, 1);
    frames.push(prefix, message);
  }
  return { body: Buffer.concat(frames), status: 0 };
}

function call(timeoutMs) {
  console.log(`grpc-timeout: ${timeoutMs}m`);
  const { body, status } = serve(timeoutMs);
  let buffer = Buffer.alloc(0), chunks = 0;
  for (let i = 0; i < body.length; i += 7) {    // pieces do not follow message borders
    buffer = Buffer.concat([buffer, body.subarray(i, i + 7)]);
    chunks++;
    while (buffer.length >= 5) {
      const end = 5 + buffer.readUInt32BE(1);
      if (buffer.length < end) break;           // the rest of the message is still on its way
      console.log(' ', buffer.toString('utf8', 5, end));
      buffer = buffer.subarray(end);
    }
  }
  console.log(`  ${body.length} bytes in ${chunks} chunks, http 200, grpc-status ${status}`);
}

call(500);
call(100);
```

```output
grpc-timeout: 500m
  stop 4
  stop 5
  stop 6
  33 bytes in 5 chunks, http 200, grpc-status 0
grpc-timeout: 100m
  stop 4
  stop 5
  22 bytes in 4 chunks, http 200, grpc-status 4
```

**What differs between the languages.** In real gRPC, Go and Java pass the deadline on to the next service when you use the current context. In Python you calculate the remaining time yourself, and in C++ you must switch it on. Java's `ByteBuffer` is big endian by default. In the other languages you say so, or shift the bytes yourself.

## What goes wrong
- **No deadline.** By default a call may wait for ever. One stuck service then holds the threads of all its callers. Set a deadline on every call.
- **All traffic goes to one server.** A layer 4 [[load-balancer]] sees only connections, not calls. It chooses a server once per connection, and gRPC keeps one connection open. Balance each call: use a layer 7 proxy, which understands HTTP/2, or let the client connect to all servers with the policy `round_robin`. The default, `pick_first`, uses only one address.
- **The dashboard is green while calls fail.** Failed calls also have HTTP status 200. Measure `grpc-status`.
- **RESOURCE_EXHAUSTED on a large reply.** The usual limit for a received message is 4 MB. Do not just raise it. Send the list in pages or as a stream.
- **A blind retry.** DEADLINE_EXCEEDED does not say whether the work was done. Repeat only calls that are safe to repeat. See [[idempotency]].

| Choose | When |
|---|---|
| gRPC | Internal calls, many services, streams, several languages |
| REST with JSON | Public APIs, browsers, answers that caches should keep |

## One level deeper
**Browsers cannot speak it directly.** JavaScript in a page cannot control HTTP/2 frames or read the trailers. **gRPC-Web** therefore puts the trailers into the body, and a proxy such as Envoy, or the server itself, translates. It offers unary calls and server streaming, not the other two types.

**One connection is not free of blocking.** HTTP/2 removes the waiting between calls, but all streams share one TCP connection. One lost packet stops all of them until it is repeated. See [[head-of-line-blocking]]. There is also a limit of parallel streams, often about 100. Further calls wait inside the client, and it looks like a slow server.

**Streams push back.** HTTP/2 gives each stream a window. When the reader does not read, the window is used up and the sender must stop. This is [[backpressure]] that you get for free, unless your code collects the messages in its own list.

**When does gRPC retry alone?** Only when it is certain that the server code never saw the call. Everything else needs a retry policy. After the first response headers arrive, the call is **committed**, and no automatic retry is possible.

## Check yourself
? What is in a `.proto` file, and what is made from it?
! The messages with their numbered fields, and the services with their functions. A compiler makes the message classes, the client stub and a base for the server, in many languages.

? Why is the result of a call in the trailers and not in the HTTP status?
! The HTTP status is sent before the body. A stream can fail after many messages, and then only something at the end can report it.

? Why does gRPC send the remaining time and not the time of day at which the call must end?
! The clocks of two machines can differ by more than the whole deadline. A remaining time needs no common clock. The trip is not counted, so the server stops slightly too late.

? You scale a gRPC service from 2 to 6 copies, and the four new ones stay idle. Why?
! The clients keep their open connections to the old copies, and all calls run over them. Balance per call with a layer 7 proxy or in the client. Limiting the age of a connection on the server also helps, because clients then connect again.

? A server reports fast calls, but clients see 300 ms of waiting under load. What do you check?
! Whether the calls wait in the client for a free stream. Many long streams on one connection can use up the limit. Split the calls over several channels, and give them different settings, because gRPC may otherwise share one connection between them. Also check for packet loss, which stops all streams at once.
