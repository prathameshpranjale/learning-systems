short: An operation is idempotent if doing it twice leaves the same state as doing it once. This makes a retry safe when a reply is lost and nobody knows if the work was done.
lessons: api-design/2, distributed-systems/11, api-design/12, api-design/18
---
## In plain words
Press the call button of a lift. It lights up. Press it five more times: one lift still comes. Now think of a vending machine where each press sells one more bottle. The first button is idempotent, the second is not.

An operation is **idempotent** if running it several times leaves the same state as running it once. "Set the address to 5 Hill Road" has this property. "Add 100 to the balance" does not. For operations of the second kind, the client can attach a unique name to each intended action, the **idempotency key**. The server then recognises a repeat and does not do the work again.

## Why it exists
A client sends a request and gets no answer. Three things may have happened:

1. The request never arrived. Nothing was done.
2. The server crashed in the middle.
3. The work was done, and only the reply was lost.

From outside, all three look the same: a [[timeout]]. If the client gives up, a payment may be missing. If it sends the request again, the payment may happen twice. No longer timeout and no better network removes this doubt.

Repeats also come from places you do not control. A user taps twice. A proxy sends a request again. A [[message-queue]] delivers a message a second time after a worker crash. So the good question is not "how do I prevent repeats?" but "how do I make repeats harmless?"

## How it works
### Some operations are idempotent by nature
They describe the **final state**, not a change. In an [[http-request]], PUT and DELETE are defined this way, and GET changes nothing. POST and PATCH give no such promise.

| Not idempotent | Idempotent form |
|---|---|
| `stock = stock - 1` | insert reservation `r-81`, unique by its ID |
| append "paid" to a list | set the status to `PAID` |
| create an order | `PUT /orders/{id}` with an ID chosen by the client |

### The others need a key
```seq
Client -> Server: POST /transfers, key k1
note: insert k1, move the money, save the reply
Server --> Client: 200 (lost on the way)
Client -> Server: POST /transfers, key k1
note: k1 exists: do no work
Server --> Client: the saved 200
```

1. The client creates a random key, for example a UUID, **before the first attempt**. It stores the key and uses it for all retries of this action.
2. The server inserts the key into a table with a **unique constraint** on (user, key). The insert succeeds for one request only.
3. If the insert succeeds, the server does the work and saves status and body next to the key.
4. If the key exists, the server compares the request with the saved one. Same request and finished: return the saved reply. Same request but still running: 409. Different request: 422.
5. A cleanup job deletes old keys, for example after 24 hours.

The insert must be the first step. If you do `SELECT` first and `INSERT` later, two copies that arrive together both find nothing, and both do the work. This is a [[race-condition]].

## Worked example
A wallet holds 1,000. The client wants to pay 300 **once**. The first reply is lost.

| Step | No key: balance | With key k1: balance | Key table |
|---|---|---|---|
| Start | 1,000 | 1,000 | empty |
| Attempt 1 runs, reply lost | 700 | 700 | k1: pay 300, "200 paid 300" |
| Attempt 2 arrives | 400 | 700 | k1 found, reply sent again |

How often does this matter? Take 1,000,000 payments per day. If only 0.1% of the replies are lost, that is 1,000 retries per day after finished work. Without keys, 1,000 customers pay twice, every day.

## In code
A small simulation of the wallet. The "network" is an argument that throws the reply away. The program saves the request itself for comparison. Real systems usually save a hash of it.

```python
class Wallet:
    def __init__(self, balance):
        self.balance, self.saved = balance, {}   # key -> (request, reply)

    def pay(self, amount, key=None):
        request = f"pay {amount}"
        if key in self.saved:
            old_request, reply = self.saved[key]
            if old_request != request:
                return "422 key was used for another request"
            return reply + " (saved reply)"
        self.balance -= amount
        reply = f"200 paid {amount}"
        if key is not None:
            self.saved[key] = (request, reply)   # a database does both in one transaction
        return reply

def pay_with_retry(wallet, amount, key=None):
    for attempt in (1, 2):
        reply = wallet.pay(amount, key)
        if attempt == 1:
            reply = "timeout"                    # the work is done, the reply is lost
        print(f"  attempt {attempt}: {reply}")

print("no key")
w = Wallet(1000)
pay_with_retry(w, 300)
print("  balance", w.balance)

print("key k1")
w = Wallet(1000)
pay_with_retry(w, 300, "k1")
print("  other amount:", w.pay(500, "k1"))
print("  new key k2:", w.pay(300, "k2"))
print("  balance", w.balance)
```

