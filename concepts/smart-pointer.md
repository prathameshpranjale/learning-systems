short: A smart pointer is a small object that holds the address of a heap object and also knows who must delete it. It frees the object at the right moment, so ownership is visible in the type.
lessons: c-cpp/8, c-cpp/18, python/2
---
## In plain words
A meeting room has a rule: the last person who leaves switches off the light. With one person this is easy. If many people come and go, somebody must count them.

A plain pointer is only the address of the room. It does not say who closes it. A **smart pointer** is a small object that holds the address **and** the rule. When the smart pointer dies, it applies the rule and deletes the object if nobody else needs it. The duty to delete an object is called **ownership**.

C++ has three kinds: one owner (`unique_ptr`), several owners with a counter (`shared_ptr`), and a visitor who does not count (`weak_ptr`).

## Why it exists
Look at this line from a C-style interface:

`Image* load(const char* name);`

Must the caller delete the image? Or does the library keep it in a cache? The type does not say. Both wrong guesses hurt:

- Nobody deletes the object: a [[memory-leak]].
- Two places delete it, or one deletes it while the other still reads: a double free or a use after free. See [[memory-bugs]].

[[heap-memory|Heap memory]] stays allocated until somebody frees it, so the question cannot be avoided. Smart pointers answer it in the type. `std::unique_ptr<Image> load(...)` says "this is yours now", and the compiler refuses a copy.

## How it works
Smart pointers are [[raii|RAII]] for one heap object: the destructor of the small local object does the delete.

### unique_ptr
It holds one address, so it is as small as a plain pointer: 8 bytes on a 64-bit system. Its destructor calls `delete`. The copy is forbidden, because two owners would delete twice. A **move** is allowed: the new owner takes the address, and the old one becomes null. There is no counter and no extra allocation.

### shared_ptr
All owners share a **control block**, a small record on the heap with two counters. Each `shared_ptr` normally holds two addresses, 16 bytes: one of the object and one of the control block. Reading the object goes straight to it and does not touch the counters.

```graph
node Page 1 0 0 user
node Page 2 0 2 user
node Control block 1 1 store
node Image 2 1 store
node Cache 1 2
Page 1 -> Image: reads
Page 1 -> Control block: strong
Page 2 -> Control block: strong
Cache --> Control block: weak
Control block -> Image: deletes
```

1. A copy of a `shared_ptr` adds 1 to the **strong** count.
2. The end of a `shared_ptr` subtracts 1. Whoever brings it to 0 deletes the object, at once and in the same thread.
3. A `weak_ptr` adds 1 only to the **weak** count. It does not keep the object alive.
4. The control block itself is freed when no strong and no weak pointer is left.

### weak_ptr
You cannot read through a `weak_ptr` directly. You call `lock()`. If the strong count is above 0, `lock()` adds 1 and returns a `shared_ptr`. If it is 0, you get an empty pointer. Test and add are one atomic step, so the object cannot die between them.

## Worked example
Two pages show the same logo. A cache remembers it with a `weak_ptr`.

| Step | Strong | Weak | Logo in memory |
|---|---|---|---|
| Page 1 loads the logo | 1 | 0 | yes |
| The cache stores a `weak_ptr` | 1 | 1 | yes |
| Page 2 copies the `shared_ptr` | 2 | 1 | yes |
| `lock()` in the cache, for a moment | 3 | 1 | yes |
| The result of `lock()` ends | 2 | 1 | yes |
| Page 1 closes | 1 | 1 | yes |
| Page 2 closes | 0 | 1 | no, deleted here |
| `lock()` in the cache | 0 | 1 | returns an empty pointer |
| The cache drops its entry | 0 | 0 | the control block is freed too |

If the cache used a `shared_ptr`, the strong count would still be 1 after both pages close. The logo would stay for ever.

## In code
The same steps as in the table. C++ has the tools in its library. The other four languages have a garbage collector, so their versions build the control block by hand to show the mechanism. This is a **simulation**: `free` means here that we give the image back ourselves.

```python
class Shared:                            # one strong owner
    def __init__(self, block):
        self.block = block
        block["strong"] += 1
    def copy(self):
        return Shared(self.block)
    def count(self):
        return self.block["strong"]
    def close(self):
        self.block["strong"] -= 1
        if self.block["strong"] == 0:    # the last owner deletes
            print("free", self.block["value"])
            self.block["value"] = None

class Weak:                              # knows the block, does not count
    def __init__(self, shared):
        self.block = shared.block
    def lock(self):
        return Shared(self.block) if self.block["strong"] > 0 else None

def look_up(cache):
    image = cache.lock()
    print("cache:", image.block["value"] if image else "gone")
    if image:
        image.close()

page1 = Shared({"strong": 0, "value": "logo.png"})
cache = Weak(page1)
print("page 1 open, strong", page1.count())
page2 = page1.copy()
print("page 2 open, strong", page2.count())
look_up(cache)
page1.close()
print("page 1 closed, strong", page2.count())
print("page 2 closes")
page2.close()
look_up(cache)
```

