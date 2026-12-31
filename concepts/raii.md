short: RAII ties a resource (memory, file, lock, transaction) to an object. The constructor takes the resource and the destructor gives it back, so cleanup happens on every normal way out of a block, and also when an exception is handled.
lessons: c-cpp/7, c-cpp/8, python/8, c-cpp/12
---
## In plain words
In some hotels the light in your room works only while your key card is in the slot by the door. You take the card when you leave, and the light goes out. Nobody has to remember the light, because it is tied to something that you do anyway.

**RAII** does the same for programs. It ties a resource to the life of an object. The **constructor**, the code that runs when an object is born, takes the resource. The **destructor**, the code that runs when it dies, gives it back. In C++ a local object dies at a known point: the closing brace of its block.

The letters mean "Resource Acquisition Is Initialization". The release is the more useful half.

## Why it exists
A resource is anything that you must give back: memory, a file, a lock, a socket, an open [[transaction]]. In C, you give it back by hand. Take a function with a lock, a transaction and five steps that can fail:

- Each failing step needs its own cleanup, in the right order.
- Someone adds a sixth step later and forgets one line.
- With exceptions it gets worse. Any call can leave the function, and no `return` is visible in the code.

Tests mostly walk the good path, so they miss the forgotten line. In production the lock stays taken, and all other threads wait.

RAII moves the cleanup from **every exit** to **one place**, the destructor. The compiler inserts the calls.

## How it works
Local objects live on the [[stack-memory|call stack]]. The compiler knows where each block ends, and it adds the destructor calls there.

```timeline
unit steps
Lock object: 0-6 lock is held
Transaction object: 1-5 transaction is open
Work: 2-3 write; 3-4! error
```

1. `Lock lock;` runs the constructor. The lock is taken.
2. `Transaction tx;` runs next. It may rely on the lock, because the lock already exists.
3. The block ends: by its last line, by `return`, by `break` or by an exception.
4. The destructors run in **reverse order**: first the transaction, then the lock. This is the only safe order, because later objects may use earlier ones.

### When an exception flies
The runtime looks for a matching `catch` further up. Then it walks through the stack frames between `throw` and `catch`, and runs the destructors of all finished local objects. This is called **stack unwinding**. The `catch` block runs only after that, so it already sees a clean state.

### Two rules at the edge
- An object counts as alive when its constructor has **finished**. If the constructor throws, the destructor of this object does not run. Members that were already complete are destroyed. So a class with two raw resources can lose the first one when the second fails. Give each resource its own small class.
- Copying such an object needs a decision. Two objects that both give back the same resource are a bug. Forbid the copy, or define a move. See [[move-semantics]].

## Worked example
A block creates three objects, A, B and C, and each protects one resource. How many resources are open after the block, if something fails?

| What happens | Destructors that run | Resources left open |
|---|---|---|
| All work succeeds | C, B, A | 0 |
| `return` after B was made | B, A | 0 |
| Exception in the work after C | C, B, A | 0 |
| The constructor of C throws | B, A | 0, if C had taken nothing yet |

Now compare the manual version. Suppose the function has 3 resources and 5 places where it can leave after all three are open. That is 5 × 3 = 15 release calls to write, all in the right order. With RAII it is 3 destructors, written once.

## In code
A payment takes a lock and opens a transaction. The second payment fails. A transaction that was not committed rolls back when it dies. Look at the order of the last three lines: the cleanup comes before the caller sees the error.

```python
class Lock:
    def __enter__(self):
        print("  lock taken")
        return self
    def __exit__(self, *error):
        print("  lock released")

class Transaction:
    def __enter__(self):
        self.done = False
        print("  transaction open")
        return self
    def commit(self):
        self.done = True
        print("  commit")
    def __exit__(self, *error):
        if not self.done:
            print("  rollback")          # the safe default

def pay(amount, limit):
    with Lock(), Transaction() as tx:    # left in reverse order
        if amount > limit:
            raise ValueError("card refused")
        print("  row written")
        tx.commit()

for amount in (20, 900):
    print("pay", amount)
    try:
        pay(amount, 500)
    except ValueError as e:
        print("  caller sees:", e)
```

