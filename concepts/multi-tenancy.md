short: One running system serves many customer companies, called tenants. Each must see only its own data, and none may slow the others down.
lessons: api-design/17, system-design/16, api-design/15
---
## In plain words
An office building has forty companies in it. They share the lift, the water and the entrance, so each pays much less than for a house of its own. But the key of one company must not open the door of another. And if one company fills the lift with furniture all morning, the others are angry.

**Multi-tenancy** means that one running system serves many customers, called **tenants**, and keeps them apart. A tenant is usually a company with its own users: a school, a clinic, a shop. The system must separate two things: the **data**, so that nobody sees a stranger's rows, and the **load**, so that one tenant cannot use up everything.

## Why it exists
The simple way is one installation per customer: own servers, own database. With 5 customers this works. With 900 it means 900 upgrades, 900 backups and 900 databases, most of them idle at any moment. A bug fix takes weeks to reach everybody.

Sharing solves the cost. A new customer is one new row and not a new server. But sharing creates two dangers that did not exist before:

- One forgotten filter shows the data of one company to another. For a business product this is the worst possible bug.
- One big import takes all database connections. The tenants who suffer did nothing wrong. This is the **noisy neighbour**.

## How it works
### 1. Find the tenant
The tenant comes from something that the client cannot choose freely: the verified token, the API key or the session. It never comes from a field in the body. The host name (`school7.app.test`) can select a tenant, but then the server must check that the user belongs to it.

### 2. Carry it everywhere
The request gets a **tenant context**. Every layer uses it.

```graph
node Request 0 1 user
node Auth 1 1
node Tenant context 2 1
node Database rows 3 0 store
node Cache keys 3 1 store
node Queue, files 3 2 queue
Request -> Auth: token
Auth -> Tenant context: tenant 7
Tenant context -> Database rows: filter
Tenant context -> Cache keys: t7:...
Tenant context -> Queue, files: tenant id
```

### 3. Choose how to separate the data
| Model | Idea | Weak point |
|---|---|---|
| Pool: shared tables | Each row has a `tenant_id` | A forgotten filter leaks |
| Schema per tenant | Same tables, repeated in a namespace | 900 tenants × 80 tables = 72,000 tables to change in each release |
| Silo: database per tenant | Full separation | Cost, and many databases to operate |

Many products mix them: small customers in the pool, a few large ones in a silo. A small **catalog** then says where each tenant lives.

### 4. Share the capacity
Give each tenant limits: requests per second ([[rate-limiting]]), jobs that run at the same time, and storage. Let workers take jobs from the tenants in turn.

## Worked example
A shared database allows 10 queries at the same time. Tenant A starts an export with 40 queries of 3 seconds each. A moment later, tenant B sends one short query.

| | No limit | At most 4 at a time per tenant |
|---|---|---|
| A uses | 10 places | 4 places |
| A is finished after | 40 / 10 × 3 = **12 s** | 40 / 4 × 3 = **30 s** |
| B waits | until all 40 of A have started and a place is free: **12 s** | **0 s**, 6 places are free |

```timeline
unit s
No limit, A: 0-12 10 places busy
No limit, B: 0-12! waiting; 12-13 runs
Limit 4, A: 0-30 4 places busy
Limit 4, B: 0-1 runs
```

The export takes 18 seconds longer, and nobody complains, because it runs in the background. B is a teacher who looks at a screen, and gets the answer at once. The price is that 6 places stay empty while B does nothing.

## In code
Two small simulations in one program. The first shows a cache leak: both schools have a class `5b`, and all database reads are correct. The second shows six jobs, first in one queue and then with one queue per tenant.

