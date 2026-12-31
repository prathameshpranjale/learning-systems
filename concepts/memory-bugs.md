short: Use-after-free means using a block after it was given back. A buffer overflow means writing past the end of a block. In both cases a program touches memory that belongs to somebody else.
lessons: c-cpp/5, c-cpp/6, c-cpp/15
---
## In plain words
You check out of a hotel but keep a copy of the key. The next day you open "your" room and put a bag on the bed. Another guest lives there now. That is a **use-after-free**.

In the same hotel, a guest with too much luggage fills his own room and pushes the rest through the wall into the next one. That is a **buffer overflow**.

In one sentence: a memory bug is a read or write through an address that is outside the object, or outside the lifetime of the object, that the programmer had in mind. The hotel does not notice. Only the other guest does, later.

## Why it exists
A [[pointer]] in C or C++ is only an address. It does not contain the size of the object or the information whether the object still exists. The language does not check either of them, because each check costs time, and C was made to translate directly into machine instructions.

The hardware helps little. It checks access per page, usually 4 KB. A block of 24 bytes shares its page with many others, so a write to the neighbour is a legal access for the processor.

This leaves the whole responsibility with the programmer. The result is well known. Google reported that memory safety bugs were [76% of Android's vulnerabilities in 2019](https://security.googleblog.com/2024/09/eliminating-memory-safety-vulnerabilities-Android.html). By 2024 the share was 24%, mainly because new code was written in memory-safe languages.

## How it works
### Use-after-free
The [[heap-memory|allocator]] reuses freed blocks quickly. Often the next request of the same size gets the block that was freed last.

```seq
Session code -> Allocator: malloc(24) for a session
Allocator --> Session code: address 0x5000
Session code -> Allocator: free(0x5000)
note: A timer still holds 0x5000
Cart code -> Allocator: malloc(24) for a cart
Allocator --> Cart code: address 0x5000 again
Timer -> Cart code: writes "expired" into 0x5000
note: The cart is damaged. The cart code has no bug.
```

A **dangling pointer** is the address that was left over. A **double free** gives the same block back twice. The allocator may then hand it out twice, and two owners share one block.

### Buffer overflow
Objects lie next to each other. A write past the end changes whatever comes next: another variable, the allocator's notes about the next block, or, on the [[stack-memory|stack]], the address to which the function returns.

```cells
Before: a, s, h, a, b, e, n, .
After writing "robert" into the first 4: r, o, b, e, *r, *t, n, .
```

### Why the crash is far away
The bad write itself is silent. The damage shows when somebody uses the changed bytes, perhaps an hour later and in another module. The line in the crash report is the victim, not the cause.

## Worked example
A C program keeps a user in one struct. The field `is_admin` starts directly after the name, at offset 8.

```c
struct User { char name[8]; int is_admin; };
strcpy(user.name, input);     /* copies until the zero byte, checks no size */
```

`strcpy` writes the letters and one zero byte. The value of `is_admin` was 1 before the copy, for a real administrator. On a little-endian processor:

| Input | Bytes written | What happens to `is_admin` |
|---|---|---|
| 7 letters | 8 | Nothing. The text fits exactly |
| 8 letters | 9 | The lowest byte becomes 0, so 1 turns into 0 |
| 8 letters and `B` | 10 | The bytes are 42 00 00 00, so the value is 66 |
| 12 letters | 13 | All four bytes are overwritten, and one zero byte lands behind the struct |

Look at the second line. If `is_admin` was already 0, nothing visible changes. The bug passes every test.

The third line is an attack. For a normal user with the value 0, the input `AAAAAAAAB` makes the value 66. `if (user.is_admin)` is then true. No password was needed, only a long name.

Only the first line is a correct program. The standard gives no promise about the other three, since the first extra byte is [[undefined-behaviour|undefined behaviour]]. The table shows what a simple build does.

## In code
Real memory bugs give different results on each run. This program is therefore a simulation: a small memory of two slots with 4 letters each, managed by a list of free slots. It shows an overflow, a stale address, and then the repair: each slot counts how often it was given out.

```python
memory = list("ashaben.")
SLOT = 4

def write_unchecked(slot, text):
    for i, letter in enumerate(text):        # trusts the length of the text
        memory[slot * SLOT + i] = letter

def write_checked(slot, text):
    if len(text) > SLOT:
        return "refused"
    write_unchecked(slot, text)
    return "ok"

def show(step):
    print(f"{step}: {''.join(memory[:SLOT])}|{''.join(memory[SLOT:])}")

show("start")
write_unchecked(0, "robert")
show("overflow")
print("with a check:", write_checked(0, "robert"))

free_slots, generation = [1, 0], [0, 0]

def alloc():
    slot = free_slots.pop()                  # last in, first out
    generation[slot] += 1
    return slot, generation[slot]            # a handle: place and generation

def release(handle):
    slot, gen = handle
    if generation[slot] != gen:
        return "refused"
    generation[slot] += 1                    # all old handles are now invalid
    free_slots.append(slot)
    return "ok"

session = alloc()
write_checked(session[0], "sess")
print("free session:", release(session))
cart = alloc()
write_checked(cart[0], "cart")
print("same slot again:", "yes" if session[0] == cart[0] else "no")
print("old address reads:", "".join(memory[session[0] * SLOT:][:SLOT]))
print("old handle valid:", "yes" if generation[session[0]] == session[1] else "no")
print("free session twice:", release(session))
```

```java
import java.util.ArrayDeque;
import java.util.List;

public class Main {
    static final int SLOT = 4;
    static final char[] memory = "ashaben.".toCharArray();
    static final ArrayDeque<Integer> freeSlots = new ArrayDeque<>(List.of(0, 1));
    static final int[] generation = new int[2];

    record Handle(int slot, int gen) {}          // place and generation

    static void writeUnchecked(int slot, String text) {
        for (int i = 0; i < text.length(); i++)  // trusts the length of the text
            memory[slot * SLOT + i] = text.charAt(i);
    }
    static String writeChecked(int slot, String text) {
        if (text.length() > SLOT) return "refused";
        writeUnchecked(slot, text);
        return "ok";
    }
    static String read(int slot) { return new String(memory, slot * SLOT, SLOT); }

    static Handle alloc() {
        int slot = freeSlots.pop();              // last in, first out
        return new Handle(slot, ++generation[slot]);
    }
    static boolean valid(Handle h) { return generation[h.slot()] == h.gen(); }

    static String release(Handle h) {
        if (!valid(h)) return "refused";
        generation[h.slot()]++;                  // all old handles are now invalid
        freeSlots.push(h.slot());
        return "ok";
    }
    static void show(String step) { System.out.println(step + ": " + read(0) + "|" + read(1)); }

    public static void main(String[] args) {
        show("start");
        writeUnchecked(0, "robert");
        show("overflow");
        System.out.println("with a check: " + writeChecked(0, "robert"));
        Handle session = alloc();
        writeChecked(session.slot(), "sess");
        System.out.println("free session: " + release(session));
        Handle cart = alloc();
        writeChecked(cart.slot(), "cart");
        System.out.println("same slot again: " + (session.slot() == cart.slot() ? "yes" : "no"));
        System.out.println("old address reads: " + read(session.slot()));
        System.out.println("old handle valid: " + (valid(session) ? "yes" : "no"));
        System.out.println("free session twice: " + release(session));
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>

constexpr size_t SLOT = 4;
std::string memory = "ashaben.";
std::vector<size_t> free_slots{1, 0};
int generation[2] = {0, 0};

struct Handle { size_t slot; int gen; };         // place and generation

void write_unchecked(size_t slot, const std::string& text) {
    for (size_t i = 0; i < text.size(); i++)     // trusts the length of the text
        memory[slot * SLOT + i] = text[i];
}
std::string write_checked(size_t slot, const std::string& text) {
    if (text.size() > SLOT) return "refused";
    write_unchecked(slot, text);
    return "ok";
}
Handle alloc() {
    size_t slot = free_slots.back();             // last in, first out
    free_slots.pop_back();
    return {slot, ++generation[slot]};
}
bool valid(Handle h) { return generation[h.slot] == h.gen; }

std::string release(Handle h) {
    if (!valid(h)) return "refused";
    generation[h.slot]++;                        // all old handles are now invalid
    free_slots.push_back(h.slot);
    return "ok";
}
void show(const std::string& step) {
    std::cout << step << ": " << memory.substr(0, SLOT) << "|" << memory.substr(SLOT) << "\n";
}

int main() {
    show("start");
    write_unchecked(0, "robert");
    show("overflow");
    std::cout << "with a check: " << write_checked(0, "robert") << "\n";
    Handle session = alloc();
    write_checked(session.slot, "sess");
    std::cout << "free session: " << release(session) << "\n";
    Handle cart = alloc();
    write_checked(cart.slot, "cart");
    std::cout << "same slot again: " << (session.slot == cart.slot ? "yes" : "no") << "\n";
    std::cout << "old address reads: " << memory.substr(session.slot * SLOT, SLOT) << "\n";
    std::cout << "old handle valid: " << (valid(session) ? "yes" : "no") << "\n";
    std::cout << "free session twice: " << release(session) << "\n";
}
```

```go
package main

import "fmt"

const slotSize = 4

var (
	memory     = []byte("ashaben.")
	freeSlots  = []int{1, 0}
	generation [2]int
	yesNo      = map[bool]string{true: "yes", false: "no"}
)

type handle struct{ slot, gen int } // place and generation

func writeChecked(slot int, text string) string {
	if len(text) > slotSize {
		return "refused"
	}
	copy(memory[slot*slotSize:], text)
	return "ok"
}

func alloc() handle {
	slot := freeSlots[len(freeSlots)-1] // last in, first out
	freeSlots = freeSlots[:len(freeSlots)-1]
	generation[slot]++
	return handle{slot, generation[slot]}
}

func release(h handle) string {
	if generation[h.slot] != h.gen {
		return "refused"
	}
	generation[h.slot]++ // all old handles are now invalid
	freeSlots = append(freeSlots, h.slot)
	return "ok"
}

func main() {
	fmt.Printf("start: %s|%s\n", memory[:slotSize], memory[slotSize:])
	copy(memory[0:], "robert") // the limit is the whole memory, not the slot
	fmt.Printf("overflow: %s|%s\n", memory[:slotSize], memory[slotSize:])
	fmt.Println("with a check:", writeChecked(0, "robert"))
	session := alloc()
	writeChecked(session.slot, "sess")
	fmt.Println("free session:", release(session))
	cart := alloc()
	writeChecked(cart.slot, "cart")
	fmt.Println("same slot again:", yesNo[session.slot == cart.slot])
	fmt.Println("old address reads:", string(memory[session.slot*slotSize:][:slotSize]))
	fmt.Println("old handle valid:", yesNo[generation[session.slot] == session.gen])
	fmt.Println("free session twice:", release(session))
}
```

```js
const SLOT = 4;
const memory = [...'ashaben.'];
const freeSlots = [1, 0];
const generation = [0, 0];

function writeUnchecked(slot, text) {        // trusts the length of the text
  for (let i = 0; i < text.length; i++) memory[slot * SLOT + i] = text[i];
}
function writeChecked(slot, text) {
  if (text.length > SLOT) return 'refused';
  writeUnchecked(slot, text);
  return 'ok';
}
const read = (slot) => memory.slice(slot * SLOT, (slot + 1) * SLOT).join('');
const show = (step) => console.log(`${step}: ${read(0)}|${read(1)}`);

function alloc() {
  const slot = freeSlots.pop();              // last in, first out
  return { slot, gen: ++generation[slot] };  // a handle: place and generation
}
const valid = (h) => generation[h.slot] === h.gen;
function release(h) {
  if (!valid(h)) return 'refused';
  generation[h.slot]++;                      // all old handles are now invalid
  freeSlots.push(h.slot);
  return 'ok';
}

show('start');
writeUnchecked(0, 'robert');
show('overflow');
console.log('with a check:', writeChecked(0, 'robert'));
const session = alloc();
writeChecked(session.slot, 'sess');
console.log('free session:', release(session));
const cart = alloc();
writeChecked(cart.slot, 'cart');
console.log('same slot again:', session.slot === cart.slot ? 'yes' : 'no');
console.log('old address reads:', read(session.slot));
console.log('old handle valid:', valid(session) ? 'yes' : 'no');
console.log('free session twice:', release(session));
```

```output
start: asha|ben.
overflow: robe|rtn.
with a check: refused
free session: ok
same slot again: yes
old address reads: cart
old handle valid: no
free session twice: refused
```

**What differs between the languages.** Java, Go and Python check each array index and stop with an error. JavaScript does not stop: a read past the end gives `undefined`, and a write makes the array longer. All four free memory only when nobody can reach it. The simulation shows that an index check protects only the whole array, not your own division of it. A service in Java or Go that reuses buffers from a pool can still give one user's data to another. In C and C++ even the outer limit is unchecked.

## What goes wrong
- **A length from the network is trusted.** Heartbleed (2014) was such a bug in OpenSSL. The request claimed a length of up to 64 KB, and the server sent back that much of its own memory. Compare each claimed length with the bytes that really arrived.
- **Off by one.** `i <= n`, or no room for the zero byte of a string. Use `std::string` and `std::span`, or loops without an index.
- **A container moves its data.** After `push_back`, old references into a `std::vector` may be dangling. Keep an index, or call `reserve` first.
- **A callback outlives its object.** A timer or thread holds a raw pointer. Hold a `std::weak_ptr` and ask `lock()` before use. See [[smart-pointer]].
- **Setting the pointer to null as the only protection.** `p = nullptr` after `delete` repairs one copy of the address. The copies in other places still dangle.

| Choose | When |
|---|---|
| AddressSanitizer | Tests and CI. Exact report, about 2 times slower |
| Valgrind | You cannot rebuild the program. 20 to 30 times slower, and it misses most overflows of stack arrays |
| Sampling (GWP-ASan) | Production. Checks very few allocations, so it needs many machines |

## One level deeper
**How AddressSanitizer works.** For every 8 bytes of memory it keeps one *shadow* byte that says how many of them may be used. The compiler adds a check before each load and store. Around each block lies a forbidden zone, and freed blocks wait in a quarantine, so that a stale pointer hits marked memory. It finds only bugs on paths that your tests execute. This is why it is combined with **fuzzing**, the automatic creation of inputs.

**Hardware can do it too.** The memory tagging extension of ARM (MTE) gives each 16 bytes a 4-bit tag and stores the same tag in unused bits of the pointer. If they differ, the access fails. This is the generation number from the program above, with 16 possible values. A stale pointer can therefore match by chance.

**Defences do not remove the bug.** Stack canaries, random addresses (ASLR) and non-executable data make an attack harder. The write still happens, and a changed `is_admin` needs none of the things that they protect. Only a check, or a language that proves lifetimes, such as Rust, removes the cause.

## Check yourself
? What is the difference between a dangling pointer and a use-after-free?
! The dangling pointer is the leftover address. It does no harm as long as nobody follows it. The use-after-free is the read or write through it.

? Why does a use-after-free often seem to work in a small test?
! The block was freed but not yet reused, so the old bytes are still there. In production other requests take the block within microseconds.

? Why does a heap overflow often crash inside `malloc` or `free`?
! The write damaged the allocator's notes or its list pointers next to the block. The allocator is the first one to use them again.

? About once a day a chat server sends a message to the wrong user. No crash. Where do you look first?
! For an address or buffer that is used after its session ended: a timer, a callback or a pooled buffer that is returned too early. Run the tests with AddressSanitizer while sessions close at random moments. If it is a pool of your own, the sanitizer does not see the reuse, so check generations or mark returned buffers.
