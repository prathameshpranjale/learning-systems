short: A webhook is an HTTP request that another company's server sends to yours when something happened, so you need not ask again and again. It can arrive twice, late or in the wrong order.
lessons: api-design/14, api-design/4, api-design/19
---
## In plain words
You wait for a parcel. You can walk to the post office every hour and ask. Or you leave your address, and somebody rings the bell when the parcel is there. The second way is better, but the bell has its own problems. You may be out when it rings. It may ring twice. And anybody can ring it and claim to be from the post office.

A **webhook** is this bell between two servers. You register a URL with a provider. When an event happens, such as "payment received", the provider sends a POST request with the details to your URL.

## Why it exists
Many results come later: a bank confirms a payment after minutes, a parcel is delivered after days. Without webhooks your server must **poll**, which means asking at fixed times.

Take 10,000 open payments and one question per minute for each. That is 14.4 million requests per day, and nearly all answers say "nothing new". Still, you learn about a payment up to a minute late.

With a webhook the provider sends one request per event, at the right moment. The roles are turned round: the provider is the client, and you run the server. So you must be reachable, fast, and careful about who is calling.

## How it works
A webhook is an ordinary [[http-request]]:

```
POST /hooks/shipping HTTP/1.1
Host: shop.example
Content-Type: application/json
Content-Length: 40
X-Signature: t=1800000000,v1=380a620b36...

{"id":"evt_7","type":"parcel.delivered"}
```

### The path of one event
```seq
Provider -> Your endpoint: POST evt_7
Your endpoint -> Your database: save evt_7, if its ID is new
Your endpoint --> Provider: 200
note: The request is over. A worker does the real work later.
Your worker -> Your database: take evt_7, update the order
```

1. Read the raw body and check the signature. If it is wrong, answer 400 and stop.
2. Save the event. A unique constraint on the event ID refuses a second copy.
3. Answer 200 at once. Many providers wait only a few seconds. GitHub allows 10.
4. A worker handles the saved event.

### Why events arrive twice
The provider sees only the answer. If your 200 is lost on the way, it cannot know that you saved the event. So it tries again. Every provider with retries works like this: delivery is **at least once**. See [[exactly-once]]. The receiver must have [[idempotency]]: the second copy changes nothing.

### The signature
Your URL is public, so the provider must prove who it is. Both sides know a secret. The provider calculates an **HMAC**: a short check value made from the secret and the message with a hash function such as SHA-256. In this example, as at Stripe, the message is the time, a dot, and the exact bytes of the body. Providers differ: GitHub signs only the body.

You calculate the same value and compare. Without the secret nobody can produce it, and one changed byte gives a different value. An HMAC is not a [[digital-signature]] in the strict sense, because both sides hold the same secret.

## Worked example
**The check value.** The secret is `whsec_demo`, and the body is the one shown above, 40 bytes.

| Signed text | HMAC-SHA-256 starts with |
|---|---|
| `1800000000.` + body | `380a620b36` |
| `1800000000.` + body + one space | `5f4af2c891` |
| `1800000300.` + body | `b80018f88a` |

One space more, and nothing matches. An attacker who changes only the time also fails.

**The deliveries.** The first wait is 60 seconds, counted from the start of the failed try. Order 42 becomes "packed" (version 1) and five seconds later "sent" (version 2).

| Second | Delivery | Your server | The provider sees |
|---|---|---|---|
| 0 | evt_1, version 1 | is restarting | 503, try again at 60 |
| 5 | evt_2, version 2 | saves "sent" | timeout: the 200 was lost, try again at 65 |
| 60 | evt_1, version 1 | older than version 2, ignored | 200 |
| 65 | evt_2, version 2 | known ID, ignored | 200 |

Two events needed four deliveries. They arrived in the wrong order, and one came twice. The final state is still right. A receiver that checks only the ID would write "packed" at second 60, ignore the copy at second 65, and stay wrong for ever. The version check prevents this. The ID check protects work that has no version, such as sending a mail.

