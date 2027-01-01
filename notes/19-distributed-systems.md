# Distributed Systems From the Inside
> What each part does step by step, and what happens when it crashes, pauses or is cut off.
@@lesson Partial failure: why distributed is hard
On one machine, a function call has two results: it returns, or the whole program dies with it. Across a network there is a third: **you do not know**. Most of this topic exists because of that third result.

## The unknown outcome
App calls Payments and waits one second. Nothing comes back. Four different things may have happened:

```seq
App -> Payments: charge 500
note: 1. The request was lost: nothing was charged
Payments --> App: OK
note: 2. The reply was lost: the card was charged
note: 3. Payments is slow: it will charge in 3 seconds
note: 4. Payments crashed in the middle: half done
```

From App's side all four look exactly the same: silence. A longer timeout does not tell them apart. It only makes the wait longer. So a timeout means **"unknown"**, never "failed".

There are only three honest reactions to "unknown":

| Reaction | Needs | Risk if you skip that |
|---|---|---|
| Send it again | The receiver recognises a repeat by an **idempotency key**, one ID that all tries of the same action carry | Charged twice |
| Ask "what happened to request k7?" | The receiver stores results by key | You ask, and nobody knows |
| Give up and tell the user "checking" | A job that settles it later | The state stays open for ever |

## Partial failure
A single computer mostly fails as a whole. In a distributed system, one part fails while the rest continues. With many machines this is normal, not rare.

```
Assume one server fails about once in 3 years = 1,095 days
1,095 servers  -> about 1 failure per day
```

So "what if it dies?" is not a special question. Somewhere in your drawing it is happening today.

## Slow, dead or cut off
| State | What others see | Why it is nasty |
|---|---|---|
| **Crashed** | Connection refused, or silence | The easy case: it stops doing harm |
| **Slow** | Late answers | Callers wait and use up their threads |
| **Paused** | Silence, then it continues as if nothing happened | It may still think it is the leader |
| **Cut off** (partition) | Silence, but it is alive and serves others | Two sides may both act |
| **Gray failure** | Some checks pass, real requests fail | Automatic failover does not start |

A **gray failure** is a part that is broken for some observers and healthy for others. A disk that answers but takes two seconds, a network card that drops 1% of packets, or a server whose `/health` page works while its database pool is stuck.

```graph
node Health checker 0 0
node Server 1 0 bad
node Users 0 1 user
node Dashboard 2 0
Health checker -> Server: ping: OK
Users -> Server: 1 of 20 fails
Dashboard -> Server: average: fine
```

The checker, the dashboard and the users look at the same server and disagree. So measure from the caller's side too: "what share of **my** calls to this server fail?"

## A process can stop for seconds
Your code reads line by line, but the machine may freeze between any two lines:

- **Garbage collection** (GC) frees memory that the program no longer uses. For this, Java or Go may stop all threads. Modern collectors usually need a few ms or less, but a full collection on a large, nearly full heap can take seconds.
- **The virtual machine** is paused while the cloud moves it or takes a snapshot.
- **Memory pages** must be read back from swap.
- **CPU limits.** A container that used its share waits for the next period.
- A laptop lid closes, or someone presses Ctrl+Z.

An example: a worker holds a **lease**, a lock that ends by itself after a fixed time, here after 10 seconds. It checks the lease and then writes. This code looks safe and is not:

```python
if lease.valid_until > time.monotonic():   # still mine
    # <- the process may stop here for 20 seconds
    storage.write(data)                    # not mine any more
```

```timeline
unit s
Worker A: 0-5 holds lease; 5-25! paused; 25-28! writes old data
Lease: 0-10 of A; 10-28 of B
Worker B: 10-25 does the work; 25-28 still working
```

At second 5, A checks its lease, and it is still valid. Then A stops for 20 seconds without noticing it. The lease ends at 10, and B takes over. At 25, A goes on with the very next line and writes old data over the work of B.

Checking the clock again does not help, because the pause can come after the check. The **receiver** must refuse the old writer. The lesson on locks shows how, with a fencing token.

How the languages differ:

| | Pause risk | Timeout trap |
|---|---|---|
| Python | The garbage collector for cycles, and one long C call that keeps the GIL (the lock that lets only one thread run Python code) | `requests` has **no** default timeout |
| Java | GC pauses; check them in the GC log | `HttpClient` waits for ever unless you set `timeout` on the request |
| Go | Very short GC pauses, but no timeout in `http.DefaultClient` | Set `Client.Timeout` or a context |
| C and C++ | No GC, but paging, VM pauses and lock waits remain | A blocking `recv` waits for ever without `SO_RCVTIMEO` or `poll` |

## The fallacies
Around 1994, Peter Deutsch and colleagues at Sun listed things that programmers wrongly believe. Each has a daily form:

| Belief | What really happens |
|---|---|
| The network is reliable | Packets are lost, switches restart, cables are cut |
| Latency is zero | A loop with 200 remote calls of 1 ms takes 200 ms |
| Bandwidth is infinite | One large JSON answer fills the link for all |
| The network is secure | Internal traffic needs encryption and identity too |
| Topology does not change | Containers get new addresses every deploy |
| There is one administrator | The firewall belongs to another team |
| Transport cost is zero | Serialising costs CPU, and traffic between zones costs money |
| The network is homogeneous | Old clients, new clients, other time zones |

## What this changes in a design
Go through your drawing and give each arrow four answers: its **timeout**, whether it may be **repeated**, what happens on **unknown**, and who **repairs** it later. That list is the difference between a drawing and a design.

> Likely next question: "TCP is reliable, so why can the call be lost?" TCP repeats lost packets inside one connection. It cannot say whether the other **application** handled the bytes. If the connection breaks after sending, you are back at "unknown".

```real
Where: A clinic app books appointments through a partner's API. The partner is usually fast, but sometimes answers after 40 seconds. The app has a 10 second timeout and a "Try again" button.
Problem: The app treated the timeout as a failure and showed "Booking failed". The partner had booked. Patients tried again and held two slots, while others found no free time.
Fix: Save the booking as `UNKNOWN` with its own ID, show "We are checking", and let a job ask the partner for that ID until there is a clear answer. A retry sends the same ID.
Problem: One of eight app servers had a faulty network card and lost some packets. Its health page is tiny and passed every time, so the balancer kept sending it traffic, and 1 request in 20 on that server hung.
Fix: Compare servers with each other: error rate and p99 per server, measured by the caller. Take out the one that differs from its group, and set a limit so that never more than a few are removed at once.
Story: On 30 June 2021, a faulty network link hit one availability zone used by Slack. Servers inside the zone saw everything as healthy, servers outside saw it as down. Slack then built a way to drain a whole zone within 5 minutes, in steps as small as 1%, started by a person instead of guessed by software. | https://slack.engineering/slacks-migration-to-a-cellular-architecture/
```

@@lesson One request, every millisecond, and the slow tail
"What happens between the tap and the answer?" Here each step gets a time. The numbers are a **worked example**: a user with a 40 ms round trip to the data centre (RTT, the time there and back), and a product page.

## The first request
| Step | What happens | Time |
|---|---|---|
| DNS | The resolver has the name in its cache | 20 ms |
| TCP | SYN, SYN-ACK: one round trip | 40 ms |
| TLS 1.3 | Keys and certificate: one round trip | 40 ms |
| Request and reply | Half a round trip each way | 40 ms |
| Inside the data centre | See the next table | 12 ms |
| **Total** | | **152 ms** |

A second request on the same open connection needs only the last two: **52 ms**. Two thirds of the first request was preparation. That is why connections are kept open, and why a CDN near the user helps even for pages it cannot cache: it shortens the two handshakes.

```timeline
unit ms
First request: 0-20 DNS; 20-60 TCP; 60-100 TLS; 100-152 request + server
Later request: 0-52 request + server
```

## Inside the data centre
| Step | What happens | ms |
|---|---|---|
| Load balancer in | Ends TLS, picks a server, uses an open connection | 0.5 |
| Queue | Waits for a free worker thread | 0.5 |
| App | Parses, checks the token | 1.0 |
| Cache | One round trip to Redis: a miss | 0.5 |
| Pool | Waits for a free database connection | 0.5 |
| Database | Parses, reads the index and two pages, one from disk | 6.5 |
| Cache | Saves the value | 0.5 |
| App | Builds the JSON | 1.5 |
| Load balancer out | Sends the reply | 0.5 |
| **Total** | | **12.0** |

```seq
Client -> Balancer: GET /products/9
Balancer -> App: forward, open connection
App -> Redis: GET product:9
Redis --> App: miss
App -> Postgres: SELECT (from the pool)
Postgres --> App: 1 row
App -> Redis: SET, TTL 60 s
App --> Client: 200 (through the balancer)
```

On a cache **hit**, the steps pool, database and save fall away (7.5 ms), and 4.5 ms remain.

On a **bad** day the same table explains the trouble, because two lines have no upper limit: the thread queue and the pool. The **pool** is the fixed set of open database connections that all requests share. When the database needs 65 ms instead of 6.5, each request keeps its connection ten times longer. So the pool runs empty, and the next requests wait **in front of** the database. The database graph looks calm, and users wait two seconds. Always measure the pool wait as its own number.

## Failure at each step
| Step | If it fails | The user sees | Defence |
|---|---|---|---|
| DNS | Resolver silent | Seconds of waiting | Second resolver, sensible TTL |
| TCP | SYN lost | About 1 s extra, the first retry of SYN | Nothing to do per request; use open connections |
| Balancer | It dies | Broken connection | A pair with a shared address |
| App | Crash in the middle | 502 | Retry a GET on another server; never blindly a POST |
| Cache | Down | Slower page | Timeout of a few ms, then the database, with a limit |
| Database | Primary dies | Errors until failover | Next lessons |
| Reply | Lost on the way | Timeout, although all was done | Idempotency key |

## The tail
**p99 = 1 s** means 1 request in 100 needs a second or more. One user rarely meets it. But a page that asks 100 servers and waits for all meets it often:

```
P(one call is fast)          = 0.99
P(all 100 calls are fast)    = 0.99^100 = 0.366
P(the page is slow)          = 1 - 0.366 = 63.4%
```

To keep 99% of pages fast with 100 calls, each call must be fast in 0.99^(1/100) = 99.99% of cases. So you need a good **p99.99** of the part to get a good p99 of the whole.

A simulation shows it, together with one cure. Each piece of data lies on two servers (**replicas**). If the first one has not answered after 16 ms, we ask the second one too and take the answer that comes first:

```python
import random

def call():                       # 99% take 5 to 15 ms, 1% take 1000 ms
    return 1000.0 if random.random() < 0.01 else random.uniform(5, 15)

def hedged(after=16):             # no answer after 16 ms? ask a second replica too
    first = call()
    return first if first <= after else min(first, after + call())

def page(one, fanout, n=20000):   # the page waits for its slowest call
    t = sorted(max(one() for _ in range(fanout)) for _ in range(n))
    slow = sum(x >= 1000 for x in t) / n
    return f"slow pages {slow:6.1%}   p50 {t[n//2]:4.0f} ms   p95 {t[int(n*.95)]:4.0f} ms"
```

Its output with a fixed seed (p50 is the value in the middle, and 95% of the pages are faster than p95):

```
  1 calls         slow pages   1.0%   p50   10 ms   p95   15 ms
 10 calls         slow pages   9.6%   p50   14 ms   p95 1000 ms
100 calls         slow pages  63.4%   p50 1000 ms   p95 1000 ms
100 calls, hedged  slow pages   1.1%   p50   24 ms   p95   31 ms
```

With 100 calls, 63.4% of the pages are slow, as calculated. With the cure, it is 1.1%.

## Hedged requests
This cure is called a **hedged request**: a second copy, sent to another replica only when the first is late. The first answer wins, and the other is cancelled. Here about 1% more calls removed almost all slow pages.

```timeline
unit ms
Replica 1: 0-60! busy with something else
Replica 2: 16-26 answers
Page: 0-26 done at 26 ms
```

Google reported a benchmark that read 1,000 keys from 100 servers. A hedge after 10 ms cut the p99.9 from 1,800 ms to 74 ms with 2% more requests.

The rules that keep it safe:

- Only for reads or idempotent calls.
- Wait until about the p95 before the second copy, so the extra load stays near 5% at most.
- Set a budget, and stop hedging when the whole service is slow. Then the second copy only adds load.
- It helps when replicas are slow **independently**, as in this simulation. It does nothing if all wait for the same lock.

Other cures: ask fewer servers, answer without the slowest 1% ("results may be incomplete"), and keep long jobs away from short ones.

## Deadline propagation
A **deadline** is the moment after which nobody needs the answer. Suppose the user waits at most 200 ms, and the first call has used 120. Then the next call may use only 80. So pass on the time that is left, not a new full timeout at each hop. Measure with a **monotonic** clock, one that only goes forward:

```python
import time

class Deadline:
    def __init__(self, budget_s): self.end = time.monotonic() + budget_s   # not time.time()
    def left(self): return max(0.0, self.end - time.monotonic())

d = Deadline(0.200)
time.sleep(0.120)                       # first call
print(f"left for the next call: {d.left()*1000:.0f} ms")    # about 80
```

```java
import java.time.Duration;

final class Deadline {
    private final long end;
    Deadline(Duration budget) { end = System.nanoTime() + budget.toNanos(); }  // not currentTimeMillis
    Duration left() { return Duration.ofNanos(Math.max(0, end - System.nanoTime())); }
}
// HttpRequest.newBuilder(uri).timeout(deadline.left()).build();   a Duration of 0 is rejected: check first
```

```cpp
#include <chrono>
using Clock = std::chrono::steady_clock;          // never goes back; system_clock can
struct Deadline {
    Clock::time_point end;
    explicit Deadline(std::chrono::milliseconds budget) : end(Clock::now() + budget) {}
    std::chrono::milliseconds left() const {
        auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(end - Clock::now());
        return ms.count() > 0 ? ms : std::chrono::milliseconds(0);
    }
};
```

```go
package main

import (
	"context"
	"fmt"
	"time"
)

func callDB(ctx context.Context) error {
	select {
	case <-time.After(300 * time.Millisecond): // the slow query
		return nil
	case <-ctx.Done(): // the budget of the whole request is used up
		return ctx.Err()
	}
}

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	fmt.Println(callDB(ctx)) // context deadline exceeded
}
```

Go passes the context through all calls, and gRPC sends the remaining time to the next service. In the other languages you add a header such as `X-Budget-Ms` yourself. Send the time **left**, not a clock time, because two servers do not agree on the clock.

A server that takes a request from its queue first checks the deadline. If it has passed, it drops the request. This one check prevents much of the damage in the lesson on overload.

> Averages hide this whole lesson. And percentiles cannot be averaged: the p99 of ten servers is not the mean of ten p99 values. Collect histograms (how many requests fell into each range of time) and add up their buckets.

```real
Where: The home page of a delivery app asks 30 small services: address, offers, last orders, map, ratings. The page is ready when the last one answers.
Problem: Every team reports a p99 of 200 ms and is happy. The page is slower than that for one user in four, because 1 - 0.99^30 is 26%.
Fix: Split the page into "must have" (address, shops) and "nice to have" (offers, ratings). The second group gets 150 ms, and what is not there by then is left out. Combine calls that always happen together.
Problem: The gateway gave up after 2 s, but services behind it kept their own 5 s timeout. During a slow phase, most of the work was for users who had left.
Fix: Send the remaining time with each call, check it before starting expensive work, and cancel the database query when it has run out.
```

@@lesson Time and order: clocks that lie
Two servers write down 12:00:00.100 and 12:00:00.105. Which event was first? You cannot know. This lesson explains why, and what to use instead.

## A clock is a crystal
A computer counts the swings of a small quartz crystal. Each crystal is a little too fast or too slow, and temperature changes it. An error of 50 parts per million is ordinary:

```
50 / 1,000,000 x 86,400 s per day = 4.3 s per day
```

So clocks must be corrected all the time.

## NTP, worked out
**NTP** asks a time server and measures the way there and back. Four times are noted:

```seq
Client -> Server: sent at t0 = 1000 (client clock)
note: Server receives at t1 = 1018 and answers at t2 = 1020
Server --> Client: arrives at t3 = 1022 (client clock)
```

```
round trip = (t3 - t0) - (t2 - t1)       = 22 - 2          = 20 ms
offset     = ((t1 - t0) + (t2 - t3)) / 2 = (18 + (-2)) / 2 = 8 ms
```

The first line is the whole waiting time minus the 2 ms inside the server. For the second line, compare the clocks: the request seems to need 18 ms, the reply only 2. If both really need the same time, the clocks are wrong by half of the difference: (18 - 2) / 2 = 8. The client is 8 ms behind.

The formula assumes that both ways take the same time, 10 ms each. Suppose it were 16 ms there and 4 ms back. Then t1 would be 1024 and t2 1026, and the formula says 14 ms. The error is half of the difference between the two ways: (16 - 4) / 2 = 6 ms. **NTP cannot see this.**

Within one data centre you usually get well under a few ms, over the internet often tens of ms, and with a broken configuration any number.

Corrections happen in two ways:

- **Slew**: the clock runs slightly faster or slower until it is right. Harmless.
- **Step**: the clock jumps, also **backwards**. This breaks programs that subtract two times.

## Two clocks in every computer
| | Wall clock | Monotonic clock |
|---|---|---|
| Answers | What time is it? | How much time has passed? |
| Can go back | Yes | No |
| Comparable between servers | Roughly | Never: it starts at an unrelated point |
| Use for | Showing dates, log lines | Timeouts, leases, measuring |
| Python | `time.time()` | `time.monotonic()` |
| Java | `System.currentTimeMillis()` | `System.nanoTime()` |
| C++ | `std::chrono::system_clock` | `std::chrono::steady_clock` |
| Go | `time.Now()` | The same call: it holds both, and `time.Since` uses the monotonic one |

## Last write wins, and loses data
Many stores keep the version with the highest timestamp (**last write wins**, LWW). Suppose the clock of server A is 200 ms ahead:

```graph
node Asha 0.5 0 user
node Server A 0 1 store
node Server B 1 1 store
Asha -> Server A
Asha -> Server B
Server A -> Server B
start Server A: clock +200 ms
start Server B: clock is right
step At 0 ms, Asha saves "Pune" through server A. Its clock is fast, so the value gets the timestamp 200. | Asha -> Server A: Pune | Server A: clock +200 ms, *Pune at 200
step At 100 ms, she corrects it to "Mumbai" through server B. This clock is right, so the timestamp is 100. | Asha -> Server B: Mumbai | Server B: clock is right, *Mumbai at 100
step Both servers say OK. Asha believes that her correction is saved. | Server A -> Asha: OK | Server B -> Asha: OK | Asha: expects Mumbai
step Now the two servers compare their versions. | Server A -> Server B: Pune at 200 | Server B -> Server A: Mumbai at 100
step Each keeps the higher timestamp. 200 is more than 100, so the older "Pune" replaces the newer "Mumbai". | Server B: clock is right, !Pune at 200
step Asha loads the page again and sees the wrong city. | Server B -> Asha: Pune | Asha: !sees Pune
```

"Mumbai" is newer, and it is gone. There is no error and no log line. The same happens with two writes at the same time: one of them disappears.

LWW is fine when each key is written once, or when losing one of two versions does not matter (a cache, "last seen"). It is wrong for counters, carts and balances.

## Lamport clocks: order without time
In most cases you do not need the time. You need to know that a cause comes before its effect. A **Lamport clock** is one counter per node:

1. Before each event, add 1.
2. Send the counter with each message.
3. On receiving, set yours to `max(own, received) + 1`.

```seq
A -> B: A counts 1, sends 1
note: B was at 0: max(0, 1) + 1 = 2
B -> C: B counts 3, sends 3
note: C did one thing alone (1): max(1, 3) + 1 = 4
```

The numbers can only grow along a chain of messages, because each receiver takes the maximum and adds 1. So if X caused Y, X has the smaller number. **The reverse is not true**: C's own event has number 1 and A's sending also has 1, and neither knew of the other. With the node name as a second key, `(1, A) < (1, C)`, everyone gets the same total order. It is a fair rule, not the truth about time.

## Vector clocks: finding conflicts
A Lamport number cannot tell you whether two events knew of each other. For this you need more than one number. A **vector clock** keeps one counter per node. Each node raises only its own counter. On receiving, it takes the larger value at each position and then adds 1 to its own. The same story, written as [A, B, C]:

| Event | Vector |
|---|---|
| A sends to B | [1, 0, 0] |
| B receives | [1, 1, 0] |
| B sends to C | [1, 2, 0] |
| C works alone | [0, 0, 1] |
| C receives from B | [1, 2, 2] |
| A works alone | [2, 0, 0] |

Compare position by position. X came before Y if every number in X is less than or equal to the one in Y, and at least one is less. [1, 0, 0] is before [1, 2, 2]. But [2, 0, 0] and [1, 2, 2] are **concurrent**: 2 > 1 in the first place, and 0 < 2 in the second. Neither saw the other, so this is a real conflict.

```python
def relation(a, b):
    le = all(v <= b.get(n, 0) for n, v in a.items())
    ge = all(v <= a.get(n, 0) for n, v in b.items())
    return "same" if le and ge else "a before b" if le else "b before a" if ge else "concurrent"

print(relation({"A": 1}, {"A": 1, "B": 2, "C": 2}))   # a before b
print(relation({"A": 2}, {"A": 1, "B": 2, "C": 2}))   # concurrent
```

The price: one number per node that ever wrote. Stores therefore count per **replica**, not per client, and call it a **version vector**.

## Hybrid logical clocks
Lamport numbers say nothing about the hour. A **hybrid logical clock** (HLC) is a pair: the highest wall time seen so far, and a counter for ties. Here B's wall clock is 5 ms **behind** A's:

| Event | Wall clock | HLC |
|---|---|---|
| A sends | 105 | (105, 0) |
| B receives | 100 | (105, 1) |
| B sends | 100 | (105, 2) |

B's wall clock shows only 100, but B has just heard of 105. So it keeps 105 and raises the counter instead. B's events come after A's, as they should. The value stays close to real time and can be packed into 64 bits. CockroachDB and YugabyteDB use it. The rule on receiving: take the maximum of your wall clock, your last value and the received one. If your wall clock alone is the largest, the counter starts again at 0. Otherwise the new counter is one more than the highest counter seen with that time.

## TrueTime: admitting the error
Google's **TrueTime** does not return a time but an interval `[earliest, latest]` that surely contains the true time. GPS receivers and atomic clocks keep it small. The Spanner paper (2012) reports an uncertainty of about 1 to 7 ms, 4 ms most of the time, on each side.

**Commit wait** uses it:

1. Take the timestamp `s = latest`.
2. Wait until `earliest > s`. Now `s` is in the past for every clock in the world.
3. Only then make the commit visible.

```timeline
unit ms
Interval taken at real time 4: 0-8 s is the end, 8
Commit: 4-12 wait until 8 is surely over; 12-14 visible to all
```

Here the error is 4 ms on each side. At real time 4, the interval is 0 to 8, so `s` is 8. At real time 12, it is 8 to 16: now 8 is over for everybody. The wait is about 8 ms. Copying to other replicas happens meanwhile, so much of it is hidden. The gain: any transaction that starts after this one gets a higher timestamp, everywhere, without asking anybody.

## Which one to use
| Need | Use |
|---|---|
| Timeout, lease, duration | Monotonic clock of one machine |
| Order inside one conversation or account | A sequence number from one owner |
| Detect concurrent edits | Version vector |
| Order across many nodes, near real time | HLC |
| Log lines for people | Wall clock plus a trace ID |

> Likely next question: "Can I sort events from ten servers by timestamp?" For a graph, yes. For deciding who gets the last seat, no. Let one place number them.

```real
Where: A field service app works offline. Technicians edit job notes on tablets, and the server merges the changes later.
Problem: The server kept the edit with the newest device time. One tablet had its clock set to next year. For weeks, its old notes replaced everybody's corrections.
Fix: Give each note a version number from the server. The tablet sends "I changed version 7". If the server is already at 9, it shows both texts instead of choosing by time.
Problem: A job measured its own duration with the wall clock. After a time correction one run "took" minus 0.4 seconds, and the monitoring rejected the whole report.
Fix: Measure durations only with the monotonic clock. Search the code for differences of wall-clock times, and alert on the clock offset of each server.
Story: At the leap second on 1 January 2017, the clock went back for Cloudflare's DNS software. It subtracted two wall-clock times, got a negative number, and passed it to a random function that crashes on negative input. At the peak, about 0.2% of its DNS queries were affected. | https://blog.cloudflare.com/how-and-why-the-leap-second-affected-cloudflare-dns/
```

@@lesson Is it dead? Heartbeats, suspicion and gossip
A failure detector answers one question: should I still count on that node? It can never be sure, because a dead node and a very slow one look the same. So it makes one of two mistakes, and you choose which.

| Mistake | Happens when | Cost |
|---|---|---|
| Declares a live node dead | Timeout too short | A needless failover, moving data, two leaders for a moment |
| Notices a dead node late | Timeout too long | Requests fail during that time |

## Heartbeats and a fixed timeout
Each node sends "I am here" every second. If nothing arrives for a while, it counts as dead.

```timeline
unit s
Node B: 0-3.2 sends every second; 3.2-10! crashed
Monitor, limit 3 missed: 0-3 fine; 3-6 waiting; 6-10! B is dead
```

The last heartbeat came at second 3, B crashed at 3.2, and three missed ones make it dead at 6. The time to notice is therefore between (limit - 1) and limit intervals: here 2 to 3 seconds.

What a heartbeat proves is small: **the thread that sends it is alive**. If that thread is separate from the workers, a stuck process sends perfect heartbeats. Send it from the main work loop, or include "last request finished at".

Real defaults show the range of taste:

| System | Interval | Declared dead after |
|---|---|---|
| etcd 3.6 | 100 ms | Election timeout 1 s |
| Kafka 4 broker | 2 s | 9 s without a heartbeat (`broker.session.timeout.ms`) |
| PostgreSQL replication connection | | 60 s (`wal_sender_timeout`) |

etcd's documentation asks for an election timeout of at least 10 times the round trip. With 80 ms between continents, that means 800 ms or more.

## Phi accrual: how suspicious?
A fixed limit does not fit both a quiet LAN and a busy cloud. Suppose heartbeats usually come every 1,000 ms, often 100 ms earlier or later. After 1,100 ms of silence, nobody should worry. After 1,500 ms, something is wrong. The **phi accrual** detector learns the usual gap and turns the silence into a number for the suspicion:

```
phi = -log10( probability that a heartbeat still arrives later than now )
```

Phi 1 means: if you raise the alarm now, it is wrong in 1 of 10 cases. Phi 2: in 1 of 100. For our example (gaps normally distributed, mean 1,000 ms, deviation 100 ms), this gives:

| Silence so far | Chance that it is only late | Phi |
|---|---|---|
| 1,100 ms | 16% | 0.8 |
| 1,200 ms | 2.3% | 1.6 |
| 1,300 ms | 0.13% | 2.9 |
| 1,500 ms | 0.00003% | 6.5 |
| 1,560 ms | 0.000001% | 8.0 |

If the network becomes less regular, the deviation grows and the detector becomes patient by itself. One node can act at different levels: stop sending new work at phi 3, move the data at phi 8. Cassandra uses this method, with a default limit of 8 (`phi_convict_threshold`). It uses a simpler distribution than this table, so its times differ.