```java
public class Main {
    static class Block {
        int strong = 0;
        String value;
        Block(String value) { this.value = value; }
    }

    static class Shared implements AutoCloseable {          // one strong owner
        final Block block;
        Shared(Block block) { this.block = block; block.strong++; }
        Shared copy() { return new Shared(block); }
        int count() { return block.strong; }
        @Override public void close() {
            if (--block.strong == 0) {                      // the last owner deletes
                System.out.println("free " + block.value);
                block.value = null;
            }
        }
    }

    record Weak(Block block) {                              // knows the block, does not count
        Shared lock() { return block.strong > 0 ? new Shared(block) : null; }
    }

    static void lookUp(Weak cache) {
        try (Shared image = cache.lock()) {                 // null is allowed here
            System.out.println("cache: " + (image != null ? image.block.value : "gone"));
        }
    }

    public static void main(String[] args) {
        var page1 = new Shared(new Block("logo.png"));
        var cache = new Weak(page1.block);
        System.out.println("page 1 open, strong " + page1.count());
        var page2 = page1.copy();
        System.out.println("page 2 open, strong " + page2.count());
        lookUp(cache);
        page1.close();
        System.out.println("page 1 closed, strong " + page2.count());
        System.out.println("page 2 closes");
        page2.close();
        lookUp(cache);
    }
}
```

```cpp
#include <iostream>
#include <memory>
#include <string>

struct Image {
    std::string name;
    explicit Image(std::string n) : name(std::move(n)) {}
    ~Image() { std::cout << "free " << name << "\n"; }
};

void look_up(const std::weak_ptr<Image>& cache) {
    if (auto image = cache.lock())                  // a strong owner for this block only
        std::cout << "cache: " << image->name << "\n";
    else
        std::cout << "cache: gone\n";
}

int main() {
    auto page1 = std::make_shared<Image>("logo.png");
    std::weak_ptr<Image> cache = page1;             // does not keep the image alive
    std::cout << "page 1 open, strong " << page1.use_count() << "\n";
    auto page2 = page1;                             // a copy is a second owner
    std::cout << "page 2 open, strong " << page2.use_count() << "\n";
    look_up(cache);
    page1.reset();
    std::cout << "page 1 closed, strong " << page2.use_count() << "\n";
    std::cout << "page 2 closes\n";
    page2.reset();                                  // the count is 0: deleted here
    look_up(cache);
}
```

```go
package main

import "fmt"

type block struct {
	strong int
	value  string
}

type Shared struct{ b *block } // one strong owner
type Weak struct{ b *block }   // knows the block, does not count

func newShared(b *block) *Shared {
	b.strong++
	return &Shared{b}
}

func (s *Shared) Copy() *Shared { return newShared(s.b) }

func (s *Shared) Close() {
	s.b.strong--
	if s.b.strong == 0 { // the last owner deletes
		fmt.Println("free", s.b.value)
		s.b.value = ""
	}
}

func (w Weak) Lock() (*Shared, bool) {
	if w.b.strong == 0 {
		return nil, false
	}
	return newShared(w.b), true
}

func lookUp(cache Weak) {
	image, ok := cache.Lock()
	if !ok {
		fmt.Println("cache: gone")
		return
	}
	defer image.Close()
	fmt.Println("cache:", image.b.value)
}

func main() {
	page1 := newShared(&block{value: "logo.png"})
	cache := Weak{page1.b}
	fmt.Println("page 1 open, strong", page1.b.strong)
	page2 := page1.Copy()
	fmt.Println("page 2 open, strong", page2.b.strong)
	lookUp(cache)
	page1.Close()
	fmt.Println("page 1 closed, strong", page2.b.strong)
	fmt.Println("page 2 closes")
	page2.Close()
	lookUp(cache)
}
```

```js
class Shared {                             // one strong owner
  constructor(block) { this.block = block; block.strong++; }
  copy() { return new Shared(this.block); }
  get count() { return this.block.strong; }
  close() {
    if (--this.block.strong === 0) {       // the last owner deletes
      console.log('free', this.block.value);
      this.block.value = null;
    }
  }
}

class Weak {                               // knows the block, does not count
  constructor(shared) { this.block = shared.block; }
  lock() { return this.block.strong > 0 ? new Shared(this.block) : null; }
}

function lookUp(cache) {
  const image = cache.lock();
  console.log('cache:', image ? image.block.value : 'gone');
  image?.close();
}

const page1 = new Shared({ strong: 0, value: 'logo.png' });
const cache = new Weak(page1);
console.log('page 1 open, strong', page1.count);
const page2 = page1.copy();
console.log('page 2 open, strong', page2.count);
lookUp(cache);
page1.close();
console.log('page 1 closed, strong', page2.count);
console.log('page 2 closes');
page2.close();
lookUp(cache);
```

