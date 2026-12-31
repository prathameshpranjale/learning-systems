short: A stateless service keeps nothing in its own memory or disk that the next request needs. So any instance can answer any request, and you can add, replace or lose instances freely.
lessons: system-design/4, system-design/5, http-https/7, networks/3
---
## In plain words
You call a support line. At a bad company, only Maria knows your case, because it is in her notebook. When Maria is ill, you start again from zero. At a good company, each case is in a shared system. You give your case number, and whoever answers can help.

A service is **stateless** when each request brings, or points to, everything that is needed to answer it, and no instance remembers anything between two requests that would be missed if it were gone. The state still exists. It lives in a shared place: a database, a cache, or the request itself.

## Why it exists
The first version of most applications runs as one process, and keeping the login or the shopping cart in a variable is simple and fast. Then comes [[scaling]]: a second instance starts behind a [[load-balancer]]. The user logs in on server 1. The next click goes to server 2, which has never heard of this user.

Even with one server there is a problem. Each release restarts the process, and its memory is gone. So all users are logged out at every release, and people start to release at night.

If no instance owns anything, a crash, a release and a scale-in are the same harmless event: another instance takes the next request.

## How it works
```graph
node Browser 0 1 user
node Load balancer 1 1
node Server 1 2 0
node Server 2 2 1
node Server 3 2 2
node Shared store 3 1 store
Browser -> Load balancer: cookie sid=8f3
Load balancer -> Server 1
Load balancer -> Server 2
Load balancer -> Server 3
Server 1 -> Shared store
Server 2 -> Shared store: get 8f3
Server 3 -> Shared store
```

One request, for example "show my cart":

1. The browser sends its cookie with a random ID. See [[cookie-session]].
2. The balancer picks any healthy server.
3. The server reads the session with this ID from the shared store, often Redis.
4. It does the work, writes changes back, and answers.
5. It forgets everything. Local variables end with the request.

### Where the state can go
| Place | Good for | Price |
|---|---|---|
| Shared store (Redis, a database) | Sessions, carts | One network call per request, about 0.5 ms |
| In the request, as a signed token ([[jwt]]) | Who the user is | Hard to cancel before it expires, sent every time |
| Object storage | Uploaded files | Slower than a local disk |
| A queue | Work to finish later | One more system to run |

### The shortcut: sticky sessions
With **sticky sessions** (session affinity), the balancer always sends the same user to the same server. It uses a cookie or a hash of the client address. The code needs no change. But the state still dies with its server, and the load can no longer be spread freely.

## Worked example
A site has 4 servers with sticky sessions. 200 users log in per minute, and each session lasts 60 minutes. So 200 × 60 = 12,000 sessions are open, 3,000 on each server. The servers are nearly full, and you add 2 more at minute 0. New sessions are spread evenly over all 6, about 33 per server and minute. Old sessions stay where they are:

| Minute | Each old server | Each new server | Total |
|---|---|---|---|
| 0 | 3,000 | 0 | 12,000 |
| 15 | 3,000 - 750 + 500 = 2,750 | 500 | 12,000 |
| 30 | 3,000 - 1,500 + 1,000 = 2,500 | 1,000 | 12,000 |
| 60 | 2,000 | 2,000 | 12,000 |

After 15 minutes the old servers have lost only 8% of their load. The new servers cost full price and are almost empty. With stateless servers, each one gets a sixth of the requests as soon as it is ready.

What does the shared store cost? 12,000 sessions of 2 KB are 24 MB. If each user sends one request every 10 seconds, the store gets 1,200 reads per second. A single Redis node can do many times more.

## In code
A simulation: one user puts six items into a cart, one per request. Each request goes to one of three servers. After the fourth request, server 0 is replaced, so its memory is empty. The program prints the size of the cart that the user sees after each request.

```python
def run(name, sticky, shared):
    memory = [{} for _ in range(3)]          # one dictionary inside each server
    store = {}                               # lives outside of all servers
    seen = []
    for request in range(6):
        if request == 4:
            memory[0] = {}                   # server 0 is replaced by a new release
        server = 0 if sticky else request % 3
        carts = store if shared else memory[server]
        carts.setdefault("ana", []).append(f"item{request}")
        seen.append(len(carts["ana"]))
    print(f"{name}:", *seen)

run("local memory, round robin", False, False)
run("local memory, sticky", True, False)
run("shared store, round robin", False, True)
```

```java
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class Main {
    static void run(String name, boolean sticky, boolean shared) {
        List<Map<String, List<String>>> memory = new ArrayList<>();   // one map inside each server
        for (int i = 0; i < 3; i++) memory.add(new HashMap<>());
        Map<String, List<String>> store = new HashMap<>();      // outside of all servers
        StringBuilder seen = new StringBuilder();
        for (int request = 0; request < 6; request++) {
            if (request == 4) memory.set(0, new HashMap<>());         // server 0 is replaced
            int server = sticky ? 0 : request % 3;
            var carts = shared ? store : memory.get(server);
            var cart = carts.computeIfAbsent("ana", k -> new ArrayList<>());
            cart.add("item" + request);
            seen.append(' ').append(cart.size());
        }
        System.out.println(name + ":" + seen);
    }

    public static void main(String[] args) {
        run("local memory, round robin", false, false);
        run("local memory, sticky", true, false);
        run("shared store, round robin", false, true);
    }
}
```

