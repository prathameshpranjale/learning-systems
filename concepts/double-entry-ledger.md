short: A record of money in which every transfer writes two or more entries that add up to zero. Entries are never changed, so each balance can be explained, and a transfer with a missing half is refused.
lessons: case-studies/15, distributed-systems/18, distributed-systems/11
---
## In plain words
Two friends keep a notebook of who gave money to whom. They have one rule: money never appears and never vanishes, it only moves. So each line in the notebook has two sides: "200 left Asha, 200 arrived at Ben". Nobody uses an eraser. A mistake is corrected by a new line.

A **double-entry ledger** is a list of entries that is only added to, in which the entries of each transfer add up to zero. The balance of an account is the sum of its entries.

## Why it exists
The simple design is one column: `users.balance`. A payment changes two numbers. It has three weak points.

- **It forgets.** The balance is 700. Why? The old value is overwritten, and so is the reason.
- **It hides mistakes.** A bug adds 200 to Ben but takes nothing from Asha. Each balance looks normal, so no check can find it.
- **It has no place for the rest of the world.** Fees and money that the card provider still owes you belong to no user.

Merchants solved this on paper more than 500 years ago. They wrote each movement twice: where the money came from, and where it went. Software keeps the rule, because it is a cheap test that covers every transfer.

## How it works
There are three kinds of records:

- **Account**: a place where money can be. A user, a shop, and also "our fees" or "money at the card provider".
- **Transfer**: one business event, such as a sale. It has a unique key from the caller.
- **Entry**: one account and one signed amount, in the smallest unit of the currency.

```graph
node Transfer 0 1
node Entry asha 1 0
node Entry shop 1 1
node Entry fees 1 2
node Balances 2 1 store
Transfer -> Entry asha: -20,000
Transfer -> Entry shop: +19,400
Transfer -> Entry fees: +600
Entry asha --> Balances
Entry shop --> Balances
Entry fees --> Balances
```

### Posting a transfer
1. Insert the key into a column with a `UNIQUE` constraint. If it exists, return the old result. This is [[idempotency]]. Only looking it up first is not enough: two copies of one request can both find nothing.
2. Add up the amounts. If the sum is not zero, refuse.
3. Lock the accounts, always in the same order, for example by ID. Otherwise two opposite transfers can [[deadlock]]. Then check those that may not go below zero.
4. Write the transfer, all entries and the new balances in one [[transaction]]. Either all of them exist, or none.

### Plus, minus, debit and credit
On this page a plus means "this account gets value", as in the lesson. Accountants say **debit** and **credit** instead of minus and plus. Here credit is plus and debit is minus. A user's wallet is money that *we owe the user*, so a credit makes it grow. The provider account is money that *somebody owes us*, so it grows with debits and is normally negative here. Many systems choose the opposite sign. Choose one rule and write it down.

## Worked example
Amounts are in paise: 100 paise are 1 rupee. Asha loads 500 rupees by card, buys something for 200 rupees, and the shop gives the money back. The fee is 3% of the sale: 20,000 x 0.03 = 600.

| Transfer | provider | asha | shop | fees | Sum |
|---|---|---|---|---|---|
| T1 top-up | -50,000 | +50,000 | | | 0 |
| T2 sale | | -20,000 | +19,400 | +600 | 0 |
| T3 reversal of T2 | | +20,000 | -19,400 | -600 | 0 |
| **Balance** | -50,000 | 50,000 | 0 | 0 | 0 |

A row explains one event. A column explains one balance.

The provider account says: the card company has taken 50,000 from Asha's bank and has not paid us yet. When its bank transfer arrives, we write +50,000 there and -50,000 on our "bank" account, and the provider is back at 0.

## In code
A ledger in memory. The list of entries is the only truth, and a balance is always calculated from it. Cutting the list back stands for the rollback of a database.

