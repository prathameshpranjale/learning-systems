short: A metric is a number over time. For response times, a percentile such as p99 shows what slow requests feel like, which an average hides. Histograms store the times in countable buckets, so many servers can be added up.
lessons: system-design/24, system-design/10, distributed-systems/1, microservices/17
---
## In plain words
A teacher wants to know how long pupils need to get to school. The average is 25 minutes. But one child needs two hours. So she lines the pupils up from the fastest to the slowest and asks the 95th of 100: "How long did you need?" This number is honest about the slow end.

A **percentile** is exactly that. **p95 = 480 ms** means: 95% of the requests took 480 ms or less, and 5% took at least that long. p50 is the **median**, the request in the middle. A **metric** is any such number that a system records again and again over time.

## Why it exists
An average mixes everything into one number. Response times are not spread evenly around a middle: most are short, and a few are very long. A few long ones pull the average up, and many short ones hide them. So the average often describes a request that never happened.

The exact way to get a percentile is to keep every value and sort. At 3,000 requests per second, that is 10.8 million values per hour, for each server. And to combine 50 servers, you must send all of them to one place.

So monitoring systems keep something smaller: a few **counters**. The hard part is to choose counters that still answer the question after you add them up.

## How it works
There are three basic kinds of metric:

- A **counter** only goes up: requests so far. The store calculates the speed from two readings.
- A **gauge** goes up and down: memory in use, open connections.
- A **histogram** is a row of counters, one for each range of values.

For each request, the server finds the range and adds one. It stores no list, so the memory stays the same at any traffic.

```graph
node Server A 0 0
node Server B 0 2
node Metrics store 1 1 store
node Add buckets 2 1
node p99 3 1
Server A -> Metrics store: buckets
Server B -> Metrics store: buckets
Metrics store -> Add buckets
Add buckets -> p99
```

In a classic Prometheus histogram the buckets are **cumulative**. The bucket `le="100"` ("less than or equal to 100") contains everything up to 100, so also what is in the bucket for 50. The last one, `+Inf`, contains all requests.

### From buckets back to a percentile
1. Calculate the rank: 95% of 20 requests is request number 19.
2. Find the first cumulative bucket that contains it.
3. Assume that the values are spread evenly inside this bucket, and go the matching part of the way from its lower to its upper edge.

Step 3 is a guess. The result can be wrong by up to the width of the bucket.

## Worked example
Twenty response times in ms, already sorted:

```cells
Fast: 12, 14, 15, 15, 16, 17, 18, 18, 19, *20
Slow: 21, 22, 23, 25, 28, 31, 40, *60, *480, *900
```

The sum is 1,794, so the average is 89.7 ms. But 18 of the 20 requests were faster than that. Now read the percentiles by position, and compare them with the estimate from buckets with the edges 25, 50, 100, 500 and 1,000:

| | Position | True value | Bucket | Estimate |
|---|---|---|---|---|
| p50 | 10 | 20 ms | 0 to 25, holds 14 | 25 × 10 / 14 = 17.9 ms |
| p90 | 18 | 60 ms | 50 to 100, holds 1 | 50 + 50 × 1 / 1 = 100 ms |
| p95 | 19 | 480 ms | 100 to 500, holds 1 | 100 + 400 × 1 / 1 = 500 ms |

The p90 is wrong by 40 ms, because one request alone sits in a wide bucket. With only 20 values, the p99 is simply the slowest one. A useful p99 needs at least some hundred requests.

## In code
Server A is fast and handles 900 requests. Server B is slow and handles 100. The program compares the average of two p99 values, the true p99 of all requests, and the estimate from added buckets. Here each request is counted in one bucket only, not in cumulative ones. All values are below 1,000, so the program needs no `+Inf` bucket.

