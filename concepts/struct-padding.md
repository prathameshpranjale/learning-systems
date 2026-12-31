short: Processors work best when a value starts at an address that is a multiple of its size. So compilers leave unused bytes between the fields of a struct. The order of the fields decides how many.
lessons: c-cpp/1, java/2
---
## In plain words
A train has a rule: large suitcases may stand only at marks painted every eight steps. After a small bag, the next suitcase moves on to the next mark, and the space between them stays empty. If all suitcases enter first and the small bags fill the end, the same luggage needs fewer wagons.

**Alignment** is the rule that a value of a type starts at a multiple of a certain number. **Padding** is the unused space that the compiler inserts to keep that rule. You pay for it in memory, and you control it by the order of the fields.

## Why it exists
Memory hardware does not deliver single bytes. A processor cache works with blocks of 64 bytes, the [[cache-line|cache lines]]. If an 8-byte number starts 4 bytes before the end of a line, the processor needs two lines to read one number. If the number starts at a multiple of 8, this cannot happen, because 64 is also a multiple of 8.

Some processors refuse unaligned access completely. On others only certain instructions do: atomic operations on many ARM processors, and some vector instructions on x86-64. Normal x86-64 loads work at any address, but crossing a line or a page costs extra time.

The compiler could pack fields without gaps and generate slow code for each access. C chose the other way: spend some bytes, and make each access simple.

## How it works
Each type has a size and an alignment. For the basic types on 64-bit systems both are normally equal. An array has the alignment of one element, so `char name[8]` may start anywhere. A struct inside a struct has the alignment of its own most strictly aligned field.

| Type | Size | Alignment |
|---|---|---|
| `uint8_t`, `char` | 1 | 1 |
| `uint16_t` | 2 | 2 |
| `uint32_t`, `float` | 4 | 4 |
| `uint64_t`, `double`, pointer | 8 | 8 |

The compiler lays out a struct in three rules:

1. Fields stay in the order in which you wrote them. C and C++ may not sort them.
2. Each field goes to the next free offset that is a multiple of its alignment. Skipped bytes are padding.
3. The alignment of the struct is the largest alignment of its fields, and its total size is rounded up to a multiple of that.

Rule 3 is for arrays. The second element starts directly after the first. Without the padding at the end, its fields would stand at wrong addresses.

```fields
paid:1, padding:7
id:8
country:1, pad:3, cents:4
items:2, padding:6
```

The picture shows the order from the worked example, 8 bytes per row. Half of it is empty.

## Worked example
A shop stores orders with five fields. Somebody wrote them in the order in which they came to mind.

```cpp
struct Order {
    std::uint8_t  paid;
    std::uint64_t id;
    std::uint8_t  country;
    std::uint32_t cents;
    std::uint16_t items;
};
```

| Field | Next free | Must be a multiple of | Placed at | Padding before it |
|---|---|---|---|---|
| paid (1) | 0 | 1 | 0 | 0 |
| id (8) | 1 | 8 | 8 | 7 |
| country (1) | 16 | 1 | 16 | 0 |
| cents (4) | 17 | 4 | 20 | 3 |
| items (2) | 24 | 2 | 24 | 0 |
| end | 26 | 8 | 32 | 6 |

Data: 1 + 8 + 1 + 4 + 2 = 16 bytes. Padding: 7 + 3 + 6 = 16 bytes. Size: **32**.

Now sorted from large to small: `id` at 0, `cents` at 8, `items` at 12, `paid` at 14, `country` at 15. The end is 16, already a multiple of 8. Size: **16**, no padding.

With 50 million orders this is 1.6 GB against 0.8 GB. A cache line holds four orders in place of two, so a loop over all of them reads half as much memory.

## In code
The program applies the rules above to both orders. In C++, Go and Python it also compares the result with a real struct. The last lines write the number 1999 as four bytes in both **byte orders**, the second question of memory layout. It is explained further below.

```python
import ctypes as c

def layout(title, fields):
    offset, data, largest, text = 0, 0, 1, []
    for name, size in fields:                    # here alignment = size
        offset = (offset + size - 1) // size * size      # round up
        text.append(f"{name}@{offset}")
        offset += size
        data += size
        largest = max(largest, size)
    total = (offset + largest - 1) // largest * largest  # so that arrays work
    print(f"{title}: {' '.join(text)} size {total} padding {total - data}")
    return total

written = [("paid", 1), ("id", 8), ("country", 1), ("cents", 4), ("items", 2)]
by_size = sorted(written, key=lambda f: -f[1])
layout("as written", written)
layout("sorted", by_size)

TYPES = {1: c.c_uint8, 2: c.c_uint16, 4: c.c_uint32, 8: c.c_uint64}

class Order(c.Structure):                        # the layout of the C compiler
    _fields_ = [(name, TYPES[size]) for name, size in written]

assert c.sizeof(Order) == 32 and Order.cents.offset == 20
print("1999 little-endian:", (1999).to_bytes(4, "little").hex(" "))
print("1999 big-endian:", (1999).to_bytes(4, "big").hex(" "))
```

