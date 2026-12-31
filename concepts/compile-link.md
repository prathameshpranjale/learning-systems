short: A compiler turns each source file into machine code by itself. A linker then joins the pieces: it gives every function and global an address and fills in the places that were left open.
lessons: c-cpp/0, c-cpp/15, containers/10
---
## In plain words
Three authors write three chapters of a book, each alone at home. One author writes "see the recipe on page ___", because she does not know the page number yet. The printer collects the chapters, puts them in order, numbers the pages, and fills in every blank. If a recipe is missing, or two authors wrote the same one, the printer stops.

The authors are the **compiler**, the printer is the **linker**. In one sentence: compiling translates one source file into an **object file** with machine code and open references, and linking combines object files and libraries into one program in which every reference has an address.

## Why it exists
A small program can be translated in one big step. A browser has tens of thousands of source files, and a change in one of them would mean translating all of them again.

Separate compilation solves this. Only the changed file is compiled again, and different files can be compiled at the same time on many cores.

The price is a gap. While the compiler works on `main.cpp`, it cannot know where `price` from `shop.cpp` will be in memory. The linker closes that gap later.

## How it works
```graph
node main.cpp 0 0
node shop.cpp 0 1
node main.o 1 0
node shop.o 1 1
node Linker 2 0
node app 3 0
node libc.so 3 1 store
main.cpp -> main.o: compile
shop.cpp -> shop.o: compile
main.o -> Linker: code + open refs
shop.o -> Linker: code
Linker -> app: addresses filled in
libc.so --> app: joined at start
```

### What the compiler leaves behind
An object file contains machine code and two lists.

- The **symbol table** lists names. Some are *defined* here ("`price` is at byte 0 of my code"). Others are *undefined* ("I use `tax`, somebody else has it").
- The **relocation table** lists places to fix: "at byte 9 of my code, fill in where `tax` is".

The compiler can only do this because a **declaration**, usually in a header, told it the types of `tax`. It trusts that declaration.

### What the linker does
1. It reads all object files and collects their symbols in one table.
2. For each used name it looks for exactly one definition. None gives `undefined reference`. Two give `multiple definition`. Templates and functions marked `inline` are exceptions: they may be defined in many files, and the linker keeps one copy.
3. It places all code in one long row, all constants in another, and all globals in a third. Now each symbol has an address.
4. It walks through the relocation tables and writes the addresses into the open places.
5. It writes the executable: ELF on Linux, PE on Windows, Mach-O on macOS.

### Static and dynamic libraries
A **static library** (`.a`, `.lib`) is an archive of object files. The needed ones are copied into the program. With a **shared library** (`.so`, `.dll`), the program stores only the name of the library and the names of the functions. The **dynamic loader** does the last part of the linking each time the program starts. The [[virtual-memory|virtual memory]] system then lets all processes use one physical copy of the library's code.

## Worked example
On x86-64, a normal `call` is 5 bytes: the byte `e8`, then a 4-byte **distance** from the next instruction to the target. The compiler wrote this for a call to `tax`:

`e8 00 00 00 00`

The four zeros are the open place. After step 3 the linker knows these addresses:

| What | Address |
|---|---|
| The `call` instruction | 0x401136 |
| The next instruction (5 bytes later) | 0x40113b |
| The function `tax` | 0x401160 |

The distance is 0x401160 - 0x40113b = **0x25**, or 37 bytes. The lowest byte is stored first, so the finished call is:

```cells
Before linking: e8, *00, *00, *00, *00
After linking: e8, *25, 00, 00, 00
```

If the whole program is loaded at another address, both numbers move by the same amount, and the distance is still 37. That is why such code can run anywhere without another fix. It is called **position-independent**.

To see it yourself, run `nm main.o` for the symbols (`U` means undefined) and `objdump -dr main.o` for the code with its open places.

## In code
This is a simulation of a linker, not a real one. Each object file has defined names with a size, and references with an offset. The program assigns addresses from 1000, fills in the open places, and then shows the two classic errors. To keep it short, it writes the plain address of the target, not the distance.

```python
MAIN = ("main.o", [("main", 40)], [(12, "price"), (28, "tax")])
SHOP = ("shop.o", [("price", 24)], [(8, "tax")])
TAX = ("tax.o", [("tax", 16)], [])

def link(*objects):
    print("link", *[name for name, _, _ in objects])
    address, start, position = {}, [], 1000
    for _, defined, _ in objects:              # pass 1: give every name an address
        start.append(position)
        for name, size in defined:
            if name in address:
                print("  error: multiple definition of", name)
                return
            address[name] = position
            print(f"  {name} at {position}")
            position += size
    for (file, _, refs), base in zip(objects, start):   # pass 2: fill the open places
        for offset, name in refs:
            if name not in address:
                print(f"  error: {file}: undefined reference to {name}")
                return
            print(f"  write {address[name]} at {base + offset} for {name}")

link(MAIN, SHOP, TAX)
link(MAIN, SHOP)
link(MAIN, SHOP, TAX, TAX)
```

