short: The TTL is the number of seconds for which a copy of a DNS record may be used. It makes DNS fast and cheap, and it decides how long the world keeps your old address.
lessons: dns/2, dns/16, dns/17, dns/14
---
## In plain words
A shop prints price lists for its customers. On each list stands "valid for 7 days". Until then the customer does not call. If the shop changes a price on day 2, nobody comes to collect the old lists. They stay in use until their date ends, for each customer on a different day.

The **TTL** (time to live) is this date on a DNS record. It is a number of seconds. A resolver that receives the record may answer from its copy until the seconds are used up. Then it must ask again. The owner chooses the number, and cannot call the copies back.

## Why it exists
A lookup without any copy needs several questions to servers far away. If every page view did that, pages would be slow and the root servers would drown. Copies solve this, but a copy can be wrong. Something must say when to stop trusting it.

One way would be to tell every holder about a change. The owner of a zone does not know who holds copies, so this is not possible. DNS takes the simple way: every copy ends by itself. That is a form of [[cache-invalidation]] by time, with a clear promise. After one TTL, every correct cache has forgotten the old value.

## How it works
The TTL is a 32-bit field in each record. The authoritative server always sends the full value. A cache counts down.

```seq
Client A -> Resolver: api.example.com?
Resolver -> Authoritative: api.example.com?
Authoritative --> Resolver: old address, TTL 60
Resolver --> Client A: old address, TTL 60
note: 45 seconds later
Client B -> Resolver: api.example.com?
Resolver --> Client B: old address, TTL 15
```

1. The resolver stores the answer together with the time at which it ends: now + TTL.
2. During this time it answers from the copy. It passes on the **remaining** seconds, not the original number. So a second cache behind it ends at the same moment as the first one.
3. At the end it drops the copy. The next question starts a new [[dns-resolution|DNS resolution]].

### Negative caching
"This name does not exist" is an answer too, and resolvers store it. The time comes from the `SOA` record of the zone. It is the smaller of two numbers: the TTL of the `SOA` record and its last field. That is why a new name can seem to be missing after you have created it.

### Caches that ignore the rule
The function that most programs call, `getaddrinfo`, does not return the TTL. A runtime that wants to cache must therefore invent a time. Java uses 30 seconds. Such a fixed time comes **on top** of the TTL.

## Worked example
The TTL is 60. The address changes at second 100. One resolver asked at second 50. An application behind it keeps every result for a fixed 30 seconds.

```timeline
unit s
Zone: 0-100 old; 100-190 new
Resolver: 50-110 old copy; 136-190 new
Application: 50-80 old; 105-135! old copy; 136-166 new
```

| Second | What happens | Address used by the application |
|---|---|---|
| 50 | Both caches are empty. The zone says old, TTL 60 | old |
| 105 | The application asks again. The resolver still has a copy, with 5 s left | old, and it keeps it until 135 |
| 110 | The copy in the resolver ends. Nobody asks, so it fetches nothing | old |
| 136 | The application asks again, and the resolver fetches the new address | new |

The worst case is TTL + fixed time = 60 + 30 = 90 seconds after the change.

**What does a short TTL cost?** Suppose that 2,000 resolvers ask for your name all the time. With a TTL of 300, each asks once in 300 seconds: 2,000 / 300 = about 7 questions per second. With a TTL of 30 it is about 67. Both are small for a DNS server. The real price is that more users wait for a full lookup, and that you have less time if your DNS provider fails.

## In code
A simulation with a clock that we set by hand. The zone changes at second 100: `api` gets a new address and `beta` is created. We ask the resolver and the application at the same moments.

