short: A service boundary decides which code and data belong together and what others may see. A good one lets a team change and release its part alone. It can stand between services, or between modules in one program.
lessons: microservices/0, microservices/18, microservices/19, microservices/15
---
## In plain words
Think of the rooms in a house. You put the stove, the pots and the food in one room, because you need them together. If every pot stood in the bedroom, you could still cook, but you would walk all day. The number of rooms matters little. What you put in the same room matters a lot.

A **service boundary** is such a wall in software. Inside are code and data that change together, owned by one team. Outside, others see only a small, stable interface. A **monolith** is one program that you release as a whole. **Microservices** are separate programs with walls between them. The wall is the important idea, and the network is only one way to build it.

## Why it exists
Take a hotel system that ten people build. All code can call all code, and every query can join every table. This is fast at first. After some years, a change of the invoice table breaks the room search, because a query there reads the table too. Nobody dares to change anything, and every release needs all teams.

Two things are wrong here, and they are often mixed up:

- **No walls.** Everything depends on everything. This is a problem of [[coupling|coupling]].
- **One release.** A finished change waits for the unfinished change of another team.

Separate services force you to have walls, and they give each team its own release. But if the walls stand in the wrong place, you pay for the network and still release everything together. This result is called a **distributed monolith**. It has the disadvantages of both.

## How it works
A boundary has four parts. If one is missing, the wall has a hole.

1. **Hidden code.** Others call an interface: a function, a [[rest|REST]] API or an event.
2. **Own data.** Nobody else reads or writes the tables. With services this rule is called **database per service**.
3. **A clear owner.** One team decides about changes.
4. **Its own words.** "Room" means photos and beds for the search. For billing it means a price per night. Each side keeps its own model. Domain-driven design calls this area a **bounded context**.

```graph
node Booking 0 0
node Billing 2 0
node Booking DB 0 1 store
node Billing DB 2 1 store
Booking -> Billing: stay ended event
Booking -> Booking DB: only owner
Billing -> Billing DB: only owner
```

### How to find the walls
1. List the business events: room booked, stay ended, invoice paid.
2. For each event, write down the data that must change **at the same moment**. A room must not be sold twice, so the reservation and the free nights belong together.
3. Look at the last 50 changes in version control. Parts that were changed together belong together.
4. Give each area to one team. If two teams need the same area every week, the wall is in the wrong place.

### Module or service?
In a **modular monolith** the walls stand inside one program. Modules call each other by function calls. A rule in the compiler or in the build stops anyone who uses the hidden part of another module. You can still use one [[transaction|transaction]] over two modules in an emergency. Moving a wall is a refactoring in one repository. Between services, it is a project with data migration.

## Worked example
A hotel system has five operations. We count how often they run in a day and which tables each one writes.

| Operation | Per day | Writes |
|---|---|---|
| Book a room | 400 | reservations, free_nights |
| Cancel | 40 | reservations, free_nights |
| Pay | 380 | payments, invoices |
| Refund | 30 | payments, invoices |
| Add a photo | 20 | photos |

The total is 870 per day. Now we try three ways to divide the tables. An operation that writes into two services cannot use one local transaction any more. It needs a [[saga]] or accepts errors.

| Split | Operations that cross a wall | Share |
|---|---|---|
| (reservations, free_nights), (payments, invoices), (photos) | none | **0%** |
| (reservations), (free_nights), (payments, invoices), (photos) | 400 + 40 = 440 | 51% |
| (reservations, payments), (free_nights, invoices), (photos) | 440 + 380 + 30 = 850 | 98% |

The first and the third split both have three services. A diagram of boxes looks the same for both. Only the counting shows the difference.

## In code
The program measures boundaries by past changes. Each part of the code has a name such as `rooms.ui`: a business area and a technical layer. A split says which service a part belongs to. For each change we count the services that must be released.

```python
CHANGES = {                                  # change -> parts of the code it touched
    "room photos": ["rooms.ui", "rooms.logic", "rooms.data"],
    "late checkout fee": ["billing.ui", "billing.logic", "billing.data"],
    "reason for cancel": ["booking.ui", "booking.logic", "booking.data"],
    "points for each stay": ["booking.logic", "billing.logic", "billing.data"],
    "filter by price": ["rooms.ui", "rooms.logic"],
}
SPLITS = [
    ("by layer", lambda part: part.split(".")[1]),
    ("by business area", lambda part: part.split(".")[0]),
    ("every part alone", lambda part: part),
]

for name, service_of in SPLITS:
    services = {service_of(p) for parts in CHANGES.values() for p in parts}
    releases = [len({service_of(p) for p in parts}) for parts in CHANGES.values()]
    alone = releases.count(1)                # changes that one team can finish without waiting
    print(f"{name}: {len(services)} services, releases per change", *releases)
    print(f"  total {sum(releases)}, one service is enough for {alone} of {len(releases)}")
```