```java
public class Main {
    static class Lock implements AutoCloseable {
        Lock() { System.out.println("  lock taken"); }
        @Override public void close() { System.out.println("  lock released"); }
    }

    static class Transaction implements AutoCloseable {
        private boolean done = false;
        Transaction() { System.out.println("  transaction open"); }
        void commit() { done = true; System.out.println("  commit"); }
        @Override public void close() {
            if (!done) System.out.println("  rollback");      // the safe default
        }
    }

    static void pay(int amount, int limit) {
        try (var lock = new Lock(); var tx = new Transaction()) {  // closed in reverse order
            if (amount > limit) throw new IllegalArgumentException("card refused");
            System.out.println("  row written");
            tx.commit();
        }
    }

    public static void main(String[] args) {
        for (int amount : new int[] {20, 900}) {
            System.out.println("pay " + amount);
            try {
                pay(amount, 500);
            } catch (IllegalArgumentException e) {
                System.out.println("  caller sees: " + e.getMessage());
            }
        }
    }
}
```

```cpp
#include <iostream>
#include <stdexcept>

class Lock {
public:
    Lock() { std::cout << "  lock taken\n"; }
    ~Lock() { std::cout << "  lock released\n"; }
    Lock(const Lock&) = delete;                    // two owners would release twice
    Lock& operator=(const Lock&) = delete;
};

class Transaction {
    bool done = false;
public:
    Transaction() { std::cout << "  transaction open\n"; }
    ~Transaction() { if (!done) std::cout << "  rollback\n"; }   // the safe default
    Transaction(const Transaction&) = delete;
    Transaction& operator=(const Transaction&) = delete;
    void commit() { done = true; std::cout << "  commit\n"; }
};

void pay(int amount, int limit) {
    Lock lock;
    Transaction tx;                                // destroyed first, because it was made last
    if (amount > limit) throw std::runtime_error("card refused");
    std::cout << "  row written\n";
    tx.commit();
}

int main() {
    for (int amount : {20, 900}) {
        std::cout << "pay " << amount << "\n";
        try {
            pay(amount, 500);
        } catch (const std::exception& e) {
            std::cout << "  caller sees: " << e.what() << "\n";
        }
    }
}
```

```go
package main

import (
	"errors"
	"fmt"
)

type Lock struct{}

func takeLock() *Lock    { fmt.Println("  lock taken"); return &Lock{} }
func (l *Lock) Release() { fmt.Println("  lock released") }

type Transaction struct{ done bool }

func begin() *Transaction { fmt.Println("  transaction open"); return &Transaction{} }

func (t *Transaction) Commit() {
	t.done = true
	fmt.Println("  commit")
}

func (t *Transaction) Close() {
	if !t.done {
		fmt.Println("  rollback") // the safe default
	}
}

func pay(amount, limit int) error {
	lock := takeLock()
	defer lock.Release() // deferred calls run in reverse order
	tx := begin()
	defer tx.Close()
	if amount > limit {
		return errors.New("card refused")
	}
	fmt.Println("  row written")
	tx.Commit()
	return nil
}

func main() {
	for _, amount := range []int{20, 900} {
		fmt.Println("pay", amount)
		if err := pay(amount, 500); err != nil {
			fmt.Println("  caller sees:", err)
		}
	}
}
```

```js
class Lock {
  constructor() { console.log('  lock taken'); }
  [Symbol.dispose]() { console.log('  lock released'); }
}

class Transaction {
  done = false;
  constructor() { console.log('  transaction open'); }
  commit() { this.done = true; console.log('  commit'); }
  [Symbol.dispose]() {
    if (!this.done) console.log('  rollback');   // the safe default
  }
}

function pay(amount, limit) {
  using lock = new Lock();                       // disposed at the end of the block
  using tx = new Transaction();                  // disposed first
  if (amount > limit) throw new Error('card refused');
  console.log('  row written');
  tx.commit();
}

for (const amount of [20, 900]) {
  console.log('pay', amount);
  try {
    pay(amount, 500);
  } catch (e) {
    console.log('  caller sees:', e.message);
  }
}
```