```python
def zone(name, now):                    # the authoritative server: value and TTL
    changed = now >= 100
    if name == "api":
        return ("new" if changed else "old"), 60
    return ("new", 60) if changed else ("NXDOMAIN", 40)   # 40 = negative TTL

class Cache:
    def __init__(self, source, fixed=None):
        self.source, self.fixed, self.data = source, fixed, {}

    def ask(self, name, now):
        value, end = self.data.get(name, ("", 0))
        self.hit = now < end
        if not self.hit:
            value, ttl = self.source(name, now)
            end = now + (self.fixed or ttl)      # a fixed time ignores the TTL
            self.data[name] = value, end
        return value, end - now                  # pass on only the time that is left

resolver = Cache(zone)
app = Cache(resolver.ask, fixed=30)

def show(name, now):
    print(f"t={now} {name}: zone {zone(name, now)[0]}", end="")
    for label, cache in ("resolver", resolver), ("app", app):
        value, left = cache.ask(name, now)
        print(f", {label} {value} ({'hit' if cache.hit else 'miss'}, {left} s)", end="")
    print()

for t in 50, 75, 105, 120, 136:
    show("api", t)
for t in 90, 125, 131:
    show("beta", t)
```

```java
import java.util.*;

public class Main {
    record Answer(String value, int seconds) {}
    interface Source { Answer ask(String name, int now); }

    static Answer zone(String name, int now) {        // the authoritative server
        boolean changed = now >= 100;
        if (name.equals("api")) return new Answer(changed ? "new" : "old", 60);
        return changed ? new Answer("new", 60) : new Answer("NXDOMAIN", 40);   // negative TTL
    }

    static class Cache implements Source {
        final Source source;
        final int fixed;                              // 0 = respect the TTL
        final Map<String, Answer> data = new HashMap<>();   // here seconds = end time
        boolean hit;
        Cache(Source source, int fixed) { this.source = source; this.fixed = fixed; }

        public Answer ask(String name, int now) {
            Answer a = data.get(name);
            hit = a != null && now < a.seconds();
            if (!hit) {
                Answer fresh = source.ask(name, now);
                int life = fixed > 0 ? fixed : fresh.seconds();   // a fixed time ignores the TTL
                a = new Answer(fresh.value(), now + life);
                data.put(name, a);
            }
            return new Answer(a.value(), a.seconds() - now);      // only the time that is left
        }
    }

    static final Cache resolver = new Cache(Main::zone, 0), app = new Cache(resolver, 30);

    static String part(String label, Cache c, String name, int now) {
        Answer a = c.ask(name, now);
        String word = c.hit ? "hit" : "miss";
        return String.format(", %s %s (%s, %d s)", label, a.value(), word, a.seconds());
    }

    static void show(String name, int now) {
        System.out.println("t=" + now + " " + name + ": zone " + zone(name, now).value()
            + part("resolver", resolver, name, now) + part("app", app, name, now));
    }

    public static void main(String[] args) {
        for (int t : new int[]{50, 75, 105, 120, 136}) show("api", t);
        for (int t : new int[]{90, 125, 131}) show("beta", t);
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <map>
#include <string>

struct Answer { std::string value; int seconds; };
using Source = std::function<Answer(const std::string&, int)>;

Answer zone(const std::string& name, int now) {       // the authoritative server
    bool changed = now >= 100;
    if (name == "api") return {changed ? "new" : "old", 60};
    return changed ? Answer{"new", 60} : Answer{"NXDOMAIN", 40};   // 40 = negative TTL
}

class Cache {
    Source source;
    int fixed;                                        // 0 = respect the TTL
    std::map<std::string, Answer> data;               // here seconds = end time
public:
    bool hit = false;
    Cache(Source s, int f) : source(std::move(s)), fixed(f) {}

    Answer ask(const std::string& name, int now) {
        auto it = data.find(name);
        hit = it != data.end() && now < it->second.seconds;
        if (!hit) {
            Answer a = source(name, now);
            a.seconds = now + (fixed ? fixed : a.seconds);    // a fixed time ignores the TTL
            it = data.insert_or_assign(name, a).first;
        }
        return {it->second.value, it->second.seconds - now};  // only the time that is left
    }
};

Cache resolver(zone, 0);
Cache app([](const std::string& n, int now) { return resolver.ask(n, now); }, 30);

void part(const char* label, Cache& c, const std::string& name, int now) {
    Answer a = c.ask(name, now);
    std::cout << ", " << label << " " << a.value << " (" << (c.hit ? "hit" : "miss")
              << ", " << a.seconds << " s)";
}

void show(const std::string& name, int now) {
    std::cout << "t=" << now << " " << name << ": zone " << zone(name, now).value;
    part("resolver", resolver, name, now);
    part("app", app, name, now);
    std::cout << "\n";
}

int main() {
    for (int t : {50, 75, 105, 120, 136}) show("api", t);
    for (int t : {90, 125, 131}) show("beta", t);
}
```

