short: A pointer is a variable that holds the address of another object. It lets two parts of a program use the same object, and it lets objects refer to each other without being copied.
lessons: c-cpp/2, c-cpp/8, cpu-memory/14, python/1
---
## In plain words
A house has a street address. You can write that address on a card and give a copy to ten people. The house is not copied, only the card. Everyone with a card can visit the house and paint the door, and all others will see the new colour. A card also stays in your pocket after the house was demolished, and it does not look different then.

A **pointer** is such a card: a variable whose value is the address of an object in memory. Following the address to reach the object is called **dereferencing**.

## Why it exists
Without addresses, a program can only work with copies. Three things become impossible or slow.

- **Sharing.** A function that gets a copy of an account cannot change the real account.
- **Size.** Passing a picture of 10 MB to a function would copy 10 MB. Its address is 8 bytes.
- **Shape.** A tree, a graph or a [[linked-list]] has parts that are created one by one while the program runs. Each part must say where the next one is.

Every language has this idea. Java, Python and JavaScript variables that name an object also hold a kind of address, called a **reference**. C and C++ show it openly and let you calculate with it.

## How it works
Memory looks to a program like one long row of numbered bytes. The number is the address. On a 64-bit system a pointer needs 8 bytes, whatever it points to.

```graph
node p 0 0
node q 0 1
node account 1 0 store
node owner name 2 0 store
p -> account: address
q -> account: same address
account -> owner name: address
```

Two operators do the main work in C and C++:

- `&x` gives the address of `x`.
- `*p` is the object at the address in `p`. You can read it or write it.

### What the machine does for `*p = 6`
1. Load the 8 bytes of `p` into a register. This is the address.
2. The processor translates this address. It is a [[virtual-memory|virtual]] address, so the page table decides which physical memory it means.
3. Write as many bytes as the **type** says. For an `int *` this is 4 bytes.

The type exists only for the compiler. In memory there is just a number. This is why a wrong cast gives wrong results and no error.

### Null
A **null pointer** points to nothing. In C++ you write `nullptr`. Operating systems leave the lowest addresses without memory, so step 2 normally fails and the kernel stops the program with a *segmentation fault*. Java turns the same event into a `NullPointerException`.

### Arithmetic
`p + 1` is the address of the next **element**, not of the next byte. For an `int *` it is 4 bytes further, for a `double *` 8 bytes. `p[i]` means `*(p + i)`. The formula does not contain the length of the array, so C cannot check it.

### References in C++
A C++ **reference**, written `T&`, is a second name for an existing object. The compiler usually implements it as an address, but you use it without `*`. It cannot be null in a correct program, and it cannot be moved to another object later.

## Worked example
Two numbers, a pointer, and a pointer to that pointer. The addresses are invented and short.

```cpp
int a = 5, b = 9;
int* p = &a;       // p holds the address of a
int** pp = &p;     // pp holds the address of p
*p = 6;            // step 1
*pp = &b;          // step 2
*p += 1;           // step 3
```

Before step 1, memory looks like this:

```cells
Address: 0x100, 0x104, 0x108, 0x110
Name: a, b, p, pp
Value: 5, 9, *0x100, 0x108
```

| Step | What happens | a | b | p |
|---|---|---|---|---|
| start | | 5 | 9 | 0x100 |
| 1. `*p = 6` | Go to 0x100, write 6 | 6 | 9 | 0x100 |
| 2. `*pp = &b` | Go to 0x108, write 0x104. This changes `p` itself | 6 | 9 | 0x104 |
| 3. `*p += 1` | Go to 0x104, add 1 | 6 | 10 | 0x104 |

The same expression `*p` meant `a` in step 1 and `b` in step 3. That is the difference to keep in mind: `*p = ...` changes the object, and `p = ...` changes only where you look.

## In code
The program changes a copy, then the real object, then only a pointer. C++ and Go use real pointers. Java, Python and JavaScript use references, and for "a pointer to the pointer" a list or array with one place.

