short: Serialization turns an object in memory into bytes that can be sent or stored, and back again. JSON writes names as text. Protocol Buffers writes small numbers and needs a schema.
lessons: api-design/10, api-design/4, microservices/20
---
## In plain words
You want to send a cupboard to a friend. You cannot post it as it stands. You take it apart, pack flat pieces, and your friend builds it again. If each piece carries a full label, "left door, upper hinge", anybody can build it, but the box is heavy. If the pieces carry only numbers, the box is light, but your friend needs the same instruction sheet.

**Serialization** is the packing: it turns a value in memory into a sequence of bytes. **Deserialization** builds the value again. JSON is the box with full labels. Protocol Buffers (Protobuf) is the box with numbers, and its instruction sheet is called a **schema**.

## Why it exists
An object in memory is not one block of bytes. It holds pointers, which are addresses that mean something only inside one [[process]]. Its layout also depends on the language, the compiler and the processor. If you copy this memory to another machine, the addresses point to nothing.

So both sides must agree on a format that does not depend on memory. A good format answers four questions:

- Where does each value start and end?
- Which field is it?
- How is a number written, and in which byte order?
- What happens when the two sides have different versions of the program?

The last question is the hard one. Services are not updated at the same second, and a stored file can be older than the program that reads it. See [[api-versioning]].

## How it works
**JSON** sends the field names in every message. A reader needs no schema to split it into fields. The price is size, and the work of turning text into numbers.

**Protobuf** starts with a schema. A compiler generates the classes from it.

```
message User {
  int32  id   = 1;
  string name = 2;
}
```

The numbers 1 and 2 are the **field numbers**. Only they are sent, never the names. A message is a row of records, and each record is a **tag** followed by a value.

```fields
Tag of id:1, Value of id:2, Tag of name:1, Length:1, Text of name:3
```

### The tag
The tag is `field number × 8 + wire type`. The **wire type** says how long the value is, so a reader can jump over it. The four common ones are 0 (varint), 1 (always eight bytes, for example a `double`), 2 (a length, then that many bytes) and 5 (always four bytes, for example a `float`).

### The varint
A **varint** is an integer that uses only as many bytes as it needs. Each byte carries 7 bits of the number, lowest bits first. The top bit says "one more byte follows".

### An unknown field
1. The reader reads a tag with field number 3. Its schema ends at 2.
2. The wire type is 2, so it reads a length, for example 5.
3. It jumps over 5 bytes and goes on.

The old program works although it never heard of field 3.

## Worked example
Encode `id = 300, name = "Ana"`.

The number 300 is `1 0010 1100` in binary. Cut it into groups of 7 bits from the right: `0000010` and `0101100`.

| Part | Calculation | Byte |
|---|---|---|
| Tag of `id` | 1 × 8 + 0 | `08` |
| Low 7 bits, more follow | 128 + 44 = 172 | `AC` |
| High bits, last byte | 2 | `02` |
| Tag of `name` | 2 × 8 + 2 = 18 | `12` |
| Length | 3 | `03` |
| Text in UTF-8 | A, n, a | `41 6E 61` |

To check, go back: 2 × 128 + 44 = 300. The message has 8 bytes. The JSON text `{"id":300,"name":"Ana"}` has 23.

```bars
JSON: 23 bytes
Protobuf: 8 bytes
```

The gap depends on the data. With one long text inside, both formats have almost the same size, because the text itself costs the same.

## In code
A small encoder and decoder for the Protobuf wire format, written by hand. The writer is new and sends a third field. The reader is old and knows only two. To stay short, the reader handles only wire types 0 and 2. Real projects use the generated classes, which know all types and check for damaged input.