```go
package main

import "fmt"

func zone(name string, now int) (string, int) { // the authoritative server: value and TTL
	if now >= 100 {
		return "new", 60
	}
	if name == "api" {
		return "old", 60
	}
	return "NXDOMAIN", 40 // 40 = negative TTL
}

var words = map[bool]string{true: "hit", false: "miss"}

type entry struct {
	value string
	end   int
}

type cache struct {
	from  func(name string, now int) (string, int)
	fixed int // 0 = respect the TTL
	data  map[string]entry
	hit   bool
}

func (c *cache) ask(name string, now int) (string, int) {
	e := c.data[name]
	c.hit = now < e.end
	if !c.hit {
		value, life := c.from(name, now)
		if c.fixed > 0 {
			life = c.fixed // a fixed time ignores the TTL
		}
		e = entry{value, now + life}
		c.data[name] = e
	}
	return e.value, e.end - now // pass on only the time that is left
}

func main() {
	resolver := &cache{from: zone, data: map[string]entry{}}
	app := &cache{from: resolver.ask, fixed: 30, data: map[string]entry{}}
	part := func(label string, c *cache, name string, now int) string {
		value, left := c.ask(name, now)
		return fmt.Sprintf(", %s %s (%s, %d s)", label, value, words[c.hit], left)
	}
	for i, t := range []int{50, 75, 105, 120, 136, 90, 125, 131} {
		name := []string{"api", "beta"}[i/5] // the first five questions are for api
		z, _ := zone(name, t)
		fmt.Printf("t=%d %s: zone %s", t, name, z)
		fmt.Println(part("resolver", resolver, name, t) + part("app", app, name, t))
	}
}
```

```js
function zone(name, now) {               // the authoritative server: value and TTL
  const changed = now >= 100;
  if (name === 'api') return [changed ? 'new' : 'old', 60];
  return changed ? ['new', 60] : ['NXDOMAIN', 40];   // 40 = negative TTL
}

class Cache {
  constructor(source, fixed = 0) {
    Object.assign(this, { source, fixed, data: new Map() });
  }

  ask(name, now) {
    let [value, end] = this.data.get(name) ?? ['', 0];
    this.hit = now < end;
    if (!this.hit) {
      const [fresh, ttl] = this.source(name, now);
      value = fresh;
      end = now + (this.fixed || ttl);     // a fixed time ignores the TTL
      this.data.set(name, [value, end]);
    }
    return [value, end - now];             // pass on only the time that is left
  }
}

const resolver = new Cache(zone);
const app = new Cache((name, now) => resolver.ask(name, now), 30);

function part(label, cache, name, now) {
  const [value, left] = cache.ask(name, now);
  return `, ${label} ${value} (${cache.hit ? 'hit' : 'miss'}, ${left} s)`;
}

function show(name, now) {
  console.log(`t=${now} ${name}: zone ${zone(name, now)[0]}`
    + part('resolver', resolver, name, now) + part('app', app, name, now));
}

for (const t of [50, 75, 105, 120, 136]) show('api', t);
for (const t of [90, 125, 131]) show('beta', t);
```