```python
import copy

class Account:
    def __init__(self, balance):
        self.balance = balance

def deposit(account, amount):
    account.balance += amount           # follows the reference

def point_elsewhere(account, other):
    account = other                     # changes only the local name
    print("the function sees", account.balance)

def find(accounts, name):
    return accounts.get(name)           # None if there is nothing

a = Account(100)
b = Account(900)
deposit(copy.copy(a), 50)
print("deposit into a copy:", a.balance)
deposit(a, 50)
print("deposit into the object:", a.balance)
alias = a
alias.balance += 10
print("two names, one object:", a.balance, alias.balance, str(a is alias).lower())
point_elsewhere(a, b)
print("the caller still sees", a.balance)
place = [a]                             # the place where the reference is stored
place[0] = b
print("the place now leads to", place[0].balance)
found = find({"asha": a}, "ben")
print("ben:", "no account" if found is None else found.balance)
```

```java
import java.util.Map;

public class Main {
    static class Account {
        int balance;
        Account(int balance) { this.balance = balance; }
        Account(Account other) { this.balance = other.balance; }   // makes a copy
    }

    static void deposit(Account account, int amount) { account.balance += amount; }

    static void pointElsewhere(Account account, Account other) {
        account = other;                          // changes only the local variable
        System.out.println("the function sees " + account.balance);
    }

    public static void main(String[] args) {
        var a = new Account(100);
        var b = new Account(900);
        deposit(new Account(a), 50);
        System.out.println("deposit into a copy: " + a.balance);
        deposit(a, 50);
        System.out.println("deposit into the object: " + a.balance);
        var alias = a;                            // copies the reference, not the object
        alias.balance += 10;
        System.out.println("two names, one object: " + a.balance + " " + alias.balance
                + " " + (a == alias));
        pointElsewhere(a, b);
        System.out.println("the caller still sees " + a.balance);
        Account[] place = {a};                    // the place where the reference is stored
        place[0] = b;
        System.out.println("the place now leads to " + place[0].balance);
        Account found = Map.of("asha", a).get("ben");
        System.out.println("ben: " + (found == null ? "no account" : found.balance));
    }
}
```

```cpp
#include <iostream>
#include <string>

struct Account { int balance; };

void deposit_copy(Account account, int amount) { account.balance += amount; }  // gets a copy
void deposit(Account* account, int amount) { account->balance += amount; }     // gets an address

void point_elsewhere(Account* account, Account* other) {
    account = other;                              // changes only the local pointer
    std::cout << "the function sees " << account->balance << "\n";
}
void redirect(Account** place, Account* other) { *place = other; }   // changes the caller's pointer

Account* find(Account* asha, const std::string& name) {
    return name == "asha" ? asha : nullptr;
}

int main() {
    Account a{100}, b{900};
    deposit_copy(a, 50);
    std::cout << "deposit into a copy: " << a.balance << "\n";
    deposit(&a, 50);
    std::cout << "deposit into the object: " << a.balance << "\n";
    Account* alias = &a;
    alias->balance += 10;
    std::cout << "two names, one object: " << a.balance << " " << alias->balance << " "
              << std::boolalpha << (&a == alias) << "\n";
    point_elsewhere(alias, &b);
    std::cout << "the caller still sees " << alias->balance << "\n";
    redirect(&alias, &b);
    std::cout << "the place now leads to " << alias->balance << "\n";
    Account* found = find(&a, "ben");
    std::cout << "ben: ";
    if (found) std::cout << found->balance << "\n";
    else std::cout << "no account\n";
}
```

```go
package main

import "fmt"

type Account struct{ balance int }

func depositCopy(a Account, amount int) { a.balance += amount } // gets a copy
func deposit(a *Account, amount int)    { a.balance += amount } // gets an address

func pointElsewhere(a, other *Account) {
	a = other // changes only the local pointer
	fmt.Println("the function sees", a.balance)
}

func redirect(place **Account, other *Account) { *place = other } // changes the caller's pointer

func main() {
	a, b := Account{100}, Account{900}
	depositCopy(a, 50)
	fmt.Println("deposit into a copy:", a.balance)
	deposit(&a, 50)
	fmt.Println("deposit into the object:", a.balance)
	alias := &a
	alias.balance += 10
	fmt.Println("two names, one object:", a.balance, alias.balance, &a == alias)
	pointElsewhere(alias, &b)
	fmt.Println("the caller still sees", alias.balance)
	redirect(&alias, &b)
	fmt.Println("the place now leads to", alias.balance)
	accounts := map[string]*Account{"asha": &a}
	if found := accounts["ben"]; found != nil {
		fmt.Println("ben:", found.balance)
	} else {
		fmt.Println("ben: no account")
	}
}
```