```output
pay 20
  lock taken
  transaction open
  row written
  commit
  lock released
pay 900
  lock taken
  transaction open
  rollback
  lock released
  caller sees: card refused
```

**What differs between the languages.** In C++ the *type* decides. A user of `Lock` writes one line and cannot forget the release. In all other versions the *caller* must write a special form: `with`, `try (...)`, `defer` or `using`. Go has one more trap: `defer` waits for the end of the **function**, not of the block. A loop that opens 10,000 files with `defer f.Close()` keeps all of them open until the function returns. The `using` keyword is new in JavaScript. Node 24 knows it.

## What goes wrong
- **The guard has no name.** `std::lock_guard{m};` creates a temporary object that dies at the semicolon. The next line runs without the lock. Write `std::lock_guard guard{m};`.
- **The error of the last step is lost.** Writing buffered data can fail when a file closes, for example because the disk is full. A destructor cannot return an error. Call `flush()` or `commit()` yourself, check the result, and leave only the emergency case to the destructor.
- **A destructor throws.** Destructors are `noexcept` by default, so an exception that leaves one calls `std::terminate`, and the program ends. Catch errors inside the destructor and log them.
- **The program leaves without unwinding.** `std::exit` does not destroy local objects. `abort`, `SIGKILL` and a power failure run none either. If nobody catches an exception, the compiler may skip the unwinding too. A lock file on disk can therefore survive, so clean up old ones at the start.
- **The guard lives too long.** A lock held until the end of a long function blocks other threads for nothing. Open an inner block `{ ... }` around the few lines that need the [[mutex]].

## One level deeper
**The good path is cheap.** With the usual table-based exceptions, the compiler writes the cleanup code to a separate place and stores tables that say which cleanup belongs to which instruction. Without an exception, only the normal destructor calls run, often inlined.

**The standard library is built on it.** `std::vector` and `std::string` own memory, `std::fstream` owns a file, and `std::unique_lock` owns a lock. A [[smart-pointer]] is RAII for one heap object. `std::jthread` (C++20) asks its thread to stop and waits for it in the destructor. The older `std::thread` ends the whole program if you destroy it without `join` or `detach`.

**C projects build it by other means.** PostgreSQL is written in C and has no destructors. It registers locks and buffer pins with a *resource owner* and allocates memory in *memory contexts*. When a transaction ends or fails, it releases the whole group. The Linux kernel uses the `cleanup` attribute of GCC and Clang for macros such as `guard(mutex)(&lock)`, which unlock at the end of the block.

**Garbage collection is no replacement.** A collector frees *memory*, at a time that you do not know. A process can run out of file descriptors while plenty of memory is free, so the collector sees no reason to run. This is why Java deprecated finalizers and offers `try (...)`.

**The subtle point:** RAII promises that cleanup runs when the object dies. It does not promise that the object dies. An object on the heap that nobody deletes, or a cycle of shared pointers, keeps its resource for ever.

## Check yourself
? What does RAII tie together?
! The life of a resource and the life of an object. The constructor takes the resource, the destructor releases it. In C++ the end of a local object is a known point in the program.

? Why are destructors called in reverse order?
! A later object may use an earlier one. The transaction may need the lock until its last step. So the object that was made last must go first.

? A constructor opens a file, and then a second step in the same constructor throws. Is the file closed?
! Only if the file is held by a member that has its own destructor, such as `std::ofstream`. The destructor of the unfinished object does not run, so a raw handle would leak.

? A service hangs about once a week. All threads wait for one lock that no living thread seems to hold. What do you look for?
! A path that leaves a function between `lock()` and `unlock()`: an early `return` or an exception. Replace the pair by a guard object. Search the code for all direct calls of `lock()`.

? A Go function walks through 50,000 files and fails with "too many open files", although each file has a `defer f.Close()`. Why?
! `defer` runs at the end of the function, not of the loop step. All files stay open. Move the body of the loop into its own function, or close the file directly at the end of each step.