```python
def varint(n):
    n &= (1 << 64) - 1                      # a negative number becomes a huge positive one
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)           # top bit: one more byte follows
        n >>= 7
    out.append(n)
    return bytes(out)

def text(field, s):
    raw = s.encode()
    return varint(field << 3 | 2) + varint(len(raw)) + raw

def zigzag(n):
    return n << 1 ^ n >> 63                 # 0, -1, 1, -2 becomes 0, 1, 2, 3

def old_reader(data):
    pos = 0
    def number():
        nonlocal pos
        value = shift = 0
        while True:
            b = data[pos]
            pos += 1
            value |= (b & 127) << shift
            shift += 7
            if b < 128:
                return value
    while pos < len(data):
        tag = number()
        field, value = tag >> 3, number()   # a value, or the length of a text
        if tag & 7 == 2:
            pos += value
            value = data[pos - value:pos].decode()
        if field == 1: print("id:", value)
        elif field == 2: print("name:", value)
        else: print("skipped field", field)

message = varint(1 << 3) + varint(300) + text(2, "Ana") + text(3, "a@b.c")
print("bytes:", message.hex(" "))
old_reader(message)
print("-1 as int32:", len(varint(-1)), "bytes")
print("-1 as sint32:", len(varint(zigzag(-1))), "byte")
```

```java
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;

public class Main {
    static byte[] varint(long n) {
        var out = new ByteArrayOutputStream();
        while ((n & ~127L) != 0) {
            out.write((int) (n & 127 | 128));       // top bit: one more byte follows
            n >>>= 7;                               // >>> brings in zeros, also for negatives
        }
        out.write((int) n);
        return out.toByteArray();
    }
    static void text(ByteArrayOutputStream out, int field, String s) {
        byte[] raw = s.getBytes(StandardCharsets.UTF_8);
        out.writeBytes(varint(field << 3 | 2));
        out.writeBytes(varint(raw.length));
        out.writeBytes(raw);
    }
    static long zigzag(long n) { return n << 1 ^ n >> 63; }   // 0, -1, 1, -2 becomes 0, 1, 2, 3
    static long number(ByteBuffer in) {
        long value = 0;
        for (int shift = 0; ; shift += 7) {
            byte b = in.get();
            value |= (long) (b & 127) << shift;
            if (b >= 0) return value;               // a Java byte with the top bit set is negative
        }
    }
    static void oldReader(ByteBuffer in) {
        while (in.hasRemaining()) {
            long tag = number(in), field = tag >> 3, n = number(in);
            String value = "" + n;
            if ((tag & 7) == 2) {                   // n is the length of a text
                byte[] raw = new byte[(int) n];
                in.get(raw);
                value = new String(raw, StandardCharsets.UTF_8);
            }
            String label = field == 1 ? "id: " : "name: ";
            System.out.println(field > 2 ? "skipped field " + field : label + value);
        }
    }
    public static void main(String[] args) {
        var out = new ByteArrayOutputStream();
        out.writeBytes(varint(1 << 3));
        out.writeBytes(varint(300));
        text(out, 2, "Ana");
        text(out, 3, "a@b.c");
        System.out.println("bytes: " + HexFormat.ofDelimiter(" ").formatHex(out.toByteArray()));
        oldReader(ByteBuffer.wrap(out.toByteArray()));
        System.out.println("-1 as int32: " + varint(-1).length + " bytes");
        System.out.println("-1 as sint32: " + varint(zigzag(-1)).length + " byte");
    }
}
```