```js
function deposit(account, amount) { account.balance += amount; } // follows the reference

function pointElsewhere(account, other) {
  account = other;                       // changes only the local variable
  console.log('the function sees', account.balance);
}

const a = { balance: 100 };
const b = { balance: 900 };
deposit({ ...a }, 50);                   // the spread makes a new object
console.log('deposit into a copy:', a.balance);
deposit(a, 50);
console.log('deposit into the object:', a.balance);
const alias = a;                         // copies the reference, not the object
alias.balance += 10;
console.log('two names, one object:', a.balance, alias.balance, a === alias);
pointElsewhere(a, b);
console.log('the caller still sees', a.balance);
const place = [a];                       // the place where the reference is stored
place[0] = b;
console.log('the place now leads to', place[0].balance);
const found = new Map([['asha', a]]).get('ben');
console.log('ben:', found ? found.balance : 'no account');
```

```output
deposit into a copy: 100
deposit into the object: 150
two names, one object: 160 160 true
the function sees 900
the caller still sees 160
the place now leads to 900
ben: no account
```

**What differs between the languages.** In C++ and Go, `b = a` copies the whole struct, and you ask for an address with `&`. In Java, Python and JavaScript, `b = a` copies only the reference, so both names share one object. See [[python-names]]. Go has pointers but no pointer arithmetic, and its garbage collector keeps an object alive while a pointer leads to it.

## What goes wrong
- **Dangling pointer.** The object is gone, but its address is still stored somewhere. The memory may already belong to another object. Decide who owns each object, for example with a [[smart-pointer]]. More in [[memory-bugs]].
- **Uninitialised pointer.** `int* p; *p = 1;` writes to a random place. Give every pointer a value when you declare it, if necessary `nullptr`.
- **Address of a local variable.** `return &x;` gives the caller an address in a [[stack-memory|stack frame]] that no longer exists. Return the value.
- **Past the end.** `p[n]` for an array of `n` elements reads what lies behind it. Pass the length together with the pointer, or use `std::span`.
- **Surprise sharing.** Two parts of a program hold the same object, and one changes it. Copy it on purpose, or make it read-only with `const`.

| Choose in C++ | When |
|---|---|
| A value | The object is small, and nobody needs to share it |
| `const T&` | A function only reads an existing object |
| `T*` | "No object" is a valid case, and somebody else owns it |
| `std::unique_ptr<T>` | This variable is the owner |

## One level deeper
**A pointer has a hidden cost.** If the target is not in a processor cache, following it takes roughly 100 ns, the time of a few hundred instructions. A list of a million separate objects can cost a wait for each one, while an array of a million values is loaded in sequence. This is why "fewer pointers" is a common step in performance work. See [[cache-line]].

**Not all 64 bits are used.** Current x86-64 systems normally use 48-bit virtual addresses. Also, an object aligned to 8 bytes has an address whose lowest three bits are always zero. Runtimes use such spare bits. V8 marks in the lowest bit whether a value is a small integer or a pointer. The JVM stores references in 4 bytes for heaps below about 32 GB: it drops the three zero bits and shifts them back when it loads the object.

**The subtle point: a pointer is more than its number.** For the optimiser, a pointer also has an origin, called *provenance*. A pointer made from array `x` may only be used inside `x`. Even if `x + 4` happens to have the same address as a neighbour `y`, writing to `y` through it is [[undefined-behaviour|undefined behaviour]]. The compiler may keep `y` in a register and never see the change.

## Check yourself
? What is the difference between `p = q` and `*p = *q`?
! The first copies the address: both pointers now lead to the same object. The second copies the content of one object into the other, and the pointers do not change.

? Java "has no pointers", and yet it has a `NullPointerException`. Explain.
! Java variables of object type hold references, which are addresses managed by the JVM. You cannot calculate with them or print the address, but a reference can still be null, and following it then fails.

? `int* p` has the value 0x1000. What is `p + 3`, and what would it be for a `char*`?
! 0x100C, because three `int` values are 12 bytes. For a `char*` it is 0x1003.

? A function `void reset(Node* n) { n = nullptr; }` does nothing for the caller. Why, and how do you repair it?
! The function got a copy of the pointer and changed only this copy. Take `Node*&` or `Node**`, or return the new pointer.

? A program reads through a bad pointer and does not crash. How is that possible?
! The processor only checks whether the page is mapped and may be read. The address was wrong for your program but valid for the hardware, so you got the bytes of something else. That is worse than a crash, because nobody notices.