```python
EDGES = [25, 50, 100, 250, 500, 1000]           # ms, upper edge of each bucket

def percentile(values, p):                      # exact: sort and take the right position
    ordered = sorted(values)
    rank = (p * len(ordered) + 99) // 100       # rounded up
    return ordered[rank - 1]

def histogram(values):
    buckets = [0] * len(EDGES)
    for v in values:
        i = 0
        while v > EDGES[i]:
            i += 1
        buckets[i] += 1
    return buckets

def estimate(buckets, p):                       # only from the counters
    rank, seen = (p * sum(buckets) + 99) // 100, 0
    for i, n in enumerate(buckets):
        if seen + n >= rank:
            low = EDGES[i - 1] if i else 0
            return low + (EDGES[i] - low) * (rank - seen) // n
        seen += n

a = [10 + i % 40 for i in range(900)]           # 10 to 49 ms
b = [200 + i * 7 for i in range(100)]           # 200 to 893 ms
pa, pb = percentile(a, 99), percentile(b, 99)
both = [x + y for x, y in zip(histogram(a), histogram(b))]   # buckets may be added

print(f"p99 of A: {pa}, of B: {pb}")
print(f"average of the two: {(pa + pb) // 2}")
print(f"true p99 of all: {percentile(a + b, 99)}")
print("added buckets:", *both)
print(f"p99 from buckets: {estimate(both, 99)}")
print(f"at most 250 ms: {sum(both[:4])} of {sum(both)}")
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    static final int[] EDGES = {25, 50, 100, 250, 500, 1000}; // ms, upper edge of each bucket

    static int percentile(int[] values, int p) {   // exact: sort and take the right position
        int[] ordered = values.clone();
        Arrays.sort(ordered);
        return ordered[(p * ordered.length + 99) / 100 - 1];
    }

    static int[] histogram(int[] values) {
        int[] buckets = new int[EDGES.length];
        for (int v : values) {
            int i = 0;
            while (v > EDGES[i]) i++;
            buckets[i]++;
        }
        return buckets;
    }

    static int estimate(int[] buckets, int p) {    // only from the counters
        int rank = (p * IntStream.of(buckets).sum() + 99) / 100, seen = 0;
        for (int i = 0; i < buckets.length; i++) {
            if (seen + buckets[i] >= rank) {
                int low = i == 0 ? 0 : EDGES[i - 1];
                return low + (EDGES[i] - low) * (rank - seen) / buckets[i];
            }
            seen += buckets[i];
        }
        throw new IllegalArgumentException("no data");
    }

    public static void main(String[] args) {
        int[] a = IntStream.range(0, 900).map(i -> 10 + i % 40).toArray();  // 10 to 49 ms
        int[] b = IntStream.range(0, 100).map(i -> 200 + i * 7).toArray();  // 200 to 893 ms
        int[] all = IntStream.concat(IntStream.of(a), IntStream.of(b)).toArray();
        int pa = percentile(a, 99), pb = percentile(b, 99);
        int[] ha = histogram(a), hb = histogram(b), both = new int[EDGES.length];
        Arrays.setAll(both, i -> ha[i] + hb[i]);   // buckets may be added

        System.out.println("p99 of A: " + pa + ", of B: " + pb);
        System.out.println("average of the two: " + (pa + pb) / 2);
        System.out.println("true p99 of all: " + percentile(all, 99));
        System.out.println("added buckets: " + IntStream.of(both).mapToObj(String::valueOf)
                .collect(Collectors.joining(" ")));
        System.out.println("p99 from buckets: " + estimate(both, 99));
        System.out.println("at most 250 ms: " + IntStream.of(both).limit(4).sum()
                + " of " + all.length);
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <numeric>
#include <vector>

using Ints = std::vector<int>;
const Ints EDGES = {25, 50, 100, 250, 500, 1000};   // ms, upper edge of each bucket

int percentile(Ints v, int p) {                     // a copy, because it changes the order
    auto at = v.begin() + (p * static_cast<int>(v.size()) + 99) / 100 - 1;
    std::nth_element(v.begin(), at, v.end());       // cheaper than a full sort
    return *at;
}

Ints histogram(const Ints& values) {
    Ints buckets(EDGES.size());
    for (int v : values)                            // first edge that is >= v
        buckets[std::lower_bound(EDGES.begin(), EDGES.end(), v) - EDGES.begin()]++;
    return buckets;
}

int estimate(const Ints& buckets, int p) {          // only from the counters
    int rank = (p * std::accumulate(buckets.begin(), buckets.end(), 0) + 99) / 100, seen = 0;
    for (size_t i = 0; i < buckets.size(); i++) {
        if (seen + buckets[i] >= rank) {
            int low = i ? EDGES[i - 1] : 0;
            return low + (EDGES[i] - low) * (rank - seen) / buckets[i];
        }
        seen += buckets[i];
    }
    return -1;
}

int main() {
    Ints a, b;
    for (int i = 0; i < 900; i++) a.push_back(10 + i % 40);   // 10 to 49 ms
    for (int i = 0; i < 100; i++) b.push_back(200 + i * 7);   // 200 to 893 ms
    int pa = percentile(a, 99), pb = percentile(b, 99);
    Ints both = histogram(a), hb = histogram(b), all = a;
    for (size_t i = 0; i < both.size(); i++) both[i] += hb[i];   // buckets may be added
    all.insert(all.end(), b.begin(), b.end());

    std::cout << "p99 of A: " << pa << ", of B: " << pb << "\n"
              << "average of the two: " << (pa + pb) / 2 << "\n"
              << "true p99 of all: " << percentile(all, 99) << "\nadded buckets:";
    for (int n : both) std::cout << " " << n;
    std::cout << "\np99 from buckets: " << estimate(both, 99) << "\nat most 250 ms: "
              << std::accumulate(both.begin(), both.begin() + 4, 0) << " of " << all.size() << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
)

var edges = [6]int{25, 50, 100, 250, 500, 1000} // ms, upper edge of each bucket

func percentile(values []int, p int) int { // exact: sort and take the right position
	ordered := slices.Sorted(slices.Values(values))
	return ordered[(p*len(ordered)+99)/100-1]
}

func histogram(values []int) (buckets [6]int) {
	for _, v := range values {
		i := 0
		for v > edges[i] {
			i++
		}
		buckets[i]++
	}
	return
}

func estimate(buckets [6]int, total, p int) int { // only from the counters
	rank, seen, low := (p*total+99)/100, 0, 0
	for i, n := range buckets {
		if seen+n >= rank {
			return low + (edges[i]-low)*(rank-seen)/n
		}
		seen, low = seen+n, edges[i]
	}
	return -1
}

func main() {
	var a, b []int
	for i := range 900 {
		a = append(a, 10+i%40) // 10 to 49 ms
	}
	for i := range 100 {
		b = append(b, 200+i*7) // 200 to 893 ms
	}
	pa, pb, both, all := percentile(a, 99), percentile(b, 99), histogram(a), slices.Concat(a, b)
	for i, n := range histogram(b) {
		both[i] += n // buckets may be added
	}
	fmt.Printf("p99 of A: %d, of B: %d\n", pa, pb)
	fmt.Println("average of the two:", (pa+pb)/2)
	fmt.Println("true p99 of all:", percentile(all, 99))
	fmt.Println("added buckets:", both[0], both[1], both[2], both[3], both[4], both[5])
	fmt.Println("p99 from buckets:", estimate(both, len(all), 99))
	fmt.Println("at most 250 ms:", both[0]+both[1]+both[2]+both[3], "of", len(all))
}
```