```output
t=50 api: zone old, resolver old (miss, 60 s), app old (miss, 30 s)
t=75 api: zone old, resolver old (hit, 35 s), app old (hit, 5 s)
t=105 api: zone new, resolver old (hit, 5 s), app old (miss, 30 s)
t=120 api: zone new, resolver new (miss, 60 s), app old (hit, 15 s)
t=136 api: zone new, resolver new (hit, 44 s), app new (miss, 30 s)
t=90 beta: zone NXDOMAIN, resolver NXDOMAIN (miss, 40 s), app NXDOMAIN (miss, 30 s)
t=125 beta: zone new, resolver NXDOMAIN (hit, 5 s), app NXDOMAIN (miss, 30 s)
t=131 beta: zone new, resolver new (miss, 60 s), app NXDOMAIN (hit, 24 s)
```

**What differs between the languages.** Java has the fixed cache in its standard library: 30 seconds for good answers, 10 for failed ones. Change it with the security property `networkaddress.cache.ttl`, not with a plain `-D` option of the same name. Python, Go and Node cache nothing themselves. In Node, `dns.resolve4(name, { ttl: true })` returns the TTL, so your own cache can respect it.

## What goes wrong
- **The TTL was lowered too late.** You set 60 seconds and change the address five minutes later. Copies with the old TTL of a day are still out there. Lower it at least one **old** TTL before the change.
- **The name was asked before it existed.** A monitoring job looks for `beta.example.com`, and you create it afterwards. The "no" stays in the cache. Create the record first, and keep the last `SOA` field at 300 or less.
- **An open connection never asks.** A [[connection-pool]] keeps its sockets for hours. No TTL applies to them. Give connections a maximum lifetime of some minutes.
- **The program resolved once at start.** The address sits in a variable until the restart. Resolve again at each reconnect.

| Choose a TTL of | When |
|---|---|
| 30 to 60 s | The address changes in a failover |
| 300 to 3,600 s | Normal websites and services |
| 1 day or more | `NS` records and names that almost never move |

## One level deeper
**Limits in resolvers.** Unbound cuts every TTL to one day (`cache-max-ttl: 86400`) and negative answers to one hour. BIND allows one week and three hours. An operator can also set a minimum, and then your 5 seconds are not respected.

**The end of a popular copy.** When it ends, many clients miss at the same time. Resolvers join equal questions and send one. Unbound can also refresh a popular entry in the last tenth of its life (`prefetch`, off by default). This is the same idea as the defence against a [[cache-stampede]].

**Stale is sometimes better than nothing.** RFC 8767 lets a resolver use an expired copy when the authoritative servers do not answer. So a TTL is not always a hard end.

**The subtle point:** a lookup depends on several TTLs. An alias has its own, its target has another, and the `NS` records that lead to your zone have a third. The copy of the `NS` set at the registry is not under your control. For `.com` it has a TTL of two days. So moving a zone to a new DNS provider takes days, even if every record inside it has a TTL of 60. The records themselves are described in [[dns-records|DNS records]].

## Check yourself
? Who sets the TTL, and who counts it down?
! The owner of the zone sets it on each record. Each cache counts down its own copy, and passes on only the remaining time.

? The TTL is 3,600 today. You want to move the service on Friday at 18:00 with at most one minute of old answers. What do you do?
! Set the TTL to 60 before 17:00 on Friday, better on Thursday. At 18:00 all copies with the long TTL are gone. Change the address, keep the old server running for the late clients, and raise the TTL again later.

? You run `dig` twice, ten seconds apart. The TTL is 300 both times. What does that suggest?
! You are probably asking the authoritative server, which always sends the full value. A cache would show a lower number the second time.

? The database moved ten minutes ago, and its TTL is 30. One service still talks to the old address, and others are fine. Why?
! It holds open connections, or it resolved the name only once at start. The DNS caches are finished after ten minutes. Look at its open sockets, and limit the lifetime of its connections.