```cpp
#include <cstdint>
#include <format>
#include <iostream>
#include <string>

std::string varint(uint64_t n) {                    // a negative number arrives as a huge one
    std::string out;
    while (n > 127) {
        out += static_cast<char>((n & 127) | 128);  // top bit: one more byte follows
        n >>= 7;
    }
    return out += static_cast<char>(n);
}

std::string text(uint64_t field, const std::string& s) {
    return varint(field << 3 | 2) + varint(s.size()) + s;
}

uint64_t zigzag(int64_t n) {                        // 0, -1, 1, -2 becomes 0, 1, 2, 3
    return static_cast<uint64_t>(n) << 1 ^ static_cast<uint64_t>(n >> 63);
}

void old_reader(const std::string& data) {
    size_t pos = 0;
    auto number = [&] {
        uint64_t value = 0;
        for (int shift = 0;; shift += 7) {
            auto b = static_cast<uint8_t>(data.at(pos++));
            value |= static_cast<uint64_t>(b & 127) << shift;
            if (b < 128) return value;
        }
    };
    while (pos < data.size()) {
        uint64_t tag = number(), field = tag >> 3, n = number();
        std::string value = std::to_string(n);
        if ((tag & 7) == 2) {                       // n is the length of a text
            value = data.substr(pos, n);
            pos += n;
        }
        if (field == 1) std::cout << "id: " << value << "\n";
        else if (field == 2) std::cout << "name: " << value << "\n";
        else std::cout << "skipped field " << field << "\n";
    }
}

int main() {
    std::string message = varint(1 << 3) + varint(300) + text(2, "Ana") + text(3, "a@b.c");
    std::cout << "bytes:";
    for (char c : message) std::cout << std::format(" {:02x}", static_cast<uint8_t>(c));
    std::cout << "\n";
    old_reader(message);
    std::cout << "-1 as int32: " << varint(static_cast<uint64_t>(-1)).size() << " bytes\n";
    std::cout << "-1 as sint32: " << varint(zigzag(-1)).size() << " byte\n";
}
```

```go
package main

import (
	"encoding/binary"
	"fmt"
)

// The standard library already has this varint format: binary.AppendUvarint and binary.Uvarint.
func text(out []byte, field uint64, s string) []byte {
	out = binary.AppendUvarint(out, field<<3|2)
	out = binary.AppendUvarint(out, uint64(len(s)))
	return append(out, s...)
}

func zigzag(n int64) uint64 { return uint64(n<<1 ^ n>>63) } // 0, -1, 1, -2 becomes 0, 1, 2, 3

func size(n uint64) int { return len(binary.AppendUvarint(nil, n)) }

func oldReader(data []byte) {
	number := func() uint64 {
		value, used := binary.Uvarint(data)
		data = data[used:]
		return value
	}
	for len(data) > 0 {
		tag := number()
		field, n := tag>>3, number()
		value := fmt.Sprint(n)
		if tag&7 == 2 { // n is the length of a text
			value = string(data[:n])
			data = data[n:]
		}
		switch field {
		case 1:
			fmt.Println("id:", value)
		case 2:
			fmt.Println("name:", value)
		default:
			fmt.Println("skipped field", field)
		}
	}
}

func main() {
	message := binary.AppendUvarint(nil, 1<<3)
	message = binary.AppendUvarint(message, 300)
	message = text(message, 2, "Ana")
	message = text(message, 3, "a@b.c")
	fmt.Printf("bytes: % x\n", message)
	oldReader(message)
	minus := int64(-1)
	fmt.Println("-1 as int32:", size(uint64(minus)), "bytes")
	fmt.Println("-1 as sint32:", size(zigzag(minus)), "byte")
}
```

```js
function varint(number) {
  let n = BigInt.asUintN(64, BigInt(number)); // a negative number becomes a huge positive one
  const out = [];
  while (n > 127n) {
    out.push(Number(n & 127n) | 128);         // top bit: one more byte follows
    n >>= 7n;
  }
  out.push(Number(n));
  return Buffer.from(out);
}

function text(field, s) {
  const raw = Buffer.from(s);                 // UTF-8, so count bytes and not characters
  return Buffer.concat([varint(field << 3 | 2), varint(raw.length), raw]);
}

const zigzag = n => BigInt(n) << 1n ^ BigInt(n) >> 63n; // 0, -1, 1, -2 becomes 0, 1, 2, 3

function oldReader(data) {
  let pos = 0;
  const number = () => {
    let value = 0n;
    for (let shift = 0n; ; shift += 7n) {
      const b = data[pos++];
      value |= BigInt(b & 127) << shift;
      if (b < 128) return Number(value);
    }
  };
  while (pos < data.length) {
    const tag = number(), field = tag >> 3;
    let value = number();
    if ((tag & 7) === 2) {                    // it was the length of a text
      pos += value;
      value = data.toString('utf8', pos - value, pos);
    }
    if (field === 1) console.log('id:', value);
    else if (field === 2) console.log('name:', value);
    else console.log('skipped field', field);
  }
}

const message = Buffer.concat([varint(1 << 3), varint(300), text(2, 'Ana'), text(3, 'a@b.c')]);
console.log('bytes:', message.toString('hex').match(/../g).join(' '));
oldReader(message);
console.log('-1 as int32:', varint(-1).length, 'bytes');
console.log('-1 as sint32:', varint(zigzag(-1)).length, 'byte');
```