## Who watches? The cost of all-to-all
If each of 1,000 nodes sends a heartbeat to each other every second, that is about 1,000,000 messages a second. A central monitor needs only 1,000, but it is a single point of failure and has a single point of view. Two better ideas follow.

## Gossip
In **gossip**, each node passes its news to a few random nodes at regular intervals. They pass it on, like a rumour. Here each node tells two others per round:

```graph
node Node A 0 1 server
node Node B 1 0 server
node Node C 1 2 server
node Node D 2 0 server
node Node E 2 1 server
node Node F 2 2 server
Node A -> Node B
Node A -> Node C
Node A -> Node E
Node B -> Node D
Node B -> Node E
Node C -> Node F
Node E -> Node D
step Node A learns something new: node G has joined the cluster. | Node A: *G joined
step Round 1. A does not tell everybody. It picks two nodes at random: B and C. | Node A -> Node B: G joined | Node A -> Node C: G joined | Node B: *G joined | Node C: *G joined
step Round 2. Now three nodes pass it on. E hears it twice, which does no harm. The message to D gets lost. | Node A -> Node B: G joined | Node A -> Node E: G joined | Node B -> Node E: G joined | Node B -x Node D: G joined | Node C -> Node F: G joined | Node C -> Node A: G joined | Node E: *G joined | Node F: *G joined
step Round 3. Five nodes pass it on. Only the messages to D are drawn, because the others bring nothing new. | Node B -> Node D: G joined | Node E -> Node D: G joined | Node D: *G joined
step Everybody knows it. No node sent more than two messages per round, and the lost message did not matter. | *Node A | *Node B | *Node C | *Node D | *Node E | *Node F
```

The number of informed nodes multiplies each round, so the number of rounds grows with the **logarithm** of the cluster size. A small simulation, where each informed node tells 3 random nodes per round:

```bars
10 nodes: 3.1 rounds
100 nodes: 5.5 rounds
1,000 nodes: 8.3 rounds
10,000 nodes: 10.7 rounds
```

A thousand times more nodes need only about three and a half times as many rounds. The load per node stays the same. The price: for some seconds, nodes disagree. That is fine for "who is in the cluster and how full is it", and not for "who is the leader".

If a gossiping node **crashes**, the others know enough. If the network is **split**, each side continues with its own view and declares the other side dead. When it heals, they exchange everything again.

## SWIM: ask a friend
**SWIM** is the protocol behind HashiCorp's `memberlist`, and so behind Consul. Once per period, each node checks **one** other node:

```seq
A -> B: ping
note: No answer in time. Is B dead, or is only my line bad?
A -> C: please ping B for me
C -> B: ping
B --> C: ack
C --> A: B is alive
```

1. A pings one member B.
2. No answer: A asks some other members (say 3) to try. This removes the case where only the way from A to B is broken.
3. Still nothing: B becomes **suspected**, not dead. The news travels by gossip, attached to the normal pings.
4. If B hears that it is suspected, it answers "I am alive" with a higher **incarnation number**. Only B may raise that number, so old rumours cannot win.
5. If B stays silent until the suspicion time is over, it is declared dead.

Each node sends about the same number of messages in a cluster of 10 or 10,000. The paper shows that the expected time until **somebody** notices a crash is e / (e - 1), about 1.6 periods, whatever the cluster size.

## Crash, pause and split, compared
| Event | Fixed timeout | SWIM |
|---|---|---|
| Node crashes | Dead after the limit | Suspected in about 1.6 periods, dead after the suspicion time |
| Node pauses 5 s (GC) | Dead if the limit is under 5 s, then it "returns from the dead" | Suspected, then it defends itself with a higher incarnation |
| Only one line is broken | Dead for one observer: **they disagree** | The helpers reach it: alive |
| Network split | Each side declares the other dead | The same: a detector cannot fix this |

The last row matters most. **A failure detector is only a hint.** To act on it safely (promote a leader, move ownership) you also need a majority vote and a number that refuses the old owner.

## What this changes in a design
- Choose the timeout from the cost of a wrong alarm. Removing one of 20 stateless servers is cheap: be quick. Failing over a database is expensive: be slower, and ask several observers.
- Never remove everybody. If the detector says 80% of the servers are dead, the detector is probably the broken part. Many load balancers then send traffic to all (**fail open**).
- Let the check test what the user needs, but not every dependency. If `/health` fails when the shared database is slow, all servers leave the balancer at once.

> Likely next question: "Why not simply use a 200 ms timeout for fast failover?" Because a GC pause or a short network problem is then a failover. Each failover costs more than the pause would have.

```real
Where: A game company keeps player sessions on 60 nodes that watch each other. When a node is declared dead, its sessions are rebuilt elsewhere from the last saved state, which is a little old.
Problem: The timeout was 2 seconds. During the nightly backup, disks were busy and nodes paused for up to 3 seconds. Every night a few healthy nodes were declared dead, and players lost some minutes of progress.
Fix: Suspect first, act later: after 2 seconds send no new players, after 10 seconds rebuild. Move the heartbeat out of the thread that waits for the disk, but let it report the age of the last finished job.
Problem: A node returned after 40 seconds and still thought it owned its sessions. For a moment, two nodes wrote the same player.
Fix: Every takeover raises an ownership number that is stored with the session. The database accepts a write only with the current number, so the old node gets an error and drops its copy.
```

@@lesson One leader: replication, lag and failover
**Replication** means keeping the same data on several machines, so that one can die and so that more can answer reads. With a single **leader** (primary), all writes go to one node, and **followers** (replicas) repeat its log in the same order.

## What is sent
| Method | The follower gets | Note |
|---|---|---|
| Statement | The SQL text | Breaks with `NOW()`, `RANDOM()`, or an `UPDATE ... LIMIT` without an order, because each machine gets another result |
| Physical log | "Page 812, bytes 40 to 95 change to ..." | Exact and fast; usually needs the same major version. PostgreSQL streaming replication |
| Logical (row) log | "In `users`, row 7: city = Pune" | Works between versions, and feeds other systems. MySQL row format, PostgreSQL logical replication, CDC (change data capture: a stream of the changes for other programs) |

How the log itself is written and flushed is in the lesson "The write-ahead log: commit, checkpoint, crash recovery" in Storage Engines. Here we start when the bytes leave the machine.

## When may the leader say OK?
```seq
Client -> Leader: COMMIT
note: The leader writes and flushes its own log
Leader -> Follower: log records
note: Asynchronous: the client gets OK about here
Follower --> Leader: received, then flushed, then applied
Leader --> Client: OK (synchronous)
```

PostgreSQL lets you choose per transaction with `synchronous_commit`, once synchronous standbys are configured:

| Value | OK after | Lost if the leader dies |
|---|---|---|
| `off` | Before even the local flush | The last moments, even without a failover |
| `local` | The local flush | What was not yet copied |
| `remote_write` | The standby's operating system has it | Only if the standby's **machine** also crashes |
| `on` | The standby flushed it | Nothing, if you promote that standby |
| `remote_apply` | The standby can show it to readers | Nothing, and reads there are fresh |

**Semi-synchronous** means: wait for **one** of several followers. So one slow or dead follower does not stop the commits. PostgreSQL writes it `ANY 1 (s1, s2)`.

What if no follower answers at all? MySQL's semi-synchronous mode waits until a replica has received and logged the event, and after a timeout (10 seconds by default) it **falls back to asynchronous**. Clients get no error, only the server's log and status show it. Alert on that fallback. PostgreSQL does not fall back: with no synchronous standby left, commits wait. That is the choice between losing data and standing still, made by a default setting.

## What each kind costs
Suppose the local flush takes 1 ms, the zone next door is 1 ms away (round trip), and another region 60 ms:

```bars
Asynchronous: 1 ms per commit
One follower in the next zone: 3 ms per commit
One follower in another region: 62 ms per commit
```

The second row is 1 (local flush) + 1 (round trip) + 1 (flush there). PostgreSQL can send while it flushes, so it may be a little less. A row that every transaction updates can then change only about 1000 / 62 = 16 times per second in the last case, because each one holds the lock until its commit is finished.

And the price of asynchronous: with 2,000 writes per second and a lag of 0.4 s, a dead leader takes about **800 confirmed writes** with it.

## A crash at each step
Asynchronous (A) and synchronous (S), leader dies:

| Crash happens | Client sees | After promoting the follower |
|---|---|---|
| Before the local flush | Error or timeout | The write does not exist. A retry is correct |
| After the flush, before sending | A: OK. S: timeout | **A: a confirmed write is lost.** S: it is lost, but was never confirmed |
| After the follower stored it, before the OK | Timeout | The write **exists**. A blind retry does it twice |
| After the OK | OK | S: exists. A: exists only if it was sent in time |

Network split instead of a crash: A continues and the followers grow old. S stops accepting commits until a follower returns or somebody changes the setting.

## Failover, step by step
```timeline
unit s
Leader 1: 0-10 works; 10-60! crashed
Detection: 10-22 three checks fail
Choice and promotion: 22-30 pick the most complete follower
Clients: 10-35! writes fail; 35-60 write to leader 2
```