```python
from collections import deque

ROWS = [(1, "5b", "Asha 91"), (2, "5b", "Ravi 78")]     # tenant, class, best mark

def query(tenant, name):                                # the filter is here, for all callers
    return next((mark for t, c, mark in ROWS if t == tenant and c == name), "nothing")

def report(cache, key, tenant, name):
    if key not in cache:
        cache[key] = query(tenant, name)
    return cache[key]

cache = {}
print("key 5b, school 1:", report(cache, "5b", 1, "5b"))
print("key 5b, school 2:", report(cache, "5b", 2, "5b"), "(leak)")
cache = {}
for tenant in (1, 2):
    print(f"key t{tenant}:5b, school {tenant}:", report(cache, f"t{tenant}:5b", tenant, "5b"))

def fair(jobs):
    queues = {}                                         # one queue per tenant
    for job in jobs:
        queues.setdefault(job[0], deque()).append(job)
    turn, order = deque(queues.values()), []
    while turn:
        q = turn.popleft()
        order.append(q.popleft())
        if q:
            turn.append(q)                              # back to the end of the line
    return order

jobs = ["A1", "A2", "A3", "A4", "B1", "C1"]
print("one queue:", *jobs)
print("in turn:", *fair(jobs))
```

```java
import java.util.*;

public class Main {
    record Row(int tenant, String name, String mark) {}
    static final List<Row> ROWS = List.of(new Row(1, "5b", "Asha 91"), new Row(2, "5b", "Ravi 78"));

    static String query(int tenant, String name) {      // the filter is here, for all callers
        return ROWS.stream().filter(r -> r.tenant() == tenant && r.name().equals(name))
            .map(Row::mark).findFirst().orElse("nothing");
    }
    static String report(Map<String, String> cache, String key, int tenant, String name) {
        return cache.computeIfAbsent(key, k -> query(tenant, name));
    }
    static List<String> fair(List<String> jobs) {
        var queues = new LinkedHashMap<Character, Deque<String>>();   // one queue per tenant
        for (String job : jobs)
            queues.computeIfAbsent(job.charAt(0), t -> new ArrayDeque<>()).add(job);
        var turn = new ArrayDeque<>(queues.values());
        var order = new ArrayList<String>();
        while (!turn.isEmpty()) {
            Deque<String> q = turn.poll();
            order.add(q.poll());
            if (!q.isEmpty()) turn.add(q);              // back to the end of the line
        }
        return order;
    }

    public static void main(String[] args) {
        var cache = new HashMap<String, String>();
        System.out.println("key 5b, school 1: " + report(cache, "5b", 1, "5b"));
        System.out.println("key 5b, school 2: " + report(cache, "5b", 2, "5b") + " (leak)");
        cache.clear();
        for (int t = 1; t <= 2; t++) {
            String key = "t" + t + ":5b";
            System.out.println("key " + key + ", school " + t + ": " + report(cache, key, t, "5b"));
        }
        var jobs = List.of("A1", "A2", "A3", "A4", "B1", "C1");
        System.out.println("one queue: " + String.join(" ", jobs));
        System.out.println("in turn: " + String.join(" ", fair(jobs)));
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <queue>
#include <string>
#include <vector>
using std::string;
using Cache = std::map<string, string>;
using Jobs = std::vector<string>;

struct Row { int tenant; string name, mark; };
const std::vector<Row> ROWS{{1, "5b", "Asha 91"}, {2, "5b", "Ravi 78"}};

string query(int tenant, const string& name) {          // the filter is here, for all callers
    for (const auto& r : ROWS) if (r.tenant == tenant && r.name == name) return r.mark;
    return "nothing";
}
string report(Cache& cache, const string& key, int tenant, const string& name) {
    if (!cache.contains(key)) cache[key] = query(tenant, name);
    return cache[key];
}
Jobs fair(const Jobs& jobs) {
    std::map<char, std::queue<string>> queues;          // one queue per tenant
    for (const auto& job : jobs) queues[job[0]].push(job);
    std::queue<std::queue<string>> turn;
    for (auto& [tenant, q] : queues) turn.push(q);
    Jobs order;
    while (!turn.empty()) {
        auto q = turn.front();
        turn.pop();
        order.push_back(q.front());
        q.pop();
        if (!q.empty()) turn.push(q);                   // back to the end of the line
    }
    return order;
}
void show(const string& title, const Jobs& jobs) {
    std::cout << title;
    for (const auto& job : jobs) std::cout << " " << job;
    std::cout << "\n";
}

int main() {
    Cache cache;
    std::cout << "key 5b, school 1: " << report(cache, "5b", 1, "5b") << "\n";
    std::cout << "key 5b, school 2: " << report(cache, "5b", 2, "5b") << " (leak)\n";
    cache.clear();
    for (int t = 1; t <= 2; ++t) {
        string key = "t" + std::to_string(t) + ":5b";
        std::cout << "key " << key << ", school " << t << ": "
                  << report(cache, key, t, "5b") << "\n";
    }
    const Jobs jobs{"A1", "A2", "A3", "A4", "B1", "C1"};
    show("one queue:", jobs);
    show("in turn:", fair(jobs));
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type row struct {
	tenant     int
	name, mark string
}

var rows = []row{{1, "5b", "Asha 91"}, {2, "5b", "Ravi 78"}}

func query(tenant int, name string) string { // the filter is here, for all callers
	for _, r := range rows {
		if r.tenant == tenant && r.name == name {
			return r.mark
		}
	}
	return "nothing"
}

func report(cache map[string]string, key string, tenant int, name string) string {
	if _, ok := cache[key]; !ok {
		cache[key] = query(tenant, name)
	}
	return cache[key]
}

func fair(jobs []string) (order []string) {
	queues := map[byte][]string{} // one queue per tenant
	var turn []byte               // a Go map has no fixed order, so keep the turns separately
	for _, job := range jobs {
		if _, ok := queues[job[0]]; !ok {
			turn = append(turn, job[0])
		}
		queues[job[0]] = append(queues[job[0]], job)
	}
	for len(turn) > 0 {
		t := turn[0]
		turn = turn[1:]
		order = append(order, queues[t][0])
		queues[t] = queues[t][1:]
		if len(queues[t]) > 0 {
			turn = append(turn, t) // back to the end of the line
		}
	}
	return order
}

func main() {
	cache := map[string]string{}
	fmt.Println("key 5b, school 1:", report(cache, "5b", 1, "5b"))
	fmt.Println("key 5b, school 2:", report(cache, "5b", 2, "5b"), "(leak)")
	clear(cache)
	for t := 1; t <= 2; t++ {
		key := fmt.Sprintf("t%d:5b", t)
		fmt.Printf("key %s, school %d: %s\n", key, t, report(cache, key, t, "5b"))
	}
	jobs := []string{"A1", "A2", "A3", "A4", "B1", "C1"}
	fmt.Println("one queue:", strings.Join(jobs, " "))
	fmt.Println("in turn:", strings.Join(fair(jobs), " "))
}
```