```python
class Ledger:
    def __init__(self):
        self.entries, self.keys = [], set()       # entries: (key, account, amount)

    def balance(self, account):
        return sum(m for _, a, m in self.entries if a == account)

    def post(self, key, *lines):
        if key in self.keys:
            return "repeat, nothing written"
        total = sum(m for _, m in lines)
        if total != 0:
            return f"refused, sum is {total}"
        before = len(self.entries)
        self.entries += [(key, a, m) for a, m in lines]
        for a, _ in lines:
            if a != "provider" and self.balance(a) < 0:   # only the provider may be negative
                del self.entries[before:]                 # roll back: all lines or none
                return f"refused, {a} has too little"
        self.keys.add(key)
        return "written"

led = Ledger()
sale = [("asha", -20000), ("shop", 19400), ("fees", 600)]
print("T1 top-up:", led.post("T1", ("provider", -50000), ("asha", 50000)))
print("T2 sale:", led.post("T2", *sale))
print("T2 again:", led.post("T2", *sale))
print("X1 bug:", led.post("X1", ("asha", -20000), ("shop", 20000), ("fees", 600)))
print("X2 large:", led.post("X2", ("asha", -90000), ("shop", 90000)))
print("T3 reversal:", led.post("T3", *[(a, -m) for a, m in sale]))
for a in ("provider", "asha", "shop", "fees"):
    print(a, led.balance(a))
print("entries:", len(led.entries), "sum:", sum(m for _, _, m in led.entries))
```

```java
import java.util.*;

public class Main {
    record Line(String account, long amount) {}
    static final List<Line> entries = new ArrayList<>();
    static final Set<String> keys = new HashSet<>();

    static long sum(List<Line> lines) {
        long s = 0;
        for (Line l : lines) s = Math.addExact(s, l.amount());   // an error, not a silent overflow
        return s;
    }
    static long balance(String account) {
        return sum(entries.stream().filter(l -> l.account().equals(account)).toList());
    }
    static String post(String key, List<Line> lines) {
        if (keys.contains(key)) return "repeat, nothing written";
        long total = sum(lines);
        if (total != 0) return "refused, sum is " + total;
        int before = entries.size();
        entries.addAll(lines);
        for (Line l : lines) {
            if (!l.account().equals("provider") && balance(l.account()) < 0) {
                entries.subList(before, entries.size()).clear();  // roll back: all lines or none
                return "refused, " + l.account() + " has too little";
            }
        }
        keys.add(key);
        return "written";
    }

    public static void main(String[] args) {
        var sale = List.of(new Line("asha", -20000), new Line("shop", 19400),
            new Line("fees", 600));
        var back = sale.stream().map(l -> new Line(l.account(), -l.amount())).toList();
        System.out.println("T1 top-up: "
            + post("T1", List.of(new Line("provider", -50000), new Line("asha", 50000))));
        System.out.println("T2 sale: " + post("T2", sale));
        System.out.println("T2 again: " + post("T2", sale));
        System.out.println("X1 bug: " + post("X1", List.of(
            new Line("asha", -20000), new Line("shop", 20000), new Line("fees", 600))));
        System.out.println("X2 large: "
            + post("X2", List.of(new Line("asha", -90000), new Line("shop", 90000))));
        System.out.println("T3 reversal: " + post("T3", back));
        for (String a : List.of("provider", "asha", "shop", "fees"))
            System.out.println(a + " " + balance(a));
        System.out.println("entries: " + entries.size() + " sum: " + sum(entries));
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <set>
#include <string>
#include <vector>

struct Line { std::string account; std::int64_t amount; };
using Lines = std::vector<Line>;

class Ledger {
    std::set<std::string> keys;
public:
    Lines entries;

    std::int64_t balance(const std::string& account) const {
        std::int64_t s = 0;
        for (auto& e : entries) if (e.account == account) s += e.amount;
        return s;
    }
    std::string post(const std::string& key, const Lines& lines) {
        if (keys.contains(key)) return "repeat, nothing written";
        std::int64_t total = 0;
        for (auto& l : lines) total += l.amount;
        if (total != 0) return "refused, sum is " + std::to_string(total);
        auto before = entries.size();
        entries.insert(entries.end(), lines.begin(), lines.end());
        for (auto& l : lines)
            if (l.account != "provider" && balance(l.account) < 0) {
                entries.resize(before);                   // roll back: all lines or none
                return "refused, " + l.account + " has too little";
            }
        keys.insert(key);
        return "written";
    }
};

int main() {
    Ledger led;
    Lines sale{{"asha", -20000}, {"shop", 19400}, {"fees", 600}}, back = sale;
    for (auto& l : back) l.amount = -l.amount;
    auto show = [&](const char* name, const char* key, const Lines& lines) {
        std::cout << key << " " << name << ": " << led.post(key, lines) << "\n";
    };
    show("top-up", "T1", {{"provider", -50000}, {"asha", 50000}});
    show("sale", "T2", sale);
    show("again", "T2", sale);
    show("bug", "X1", {{"asha", -20000}, {"shop", 20000}, {"fees", 600}});
    show("large", "X2", {{"asha", -90000}, {"shop", 90000}});
    show("reversal", "T3", back);
    std::int64_t sum = 0;
    for (auto& e : led.entries) sum += e.amount;
    for (auto a : {"provider", "asha", "shop", "fees"})
        std::cout << a << " " << led.balance(a) << "\n";
    std::cout << "entries: " << led.entries.size() << " sum: " << sum << "\n";
}
```

