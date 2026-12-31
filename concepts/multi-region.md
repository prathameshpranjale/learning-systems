short: Running a system in two or more distant regions protects it from the loss of a whole region and brings it nearer to users. The price is slow synchronous writes, or a copy that is a little behind.
lessons: distributed-systems/16, system-design/12, dns/3, distributed-systems/4
---
## In plain words
A company keeps all contracts in one building. If the building burns, the company ends. So it opens a second archive in another city and sends copies there every evening. Now a fire costs at most one day of papers. To lose nothing at all, no contract may count as signed until the other city has confirmed its copy. Then every signature takes longer.

**Multi-region** means that a system runs in two or more *regions*, groups of data centres that lie hundreds or thousands of kilometres apart. The central question is always: do you wait for the far copy, or not?

## Why it exists
A cloud region is divided into *zones*, separate data centres near each other. Copies in three zones protect you from a broken server, a fire or a power cut in one building.

Two reasons remain for more regions:

- **Survival.** A region can fail as a whole: a flood, a cut network, or far more often a software or configuration mistake in a service that the whole region uses.
- **Distance.** A user in Sydney who talks to a server in Ireland waits about 250 ms or more for each round trip.

A third reason comes from laws or contracts: some data must stay in a certain country.

## How it works
### The number that decides
Light in glass fibre travels about 200,000 km per second. Mumbai to Singapore is about 3,900 km, so a round trip takes at least 39 ms. Real cables take detours. Between zones it is about 1 ms.

### Two basic forms
In **active-passive**, one region serves all requests. The other one receives a copy and waits. In **active-active**, both regions serve users.

```graph
node Users 0 0 user
node DNS or anycast 1 0
node Region A 2 0
node Region B 2 1
node Database A 3 0 store
node Database B 3 1 store
Users -> DNS or anycast
DNS or anycast -> Region A: active
DNS or anycast --> Region B: after a failover
Region A -> Database A: writes
Region B -> Database B
Database A -> Database B: copy
```

Two numbers describe the goal. **RPO** (recovery point objective) says how much data you may lose, measured in time. **RTO** (recovery time objective) says how long you may be down.

### When does the writer hear "OK"?
- **Asynchronous copy**: after the local write. This is fast, but the newest writes exist in one region only.
- **Synchronous copy**: after another region has confirmed. No confirmed write is lost, but every write pays the distance. If the region that you wait for cannot be reached, writes stop.

### The failover, in order
1. **Decide** that the region is really gone, and not only your view of it. See [[failure-detection]].
2. **Fence** the old region, so that its database takes no more writes. Otherwise you get a split brain, see [[failover]].
3. **Promote** the copy. Note the position in the log where it ends.
4. **Check capacity**, then lead the users over with DNS or [[anycast-cdn|anycast]].
5. **Later**, rebuild the old region as a copy.

## Worked example
A shop writes 200 orders per second. The lag of the asynchronous copy is normally 0.5 seconds.

| Situation | Lag | Orders lost with the region |
|---|---|---|
| Normal afternoon | 0.5 s | 200 × 0.5 = 100 |
| Bad network before the crash | 45 s | 200 × 45 = 9,000 |
| Synchronous | 0 | 0 |

Plan with the second row. Before a region fails, its network is often already bad.

Now the price of the synchronous copy. A round trip takes 60 ms, and the local write 1 ms. One order takes 61 ms instead of 1 ms. Many orders can wait in parallel. But one *row* that every order changes, such as the stock of a popular product, is locked during the commit. It can change only 1,000 / 61 = **16 times per second**.

Last, the capacity. Two active regions run at 65% each. One fails, and the other needs 130%. With N regions, each may run at most at (N - 1) / N: 50% with two, 67% with three.

## In code
Two small simulations. In the first, a client writes every 10 ms, and region A is lost at 1,000 ms. The nearest region is 60 ms away (round trip), the other one 120 ms. "Unknown" are writes that were sent but not answered before the crash. In the second, a network cut separates two active regions, and both sell the same product.