## In code
A simulation of the table above, with a simulated clock and no network. The sender keeps a list of due deliveries. The receiver checks the ID first and the version second.

```python
import heapq

seen, order = set(), {"status": "new", "version": 0}

def receive(event):
    """In a real system the ID and the change are saved in one transaction."""
    event_id, version, status = event
    if event_id in seen:
        return "duplicate, ignored"
    seen.add(event_id)
    if version <= order["version"]:
        return "older version, ignored"
    order.update(status=status, version=version)
    return "applied " + status

def deliver(now, event):
    """Returns the HTTP status that the provider sees. 0 means timeout."""
    if now < 3:
        print(f"{now:2}s {event[0]}: receiver is down")
        return 503
    print(f"{now:2}s {event[0]}: {receive(event)}")
    return 0 if now == 5 else 200               # at second 5 the answer gets lost

due = [(0, 1, ("evt_1", 1, "packed")), (5, 1, ("evt_2", 2, "sent"))]
WAIT = [60, 300, 1800]                          # seconds before try 2, 3, 4
deliveries = 0
while due:
    now, attempt, event = heapq.heappop(due)
    deliveries += 1
    status = deliver(now, event)
    if not 200 <= status < 300 and attempt <= len(WAIT):
        heapq.heappush(due, (now + WAIT[attempt - 1], attempt + 1, event))
print("order:", order["status"])
print("events: 2, deliveries:", deliveries)
```

```java
import java.util.*;

public class Main {
    record Event(String id, int version, String status) {}
    record Delivery(int at, int attempt, Event event) {}

    static final Set<String> seen = new HashSet<>();
    static String orderStatus = "new";
    static int orderVersion = 0;

    /** In a real system the ID and the change are saved in one transaction. */
    static String receive(Event e) {
        if (!seen.add(e.id())) return "duplicate, ignored";
        if (e.version() <= orderVersion) return "older version, ignored";
        orderVersion = e.version();
        orderStatus = e.status();
        return "applied " + orderStatus;
    }

    /** Returns the HTTP status that the provider sees. 0 means timeout. */
    static int deliver(int now, Event e) {
        boolean down = now < 3;
        System.out.printf("%2ds %s: %s%n", now, e.id(), down ? "receiver is down" : receive(e));
        if (down) return 503;
        return now == 5 ? 0 : 200;                      // at second 5 the answer gets lost
    }

    public static void main(String[] args) {
        int[] wait = {60, 300, 1800};                   // seconds before try 2, 3, 4
        var due = new PriorityQueue<Delivery>(Comparator.comparingInt(Delivery::at));
        due.add(new Delivery(0, 1, new Event("evt_1", 1, "packed")));
        due.add(new Delivery(5, 1, new Event("evt_2", 2, "sent")));
        int deliveries = 0;
        while (!due.isEmpty()) {
            Delivery d = due.poll();
            deliveries++;
            int status = deliver(d.at(), d.event());
            boolean ok = status >= 200 && status < 300;
            if (!ok && d.attempt() <= wait.length)
                due.add(new Delivery(d.at() + wait[d.attempt() - 1], d.attempt() + 1, d.event()));
        }
        System.out.println("order: " + orderStatus);
        System.out.println("events: 2, deliveries: " + deliveries);
    }
}
```