```java
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.*;

public class Main {
    record Field(String name, int size) {}

    static int roundUp(int n, int to) { return (n + to - 1) / to * to; }

    static void layout(String title, List<Field> fields) {
        int offset = 0, data = 0, largest = 1;
        var text = new StringBuilder(title + ":");
        for (Field f : fields) {                         // here alignment = size
            offset = roundUp(offset, f.size());
            text.append(" ").append(f.name()).append("@").append(offset);
            offset += f.size();
            data += f.size();
            largest = Math.max(largest, f.size());
        }
        int total = roundUp(offset, largest);            // so that arrays work
        System.out.println(text + " size " + total + " padding " + (total - data));
    }

    static String bytes(int value, ByteOrder order) {
        byte[] b = ByteBuffer.allocate(4).order(order).putInt(value).array();
        return HexFormat.ofDelimiter(" ").formatHex(b);
    }

    public static void main(String[] args) {
        var written = List.of(new Field("paid", 1), new Field("id", 8),
                new Field("country", 1), new Field("cents", 4), new Field("items", 2));
        var bySize = new ArrayList<>(written);
        bySize.sort(Comparator.comparingInt(Field::size).reversed());   // keeps equal ones in order
        layout("as written", written);
        layout("sorted", bySize);
        System.out.println("1999 little-endian: " + bytes(1999, ByteOrder.LITTLE_ENDIAN));
        System.out.println("1999 big-endian: " + bytes(1999, ByteOrder.BIG_ENDIAN));
    }
}
```

```cpp
#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <string>
#include <vector>

struct Order {
    std::uint8_t paid; std::uint64_t id; std::uint8_t country;
    std::uint32_t cents; std::uint16_t items;
};
static_assert(sizeof(Order) == 32 && offsetof(Order, cents) == 20);   // the real compiler agrees

struct Field { std::string name; int size; };

int round_up(int n, int to) { return (n + to - 1) / to * to; }

void layout(const char* title, const std::vector<Field>& fields) {
    int offset = 0, data = 0, largest = 1;
    std::printf("%s:", title);
    for (auto& f : fields) {                       // here alignment = size
        offset = round_up(offset, f.size);
        std::printf(" %s@%d", f.name.c_str(), offset);
        offset += f.size;
        data += f.size;
        largest = std::max(largest, f.size);
    }
    int total = round_up(offset, largest);         // so that arrays work
    std::printf(" size %d padding %d\n", total, total - data);
}

int main() {
    std::vector<Field> fields{{"paid", 1}, {"id", 8}, {"country", 1}, {"cents", 4}, {"items", 2}};
    layout("as written", fields);
    std::stable_sort(fields.begin(), fields.end(),
                     [](const Field& a, const Field& b) { return a.size > b.size; });
    layout("sorted", fields);
    std::uint32_t v = 1999;
    std::printf("1999 little-endian:");             // shifts give the same bytes on every CPU
    for (int shift = 0; shift <= 24; shift += 8) std::printf(" %02x", (v >> shift) & 0xffu);
    std::printf("\n1999 big-endian:");
    for (int shift = 24; shift >= 0; shift -= 8) std::printf(" %02x", (v >> shift) & 0xffu);
    std::printf("\n");
}
```

```go
package main

import (
	"encoding/binary"
	"fmt"
	"slices"
	"unsafe"
)

type order struct {
	paid    uint8
	id      uint64
	country uint8
	cents   uint32
	items   uint16
}

type field struct {
	name string
	size int
}

func roundUp(n, to int) int { return (n + to - 1) / to * to }

func layout(title string, fields []field) {
	offset, data, largest := 0, 0, 1
	fmt.Print(title, ":")
	for _, f := range fields { // here alignment = size
		offset = roundUp(offset, f.size)
		fmt.Printf(" %s@%d", f.name, offset)
		offset += f.size
		data += f.size
		largest = max(largest, f.size)
	}
	total := roundUp(offset, largest) // so that arrays work
	fmt.Println(" size", total, "padding", total-data)
}

func main() {
	fields := []field{{"paid", 1}, {"id", 8}, {"country", 1}, {"cents", 4}, {"items", 2}}
	layout("as written", fields)
	slices.SortStableFunc(fields, func(a, b field) int { return b.size - a.size })
	layout("sorted", fields)
	var o order
	if unsafe.Sizeof(o) != 32 || unsafe.Offsetof(o.cents) != 20 {
		panic("the real compiler does not agree")
	}
	fmt.Printf("1999 little-endian: % x\n", binary.LittleEndian.AppendUint32(nil, 1999))
	fmt.Printf("1999 big-endian: % x\n", binary.BigEndian.AppendUint32(nil, 1999))
}
```