```python
LOST_AT, EVERY, LOCAL = 1000, 10, 1
NEAR, FAR = 60, 120                              # round trips to the other two regions

def region_loss(name, commit, copied):
    """commit: ms until the client hears OK. copied: ms until another region has the write."""
    safe = lost = unknown = 0
    for sent in range(0, LOST_AT, EVERY):
        if sent + commit > LOST_AT:
            unknown += 1                         # no answer: it may exist or not
        elif sent + copied > LOST_AT:
            lost += 1                            # the client heard OK, and it is gone
        else:
            safe += 1
    print(f"{name}: OK after {commit} ms, safe {safe}, lost {lost}, unknown {unknown}, "
          f"one row {1000 // commit}/s")

def sell(stock, wanted):
    return min(stock, wanted)

region_loss("async, lag 100 ms ", LOCAL, LOCAL + 100)
region_loss("async, lag 700 ms ", LOCAL, LOCAL + 700)
region_loss("2 of 3 regions    ", LOCAL + NEAR, LOCAL + NEAR // 2)
region_loss("all 3 regions     ", LOCAL + FAR, LOCAL + NEAR // 2)

STOCK, WANT_A, WANT_B = 10, 7, 6
a, b = sell(STOCK, WANT_A), sell(STOCK, WANT_B)  # each region sees the full stock
print(f"last write wins: sold {a + b} of {STOCK}, stock says {STOCK - b}")   # B wrote last
a, b = sell(STOCK // 2, WANT_A), sell(STOCK // 2, WANT_B)   # each region owns a half
print(f"quota per region: sold {a + b} of {STOCK}, stock says {STOCK - a - b}")
```

```java
public class Main {
    static final int LOST_AT = 1000, EVERY = 10, LOCAL = 1;
    static final int NEAR = 60, FAR = 120;       // round trips to the other two regions

    /** commit: ms until the client hears OK. copied: ms until another region has the write. */
    static void regionLoss(String name, int commit, int copied) {
        int safe = 0, lost = 0, unknown = 0;
        for (int sent = 0; sent < LOST_AT; sent += EVERY) {
            if (sent + commit > LOST_AT) unknown++;      // no answer: it may exist or not
            else if (sent + copied > LOST_AT) lost++;    // the client heard OK, and it is gone
            else safe++;
        }
        System.out.printf("%s: OK after %d ms, safe %d, lost %d, unknown %d, one row %d/s%n",
                name, commit, safe, lost, unknown, 1000 / commit);
    }

    static int sell(int stock, int wanted) { return Math.min(stock, wanted); }

    public static void main(String[] args) {
        regionLoss("async, lag 100 ms ", LOCAL, LOCAL + 100);
        regionLoss("async, lag 700 ms ", LOCAL, LOCAL + 700);
        regionLoss("2 of 3 regions    ", LOCAL + NEAR, LOCAL + NEAR / 2);
        regionLoss("all 3 regions     ", LOCAL + FAR, LOCAL + NEAR / 2);

        int stock = 10, wantA = 7, wantB = 6;
        int a = sell(stock, wantA), b = sell(stock, wantB);   // each region sees the full stock
        System.out.printf("last write wins: sold %d of %d, stock says %d%n",
                a + b, stock, stock - b);                     // B wrote last
        a = sell(stock / 2, wantA);                           // each region owns a half
        b = sell(stock / 2, wantB);
        System.out.printf("quota per region: sold %d of %d, stock says %d%n",
                a + b, stock, stock - a - b);
    }
}
```