```js
const EDGES = [25, 50, 100, 250, 500, 1000];    // ms, upper edge of each bucket
const sum = values => values.reduce((x, y) => x + y, 0);

function percentile(values, p) {                // exact: sort and take the right position
  const ordered = [...values].sort((x, y) => x - y);  // without the function: sorted as text
  return ordered[Math.ceil(p * ordered.length / 100) - 1];
}

function histogram(values) {
  const buckets = EDGES.map(() => 0);
  for (const v of values) buckets[EDGES.findIndex(edge => v <= edge)]++;
  return buckets;
}

function estimate(buckets, p) {                 // only from the counters
  const rank = Math.ceil(p * sum(buckets) / 100);
  let seen = 0;
  for (const [i, n] of buckets.entries()) {
    if (seen + n >= rank) {
      const low = i ? EDGES[i - 1] : 0;
      return low + Math.floor((EDGES[i] - low) * (rank - seen) / n);
    }
    seen += n;
  }
}

const a = Array.from({ length: 900 }, (_, i) => 10 + i % 40);   // 10 to 49 ms
const b = Array.from({ length: 100 }, (_, i) => 200 + i * 7);   // 200 to 893 ms
const pa = percentile(a, 99), pb = percentile(b, 99);
const hb = histogram(b), both = histogram(a).map((n, i) => n + hb[i]); // buckets may be added

console.log(`p99 of A: ${pa}, of B: ${pb}`);
console.log(`average of the two: ${Math.floor((pa + pb) / 2)}`);
console.log(`true p99 of all: ${percentile([...a, ...b], 99)}`);
console.log('added buckets:', both.join(' '));
console.log(`p99 from buckets: ${estimate(both, 99)}`);
console.log(`at most 250 ms: ${sum(both.slice(0, 4))} of ${sum(both)}`);
```

