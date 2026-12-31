short: An SLI measures how good a service is for its users, an SLO is the target for it, and the error budget is the part that may go wrong. Together they decide when to wake someone and when to stop releases.
lessons: system-design/14, microservices/4, system-design/24, system-design/4
---
## In plain words
A bus company counts how many buses arrive at most five minutes late. This month it was 97 of 100. The company aims for 95 of 100. So five late buses are allowed, and three are used. Two are left for road works or a new timetable.

The count is the **SLI** (service level indicator): the share of good events. The aim is the **SLO** (service level objective): a target for the SLI over a fixed time. The allowed rest is the **error budget**: `100% - SLO`. If the company promises money back below 90, that is the **SLA** (service level agreement), a contract.

## Why it exists
"The service must be reliable" is not a goal, because nobody can say if it was reached. Without a number, two things go wrong.

**Alerts watch the wrong thing.** A team sets an alarm for CPU above 80%. It rings at night while all users are happy. Then a bad release returns errors with a CPU at 20%, and nothing rings.

**Teams argue.** Product people want features, operations people want calm. Each release becomes a discussion of opinions.

The target 100% does not help. Every change has some risk, so 100% means no changes. Users would not even notice, because their own phone and network fail more often than that. An SLO says how much failure is acceptable, and turns the rest into something that you can spend.

## How it works
```flow
Define a good event > Count good and all > Compare with the SLO > Watch how fast the budget goes > Act
```

1. **Choose the SLI.** `good events / all events`. For an API, a good event is often "no 5xx answer, and faster than 800 ms". Write speed as a share of requests, not as an average. [[metrics-percentiles]] explains why.
2. **Choose the SLO and its window**, for example 99.5% over the last 28 days.
3. **Calculate the budget.** At 99.5%, 0.5% of all requests may be bad.
4. **Watch the burn rate**: `bad share now / allowed bad share`. At rate 1 the budget lasts exactly the whole window. At rate 10 it lasts a tenth.
5. **Act by a rule** that everybody accepted before: a high rate wakes a person, an empty budget stops risky releases.

### Where the alert limits come from
You decide which part of the budget may be lost before someone wakes up. Then the limit follows:

```
burn rate = budget share x SLO window / alert window

2% in 1 hour,   30 days = 720 h:   0.02 x 720 / 1  = 14.4
5% in 6 hours:                     0.05 x 720 / 6  = 6
10% in 3 days:                     0.10 x 720 / 72 = 1
```

These are the values in Google's SRE workbook. The first two wake a person, and the third opens a ticket. Each rule also needs a **short window**, about 1/12 of the long one. The long window proves that the problem matters. The short one proves that it still happens.

## Worked example
A photo service gets 250 uploads per minute. The SLO is 99.5% good over 28 days, which is 40,320 minutes.

- All requests: 250 × 40,320 = 10,080,000
- Budget: 0.5% of them = 50,400 bad requests
- The same budget as a full outage: 0.5% of 40,320 minutes = 201.6 minutes

| What happened | Calculation | Bad requests | Budget used | Burn rate |
|---|---|---|---|---|
| Small constant loss, 0.1% | 10,080,000 × 0.001 | 10,080 | 20.0% | 0.2 |
| Bad release, 20% errors for 2 h | 120 × 250 × 0.2 | 6,000 | 11.9% | 40 |
| Slow database, 4% too slow for 10 h | 600 × 250 × 0.04 | 6,000 | 11.9% | 8 |
| Complete outage, 25 min | 25 × 250 | 6,250 | 12.4% | 200 |
| **Sum** | | **28,330** | **56.2%** | |

The SLI is 1 - 28,330 / 10,080,000 = 99.72%, so the target is met. Now compare the rows. The slow database hurt as many users as the bad release, although no dashboard was fully red. And the largest consumer is the loss that nobody talks about.

## In code
The program checks three alert rules on 200 minutes with 1,000 requests each. The SLO is 99.9%, and the limit is burn rate 14.4. There is a short spike at minute 60 and a real problem at minute 120.

```python
PER_MIN, LIMIT = 1000, 144            # burn rate 14.4 x 0.1% = 144 bad of 10,000

bad = [0] * 200
for m in range(60, 63):
    bad[m] = 200                      # a short spike
for m in range(120, 150):
    bad[m] = 50                       # 5% errors for half an hour

def burning(minute, window):
    first = max(0, minute - window + 1)
    total = (minute - first + 1) * PER_MIN
    return sum(bad[first:minute + 1]) * 10_000 >= LIMIT * total   # integers: no rounding

def show(name, rule):
    parts, start = [], None
    for m in range(len(bad) + 1):
        on = m < len(bad) and rule(m)
        if on and start is None:
            start = m
        if not on and start is not None:
            parts.append(f"{start}-{m - 1}")
            start = None
    print(f"{name}: rings in minutes {', '.join(parts)}")

show("5 min only", lambda m: burning(m, 5))
show("60 min only", lambda m: burning(m, 60))
show("both", lambda m: burning(m, 5) and burning(m, 60))
print(f"budget used: {sum(bad)} of {30 * 24 * 60 * PER_MIN // 1000}")
```