```js
const ROWS = [
  { tenant: 1, name: '5b', mark: 'Asha 91' },
  { tenant: 2, name: '5b', mark: 'Ravi 78' },
];

function query(tenant, name) {                 // the filter is here, for all callers
  return ROWS.find(r => r.tenant === tenant && r.name === name)?.mark ?? 'nothing';
}
function report(cache, key, tenant, name) {
  if (!cache.has(key)) cache.set(key, query(tenant, name));
  return cache.get(key);
}
function fair(jobs) {
  const queues = new Map();                    // one queue per tenant
  for (const job of jobs) {
    if (!queues.has(job[0])) queues.set(job[0], []);
    queues.get(job[0]).push(job);
  }
  const turn = [...queues.values()], order = [];
  while (turn.length) {
    const q = turn.shift();
    order.push(q.shift());
    if (q.length) turn.push(q);                // back to the end of the line
  }
  return order;
}

const cache = new Map();
console.log('key 5b, school 1:', report(cache, '5b', 1, '5b'));
console.log('key 5b, school 2:', report(cache, '5b', 2, '5b'), '(leak)');
cache.clear();
for (const t of [1, 2]) {
  console.log(`key t${t}:5b, school ${t}:`, report(cache, `t${t}:5b`, t, '5b'));
}
const jobs = ['A1', 'A2', 'A3', 'A4', 'B1', 'C1'];
console.log('one queue:', ...jobs);
console.log('in turn:', ...fair(jobs));
```