```output
bytes: 08 ac 02 12 03 41 6e 61 1a 05 61 40 62 2e 63
id: 300
name: Ana
skipped field 3
-1 as int32: 10 bytes
-1 as sint32: 1 byte
```

**What differs between the languages.** Integers are the trap. Python integers have no limit, so the code must cut -1 to 64 bits itself. Java has no unsigned `long` and needs `>>>`. JavaScript bit operators work on 32 bits, so the code uses `BigInt`. Go has varints in its standard library.

## What goes wrong
- **A field number is used again.** Field 4 was `discount`, was removed, and is now `delivery_fee`. Old programs and old stored messages still use 4 for the discount, so a reader takes one for the other without any error. Write `reserved 4;` when you remove a field.
- **Large integers change in JSON.** JavaScript stores numbers as 64-bit floats, exact only up to 2^53. `JSON.parse('9007199254740993')` gives 9007199254740992. Send long IDs as strings. See [[floating-point]].
- **"Zero" and "not set" look the same.** A plain `int32` in proto3 is not sent when it is 0. The reader cannot tell "price is 0" from "no price given". Mark the field `optional`, then its presence is recorded. Files that use the newer `edition = "2023"` record it by default.
- **Unsafe formats for input from outside.** Python `pickle` and native Java serialization can run code while they read. Never open such data from a source you do not trust.

| Choose | When |
|---|---|
| JSON | Public APIs, browsers, people read it while debugging |
| Protobuf | Internal calls and events, many messages, both sides share the schema |
| Avro | Many records of one type in files or an [[event-log]] |

## One level deeper
**A Protobuf message does not know its own end.** It has no start mark and no total length. If you write two messages one after another, a reader sees one message with repeated fields, and for a single field the last value wins. You need [[message-framing]] around it. [[grpc]] adds five bytes for this.

**Negative numbers are expensive in `int32`.** They are extended to 64 bits, so -1 takes ten bytes. `sint32` first maps small negative numbers to small positive ones (**zigzag**), and -1 takes one byte.

**The first 15 field numbers are cheaper.** Their tag fits in one byte. The numbers 16 to 2047 need two. Give the low numbers to fields that are in every message.

**The same message can have different bytes.** Protobuf does not guarantee the order of fields on the wire. JSON has the same problem. So never compare, hash or sign a message that you decoded and encoded again. Sign the bytes that were really sent, as a [[webhook]] does.

**Avro goes one step further.** It sends no field numbers at all, only values in the order of the schema. The reader must therefore have the exact schema of the writer. It compares this with its own schema, matches fields by name, and fills missing ones with defaults. Avro files store it once at the start. Kafka messages usually carry a schema ID instead.

## Check yourself
? Why can you not send the memory of an object directly?
! It contains addresses that are valid only in one process. The layout and the byte order also depend on the language and the machine. A format gives both sides the same rules.

? What are the bytes of `id = 5` when `id` has field number 1 and type `int32`?
! `08 05`. The tag is 1 × 8 + 0 = 8, and 5 fits in one varint byte.

? An old reader receives a message with a field that it does not know. What happens in Protobuf?
! The tag contains the wire type, so the reader knows how many bytes to jump over. It continues with the next field. Current Protobuf versions also keep the unknown bytes and write them out again.

? A teammate renames a Protobuf field and keeps its number. Is that safe?
! For the binary format, yes, because names are not sent. It breaks clients that use the JSON form of Protobuf, where the name is in the text. The generated code also changes, so callers must be adapted when they update the schema.

? After a release, some orders show a delivery fee that equals an old discount. The services report no errors. What do you suspect?
! A field number was used again. The type is the same, so an old message decodes without an error into the wrong field. Give the new field a fresh number and mark the old one as reserved.