```java
import java.util.*;
import java.util.function.IntPredicate;

public class Main {
    static final int PER_MIN = 1000, LIMIT = 144;   // burn rate 14.4 x 0.1% = 144 bad of 10,000
    static final int[] bad = new int[200];

    static boolean burning(int minute, int window) {
        int first = Math.max(0, minute - window + 1);
        long sum = 0, total = (long) (minute - first + 1) * PER_MIN;
        for (int m = first; m <= minute; m++) sum += bad[m];
        return sum * 10_000 >= LIMIT * total;       // integers: no rounding
    }

    static void show(String name, IntPredicate rule) {
        var parts = new ArrayList<String>();
        int start = -1;
        for (int m = 0; m <= bad.length; m++) {
            boolean on = m < bad.length && rule.test(m);
            if (on && start < 0) start = m;
            if (!on && start >= 0) {
                parts.add(start + "-" + (m - 1));
                start = -1;
            }
        }
        System.out.println(name + ": rings in minutes " + String.join(", ", parts));
    }

    public static void main(String[] args) {
        Arrays.fill(bad, 60, 63, 200);              // a short spike
        Arrays.fill(bad, 120, 150, 50);             // 5% errors for half an hour
        show("5 min only", m -> burning(m, 5));
        show("60 min only", m -> burning(m, 60));
        show("both", m -> burning(m, 5) && burning(m, 60));
        System.out.println("budget used: " + Arrays.stream(bad).sum()
                + " of " + 30 * 24 * 60 * PER_MIN / 1000);
    }
}
```

```cpp
#include <algorithm>
#include <functional>
#include <iostream>
#include <numeric>
#include <string>
#include <vector>

constexpr int PER_MIN = 1000, LIMIT = 144;   // burn rate 14.4 x 0.1% = 144 bad of 10,000
constexpr int MINUTES = 200;
std::vector<int> bad(MINUTES, 0);

bool burning(int minute, int window) {
    int first = std::max(0, minute - window + 1);
    long long total = static_cast<long long>(minute - first + 1) * PER_MIN;
    long long sum = std::accumulate(bad.begin() + first, bad.begin() + minute + 1, 0LL);
    return sum * 10'000 >= LIMIT * total;    // integers: no rounding
}

void show(const std::string& name, const std::function<bool(int)>& rule) {
    std::string parts;
    int start = -1;
    for (int m = 0; m <= MINUTES; m++) {
        bool on = m < MINUTES && rule(m);
        if (on && start < 0) start = m;
        if (!on && start >= 0) {
            if (!parts.empty()) parts += ", ";
            parts += std::to_string(start) + "-" + std::to_string(m - 1);
            start = -1;
        }
    }
    std::cout << name << ": rings in minutes " << parts << "\n";
}

int main() {
    std::fill(bad.begin() + 60, bad.begin() + 63, 200);     // a short spike
    std::fill(bad.begin() + 120, bad.begin() + 150, 50);    // 5% errors for half an hour
    show("5 min only", [](int m) { return burning(m, 5); });
    show("60 min only", [](int m) { return burning(m, 60); });
    show("both", [](int m) { return burning(m, 5) && burning(m, 60); });
    std::cout << "budget used: " << std::accumulate(bad.begin(), bad.end(), 0)
              << " of " << 30 * 24 * 60 * PER_MIN / 1000 << "\n";
}
```

```go
package main

import (
	"fmt"
	"strings"
)

const perMin, limit = 1000, 144 // burn rate 14.4 x 0.1% = 144 bad of 10,000

var bad [200]int

func sum(values []int) (s int) {
	for _, v := range values {
		s += v
	}
	return
}

func burning(minute, window int) bool {
	first := max(0, minute-window+1)
	total := (minute - first + 1) * perMin
	return sum(bad[first:minute+1])*10_000 >= limit*total // integers: no rounding
}

func show(name string, rule func(int) bool) {
	var parts []string
	start := -1
	for m := 0; m <= len(bad); m++ {
		on := m < len(bad) && rule(m)
		if on && start < 0 {
			start = m
		}
		if !on && start >= 0 {
			parts = append(parts, fmt.Sprintf("%d-%d", start, m-1))
			start = -1
		}
	}
	fmt.Printf("%s: rings in minutes %s\n", name, strings.Join(parts, ", "))
}

func main() {
	for m := 60; m < 63; m++ {
		bad[m] = 200 // a short spike
	}
	for m := 120; m < 150; m++ {
		bad[m] = 50 // 5% errors for half an hour
	}
	show("5 min only", func(m int) bool { return burning(m, 5) })
	show("60 min only", func(m int) bool { return burning(m, 60) })
	show("both", func(m int) bool { return burning(m, 5) && burning(m, 60) })
	fmt.Printf("budget used: %d of %d\n", sum(bad[:]), 30*24*60*perMin/1000)
}
```