```java
import java.util.*;

public class Main {
    record Def(String name, int size) {}
    record Ref(int offset, String name) {}
    record Obj(String file, List<Def> defs, List<Ref> refs) {}

    static void link(Obj... objects) {
        var files = Arrays.stream(objects).map(Obj::file).toList();
        System.out.println("link " + String.join(" ", files));
        var address = new HashMap<String, Integer>();
        int[] start = new int[objects.length];
        int position = 1000;
        for (int i = 0; i < objects.length; i++) {      // pass 1: give every name an address
            start[i] = position;
            for (Def d : objects[i].defs()) {
                if (address.putIfAbsent(d.name(), position) != null) {
                    System.out.println("  error: multiple definition of " + d.name());
                    return;
                }
                System.out.println("  " + d.name() + " at " + position);
                position += d.size();
            }
        }
        for (int i = 0; i < objects.length; i++) {      // pass 2: fill the open places
            for (Ref r : objects[i].refs()) {
                Integer a = address.get(r.name());
                if (a == null) {
                    System.out.println("  error: " + objects[i].file()
                            + ": undefined reference to " + r.name());
                    return;
                }
                System.out.println("  write " + a + " at " + (start[i] + r.offset())
                        + " for " + r.name());
            }
        }
    }

    public static void main(String[] args) {
        var main = new Obj("main.o", List.of(new Def("main", 40)),
                List.of(new Ref(12, "price"), new Ref(28, "tax")));
        var shop = new Obj("shop.o", List.of(new Def("price", 24)), List.of(new Ref(8, "tax")));
        var tax = new Obj("tax.o", List.of(new Def("tax", 16)), List.of());
        link(main, shop, tax);
        link(main, shop);
        link(main, shop, tax, tax);
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <unordered_map>
#include <vector>

struct Def { std::string name; int size; };
struct Ref { int offset; std::string name; };
struct Obj { std::string file; std::vector<Def> defs; std::vector<Ref> refs; };

void link_all(const std::vector<Obj>& objects) {
    std::cout << "link";
    for (auto& o : objects) std::cout << " " << o.file;
    std::cout << "\n";
    std::unordered_map<std::string, int> address;
    std::vector<int> start;
    int position = 1000;
    for (auto& o : objects) {                       // pass 1: give every name an address
        start.push_back(position);
        for (auto& d : o.defs) {
            if (!address.emplace(d.name, position).second) {
                std::cout << "  error: multiple definition of " << d.name << "\n";
                return;
            }
            std::cout << "  " << d.name << " at " << position << "\n";
            position += d.size;
        }
    }
    for (size_t i = 0; i < objects.size(); i++) {   // pass 2: fill the open places
        for (auto& r : objects[i].refs) {
            auto it = address.find(r.name);
            if (it == address.end()) {
                std::cout << "  error: " << objects[i].file
                          << ": undefined reference to " << r.name << "\n";
                return;
            }
            std::cout << "  write " << it->second << " at " << start[i] + r.offset
                      << " for " << r.name << "\n";
        }
    }
}

int main() {
    Obj main_o{"main.o", {{"main", 40}}, {{12, "price"}, {28, "tax"}}};
    Obj shop{"shop.o", {{"price", 24}}, {{8, "tax"}}};
    Obj tax{"tax.o", {{"tax", 16}}, {}};
    link_all({main_o, shop, tax});
    link_all({main_o, shop});
    link_all({main_o, shop, tax, tax});
}
```

```go
package main

import "fmt"

type symbol struct { // number: the size of a definition, or the offset of a reference
	name   string
	number int
}
type obj struct {
	file string
	defs []symbol
	refs []symbol
}

func link(objects ...obj) {
	fmt.Print("link")
	address, start, position := map[string]int{}, []int{}, 1000
	for _, o := range objects {
		fmt.Print(" ", o.file)
	}
	fmt.Println()
	for _, o := range objects { // pass 1: give every name an address
		start = append(start, position)
		for _, d := range o.defs {
			if _, found := address[d.name]; found {
				fmt.Println("  error: multiple definition of", d.name)
				return
			}
			address[d.name] = position
			fmt.Printf("  %s at %d\n", d.name, position)
			position += d.number
		}
	}
	for i, o := range objects { // pass 2: fill the open places
		for _, r := range o.refs {
			a, found := address[r.name]
			if !found {
				fmt.Printf("  error: %s: undefined reference to %s\n", o.file, r.name)
				return
			}
			fmt.Printf("  write %d at %d for %s\n", a, start[i]+r.number, r.name)
		}
	}
}

func main() {
	m := obj{"main.o", []symbol{{"main", 40}}, []symbol{{"price", 12}, {"tax", 28}}}
	shop := obj{"shop.o", []symbol{{"price", 24}}, []symbol{{"tax", 8}}}
	tax := obj{"tax.o", []symbol{{"tax", 16}}, nil}
	link(m, shop, tax)
	link(m, shop)
	link(m, shop, tax, tax)
}
```