```cpp
#include <algorithm>
#include <cstdio>

constexpr int LOST_AT = 1000, EVERY = 10, LOCAL = 1;
constexpr int NEAR_RTT = 60, FAR_RTT = 120;      // round trips to the other two regions

// commit: ms until the client hears OK. copied: ms until another region has the write.
void region_loss(const char* name, int commit, int copied) {
    int safe = 0, lost = 0, unknown = 0;
    for (int sent = 0; sent < LOST_AT; sent += EVERY) {
        if (sent + commit > LOST_AT) ++unknown;      // no answer: it may exist or not
        else if (sent + copied > LOST_AT) ++lost;    // the client heard OK, and it is gone
        else ++safe;
    }
    std::printf("%s: OK after %d ms, safe %d, lost %d, unknown %d, one row %d/s\n",
                name, commit, safe, lost, unknown, 1000 / commit);
}

int sell(int stock, int wanted) { return std::min(stock, wanted); }

int main() {
    region_loss("async, lag 100 ms ", LOCAL, LOCAL + 100);
    region_loss("async, lag 700 ms ", LOCAL, LOCAL + 700);
    region_loss("2 of 3 regions    ", LOCAL + NEAR_RTT, LOCAL + NEAR_RTT / 2);
    region_loss("all 3 regions     ", LOCAL + FAR_RTT, LOCAL + NEAR_RTT / 2);

    constexpr int stock = 10, want_a = 7, want_b = 6;
    int a = sell(stock, want_a), b = sell(stock, want_b);   // each region sees the full stock
    std::printf("last write wins: sold %d of %d, stock says %d\n",
                a + b, stock, stock - b);                   // B wrote last
    a = sell(stock / 2, want_a);                            // each region owns a half
    b = sell(stock / 2, want_b);
    std::printf("quota per region: sold %d of %d, stock says %d\n",
                a + b, stock, stock - a - b);
}
```

```go
package main

import "fmt"

const (
	lostAt, every, local = 1000, 10, 1
	near, far            = 60, 120 // round trips to the other two regions
)

// commit: ms until the client hears OK. copied: ms until another region has the write.
func regionLoss(name string, commit, copied int) {
	safe, lost, unknown := 0, 0, 0
	for sent := 0; sent < lostAt; sent += every {
		switch {
		case sent+commit > lostAt:
			unknown++ // no answer: it may exist or not
		case sent+copied > lostAt:
			lost++ // the client heard OK, and it is gone
		default:
			safe++
		}
	}
	fmt.Printf("%s: OK after %d ms, safe %d, lost %d, unknown %d, one row %d/s\n",
		name, commit, safe, lost, unknown, 1000/commit)
}

func sell(stock, wanted int) int { return min(stock, wanted) }

func main() {
	regionLoss("async, lag 100 ms ", local, local+100)
	regionLoss("async, lag 700 ms ", local, local+700)
	regionLoss("2 of 3 regions    ", local+near, local+near/2)
	regionLoss("all 3 regions     ", local+far, local+near/2)

	const stock, wantA, wantB = 10, 7, 6
	a, b := sell(stock, wantA), sell(stock, wantB) // each region sees the full stock
	fmt.Printf("last write wins: sold %d of %d, stock says %d\n",
		a+b, stock, stock-b) // B wrote last
	a, b = sell(stock/2, wantA), sell(stock/2, wantB) // each region owns a half
	fmt.Printf("quota per region: sold %d of %d, stock says %d\n",
		a+b, stock, stock-a-b)
}
```

```js
const LOST_AT = 1000, EVERY = 10, LOCAL = 1;
const NEAR = 60, FAR = 120;                      // round trips to the other two regions

// commit: ms until the client hears OK. copied: ms until another region has the write.
function regionLoss(name, commit, copied) {
  let safe = 0, lost = 0, unknown = 0;
  for (let sent = 0; sent < LOST_AT; sent += EVERY) {
    if (sent + commit > LOST_AT) unknown++;      // no answer: it may exist or not
    else if (sent + copied > LOST_AT) lost++;    // the client heard OK, and it is gone
    else safe++;
  }
  console.log(`${name}: OK after ${commit} ms, safe ${safe}, lost ${lost}, ` +
    `unknown ${unknown}, one row ${Math.floor(1000 / commit)}/s`);
}

const sell = (stock, wanted) => Math.min(stock, wanted);

regionLoss('async, lag 100 ms ', LOCAL, LOCAL + 100);
regionLoss('async, lag 700 ms ', LOCAL, LOCAL + 700);
regionLoss('2 of 3 regions    ', LOCAL + NEAR, LOCAL + NEAR / 2);
regionLoss('all 3 regions     ', LOCAL + FAR, LOCAL + NEAR / 2);

const STOCK = 10, WANT_A = 7, WANT_B = 6;
let a = sell(STOCK, WANT_A), b = sell(STOCK, WANT_B);   // each region sees the full stock
console.log(`last write wins: sold ${a + b} of ${STOCK}, stock says ${STOCK - b}`); // B wrote last
a = sell(STOCK / 2, WANT_A);                     // each region owns a half
b = sell(STOCK / 2, WANT_B);
console.log(`quota per region: sold ${a + b} of ${STOCK}, stock says ${STOCK - a - b}`);
```