```go
package main

import "fmt"

type Line struct {
	account string
	amount  int64
}
type Ledger struct {
	entries []Line
	keys    map[string]bool
}

func sum(lines []Line, account string) (s int64) { // "" means all accounts
	for _, x := range lines {
		if account == "" || x.account == account {
			s += x.amount
		}
	}
	return
}

func (l *Ledger) Post(key string, lines ...Line) string {
	if l.keys[key] {
		return "repeat, nothing written"
	}
	if total := sum(lines, ""); total != 0 {
		return fmt.Sprint("refused, sum is ", total)
	}
	before := len(l.entries)
	l.entries = append(l.entries, lines...)
	for _, x := range lines {
		if x.account != "provider" && sum(l.entries, x.account) < 0 {
			l.entries = l.entries[:before] // roll back: all lines or none
			return "refused, " + x.account + " has too little"
		}
	}
	l.keys[key] = true
	return "written"
}

func main() {
	led := &Ledger{keys: map[string]bool{}}
	sale := []Line{{"asha", -20000}, {"shop", 19400}, {"fees", 600}}
	var back []Line
	for _, x := range sale {
		back = append(back, Line{x.account, -x.amount})
	}
	fmt.Println("T1 top-up:", led.Post("T1", Line{"provider", -50000}, Line{"asha", 50000}))
	fmt.Println("T2 sale:", led.Post("T2", sale...))
	fmt.Println("T2 again:", led.Post("T2", sale...))
	fmt.Println("X1 bug:",
		led.Post("X1", Line{"asha", -20000}, Line{"shop", 20000}, Line{"fees", 600}))
	fmt.Println("X2 large:", led.Post("X2", Line{"asha", -90000}, Line{"shop", 90000}))
	fmt.Println("T3 reversal:", led.Post("T3", back...))
	for _, a := range []string{"provider", "asha", "shop", "fees"} {
		fmt.Println(a, sum(led.entries, a))
	}
	fmt.Println("entries:", len(led.entries), "sum:", sum(led.entries, ""))
}
```

```js
const sum = lines => lines.reduce((s, [, m]) => s + m, 0);

class Ledger {
  entries = []; // [account, amount]
  keys = new Set();

  balance(account) { return sum(this.entries.filter(([a]) => a === account)); }

  post(key, ...lines) {
    if (this.keys.has(key)) return 'repeat, nothing written';
    if (!lines.every(([, m]) => Number.isSafeInteger(m))) return 'refused, not a whole number';
    const total = sum(lines);
    if (total !== 0) return `refused, sum is ${total}`;
    const before = this.entries.length;
    this.entries.push(...lines);
    for (const [a] of lines) {
      if (a !== 'provider' && this.balance(a) < 0) {
        this.entries.length = before; // roll back: all lines or none
        return `refused, ${a} has too little`;
      }
    }
    this.keys.add(key);
    return 'written';
  }
}

const led = new Ledger();
const sale = [['asha', -20000], ['shop', 19400], ['fees', 600]];
console.log('T1 top-up:', led.post('T1', ['provider', -50000], ['asha', 50000]));
console.log('T2 sale:', led.post('T2', ...sale));
console.log('T2 again:', led.post('T2', ...sale));
console.log('X1 bug:', led.post('X1', ['asha', -20000], ['shop', 20000], ['fees', 600]));
console.log('X2 large:', led.post('X2', ['asha', -90000], ['shop', 90000]));
console.log('T3 reversal:', led.post('T3', ...sale.map(([a, m]) => [a, -m])));
for (const a of ['provider', 'asha', 'shop', 'fees']) console.log(a, led.balance(a));
console.log('entries:', led.entries.length, 'sum:', sum(led.entries));
```