```js
const main = { file: 'main.o', defs: [['main', 40]], refs: [[12, 'price'], [28, 'tax']] };
const shop = { file: 'shop.o', defs: [['price', 24]], refs: [[8, 'tax']] };
const tax = { file: 'tax.o', defs: [['tax', 16]], refs: [] };

function link(...objects) {
  console.log('link', ...objects.map((o) => o.file));
  const address = new Map(), start = [];
  let position = 1000;
  for (const o of objects) {                 // pass 1: give every name an address
    start.push(position);
    for (const [name, size] of o.defs) {
      if (address.has(name)) {
        console.log(`  error: multiple definition of ${name}`);
        return;
      }
      address.set(name, position);
      console.log(`  ${name} at ${position}`);
      position += size;
    }
  }
  for (const [i, o] of objects.entries()) {  // pass 2: fill the open places
    for (const [offset, name] of o.refs) {
      if (!address.has(name)) {
        console.log(`  error: ${o.file}: undefined reference to ${name}`);
        return;
      }
      console.log(`  write ${address.get(name)} at ${start[i] + offset} for ${name}`);
    }
  }
}

link(main, shop, tax);
link(main, shop);
link(main, shop, tax, tax);
```

```output
link main.o shop.o tax.o
  main at 1000
  price at 1040
  tax at 1064
  write 1040 at 1012 for price
  write 1064 at 1028 for tax
  write 1064 at 1048 for tax
link main.o shop.o
  main at 1000
  price at 1040
  write 1040 at 1012 for price
  error: main.o: undefined reference to tax
link main.o shop.o tax.o tax.o
  main at 1000
  price at 1040
  tax at 1064
  error: multiple definition of tax
```

**What differs between the languages.** Only C++ and Go have a separate link step before the program runs. The `go` command hides it, and by default puts the Go runtime and all packages into one file. Java and Python compile to [[bytecode]] and connect names at run time. The Java compiler does check that a class exists. But if its file is missing later on the server, you get a `NoClassDefFoundError` during the run, although the build was fine. Python and Node report a missing module when the `import` or `require` line runs.

## What goes wrong
- **`undefined reference`, although the library is on the command line.** The traditional GNU linker reads from left to right and takes from a static library only what is needed *so far*. In `g++ -lshop main.o` nothing is needed yet when it reads the library. Put libraries after the objects that use them.
- **`multiple definition` after adding a function to a header.** Every file that includes the header now contains the function. Mark it `inline`, or keep only the declaration in the header.
- **A C library does not link from C++.** C++ puts the parameter types into the symbol name (**name mangling**), and C does not. Wrap the C header in `extern "C" { ... }`.
- **The program builds but fails on the server** with `version 'GLIBC_2.34' not found`. It was built on a newer Linux. Build on the oldest system that you support, or in the container image that you deploy.
- **Old and new object files are mixed.** A struct in a header changed, but one file was not compiled again. It links without a message and reads wrong fields. Let the build tool track header dependencies.

| Choose | When |
|---|---|
| Static linking | One file to deploy, small container images, command-line tools |
| Dynamic linking | Many programs share a library, and security fixes must reach all of them at once |

## One level deeper
**The linker does not check types in C.** The symbol of `int tax(int)` in C is just `tax`. If the caller believes that it takes a `double`, everything links, and the function reads the wrong register. C++ catches most of these cases because of mangling, but not a wrong return type. This is [[undefined-behaviour|undefined behaviour]] that no single file shows.

**How a call into a shared library works.** The address of `printf` is not known at build time. On Linux, the call goes to a small stub in the **PLT** (procedure linkage table). The stub jumps to an address that is stored in the **GOT** (global offset table), and the loader fills this table. With *lazy binding* an entry is filled at the first call. Many distributions now fill the whole table at start and then make it read-only (full RELRO), because a writable table of function addresses is a good target for an attacker.

**Separate compilation hides information from the optimiser.** The compiler cannot insert the body of `tax` into `main.cpp`, because it does not see it. *Link-time optimisation* (`-flto`) stores the compiler's internal form in the object files and optimises across files during the link. The price is a slower build.

## Check yourself
? What is in an object file that is not in the finished program's code?
! Open places. The object file has a list of undefined symbols and a relocation table that says where their addresses must be written.

? You get `undefined reference to 'tax(int)'`. The compiler gave no error. Why, and what do you check?
! The compiler saw a declaration, and that was enough for it. The linker found no definition. Check that the file or library with `tax` is on the command line, that it stands after the object that uses it, and that the signature is the same. If it is a C function, check for `extern "C"`.

? A security bug is found in a compression library. Which programs on the server need a rebuild?
! Those that linked it statically, because they carry their own copy. Programs that use the shared library need only the new library file and a restart. A running process keeps the old version in memory until then.

? A team changes a struct in a shared header. After the build, one module reads a price of zero. A clean build fixes it. Explain.
! One object file was not compiled again and still used the old offsets of the fields. The linker compares names, not layouts, so it could not notice. The dependency on the header was missing in the build description.