```java
import java.util.*;
import java.util.function.UnaryOperator;
import java.util.stream.Collectors;

public class Main {
    record Change(String name, List<String> parts) {}
    record Split(String name, UnaryOperator<String> serviceOf) {
        long count(Collection<String> parts) {
            return parts.stream().map(serviceOf).distinct().count();
        }
    }

    static final List<Change> CHANGES = List.of(
        new Change("room photos", List.of("rooms.ui", "rooms.logic", "rooms.data")),
        new Change("late checkout fee", List.of("billing.ui", "billing.logic", "billing.data")),
        new Change("reason for cancel", List.of("booking.ui", "booking.logic", "booking.data")),
        new Change("points for each stay",
            List.of("booking.logic", "billing.logic", "billing.data")),
        new Change("filter by price", List.of("rooms.ui", "rooms.logic")));

    public static void main(String[] args) {
        var splits = List.of(
            new Split("by layer", p -> p.split("\\.")[1]),
            new Split("by business area", p -> p.split("\\.")[0]),
            new Split("every part alone", p -> p));

        for (Split s : splits) {
            long services = s.count(CHANGES.stream().flatMap(c -> c.parts().stream()).toList());
            List<Long> releases = CHANGES.stream().map(c -> s.count(c.parts())).toList();
            long total = releases.stream().mapToLong(n -> n).sum();
            // changes that one team can finish without waiting
            long alone = releases.stream().filter(n -> n == 1).count();
            System.out.println(s.name() + ": " + services + " services, releases per change "
                + releases.stream().map(String::valueOf).collect(Collectors.joining(" ")));
            System.out.println("  total " + total + ", one service is enough for "
                + alone + " of " + releases.size());
        }
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <set>
#include <string>
#include <vector>

using Parts = std::vector<std::string>;

struct Change { std::string name; Parts parts; };
struct Split { std::string name; std::function<std::string(const std::string&)> service_of; };

int main() {
    const std::vector<Change> changes = {
        {"room photos", {"rooms.ui", "rooms.logic", "rooms.data"}},
        {"late checkout fee", {"billing.ui", "billing.logic", "billing.data"}},
        {"reason for cancel", {"booking.ui", "booking.logic", "booking.data"}},
        {"points for each stay", {"booking.logic", "billing.logic", "billing.data"}},
        {"filter by price", {"rooms.ui", "rooms.logic"}}};
    const std::vector<Split> splits = {
        {"by layer", [](const std::string& p) { return p.substr(p.find('.') + 1); }},
        {"by business area", [](const std::string& p) { return p.substr(0, p.find('.')); }},
        {"every part alone", [](const std::string& p) { return p; }}};

    for (auto& split : splits) {
        std::set<std::string> services;
        std::string list;
        size_t total = 0, alone = 0;
        for (auto& change : changes) {
            std::set<std::string> touched;           // a set counts each service once
            for (auto& part : change.parts) touched.insert(split.service_of(part));
            services.insert(touched.begin(), touched.end());
            list += " " + std::to_string(touched.size());
            total += touched.size();
            alone += touched.size() == 1;            // one team can finish it without waiting
        }
        std::cout << split.name << ": " << services.size() << " services, releases per change"
                  << list << "\n  total " << total << ", one service is enough for " << alone
                  << " of " << changes.size() << "\n";
    }
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type Change struct {
	name  string
	parts []string
}

type Split struct {
	name      string
	serviceOf func(part string) string
}

func main() {
	changes := []Change{
		{"room photos", []string{"rooms.ui", "rooms.logic", "rooms.data"}},
		{"late checkout fee", []string{"billing.ui", "billing.logic", "billing.data"}},
		{"reason for cancel", []string{"booking.ui", "booking.logic", "booking.data"}},
		{"points for each stay", []string{"booking.logic", "billing.logic", "billing.data"}},
		{"filter by price", []string{"rooms.ui", "rooms.logic"}},
	}
	splits := []Split{
		{"by layer", func(p string) string { return strings.Split(p, ".")[1] }},
		{"by business area", func(p string) string { return strings.Split(p, ".")[0] }},
		{"every part alone", func(p string) string { return p }},
	}

	for _, split := range splits {
		services := map[string]bool{}
		list, total, alone := "", 0, 0
		for _, change := range changes {
			touched := map[string]bool{} // a map as a set: each service counts once
			for _, part := range change.parts {
				touched[split.serviceOf(part)] = true
				services[split.serviceOf(part)] = true
			}
			list += fmt.Sprint(" ", len(touched))
			total += len(touched)
			if len(touched) == 1 { // one team can finish it without waiting
				alone++
			}
		}
		fmt.Printf("%s: %d services, releases per change%s\n", split.name, len(services), list)
		fmt.Printf("  total %d, one service is enough for %d of %d\n", total, alone, len(changes))
	}
}
```