```cpp
#include <array>
#include <iomanip>
#include <iostream>
#include <map>
#include <set>
#include <string>

struct Event { std::string id; int version; std::string status; };
struct Delivery { size_t attempt; Event event; };

std::set<std::string> seen;
Event order{"order_42", 0, "new"};

// In a real system the ID and the change are saved in one transaction.
std::string receive(const Event& e) {
    if (!seen.insert(e.id).second) return "duplicate, ignored";
    if (e.version <= order.version) return "older version, ignored";
    order.version = e.version;
    order.status = e.status;
    return "applied " + e.status;
}

// Returns the HTTP status that the provider sees. 0 means timeout.
int deliver(int now, const Event& e) {
    bool down = now < 3;
    std::cout << std::setw(2) << now << "s " << e.id << ": "
              << (down ? "receiver is down" : receive(e)) << "\n";
    if (down) return 503;
    return now == 5 ? 0 : 200;                          // at second 5 the answer gets lost
}

int main() {
    constexpr std::array wait{60, 300, 1800};           // seconds before try 2, 3, 4
    std::multimap<int, Delivery> due{                   // sorted by the time of delivery
        {0, {1, {"evt_1", 1, "packed"}}}, {5, {1, {"evt_2", 2, "sent"}}}};
    int deliveries = 0;
    while (!due.empty()) {
        auto [now, d] = *due.begin();                   // a copy, because the entry is removed
        due.erase(due.begin());
        ++deliveries;
        int status = deliver(now, d.event);
        bool ok = status >= 200 && status < 300;
        if (!ok && d.attempt <= wait.size())
            due.insert({now + wait[d.attempt - 1], {d.attempt + 1, d.event}});
    }
    std::cout << "order: " << order.status << "\n";
    std::cout << "events: 2, deliveries: " << deliveries << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
)

type Event struct {
	id, status string
	version    int
}
type Delivery struct {
	at, attempt int
	event       Event
}

var seen = map[string]bool{}
var order = Event{"order_42", "new", 0}

// In a real system the ID and the change are saved in one transaction.
func receive(e Event) string {
	if seen[e.id] {
		return "duplicate, ignored"
	}
	seen[e.id] = true
	if e.version <= order.version {
		return "older version, ignored"
	}
	order.version, order.status = e.version, e.status
	return "applied " + e.status
}

// Returns the HTTP status that the provider sees. 0 means timeout.
func deliver(now int, e Event) int {
	if now < 3 {
		fmt.Printf("%2ds %s: receiver is down\n", now, e.id)
		return 503
	}
	fmt.Printf("%2ds %s: %s\n", now, e.id, receive(e))
	if now == 5 {
		return 0 // at second 5 the answer gets lost
	}
	return 200
}

func main() {
	wait := []int{60, 300, 1800} // seconds before try 2, 3, 4
	due := []Delivery{{0, 1, Event{"evt_1", "packed", 1}}, {5, 1, Event{"evt_2", "sent", 2}}}
	deliveries := 0
	for ; len(due) > 0; deliveries++ {
		slices.SortFunc(due, func(a, b Delivery) int { return a.at - b.at })
		d := due[0]
		due = due[1:]
		status := deliver(d.at, d.event)
		if (status < 200 || status > 299) && d.attempt <= len(wait) {
			due = append(due, Delivery{d.at + wait[d.attempt-1], d.attempt + 1, d.event})
		}
	}
	fmt.Println("order:", order.status)
	fmt.Println("events: 2, deliveries:", deliveries)
}
```

```js
const seen = new Set();
const order = { status: 'new', version: 0 };

// In a real system the ID and the change are saved in one transaction.
function receive({ id, version, status }) {
  if (seen.has(id)) return 'duplicate, ignored';
  seen.add(id);
  if (version <= order.version) return 'older version, ignored';
  Object.assign(order, { status, version });
  return 'applied ' + status;
}

// Returns the HTTP status that the provider sees. 0 means timeout.
function deliver(now, event) {
  const down = now < 3;
  const result = down ? 'receiver is down' : receive(event);
  console.log(`${String(now).padStart(2)}s ${event.id}: ${result}`);
  if (down) return 503;
  return now === 5 ? 0 : 200;            // at second 5 the answer gets lost
}

const WAIT = [60, 300, 1800];            // seconds before try 2, 3, 4
const due = [
  { at: 0, attempt: 1, event: { id: 'evt_1', version: 1, status: 'packed' } },
  { at: 5, attempt: 1, event: { id: 'evt_2', version: 2, status: 'sent' } },
];
let deliveries = 0;
while (due.length) {
  due.sort((a, b) => a.at - b.at);
  const { at, attempt, event } = due.shift();
  deliveries++;
  const status = deliver(at, event);
  const ok = status >= 200 && status < 300;
  if (!ok && attempt <= WAIT.length) {
    due.push({ at: at + WAIT[attempt - 1], attempt: attempt + 1, event });
  }
}
console.log('order:', order.status);
console.log('events: 2, deliveries:', deliveries);
```