```output
T1 top-up: written
T2 sale: written
T2 again: repeat, nothing written
X1 bug: refused, sum is 600
X2 large: refused, asha has too little
T3 reversal: written
provider -50000
asha 50000
shop 0
fees 0
entries: 8 sum: 0
```

**What differs between the languages.** The danger is the number type. Python integers have no limit. In Java, C++ and Go use 64 bits: a 32-bit `int` ends at 2,147,483,647 paise, about 21.5 million rupees. Java can stop on overflow with `Math.addExact`; in C++ signed overflow is [[undefined-behaviour]]. JavaScript numbers are exact only up to 2^53 - 1. Use `BigInt` if a sum can pass that limit.

## What goes wrong
- **Amounts as [[floating-point]].** 0.1 + 0.2 is not exactly 0.3, so the check for zero fails or needs a tolerance. A tolerance hides real mistakes. Store whole minor units.
- **Rounding loses a unit.** Split 100 paise between three people: 33 + 33 + 33 = 99. The sum is not zero, and the ledger refuses. Decide who gets the last paisa, here 34 + 33 + 33.
- **Somebody repairs an entry with `UPDATE`.** Now yesterday's report cannot be reproduced. Take the rights to update and delete away from the application's database user, and write a reversal.
- **The stored balance drifts.** A script changes the balance column but writes no entry. Compare the column with the sum of the entries every day.
- **Balanced, but wrong.** 200 rupees go to the wrong shop. The sum is still zero. The rule finds missing halves, not wrong names. For that you compare with outside reports, which is called **reconciliation**.

| Choose | When |
|---|---|
| One balance column | Game points, or a counter that nobody will dispute |
| Balance plus a history table | An internal quota where a report is useful |
| Double-entry ledger | Real money, several parties, fees, refunds, audits |

## One level deeper
**The database does not check the sum for you.** PostgreSQL supports `CHECK` constraints only on the row itself, and here the rule covers several rows. Three ways are common: one function that is the only code allowed to write entries, a constraint trigger that is deferred to the commit, or a different table shape. In that shape one row holds `from_account`, `to_account` and one positive `amount`. It cannot be unbalanced, because the amount exists only once. TigerBeetle, a database made for ledgers, uses this shape: each transfer names one debit account and one credit account.

**The hard part is the limit, not the sum.** Asha has 100. Two payments of 80 run at the same time. Both add up the entries, both see 100, and both insert. No row was updated twice, so nothing conflicts, and the balance is -60. This is called write skew, and snapshot isolation does not prevent it. You need one row that both must change or lock, such as the account row, or serializable [[isolation-levels]].

**The fee account becomes a [[hot-key]].** Every sale changes its stored balance, so all sales wait for one row lock. Asha's row must be locked, because she has a limit. The fee account has none: insert its entry only, and add up its balance later, or split it like a [[sharded-counter]].

**Reserved money.** A hotel blocks 5,000 on a card and takes 4,200 later. Ledgers model this in two phases: a *pending* transfer lowers what is available, and a later one *posts* or *voids* it. The pending transfer itself is not edited.

**More than one currency.** The sum must be zero *per currency*. An exchange of dollars into rupees therefore has four entries, two in each currency.

**Across services** there is no common transaction. A ledger then works with a [[saga]]: each step writes its own balanced transfer, and the undo step is a reversal.

## Check yourself
? What must be true for each transfer, and what does it prove?
! Its entries add up to zero, per currency. So no money appeared or vanished inside the ledger. It does not prove that the right accounts were used.

? Why is a wrong entry not simply corrected?
! Reports and statements were already made from it. A reversal and a new transfer give the right balance and keep the story: what was wrong, when, and when it was repaired.

? The entries of every transfer add up to zero, but the balance column of one user is 500 too high. What do you suspect?
! Some code changed the column without writing entries, or outside the transaction. The entries are the truth: rebuild the column from them, then find the code path that writes only the balance.

? Two payments passed the balance check, and the account is now negative. How is that possible, and what is the fix?
! Both read the old balance before either had committed. Lock the account row first, or change it with a condition such as `WHERE balance >= 80` in the same transaction, and stop if zero rows were changed.