```cpp
#include <array>
#include <iostream>
#include <string>
#include <unordered_map>
#include <vector>

using Carts = std::unordered_map<std::string, std::vector<std::string>>;

void run(const std::string& name, bool sticky, bool shared) {
    std::array<Carts, 3> memory;             // one map inside each server
    Carts store;                             // lives outside of all servers
    std::cout << name << ':';
    for (int request = 0; request < 6; ++request) {
        if (request == 4) memory[0].clear();     // server 0 is replaced by a new release
        const int server = sticky ? 0 : request % 3;
        Carts& carts = shared ? store : memory[server];   // a reference, not a copy
        auto& cart = carts["ana"];
        cart.push_back("item" + std::to_string(request));
        std::cout << ' ' << cart.size();
    }
    std::cout << '\n';
}

int main() {
    run("local memory, round robin", false, false);
    run("local memory, sticky", true, false);
    run("shared store, round robin", false, true);
}
```

```go
package main

import "fmt"

type carts map[string][]string

func run(name string, sticky, shared bool) {
	memory := []carts{{}, {}, {}} // one map inside each server
	store := carts{}              // lives outside of all servers
	fmt.Print(name, ":")
	for request := range 6 {
		if request == 4 {
			memory[0] = carts{} // server 0 is replaced by a new release
		}
		server := request % 3
		if sticky {
			server = 0
		}
		c := memory[server]
		if shared {
			c = store
		}
		c["ana"] = append(c["ana"], fmt.Sprint("item", request))
		fmt.Print(" ", len(c["ana"]))
	}
	fmt.Println()
}

func main() {
	run("local memory, round robin", false, false)
	run("local memory, sticky", true, false)
	run("shared store, round robin", false, true)
}
```

```js
function run(name, sticky, shared) {
  const memory = [new Map(), new Map(), new Map()];   // one map inside each server
  const store = new Map();                            // lives outside of all servers
  const seen = [];
  for (let request = 0; request < 6; request++) {
    if (request === 4) memory[0] = new Map();         // server 0 is replaced by a new release
    const server = sticky ? 0 : request % 3;
    const carts = shared ? store : memory[server];
    if (!carts.has('ana')) carts.set('ana', []);
    carts.get('ana').push(`item${request}`);
    seen.push(carts.get('ana').length);
  }
  console.log(`${name}:`, ...seen);
}

run('local memory, round robin', false, false);
run('local memory, sticky', true, false);
run('shared store, round robin', false, true);
```

```output
local memory, round robin: 1 1 1 2 2 2
local memory, sticky: 1 2 3 4 1 2
shared store, round robin: 1 2 3 4 5 6
```

**What differs between the languages.** The danger hides in different places. Python web servers often run several worker processes, so a global dictionary is already wrong on **one** machine. The same is true for Node.js in cluster mode. Java and Go usually run one process with many threads, so local state seems to work until the second instance starts. There, the shared map also needs a lock or a [[concurrent-hash-map]].

Look at the second line: sticky sessions look correct until the server is replaced. Then four items are gone.

## What goes wrong
- **Files on the local disk.** A user uploads a photo, and it is missing on half of the page loads. Send files to object storage.
- **Timers inside the app.** Three instances send the daily mail three times. Let one owner run the job, for example with a [[lease-fencing|lease]] or a unique row per day.
- **Counters in memory.** A limit of 100 requests per minute becomes 300 with three instances. Count in a shared store, or divide the limit.
- **Two requests change the same session.** Both read the cart, both add an item, and the second write removes the first item. Use atomic operations of the store, such as `HSET` for one field, or a version number.
- **Sticky by address is uneven.** nginx `ip_hash` uses only the first three parts of an IPv4 address. A whole office behind such a range lands on one server.

| Choose | When |
|---|---|
| Shared store | The normal case. You can delete a session at once |
| Signed token | Many services must know the user without a call |
| Sticky sessions | An old application that you cannot change yet |

## One level deeper
**Stateless does not mean "nothing in memory".** A local cache, a [[connection-pool]] and compiled code are all state. They are allowed, because losing them costs time and not correctness. The test is: *can I kill this instance between any two requests, and nobody notices more than a slower answer?*

**Some connections are state.** A WebSocket is tied to one process for hours. You cannot make the connection itself stateless, but you can make it cheap to lose: keep the subscriptions in a shared store, and let the client reconnect to any server. See [[websocket-sse]].

**An instance also needs a clean end.** It must finish the requests that it has already accepted. This is [[graceful-shutdown]]. Kubernetes shows the same division: a Deployment treats its Pods as equal and replaceable, and a StatefulSet gives each Pod a stable name and its own disk, as databases need.

**The problem moved, it did not disappear.** All servers now depend on the shared store. If it is down, everybody is logged out, so it needs a copy and a [[failover]]. This is still a good trade: you solve the hard problem of keeping state once, in software that was built for it, and not again in each service.

HTTP itself is defined as a stateless protocol: each request can be understood alone. This is about the protocol. Your application on top of it can still be stateful, and that is where the bugs are.

## Check yourself
? Does a stateless service have no state at all?
! No. The state is kept outside of the instances, in a database, a cache or the request. Only the instances are free of state that somebody would miss.

? Why are sticky sessions a weak solution?
! The session still dies with its server. New servers stay empty for a long time, and a server with many heavy users cannot give them away. They hide the problem and do not solve it.

? After a release, some users report that they must log in again, but not all. What do you suspect?
! Sessions live in the memory of the instances. The release replaced them one after the other, and each replacement logged out the users of that instance. Move the sessions to a shared store or use signed tokens.

? Is an in-memory cache of product prices allowed in a stateless service?
! Yes, if a lost cache only means a slower first request. But each instance has its own copy, so two instances can show different prices until the entries expire. Choose a short lifetime, and read the price from the database at checkout.