```java
import java.util.*;

public class Main {
    record Saved(String request, String reply) {}

    static class Wallet {
        int balance;
        final Map<String, Saved> saved = new HashMap<>();
        Wallet(int balance) { this.balance = balance; }

        String pay(int amount, String key) {
            String request = "pay " + amount;
            Saved old = saved.get(key);
            if (old != null) {
                if (!old.request().equals(request)) return "422 key was used for another request";
                return old.reply() + " (saved reply)";
            }
            balance -= amount;
            String reply = "200 paid " + amount;
            // a database does both changes in one transaction
            if (key != null) saved.put(key, new Saved(request, reply));
            return reply;
        }
    }

    static void payWithRetry(Wallet w, int amount, String key) {
        for (int attempt = 1; attempt <= 2; attempt++) {
            String reply = w.pay(amount, key);
            if (attempt == 1) reply = "timeout";   // the work is done, the reply is lost
            System.out.println("  attempt " + attempt + ": " + reply);
        }
    }

    public static void main(String[] args) {
        System.out.println("no key");
        var w = new Wallet(1000);
        payWithRetry(w, 300, null);
        System.out.println("  balance " + w.balance);

        System.out.println("key k1");
        w = new Wallet(1000);
        payWithRetry(w, 300, "k1");
        System.out.println("  other amount: " + w.pay(500, "k1"));
        System.out.println("  new key k2: " + w.pay(300, "k2"));
        System.out.println("  balance " + w.balance);
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <unordered_map>
using std::string;

struct Saved { string request, reply; };

struct Wallet {
    int balance;
    std::unordered_map<string, Saved> saved{};

    string pay(int amount, const string& key) {          // an empty key means: no key
        string request = "pay " + std::to_string(amount);
        if (auto it = saved.find(key); it != saved.end()) {
            if (it->second.request != request) return "422 key was used for another request";
            return it->second.reply + " (saved reply)";
        }
        balance -= amount;
        string reply = "200 paid " + std::to_string(amount);
        if (!key.empty()) saved[key] = {request, reply}; // a database: both in one transaction
        return reply;
    }
};

void pay_with_retry(Wallet& w, int amount, const string& key) {
    for (int attempt = 1; attempt <= 2; attempt++) {
        string reply = w.pay(amount, key);
        if (attempt == 1) reply = "timeout";             // the work is done, the reply is lost
        std::cout << "  attempt " << attempt << ": " << reply << "\n";
    }
}

int main() {
    std::cout << "no key\n";
    Wallet a{1000};
    pay_with_retry(a, 300, "");
    std::cout << "  balance " << a.balance << "\n";

    std::cout << "key k1\n";
    Wallet b{1000};
    pay_with_retry(b, 300, "k1");
    std::cout << "  other amount: " << b.pay(500, "k1") << "\n";
    std::cout << "  new key k2: " << b.pay(300, "k2") << "\n";
    std::cout << "  balance " << b.balance << "\n";
}
```

```go
package main

import "fmt"

type saved struct{ request, reply string }

type Wallet struct {
	balance int
	saved   map[string]saved
}

func (w *Wallet) Pay(amount int, key string) string { // an empty key means: no key
	request := fmt.Sprintf("pay %d", amount)
	if old, ok := w.saved[key]; ok {
		if old.request != request {
			return "422 key was used for another request"
		}
		return old.reply + " (saved reply)"
	}
	w.balance -= amount
	reply := fmt.Sprintf("200 paid %d", amount)
	if key != "" {
		w.saved[key] = saved{request, reply} // a database does both in one transaction
	}
	return reply
}

func payWithRetry(w *Wallet, amount int, key string) {
	for attempt := 1; attempt <= 2; attempt++ {
		reply := w.Pay(amount, key)
		if attempt == 1 {
			reply = "timeout" // the work is done, the reply is lost
		}
		fmt.Printf("  attempt %d: %s\n", attempt, reply)
	}
}

func main() {
	fmt.Println("no key")
	w := &Wallet{1000, map[string]saved{}}
	payWithRetry(w, 300, "")
	fmt.Println("  balance", w.balance)

	fmt.Println("key k1")
	w = &Wallet{1000, map[string]saved{}}
	payWithRetry(w, 300, "k1")
	fmt.Println("  other amount:", w.Pay(500, "k1"))
	fmt.Println("  new key k2:", w.Pay(300, "k2"))
	fmt.Println("  balance", w.balance)
}
```