```output
key 5b, school 1: Asha 91
key 5b, school 2: Asha 91 (leak)
key t1:5b, school 1: Asha 91
key t2:5b, school 2: Ravi 78
one queue: A1 A2 A3 A4 B1 C1
in turn: A1 B1 C1 A2 A3 A4
```

**What differs between the languages.** The order of the turns must be fixed. Python dictionaries, `LinkedHashMap` in Java and `Map` in JavaScript keep the order of insertion. A Go map gives a random order, so the program keeps a separate list. A C++ `std::map` sorts by key, which happens to be the same order here. For the tenant context, servers often use `ThreadLocal` or `ScopedValue` in Java, `contextvars` in Python, `AsyncLocalStorage` in Node, and a `context.Context` argument in Go.

## What goes wrong
- **The tenant comes from the request body.** A user changes `"tenant": 7` to 8 and reads foreign data. Take it from the token, and compare if the client sends one too.
- **A cache key without the tenant.** The program shows it. Build keys in one function that needs a tenant as an argument.
- **A unique rule without the tenant.** `UNIQUE (email)` tells school 2 that the address already exists in another school. Use `UNIQUE (tenant_id, email)`.
- **A background job without a tenant.** The job has no login, so the filter is empty or, worse, switched off. Put the tenant ID into every message.
- **Only requests are counted.** Ten heavy reports cost more than a thousand small reads. Limit jobs that run at the same time, and measure database time per tenant.

| Choose | When |
|---|---|
| Shared tables | Many small customers, low price |
| Own database | Contracts demand it, own region, own backup, very large customer |
| A mix with a catalog | You have both kinds |

## One level deeper
**A second wall in the database.** PostgreSQL has **row-level security**: a policy adds the filter to every query on the table. If row security is on and no policy exists, no rows are visible. Two traps hide here.

1. Superusers, roles with `BYPASSRLS`, and normally the table owner skip the policies. Connect as a different role: [[least-privilege|least privilege]] again.
2. The policy usually reads the tenant from a setting of the connection. A [[connection-pool]] gives the same connection to the next request. If the setting stays, tenant 8 works as tenant 7. Set it only for the current [[transaction]].

```sql
-- once, by the owner of the table
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_rows ON invoices
  USING (tenant_id = current_setting('app.tenant_id')::int);

-- in every request, as the application role
BEGIN;
SELECT set_config('app.tenant_id', '7', true);  -- true = only until the end of this transaction
SELECT * FROM invoices;                         -- the policy adds the filter
COMMIT;
```

If a request forgets to set the tenant, this policy raises an error, because there is no number to compare with. An error is much better than a leak.

Unique rules and foreign keys are checked **without** the policies. A foreign key on `id` alone lets tenant 7 point to an invoice of tenant 8. Use the pair `(tenant_id, id)` in the key.

**Shuffle sharding.** Suppose you have 8 workers. If everybody uses all 8, one tenant with a deadly request stops all. Give each tenant 2 of the 8. There are 8 × 7 / 2 = 28 pairs. A bad tenant kills its pair, but only 1 pair in 28 is the same. Another 12 pairs lose one worker and continue with the other. AWS described this method for Route 53: 2,048 virtual name servers, 4 for each customer domain, about 730 billion combinations.

**Growing.** `tenant_id` is a natural key for [[sharding]], because nearly every query contains it. One very large tenant then makes one shard hot, and the catalog lets you move it.

## Check yourself
? What is a tenant, and how is it different from a user?
! A tenant is a customer of the product, usually a company. It has many users. Data belongs to the tenant, and its users see it according to their roles.

? Where may the tenant ID come from?
! From the verified token, session or API key. A value that the client writes freely, such as a body field or a header, may only be compared with it.

? All SQL queries filter by tenant. Name three other places where data can still leak.
! Cache keys, file paths, and messages in queues. Search indexes, logs and exports are good answers too.

? Row-level security is on. Once a week, one customer sees rows of another for a single request. What do you check?
! How the tenant is set on the connection. If it is a setting for the whole session, a pooled connection keeps it, and a request that forgets to set it works with the old value. Set it inside the transaction, so that it disappears at the end.