```output
p99 of A: 49, of B: 886
average of the two: 467
true p99 of all: 823
added buckets: 368 532 0 8 35 57
p99 from buckets: 912
at most 250 ms: 908 of 1000
```

**What differs between the languages.** JavaScript sorts numbers as text if you give no comparison function, so 1000 comes before 25. C++ has `nth_element`, which finds one position in O(n) on average and needs no full sort. In a real server many threads count at the same time: use `LongAdder` in Java and atomic counters in C++ and Go.

## What goes wrong
- **Averaging percentiles.** A dashboard shows the mean of 50 p99 values. The result has no meaning, because a quiet server counts as much as a busy one. A mean weighted by traffic is wrong too. Add the buckets first and calculate once. This needs the same edges on all servers.
- **The limit is not an edge.** Your target is 300 ms, but the edges are 250 and 500. "Share under 300 ms" is then a guess. Put an edge exactly at the target of your [[slo]].
- **The last bucket swallows the truth.** Everything above the last edge lands in `+Inf`. Prometheus then returns the last finite edge. The p99 is a flat line at 10 s, while users wait for 40 s.
- **A label with too many values.** Each combination of labels is its own set of counters. With `user_id` as a label, one million users and 12 buckets make at least 12 million series, and the metrics store runs out of memory.
- **Mixing success and errors.** Errors are often fast. During a failure, the p50 gets better. Record the status, and look at the two groups separately.

| Look at | To learn |
|---|---|
| p50 | How a normal request feels |
| p95, p99 | How the slow ones feel, and how often users meet them |
| Maximum | Timeouts and stuck requests |
| Average | Total work, for capacity and [[littles-law]] |

## One level deeper
**The order in PromQL matters.** The usual query is `histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))`. First `rate`, for each server, because it notices when a counter restarts at 0. Then `sum`, then the percentile. If you sum first, a restart of one server looks like a fall of the total, and the rate is wrong.

**Better buckets.** Fixed edges need a good guess in advance. **Native histograms** in Prometheus use edges that grow by a constant factor, so the relative error is the same for 2 ms and for 20 s. Their documentation prefers them where they are available. HdrHistogram and the t-digest are other compact forms that can be merged.

**Coordinated omission** is the subtle point. A load test sends a request, waits for the answer, and then sends the next one. It plans 100 per second. The server stops for 10 seconds. The tool records **one** slow request and not the 1,000 that real users would have sent in this time. The p99 looks excellent. A good tool sends by a fixed plan and measures from the **planned** start. For the same reason, a server that measures only its own work does not see the time in the queue before it.

**Percentiles do not add up along a path.** If two calls run one after the other, the p99 of the sum is usually not the sum of both p99 values, because the slow moments seldom meet. With many parallel calls it is the opposite: the slowest one decides. See [[tail-latency]].

## Check yourself
? What does "p99 is 800 ms" mean?
! 99% of the requests in this time took 800 ms or less. One of 100 took at least that long. It says nothing about how slow the slowest one was.

? Why can you add histograms, but not average percentiles?
! A bucket is a count, and counts of different servers can be added. A percentile is a position in a sorted list. After the list is gone, you do not know how many requests stand behind it, or how they were spread.

? Ten servers report a p99 of 100 ms each. An eleventh reports 5 s. What is the p99 of all?
! You cannot say more than "between 100 ms and 5 s". The 5 s only mean that about 1% of the requests on that server are so slow. If it has 9% of the traffic and its other requests are fast, these are 0.09% of all, and the total p99 stays near 100 ms. If all its requests take 5 s, the total p99 is 5 s. You need the buckets.

? After a release the p99 falls from 900 ms to 200 ms. Nothing was made faster. What do you check?
! First the errors: requests that used to be slow may fail quickly now. Then the traffic: perhaps many cheap requests, such as health checks, came into the same metric. Then the buckets and labels: did somebody change the edges?