```js
class Wallet {
  constructor(balance) { this.balance = balance; this.saved = new Map(); } // key -> request, reply

  pay(amount, key) {
    const request = `pay ${amount}`;
    const old = this.saved.get(key);
    if (old) {
      if (old.request !== request) return '422 key was used for another request';
      return `${old.reply} (saved reply)`;
    }
    this.balance -= amount;
    const reply = `200 paid ${amount}`;
    if (key) this.saved.set(key, { request, reply }); // a database does both in one transaction
    return reply;
  }
}

function payWithRetry(wallet, amount, key) {
  for (const attempt of [1, 2]) {
    let reply = wallet.pay(amount, key);
    if (attempt === 1) reply = 'timeout';             // the work is done, the reply is lost
    console.log(`  attempt ${attempt}: ${reply}`);
  }
}

console.log('no key');
let w = new Wallet(1000);
payWithRetry(w, 300);
console.log('  balance', w.balance);

console.log('key k1');
w = new Wallet(1000);
payWithRetry(w, 300, 'k1');
console.log('  other amount:', w.pay(500, 'k1'));
console.log('  new key k2:', w.pay(300, 'k2'));
console.log('  balance', w.balance);
```

```output
no key
  attempt 1: timeout
  attempt 2: 200 paid 300
  balance 400
key k1
  attempt 1: timeout
  attempt 2: 200 paid 300 (saved reply)
  other amount: 422 key was used for another request
  new key k2: 200 paid 300
  balance 400
```

Both balances are 400, but for different reasons. Without a key, one intended payment ran twice. With keys, the client asked for two payments, `k1` and `k2`, and got exactly two.

**What differs between the languages.** The check and the insert are two steps here, so parallel requests would break all five versions. Inside one process, Java has `ConcurrentHashMap.putIfAbsent` and Go has `sync.Map.LoadOrStore`, which do both in one step. Store a "running" mark first, because the reply does not exist yet. In Node, no other code runs between the two lines, but one `await` between them opens the gap. With several servers, only a shared store with a unique constraint helps.

## What goes wrong
- **A new key for every attempt.** The key is created inside the retry loop, so the server sees different actions. Fix: create it when the user confirms, and store it before sending.
- **The key is a hash of the content.** Two real purchases of the same coffee get the same key, and the second is swallowed. Fix: one random key per intention.
- **Key and work are saved separately.** The server crashes between them. The money moved, but the key is unknown, so the retry pays again. Fix: put both in one database [[transaction]].
- **Keys die too early.** Keys live 1 hour, but a phone retries after a night without network. Fix: keep keys longer than the longest retry period.
- **A temporary error is saved.** The client then gets the same 503 for a day. Fix: save only final results, and document the rule.

| Choose | When |
|---|---|
| Final state (PUT, "set to") | The client knows the whole new value |
| Unique business ID | One exists already, such as an invoice number |
| Idempotency key | Payments, orders, messages: each call creates something |
| Version check | Two *different* writers may collide, see [[optimistic-locking]] |

## One level deeper
**Real rules differ.** Stripe accepts keys of up to 255 characters. Its API v1 saves the first result once execution has begun, including a 500, and may remove a key when it is at least 24 hours old. The header `Idempotency-Key` is still an IETF draft in December 2026. The draft suggests 400 for a missing key, 409 while the first request is still running, and 422 for a key with a different request.

**When do you commit the key?** There are two designs. If the key and the work share one transaction, a second request with the same key waits at the unique constraint until the first one commits, and then finds the saved reply. After a crash, both are rolled back and a retry starts clean. If you commit the key first with the state "started", a second request sees it at once and gets 409. But after a crash the row stays in "started", so you need a time limit and a job that repairs it.

**A transaction ends at your database.** It cannot include a call to a card provider or an email service. So here you need the second design: commit "started", call the provider with a key of your own, then save the result. After a crash, a job finds rows in "started" and asks the provider what happened. If the other side offers neither a key nor a way to ask, you must choose between "maybe twice" and "maybe never".

**Idempotent does not mean safe in any order.** A client sets the address to A, then to B. A delayed copy of the first PUT arrives last, and the address is A again. Each request was idempotent, yet the result is wrong. A version check with `If-Match` rejects the late one.

**This is the honest form of [[exactly-once]].** The network can offer "at most once" or "at least once". Deliver at least once with [[retry-backoff]], let the receiver ignore repeats, and the *effect* happens once.

## Check yourself
? Is "delete the newest message" idempotent?
! No. Each call deletes another message, because "newest" points to a new one afterwards. "Delete message 58" is idempotent.

? Why must the client create the key, and not the server?
! The problem is a lost reply. If the server created the key, it would be lost with the reply. Only the client knows that attempt 2 is the same intention as attempt 1.

? Two copies with the same key arrive at the same millisecond on two servers. What stops the double payment?
! The unique constraint in the shared database. Both try to insert the key, one succeeds and does the work. The other waits or fails, and then returns 409 or the saved reply.

? A few customers were charged twice, always during provider timeouts, although every request had a key. Where do you look?
! First at the client: is the key created again for each retry? Then at the call to the provider: does the server send a stable key there as well? Last at a crash between the charge and saving the result. In the first two cases your key table looks correct. In the third, look for rows that stayed in "started".