```output
 0s evt_1: receiver is down
 5s evt_2: applied sent
60s evt_1: older version, ignored
65s evt_2: duplicate, ignored
order: sent
events: 2, deliveries: 4
```

**What differs between the languages.** The check of the ID must be one step. `seen.add` in Java and `insert` in C++ say whether the value was new. The other versions look first and then add. All five are safe here only because one thread runs; with several servers, the unique constraint in the database does this job. For the signature, compare in constant time. A normal comparison stops at the first wrong byte, so its duration tells an attacker how much was right. Use `hmac.compare_digest` in Python, `MessageDigest.isEqual` in Java, `hmac.Equal` in Go, `crypto.timingSafeEqual` in Node. C++ needs a library such as OpenSSL.

## What goes wrong
- **The signature never matches.** The framework parsed the JSON, and your code wrote it as text again. Spaces or the key order changed. Take the raw bytes of the body before any parsing.
- **Slow work inside the request.** The provider gives up and sends again, so the load grows while you are slow. Save, answer, work later.
- **An ID is marked as seen, then the work fails.** The next copy is ignored as a duplicate, and the event is lost. Save the ID and the change in one [[transaction]], or save the whole event and let a worker repeat it.
- **Lost events are never noticed.** Your server was down longer than the provider retries. Compare your data with the provider's API, for example every night, and fetch what is missing.

| Choose | When |
|---|---|
| Webhook | Server to server, events are rare, the receiver has a public address |
| Polling | No public address, or a delay of minutes is fine |
| [[websocket-sse]] | The receiver is a browser or an app |
| [[message-queue]] | Both sides belong to the same company |

## One level deeper
**Providers differ, so read the rules.** Stripe retries for up to three days in live mode, with growing waits. See [[retry-backoff]]. GitHub does not retry a failed delivery by itself. You must ask for it again.

**The time in the signature stops old copies.** An attacker who recorded a valid request could send it again next week. The receiver refuses a time that is more than a few minutes away. Stripe's libraries use 5 minutes. A new attempt gets a new time and a new signature, so honest retries still pass. A copy within these minutes is stopped by the event ID. If the provider signs no time, the stored ID is the only protection.

**Order needs a version, not a clock.** Two events can carry the same second. Compare a version number of the object if the provider sends one. If not, use the event only as a hint: fetch the current object from the API and save that.

**The sender has the harder job.** It must not lose an event when it crashes after saving the order, so it writes both in one transaction. See [[outbox]]. One dead receiver must not block the others, so each address needs its own limit. And the address comes from a customer. It could point into the sender's internal network, an attack called **SSRF**. The sender must refuse private addresses.

## Check yourself
? What is the difference between polling and a webhook?
! With polling your server asks at fixed times, and most answers are empty. With a webhook the provider calls your server when the event happens. In return you must be reachable and must check who is calling.

? Why can the same event arrive twice although you answered 200?
! The answer can be lost or come too late. The provider then cannot tell "saved" from "not received", and it sends the event again.

? Why is HTTPS alone not enough to trust the sender?
! HTTPS proves to the caller that it reached your server, and it hides the content. It does not prove who the caller is. Anybody can open an HTTPS connection to your public URL. The signature proves it.

? Your tests pass, but in production every signature is wrong. The secret is correct. What do you check?
! Whether the code signs the raw bytes. A proxy or the framework may change the body, or the code may parse the JSON and write it again. If only the time check fails, look at the clock of your server.

? An order jumps from "sent" back to "packed" once a week. Why, and how do you fix it?
! An older event arrived after a newer one, usually after a retry. Compare the version with the saved one and ignore smaller ones, or fetch the current state from the provider's API.