```output
page 1 open, strong 1
page 2 open, strong 2
cache: logo.png
page 1 closed, strong 1
page 2 closes
free logo.png
cache: gone
```

**What differs between the languages.** In C++ the counting is invisible: copies and destructors do it. In the other four a forgotten `close()` breaks the count. Real code there leaves shared memory to the garbage collector. But weak references exist in all of them: `weakref` in Python, `WeakReference` in Java, `WeakRef` in JavaScript and the package `weak` in Go (since 1.24). CPython counts references itself, see [[reference-counting]].

## What goes wrong
- **A cycle.** A parent owns its child, and the child owns its parent with a `shared_ptr`. Both counts stay at 1 or more, and nothing is freed. Make the pointer back to the parent a `weak_ptr` or a plain pointer.
- **Two control blocks for one object.** `std::shared_ptr<T> b(a.get());` starts a second counter for the same object, and it is deleted twice. Copy the `shared_ptr` itself. Inside a class, derive from `std::enable_shared_from_this`.
- **A plain pointer outlives the owner.** `T* p = owner.get();` is fine for a short use. If you store `p` and the owner dies, `p` dangles.
- **An array in the wrong type.** `std::unique_ptr<int>(new int[5])` calls `delete` where `delete[]` is needed. That is [[undefined-behaviour]]. Use `std::vector`, or `std::unique_ptr<int[]>`.

| Choose | When |
|---|---|
| A local variable or `std::vector` | The object does not need its own heap allocation. Try this first |
| `unique_ptr` | One clear owner. The normal case |
| `shared_ptr` | Nobody can say who finishes last, for example several threads |
| `weak_ptr` | Caches, observers, back pointers |
| `T&` or `T*` | A function only uses the object and does not keep it |

## One level deeper
**The counters are atomic.** Owners may live in different threads, so each copy needs an atomic addition, and each end an atomic subtraction. When many cores copy the same `shared_ptr`, the [[cache-line]] with the counter travels between them. Pass `const T&` where nobody takes ownership. The counter is protected, the object is not: two threads that change the object still need a lock. The same is true for one `shared_ptr` *variable* that one thread changes while another reads it. Give each thread its own copy.

**One allocation or two.** `std::shared_ptr<T>(new T)` allocates twice, once for the object and once for the block. `std::make_shared<T>()` normally puts both into one allocation. The price: one forgotten `weak_ptr` keeps the memory of the dead object reserved, although its destructor has run.

**The end can be long.** The last owner pays for the whole cleanup. If it holds the root of a tree with a million nodes, it deletes a million nodes now. A linked list built from `unique_ptr` deletes itself by recursion, one call per node, and a long list can overflow the stack.

**The counter can live in the object.** The Linux kernel does this with `kref`. It saves an allocation, but each type must be built for it.

**Rust made it a language rule.** `Box` is like `unique_ptr`, and the compiler rejects any use after a move. Shared ownership has two types: `Rc` with a plain counter for one thread, and `Arc` with an atomic one.

The very good answer: do not ask "which smart pointer?" first. Ask "who owns this object, and when does it end?" If you cannot answer, `shared_ptr` hides the question and does not solve it.

## Check yourself
? What does a smart pointer know that a plain pointer does not?
! Who must delete the object. A `unique_ptr` is the only owner. A `shared_ptr` shares a counter with other owners. A plain pointer is only an address.

? Why can you not copy a `unique_ptr`?
! After a copy, two owners would delete the same object. The copy is deleted in the class, so the mistake is a compile error.

? Why does `weak_ptr` have `lock()` and not simply a function "is it alive"?
! Between the question and the use, another thread could drop the last owner. `lock()` tests and becomes an owner in one atomic step, so the object stays alive while you use the result.

? A chat server closes sessions, but the memory grows, and the destructor of `Session` never prints its log line. All pointers are smart. What do you suspect?
! A cycle of `shared_ptr`. Often a callback captured the `shared_ptr` of the session, and the session stores the object that holds the callback. Capture a `weak_ptr` and call `lock()` inside the callback.

? A colleague wants to use `shared_ptr` everywhere "to be safe". What do you answer?
! It hides the owner, costs atomic operations and an extra control block, and can leak through cycles. It also does not make the object itself thread-safe.