```js
const PER_MIN = 1000, LIMIT = 144;    // burn rate 14.4 x 0.1% = 144 bad of 10,000

const bad = new Array(200).fill(0);
bad.fill(200, 60, 63);                // a short spike
bad.fill(50, 120, 150);               // 5% errors for half an hour

const sum = values => values.reduce((a, b) => a + b, 0);

function burning(minute, window) {
  const first = Math.max(0, minute - window + 1);
  const total = (minute - first + 1) * PER_MIN;
  return sum(bad.slice(first, minute + 1)) * 10000 >= LIMIT * total; // integers: no rounding
}

function show(name, rule) {
  const parts = [];
  let start = -1;
  for (let m = 0; m <= bad.length; m++) {
    const on = m < bad.length && rule(m);
    if (on && start < 0) start = m;
    if (!on && start >= 0) {
      parts.push(`${start}-${m - 1}`);
      start = -1;
    }
  }
  console.log(`${name}: rings in minutes ${parts.join(', ')}`);
}

show('5 min only', m => burning(m, 5));
show('60 min only', m => burning(m, 60));
show('both', m => burning(m, 5) && burning(m, 60));
console.log(`budget used: ${sum(bad)} of ${30 * 24 * 60 * PER_MIN / 1000}`);
```

```output
5 min only: rings in minutes 60-66, 121-152
60 min only: rings in minutes 137-191
both: rings in minutes 137-152
budget used: 2100 of 43200
```

**What differs between the languages.** The logic is the same. In all five languages `1 - 0.999` is not exactly `0.001` in [[floating-point]], so a comparison exactly at the limit can fall on the wrong side. Compare counts and not shares. In Java and C++ the products need 64 bits when the traffic is real.

**Read the output.** The short rule wakes you for a spike that ends by itself after three minutes. The long rule goes on ringing for 42 minutes after the repair. Both together ring once, and stop three minutes after it.

## What goes wrong
- **The server measures itself.** A dead server reports no errors, so the SLI looks perfect. Count at the [[load-balancer]] or in the client.
- **The SLO copies the current value.** Last month was 99.98%, so the target becomes 99.98%. Now a normal week breaks it. Ask at which level users start to complain.
- **An empty budget has no result.** If releases continue as before, the SLO is only a chart. Agree on the rule first, together with the product side.
- **Too little traffic.** With 20 requests per hour, one failure is a burn rate of 50 at 99.9%. Use a longer window, send artificial test requests, or watch several small services as one.
- **One number hides a group.** 99.9% in total can mean that one customer sees only errors. Look at large customers and important actions separately.

| Term | Who sees it | If it is missed |
|---|---|---|
| SLI | The team | Nothing, it is a measurement |
| SLO | The company | The budget rule applies |
| SLA | The customer | Money back. So it is weaker than the SLO |

## One level deeper
**Hard dependencies multiply.** If every request needs three services with 99.9% each, and their failures are independent, the best result is 0.999³ = 99.7%. You cannot promise 99.9% on top of them. You need [[retry-backoff|retries]], a cached answer, or a request that works without one of them. See [[single-point-of-failure]].

**Two ways to count.** A request-based SLI counts requests. A time-based SLI counts good minutes, for example "a minute is good if 99% of its requests are good". A complete outage at 03:00 with little traffic costs few requests but many minutes. Contracts often use time, because it is easy to explain. For users, requests are usually closer to the truth.

**Rolling or calendar window.** A rolling window of 28 days always contains four weekends, so its value does not jump for that reason. A calendar month gives a new budget on day one.

**The subtle point:** an SLO that is always met by far is also a signal. If the budget is never used, the team may be too careful, and other teams start to depend on a level that nobody promised. Google described that it took its lock service Chubby down on purpose when it was too reliable, so that dependent teams would find their mistakes.

## Check yourself
? What is the difference between an SLI, an SLO and an SLA?
! The SLI is the measured value, such as 99.72% good requests. The SLO is the internal target for it, such as 99.5% over 28 days. The SLA is a contract with a customer that has a penalty, and it is set weaker than the SLO.

? The SLO is 99.9% over 30 days. Right now 3% of the requests fail. How long does a full budget last?
! The burn rate is 0.03 / 0.001 = 30. So the budget lasts 30 days / 30 = 1 day.

? Why does an alert use a long and a short window together?
! The long window makes sure that a real part of the budget is lost, so a short spike wakes nobody. The short window makes sure that the problem still happens, so the alert ends soon after the repair.

? The dashboard shows an SLI of 100% for ten minutes, and support gets many calls. What do you suspect?
! The bad requests are not counted. The service measures itself and is down, or the failure happens before it: DNS, the certificate, the load balancer. Check if the number of requests fell in the same minutes. Then measure closer to the user.