```js
const roundUp = (n, to) => Math.ceil(n / to) * to;

function layout(title, fields) {
  let offset = 0, data = 0, largest = 1;
  const text = [];
  for (const [name, size] of fields) {       // here alignment = size
    offset = roundUp(offset, size);
    text.push(`${name}@${offset}`);
    offset += size;
    data += size;
    largest = Math.max(largest, size);
  }
  const total = roundUp(offset, largest);    // so that arrays work
  console.log(`${title}: ${text.join(' ')} size ${total} padding ${total - data}`);
}

function bytes(value, littleEndian) {
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, value, littleEndian);
  return Buffer.from(view.buffer).toString('hex').match(/../g).join(' ');
}

const written = [['paid', 1], ['id', 8], ['country', 1], ['cents', 4], ['items', 2]];
layout('as written', written);
layout('sorted', [...written].sort((a, b) => b[1] - a[1]));  // equal sizes keep their order
console.log('1999 little-endian:', bytes(1999, true));
console.log('1999 big-endian:', bytes(1999, false));
```

```output
as written: paid@0 id@8 country@16 cents@20 items@24 size 32 padding 16
sorted: id@0 cents@8 items@12 paid@14 country@15 size 16 padding 0
1999 little-endian: cf 07 00 00
1999 big-endian: 00 00 07 cf
```

**What differs between the languages.** C, C++ and Go keep your order, so sorting the fields is your job. The JVM may choose the order of fields itself and fills gaps where it can. Rust may do the same for normal structs. In Python and JavaScript you do not control the layout of normal objects. Typed arrays and `ctypes` are the way to exact bytes.

## What goes wrong
- **A struct is written to a file or socket as raw bytes.** Another compiler, processor or version reads other offsets. Write each field alone, with a fixed size and byte order, or use a [[serialization]] format.
- **`memcmp` says that two equal structs differ.** Padding bytes have no defined content. Compare the fields.
- **Old data leaks through padding.** The gaps can contain bytes of an earlier object. Clear a buffer before it leaves the process.
- **A [[pointer]] is cast to a stricter type.** Reading a `uint32_t` at `buffer + 1` through a cast is undefined, even if it works on your laptop. Use `memcpy`. The compiler makes one load instruction of it.
- **`packed` is used to save memory.** It removes the padding, but each access may become slower, and a pointer to such a field is not aligned. Sort the fields first.

| Choose | When |
|---|---|
| Sort by size, largest first | Many instances in memory. The normal answer |
| Packed struct | You must match a fixed hardware or file layout |
| Extra alignment, `alignas(64)` | Two threads write neighbouring values |

## One level deeper
**Endianness** is the order of the bytes *inside* a number. Little-endian stores the lowest byte first, as in the output `cf 07 00 00`. x86-64 and nearly all ARM systems do this. Network protocols such as IP and TCP send the highest byte first (big-endian). Inside one program you never notice it. It matters when bytes leave the program, so define the order in each format, and convert at the border.

**Databases have the same problem.** PostgreSQL aligns column values in a row and does not reorder the columns. A `boolean` followed by a `bigint` wastes 7 bytes per row. For a table with billions of rows, it pays to define the wide fixed columns first.

**Sometimes you want more padding.** If two threads write to two counters in the same cache line, the line travels between their cores all the time. This is [[false-sharing]]. `alignas(64)` puts each counter in its own line and wastes 56 bytes per 8-byte counter on purpose.

**The subtle point: small is not the only goal.** Put fields that are used together next to each other, so that one cache line brings all of them. If a loop needs only one field of each record, a [[struct-of-arrays]] is better than any order of fields: it has no padding between the values, and it loads nothing that is not needed.

## Check yourself
? Why is there padding at the end of a struct, after the last field?
! For arrays. The next element starts directly after this one, and its most strictly aligned field must be aligned too. So the size is rounded up to the alignment of the struct.

? What is the size of `struct { uint32_t a; uint8_t b; }`, and why?
! 8 bytes. The fields use 5, the alignment is 4, and 5 is rounded up to 8.

? How do you find and prevent wasteful layouts in a large C++ project?
! The tool `pahole` prints the holes of each struct from the debug information. Add `static_assert(sizeof(T) == 16)` to important types, so that a later change is noticed when the code is compiled.

? A device sends the bytes `00 00 07 cf`. Your program on x86-64 copies them into a `uint32_t` and prints 3473342464. What happened?
! The device sends big-endian, and the processor read little-endian. 0xCF070000 is 3473342464, and the right value is 0x000007CF = 1999. Convert the byte order after reading, for example with `ntohl`.