1. **Detect.** Several observers must agree. One observer may only have a broken line.
2. **Fence the old leader.** Make sure it cannot write: switch it off, take away its disk or its address, or make everything check an **epoch**, a number that grows with each new leader. This step is often missing, and it is the one that prevents disasters.
3. **Choose** the follower with the most complete log. Compare log positions, not lag in seconds.
4. **Let it finish** applying the log it has, then open it for writes on a new **timeline** (PostgreSQL's name for a new branch of history).
5. **Send clients there.** DNS, a virtual address, a proxy. Old connections must be cut, or they stay on the dead node.
6. **Point the other followers** to the new leader.
7. **Rebuild the old leader.** It may hold writes that nobody else has. `pg_rewind` removes them. Save them first if they were confirmed.

If the failover program itself dies in the middle, a second one must be able to continue. So its state belongs in a store with consensus, such as etcd. Patroni for PostgreSQL works this way: the leader holds a key with a time limit there and **stops accepting writes when it cannot renew it**.

## Split brain
**Split brain** means that two nodes act as leader at the same time. It happens when step 2 of the failover, the fencing, is missing:

```graph
node App A 0 0 server
node App B 0 1 server
node Database 1 1 0 store
node Database 2 1 1 store
App A -> Database 1
App B -> Database 2
App B -> Database 1
App A -> Database 2
Database 1 -> Database 2
start Database 1: leader
start Database 2: follower
step Normal. Both apps write to Database 1, the leader. It copies each order to Database 2. | App A -> Database 1: order 899 | App B -> Database 1: order 900 | Database 1 -> Database 2: 899, 900 | Database 1: leader, orders to 900 | Database 2: follower, orders to 900
step The line between the databases breaks. Database 1 works, but for the failover program it looks dead. | Database 1 -x Database 2: heartbeat
step The program promotes Database 2. Nobody stops Database 1, so there are two leaders now. | Database 1: !leader, orders to 900 | Database 2: !leader, orders to 900
step App A still has a connection to Database 1. Asha's order gets the number 901 and is confirmed. | App A -> Database 1: Asha's order | Database 1: !leader, orders to 900, *901 Asha
step App B already uses Database 2. Ben's order gets the number 901 too, and is also confirmed. | App B -> Database 2: Ben's order | Database 2: !leader, orders to 900, *901 Ben
step The line works again, and the two histories do not fit together. Which order is 901? | Database 1 -> Database 2: 901 Asha | Database 1: !leader, orders to 900, !901 Asha | Database 2: !leader, orders to 900, !901 Ben
step Now with a fix: only the holder of a lease may write. Database 1 is cut off and cannot renew its lease. | Database 1: leader, orders to 900, ~lease ends | Database 2: follower, orders to 900
step When the lease has ended, Database 1 refuses all writes. Only then is Database 2 promoted. | App A -> Database 1: Asha's order | Database 1 -> App A: refused | Database 1: !no lease, orders to 900 | Database 2: *leader, orders to 900
step App A goes to the new leader. There is one order 901, and one history. | App A -> Database 2: Asha's order | Database 2: leader, orders to 900, *901 Asha
```

Without the fix, no program can decide afterwards which 901 is right. Even deleting the smaller side does not undo what left the system: emails, payments, parcels.

> Two nodes cannot solve this. If they lose contact, each sees the same thing: silence. You need a third vote, even if it is a small machine without data.

## Reading from followers: what users notice
**Lag** is the delay until a follower has applied a write. Usually it is milliseconds. During a large `DELETE`, an index build or a long query on the replica, it can be minutes.

| Anomaly | The user's view | Fix |
|---|---|---|
| **Read your own writes** fails | "I saved my address, and it shows the old one" | Read from the leader for some seconds after own writes, or pass the log position |
| **Monotonic reads** fails | A comment is there, after reload it is gone, then it is back | Bind the user to one replica, for example by a hash of the user ID |
| **Consistent prefix** fails | The answer appears before the question | Keep related rows in one partition, or read from one snapshot |

The exact version of the first fix uses the log position:

```sql
-- LSN = log sequence number, a position in the log
-- on the leader, right after the commit: remember this for the session
SELECT pg_current_wal_lsn();                      -- '0/5A3F2C8'
-- on the replica, before reading:
SELECT pg_last_wal_replay_lsn() >= '0/5A3F2C8';   -- false? wait a little, or use the leader
```

Lag in **seconds** can mislead. If the leader is idle, the last applied change is old although nothing is missing. Compare positions in bytes, and write a heartbeat row every second if you want true seconds.

## When it goes wrong in production
- `pg_stat_replication` shows `sent_lsn`, `flush_lsn` and `replay_lsn` for each follower. A gap at *sent* is the network, at *flush* the disk, at *replay* one busy process or a long query on the replica.
- A replication slot keeps the log for a follower that is away. If it never returns, the leader's **disk fills up**. Set `max_slot_wal_keep_size`; by default it is unlimited.
- All reads moved to one replica: when it dies, the leader gets its traffic too. Plan for the state with one node missing.

```real
Where: A marketplace runs PostgreSQL with one primary and two replicas in three zones. Product pages read from replicas, checkout reads and writes on the primary.
Problem: A nightly job deleted 40 million old rows in one statement. The replicas needed 11 minutes to repeat it. Sellers changed prices, saw the old ones, and changed them again and again.
Fix: Delete in small batches and pause when lag passes 5 seconds. Read a seller's own products from the primary for a minute after an edit. Show lag on the same dashboard as errors.
Problem: The primary's network card failed for 90 seconds. The tool promoted a replica, but the old primary was never fenced. When the card recovered, some app servers with old connections went on writing to it.
Fix: The primary must hold a lease and refuse writes when it cannot renew it. The proxy cuts all connections to the old address at promotion. Test it every month by unplugging the network, not by stopping the process.
```

@@lesson Many writers: conflicts, quorums and CRDTs
One leader is simple, but all writes wait for one machine, perhaps on another continent. If several nodes accept writes, that wait disappears and a new problem arrives: **two writes that did not know of each other**.

## Multi-leader
Each region has its own leader and copies its changes to the others, asynchronously.

```graph
node Users IN 0 0 user
node Users EU 0 1 user
node Leader IN 1 0 store
node Leader EU 1 1 store
Users IN -> Leader IN: title = Goa
Users EU -> Leader EU: title = Bali
Leader IN -> Leader EU: later: Goa
Leader EU -> Leader IN: later: Bali
```

Both users got OK at once. A moment later each leader receives a change for a row that it changed itself. The transaction is long over, so nobody can be told "try again".

| Way out | How | Loses data? |
|---|---|---|
| Avoid it | Each row has a home region and is written only there | No. **Try this first** |
| Last write wins | The highest timestamp stays | Yes, silently |
| Keep both | Store both versions, a person or the app decides | No, but work for somebody |
| Merge by rule | A CRDT, see below | No, if the rule fits the data |

Rules over several rows are the hard part. "Each email only once" or "stock never below 0" cannot be checked by one leader alone, because the other may accept a colliding write at the same moment.

## Leaderless: the client writes to several
Here no node is special. A **coordinator** (any node, or the client library) sends each write to all N replicas of the key and waits for W answers. A read asks and waits for R answers and takes the newest version.
Why does the reader find the newest version? Take N = 3, W = 2 and R = 2. The writer reached 2 of 3 replicas, and the reader asks 2 of 3. Two groups of 2 cannot both fit into 3 without sharing one. That shared replica has the new version. This is the rule `W + R > N`. Its basic idea is also in "Consistency, replication and sharding" in System Design Fundamentals.

Start with N = 3, W = 2, R = 2, press Write and then Read: fresh. Now set R to 1 and do it again. The read shows the worst case, and it is stale. Then click a node to take it down, press Write, and click it again: it comes back with its old version, because nobody has repaired it. Finally set W = 3 and take one node down. The write fails, yet the nodes it reached keep the value.

```viz quorum
```

### A write, with a crash at each step (N = 3, W = 2)
| Step | A crash here | The client sees | How it is repaired |
|---|---|---|---|
| Coordinator got the write | Coordinator dies | Timeout | Nothing was stored. Retry |
| One replica stored it | Coordinator dies | Timeout, **unknown** | The value sits on 1 of 3. A later read may find it and spread it |
| Two stored it, one is down | The third replica is dead | OK | One of the repair methods below (hint, read repair, anti-entropy) brings the third up to date |
| Only one stored it, two are down | | Error, "not enough replicas" | **The one copy is not taken back.** "Failed" means "maybe" |
| Network split 2 and 1 | | Side of 2: works. Side of 1: error for W = 2 | The single node is behind until it is repaired |

## Four repair methods
**1. Hinted handoff.** The coordinator keeps the write for the dead replica in a local file and delivers it later. In Cassandra it does so for 3 hours by default (`max_hint_window`). After that, the replica needs a full repair. Hints are a best effort: if the coordinator's disk dies, they are gone.

**2. Sloppy quorum.** If the home replicas cannot be reached, W **other** nodes may accept the write for them. Writes go on during a split, but a reader who asks the home replicas finds nothing new. `W + R > N` no longer helps, because the two groups come from different nodes. Amazon's Dynamo paper describes it. Cassandra does not count hints towards W, except at level `ANY`.

**3. Read repair.** The reader gets v7, v7 and v6, returns v7, and writes v7 to the slow replica. This repairs only what is read.

**4. Anti-entropy with Merkle trees.** Two replicas compare everything in the background without sending everything. Each builds a tree of hashes. The leaves are hashes of small key ranges, and each parent is the hash of its children. So if two parents are equal, everything below them is equal too, and nobody has to look there.

```tree
root | A: 91c, B: 4f0, different, go down
  left half | A: 77a, B: 77a, equal, stop here
  right half | A: 1be, B: e02, different, go down
    keys 51 to 75 | equal, stop
    keys 76 to 100 | different: send only these
```

With 1,024 leaves, one different key range costs 1 + 2 × 10 = 21 hash comparisons and the transfer of 1/1,024 of the data. Deletes need special care: a **tombstone** must live until every replica has seen it, or the old value returns. The lesson "The LSM tree: memtable, SSTable, Bloom filter, tombstone" in Storage Engines explains tombstones.

## Quorum is not "strong"
A quorum read can still show new and then old. N = 3, and a write of v2 is on its way:

```timeline
unit ms
Write v2 (W=2): 0-90 R1 has it at 10, R2 at 90
Read by Asha: 20-35 asks R1 and R3: v2
Read by Ben: 40-55 asks R2 and R3: v1
step 10 R1 has v2. The copy for R2 is still on its way, so the write is not confirmed yet.
step 35 Asha asked R1 and R3. One of them has v2, the newest version, so she sees v2.
step 55 Ben started later, but he asked R2 and R3. Neither of them has v2 yet, so he sees v1.
step 90 R2 has v2 as well. Now two replicas have it, and the writer gets its OK.
```

Ben reads **after** Asha and sees **older** data. Both obeyed the rule R = 2. The rule promises only that reads **after** the OK find v2. Linearizable stores forbid this (next lesson). The cure is that Asha's read first brings v2 to a second replica and only then answers. Then it costs a second round trip.

## Chain replication
The replicas form a line. Writes enter at the head and pass through all, reads go to the tail.

```graph
node Writer 0 0 user
node Head 1 0 store
node Middle 2 0 store
node Tail 3 0 store
node Reader 3 1 user
Writer -> Head: write
Head -> Middle: copy
Middle -> Tail: copy
Reader -> Tail: read
```

The tail answers the writer. What the tail has, all have, so reads there are linearizable with **one** node asked. Each node sends each write only once.

| Crash | Repair |
|---|---|
| Head | The second node becomes head. Writes that it never got were never confirmed |
| Middle | The neighbours connect and send again what is not yet acknowledged |
| Tail | The node before it becomes tail. It has everything, and a little more |

The weak side: one slow node slows every write, and a separate service with consensus must decide who is in the chain. In a split without that service, two heads could appear.

## CRDTs: types that merge by themselves
Two phones without a network both change the same shopping list. Later the lists must become one, without asking anybody. A **CRDT** (conflict-free replicated data type) is a data type made for this. It has a merge rule with three properties: the order does not matter, the grouping does not matter, and merging twice changes nothing. Then all replicas reach the same value, however messages are delayed or repeated.

**A counter.** One plain number for each node fails. Suppose A says 7 and B says 8. Are these the same 7 clicks plus one more, so 8? Or 15 different clicks? So each node counts only its own changes, one map for additions and one for subtractions. Merge takes the maximum per node.

| Step | A knows | B knows |
|---|---|---|
| A adds 5; B adds 3 and takes 1 | plus {A: 5} | plus {B: 3}, minus {B: 1} |
| A merges B | plus {A: 5, B: 3}, minus {B: 1}: **7** | |
| A merges B again | The maximum changes nothing: **7** | |

**A set.** "Remove milk" and "add milk" at the same time: which counts? In an **OR-Set** (observed-remove set) each add gets a unique tag, and a remove deletes only the tags it has **seen**. The concurrent add has a tag that the remover did not know, so milk stays.

```python
import uuid

class PNCounter:
    def __init__(self, me): self.me, self.p, self.n = me, {}, {}
    def add(self, k):
        side = self.p if k >= 0 else self.n
        side[self.me] = side.get(self.me, 0) + abs(k)
    def value(self): return sum(self.p.values()) - sum(self.n.values())
    def merge(self, o):
        for mine, theirs in ((self.p, o.p), (self.n, o.n)):
            for node, v in theirs.items(): mine[node] = max(mine.get(node, 0), v)

class ORSet:
    def __init__(self): self.adds, self.removed = {}, set()      # item -> tags, dead tags
    def add(self, x): self.adds.setdefault(x, set()).add(uuid.uuid4().hex)
    def remove(self, x): self.removed |= self.adds.get(x, set())  # only the tags seen here
    def items(self): return {x for x, t in self.adds.items() if t - self.removed}
    def merge(self, o):
        for x, t in o.adds.items(): self.adds.setdefault(x, set()).update(t)
        self.removed |= o.removed

a, b = PNCounter("A"), PNCounter("B")
a.add(5); b.add(3); b.add(-1)
a.merge(b); a.merge(b); b.merge(a)          # merging twice changes nothing
print(a.value(), b.value())                 # 7 7

x, y = ORSet(), ORSet()
x.add("milk"); y.merge(x)
x.remove("milk"); y.add("milk")             # concurrent remove and add
x.merge(y); y.merge(x)
print(x.items(), y.items())                 # {'milk'} {'milk'}
```

The limits: dead tags pile up and need a cleaning protocol, and a CRDT guarantees **agreement**, not a business rule. Two regions can each sell the last seat, and the counter agrees on -1.

## Choosing
| | Single leader | Multi-leader | Leaderless quorum |
|---|---|---|---|
| Write delay | To the leader | Local | To the W fastest |
| One node dies | Failover, seconds | Other leaders continue | Nothing to do |
| Conflicts | None | Yes | Yes |
| Good for | Most business data | Regions with home rows, offline apps, editors | Very many simple writes: events, sessions, sensor data |

> Likely next question: "A mobile app that works offline: which model is that?" Multi-leader. Each phone is a leader with a very bad network. So the conflict question must be answered in the first design meeting.

```real
Where: A note app for teams. Phones and browsers accept edits offline. The server is one more participant that is always online.
Problem: Two people edited the same shopping list in the underground. The server kept the later save, and five items of the other person were gone.
Fix: Send operations ("add milk with tag 7f"), not the whole list. Merge with an OR-Set, so that adds from both sides survive. For the title, last write wins is enough, and the old one stays in the history.
Problem: A Cassandra node came back after 12 days in repair. Rows deleted in the meantime appeared again, because the tombstones on the other nodes had already been cleaned after 10 days (`gc_grace_seconds`).
Fix: Never bring back a node that was away longer than that time. Empty it and let it copy from the others. Run repair more often than the tombstone time, and alert if a run was skipped.
Story: Jepsen tested ScyllaDB, which decides between ordinary writes by timestamp. A clock difference of one second was enough to lose confirmed updates. Its advice: watch the clocks of nodes and clients, and use lightweight transactions to change existing data when safety matters. | https://jepsen.io/analyses/scylla-4.2-rc3
```

@@lesson Consistency models, CAP and PACELC
A **consistency model** is a promise about which values a read may return. It answers the question "what can a user see?", without telling how the store works inside. We trace a small history for each, from the strongest to the weakest.

In all pictures `x` starts at 0. A bar is the time between sending a request and getting the answer.

## Linearizable
**Promise:** each operation happens at one instant between its start and its end, and everybody sees the same order. It feels like one machine with one copy.

```timeline
unit ms
Writer: 10-50 write x = 1
Asha: 20-30 reads 1
Ben, allowed: 35-45 reads 1
Ben, forbidden: 35-45! reads 0
```

While the write is running, a read may return 0 or 1. But once **somebody** has seen 1, a read that starts later must not return 0. Ben starts after Asha is finished, so 0 is forbidden.

Needed for: locks, leader election, "is this name taken?", the last seat. Price: a read or write must reach a majority or a leader that is certainly still the leader.

## Sequential
**Promise:** all see the same order, and each client's own steps stay in order. But the order need not match real time.

```timeline
unit ms
Writer: 10-20 write x = 1, done
Ben: 40-50 reads 0 (old, allowed); 60-70 reads 1
```

Ben's read comes 20 ms after the write was finished and still shows 0. That breaks linearizability. It is sequentially consistent, because the order "Ben reads 0, write, Ben reads 1" explains everything. ZooKeeper is the well-known example: writes are linearizable, but a read from a follower may be old, unless you call `sync` first.

## Causal
**Promise:** if one thing could have caused another, everyone sees them in that order. Unrelated things may be seen in any order.

```timeline
unit ms
Asha: 10-20 posts "Lost my keys"; 50-60 posts "Found them!"
Ben: 70-80 reads both, writes "Great news"
Chen, forbidden: 90-100! sees Ben's reply, not "Found them!"
```

Without causal order, Chen reads "Lost my keys" and "Great news". Causal is the strongest useful model that can stay available for clients that remain with their server. The usual implementation: each write carries the versions it depends on, and a replica shows it only after it has those. Here, Ben's reply carries "depends on Asha's second post". If the reply reaches Chen's replica first, the replica holds it back until that post has arrived.

## The four session guarantees
These hold for **one** user's session and are cheap. They remove most complaints:

| Guarantee | Forbidden history | Usual method |
|---|---|---|
| **Read your writes** | I write 1, then I read 0 | Read from the leader after a write, or wait for my log position |
| **Monotonic reads** | I read 1, then 0 | Stay with one replica |
| **Monotonic writes** | My second write arrives before my first | Number the writes of a session |
| **Writes follow reads** | My reply is visible before the post I replied to | Send the version I read with my write |

## Eventual
**Promise:** if writes stop, all copies become equal at some time. It does not say when, and says nothing about what you see before. Reads of 1, 0, 1, 0 are allowed.

From the most to the least that a store promises:

```layers
Linearizable | One order, and it matches real time
Sequential | One order, perhaps late
Causal | Causes before effects
Session guarantees | One user sees no contradictions of their own
Eventual | Equal at some time, if writes stop
```

## Do not mix up two words
**Linearizable** is about single objects and real time. **Serializable** is about transactions over many objects: the result is as if they ran one after the other, in **some** order, possibly not the real one. Both together are called **strict serializable**. Isolation levels are covered in "MVCC in depth: which version of a row do you see?" and "Locks, deadlock detection and serializable, from the inside" in Storage Engines.

| | One object | Many objects in a transaction |
|---|---|---|
| Order must match real time | Linearizable | Strict serializable (Spanner, etcd) |
| Any one order is fine | Sequential (each client's own order is kept) | Serializable |

## CAP, stated correctly
The proved theorem is narrow. **During a network partition, a store cannot be both linearizable and available**, where *available* means that every node that has not failed must answer every request.

What it does **not** say:

- Not "choose two of three". A partition is not something you choose. It happens to you.
- C is linearizability only, not the C of ACID.
- A is stronger than "the site is up". A majority system with a load balancer may serve all users during a split and is still not "available" in the sense of CAP, because the nodes on the small side refuse.
- It says nothing about delay, crashes or the 99.9% of the time without a partition.

The proof fits in one picture. G1 and G2 cannot talk:

```seq
Client 1 -> G1: write x = 1
G1 --> Client 1: OK (it must answer: A)
Client 2 -> G2: read x
note: G2 never heard about x = 1
G2 --> Client 2: 0 (it must answer), so not linearizable
```

G2 cannot distinguish "no write happened" from "I did not hear about it". Either it answers and may be wrong, or it stays silent and is not available.

The decision is made **per operation**, not once for the company. The same shop refuses to sell the last seat during a split and still shows product pages.

## Which models survive a split
| Model | During a partition |
|---|---|
| Linearizable, sequential, serializable | Some nodes must refuse |
| Causal, read your writes | Work, if each client stays with its server ("sticky") |
| Monotonic reads, monotonic writes, writes follow reads, eventual | Every node can answer |

This is the classification used by Jepsen, a project that tests whether databases keep their promises. It is based on published proofs.

## PACELC
CAP is silent about normal days, but you pay on those too. **PACELC**: if Partition, then A or C; **E**lse, Latency or Consistency.

| System | Partition | Normal operation |
|---|---|---|
| Spanner, etcd | C | C: pays round trips to a majority |
| Cassandra with level `ONE` | A | L: the nearest replica answers |
| Cassandra with `QUORUM` both ways | More C | More C, higher delay |
| DynamoDB, one region | Refuses where the leader cannot be reached (strong reads) | You choose for each read: eventual or strong, and the strong one costs twice as much |
| PostgreSQL with asynchronous replicas | Depends on the failover tool | L for replica reads |

The latency half usually matters more in an interview. With replicas in three regions, a linearizable write costs a trip to another region **every** time, 60 ms or more, partition or not.

> Say it like this: "For the balance I want linearizable reads, so I read from the leader and accept errors during a failover. For the feed, eventual is fine, but I add read-your-writes for the author, because otherwise they think the post is lost."

```real
Where: A hotel chain shows room lists from replicas in five countries and stores bookings in one place. The team argued for weeks about "CP or AP".
Problem: A guest changed the phone number, and the confirmation page showed the old one. Support got 200 calls a month. The team had chosen "eventual" for everything.
Fix: Decide per screen. The profile page after an edit needs read-your-writes, so it reads from the primary for one minute. The room list may be 30 seconds old. The booking itself is one transaction on the primary.
Problem: The list jumped between "2 rooms left" and "sold out" on each reload, because the balancer chose a different replica each time.
Fix: Bind each session to one replica, which gives monotonic reads for free. If that replica dies, another takes over, and one jump is accepted.
```

@@lesson Consensus: Raft from election to snapshot
**Consensus** lets a group of nodes agree on one ordered list of commands (a **replicated log**), although some of them crash and messages are lost. If every node executes the same list in the same order, all have the same state. That is a **replicated state machine**, the core of etcd, Consul, CockroachDB, TiKV and Kafka's KRaft.

The outline of an election is in "Consistent hashing, leader election and consensus" in System Design Fundamentals. Here is the complete algorithm.

First the basic idea, with three nodes. One of them is the leader. A client sends it `x = 5`. The leader writes this entry into its log and sends it to the other two. As soon as 2 of 3 nodes have it on disk, the entry is **committed**, and the client gets its OK. One node may die now, and the entry is still there. All the rest of Raft makes sure that this stays true when leaders change.

## What each node keeps
| Kept on disk, **flushed before answering** | Kept in memory |
|---|---|
| `currentTerm`: the highest term seen | `commitIndex`: up to here entries are safe |
| `votedFor`: who got my vote in this term | `lastApplied`: up to here they are executed |
| `log[]`: entries with index, term, command | Leader only, per follower: `nextIndex` (the next entry to send) and `matchIndex` (up to here it has a copy) |

Why flush the vote? A node votes for A, restarts, forgets it, and votes for B in the same term. Then two leaders exist in one term, and the proof is broken.

A **term** is a number that grows with each election. It is the clock of Raft: every message carries it. Who sees a higher term becomes a follower at once. Who receives a lower one refuses the message and returns its own.

Try it now in this order:

1. Press Next step until there is a leader. Press Client write, then Next step several times: the entry is copied, then committed, then the followers hear of it.
2. Press Split the network and at once Client write. The write goes to the old leader, which reaches only 2 of 5 nodes and cannot commit it.
3. Press Next step until the other side has a leader with a higher term. Write again: this entry is committed.
4. Press Heal and then Next step. The old leader steps down, and its uncommitted entry is replaced.

```viz raft
```

## Election
1. A follower hears no heartbeat during its election timeout. The paper suggests a random value between 150 and 300 ms, so that two nodes seldom start together. etcd uses 1,000 ms by default.
2. It raises the term, votes for itself, flushes both, and sends `RequestVote(term, lastLogIndex, lastLogTerm)`.
3. A node says yes if the term is not old, it has not voted for another in this term, and the candidate's log is **at least as up to date** as its own: a higher last term, or the same last term and at least the same length.
4. A majority makes a leader. It sends heartbeats at once.

Rule 3 is the heart of safety. A committed entry is on a majority. A winner needs votes from a majority. The two majorities share a node, and that node refuses anyone who lacks the entry. So **every new leader already has all committed entries**.

**Why the random timeout is needed: the FLP result.** Fischer, Lynch and Paterson proved in 1985: if messages can take any amount of time and even one node may crash, no algorithm without randomness can *guarantee* that the nodes always reach a decision. The reason is the one from the first lesson: a dead node and a slow node look the same. Raft accepts this. It is always **safe**: slow messages never make it commit two different entries. But it only makes **progress** when messages are usually much faster than the election timeout. In theory, elections could fail again and again. The random timeouts make a long row of failures very unlikely.

## A write, step by step
```seq
Client -> Leader: x = 5
note: The leader appends entry 7, term 3, and flushes
Leader -> F1: AppendEntries (previous: index 6, term 3)
Leader -> F2: the same, in parallel
F1 --> Leader: stored and flushed
note: 2 of 3 have it: committed. The leader executes it
Leader --> Client: OK
Leader -> F2: next heartbeat: commitIndex = 7
```

With N nodes, the delay is the round trip and flush of the **fastest majority**. Five nodes, whose answers need 1, 2, 60 and 80 ms: the leader needs two others, so the commit takes about 2 ms. The slow ones do not matter, until one of the fast ones dies. Then every commit takes 60 ms.

## Log matching: how a wrong log is repaired
Each `AppendEntries` names the index and term **before** the new entries. A follower that does not have exactly that entry refuses. The leader then goes back step by step until they match, and overwrites everything after it.

```cells
Leader, term 4: 1:t1, 2:t1, 3:t2, 4:t4, 5:t4
Follower: 1:t1, 2:t1, 3:t2, *4:t3, *5:t3, *6:t3
```

1. The leader sends entry 5 with "before it: index 4, term 4". The follower has term 3 there and refuses.
2. The leader sends entries 4 and 5 with "before it: index 3, term 2". This matches.
3. The follower deletes its 4, 5 and 6 and takes the leader's 4 and 5.

The deleted entries were never **committed**, so no client got an OK for them. (Being stored on a majority is not always enough for that: see the next section.) But their clients may have seen a timeout: "unknown", again.

## The commit rule with a trap
A leader may commit by counting copies **only for entries of its own term**. Why? Look at five nodes, S1 to S5. All have the same entry 1. Watch what happens to entry 2:

```graph
node S1 0 1 server
node S2 1 0 server
node S3 1 1 server
node S4 1 2 server
node S5 2 1 server
S1 -> S2
S1 -> S3
S1 -> S4
S5 -> S2
S5 -> S3
S5 -> S4
step S1 leads in term 2. It writes entry 2, but the copy reaches only S2. | S1 -> S2: entry 2 | S1: leader term 2, *entry 2: term 2 | S2: *entry 2: term 2
step S1 crashes. S3 and S4 do not know entry 2, so they vote for S5. It is the leader of term 3. | !S1 | S1: entry 2: term 2 | S3 -> S5: vote | S4 -> S5: vote | S5: *leader term 3
step S5 writes its own entry 2. It crashes before it can send a copy. | S5: *entry 2: term 3 | !S5
step S1 is back and wins term 4. It copies its old entry 2 to S3. Now 3 of 5 nodes have it: a majority. | +S1 | S1: leader term 4, entry 2: term 2 | S1 -> S3: entry 2 | S3: *entry 2: term 2
step S1 crashes again, and S5 returns. Its last entry has term 3, more than term 2, so S2, S3 and S4 may vote for it. | !S1 | S1: entry 2: term 2 | +S5 | S2 -> S5: vote | S3 -> S5: vote | S4 -> S5: vote | S5: *leader term 5, entry 2: term 3
step S5 overwrites entry 2 on the others. If S1 had said "committed" in step 4, a confirmed write would be lost now. | S5 -> S2: entry 2 | S5 -> S3: entry 2 | S5 -> S4: entry 2 | S2: !entry 2: term 3 | S3: !entry 2: term 3 | S4: !entry 2: term 3
step The fix, from step 4 on: S1 first brings an entry of its own term 4 to a majority, and only then says "committed". | +S1 | !S5 | S5: entry 2: term 3 | S1: leader term 4, entry 2: term 2, *entry 3: term 4 | S1 -> S2: entry 3 | S1 -> S3: entry 3 | S2: entry 2: term 2, *entry 3: term 4 | S3: entry 2: term 2, *entry 3: term 4 | S4: -
step If S1 crashes now, S2 and S3 have a last term of 4. They refuse S5, so it cannot win, and entry 2 is safe too. | !S1 | S1: entry 2: term 2, entry 3: term 4 | +S5 | S5 -> S2: vote for me | S5 -> S3: vote for me | S2 -> S5: no | S3 -> S5: no
```

So copies on a majority are not enough for an entry of an **older** term. When the entry of term 4 is committed, all entries before it are committed together with it.

For this reason a new leader writes an empty entry (**no-op**) at the start of its term. Until it is committed, the leader does not know for sure what is committed.

## Crash at each step
| Crash | Client sees | What happens to the write |
|---|---|---|
| Leader, before the append | Timeout | It never existed |
| Leader, after its own flush only | Timeout | Usually overwritten. If the old leader wins again, it can still be committed |
| Leader, after a majority stored it, before the OK | Timeout | It **survives**: every possible new leader has it |
| Leader, after the OK | OK | Survives |
| A follower | Nothing, while a majority lives | It catches up from the leader's log |
| 3 of 5 nodes | Errors | No progress, but nothing is lost |

Rows 2 and 3 look the same to the client. So the client sends a unique ID with each command. The state machine remembers the last ID and answer per client and does not execute it twice.

## Network split, 3 and 2
```graph
node Client X 0 0 user
node Client Y 0 1 user
node Old leader t5 1 0 bad
node F1 2 0
node New leader t6 1 1.5
node F2 2 1
node F3 2 2
Client X -> Old leader t5: write
Old leader t5 -> F1: 2 of 5
Client Y -> New leader t6: write
New leader t6 -> F2: copy
New leader t6 -> F3: copy, 3 of 5: OK
```

The old leader collects entries that it can never commit, and its clients wait. The larger side elects a new leader in term 6 and works. After healing, the old leader sees term 6, steps down, and its uncommitted entries are replaced.

Two improvements used in practice:

- **Pre-vote.** A node that was cut off raises its term again and again. On return, its high term would push out a healthy leader. With pre-vote it first asks "would you vote for me?", and raises the term only if a majority says yes.
- **Check quorum.** A leader that has not heard from a majority for one election timeout steps down by itself, so that clients get an error quickly.

## Reading
"Read from the leader" is not enough. An old leader that does not yet know that it was replaced would return old data.

| Method | How | Cost |
|---|---|---|
| Through the log | The read is an entry like a write | A full commit, with disk |
| **ReadIndex** | Note `commitIndex`, ask a majority "am I still the leader?" with a heartbeat, wait until that index is executed, answer | One round trip, no disk; many reads share one |
| **Lease** | After a heartbeat from a majority, the leader knows that nobody else is elected for some time, and answers alone | Nothing. But it trusts that clocks run at about the same **speed** |
| Any follower | Answers from its own state | Nothing, and it may be stale |

etcd uses ReadIndex by default and offers stale reads as `--consistency=s`.

## Snapshots
The log cannot grow for ever. From time to time a node writes its whole state and the last included index and term into a **snapshot**, and deletes the log up to there. etcd does this after a fixed number of changes: 10,000 by default since version 3.6, and 100,000 in versions 3.2 to 3.5. A follower that needs entries which are already deleted gets the snapshot (`InstallSnapshot`) and then the rest of the log. A crash while writing is harmless: the new file is valid only after it is complete, and until then the old one counts.

## Changing the members
Going from 3 to 5 nodes at once is dangerous. While some nodes still use the old list, 2 of the old 3 are one majority, and 3 of the new 5 another. They need not overlap: two leaders. Two safe ways:

- **One node at a time.** Majorities of N and N + 1 always overlap. The leader must first have committed an entry in its own term.
- **Joint consensus.** For a while each decision needs a majority of the old **and** of the new list.

Add a new node first as a **learner** that copies but does not vote. Otherwise you go from 3 to 4, the fourth has an empty log, and one more failure stops the cluster. And replace a dead node by **removing first, then adding**: if you add first, the cluster has 4 members, one of them dead. A majority is then 3, so all 3 living nodes must work.

## Cost, and why an odd number
| Nodes | Majority | Survives | Copies per write |
|---|---|---|---|
| 3 | 2 | 1 | 2 |
| 4 | 3 | 1 | 3 |
| 5 | 3 | 2 | 4 |
| 7 | 4 | 3 | 6 |

Four nodes survive no more than three, but have one more machine that can fail. More nodes make writes **slower**, not faster, because the leader sends more copies. Raft gives safety, not throughput. For more throughput, databases run thousands of small Raft groups, one per data range ("multi-Raft").

> Likely next question: "Does Raft handle nodes that lie?" No. It assumes nodes that crash or are slow but follow the protocol. Against false messages you need Byzantine protocols, with 3f + 1 nodes for f liars. Inside one company that is rarely worth it.

```real
Where: A platform team runs five etcd nodes for Kubernetes, on virtual machines that share a storage system with other teams.
Problem: Each night at 02:00 the cluster lost its leader several times. A backup job filled the shared disk, flushes took 1.5 seconds, the leader's heartbeats came too late, and the others started elections.
Fix: Give etcd its own fast disk. Watch the time of `fsync` (`etcd_disk_wal_fsync_duration_seconds`) and the number of leader changes. Do not simply raise the timeout: that only hides the slow disk.
Problem: Two of three nodes were lost in one zone. Someone started two empty nodes with the old names. Before the third node, the only one with the data, was reachable again, the empty nodes formed a majority, elected one of themselves, and accepted new writes from an empty state. Now there were two histories that contradict each other, and Raft cannot merge them.
Fix: Never return a node under its old identity without its disk. Remove it from the member list and add it as new. If the majority is lost for good, restore from a snapshot by the official procedure. And use three zones.
```

@@lesson Locks, leases and coordination services
You seldom write consensus yourself. You rent it from a small cluster: etcd, ZooKeeper or Consul. This lesson shows what they give you, how a distributed lock really works, and why the lock alone is not enough.

The typical job: four servers can build the nightly report, but only one of them may do it. Each asks the small cluster for the lock, and the cluster gives it to one. For this, the nodes of the cluster must agree on who was first. So we begin with the older algorithm behind such agreement, and then come to the locks.

## Paxos in outline
Paxos came before Raft and is what the literature means by "consensus". A **proposer** suggests a value, and the **acceptors** vote on it. For **one** value there are two rounds:

```seq
Proposer -> Acceptors: prepare(n = 8)
note: They promise to ignore numbers below 8
Acceptors --> Proposer: promise, "I accepted v at n = 5"
Proposer -> Acceptors: accept(n = 8, v)
Acceptors --> Proposer: accepted (a majority: v is chosen)
```

The important rule: if any acceptor in the majority reports an already accepted value, the proposer must propose **that value**, not its own. If they report different values, it takes the one with the highest number. So a value that may already be chosen can never be replaced. If two proposers keep outbidding each other with higher numbers, nobody finishes. So real systems elect one stable proposer, skip round 1 for later values (**Multi-Paxos**), and then look much like Raft. Spanner and Chubby use Paxos.

## What the three services offer
| | etcd | ZooKeeper | Consul |
|---|---|---|---|
| Protocol | Raft | Zab, similar to Multi-Paxos | Raft |
| Data model | Flat keys with a global **revision** | A tree of small nodes (znodes) | Keys, plus a service catalogue |
| "Delete when the client dies" | Lease attached to keys | Ephemeral znode, bound to the session | Session |
| Order number for fencing | `create_revision` of the key | Sequence number or `czxid` | `LockIndex`, grows with each new owner |
| Tell me about changes | Watch from any kept revision, nothing skipped | Watch; read again after each event | Blocking query |
| Best at | Configuration, Kubernetes | Hadoop-era systems, older Kafka | Service discovery with health checks |

They hold **small, important** data: who is the leader, which shard lives where, configuration. etcd is meant for a few GB at most. Every write goes to disk on a majority, so think of thousands of writes per second, not hundreds of thousands. Do not store sessions or user data there.

## A lease is a lock with an end
A plain lock has a problem: if the owner dies, nobody unlocks. So the lock gets a time limit, and the owner renews it. That is a **lease**.

```graph
node Free 0 0
node Held 1 0
node Expired 2 0 bad
Free -> Held: acquire, 10 s
Held -> Free: release
Held -> Expired: no renewal
```

And here the trouble returns. The end of a lease is decided by the clock of the lock service. The owner may be paused and not notice (see the first lesson).

| Moment | Client A (owner) crashes | A is paused 15 s | A is cut off from the lock service |
|---|---|---|---|
| Before acquiring | Nothing happens | Nothing happens | A gets no lock |
| While holding | B waits until the lease ends | **A continues after the end: two owners** | A must stop by itself before the end |
| During the work | Half-done work stays | A finishes on top of B's work | A's writes to the storage may still arrive |
| Before the release | B waits for the end of the lease | A releases **B's** lock, if the release does not check the owner | Expires by itself |

The middle column is the dangerous one. A wakes up and does not know that its time is over. It can do two kinds of damage: it writes over the work of B, and it may even delete the lock that now belongs to B. Then a third client gets in too. The second damage is easy to prevent: a release must check "is this lock still mine?". The first one needs the next idea.

## Fencing tokens
Each new owner gets a higher number. The **storage** remembers the highest number that it saw and refuses lower ones.

```seq
A -> Lock: acquire: token 33, then a long pause
note: The lease of A ends
B -> Lock: acquire: token 34
B -> Storage: write, token 34: OK
A -> Storage: write, token 33
Storage --> A: refused, 34 was here
```

```python
class LockService:
    def __init__(self): self.token, self.until = 0, 0
    def acquire(self, now, ttl=10):
        if now < self.until: return None          # somebody holds it
        self.token += 1; self.until = now + ttl
        return self.token

class Storage:
    def __init__(self): self.highest, self.value = 0, None
    def write(self, token, value):
        if token < self.highest: return "refused, a newer owner was here"
        self.highest, self.value = token, value
        return "ok"

lock, store = LockService(), Storage()
a = lock.acquire(now=0)                           # A gets token 1, then pauses for 15 s
print("B at 5 s:", lock.acquire(now=5))           # None: still locked
b = lock.acquire(now=11)                          # the lease of A is over: token 2
print("B writes:", store.write(b, "new"))         # ok
print("A wakes: ", store.write(a, "old"))         # refused, a newer owner was here
```

In SQL the check is one condition, and the row is the memory:

```sql
UPDATE reports SET body = :body, fence = :token
WHERE id = 9 AND fence <= :token;      -- 0 rows changed: I am no longer the owner
```

If the target cannot check a number (an email server, an old device), no lock on earth gives a guarantee. Then make the action idempotent, or accept a rare duplicate.

## The Redlock debate
A lock in one Redis is `SET key random NX PX 30000`, and the release deletes the key only if the random value is still yours. If that Redis fails over to a replica, the lock can be lost, because Redis copies asynchronously. **Redlock** takes the same lock on five independent servers and counts it if at least three agree within a time clearly shorter than the lease.

| | Martin Kleppmann, 2016 | Salvatore Sanfilippo (antirez), author of Redis |
|---|---|---|
| Pauses | A client can stop after the check and write with an expired lock | True for **every** lock with automatic release, not only Redlock. Redlock checks the time again after acquiring |
| Fencing | Redlock has no growing number, so the storage cannot refuse old owners | If the storage can check numbers and order, you hardly need the lock. A random token with compare-and-set (write only if the expected value is still there) also works |
| Clocks | Safety depends on bounded delays and on clocks that do not jump. Raft needs time only for progress, not for safety | Only a similar speed of clocks is needed. Jumps can be prevented by careful operation. The reply agreed that Redis should use a monotonic clock |
| Advice | For efficiency, one Redis is enough. For correctness, use a consensus system plus fencing | Redlock is practical and safe enough for many real systems |

The Redis documentation today links both texts, recommends fencing tokens, and warns that key expiry still depends on the wall clock.

What you can take into an interview, without choosing a side: ask what happens if two clients hold the lock at once.

- **"We do some work twice."** The lock is for *efficiency*. One Redis is fine.
- **"Data is damaged."** The lock is for *correctness*. Put the check where the data is: a unique constraint, a version column, a fencing token. The lock then only reduces useless attempts.

## Leader election in practice
To let one of several instances do a job, use the same lease:

```go
s, _ := concurrency.NewSession(client, concurrency.WithTTL(10)) // lease, renewed in the background
e := concurrency.NewElection(s, "/jobs/billing")
if err := e.Campaign(ctx, hostname); err != nil { return err }   // waits until I am the leader
fence := e.Rev()                                                  // goes along with every write
workCtx, stop := context.WithCancel(ctx)
defer stop()                                                      // cancels the work when we return
select {
case <-s.Done():                                                  // lease lost: stop NOW
	return errors.New("not the leader any more")
case err := <-work(workCtx, fence):
	return err
}
```

(A sketch of the etcd client API. It needs a running etcd.) Kubernetes gives the same with a `Lease` object. The rule for the owner: **stop before the lease ends**, not after. If renewing fails for two thirds of the time, end the work.

## Run a scheduled job once
Three app servers all have a timer for 02:00. The database is enough to choose one:

```sql
CREATE TABLE job_runs (job text, slot timestamptz, owner text, status text,
                       started_at timestamptz DEFAULT now(), PRIMARY KEY (job, slot));

INSERT INTO job_runs (job, slot, owner, status)
VALUES ('invoice', '2026-12-29 02:00+00', 'app-2', 'RUNNING')
ON CONFLICT DO NOTHING;            -- 1 row: it is mine. 0 rows: another one has it
```

| Crash | Effect | Answer |
|---|---|---|
| Before the insert | Another server inserts | Nothing to do |
| After the insert, during the job | The slot stays `RUNNING` for ever | A checker takes over runs that are too old, and raises an attempt number that works as a fence |
| After the job, before `DONE` | The job runs again | Each piece of work must be idempotent: unique `(customer, month)` for invoices |
| All servers are down at 02:00 | The slot is missing | On start, look for missing slots and decide: run late or skip |

A lock with a time limit alone is not enough here. A fast job can finish on server 1 and release the lock before the slow clock of server 3 reaches 02:00, and then it runs again. The unique **slot** prevents this.

> Likely next question: "Does a lock service make my system safe?" It gives you usually one owner. Only the check at the resource gives you at most one **effect**.

```real
Where: A bank's reporting service runs on four servers. At night one of them must build the statements and write them to object storage.
Problem: The leader paused for 25 seconds with a lease of 15. A second leader started. The first one woke up and overwrote three finished files with older ones.
Fix: Write each file under a name with the fencing number, `2026-12/statement-9.v34.pdf`. The database row that points to the current file is updated only with an equal or higher number. The old file is harmless.
Problem: A team put a list of 300,000 user devices into etcd because it "is highly available". Each phone updated its entry every minute. etcd became slow, and so did Kubernetes, which used the same cluster.
Fix: Coordination data only. Devices went to Redis with an expiry time. Kubernetes got its own etcd that no other program may use.
Story: Jepsen tested locks in etcd 3.4.3 with leases of 2 seconds and processes that paused. About 18% of the confirmed updates protected by the lock were lost. The key-value store itself passed. The report recommends the revision of the lock key as a fencing token. | https://jepsen.io/analyses/etcd-3.4.3
```

@@lesson Partitioning: splitting data and moving it while it is used
**Partitioning** (sharding) cuts the data so that each node holds a part. Replication gives safety and more reads. Only partitioning gives more **writes** and more **space**. It also takes things away: joins, transactions and unique rules across parts. So use it when a bigger machine, better indexes and moving old data are no longer enough.

## Four ways to find the owner
| Method | How | Strong | Weak |
|---|---|---|---|
| **Range** | Keys A to F on node 1, G to M on node 2 | Range scans, easy to split | New dates all hit the last range |
| **Hash** | `hash(key)` decides | Even spread | Range scans ask everyone |
| **Ring or rendezvous** | Hash without a table | Few keys move, no central service | Little control over single keys |
| **Directory** | A table says key or range → node | Any key can be moved | The table must be available, cached and correct |

Real systems combine them. **Hash into many fixed slots, then a small directory from slot to node.** A slot is a numbered group of keys that always stays together. Redis Cluster has 16,384 slots. Many sharded SQL systems use a few thousand logical shards. Moving data then means moving whole slots, and `hash(key) % slots` never changes, because the number of slots never changes.

```graph
node Key 0 0
node Slot 1 0
node Directory 2 0 store
node Node B 3 0 store
Key -> Slot: hash % 4096
Slot -> Directory: slot 812
Directory -> Node B: owner is B
```

> Choose the number of slots once and large, for example 4,096. With 4 nodes each has 1,024 slots, with 32 nodes 128. Changing the number later means moving nearly everything.

## Ring or rendezvous?
The ring with virtual nodes is explained in "Consistent hashing, leader election and consensus" in System Design Fundamentals. **Rendezvous hashing** (highest random weight) needs no ring: give every node a score for the key and take the highest. An example: for one key, node A has the score 20, B has 95 and C has 60. So B is the owner, and C holds the second copy. If B dies, C already has the highest score of the rest. The scores of the other nodes do not change, so no other key moves.

```python
import hashlib

def score(node, key):
    return hashlib.sha256(f"{node}|{key}".encode()).digest()

def owners(nodes, key, copies=2):                 # the highest scores win
    return sorted(nodes, key=lambda n: score(n, key), reverse=True)[:copies]
```

If a node leaves, only its own keys move, and each goes to its second-best node, so the load spreads over all. I placed 20,000 keys on 10 nodes and then added an 11th (the ideal is 1/11 = 9.1% moved):

| Method | Fullest node, compared with the average | Emptiest | Moved |
|---|---|---|---|
| `hash % N` | 1.06 | 0.97 | 90.8% |
| Ring, 1 point per node | 1.91 | 0.20 | 1.0% (luck: a tiny gap) |
| Ring, 100 points | 1.15 | 0.87 | 9.9% |
| Ring, 1,000 points | 1.04 | 0.93 | 9.2% |
| Rendezvous | 1.03 | 0.95 | 8.9% |

Rendezvous computes one hash per node for each lookup. That is fine for 10 or 100 nodes and slow for 10,000, where the ring needs only a binary search.

## Hot partitions
Hashing spreads **keys**, not **traffic**. One key with 30% of the requests stays on one node. For scale: DynamoDB gives one partition at most 3,000 read units and 1,000 write units per second, and one item lies in one partition.

| Heat | Cure |
|---|---|
| Many reads of one key | Cache it, or read from replicas |
| Many writes to one key | Split it: `post:9#0` to `post:9#15`, write to a random one, add them up when reading |
| The time as key | Put something in front: `(sensor_id, day)` instead of `day` |
| One very large customer | An own shard through the directory |

**A distributed counter** is the second row. With 16 parts, each row gets 1/16 of the writes, and a read sums 16 rows. Cache the sum for a second. Do not do this for a number that must not go below zero: no part knows the total. For stock, give each part a **quota** instead, and move quota between them.

## Secondary indexes
Orders are partitioned by customer. Now you search by status.

| | Local index | Global index |
|---|---|---|
| Lies | Next to the data, on each shard | Partitioned by the indexed value |
| Write | One shard, one transaction | Two shards: usually asynchronous, so a little late |
| Read by the indexed value | **Ask all shards** and merge | One shard |
| Danger | The slowest shard decides (tail latency) | A hot value: 90% have the status `DONE` |

```seq
App -> Router: orders with status FAILED, newest 20
Router -> Shard 1: newest 20
Router -> Shard 2: newest 20
Shard 1 --> Router: 20 rows
Shard 2 --> Router: 20 rows
Router --> App: merge 40, keep 20
```

Page 500 is worse: each shard must deliver 10,000 rows, because nobody knows which ones win. Use a cursor (`created_at < last seen`).

## Unique across shards
Users are sharded by ID. How do you guarantee that an email exists once? No shard sees all. Make a second table that **is** sharded by the email, `email_claims(email PK, user_id, state)`:

1. Insert the claim as `PENDING`. A conflict means: already taken.
2. Insert the user on their shard.
3. Set the claim to `ACTIVE`.

Crash after 1: a cleaner finds old `PENDING` claims, looks for the user, and either finishes or deletes the claim. It must wait longer than a registration can take. And if step 3 finds that the claim is gone, the registration has failed and the user is removed again. The other order (user first) can leave two users with the same email. If the claim's shard cannot be reached during a split, registration fails, and that is the right choice.

## IDs without a central counter
A Snowflake ID has a time, a machine number and a counter, see "Consistency, replication and sharding". Its two failure cases:

- **The clock goes back.** The generator remembers its last time. If the new one is smaller, it waits when the gap is a few ms, and refuses to work when it is large. Otherwise it gives out numbers twice.
- **Two machines have the same number**, for example after copying a virtual machine. Get the number from a lease in etcd or the database, not from a configuration file. Or use UUID v7 and avoid the question.

## Moving a shard under traffic
The most important process of this lesson. Slot 812 moves from A to B, and users keep writing:

```timeline
unit min
Copy: 0-30 snapshot of the slot at log position P
Catch up: 30-38 repeat the changes since P, lag shrinks
Compare: 38-45 count and checksum by key range
Switch: 45-46! writes wait for about a second
Afterwards: 46-60 A refuses, delete later
step 15 B receives a snapshot. Users notice nothing, because A still answers everything.
step 34 During the copy, users have changed data on A. B now repeats these changes, in the same order.
step 42 Both sides are compared. An error that is found here costs nothing, because A is still the owner.
step 45 A stops writes to this slot. B applies the last changes, and then the directory changes the owner to B.
step 46 B is open. If an old router still asks A, A refuses and sends it to the directory for the new owner.
step 60 Changes flow back to A for some days. So you can still return, if B has a problem.
```

1. **Copy** a consistent snapshot from A to B and note the log position.
2. **Catch up** by applying all changes after that position, until the lag is under a second.
3. **Verify** with checksums per key range, or by comparing a share of real reads on both.
4. **Switch.** Block writes for this slot on A, let B apply the last changes, raise the slot's **epoch** (the number of its ownership, one more with each new owner) in the directory from 7 to 8 with owner B, open B.
5. **Refuse old routes.** A router with an old directory still asks A. A answers "moved, epoch 8", and the router reloads.
6. **Keep a way back.** Let changes flow from B to A for some days. Delete on A last.

| Crash or split during | Effect | Recovery |
|---|---|---|
| Copy or catch-up | Users notice nothing, A is the owner | Start again or continue from the saved position |
| Block, before the epoch changes | Writes to this slot wait | A time limit opens A again. The directory still says A, so this is safe |
| After the epoch changed, B is not open yet | Writes wait | B sees in the directory that it is the owner and opens. **Never** give it back to A without copying |
| A is cut off and does not know about epoch 8 | Old routers could still write to A | A holds a lease for the slot and must stop when it cannot renew. Switch only after the lease has ended |
| Reverse copy breaks | No way back | Alert. Decide before the switch how long you need it |

The switch is **one atomic change in one place**, the directory. Everything before it can be repeated, everything after it only clears up. Look for that single point in every migration.

Two popular shortcuts are traps. *Dual writes* from the app (write to old and new) differ after the first partial failure. And *stop, copy, start* works well, if you may be offline for hours.

> Likely next question: "Which key do you shard by?" The one that is in almost every query and has many values: customer, tenant, conversation. Check three queries aloud: the most frequent read, the most frequent write, and the one that will now hurt.

```real
Where: A software company stores the invoices of 40,000 business customers. One PostgreSQL server is at its limit. The key is the customer ID, because almost every page shows one customer.
Problem: Customer 17 is a supermarket chain with a fifth of all rows. Its shard was as hot as the old single server, and the others were bored.
Fix: Logical slots with a directory. Customer 17 got a slot and a server of its own. Alerts compare the load per slot, not only per server.
Problem: The number of shards was built into the code as `id % 8`. Going to 16 meant touching every row and a weekend offline.
Fix: Introduce 4,096 slots before the next growth. The first step moves no data: the slot is `id % 4096`, and the directory first sends slot `s` to server `s % 8`, which is where the rows already are. From then on, each move is small and repeatable.
Story: Figma's databases grew almost 100 times from 2020. The team first made tables behave as if they were sharded, with views on the old database, so that it could go back in seconds. The first real move of a table, in September 2023, had ten seconds of partial unavailability. The work had taken about nine months. | https://www.figma.com/blog/how-figmas-databases-team-lived-to-tell-the-scale/
```

@@lesson Transactions across machines: 2PC, sagas and newer ideas
Inside one database, a transaction is easy to use: all or nothing. With two databases, each can commit alone, and one can fail after the other has succeeded. This lesson compares the ways to handle that.

## Two-phase commit
An example: 100 must go from an account at bank A to an account at bank B. Each bank has its own database. If only one of them commits, money is lost or created. **2PC** solves this with a **coordinator** and **participants**. First everyone promises, then everyone acts.

```seq
Coordinator -> Bank A: PREPARE t9: minus 100
Coordinator -> Bank B: PREPARE t9: plus 100
note: Each checks, locks its rows, writes "prepared" to disk
Bank A --> Coordinator: yes
Bank B --> Coordinator: yes
note: The coordinator writes COMMIT t9 to disk: the decision
Coordinator -> Bank A: COMMIT
Coordinator -> Bank B: COMMIT
```

The one important moment is the coordinator's write to its own disk. Before it, the transaction can still be aborted. After it, it **must** be committed, however long it takes.

A "yes" is a hard promise: "I can commit whatever happens, even after a restart, and I will not decide by myself." So the participant keeps its locks until it hears the result.

What if the result does not come? The worst moment for a crash is right after the decision:

```graph
node Coordinator 0.5 0 server
node Bank A 0 1 store
node Bank B 1 1 store
node Other payment 0 2 server
Coordinator -> Bank A
Coordinator -> Bank B
Other payment -> Bank A
step The coordinator asks both banks to prepare. Each one checks, locks its row and writes this to disk. | Coordinator -> Bank A: PREPARE minus 100 | Coordinator -> Bank B: PREPARE plus 100 | Bank A: *prepared, row locked | Bank B: *prepared, row locked
step Both say yes. From now on, neither bank may decide alone. | Bank A -> Coordinator: yes | Bank B -> Coordinator: yes | Coordinator: two yes
step The coordinator writes its decision to its own disk. The transaction must be committed now. | Coordinator: two yes, *COMMIT on disk
step It crashes before it can send the decision to anybody. | !Coordinator
step Bank A may not abort, because B may have committed. It may not commit, because B may have said no. So it waits. | Bank A: prepared, !row locked | Bank B: prepared, !row locked
step Other payments that need the same row must wait too. One dead machine now blocks healthy ones. | Other payment -> Bank A: change the row | Other payment: !waits
step The coordinator is back. It finds COMMIT on its disk and sends it. | +Coordinator | Coordinator -> Bank A: COMMIT | Coordinator -> Bank B: COMMIT | Bank A: *committed | Bank B: *committed
step The locks are gone, and the other payment can go on. | Bank A -> Other payment: OK | Other payment: done
```

### A crash at each point
| Who dies, when | State | What happens |
|---|---|---|
| Participant, before its yes | Not prepared | The coordinator gets no answer and aborts all |
| Participant, after its yes | Prepared, on disk | After the restart it still holds the locks and asks the coordinator |
| **Coordinator, before the decision** | Participants are prepared | They wait. After its restart it finds no decision: abort |
| **Coordinator, after the decision, before sending** | Decision on disk, nobody knows it | **All participants wait with locked rows** until it returns and sends COMMIT |
| Coordinator, after sending to A only | A committed, B prepared | B may not abort. It waits, or learns the result from A |
| Coordinator's disk is lost | Nobody knows the decision | A person must decide. Possible damage |
| Split between coordinator and B | B is prepared | B waits as long as the split lasts |

A participant that said yes and hears nothing is **in doubt**. It can neither commit (another may have said no) nor abort (another may have committed). This is why 2PC is called **blocking**.

In PostgreSQL you can see it. `PREPARE TRANSACTION 't9'` survives a restart, keeps its locks, and stops `VACUUM` from cleaning. Forgotten ones are in `pg_prepared_xacts`, and old rows there deserve an alert.

**3PC** adds a third round, so that participants can decide by themselves after a timeout. It is correct only if delays are bounded and the network never splits, so almost nobody uses it.

**The real cure: make the coordinator immortal.** Store its decision, and each participant's state, in a consensus group instead of on one disk. Then "the coordinator is dead" lasts only as long as an election. Spanner, CockroachDB, TiDB and YugabyteDB work like this. So 2PC is not dead. It lives inside databases, on top of Raft or Paxos.

What remains is the delay: at least two round trips plus flushes, with rows locked all the time.

## Three modern designs in outline
**Percolator** (Google, 2010; TiDB's model follows it) needs only a store with single-row transactions and a service that gives out timestamps. The idea: the decision does not lie with a coordinator, but in one of the changed rows, where everybody can read it.

1. Get `start_ts`. Read from the snapshot at that time.
2. Lock every row that you will write. One of the locks is the **primary**, the others point to it. If a row is locked or was changed after `start_ts`: abort.
3. Get `commit_ts`. Commit the **primary row** in one single-row transaction. This is the decision.
4. Turn the other locks into data, at leisure.

```graph
node Row A 1 0 store
node Row B 0 1 store
node Row C 2 1 store
node Reader 2 2 user
Row B -> Row A: lock, see primary
Row C -> Row A: lock, see primary
Reader -> Row C: finds a lock
```

If the client crashes, no coordinator is needed. A reader that meets an old lock on C looks at the primary row A. Is A committed? Then it finishes C. Is A not committed and too old? Then it removes the locks.

**Spanner** runs 2PC between Paxos groups, and gives each transaction a TrueTime timestamp with commit wait (see the lesson on time). Read-only transactions choose a timestamp and read without locks from any replica that is recent enough.

**Calvin** turns the order round. First all replicas agree on the **order** of whole transactions, through a consensus log. Then every node executes them in this order, deterministically (the same input always gives the same result). No commit round is needed, because nobody can decide differently. The price: the complete transaction, with the rows it touches, must be known in advance. A dialogue such as "read, think, write" does not fit.

| | 2PC over plain databases | Percolator | Spanner | Calvin |
|---|---|---|---|---|
| Decision lies in | The coordinator's disk | The primary row | A Paxos group | The order of the log |
| Client or coordinator dies | Blocks | Readers clean up | New leader continues | Nothing to decide |
| Main cost | Locks during round trips | Extra writes per row, timestamp service | Commit wait, round trips | Transactions known in advance |

## When the parts belong to different companies
A card provider will never take part in your 2PC. Between services, you use **steps with a way back**.

**Saga.** Each step is a local transaction, and each has a **compensation**, a second transaction that undoes it. An example: reserve the goods, then take the money. If taking the money fails, the compensation gives the goods free again. The saga, the outbox table and their SQL are shown in "Saga and outbox, step by step" in Microservices. Here is what to add for a senior answer.

*It has no isolation.* Others see the state between the steps. The defences:

| Problem | Example | Defence |
|---|---|---|
| Dirty read | A report counts an order that is cancelled later | State `PENDING` that readers must know |
| Lost update | Compensation writes back "stock = 10", but another sale happened | Compensate with a **difference** (`+ 1`), never with the old value |
| Compensation overtakes the step | "Cancel" arrives before the delayed "reserve" | Remember the cancel: a later reserve with the same ID is refused |
| No way back | The parcel left, the email is sent | Such a step (the **pivot**) comes after all that can fail; later steps are only retried |

**TCC (Try, Confirm, Cancel)** makes the promise visible in the business data:

| Phase | Wallet | Stock |
|---|---|---|
| Try | Balance 500, **held 100** | Free 9, **held 1** |
| Confirm | Balance 400, held 0 | Free 9, held 0, sold 1 |
| Cancel | Balance 500, held 0 | Free 10, held 0 |

That is 2PC in the application, with two differences: rows are not locked in the database, and each hold has an **expiry time**. So a dead coordinator does not block for ever. The new danger is a Confirm that comes after the expiry. Let it fail clearly and refund, or renew the hold before confirming.

### Crash and split in a saga with an outbox
| Point | After the crash or split | Safe because |
|---|---|---|
| Before the local commit | Nothing happened | One transaction holds the change and the event |
| After the commit, before publishing | The event is in the table | The relay reads it again |
| After publishing, before marking | It is published **twice** | The consumer remembers event IDs |
| Consumer did its work, ack lost | It is delivered again | The same |
| Split between services for an hour | Steps wait, the saga stays open | Each step has a deadline, then compensation; the user sees "pending" |

## How to choose
```flow
One database possible? > Use one transaction
One sharded database with transactions? > Use it, keep rows of one user together
Different services, a hold is possible? > TCC with expiry
Different services or companies? > Saga, outbox, idempotent steps
```

The first line is the best answer more often than candidates think. If two pieces of data must **always** agree, that is a strong sign that they belong in one database.

> Likely next question: "Why not 2PC between microservices?" Because every participant must support it, locks are held across the network, and the availability of all parts multiplies: 99.9% for four services together is 99.6%.

```real
Where: A travel company books a flight and a hotel, takes the money, and sends the tickets. Two partners are external, two services are its own.
Problem: The first version used XA, the standard for 2PC, between two databases. The coordinator's server crashed. For 50 minutes, thousands of rows were locked on both sides, and the whole booking page stood still.
Fix: A saga with holds: flight held for 15 minutes, hotel held, money taken, both confirmed. The state lies in one table and is moved on by any of three workers. A dead worker costs a minute.
Problem: The network delayed "hold hotel" for 40 seconds. The saga gave up and sent "cancel", which arrived first and found nothing. Then the hold arrived, and the room stayed blocked for ever.
Fix: The cancel is stored even if nothing is there to cancel. A later hold with the same ID sees it and is refused. And every hold has an expiry time.
```

@@lesson Idempotency and the truth about "exactly once"
**Idempotent** means: doing it twice has the same effect as doing it once. `SET status = 'PAID'` is idempotent. `balance = balance - 100` is not. Since a timeout means "unknown", and the only useful reaction is to try again, almost every write in a distributed system needs this property.

## Exactly once delivery does not exist
Look at the sender. It sent a message and got no answer. It can stop, and the message may be lost: **at most once**. Or it can send again, and it may arrive twice: **at least once**. No protocol escapes, because the last message of any protocol can be lost too, and its sender does not know.

What does exist is an exactly-once **effect**:

```
at least once delivery  +  the receiver recognises repeats  =  the effect happens once
```

| Claim in a product text | What it really covers |
|---|---|
| Kafka idempotent producer | The producer's own repeats, within one producer session and partition |
| Kafka transactions | Read from Kafka, compute, write to Kafka, including the offsets. Not your database, not an email |
| SQS FIFO | Repeats of the same deduplication ID within 5 minutes |
| "Exactly once" in stream processors | The **state** after a crash is as if each event counted once. Outputs need a transactional or idempotent target |

> Say in the interview: "Delivery is at least once. I make the processing idempotent, so the effect is once." That sentence is correct in every design.

## The key
The **client** creates a random key **before the first try**, one for each *intention* of the user, and sends the same key with every retry. Three mistakes are common:

- A new key for each try: no protection at all.
- A hash of the content as key: two honest payments of 50 to the same shop become one.
- Created on the server: the retry gets another one.

## Case 1: the effect is in your own database
Put the key and the effect into **one transaction**. A unique constraint does the work.

```sql
CREATE TABLE idem (user_id bigint, key text, req_hash text NOT NULL,
                   code int, body jsonb, created_at timestamptz DEFAULT now(),
                   PRIMARY KEY (user_id, key));

BEGIN;
INSERT INTO idem (user_id, key, req_hash) VALUES (7, 'k1', 'a91...') ON CONFLICT DO NOTHING;
-- 0 rows: a repeat. Read the row, compare req_hash, return code and body. ROLLBACK.
UPDATE accounts SET balance = balance - 500 WHERE id = 7 AND balance >= 500;
-- 0 rows: not enough money. Save that answer below instead of 201.
UPDATE idem SET code = 201, body = '{"payment": 1}' WHERE user_id = 7 AND key = 'k1';
COMMIT;
```

| Crash or race | Result |
|---|---|
| Before COMMIT | Everything rolls back, the key too. The retry starts fresh |
| After COMMIT, answer lost | The retry finds the row and gets the same answer |
| Two equal requests at once | The second `INSERT` **waits** for the first transaction. If it commits, the second sees 0 rows. If it rolls back, the second goes on |
| Same key, another amount | The hash differs: answer 422, do not guess |

I ran the same logic with SQLite, with a crash injected in the first call:

```
(500, 'process died here')
(201, '{"payment": 1}')
(201, '{"payment": 1}')
(422, 'key was used for another request')
payments: 1
```

## Case 2: the effect is outside
Now the money is moved by a card provider. No transaction can include it. You need **two** transactions and a call between them:

```seq
Client -> API: pay 500, key k1
note: Tx 1: insert (7, k1, 500, STARTED), commit
API -> Provider: charge 500, provider key 7:k1
Provider --> API: charge 88 done
note: Tx 2: status DONE, save the answer, commit
API --> Client: 200, charge 88
```

Two details carry the design. The row is committed **before** the call, so a crash leaves a trace. And the provider gets a key that is **derived** from yours, so that any later try, by any process, uses the same one.

```python
def pay(db, provider, user, key, amount):
    new = db.execute("INSERT INTO pay VALUES (?,?,?,'STARTED',NULL) ON CONFLICT DO NOTHING",
                     (user, key, amount)).rowcount
    if not new:
        amt, status, body = db.execute("SELECT amount, status, body FROM pay WHERE user=? AND key=?",
                                       (user, key)).fetchone()
        if amt != amount: return 422, None
        return (200, body) if status == "DONE" else (409, "in progress")
    return finish(db, provider, user, key, amount)

def finish(db, provider, user, key, amount):
    body = json.dumps(provider.charge(f"{user}:{key}", amount))    # the provider knows repeats by key
    db.execute("UPDATE pay SET status='DONE', body=? WHERE user=? AND key=? AND status='STARTED'",
               (body, user, key))
    return 200, body

def recover(db, provider):                                         # a job, for rows older than a minute
    for u, k, a in db.execute("SELECT user, key, amount FROM pay WHERE status='STARTED'").fetchall():
        finish(db, provider, u, k, a)
```

I stopped the process at each point and then ran a retry, the recovery job, and another retry:

| Crash | First retry | After the job | Charges |
|---|---|---|---|
| Before tx 1 | 200 | 200 | 1 |
| After tx 1 | 409, in progress | 200 | 1 |
| After the charge | 409, in progress | 200 | 1 |
| After tx 2 | 200 | 200 | 1 |

Here is the third row of the table, step by step:

```graph
node Client 0 0 user
node API 1 0 server
node Provider 2 0 credit-card
node Database 1 1 store
node Recovery job 2 1 server
Client -> API
API -> Provider
API -> Database
Recovery job -> Database
Recovery job -> Provider
step The client sends its key k1. The API saves a row before it calls anybody, so a crash will leave a trace. | Client -> API: pay 500, key k1 | API -> Database: insert k1 | Database: *k1 STARTED
step The API calls the provider with a key made from k1. The provider charges the card. | API -> Provider: charge, key 7:k1 | Provider: *7:k1 charged
step The API crashes before it can save the result. The client gets no answer and does not know what happened. | !API | Client: !unknown
step The client tries again with the same key. A new API process finds the row and does not charge a second time. | +API | Client -> API: pay 500, key k1 | Database -> API: k1 STARTED | API -> Client: 409 | Client: in progress
step The recovery job looks for rows that have been STARTED for more than a minute. It finds k1. | Database -> Recovery job: k1 STARTED | Recovery job: k1
step It sends the charge again with the same key. The provider knows this key and charges nothing. | Recovery job -> Provider: charge, key 7:k1 | Provider -> Recovery job: already charged
step The job saves the result. | Recovery job -> Database: DONE | Database: *k1 DONE | Recovery job: -
step The next try of the client gets the saved answer. Two calls reached the provider, but there is one charge. | Client -> API: pay 500, key k1 | Database -> API: k1 DONE | API -> Client: 200 | Client: *paid
```

A **split** between API and provider looks like "after tx 1": the row stays `STARTED`, the client hears 409 or "pending", and the job settles it later.

**If the provider has no idempotency key**, look for a way to ask: "is there a charge with my reference 7:k1?" Ask before you repeat. If it offers neither, a gap remains that no code can close. Then send at most once, and compare the lists every day.

## Case 3: a consumer of messages
```graph
node Queue 0 0 queue
node Consumer 1 0
node Database 2 0 store
Queue -> Consumer: event e71
Consumer -> Database: e71 + effect, one commit
Consumer -> Queue: ack after the commit
```

The table of processed IDs lies in the **same database as the effect**. An ID stored in Redis "for speed" brings the old problem back: crash between the two, and they disagree.

Sometimes the event gives you a cheaper test. If each event carries a version of its object, use `UPDATE ... SET version = 9 WHERE id = 4 AND version < 9`. Repeats and old events both change 0 rows. You then need no table of IDs.

## How long to keep keys
Longer than the longest possible retry. A phone may retry after a night offline, and someone may replay a dead letter queue after a week. Stripe's API v1 may remove keys once they are at least 24 hours old. After that, the same key is a **new** request. For your own events, 7 to 30 days in partitions by day is common, and dropping an old partition is cheap.

What does Stripe do in the unclear cases? It saves the first result of an executed request, **including 500 errors**, and returns it again. It compares the parameters and refuses a key with other content. Requests that fail validation or collide with a running one are not saved, so they can be sent again.

> Likely next question: "Is `DELETE` idempotent?" The state is: gone after one or three calls. The answer may differ, 204 first and 404 later. Idempotent speaks about the effect, not the status code.

```real
Where: A donation page on the evening of a television show. Phones have bad reception, people tap the button several times, and the payment provider is slow.
Problem: The check was "SELECT: does the key exist? No? Then charge". Two taps within 50 ms both saw "no", and 1,100 people were charged twice.
Fix: Never look first and insert later. Insert first with a unique constraint and let the database choose the winner. The loser waits or gets 409 and asks again.
Problem: The row was marked as done before the call to the provider. A deployment stopped 30 processes in the middle. These donations were shown as paid, but no money ever came.
Fix: `STARTED` before the call, `DONE` after it. A job looks after everything that is `STARTED` for more than a minute, and an alert counts how many there are.
Story: Segment found that about 0.6% of the events arriving within four weeks were repeats, mostly from phones with lost connections. It checks each message ID against about 60 billion stored keys in RocksDB before publishing. After a crash, the output topic in Kafka is the truth, and the store is repaired from it. | https://www.twilio.com/en-us/blog/insights/exactly-once-delivery/
```

@@lesson Logs and queues inside: Kafka, RabbitMQ, SQS
Topics, partitions, offsets and lag are introduced in "Kafka from the inside" in Microservices. In short: a **topic** is a named stream of records, cut into **partitions**. Each partition is a log, and the **offset** is the number of a record in it. Here we open the broker: files, replication, and what is lost when. The defaults are those of Kafka 4.4.

## A partition is a folder
```tree
orders-0 | the folder of partition 0
  00000000000000000000.log | records from offset 0
  00000000000000000000.index | offset to position in the file
  00000000000000000000.timeindex | time to offset
  00000000000000368769.log | the active segment, starts at 368769
  00000000000000368769.index | its index
```

The log is cut into **segments** of 1 GiB (`log.segment.bytes`). The file name is the first offset inside. Only the last segment is written to. Old ones are deleted **as whole files**, which is cheap.

The **index** is sparse: one entry per 4,096 bytes of log. Each entry has 8 bytes, 4 for the relative offset and 4 for the file position. So 1 GiB of log needs at most 262,144 entries, or 2 MiB, and stays in memory.

**Finding offset 370,000:**

1. The file names are sorted: the segment that starts at 368,769 is the right one.
2. The relative offset is 370,000 - 368,769 = 1,231. Binary search in the index finds the last entry that is not larger, say `1,200 → byte 812,040`.
3. Read the log from this byte forward until offset 370,000 appears, a few KB later.

## Writing and reading are cheap for a reason
```seq
Producer -> Leader: a batch of 500 records, compressed
note: Append to the page cache. No fsync
Follower -> Leader: fetch from offset 8
Leader --> Follower: the batch
note: Now both have it
Leader --> Producer: ack (acks=all)
```

- **Batches.** The producer collects records and compresses them together. The broker stores the batch as it came.
- **Page cache.** The broker writes to files and lets the operating system flush later. By default it never forces a flush. The safety comes from copies on **several machines**, not from one disk. If all copies lose power in the same second, confirmed data can be gone. So put replicas in different zones. (Page cache and `fsync` are explained in "From write() to durable: page cache, fsync and atomic rename" in Storage Engines.)
- **Zero copy.** For a consumer that is nearly up to date, the bytes go from the page cache to the network card with `sendfile`, never through the program. With TLS this does not work, because the program must encrypt the bytes.

A consumer that reads last week's data does cause disk reads, and it pushes fresh pages out of the cache. That is how one replay slows down everybody.

## ISR and high watermark
Followers fetch from the leader all the time, like consumers. The **ISR** (in-sync replicas) is the set of replicas that keep up. Who does not reach the leader's end for 30 s (`replica.lag.time.max.ms`) is removed.

The **high watermark** (HW) is the offset up to which all replicas in the ISR have the data. Consumers can read only below it. (Since Kafka 3.7, the HW also stops while the ISR is smaller than `min.insync.replicas`, so new records are not readable then, even with `acks=1`.)

```cells
Leader: 0, 1, 2, 3, 4, 5, 6, 7
Follower 1: 0, 1, 2, 3, 4, 5, 6
Follower 2: 0, 1, 2, 3, 4
Readable: *0, *1, *2, *3, *4
```

Three replicas in the ISR, the smallest has 5 records: HW = 5, readable are 0 to 4. Now follower 2 hangs. For up to 30 s nothing moves: records 5 to 7 wait, and so do producers with `acks=all`. (A broker that is really dead is noticed sooner, after its 9 s session.) Then the ISR shrinks to two, HW becomes 7, and work goes on.

Why may consumers not read record 7 early? Because the leader might die. Follower 1 does not have it, and the consumer would have seen something that never existed. The same story step by step:

```graph
node Consumer 0 0 user
node Leader 1 0 server
node Follower 1 0 1 server
node Follower 2 1 1 server
Leader -> Consumer
Leader -> Follower 1
Leader -> Follower 2
Follower 1 -> Consumer
start Leader: has 0 to 7
start Follower 1: has 0 to 6
start Follower 2: has 0 to 4
step Follower 2 has the fewest records, 0 to 4. All three replicas have these, so the consumer may read them. | *Follower 2 | Leader -> Consumer: 0 to 4 | Consumer: read 0 to 4
step Follower 2 hangs. Records 5 to 7 must wait, because it still counts as in sync. | !Follower 2
step After 30 s, the leader takes it out of the ISR. Now the slowest in-sync replica is Follower 1, with 0 to 6. | Follower 2: has 0 to 4, !not in the ISR | *Follower 1
step So the consumer may read up to record 6. Record 7 exists only on the leader and stays hidden. | Leader -> Consumer: 5 and 6 | Consumer: read 0 to 6
step The leader crashes before anybody has copied record 7. | !Leader
step Follower 1 becomes the new leader. It has everything that the consumer has seen. Record 7 is lost, but nobody read it. | Follower 1: *new leader, has 0 to 6 | *Consumer
```

The producer's setting **`acks`** says how many copies must exist before the broker confirms a write: `0` means no confirmation at all, `1` means the leader alone, and `all` means every replica in the ISR.

| `acks` | Leader crashes right after the ack | Network split |
|---|---|---|
| `0` | Lost, perhaps nobody notices | Lost |
| `1` | Lost, if no follower had it yet | An isolated leader confirms writes that are later thrown away |
| `all`, `min.insync.replicas=2`, 3 copies | Safe: another ISR member has it | The isolated leader has too few in-sync replicas and refuses |

`min.insync.replicas` is **1** by default. With 1, `all` can mean "the leader alone".

**If all in-sync replicas are gone:** Kafka waits (`unclean.leader.election.enable=false`). With `true`, an old replica becomes leader and confirmed records are lost. Since version 4, the controller also remembers **eligible leader replicas**, which left the ISR but still have all committed records. On new clusters this is on by default since 4.1.

**After a leader change**, a returning old leader may have records nobody else has. It asks where its last **leader epoch** ended, cuts its log there, and copies from the new leader. The same idea as Raft's repair.

## KRaft: who is the leader of each partition?
Since Kafka 4.0 there is no ZooKeeper. A few **controllers** (usually 3 or 5) run a Raft log for the metadata: topics, ISR, leaders. The brokers read this log. If the active controller dies, another one has the metadata in memory already. If a broker sends no heartbeat for 9 s, the controller chooses new leaders for its partitions from their ISR.

Note the split of work: **consensus only for the small metadata, a cheaper method (ISR) for the large data**. With ISR, 3 copies survive 2 failures if you allow it; a majority protocol needs 5 copies for that. The price is that one slow replica delays writes until it is removed.

## Idempotent producer and transactions
**Problem:** the ack is lost and the producer sends the batch again. **Solution:** the producer has an ID (PID, here "producer ID", not a process number) and numbers its records per partition.

```seq
Producer -> Broker: PID 7, sequence 0 to 9
note: Stored, but the ack is lost
Producer -> Broker: PID 7, sequence 0 to 9 again
note: 0 is not the expected 10: a repeat
Broker --> Producer: ack, nothing is stored
```

A sequence that is too high shows a gap and is refused. A new producer process gets a new PID, so repeats **after a restart of your program** are not recognised.

**Transactions** join writes to several partitions and the consumer's offsets:

1. The producer has a fixed `transactional.id`. The transaction coordinator gives it a PID and an **epoch**. A second process with the same ID raises the epoch, and the old one is refused. This is a fencing token.
2. Records go directly into the partitions, visible in the log but marked as open.
3. On commit, the coordinator writes "prepare commit" to its own replicated log. That is the decision, as in 2PC.
4. It then writes a commit marker into each partition.
5. Consumers with `read_committed` read only up to the first still open transaction (the last stable offset).

| Crash | Result |
|---|---|
| Producer, before the commit | The coordinator aborts after a timeout. Readers skip the records |
| Coordinator, before "prepare commit" | A new coordinator reads the log: open, will be aborted |
| Coordinator, after it | A new coordinator finishes the markers |
| A producer hangs with an open transaction | `read_committed` consumers **stand still** at that point until the timeout |

It covers Kafka to Kafka only. A write to your database is outside.

## Consumer groups
Each group has a coordinator, one of the brokers. When members come or go, the partitions are divided again: a **rebalance**. Offsets are records in the internal topic `__consumer_offsets`.

| Event | What happens |
|---|---|
| A consumer crashes | No heartbeats: after the session timeout its partitions go to others. They start at the last **committed** offset, so some records come twice |
| It is alive but slow | No `poll` for 5 minutes: removed. When it later commits, the commit is refused, because its generation (a number that grows with each rebalance) is old. Fencing again |
| The coordinator dies | Another broker takes over and reads the offsets topic |
| Split between consumer and broker | Like a crash. The consumer may still be working: **two workers for a short time** |

The new protocol of KIP-848 (`group.protocol=consumer`) lets the broker compute the assignment and moves only what must move. It is ready since 4.0, but clients still use `classic` by default.

## Retention and compaction
- **Delete**: segments older than 7 days (`log.retention.hours=168`) are removed. A consumer that was away longer finds a gap.
- **Compact**: keep at least the newest record **per key**. A record with the value null is a tombstone: the key is deleted, and the tombstone itself goes after 24 hours.

```cells
Before: k1=A, k2=B, k1=C, k3=D, k2=null, k1=E
After: -, -, -, k3=D, k2=null, k1=E
```

Offsets do not change, there are just gaps. A compacted topic is a table in the form of a log, good for "the current address of each customer". The newest segment is not compacted, so old values may still be there. Do not use it to delete personal data by a deadline without setting `max.compaction.lag.ms`.

## The three compared
| | Kafka | RabbitMQ quorum queue | SQS |
|---|---|---|---|
| Model | A log, readers have a position | A queue, a message goes away after its ack | A queue as a service |
| Copies | ISR | Raft majority, confirm after it | Several zones, hidden |
| Read again | Yes, any offset | No | No |
| Order | Per partition | Per queue, but redelivery changes it | Standard: none. FIFO: per group |
| Parallel readers | One per partition and group (or share groups) | Any number | Any number |
| Unacked message | The offset stays behind | Back in the queue when the channel closes | Visible again after the visibility timeout (30 s by default, 12 h at most) |
| Limits | Your disks | Your cluster | 1 MiB per message, 14 days, delay of at most 15 minutes |
| Loses its majority | Waits for the ISR | **Queue stands still** | Not your problem |

**Share groups** ("queues for Kafka") are ready for production since 4.2. Many consumers read one partition, and each record is locked and acked by itself. The order is lost then.

## Messages for later
"Remind the user in 24 hours." Kafka has no delay. Options:

- **SQS**: up to 15 minutes per message. For more, use a scheduler or a table.
- **RabbitMQ**: a queue with a TTL whose dead letters go to the working queue. Trap: only the **head** of the queue expires, so a message with 1 minute waits behind one with 1 hour. Use one queue per delay. Quorum queues in version 4.4 accept a delivery time per message.
- **A table** `due_at` with an index, and workers that take due rows with `FOR UPDATE SKIP LOCKED`. The simplest, easy to inspect, and it can cancel. Good for thousands per second.

## Poison messages and order
A **poison message** fails every time. In a Kafka partition it blocks everything behind it. In a queue it returns for ever and burns CPU.

| System | Protection |
|---|---|
| Kafka | Count tries yourself, then send it to a dead letter topic and commit |
| RabbitMQ quorum queue | 20 failed deliveries by default (since 4.0), then dropped, or dead-lettered **if you configured that** |
| SQS | `maxReceiveCount`, then the dead letter queue you configured |

Retrying elsewhere breaks the order. If order matters per customer, then after one failure **all** later messages of this customer must take the same side road until the first is solved. Keep a small table "customers on hold".

> Likely next question: "How many partitions?" Take the target rate, divide by what one consumer really processes, and add room: 5,000 per second / 400 = 12.5, so 24 or 30. Many more cost memory, files and longer failover.

```real
Where: A parcel company sends every scan of every parcel to Kafka. Tracking pages, billing and customs read the same topic.
Problem: The setup was three replicas with `acks=all`, but `min.insync.replicas` stayed at 1. Two brokers were down for an update, the third confirmed alone and then lost its disk. 9 minutes of confirmed scans were gone.
Fix: `min.insync.replicas=2`, one broker at a time during updates, and an alert on every partition whose ISR is smaller than its replica count.
Problem: A producer died with an open transaction. The billing consumer reads `read_committed` and stood still. Its lag grew although it was healthy.
Fix: Keep transactions short, with a transaction timeout under a minute. Watch the difference between the high watermark and the last stable offset. That number shows the hanging transaction.
```

@@lesson Load balancing and discovery from the inside
A **load balancer** gives each request to one of many equal servers. It decides three things: which servers are **candidates**, which one gets **this** request, and what happens to **running** requests when a server leaves.

## L4 against L7
| | L4 (transport) | L7 (application) |
|---|---|---|
| Sees | IP addresses and ports | URL, headers, cookies |
| Unit of choice | One **connection** | One **request** |
| TLS | Passes it through | Ends it, so it needs the certificate |
| Cost | Very low, millions of packets per second | More CPU: parsing, encryption, buffers |
| Can | Any protocol | Route by path, retry, add headers, limit |
| Example | Linux IPVS, AWS NLB, Katran | nginx, HAProxy, Envoy, AWS ALB |

Large sites stack them: anycast (several places share one IP address, see below), then L4, then L7.

```graph
node Client 0 1 user
node L4 a 1 0.5
node L4 b 1 1.5
node L7 a 2 0
node L7 b 2 1
node L7 c 2 2
node App 1 3 0
node App 2 3 2
Client -> L4 a: one address
Client --> L4 b
L4 a -> L7 a
L4 a -> L7 b
L4 b -> L7 c
L7 a -> App 1
L7 b -> App 1
L7 c -> App 2
```

**The gRPC trap.** HTTP/2 and gRPC put many requests on one long connection. An L4 balancer chooses once, when the connection opens. Ten clients then load at most ten servers, and a new server gets nothing until somebody reconnects. Cures: an L7 balancer, balancing in the client, or closing connections after some minutes (`MAX_CONNECTION_AGE` in gRPC servers).

## Direct server return
In a normal proxy the answer goes back through the balancer. Answers are often far larger than requests. With **DSR** the balancer only forwards the incoming packets, and the server answers the client directly.

```seq
Client -> L4: SYN to 203.0.113.10
L4 -> Server 2: same packet, inside a tunnel
note: Server 2 also has 203.0.113.10 on its loopback
Server 2 --> Client: SYN-ACK from 203.0.113.10
```

The balancer handles only the small direction. The price: it cannot look into the content or end TLS, and each server needs the shared address.

**What if an L4 node dies?** The network sends its connections to another one, which knows nothing about them. If all nodes use the same consistent hash of the connection (addresses and ports, or only the client's address), the new one chooses the same server, and the connection lives on. Google's Maglev and GitHub's GLB are built on this.

**Anycast**: many places announce the same IP address by BGP (the protocol in which networks tell each other which addresses they can reach), and routers send each user to a near one. When a place withdraws its route, users land elsewhere, and open connections break. "Near" is meant in the sense of routing, not of kilometres.

## Choosing a server
| Algorithm | Rule | Good when | Weak when |
|---|---|---|---|
| Round robin | One after the other | Equal servers, equal requests | One request takes 1 ms, another 5 s |
| Least connections | The one with the fewest open requests | Different durations | A broken server that fails **fast** has few open requests and gets everything |
| Hash of a key | The same user to the same server | Local caches | Hot keys |
| Random | Random | Simple, no state | Chance creates heaps |
| **Power of two choices** | Take two at random, use the less loaded | Many balancers with old data | Few servers |

Why two? A simulation with 100 servers. First 100,000 requests stay open and the counts are exact: how far is the fullest server above the average of 1,000? Then servers finish work at 80% load, and we look at the longest queue, once with live data and once with data that is refreshed only every 1,000 requests:

| Rule | Above the average | Longest queue, live data | Longest queue, old data |
|---|---|---|---|
| Random | +77 | 23 | 19 |
| Two choices | +2 | 3 | 19 |
| The very least loaded | 0 | 1 | **987** |

The last cell is the lesson. If ten balancers all know the same "least loaded" server from data that is a second old, **all** send there. This is called herding. Two random choices give almost the full advantage with fresh data. With old data they are no better than random here, but they never pile everything on one. In nginx: `random two least_conn;`. Envoy's least-request policy also takes two by default.

## Health checks
| | Active | Passive |
|---|---|---|
| How | The balancer calls `/health` every few seconds | It counts errors of real requests |
| Finds | Dead servers, also without traffic | Servers that fail on real work |
| Misses | Gray failures | Everything while there is no traffic |

nginx open source does passive checks: after 1 failure (`max_fails`) in 10 s (`fail_timeout`) it leaves the server out for 10 s.

Two questions need two answers. *Liveness*: is the process stuck, so that a restart helps? *Readiness*: should it get traffic now? If liveness checks the database, a slow database restarts **all** your servers, and the cold start makes it worse.

And a limit: if more than about half seem ill, send to all again. Envoy calls it the panic threshold, 50% by default.

## Coming and going without errors
```timeline
unit s
Old server: 0-10 serves; 10-15 not ready, still serves; 15-40 finishes the open ones; 40-42 ends
New server: 0-8 starts; 8-30 share grows slowly; 30-42 full share
```

**Draining**, in the right order:

1. The server reports "not ready" but **goes on serving**. Balancers need some seconds to notice.
2. After that, it stops accepting new work and finishes what is open, with a time limit (30 s, say).
3. It closes connections and ends.

The common mistake is to end at once on `SIGTERM`. Then every deployment causes a short row of 502s.

**Slow start**: a new process has empty caches, no open connections and code that is not compiled yet (Java's JIT). With least connections it looks wonderfully empty and gets everything at once. So its share grows over 30 s or so.

## Connection reuse and the 502 riddle
Balancers keep connections to servers open, because each new one costs one round trip, and more with TLS. nginx does it by default only since version 1.29.7. Before that you had to configure `keepalive`.

There is a race:

```seq
Balancer -> App: request on an old connection
App --> Balancer: FIN, "idle for 60 s, I close"
note: Both crossed on the way. The app never read the request
Balancer --> Client: 502
```

It shows as rare 502s at quiet times, and the app has no log line. The rule: **the server's idle timeout must be longer than the balancer's** (balancer 60 s, app 75 s). Then only the balancer closes.

## Failure of the balancer
| What fails | Effect | Defence |
|---|---|---|
| One L7 node | Its open requests break | Clients retry idempotent requests |
| All of one L4 pair | The address is silent | A shared address that another node takes over (VRRP), or several active nodes among which the routers divide the connections (ECMP) |
| The control plane (the part that hands out server lists and settings) | No changes any more, but the **last configuration works** | Keep it apart from the data plane, the part that forwards the requests. Never delete the list because the source is silent |
| Split between balancer and half of the servers | Half looks dead | The rest must carry it, or shed load |

## Service discovery and mesh
**Discovery** answers: where is `payments` right now?

| Way | Who chooses | Delay after a crash |
|---|---|---|
| DNS | The client, from a list | The TTL, and some programs cache longer. Old Java setups cached for ever |
| Registry (Consul, etcd) and client library | The client, informed by a watch | About a second |
| Kubernetes Service | Rules in the kernel, per connection | Seconds, after the readiness check fails |
| Sidecar or node proxy (**mesh**) | The proxy, per request | About a second |

A **service mesh** puts a proxy next to each service. A control plane sends them routes, certificates and limits. You get mutual TLS, retries and metrics without changing code, for all languages. You pay with two more hops per call, memory for each proxy, and one more system that can fail. For five services a library is enough.

> Likely next question: "Is the load balancer a single point of failure?" The box is, the function need not be. Two or more nodes share one address through VRRP, ECMP or anycast, and DNS lists several sites.

```real
Where: A ticket shop runs 24 app servers behind two L7 balancers, with "least connections".
Problem: One server lost its database password after a deployment. It answered each request with a 500 in 2 ms. It always had the fewest open requests and attracted most of the traffic: 1 of 24 servers broke 70% of the requests.
Fix: Count errors as load, or take out servers whose error rate is far above the group (outlier detection), with an upper limit for the number removed.
Problem: Deployments at noon always gave about 300 errors, although "zero downtime" was configured. The containers stopped at once when they received the signal, while the balancers still sent requests for 4 seconds.
Fix: On the signal, first report "not ready", wait 10 seconds, then stop accepting, then finish the open requests. The balancer retries `GET` once on another server.
```

@@lesson Rate limiting, every algorithm
A **rate limiter** answers one question per request: may this caller go on now? It protects the servers from too much, one customer from another, and your bill from a runaway script. The design as a system is in "Distributed rate limiter" in Case Studies. Here we compare the algorithms, trace the errors, and make it work on many servers.

## The five algorithms
All with the limit "100 per minute".

| Algorithm | Stored per caller | How it decides | Weak point |
|---|---|---|---|
| **Fixed window** | 1 number | Count per clock minute | Twice the limit at the edge |
| **Sliding log** | 1 time per request | Count the times of the last 60 s | Memory: 100 entries per caller |
| **Sliding counter** | 2 numbers | Previous window weighted plus current one | Assumes an even spread |
| **Token bucket** | 2 numbers: tokens, time | Refills steadily, each request takes one | A full bucket allows a burst on top |
| **Leaky bucket** | A queue, or 2 numbers | Requests leave at a steady rate | Bursts wait or are refused |

### The edge problem
A client sends 100 requests in second 59 and 100 more in second 60:

```timeline
unit s
Fixed window 1: 0-59 quiet; 59-60 100 allowed
Fixed window 2: 60-61! 100 allowed; 61-120 refused
```

200 requests in two seconds, and each window counted correctly. I sent exactly this burst through five small implementations:

```bars
Fixed window: 200 allowed
Token bucket, size 100: 103 allowed
Sliding counter: 101 allowed
Sliding log: 100 allowed
Token bucket, size 20: 23 allowed
```

The token bucket allows its size plus the refill during the burst: 100 / 60 = 1.67 per second, in 2 seconds about 3 more.

### The sliding counter, worked out
Limit 50 per minute. In the last minute there were 42, in the current one 18 so far, and 15 seconds of it have passed. So the sliding minute still covers 45 of the last 60 seconds:

```
rate = 42 x (60 - 15) / 60 + 18 = 42 x 0.75 + 18 = 49.5   -> just allowed
```

It is an estimate, because it assumes that the 42 were spread evenly. Cloudflare measured it on 400 million requests from 270,000 sources: 0.003% were wrongly allowed or refused.

### Token bucket, traced
Imagine a bucket with room for 5 tokens. Two new ones fall in per second, and when it is full, the rest is lost. Each request takes one token out. If the bucket is empty, the request is refused. So a caller who was quiet may send 5 at once, but in the long run only 2 per second. Full at the start:

| Time | Event | Tokens before | Decision | Tokens after |
|---|---|---|---|---|
| 0.0 s | 4 requests | 5 | All allowed | 1 |
| 0.1 s | 2 requests | 1.2 | First allowed, second refused | 0.2 |
| 0.5 s | 1 request | 0.2 + 0.4 × 2 = 1.0 | Allowed | 0 |
| 3.0 s | Nothing for 2.5 s | min(5, 0 + 5) = 5 | | 5 |

The wait after a refusal is (1 - tokens) / rate. At 0.1 s that is 0.8 / 2 = 0.4 s. This is the number for `Retry-After`, rounded up to whole seconds.

**Leaky bucket** as a queue gives an even output. Use it when the *receiver* needs a steady stream, for example a partner who allows 10 calls per second. For your own callers, the token bucket is friendlier.

## On many servers
| Way | How | Exact? | Delay |
|---|---|---|---|
| Each server alone | Limit / number of servers | No, if the traffic is uneven | None |
| **Shared store** | Redis, one atomic script per request | Yes | One round trip, about 0.5 ms |
| Local with sync | Count locally, exchange sums every second | Up to a second too generous | None |
| Quota | Each server fetches 50 tokens at once from the store | Nearly | Seldom |
| Same caller to the same server | Hash of the API key at the balancer | Yes, until servers change | None |

### Why it must be atomic
```seq
Gateway 1 -> Redis: GET tokens
Redis --> Gateway 1: 1
Gateway 2 -> Redis: GET tokens
Redis --> Gateway 2: 1
note: Both see the last token and both allow
Gateway 1 -> Redis: SET 0
Gateway 2 -> Redis: SET 0
```

Redis runs a script as one step, nothing comes between. This is the complete bucket:

```lua
-- KEYS[1] bucket, ARGV: size, refill per second, cost
local size = tonumber(ARGV[1])
local rate = tonumber(ARGV[2])
local cost = tonumber(ARGV[3])
local t    = redis.call('TIME')                       -- one clock for all gateways
local now  = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local b    = redis.call('HMGET', KEYS[1], 'tokens', 'at')
local tokens = tonumber(b[1]) or size                 -- a new caller starts full
local at     = tonumber(b[2]) or now
tokens = math.min(size, tokens + math.max(0, now - at) * rate / 1000)
local wait = 0
if tokens >= cost then tokens = tokens - cost
else wait = math.ceil((cost - tokens) * 1000 / rate) end
redis.call('HSET', KEYS[1], 'tokens', tokens, 'at', now)
redis.call('PEXPIRE', KEYS[1], math.ceil(size * 1000 / rate) + 1000)
return { wait == 0 and 1 or 0, wait }                 -- allowed?, wait in ms
```

Line by line: `TIME` avoids the clocks of the gateways. `math.max(0, ...)` protects against a clock that went back after a failover. The key expires when the bucket would be full again, so idle callers cost no memory. The wait is returned in whole milliseconds, because Redis cuts off the decimals of a Lua number. (I ran this script in a Lua interpreter with a small stand-in for Redis, not on a real Redis server.)

A **pipeline** is not enough: it sends commands together, but others can run in between. `INCR` plus `EXPIRE` for a fixed window has a trap too: a crash between them leaves a counter that never expires, and the caller is blocked for ever. Put both in one script.

## When something breaks
| Failure | Effect | Answer |
|---|---|---|
| Redis is slow | Each request waits for the limiter | A timeout of about 10 to 20 ms, then decide without it |
| Redis is down | No shared count | **Fail open** (let requests pass) with a local emergency limit for normal APIs. **Fail closed** (refuse) for login and one-time codes |
| Redis fails over | The last counts are missing | Some requests too many for a moment. Accept it |
| Split: half the gateways cannot reach it | These use the local limit | The total may reach about double. Plan for it |
| Gateway crashes after the script | A token is spent, no request happened | Harmless |
| One very hot key | One Redis node is busy | Fetch quotas in blocks, or refuse locally for the `wait` time that Redis has given |

The last idea is worth a sentence in an interview: once a caller is refused, the gateway knows for how long. It can refuse further calls **without asking Redis**. An attacker then costs you almost nothing.

## Limits other than per second
- **Concurrency limit**: at most 20 requests *open* at the same time per caller. It protects better against slow, expensive calls. Count up at the start and down at the end, with an expiry time in case the server dies in between.
- **Cost**: a search costs 10 tokens, a lookup 1.
- **Several levels**: per user, per company, for the whole system. A request must pass all.

Tell the caller what is happening: status 429, `Retry-After`, and what remains. A client that knows the wait does not need to guess and hammer.

> Likely next question: "Is a rate limiter a protection against overload?" Only partly. A thousand well-behaved callers, each under their limit, can still be too much together. For that you need load shedding, in the next lesson.

```real
Where: A map service sells an API. Free users get 60 calls per minute, companies up to 50,000.
Problem: A company calls from a job that starts each hour. At 10:00:00 it sends its whole minute's quota in one second. Every caller is within the limit, and the servers are overloaded at each full hour.
Fix: Two buckets: 50,000 per minute, and in addition 1,500 per second with a small size. The error message names the bucket that refused. The jobs of the company now start at a random second.
Problem: Redis hung for 8 seconds, and the gateway waited without a timeout. The limiter, meant to protect the API, took the whole API down.
Fix: 15 ms timeout, then a local limit. A test in the staging system blocks the connection to Redis once a week.
Story: Cloudflare compared the methods for its network. A fixed window lets bursts through at the edge, and a log of every request needs too much memory and work. It chose the sliding counter: on 400 million requests from 270,000 sources, 0.003% were decided wrongly. | https://blog.cloudflare.com/counting-things-a-lot-of-different-things/
```

@@lesson Overload and resilience: retries, breakers, shedding, cells
Timeouts, backoff, the breaker states and bulkheads are introduced in "Resilience patterns" in Microservices. This lesson does the arithmetic: how a small fault becomes an outage that does not end, and which defence breaks which loop.

## Retry amplification
The app calls the gateway, the gateway calls the order service, and that calls the database. Suppose the database always fails, and each of the three callers tries 3 times. The order service makes 3 calls. The gateway lets it do this 3 times, and the app starts everything 3 times. That is 3 x 3 x 3 = 27 database calls for one click. In general, L layers with A attempts make A^L calls. Amazon's example has five layers and gives 3^5 = 243.

It is less dramatic while only some calls fail. With three layers of three attempts, calculated:

| Share of failing calls at the bottom | Calls per click | Clicks that succeed |
|---|---|---|
| 0% | 1.00 | 100% |
| 10% | 1.11 | 100% |
| 50% | 2.00 | 100% |
| 90% | 9.4 | 94% |
| 100% | 27.0 | 0% |

This is the treacherous part. **At 10% errors, retries look like a gift.** They add load exactly when the errors come from too much load.

## A retry budget
A budget limits retries to a share of the normal traffic. Google's SRE book describes a limit of 10% per client, plus at most 3 attempts per request.

```python
import random
random.seed(5)

class Budget:                      # each request earns 0.1 token, each retry costs 1
    def __init__(self, ratio=0.1, cap=10): self.ratio, self.cap, self.t = ratio, cap, cap
    def earn(self): self.t = min(self.cap, self.t + self.ratio)
    def spend(self):
        if self.t < 1: return False
        self.t -= 1; return True

def run(fail, budget, n=100_000):
    calls = ok = 0
    for _ in range(n):
        if budget: budget.earn()
        for attempt in range(3):
            if attempt and budget and not budget.spend(): break
            calls += 1
            if random.random() >= fail: ok += 1; break
    return f"{calls/n:.2f} calls per request, {ok/n:6.1%} ok"

for fail in (0.01, 0.5, 1.0):
    print(f"{fail:4.0%} fail | 3 attempts: {run(fail, None)} | with budget: {run(fail, Budget())}")
```

Its output, in short:

| Failing calls | 3 attempts, no budget | With a 10% budget |
|---|---|---|
| 1% | 1.01 calls per request, 100% ok | 1.01 calls, 100% ok |
| 50% | 1.75 calls, 87.4% ok | 1.10 calls, 54.9% ok |
| 100% | 3.00 calls, 0% ok | 1.10 calls, 0% ok |

With few errors, the budget changes nothing. In an outage, the load grows by 10% instead of 200%. The middle row shows the price: some requests fail that a retry would have saved.

**Jitter** solves another problem: when everybody fails at the same moment, everybody retries at the same moment. Choose the wait at random between 0 and the current maximum. Use it also for timers, cache expiry and cron jobs.

## Metastable failure: why it stays broken
A **metastable failure** is an overload that keeps itself alive after its cause has gone. It needs a system that runs near its limit, a **trigger** (a short spike) and a **loop** that sustains it. The lesson "Cold start, cache dependence and metastable failure" in Caching in Systems: From App Memory to CDN shows the version with a cache. Here is the one with retries.

One server handles 100 requests per second. The normal load is 80. In second 10 come 400 extra requests, once. Clients give up after 2 s and try up to 3 times. The server does not notice that a client has left, and works through its queue in order. Useful answers per second in my simulation:

| Second | No retries | 3 attempts | 3 attempts, server drops expired requests |
|---|---|---|---|
| 5 | 80 | 80 | 80 |
| 10 (spike) | 100 | 100 | 100 |
| 12 | 0 | 0 | 100 |
| 20 | 0 | 0 | 80 |
| 30 | 80 | **0** | 80 |
| 89 | 80 | **0** | 80 |

Without retries the server needs some 20 seconds to work off the queue. With retries it **never** comes back. The clients now send 240 per second instead of 80, the queue grows, and each request is older than 2 s when its turn comes. The server is 100% busy and 0% useful.

```graph
node Clients 0 0 users
node Queue 1 0 queue
node Server 0.5 1 server
Clients -> Queue
Queue -> Server
Server -> Clients
step Normal. 80 requests arrive per second, and the server can do 100. Nobody waits long. | Clients -> Queue: 80 per s | Queue -> Server: 80 per s | Server -> Clients: 80 answers
step The trigger: 400 extra requests, once. After this second, 380 are waiting. That is almost 4 seconds of work. | Clients -> Queue: 80 + 400 extra | Queue: *380 waiting
step Most clients give up after 2 s. The server does not notice it, and their requests stay in the queue. | Clients: !gave up | Queue: !old ones
step The clients try again, up to 3 times. Now 240 requests arrive per second instead of 80. The queue grows. | Clients -> Queue: 240 per s | Clients: !retry | Queue: !old ones, !and repeats
step The server works all the time, but each request is older than 2 s when its turn comes. No answer is useful. | Queue -> Server: 100 per s | Server -x Clients: too late | Server: !100% busy, !0 useful
step The extra requests are long gone, but the retries keep the queue full. At second 89, it is still the same. | *Queue | *Clients
step The same spike with one change: the server drops every request that has expired. That costs almost no time. | Clients: - | Clients -> Queue: 80 + 400 extra | Queue: ~expired: dropped, *fresh ones | Server: *drops expired
step It works only on requests that somebody waits for. The answers are in time, and the retries stop. | Queue -> Server: fresh ones | Server -> Clients: 80 answers | Queue: - | Server: *only useful work
```

Look at the third column: the only change is one `if` in the server, "drop what nobody waits for". That breaks the loop.

**Getting out** of such a state needs a strong push: cut the traffic far below normal, let the queue empty, and let users back in steps. Restarting alone usually fails, because the retries are still there.

## Load shedding and backpressure
**Load shedding**: refuse early and cheaply what you cannot finish in time.

1. **Limit the queue** by the time you can wait. With 100 per second and 200 ms of patience, a queue of 20 is right, not 10,000.
2. **Check the deadline** when taking a request from the queue.
3. **Newest first** (LIFO) during overload: the newest request still has a waiting user, the oldest probably not.
4. **Refuse by importance.** Google uses four classes, from `CRITICAL_PLUS` to `SHEDDABLE`. The class is set at the edge and passed along.
5. **Protect the health check.** If it is shed too, the balancer removes the server, and the others get even more.

**Backpressure** is the same idea between parts that know each other: a full bounded queue makes the sender wait. TCP does it with its window, Kafka consumers by pulling. The limits have to go back all the way to somebody who can wait or say no. An unlimited queue in the middle destroys the signal.

**Adaptive throttling** lets the *client* shed. It counts its requests and the accepted ones over two minutes and refuses new ones by itself with the probability

```
p = max(0, (requests - 2 x accepts) / (requests + 1))
```

As long as at least half of the requests are accepted, the result is 0, and the client refuses nothing. With 1,000 requests and 300 accepted: (1000 - 600) / 1001 = 40%. The server is spared even the work of refusing.

## Circuit breaker: the questions behind the picture
- **What is counted?** The error *rate* over a window with a minimum number of calls. One error of one call is not 100%.
- **Which errors?** Timeouts and 5xx. Not 404 or 422, these are correct answers.
- **For what?** Per target, better per shard. One breaker for a sharded database shuts out all customers if one shard of 20 is ill.
- **Half-open**: let few calls through, not all at once.
- **What then?** An open breaker needs an answer: cached data, a queue, or an honest error.

A breaker adds a second mode to your system, seldom tested. Many teams at large companies prefer retry budgets, which act smoothly. Know both.

## Bulkheads, sized with Little's law
A **bulkhead** gives each target its own small pool of threads, so that one slow target cannot use up all of them. How big must the pool be? Requests in progress = rate × time. Recommendations get 50 calls per second at 40 ms: 2 threads are busy on average. When they slow down to 5 s, they would need 250. With an own pool of 10, the eleventh call fails at once, and checkout notices nothing.

| Runtime | Bulkhead |
|---|---|
| Java | An own thread pool, or a `Semaphore`. With **virtual threads**, the semaphore is necessary: threads are no longer the limit |
| Python asyncio | `asyncio.Semaphore(10)` per target |
| Go | A buffered channel as a counter |
| C++ | `std::counting_semaphore`, or a pool of connections |

## Cells and shuffle sharding
A **cell** is a complete small copy of the system: servers, database, queues, for a part of the customers. A bad deployment or a poisonous request then hurts one cell. With 20 cells that is 5% of the customers.

**Shuffle sharding** gets much more out of the same machines. Each customer receives a random *combination* of workers. With 8 workers and 2 each there are 28 combinations. A customer who sends a killer request takes down their own two workers. What of the others?

| Workers shared with that customer | Share of all combinations | Effect |
|---|---|---|
| None | 15 of 28 = 53.6% | None |
| One | 12 of 28 = 42.9% | Half the capacity, retries reach the other worker |
| Both | 1 of 28 = 3.6% | Down |

With four fixed pairs, 25% of the customers would be down. With **100 workers and 5 each**, there are 75,287,520 combinations. 77.0% share no worker with that customer, 21.1% one, 1.8% two, 0.06% three, and fewer than one in a million all five.

```bars
max 100
4 fixed pairs: 25 % of customers down
8 workers, choose 2: 3.6 % down
100 workers, choose 5: 0.0001 % down (rounded up)
```

It only works if the client or router tries another worker of the customer's set, and if the workers share nothing else. A common database makes it useless.

## Crash, slow and split at a glance
| Fault of a dependency | What protects you |
|---|---|
| Crashed (refuses at once) | Retry elsewhere, breaker |
| Slow | Timeout, bulkhead, shedding. **The most dangerous one** |
| Cut off | Timeout, breaker, stale data |
| Returns under full load | Slow start, retry budget, jitter |

> Likely next question: "Do you add a retry here?" Ask back: is the call idempotent, is there another layer that already retries, and what is the budget? Without the third answer, the retry can turn a small fault into an outage.

```real
Where: A bank app. The start page calls accounts, cards, offers and a fraud service. All run at about 70% load at lunchtime on payday.
Problem: A switch was restarted, and 5 seconds of requests were lost. The app, the gateway and the services each tried three times. The accounts service got ten times its load and stayed down for 50 minutes, although the network was fine again after 5 seconds.
Fix: Retries only in the gateway, with a 10% budget. The services drop requests whose deadline has passed. For the restart there is a switch that lets in 10%, 25%, 50% of the users.
Problem: One customer with 80,000 standing orders opened a page that needed 40 s of CPU. The customer pressed reload. One by one, all 12 servers were busy with this one page.
Fix: A limit of 2 open requests per customer, a limit on rows per page, and shuffle sharding: each customer can reach only 3 of the 12 servers.
```

@@lesson More than one region, and how to test all this
A **region** is a group of data centres in one area, a **zone** is one of them with its own power and network. Zones are about 1 ms apart, so synchronous copies are cheap. Regions are tens of ms apart. This one number decides the whole lesson.

```
Light in glass fibre: about 200,000 km/s
Frankfurt to Virginia: about 6,500 km -> 33 ms one way, 65 ms there and back, at best
Real networks need more: they do not follow a straight line
```

No product removes this. A write that must be safe in two regions takes at least one such round trip.

## RPO and RTO
- **RPO** (recovery point objective): how much data may be lost, measured in time.
- **RTO** (recovery time objective): how long the service may be down.

An example: the last copied write is from 11:58, the region dies at 12:00, and the service is back at 12:30. Two minutes of data are lost, and users waited 30 minutes. RPO and RTO are the limits that you promise for these two numbers.

| Design | RPO | RTO | Cost |
|---|---|---|---|
| Backup in another region | Hours | Hours to days | Storage only |
| **Pilot light**: database copy runs, servers are off | Seconds | 10 to 60 min | Small |
| **Warm standby**: everything runs, but small | Seconds | Minutes | Medium |
| **Active-active** with asynchronous copies | Seconds | Seconds to minutes | Double |
| **Synchronous over three regions** | 0 | Seconds | Double or more, and slow writes |

With an asynchronous copy, RPO is the **lag at the moment of the accident**, not on a quiet afternoon. Before a region dies, the network is often bad, and the lag grows. Alert on it.

## Active-passive: the failover, with every trap
```timeline
unit min
Region 1: 0-10 serves; 10-60! lost
Decision: 10-18 is it really the region?
Region 2: 18-22 stop copying, promote; 22-30 start more servers; 30-60 serves
```

| Step | Trap |
|---|---|
| Decide | Automatic or by a person? A wrong failover costs data. Many teams let a person press **one** button |
| Fence region 1 | It may be alive but cut off. Its database must stop writing by itself when it loses contact |
| Promote | The last seconds of writes are missing. Save the end position of the log for the later comparison |
| Capacity | Region 2 needs servers **now**, and everybody else in the region wants them too. Reserve them |
| Switch users | DNS with a short TTL, or anycast. Some clients keep old addresses for hours |
| Secrets, limits, partner lists | "The partner allows only the addresses of region 1" is found out on that day |
| Go back | Region 1 has old data. Rebuild it as a copy, then a planned switch at night |

A standby that is never used does not work. Switch over **on purpose**, for example every quarter, and live in the other region for a week.

## Active-active without conflicts
Three patterns, from simple to hard:

1. **Read local, write home.** All reads near the user, all writes to one region. Good for content, bad for write-heavy use.
2. **Home region per user.** Asha's data is written only in Mumbai, Ben's only in Frankfurt. No conflicts. If Mumbai fails, its users move to another region, with an epoch per user group. That is failover in small portions.
3. **Write everywhere.** CRDTs, last write wins or a merge, only for data where this is right. See the lesson on many writers.

```graph
node Asha 0 0 user
node Ben 0 1 user
node Mumbai 1 0
node Frankfurt 1 1
node DB home IN 2 0 store
node DB home EU 2 1 store
Asha -> Mumbai
Ben -> Frankfurt
Mumbai -> DB home IN: writes
Frankfurt -> DB home EU: writes
DB home IN -> DB home EU: async copy
DB home EU -> DB home IN: async copy
```

What does not split: a global unique name, a global stock number, a global limit. Give each of them **one** home, or hand out quotas per region.

**Split between the regions:** with home regions, both sides go on for their own users. Asha cannot send money to Ben at once; it becomes a pending transfer. That is honest, and most users never notice.

## Capacity
Two active regions at 60% load each cannot replace each other: 120% on one. With two, each may run at most at 50%, with three at most at 66%. "We are active-active" is worth nothing without this sentence.

## Data residency
Laws or contracts may demand that personal data stays in a country or region. That affects more than the main database:

- **Copies**: replicas, backups, search index, analytics, logs, error reports with user data.
- **Global tables** should hold only an ID and the home region: `user 81 → EU`. The gateway looks this up and forwards.
- **Support staff** in another country who open the record may already count as a transfer.
- **Encryption with a key per region** helps to delete and to separate, but the lawyer decides whether it is enough.

Ask for it in the requirements. Adding it later means resharding by country.

## Testing: why normal tests are not enough
The errors of this whole topic need a rare **order** of events: a pause here, a lost packet there. A normal test sees one order, always the same friendly one.

| Method | What it does | Finds |
|---|---|---|
| **Fault injection** (regular tests of this kind, also in production, are called **chaos engineering**) | Stop processes, cut the network, fill the disk, delay packets (`tc netem`), jump the clock, in staging and carefully in production | Missing timeouts, wrong settings, untested failover |
| **Jepsen** | Real cluster, random operations, injected faults. It records every start and end, then checks if a legal order **exists** | Broken promises: lost writes, stale reads |
| **Deterministic simulation** | All nodes in one process, with simulated network, disk and clock from one random seed | Rare orders. Every error can be repeated with the seed. FoundationDB is the famous example |
| **Model checking** (TLA+) | Describes the design, not the code, and tries all states up to a size | Design errors, before a line of code exists |

**TLA+** is a language for describing a system as a state and its allowed steps, plus rules that must always hold ("never two leaders in one term"). A checker walks through all reachable states of a small model, three nodes and two writes, say, and shows the shortest path to a broken rule. Engineers at Amazon have written that they use it for S3, DynamoDB and other services, and that it found subtle design errors which long testing and careful proofs had missed. It checks your idea. Your code can still be wrong.

The principle fits into a page. This program tries **every** order of events for two workers and one lease:

```python
def explore(fencing):
    """Try EVERY order of events for two workers and one lease. Return the shortest bad history."""
    start = dict(a="idle", b="idle", owner=None, token=0, ta=0, tb=0, high=0, value=None)
    level = [(start, [])]
    while level:
        nxt = []
        for s, path in level:
            moves = []
            for me, other, t in (("a", "b", "ta"), ("b", "a", "tb")):
                if s[me] == "idle" and s["owner"] is None:
                    moves.append((f"{me} gets the lease", {me: "working", "owner": me, "token": s["token"] + 1, t: s["token"] + 1}))
                if s[me] == "working":
                    if fencing and s[t] < s["high"]: moves.append((f"{me} is refused", {me: "done"}))
                    else: moves.append((f"{me} writes", {me: "done", "value": me, "high": max(s["high"], s[t]),
                                        "bad": s[t] < s["high"], "owner": None if s["owner"] == me else s["owner"]}))
            if s["owner"]: moves.append((f"lease of {s['owner']} expires", {"owner": None}))
            for name, change in moves:
                n = {**s, **change}
                if n.get("bad"): return path + [name]       # an older owner overwrote a newer one
                nxt.append((n, path + [name]))
        level = nxt
    return "no bad history exists"

print("without fencing:", explore(False))
print("with fencing:   ", explore(True))
```

```
without fencing: ['a gets the lease', 'lease of a expires', 'b gets the lease', 'b writes', 'a writes']
with fencing:    no bad history exists
```

Nobody told the program about pauses. It found the scenario of the first lesson by itself.

## Start small
You do not need Jepsen on the first day. In this order: a test that kills the process between two steps (as in the lesson on idempotency), a proxy that adds 2 seconds to each dependency, one practised database failover, one hour per month in which somebody switches something off and the others find it.

> Likely next question: "Would you test in production?" Yes, small and announced: one server, one percent, with a stop button and people watching. First in staging. Some faults, such as real traffic plus a real failover, exist only in production.

```real
Where: An insurance company with its main system in Frankfurt and a "disaster recovery site" in Ireland. An auditor asks for proof that it works.
Problem: At the first real exercise, the application in Ireland started and could not read the documents. They were encrypted with a key that existed only in Frankfurt. The promised RTO was one hour. It took nine.
Fix: The exercise takes place every three months, with a list of everything the system needs: keys, certificates, partner addresses, DNS rights, people with access. What was found last time is checked first.
Problem: Replication lag was 2 seconds on average, and the contract said "RPO 5 seconds". Each night during the import it was 14 minutes, and nobody knew.
Fix: Measure lag continuously and judge it by its worst value. The import now writes in small portions and waits when the lag passes 4 seconds.
```

@@lesson Six real outages, read as design lessons
Each of these companies published what happened. We read each one in the same way: trigger, mechanism, why the defences failed, lesson. Watch for the pattern: the **trigger** is small and ordinary. The mechanism behind it does the damage.

## 1. GitHub, 21 October 2018: consensus on the leader, not on the data
**Trigger.** During maintenance, the connection between the network hub and the main data centre on the US East Coast was cut for **43 seconds**.

**Mechanism.** GitHub's failover tool, Orchestrator, uses Raft. Its nodes on the West Coast and in the public cloud had a majority, declared the East primaries lost, and promoted databases in the West. But MySQL copied **asynchronously**. The last writes in the East had not arrived in the West.

```timeline
unit s
Network: 0-43! East cut off; 43-100 connected
East databases: 0-43 last writes stay here only; 43-100 no longer primary
West databases: 0-20 replicas; 20-100 primaries, new writes
```

(The second at which the promotion happened is drawn as an example.) After 43 seconds, both sides had writes that the other lacked. One of the busiest clusters had 954 such writes. Switching back would have thrown away the new ones, so GitHub decided for the data and against speed. Backups of several terabytes were restored, and the service was degraded for 24 hours and 11 minutes.

**Why the defences failed.** Each part worked as configured. But the vote decided only *who* is leader. No vote ensured that this leader *has* everything. And the applications in the East could not work well with databases a continent away.

**Lesson.** A failover may choose only a node that surely has all confirmed writes, or you accept loss on purpose. Limit automatic failover to nearby places. GitHub afterwards configured Orchestrator not to promote across regions. And for a short network break, waiting is sometimes cheaper than acting.

## 2. Amazon S3, 28 February 2017: the restart that nobody had practised
**Trigger.** An engineer wanted to remove a few servers of a billing system, following an established procedure. One input was wrong, and a much larger set was removed.

**Mechanism.** Among them were servers of the **index** (where is each object?) and of **placement** (where does a new one go?). Both lost so much capacity that they had to be restarted completely. The index had not been fully restarted in the larger regions for years, and it had grown a lot. The command ran at 9:37 PST. Reading worked again at 12:26, everything at 13:54.

**Why the defences failed.** The tool did what it was told, at once, without a lower limit. The status page itself needed S3, so it could not be updated for about two hours.

```graph
node Status page 0 0
node EC2 launches 0 1
node Lambda 0 2
node S3 1 1 bad
node Index 2 1 bad
Status page -> S3: needs
EC2 launches -> S3: needs
Lambda -> S3: needs
S3 -> Index: needs
```

**Lesson.** Tools that remove capacity need a speed limit and a floor ("never below N"). Practise the **cold start** of each system in its present size. Split large systems into cells, so that a restart stays small. Status and alarm systems must not depend on what they watch.

## 3. Facebook, 4 October 2021: a health check that removed the whole company
**Trigger.** A command that was meant to measure the capacity of the backbone took down **all** backbone connections. A checking tool should have stopped it, but had a bug.

**Mechanism.** The DNS servers stand in small sites near the users. If they cannot reach the data centres, they consider themselves unhealthy and withdraw their BGP routes, the announcements that tell the internet how to reach them. That is sensible when *one* site is ill. Two sites are enough to see the problem:

```graph
node Users 0.5 0 users
node DNS site 1 0 1 server
node DNS site 2 1 1 server
node Data centres 0.5 2 building-2
Users -> DNS site 1
Users -> DNS site 2
DNS site 1 -> Data centres
DNS site 2 -> Data centres
start DNS site 1: route announced
start DNS site 2: route announced
step Normal. Each DNS site can reach the data centres, so it announces its route and answers users. | DNS site 1 -> Data centres: check | DNS site 2 -> Data centres: check | Users -> DNS site 1: find the site
step What the check is made for: one site loses its line. It withdraws its route, and users go to another site. | DNS site 1 -x Data centres: check | DNS site 1: !route withdrawn | Users -> DNS site 2: find the site
step The line works again, and the route is back. Nobody noticed anything. | DNS site 1 -> Data centres: check | DNS site 1: route announced
step Now a command takes down the whole backbone. No DNS site can reach the data centres. | Data centres: !backbone down | DNS site 1 -x Data centres: check | DNS site 2 -x Data centres: check
step Each site does the same sensible thing, and together it is a disaster: all routes disappear at once. | DNS site 1: !route withdrawn | DNS site 2: !route withdrawn
step The DNS servers still run, but nobody can find them. No DNS means no service, and no internal tools either. | Users -x DNS site 1: find the site | Users -x DNS site 2: find the site | Users: !nothing works
```

**Why the defences failed.** The normal access and the emergency network were both down, and the internal tools needed the same DNS. Engineers had to go into the buildings, which are protected against exactly that. Coming back had its own risk: power use had dropped by tens of megawatts per data centre, so services were returned step by step.

**Lesson.** A health check that lets a node remove **itself** must ask: what if everybody does this at the same time? Keep a minimum in service (fail open). Keep an emergency access that shares nothing with production. Plan the return, not only the outage.

## 4. Roblox, October 2021: one cluster for everything
**Trigger.** A new streaming feature in Consul was switched on for the traffic routing service, just as the number of nodes was raised by half.

**Mechanism.** Two faults together. Under very high read **and** write load, streaming made many threads fight for one Go channel (a queue between threads), which blocked writes. And the store of the Raft log, BoltDB, had a file of 4.2 GB with only 489 MB of real data. The list of free pages was 7.8 MB, and it was written again with **every** append, although that append was 16 kB or less.

```bars
log
Data per append: 16 kB
Also written each time: 7800 kB
```

Half of the writes to the key-value store took about 2 seconds or longer, where under 300 ms was normal. Service discovery, health checks, the scheduler and secrets depended on this one Consul cluster. Players were locked out for 73 hours.

**Why the defences failed.** Raft survives dead nodes, not slow ones. Replacing the hardware did not help. New machines with 128 cores made the contention **worse**. The monitoring itself depended on Consul, so the engineers were half blind.

**Lesson.** Consensus clusters hold small, important data. Give separate jobs separate clusters. Monitoring must not depend on the monitored. The return was careful: empty caches were filled first, then players were let in by DNS in steps of about 10%.

## 5. Cloudflare, 2 November 2020: a switch that was half broken
**Trigger.** A network switch failed **partly** for six minutes. Its control protocols worked, so the servers kept using it, but it did not forward all packets.

**Mechanism.** In a three-node etcd cluster, node 1 could reach node 2, but not the leader, node 3.

```graph
node Node 1 0 0
node Node 2 1 1
node Node 3 leader 2 0
Node 1 -> Node 2: vote for me
Node 1 --> Node 3 leader: broken
Node 2 -> Node 3 leader: fine
```

Node 1 heard no heartbeat and started one election after another. Node 2 kept voting for node 3. No stable leader for all resulted, and the cluster accepted no writes. The database failover depended on this cluster. It promoted new primaries correctly, but because of a defect all replicas had to be rebuilt afterwards. The login database without its replicas could not carry the load. API and dashboard were affected for 6 hours and 33 minutes.

**Why the defences failed.** Every layer had a spare part. But a part that is *half* broken does not trigger the change to the spare one.

**Lesson.** Six minutes of network trouble became six hours, because of what came **after** the failover. Test the state after it: one primary, no replicas, full load. In Raft, pre-vote and check quorum help against such a node.

## 6. AWS, 19 and 20 October 2025: a missing fencing token
**Trigger.** One of three independent programs that write the DNS records of DynamoDB in `us-east-1` became unusually slow.

**Mechanism.** A *planner* makes numbered plans. Three *enactors* write them to DNS. Each checks at the start that its plan is newer than the current one.

```seq
Enactor 1 -> DNS: check: is plan 10 newer? Yes
note: Enactor 1 becomes very slow
Enactor 2 -> DNS: writes plan 20
Enactor 1 -> DNS: writes plan 10 (check is old)
Enactor 2 -> DNS: cleans up: plan 10 is very old, delete
note: The record is empty. Nobody finds DynamoDB
```

(The plan numbers are examples.) The old plan was active when it was deleted. The name had no addresses any more, and the state was so inconsistent that the automation could not repair it. People had to.

DNS was right again at 2:25 in the night. But the system that manages the servers of EC2 had lost its leases in the meantime. It tried to renew all of them at once, the attempts timed out, and new ones were queued: **congestive collapse**. At 4:14, engineers limited the incoming work and restarted parts of it. New servers could be started normally only in the afternoon.

**Why the defences failed.** Three copies of the enactor protect against a crash, not against a *slow* one. "Check first, write later" is not safe if any amount of time can pass in between.

**Lesson.** This is the first lesson of this topic in real life. The check must happen **in the same step** as the write: "set plan 10 only if the current one is lower". A cleaning job must never delete what is in use. And a system must be able to recover when *all* its clients return at once.

## The pattern
| | Small trigger | What multiplied it | Missing defence |
|---|---|---|---|
| GitHub | 43 s without network | Failover without all data | Limit failover to nearby copies |
| S3 | One wrong input | Restart of a grown system | Floor and speed limit, practised restart |
| Facebook | One command | All sites remove themselves | Minimum in service, independent access |
| Roblox | One new feature | One cluster for all | Separate clusters, independent monitoring |
| Cloudflare | Half a switch | Replicas had to be rebuilt | Test the state after failover |
| AWS | One slow process | Old write wins, then all return at once | Fencing, limited recovery |

Three questions follow for your own drawing. What happens if this part is **slow**, not dead? What happens if **all** nodes do the same sensible thing at once? And what does the way **back** look like?

> In an interview, one of these told in four sentences (trigger, mechanism, defence, what I would do) is worth more than ten product names.

```real
Where: A team lead uses these reports in a monthly meeting. One person explains one outage, then all ask: "Where do we have the same thing?"
Problem: After the S3 case, the team noticed that its own status page and its alarm messages ran in the same cluster as the product.
Fix: The status page moved to another provider. An outside check calls the product every minute and sends a message if it does not hear anything.
Problem: After the Facebook case, somebody tested what happens if the shared database is slow. All 30 servers reported "not ready" within 10 seconds, and the balancer had no targets left.
Fix: The readiness check tests only the server itself. The balancer keeps at least half of the servers, whatever the checks say.
Story: Amazon's report on October 2025 explains that the check for a newer plan was made at the start, and was out of date when the old plan was finally written. The automation was switched off worldwide until this race is fixed. | https://aws.amazon.com/message/101925/
```

@@lesson Two complete designs: failure at every arrow
Both designs exist in a shorter form in Case Studies ("Payment system and wallet with a ledger", "Chat application"). There the subject is the features. Here we take the drawing and stop at **every arrow**: slow, crashed, cut off, done twice.

## Design A: a payment service for shops
**Requirements.** Shops call `POST /payments`. We charge the card through a provider, write a ledger (a list of all movements of money), and tell the shop by webhook (a call from us to the shop's server). Never charge twice, never lose a payment, always be able to explain. A second provider takes over if the first fails.

**Estimate.** 20 million payments a day.

```
Average: 20M / 86,400 s   = 231 per second, peak x 5 = about 1,200
Storage: 20M x 1.5 KB     = 30 GB per day, about 11 TB per year
Provider call: 800 ms on average -> 1,200 x 0.8 = 960 calls open at the peak
```

**What follows.** 1,200 per second with several writes each is possible on one strong database, but 11 TB per year is not comfortable. So 256 slots by `shop_id`, at first on 4 databases, each with one synchronous copy in another zone. The 960 open calls must not hold database connections.

```graph
node Shop 0 0 user
node API 1 0
node Payments DB 2 0 store
node Provider 1 1
node Recovery job 2 1
node Relay 3 0
node Kafka 3 1 queue
node Webhook sender 3 2
Shop -> API: 1 pay, key
API -> Payments DB: 2 and 4
API -> Provider: 3 charge
Recovery job -> Payments DB: 6 stuck?
Recovery job -> Provider: 7 ask
Relay -> Payments DB: 5 read
Relay -> Kafka: 8 publish
Kafka -> Webhook sender: 9
```

### The state is the design
```graph
node CREATED 0 0
node SENT 1 0
node CAPTURED 2 0
node FAILED 1 1 bad
node UNKNOWN 2 1 bad
CREATED -> SENT: tx, then call
SENT -> CAPTURED: yes
SENT -> FAILED: declined
SENT -> UNKNOWN: timeout
UNKNOWN -> CAPTURED: found
UNKNOWN -> FAILED: declined or cancelled
```

```sql
CREATE TABLE payments (
  id uuid PRIMARY KEY, shop_id bigint NOT NULL, idem_key text NOT NULL, req_hash text NOT NULL,
  amount bigint NOT NULL, currency char(3) NOT NULL, status text NOT NULL,
  provider text, attempt int NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, idem_key));

-- arrow 4: result, ledger and event in ONE transaction
BEGIN;
UPDATE payments SET status = 'CAPTURED', updated_at = now()
 WHERE id = :id AND status IN ('SENT', 'UNKNOWN');            -- 0 rows: somebody was faster, stop
INSERT INTO entries (payment_id, account, amount)
VALUES (:id, 'provider:A', -:amount), (:id, 'shop:81', :amount);
INSERT INTO outbox (event_id, shop_id, type, payload) VALUES (:ev, 81, 'payment.captured', :json);
COMMIT;
```

The `WHERE status IN (...)` is what allows several writers. The API, the recovery job and the provider's own message may all bring the same news. The first one wins, the others change nothing.

### Every arrow
| Arrow | Slow or cut off | Crash in the middle | Twice |
|---|---|---|---|
| **1** Shop → API | The shop's timeout. It sends the same key again | Before arrow 2: nothing happened. After it: the row exists | `UNIQUE (shop_id, idem_key)`: same answer |
| **2** Insert `CREATED`, set `SENT` | Database not reachable: 503, **no call to the provider** | Nothing is stored, nothing is charged | Second insert waits, then sees the row |
| **3** Charge | Timeout after 10 s: `UNKNOWN`, answer 202 "pending" | The API dies: the row stays `SENT` | Provider key = payment ID |
| **4** Save the result | **The nasty one**: charged, but not saved. The row stays `SENT` | The same | The condition on the status |
| **5, 8** Relay | Events are late, nothing is lost | Between publish and mark: twice in Kafka | Consumer remembers the event ID |
| **6, 7** Recovery | It repeats the charge with the same key, or asks. No answer: again later, with backoff | The next run takes over | Several jobs: `FOR UPDATE SKIP LOCKED` |
| **9** Webhook | The shop's server is down for an hour: retries with backoff up to 3 days, one queue per shop | Sent, but not marked: sent again | The shop must check the event ID. Say so in the documentation |

### The hard questions
**May we go to provider B if A gives no answer?** Not for the same payment, as long as A is `UNKNOWN`. A may have charged. Switch **new** payments to B with a breaker per provider. Move an unclear one only after A has said clearly "I do not know this ID", and after a cancel that A confirms.

**The provider says "I do not know this ID". Is the payment failed?** Not yet. Our request may still be on its way, delayed in a network or a queue, and arrive after the question. If the job wrote `FAILED` now, the card could be charged a second later. Two safe ways: send the charge **again with the same key**, which gives a definite answer (paid or declined), or send a cancel for this ID that the provider remembers, so that a late charge is refused (the same rule as "compensation overtakes the step" in a saga). The first way works only while the provider still remembers the key. Stripe, for example, may remove keys once they are 24 hours old, and then the same key is a **new** charge. So the job stops resending well before that limit. Older open payments are settled by the provider's daily report or by a person.

**The database primary dies between 3 and 4.** The synchronous copy has the row `SENT`, because arrow 2 was confirmed by both. After the failover (say 20 s), the recovery job finds it. With an asynchronous copy, the row could be missing, and then there is a charge that we know nothing about. Therefore synchronous, at the price of about 1 or 2 ms per commit.

**An old API process wakes up after a pause** and wants to write `FAILED`, although the job has already found `CAPTURED`. The condition on the status refuses it. That is fencing by state.

**The last net.** Each night we compare our entries with the provider's file, line by line. All mechanisms above make differences rare. This one makes them **visible**.

**What we measure:** the number and age of `SENT` and `UNKNOWN`, the delay from capture to webhook, the sum of all ledger entries (must be 0), and approval rate per provider.

## Design B: chat for 100 million people
**Requirements.** Private and group chats of up to 500 people, several devices, history, order within a chat, no lost messages. Delivery normally under one second.

**Estimate.** 100 million daily users with 40 messages each, 50 million connected at the peak, on average 5 receivers per message.

```
Messages:   100M x 40 = 4 billion per day / 86,400 = 46,000 per s, peak x 3 = about 140,000
Storage:    4 billion x 300 bytes = 1.2 TB per day, x 3 copies = 3.6 TB
Deliveries: 140,000 x 5 = 700,000 per second
Gateways:   300 with 167,000 connections each
```

Why 300 gateways, if one can hold 250,000 connections? Because of the loss of a zone. 100 of 300 disappear, and the other 200 must take over: 50M / 200 = **250,000**. The number comes from the failure, not from the normal day.

```graph
node Phone A 0 0 user
node Gateway 1 1 0
node Chat service 2 0
node Message DB 3 0 store
node Session store 1 1 store
node Router 2 1
node Phone B 0 2 user
node Gateway 2 1 2
node Push service 2 2
Phone A -> Gateway 1: 1 send
Gateway 1 -> Chat service: 2
Chat service -> Message DB: 3 save, seq
Chat service -> Router: 4 new seq
Router -> Session store: 5 where?
Router -> Gateway 2: 6
Gateway 2 -> Phone B: 7 deliver
Router -> Push service: 8 offline
```

### The central idea: the database is the truth, everything else is a hint
Arrows 4 to 8 may lose a message without harm, because the receiver finds gaps itself: every message in a chat has a number without holes.

```sql
BEGIN;                                                    -- arrow 3, on the shard of the chat
INSERT INTO sent (chat_id, sender_id, client_id) VALUES (9, 7, 'c-51') ON CONFLICT DO NOTHING;
-- 0 rows: a repeat. Return the seq that was stored before.
UPDATE chats SET last_seq = last_seq + 1 WHERE id = 9 RETURNING last_seq;      -- 58, row is locked
INSERT INTO messages (chat_id, seq, sender_id, body) VALUES (9, 58, 7, 'Hi');
UPDATE sent SET seq = 58 WHERE chat_id = 9 AND sender_id = 7 AND client_id = 'c-51';
COMMIT;
```

The lock on the chat's row gives the order. It also limits **one** chat: with 3 ms per commit about 330 messages per second. For 500 people that is far more than anyone can read. A public channel with a million members would need another design, with batches from one owner process.

```seq
Phone B -> Gateway 2: connect, chat 9: I have 55
Gateway 2 -> Message DB: chat 9, seq > 55
Message DB --> Phone B: 56, 57 (through the gateway)
Gateway 2 -> Phone B: live: 59
note: 58 is missing: the phone asks again
Phone B -> Gateway 2: chat 9: I have 57
```

### Every arrow
| Arrow | Slow or cut off | Crash in the middle | Twice |
|---|---|---|---|
| **1** Phone → gateway | The phone keeps the message in its outbox on the device and sends again | The gateway dies: reconnect elsewhere, send again | `client_id` |
| **2** Gateway → chat service | Timeout: no "sent" tick | Try another instance, same `client_id` | The same |
| **3** Save | Shard fails over: seconds without ticks for the chats of this shard. The others notice nothing | Before COMMIT: nothing there. After it, before the tick: the phone repeats and gets seq 58 again | Table `sent` |
| **4** Chat service → router | Delivery is late | Lost. The next message or the next sync shows the gap | The phone ignores a known seq |
| **5** Session store | Down: the router asks no one and sends a push. Sync does the rest | The store is lost: gateways register their connections again within a minute | Harmless |
| **6** Router → gateway 2 | The entry is old, the user is somewhere else now | Lost, sync | Known seq |
| **7** Gateway → phone B | The connection is dead, but TCP has not noticed for minutes | No ack from the phone within 10 s: close, send a push | Known seq |
| **8** Push | Apple or Google are late | Lost: the user sees it when opening the app | Same collapse ID: one notification |

Do you see the difference to design A? There, every arrow needed its own repair. Here, one mechanism (number without gaps, plus sync) repairs the five arrows 4 to 8. Sending again with the same `client_id` covers 1 to 3. **Look for such an end-to-end check before you add acknowledgements to every hop.**

### The hard questions
**A zone fails.** 16.7 million phones reconnect. All at once would be fatal. With a random wait of 0 to 60 s, that is 278,000 per second, or about 1,400 per gateway. A TLS handshake with session resumption is cheaper. The gateway also limits new connections and says "come back in 20 s". And sync at reconnect asks only for the list of chats with a higher seq, not for all chats.

**Network split between zones.** Chats whose database majority is on the other side cannot be written from here. The phone shows a clock symbol instead of a tick. Reading old messages goes on from the local replica. We choose **C for the order in a chat, A for reading**.

**Two devices of the same person.** Each has its own "I have up to" number per chat. "Read" is one number per person and chat, and merges with the maximum. That is a small CRDT.

**A group of 500.** The message is stored once. 500 deliveries are 500 lookups in the session store: collect them by gateway, and send each gateway one message with a list.

**Old messages** move by month to cheaper storage. The key `(chat_id, seq)` stays the same.

## What both designs share
1. One place decides, in one transaction.
2. The ID comes from the client, before the first try.
3. "Unknown" is a state with a name, and a job settles it.
4. A last check finds what all others missed: comparison in A, sequence numbers in B.

> In an interview you do not have the time for all arrows. Say: "I will take the arrow that hurts most", choose 3 to 4 in design A or 7 in design B, and go through slow, crash and twice.

```real
Where: A team took the payment design into a review. Rule of the meeting: one person moves a finger along the arrows, the others say only "slow", "dead" or "twice".
Problem: At arrow 9 nobody had an answer to "slow". One big shop's server needed 30 s per webhook, and all senders were waiting for this shop. Others got their messages an hour late.
Fix: A limit of 5 open calls per shop, a timeout of 5 s, and a slow lane for shops that fail often. An age limit per shop raises an alarm.
Problem: In the chat design, "twice" at the push arrow gave three notifications for one message, one per attempt.
Fix: The message ID is sent as the collapse ID, so that the phone replaces the old notification. And the router waits 2 seconds for the ack of an open connection before it sends a push at all.
```

@@lesson Mock interview: distributed systems
Answer aloud before you read. The interviewer takes one sentence of each answer and pulls on it.

## Chain 1: a timeout
**Your service calls a payment API and gets a timeout. What do you know?**
Nothing about the result. The request may be lost, the answer may be lost, or it is still running. I save the state as unknown.

**So you retry?**
Only with the same idempotency key that I used the first time. Then the provider returns the first result instead of charging again.

**The provider has no such key.**
Then I ask first: is there a charge with my reference? If it cannot answer that either, I do not retry by machine. I show "pending" and settle it with the daily report.

**Your process dies between the charge and your database.**
I committed a row with the state `SENT` before the call. A job looks for old `SENT` rows and asks the provider. Without that row, nobody would know that something is missing.

A weak answer: "I retry three times with backoff," without a word about the key.

## Chain 2: the leader dies
**PostgreSQL with one replica. The primary is silent. Go.**
First: is it dead or only cut off from me? With two nodes I cannot tell. I want three observers and a majority.

**You have them. They say it is dead. Promote?**
First I make sure that the old one cannot write any more. It holds a lease and stops without it, or it is switched off. Then I promote the replica with the most complete log.

**What is lost?**
With asynchronous copying, the lag at that moment. At 2,000 writes per second and 0.4 s, that is about 800 confirmed writes. For payments I would use one synchronous copy.

**Then a dead replica stops all writes.**
Yes, with only one. So two candidates and "wait for any one of them". Then one may die.

**The old primary comes back.**
It joins as a replica. If it has writes that nobody else has, I save them, cut its log back, and let it follow.

A weak answer: "The cloud does failover automatically." It does, and you should still know what it loses.

## Chain 3: quorum
**N = 3, W = 2, R = 2. Is that strong consistency?**
It guarantees overlap, not linearizability. During a write that has reached only one node, one reader can see the new value and a later reader the old one.

**How would you fix that?**
The first reader writes the newest value to a majority before it answers. Or I use a leader with consensus.

**A write returned an error. Is the value gone?**
Not necessarily. It may be on one node, and a later read may spread it. An error means unknown here too.

**Who decides between two writes at the same time?**
With last write wins, the clock, and one is lost silently. For a cart I would merge. For a balance I would not use this kind of store.

A weak answer: "W + R > N, so it is consistent."

## Chain 4: Raft
**Five nodes, two are dead. What works?**
Everything. Three are a majority. If one more dies, nothing is written, but nothing is lost.

**The leader is on the side with two nodes after a split.**
It gets no majority, so it confirms nothing. The three others elect a new one with a higher term. After healing, the old one steps down, and its open entries are replaced.

**Can the old leader answer reads meanwhile?**
Not without a check. It would give old data. It asks a majority "am I still the leader?" before each batch of reads, or it holds a lease that has surely ended before anybody else can win.

**Why not nine nodes, for more safety?**
Each write goes to eight others and waits for four of them. Five survive two failures, that is enough for nearly everyone. For more throughput I need more groups, not more members.

A weak answer: "Raft makes the database faster because there are more servers."

## Chain 5: the lock
**Two workers must not process the same file. You use a Redis lock with 30 seconds. Fine?**
What happens if both do it? If only time is lost, it is fine. If the result is damaged, the lock is not enough.

**Why? The lock is exclusive.**
Until it expires. The worker can pause for 40 seconds and then continue to write, while a second one has the lock.

**Then extend the lock in the background.**
A paused process does not extend anything, and a cut-off one cannot. It helps with long jobs, not with the pause.

**So?**
A growing number for each lock owner, and the storage refuses a lower one. In SQL that is `WHERE fence <= 34`.

A weak answer: "I use Redlock, that solves it."

## Chain 6: overload
**All was calm. After a network problem of ten seconds your service stays down for an hour. Why?**
The retries keep the load high, the queue is longer than the clients' patience, and the servers work on requests that nobody waits for. The cause has gone, the loop has not.

**How do you get out?**
Let in far less traffic, empty the queue, and raise it in steps. Restarting alone does not help while the clients are still retrying.

**And prevent it?**
A retry budget of 10%, retries in one layer only, short queues, and servers that drop expired requests.

**Autoscaling?**
It helps after minutes. The loop is faster. And if the database is the limit, more servers make it worse.

A weak answer: "More replicas."

## Chain 7: grow
**Your orders database is full. Shard it.**
By customer, because nearly every query has one. I use 4,096 logical slots and a table from slot to server. Then I can move small parts later.

**Move one slot without downtime.**
Copy a snapshot, follow the changes, compare, block writes on this slot for about a second, change the owner in the table with a higher epoch, open. The old server refuses old routes.

**The process that does this crashes in the middle.**
Before the change in the table, the old server is the owner, and I start again. After it, the new one is. There is one atomic moment, and no state in which both are.

**Now the boss wants all open orders of all customers.**
Not from the shards, that would ask all of them. A stream of changes feeds a separate table by status, a few seconds late.

A weak answer: "`customer_id % 4`." Ask yourself what happens at the fifth server.

@@quiz
? A call to another service times out. What do you know about the result?
- It will happen as soon as the network is back
- It failed, because no answer came
+ Nothing: it may have happened or not
- It succeeded, but the answer was lost
! The request, the answer or the whole server may be lost, or the work may still be running. A timeout means unknown.
? Why does checking "is my lease still valid?" just before writing not make the write safe?
- Leases are valid only for reading
- The lease service may round the time up to whole seconds
- Checking a lease removes it
+ The process can pause between the check and the write
! A GC or VM pause can come after the check. Only the receiver can refuse the late write.
? What is a gray failure?
- A crash that is repaired before anyone notices
- A server that is switched off for maintenance
- A failure that affects only test systems
+ Some observers see the part as healthy, others see it fail
! Health checks may pass while real requests fail, so automatic failover does not start.
? Each call is slow in 1% of cases. A page waits for 100 parallel calls. How many pages are slow?
+ About 63%
- All of them
- About 1%
- About 10%
! 1 - 0.99^100 = 0.634.
? What is the point of waiting about a p95 before sending a hedged request?
+ It keeps the extra load to a few percent
- It guarantees that the first replica has crashed
- It makes the call idempotent
- It gives the cache time to fill up with the answer
! Only the slowest calls get a second copy. The call must be idempotent already.
? Which clock belongs in a timeout?
- A Lamport clock
- The wall clock in UTC
- The clock of the client's phone
+ The monotonic clock
! A wall clock can jump back or forward. A Lamport clock does not measure time.
? NTP measures 16 ms on the way there and 4 ms on the way back. How large is the hidden error?
- 0 ms
- 12 ms
+ 6 ms
- 20 ms
! It assumes equal ways, so the error is half the difference: (16 - 4) / 2.
? Vector [2, 0, 0] and vector [1, 2, 2] belong to two events. What is true?
- The second happened before the first
- They are the same event
+ They are concurrent
- The first happened before the second
! 2 > 1 in the first place, but 0 < 2 in the second. Neither includes the other.
? A has the Lamport number 3, B has 7. What follows?
- A happened 4 ms before B
- A caused B
- A and B are on the same node
+ B did not cause A
! If B had caused A, then B's number would be smaller. The other direction is not proved by the numbers.
? Why does Spanner wait before it makes a commit visible?
- To collect more commits into one packet
+ So that its timestamp is surely in the past everywhere
- So that the disk can finish an additional backup
- To give other transactions a fair chance
! Commit wait lasts until the clock uncertainty is over. Later transactions then get higher timestamps.
? What does SWIM do before it suspects a silent node?
+ It asks some other nodes to ping it
- It restarts the node
- It waits for a message from the network switch
- It starts a leader election
! Perhaps only the way between these two is broken. Helpers use another way.
? Roughly how does the number of gossip rounds grow with the cluster?
- In proportion to its size
- With the square of its size
- Not at all
+ With its logarithm
! The number of informed nodes multiplies in each round.
? The leader dies after it sent OK. Replication is asynchronous. What can happen?
- All followers stop for ever
- The client gets a second OK
- Nothing, because OK means that all copies have it
+ A confirmed write is lost
! The write may not have reached a follower before the crash.
? Which step of a failover prevents split brain?
- Adding more read replicas
+ Making sure the old leader cannot write
- Sending an alert to the team that owns the database
- Lowering the DNS TTL
! Fencing the old leader. Without it, both accept writes.
? A user reloads a page, and a comment that was there is gone. Which guarantee is missing?
- Durability
- Read committed
+ Monotonic reads
- Atomic commit
! The second read went to a replica that is further behind. Stay with one replica.
? N = 5 and W = 3. What is the smallest R that guarantees overlap?
- 2
- 5
- 1
+ 3
! W + R must be more than N: 3 + 3 = 6 > 5.
? A quorum write reached one of three nodes and returned an error. What is the state?
+ The value may still appear later
- The node with the value leaves the cluster
- The value was removed from the one node
- The key is locked until someone repairs it
! Nothing takes the copy back. A later read or repair can spread it.
? What does a sloppy quorum give up?
+ The overlap between readers and writers
- The ability to store more than one copy
- Availability during a split
- The use of hinted handoff
! Writes go to substitute nodes, so a read at the home nodes can miss them.
? In an OR-Set, "add milk" and "remove milk" happen at the same time. What is the result?
- Milk is removed, because removes always win
+ Milk stays, because its new tag was not seen by the remove
- The set reports an error to both users
- It depends on which message arrives first
! A remove deletes only the tags that it has seen.
? What does a Merkle tree save when two replicas are compared?
- The need for a hash function
+ Sending data ranges that are already equal
- Storing the second replica
- Writing tombstones for deleted rows
! Equal hashes at an upper node end the comparison of the whole part below it.
? Ben starts reading after Asha has already read the new value, and gets the old one. Which model forbids this?
+ Linearizability
- Eventual consistency
- Read your writes
- Monotonic reads for each user
! It is about real time across clients. The session guarantees look at one client only.
? What does CAP say exactly?
- Consistency always costs more latency
- Every distributed store loses data in a partition
- You can choose any two of three properties at any time
+ In a partition, a store cannot be both linearizable and available
! The claim about latency is close to the "else" part of PACELC. CAP speaks only about partitions.
? Why must a Raft node write its vote to disk before it answers?
- To make elections slower on purpose
+ Otherwise it could vote twice in one term after a restart
- Because votes are part of the state machine that clients read
- So that other nodes can read the file
! Two votes in one term could give two leaders in one term.
? A Raft cluster has 5 nodes. How many can fail while writes go on?
+ 2
- 3
- 4
- 1
! A majority of 5 is 3.
? Why does a new Raft leader first commit an empty entry?
- To delete the entries of all former leaders
- Because the protocol does not allow an empty log
+ Only entries of its own term can be committed by counting
- To test the speed of the disks
! With it, all earlier entries are committed safely too, and the leader learns what is committed.
? What does a fencing token need in order to work?
- Clocks that are equal on all machines
+ A storage that refuses lower numbers
- Five independent Redis servers
- A lock that never expires
! The number is useless if nobody checks it where the data is.
? For which purpose is a single Redis lock good enough?
- To replace a unique constraint
+ To avoid doing expensive work twice
- To guarantee one leader at any moment in a cluster
- To protect an account balance from damage
! If the lock fails, only time is lost. For correctness, the check belongs to the data.
? Why use thousands of logical slots with a table from slot to server?
- Hot keys are split automatically
- Each slot can then use another programming language
+ Growing moves whole slots, and the hash rule never changes
- It removes the need for replicas
! One hot key still lies in one slot. The number of slots stays fixed.
? You move a shard to another server. What is the one atomic moment?
+ The change of the owner in the directory
- The deletion of the old data
- The start of the copy
- The first read from the new server
! Before it the old server is the owner, after it the new one.
? Orders are sharded by customer. You search by status with a local index. What is the cost?
- The index cannot be used at all
+ Every shard must be asked
- The result is always a few seconds old
- Writes must go to two shards
! Two shards per write and a small delay belong to a global index.
? In two-phase commit the coordinator dies after all have voted yes. What do the participants do?
- They elect one participant that decides freely
- They roll back at once
+ They wait and keep their locks
- They commit after a timeout
! They are in doubt. Another participant may already have heard a different result.
? Where does Percolator store the decision about a transaction?
- In the name of the table
- On the disk of the client
+ In the row with the primary lock
- In a central coordinator process
! Whoever finds a leftover lock looks at the primary row and finishes or removes it.
? Which compensation is safe when other sales run at the same time?
- Restore last night's backup
+ stock = stock + 1
- Delete the row and create it again
- stock = the value before the saga
! Writing back an old value would overwrite the changes of others.
? When should the client create the idempotency key?
- Before each try, so that every key is new
- After the first error
+ Before the first try, once per intention
- Never: the server derives it from the amount and the time
! All tries for the same intention carry the same key.
? What does a Kafka transaction not cover?
- The consumer's offsets
- Repeats caused by a lost ack
+ A write to your own SQL database
- Writes to several partitions
! It is atomic within Kafka. For the outside you need an idempotent consumer.
? Three replicas in the ISR have 8, 7 and 5 records. Up to which offset can consumers read?
- 7
- 6
- 5
+ 4
! The high watermark is 5, so offsets 0 to 4 are readable.
? acks=all, but min.insync.replicas stays at 1. What is the risk?
+ The leader alone may confirm a write
- Consumers read records twice
- Producers can no longer send batches
- The partition can never change its leader
! If only the leader is in sync, "all" means one.
? Ten balancers use load data that is a second old. Why is "always the least loaded" dangerous?
- It needs sticky sessions
+ All send their traffic to the same server
- Idle servers are never chosen
- The data takes too much memory
! This is herding. Two random choices avoid it.
? Rare 502 errors at quiet times, and the app has no log line. What is the likely cause?
+ The app closes idle connections earlier than the balancer
- The balancer has too many health checks
- The database runs out of connections
- The DNS TTL is too short
! The balancer sends on a connection that the app is just closing. Give the app the longer idle timeout.
? Limit 100 per minute with a fixed window. How many requests can pass within two seconds?
- 1,000
- 100
+ 200
- 101
! 100 at the end of one window and 100 at the start of the next.
? What keeps a metastable failure alive after its trigger has gone?
- A hardware part that is still broken
+ A loop, such as retries that keep the load high
- A wrong DNS record
- Too little logging in the affected service
! Removing the trigger does not help. You must break the loop or cut the load.
? 8 workers, each customer gets 2 in a random combination. What share of customers has exactly the same two?
- 1 in 4
- 1 in 64
- 1 in 8
+ 1 in 28
! There are 8 x 7 / 2 = 28 combinations.
? A region is copied asynchronously. What decides how much data is lost if it burns down?
+ The replication lag at that moment
- The TTL of the DNS records
- The time until the team decides to switch
- The number of app servers in it
! The lag decides the RPO. DNS and the decision affect the RTO.
@@qa
? {0-1} What makes a distributed system harder than a program on one machine?
! Three things. Parts fail **separately**: one server dies and the others go on. A call has a **third result**: after a timeout I do not know if it happened. And there is **no common clock**, so "first" and "last" are not obvious.

On one machine, a crash stops everything at once, and a function call either returns or not. In a distributed system I must plan for repeats, for old data, and for a server that is only slow and comes back later.
? {0-1*} How do distributed systems handle failures?
! In four steps: notice, contain, replace, repair.

**Notice** with timeouts and heartbeats, knowing that these are only a guess. **Contain** with timeouts, limited queues and separate pools, so that one slow part does not take the others with it. **Replace**: stateless servers behind a balancer, a replica that becomes the leader after a majority vote. **Repair**: retries with an idempotency key, a job for unclear states, copying missing data to the returned node.

Then I say what is lost in each case, because "it fails over" alone is not an answer.
? {0-1*} What is the CAP theorem?
! During a network partition, a data store cannot be both linearizable and available. A node that cannot reach the others must either answer, perhaps with old data, or refuse.

It is not "pick two of three", because a partition is not a choice. And it says nothing about normal days. There I pay with delay for consistency, which PACELC adds.

I decide per operation. In a shop, paying refuses during a partition. Showing a product goes on with old data.
? {0-1*} What is eventual consistency, and when is it acceptable?
! If writes stop, all copies become equal at some time. Until then, a reader may see old values, and even new and then old ones.

It is fine where an old value does no harm: likes, a feed, a product description. It is not fine for a balance, a lock or the last seat.

Usually I add session guarantees. If a user edits a profile, they must see their own change. For a short time after a write I read from the leader. That removes most complaints at a small price.
? {0-1} What is the difference between a crash and a network partition?
! After a crash the node does nothing. In a partition it is alive, but one part of the network cannot reach it. From outside both look the same: silence.

The difference matters for failover. A crashed leader does no harm. A cut-off leader may continue to accept writes from clients on its side. So before I promote another one, I need a majority, and the old one must be stopped, by a lease or by a number that the storage checks.
? {0-1} What does idempotent mean? Give an example.
! Doing it several times has the same effect as doing it once. "Set the status to paid" is idempotent, "subtract 100" is not.

I need it because a timeout leaves the result open and the only useful step is to send again. To make a payment idempotent, the client creates one unique key and sends the same key with every try. The server stores the key with a unique constraint, in the same transaction as the change. A repeat finds the key and gets the first answer.
? {0-1} Why use a monotonic clock for a timeout?
! The wall clock is corrected by NTP or by a person and can jump, also backwards. Then a duration can be negative, or a timeout ends at once or much too late.

The monotonic clock only goes forward. In Python it is `time.monotonic()`, in Java `System.nanoTime()`, in C++ `steady_clock`. Its value means nothing on another machine, so I send the time left to the next service, not a point in time.
? {0-1} What is a heartbeat, and what does it not tell you?
! A small message at fixed intervals: "I am here". If several are missing, the node counts as dead.

It proves only that the sending thread runs and that the network works in this direction. The real work can be stuck. And if it is missing, the node may be slow or cut off, not dead. So I use it as a hint. For a leader change I add a majority vote and fencing.
? {0-1} Why do clusters have three or five nodes, and not four?
! A majority must agree. Of three nodes, two are a majority, so one may fail. Of four, three are needed, so again only one may fail. The fourth node costs money and brings nothing.

Five nodes survive two failures. That helps during maintenance: one node is down on purpose, and another may still fail. More than five or seven slow down each write.
? {0-1} What is the difference between replication and partitioning?
! **Replication** keeps the same data on several nodes. It helps against failures and for more reads. **Partitioning** puts different data on different nodes. It helps with more writes and more space.

Usually both are used: 16 shards with three copies each. Then every shard has its own leader. If a node dies, only the shards that it led need a new leader.
? {0-1} What is the difference between L4 and L7 load balancing?
! L4 sees addresses and ports and chooses a server once per **connection**. It is fast and works for any protocol. L7 understands HTTP and chooses per **request**. It can look at the path, retry and end TLS, but it costs more.

The practical trap is gRPC: many requests go over one long connection. With L4 all of them land on the same server, so I use L7 there or balance in the client.
? {0-1} What do at most once, at least once and exactly once mean?
! At most once: I send and do not repeat, so a message can be lost. At least once: I repeat until I get an ack, so it can arrive twice.

Exactly once delivery is impossible, because the ack can be lost too. What I can reach is an exactly-once **effect**: at least once, plus a receiver that remembers IDs. The ID and the effect must be saved in the same transaction.
? {0-1} What is a dead letter queue?
! A place for messages that failed several times. Without it, a faulty message comes back again and again, or blocks a Kafka partition.

I move it there with the error text and the number of tries, commit, and go on. Then two things matter. There must be an alert, because a dead letter queue that nobody reads is a silent loss. And if order is important for a customer, later messages of this customer have to wait too.
? {1-2*} What is a consensus algorithm, and why do we need one?
! It lets several nodes agree on one value or one ordered list, although some crash and messages are lost. I need it for decisions where two answers are a disaster: who is the leader, who owns a shard, was this transaction committed.

The core is the majority. Two majorities always share a node, so two different decisions are not possible. With five nodes, three must store an entry before it counts.

The best-known are Raft and Paxos. I do not write one myself. I use etcd, ZooKeeper, Consul or a database that has it inside, and put only small data there, because each write goes to disk on a majority.
? {1-2} Explain a leader election in Raft.
! The leader sends heartbeats. If a follower hears none during a random time, it raises the term, votes for itself and asks the others.

A node votes once per term, and only for a candidate whose log is at least as up to date as its own. With a majority the candidate is leader. The random time makes ties rare.

The rule about the log is the important part. Everything that was confirmed is on a majority. The winner needs a majority as well, so at least one voter has the newest confirmed entry and would refuse somebody without it.
? {1-2} A Raft leader is cut off with one of five nodes. What happens to clients?
! On its side are two nodes, no majority. It can take writes into its log but never confirm them, so these clients get a timeout. On the other side, three nodes elect a new leader with a higher term and work on.

Reads need care. The old leader does not know that it is old. Before it answers, it must ask a majority or hold a valid lease.

When the network heals, it sees the higher term, steps down, and its unconfirmed entries are replaced. The clients must treat their timeouts as unknown and repeat with the same request ID.
? {1-2*} Explain two-phase commit and its weakness.
! A coordinator first asks all participants: can you commit? Each one checks, locks its rows, writes "prepared" to disk and says yes. If all say yes, the coordinator writes the decision to its own disk and tells everyone.

The weakness is the moment after the yes. If the coordinator dies then, the participants may neither commit nor roll back. They wait and keep their locks, and other users wait behind them.

Modern databases keep the coordinator's state in a Raft or Paxos group. Then another node continues after seconds. Between independent services I prefer a saga.
? {1-2} When do you use a saga instead of two-phase commit?
! When the steps belong to different services or companies, take long, or one side does not support 2PC. A card provider will not hold a lock for me.

Each step commits by itself. If a later one fails, I run compensations in the reverse order, such as a refund. The price is that others can see the state in between. So I use states like `PENDING`, compensate with differences and not with old values, and put steps that cannot be undone last.

If all data can be in one database, I use neither. One local transaction is simpler and stronger.
? {1-2} How do you implement a distributed lock?
! I ask first what happens if two hold it at the same time.

If only work is done twice, one Redis key is enough: `SET key random NX PX 30000`, and delete it only if the random value is still mine.

If data would be damaged, a lock alone cannot be enough. The owner can pause, the lease ends, a second one starts, and the first one wakes up and writes. So I take the lock from etcd or ZooKeeper, which gives me a growing number, and the storage refuses writes with a lower number. Often a unique constraint or a version column does the job without a lock.
? {1-2} What is split brain, and how do you prevent it?
! Two nodes both act as leader, usually after a network break, and both accept writes. Afterwards there are two truths that no program can join, for example the same order number twice.

Prevention has two halves. A new leader needs a **majority**, so the smaller side cannot elect one. And the old leader must be **stopped**: it holds a lease and stops when it cannot renew it, or the storage checks an epoch number.

Two nodes are not enough for this. I add a third vote, even a small one without data.
? {1-2} A user saves a form and sees the old value. What do you do?
! The write went to the leader and the read to a replica that is behind. Read-your-writes is missing.

Simple cure: for some seconds after a write, this user's reads go to the leader. More exact: I keep the log position of the write in the session. A replica may answer only if it has reached that position.

I also look at the lag itself. Milliseconds are normal. If it is seconds, there is a big delete, a long query on the replica, or a slow disk behind it.
? {1-2} With N = 3, how do you choose W and R?
! `W + R > 3` gives overlap. W = 2, R = 2 is the usual choice: one node may fail for reads and for writes. W = 3, R = 1 makes reads fast, but one dead node stops all writes. W = 1, R = 1 is fast and may show old values or lose a write.

Then I say what overlap does not give. A read during a write can show the new and then the old value. A failed write may still appear later. And two writes at once need a rule, often the clock, which loses one. For a balance I would use a leader with consensus.
? {1-2} What are vector clocks, and how do they differ from Lamport clocks?
! A Lamport clock is one number. If A caused B, A has the smaller number. But from two numbers I cannot see if there was a cause at all.

A vector clock has one number per node. If all positions of A are less than or equal to those of B, A came before B. If each is larger in one place, they are concurrent, and that is a conflict which I must solve.

Stores use the same idea per replica, called version vector, to find two carts that were changed at the same time. The price is more space per value.
? {1-2} Why is last write wins dangerous?
! It decides by the timestamp, and clocks are not equal. If one server is 200 ms ahead, an older value from it can beat a newer one. The loser was confirmed with OK, and there is no error anywhere.

Even with perfect clocks, one of two changes at the same time disappears.

I accept it for values where the last state is all that matters, such as "last seen". For a cart I merge. For documents I use a version number and refuse the save if the version is old. And I monitor the clock offset of all servers.
? {1-2} How does gossip work, and when would you use it?
! Each node tells its news to a few random nodes in every round, and they pass it on. The number of informed nodes multiplies, so a cluster of 10,000 needs only a few more rounds than one of 100. In my simulation with three targets per round it was about 11 against 6.

There is no central node and the load per node is constant. But for some seconds, nodes know different things. So I use it for "who is in the cluster" and load information, and never to decide who is the leader.
? {1-2} How do you add a shard without downtime?
! I prepare with many logical slots and a directory from slot to server. Then growing means moving some slots.

For one slot: copy a snapshot and note the log position, apply the changes since then, compare checksums. When the lag is small, I block writes to this slot for about a second, let the rest arrive, and change the owner in the directory with a higher epoch. The old server refuses requests with the old epoch.

If it crashes before the change in the directory, the old server is still the owner and I start again. After the change, the new one is. I keep the old copy until I am sure.
? {1-2} One shard is hot. What do you do?
! First I find out if it is one key or many. If many normal keys are on it, I move slots away.

If it is one key, moving does not help. For many reads I cache it or read from replicas. For many writes I split the key into parts, `post:9#0` to `post:9#15`, and add them up when reading. A very large customer gets a shard of their own.

And I check the key itself. If it begins with the date, every new row lands on the last shard. Then the design of the key is the problem.
? {1-2} How do you make an email unique if users are sharded by ID?
! No shard sees all users, so I need a second table that is sharded by the email, with the email as primary key.

I first insert a claim there with the state `PENDING`. If it exists, the email is taken. Then I create the user on their shard and set the claim to `ACTIVE`. If I crash in between, a job finds the old claim and finishes or deletes it.

"First ask all shards, then insert" does not work, because two registrations can ask at the same moment and both see nothing.
? {1-2} How would you generate unique IDs on many servers?
! UUID v7 is my default. It needs no coordination, and it starts with the time, so new rows go to the end of the index.

If I need 64 bits, I use the Snowflake layout: time, machine number, counter. Then I must handle two cases. If the clock goes back, the generator waits or refuses. And machine numbers must be unique, so I take them from a lease and not from a file.

An ID that contains the time also tells others when it was created. If that is a problem, I show a random one outside.
? {1-2} What does acks=all really guarantee in Kafka?
! The leader answers when all replicas that are **currently in sync** have the record. If only the leader is in sync, that is one copy. So I also set `min.insync.replicas=2` with three replicas. Its default is 1.

"Have" means in the page cache, not flushed to disk. The safety comes from several machines. So the replicas belong in different zones.

And it says nothing about repeats. The idempotent producer covers lost acks. After a restart of my program, I need an ID in the event and a consumer that checks it.
? {1-2} How do you deploy without errors behind a load balancer?
! The order at shutdown decides. First the server reports "not ready", but goes on serving, because the balancer needs some seconds to notice. Then it takes no new requests and finishes the open ones, with a limit of 30 seconds, say. Then it ends.

At the start, it reports "ready" only when its connections are open and the caches are warm enough. A slow start gives it a growing share.

I also check the idle timeouts. The app must keep connections open longer than the balancer, or there are rare 502s.
? {1-2} Compare the rate limiting algorithms.
! A **fixed window** is one counter per minute and simple, but at the edge twice the limit gets through. A **sliding log** stores every time and is exact, but needs much memory. A **sliding counter** weights the previous window and is nearly exact with two numbers. A **token bucket** allows a small burst and then a steady rate. A **leaky bucket** gives an even output.

For an API I choose the token bucket. On several servers its state is in Redis, and reading, computing and writing happen in one Lua script, so that two servers cannot spend the same token.
? {1-2} Your rate limiter uses Redis, and Redis is down. What happens?
! I decide that beforehand per route. Normal requests go through with a local emergency limit on each server (**fail open**). For login and one-time codes I refuse (**fail closed**), because there the limit is a security measure.

Just as important is a short timeout of 10 to 20 ms. A limiter that waits for a hanging Redis stops the whole API.

After a failover some counts are missing, and a few requests too many get through. I accept that.
? {1-2} What is backpressure? Give an example.
! A part that is full makes the part before it slow down, instead of collecting work without end. TCP does it: if the receiver does not read, its window closes and the sender waits.

In my own service I use queues with a fixed size. If one is full, the caller waits a short time or gets a 503. Somebody at the start must be able to wait or give up, otherwise the pressure has nowhere to go.

An unlimited queue is the opposite. It hides the problem until all waiting times are absurd or the memory is full.
? {1-2} What are CRDTs?
! Data types that can be changed on several nodes at once and always merge to the same result. The merge does not depend on order, and doing it twice changes nothing.

Example counter: each node counts only its own changes, and the merge takes the maximum per node. The value is the sum. For a set, each add gets a unique tag, and a remove deletes only the tags it has seen.

They are good for offline apps, shared editing and counters in several regions. They do not protect rules such as "never below zero". Two regions can still both sell the last item.
? {2-3} W + R > N holds. Show me a case that is still not linearizable.
! Three replicas, value v1. A writer sends v2 with W = 2. It has reached R1, and R2 will follow later. Asha reads from R1 and R3 and gets v2. After that, Ben reads from R2 and R3 and gets v1.

Ben started after Asha was finished and saw something older. Linearizability forbids that.

The cure is that a reader first writes the newest value it found to a majority and answers then. That costs a second round trip. It gives linearizable reads and writes of single values, but still no "check and set". For that I need consensus.
? {2-3} Why may a Raft leader not commit an entry of an older term by counting copies?
! Because a majority with an old entry does not yet stop a rival. Suppose S1 copies an entry of term 2 to three of five nodes while it leads in term 4. S5 has an entry of term 3 at the same place. If S1 dies, S5 can win, since its last term is higher than 2, and it overwrites the entry on all nodes.

If S1 had confirmed it, a confirmed write would be lost. So it first commits an entry of its **own** term. Then a majority has a last term of 4 and refuses S5, and all earlier entries are safe as well. That is the reason for the empty entry at the start of each term.
? {2-3} How do you read consistently from a Raft leader without writing to the log?
! The danger is a leader that has been replaced and does not know it. **ReadIndex**: it notes the commit index, asks a majority by heartbeat if it is still the leader, waits until its state has reached that index, and answers. One round trip, no disk write, and many reads can share it.

A **lease** is faster. After a heartbeat from a majority, no other leader can be elected for a certain time, so it answers alone. But then correctness depends on clocks running at about the same speed.

Followers can also ask the leader for the index and then answer themselves. That spreads the load.
? {2-3} Describe the failover of a PostgreSQL primary step by step, and what can go wrong.
! Several observers agree that the primary is gone. The old primary is stopped, or it stops by itself because its lease has ended. Then the replica with the most complete log is chosen, finishes applying it, and is promoted. Clients are redirected, old connections are cut, the other replicas follow the new primary, and the old one is rebuilt.

Possible faults: a wrong alarm from one observer. Stopping the old primary is forgotten, so there are two. With asynchronous copies, the lag is lost. Clients keep the old address. And a new primary without replicas must carry all reads.

I practise it by cutting the network, because a stopped process is the easy case.
? {2-3} How do you handle a payment when the provider times out?
! The row in my database was committed as `SENT` before the call, with an ID that is also the provider's idempotency key. On a timeout it becomes `UNKNOWN`, and the customer sees "pending", not "failed".

A job repeats the call with the same key, or asks for this ID, with growing pauses, until there is a clear answer. "Unknown ID" is not a clear answer: the first call may still be on its way. The result, the ledger entries and the event are written in one transaction, only if the status is still open. So API, job and webhook cannot collide.

I do not send the same payment to a second provider while the first one is unclear. Each night I compare with the provider's file. That finds what everything else has missed.
? {2-3} What is a metastable failure?
! An overload that stays after its cause has gone. The system runs near its limit, a short spike makes the queue long, clients give up and retry, and the retries keep the queue long. The servers are 100% busy with requests that nobody waits for.

In a small simulation with a capacity of 100 and a load of 80, one spike of 400 requests was enough. With three attempts per client, the service never came back. When the server dropped expired requests, it was normal again after a few seconds.

To get out, I cut the traffic hard and raise it slowly. To prevent it: retry budget, one retry layer, short queues, deadline checks, spare capacity.
? {2-3} How do you limit the damage that one customer can do?
! Limits per customer: rate, open requests, size of a page. They stop most of it, but not a request that crashes the server.

For that I divide. **Cells** are complete small copies of the system. With 20 cells, a disaster hits 5%. **Shuffle sharding** gives each customer a random combination of servers. With 100 servers and 5 per customer, two customers almost never share all five, and 77% share none with the bad one. Clients must try the other servers of their set.

A shared database behind all of them would destroy the effect, so I look at that too.
? {2-3} Two regions, both take writes. How do you avoid conflicts?
! I give each piece of data one home. Asha's rows are written only in Mumbai, Ben's only in Frankfurt, and the other region has an asynchronous copy for reading. If a region fails, its users move, with a higher epoch, so that the old region cannot write any more if it returns.

For things between two homes, such as a transfer, I use a pending state and a saga. Global rules such as a unique name get one home, or quotas per region.

For harmless data, I may write everywhere and merge with a CRDT. I also plan the capacity: with two regions, neither may be more than half full.
? {2-3} A distributed SQL database promises global transactions. What do you pay?
! Distance. A write must be confirmed by a majority. If the copies are in three regions, each commit costs at least one trip to the next one, tens of milliseconds. Transactions over several ranges need two phases on top.

Rows stay locked, or conflict checks stay open, during this time. A row that everyone changes is then limited to perhaps 20 or 30 changes per second.

I use it with home regions for rows, so that most transactions stay local. And I keep hot counters out of it. If one region with three zones is enough, normal PostgreSQL is cheaper and faster.
? {2-3} How do you test that your system survives failures?
! In steps. First a test that kills the process between any two steps and then runs the retry and the recovery job. That finds most errors in idempotency.

Then faults from outside: a proxy that adds two seconds, cut connections, a full disk, a jumped clock. For important protocols, a small model in TLA+ or a simulation that tries many orders of events, because the bad order is rare.

And practice: a planned failover every month, a switch to the other region every quarter. For a purchased database I look for a Jepsen report and check which version and settings it tested.
? {2-3} What did you learn from a public outage report?
! I like the AWS report of October 2025. Three programs wrote DNS records for DynamoDB. One became slow. It had checked at the start that its plan was new, and wrote it much later over a newer one. A cleaning job then deleted this old plan, and the name had no addresses.

It is a classic: check first, act later, and a pause in between. The defence is a check in the same step as the write, a fencing number.

The second lesson is the return. When DynamoDB worked again, another system tried to renew all its leases at once and collapsed. So I test how my services start when all clients come back at the same time.
? {2-3} When would you advise against a distributed solution?
! When the numbers do not ask for it. One strong PostgreSQL server with a standby handles thousands of writes per second and several TB. It gives transactions, joins and unique rules for free.

As soon as I split, I must solve repeats, order, partial failure and comparison myself. That costs people for years.

I name the signal at which I would split: writes near the limit after tuning, data that does not fit, or users on other continents. Until then I prepare cheaply: IDs that are unique everywhere, idempotent interfaces, and a customer ID in every table.
@@sources
- Raft: In Search of an Understandable Consensus Algorithm | https://raft.github.io/raft.pdf
- Impossibility of Distributed Consensus with One Faulty Process (FLP, 1985) | https://groups.csail.mit.edu/tds/papers/Lynch/jacm85.pdf
- Spanner: Google's Globally-Distributed Database (OSDI 2012) | https://web.eecs.umich.edu/~manosk/assets/papers/spanner.pdf
- TrueTime and external consistency, Google Cloud | https://docs.cloud.google.com/spanner/docs/true-time-external-consistency
- The Tail at Scale, Dean and Barroso | https://www.barroso.org/publications/TheTailAtScale.pdf
- SWIM: scalable membership protocol | https://www.cs.cornell.edu/projects/Quicksilver/public_pdfs/SWIM.pdf
- Metastable Failures in Distributed Systems (HotOS 2021) | https://sigops.org/s/conferences/hotos/2021/papers/hotos21-s11-bronson.pdf
- Use of Formal Methods at Amazon Web Services | https://lamport.azurewebsites.net/tla/formal-methods-amazon.pdf
- Consistency models, Jepsen | https://jepsen.io/consistency/models
- Jepsen: etcd 3.4.3 | https://jepsen.io/analyses/etcd-3.4.3
- Jepsen: Scylla 4.2-rc3 | https://jepsen.io/analyses/scylla-4.2-rc3
- How to do distributed locking, Martin Kleppmann | https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html
- Is Redlock safe?, antirez | https://antirez.com/news/101
- Distributed locks with Redis, documentation | https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/
- Scripting with Lua, Redis documentation | https://redis.io/docs/latest/develop/programmability/eval-intro/
- etcd tuning | https://etcd.io/docs/v3.6/tuning/
- etcd compared with other key-value stores | https://etcd.io/docs/v3.6/learning/why/
- PostgreSQL replication settings | https://www.postgresql.org/docs/current/runtime-config-replication.html
- Cassandra hints | https://cassandra.apache.org/doc/latest/cassandra/managing/operating/hints.html
- Kafka 4.4 design | https://kafka.apache.org/44/design/design/
- Kafka 4.4 broker configuration | https://kafka.apache.org/44/configuration/broker-configs/
- Kafka 4.4 upgrade notes | https://kafka.apache.org/44/getting-started/upgrade/
- Kafka eligible leader replicas | https://kafka.apache.org/44/operations/eligible-leader-replicas/
- RabbitMQ quorum queues | https://www.rabbitmq.com/docs/quorum-queues
- Amazon SQS message quotas | https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html
- DynamoDB partition key design | https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html
- nginx upstream module | https://nginx.org/en/docs/http/ngx_http_upstream_module.html
- Envoy panic threshold | https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/load_balancing/panic_threshold
- Handling overload, Google SRE book | https://sre.google/sre-book/handling-overload/
- Timeouts, retries and backoff with jitter, AWS | https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter
- Load shedding, AWS | https://builder.aws.com/content/3Eun1EEyX6p2e3VYNyRLSJzLuMV/using-load-shedding-to-avoid-overload
- Shuffle sharding, AWS | https://builder.aws.com/content/3F06NpJ8YeoIGP8VHTw4n81pFn8/workload-isolation-using-shuffle-sharding
- Counting things, Cloudflare | https://blog.cloudflare.com/counting-things-a-lot-of-different-things/
- Idempotent requests, Stripe | https://docs.stripe.com/api/idempotent_requests
- Exactly-once delivery, Segment | https://www.twilio.com/en-us/blog/insights/exactly-once-delivery/
- How Figma scaled its databases | https://www.figma.com/blog/how-figmas-databases-team-lived-to-tell-the-scale/
- Slack's migration to a cellular architecture | https://slack.engineering/slacks-migration-to-a-cellular-architecture/
- Leap second and Cloudflare DNS | https://blog.cloudflare.com/how-and-why-the-leap-second-affected-cloudflare-dns/
- GitHub, October 21 post-incident analysis | https://blog.github.com/news-insights/company-news/oct21-post-incident-analysis/
- Amazon S3 disruption, 28 February 2017 | https://aws.amazon.com/message/41926/
- Facebook outage of 4 October 2021 | https://engineering.fb.com/2021/10/05/networking-traffic/outage-details/
- Roblox return to service, October 2021 | https://about.roblox.com/newsroom/2022/01/roblox-return-to-service-10-28-10-31-2021
- A Byzantine failure in the real world, Cloudflare | https://blog.cloudflare.com/a-byzantine-failure-in-the-real-world/
- AWS event in us-east-1, October 2025 | https://aws.amazon.com/message/101925/
- Distributed systems interview questions, Fonzi | https://fonzi.ai/blog/distributed-systems-interview-questions
- Top 50 distributed systems interview questions | https://perfectnotes-eeg.pages.dev/interview-questions/distributed-systems/top-50-distributed-systems-interview-questions
- Distributed system interview questions, Alibaba Cloud | https://www.alibabacloud.com/blog/601126