```js
const changes = {                            // change -> parts of the code it touched
  'room photos': ['rooms.ui', 'rooms.logic', 'rooms.data'],
  'late checkout fee': ['billing.ui', 'billing.logic', 'billing.data'],
  'reason for cancel': ['booking.ui', 'booking.logic', 'booking.data'],
  'points for each stay': ['booking.logic', 'billing.logic', 'billing.data'],
  'filter by price': ['rooms.ui', 'rooms.logic'],
};
const splits = {
  'by layer': part => part.split('.')[1],
  'by business area': part => part.split('.')[0],
  'every part alone': part => part,
};

for (const [name, serviceOf] of Object.entries(splits)) {
  const count = parts => new Set(parts.map(serviceOf)).size; // a Set counts each service once
  const services = count(Object.values(changes).flat());
  const releases = Object.values(changes).map(count);
  const total = releases.reduce((a, b) => a + b, 0);
  const alone = releases.filter(n => n === 1).length; // one team can finish these alone
  console.log(`${name}: ${services} services, releases per change ${releases.join(' ')}`);
  console.log(`  total ${total}, one service is enough for ${alone} of ${releases.length}`);
}
```

```output
by layer: 3 services, releases per change 3 3 3 2 2
  total 13, one service is enough for 0 of 5
by business area: 3 services, releases per change 1 1 1 2 1
  total 6, one service is enough for 4 of 5
every part alone: 9 services, releases per change 3 3 3 3 2
  total 14, one service is enough for 0 of 5
```

A split by layer follows the technology, but changes follow the business. Nine small services are worse than three good ones.

**What differs between the languages.** The languages also differ in how they protect a wall inside one program. Go has a rule in its compiler: a package below a directory named `internal` can be imported only from the tree around it. Java has `module-info.java`, which exports selected packages. C++ can keep private headers out of the public include path. Python and plain JavaScript mostly rely on convention inside one project, so add a check to the build.

## What goes wrong
- **The shared database.** Two services read the same table "for speed". Now the table is a public interface that nobody planned, and no column can change. Offer an API, or publish events so that the reader keeps its own copy.
- **The entity service.** One service per noun: customer, address, product. Each only loads and saves. The real rules live in the callers, and each action needs five calls. Split by what the business *does*.
- **Too many, too early.** A new product changes its ideas every month, so the walls move. Start with modules, and take one out when you have a reason.
- **A long chain of calls.** If A waits for B and B waits for C, all three must work at the same moment. Copy the few fields that you need, or use a [[message-queue]].

| Choose | When |
|---|---|
| Modular monolith | One to three teams, young product, borders still move |
| Separate service | Another team needs its own release, or one part needs very different hardware or security |
| Merge two services | They are released together almost every time |

## One level deeper
**A wall inside one database.** Before you split servers, you can split rights. In PostgreSQL each module gets its own schema and its own role:

```sql
CREATE ROLE billing LOGIN;
CREATE SCHEMA billing AUTHORIZATION billing;
-- The role booking gets no USAGE on this schema, so its queries on billing tables fail.
```

You still share backups, memory and downtime. But a forbidden join now fails in the first test, not in a review.

**Copies are not always duplicates.** The booking stores the price at the moment of booking. Billing has the current price list. The two numbers look the same on the first day, but they are different facts. Good boundaries contain some copies on purpose.

**Queries that need everything.** A report over bookings and payments cannot join two databases. Either one program asks both services and joins the results, or a separate read model listens to the events of both. The second way is part of [[cqrs|CQRS]], and its data is a little old.

**Conway's law.** In 1968 Melvin Conway wrote that a system copies the communication structure of the organisation that builds it. Three teams that own "frontend", "backend" and "database" will produce a split by layer. So change the teams and the walls together.

**The subtle point.** The goal is not independence of everything. Some rules need strong consistency, and a wall through such a rule turns one transaction into a workflow with compensation. Draw the walls where the business already accepts a delay.

## Check yourself
? What is the difference between a modular monolith and microservices?
! Both have walls around code and data. In a modular monolith the parts run in one process and are released together. Microservices run and are released separately, and they talk over the network.

? Why is "frontend service, logic service, data service" usually a bad split?
! Almost every feature needs a change in all three layers. So the three services are released together, and no team can finish alone.

? Two services use the same tables, but each has its own repository and pipeline. Are they independent?
! No. The tables are a hidden interface. A changed column can break the other service without any warning at build time. Give the tables to one owner.

? A team split its system into 12 services. Releases became slower, and one click now makes 15 internal calls. What do you check first?
! Which services change together, from the version history, and which operations write into several services. Merge the ones that always move together. The number of services is not the goal: a change should usually need one release.