```output
async, lag 100 ms : OK after 1 ms, safe 90, lost 10, unknown 0, one row 1000/s
async, lag 700 ms : OK after 1 ms, safe 30, lost 70, unknown 0, one row 1000/s
2 of 3 regions    : OK after 61 ms, safe 94, lost 0, unknown 6, one row 16/s
all 3 regions     : OK after 121 ms, safe 88, lost 0, unknown 12, one row 8/s
last write wins: sold 13 of 10, stock says 4
quota per region: sold 10 of 10, stock says 0
```

With last write wins, 13 items were sold from a stock of 10, and the database shows 4 left. The quota sells only what exists.

**What differs between the languages.** In a real client, look at how long an old address lives after a DNS failover. A pooled connection never asks DNS again while it is open. Java also keeps answers itself, 30 seconds by default (`networkaddress.cache.ttl`). Limit the lifetime of pooled connections, in Go for example with `SetConnMaxLifetime` for databases.

## What goes wrong
- **The standby was never tested.** On the bad day a secret is missing, a partner allows only the old addresses, and the servers are too small. Switch over on purpose, for example every quarter.
- **Both regions run at 65%.** The failover then overloads the healthy region too. Reserve the capacity in advance.
- **Read after write from the wrong region.** A user saves in region A and reads from the copy in B. The change seems lost. This is [[eventual-consistency]]. Send a user to the region of the write for a while, or keep them in one home region.
- **A hidden dependency.** The login service, the image registry or the DNS control lives only in region A. List every call that crosses the border.

| Choose | When |
|---|---|
| One region, three zones | Most systems. A few hours of downtime every few years are acceptable |
| Active-passive, asynchronous | You must survive the loss, and some seconds of data may be missing |
| Active-active with a home region per user | Users on several continents, data belongs mostly to one user |
| Synchronous over three regions | Money or inventory that must not be lost, and 50 ms more per write is fine |

## One level deeper
**Real products choose different points.** An Aurora global database copies asynchronously, and AWS describes its RPO for an unplanned failover in seconds. DynamoDB global tables use asynchronous copies and last write wins by default. Since 2025 there is also a strongly consistent mode with exactly three regions, where a write is confirmed after at least one other region has it. Google's Spanner uses Paxos, a consensus algorithm with the same goal as [[raft]].

**A majority waits for the nearest neighbour.** With three regions, a [[quorum]] is two. The leader needs only the faster of the two others: 61 ms in the program, not 121. And if one region is lost, the other two continue, while "all 3" would stop. The *placement* of the regions decides the write time.

**Two regions cannot decide alone.** If the connection between A and B breaks, neither can know if the other is dead or only unreachable. The [[cap-theorem]] describes the choice: stop writing, or risk two versions. A small third place that only votes, called a *witness*, solves it.

**The subtle point: regions protect only against faults that are not shared.** A wrong configuration that is rolled out to all regions at once takes all of them down. So does a `DELETE` without a `WHERE`, which replication copies faithfully. Roll out region by region with a pause between them, and keep backups that no replication can overwrite.

## Check yourself
? What is the difference between RPO and RTO?
! RPO is how much data you may lose, measured in time. RTO is how long the service may be down. A nightly backup has an RPO of up to 24 hours.

? Why is a synchronous copy normal between zones but rare between regions?
! A round trip between zones is about 1 ms, between regions tens of milliseconds or more. Each write pays this time.

? Three active regions share the load equally. How busy may each be, if one may fail?
! The remaining two must carry everything, so at most 2/3, about 67%. In practice take less.

? After a failover, 300 customers have a confirmation email for an order that is not in the database. What happened, and what can you do?
! The orders were confirmed after the local write, and the asynchronous copy did not have them yet. When the old region returns, compare its log from the promote position on, and add the missing orders. In future, confirm such writes only after a second region has them.
