short: An API gateway is the single entry point in front of many services. It finds the right service for each request and does the shared work once: login check, limits, routing and logging.
lessons: microservices/5, microservices/1, networks/3
---
## In plain words
Think of the front desk of a large office building. Visitors do not walk around and look for the right room. The desk checks the identity card, refuses people who come too often, gives out a badge, and says "third floor, room 12". The people in the rooms do not check identity cards again. They read the badge.

An **API gateway** is this desk for a system of services. It is a [[reverse-proxy|reverse proxy]] that knows your API: it accepts every request from outside, checks who is calling and how often, and passes the request to the service that owns the path.

## Why it exists
Imagine a cinema app with four services: catalog, search, bookings and payments. Without a gateway the phone app must know four addresses. This causes three problems.

- **The inside becomes public.** If you split bookings into two services, old app versions still call the old address. Users update late, so you cannot change it for months.
- **Shared work is written many times.** Every service needs TLS, a token check, limits, CORS headers and access logs. Four teams write it four times, and one of them will have a bug.
- **Many slow trips.** One screen needs data from several services. Over a mobile network each trip costs far more than the work itself.

The gateway gives clients one stable address. The services behind it can move, split and merge.

## How it works
```graph
node Phone app 0 1 user
node API gateway 1 1
node Catalog 2 0
node Search 2 1
node Bookings 2 2
Phone app -> API gateway: one address
API gateway -> Catalog: /films
API gateway -> Search: /films/search
API gateway -> Bookings: /bookings
```

One request goes through a fixed chain of steps. Any step can stop it and answer directly.

1. **End TLS** and read the request.
2. **Match a route.** The table maps path prefixes to services. If several prefixes match, many gateways take the longest one. Others, such as Envoy, take the first match in the configured order, so there the special routes must stand first. No match: `404`.
3. **Authenticate.** Check the token, for example the signature and the expiry of a [[jwt|JWT]]. Missing or bad: `401`.
4. **Limit.** Count the requests of this caller. Too many: `429`. See [[rate-limiting]].
5. **Rewrite.** Remove the public prefix, delete headers that a client must not set, and add the checked user and a trace ID.
6. **Forward** to one healthy instance, with a [[timeout|timeout]]. The address comes from [[service-discovery]].
7. **Return** the answer and write one log line with route, status and duration.

Cheap checks come first, so a flood costs little. Real gateways often have two limits: one per IP address before the login check, and one per user after it.

### Who are you, and may you do this?
The gateway can answer the first question. It can also check rough rules, such as "only staff may call `/admin`". It cannot know if booking 3 belongs to Mia, because only the bookings service has that data. So this check stays in the service.

## Worked example
A start screen needs the profile, then the bookings of this profile, then the film details for the bookings. Each step needs the result of the one before. A round trip from the phone takes 100 ms. A round trip inside the data centre takes 1 ms. The connections are already open.

| Step | Work | Phone calls each service | Gateway collects the data |
|---|---|---|---|
| Phone to gateway and back | | | 100 ms |
| Profile | 20 ms | 100 + 20 = 120 ms | 1 + 20 = 21 ms |
| Bookings | 30 ms | 100 + 30 = 130 ms | 1 + 30 = 31 ms |
| Films, in parallel | 15 ms | 100 + 15 = 115 ms | 1 + 15 = 16 ms |
| **Total** | 65 ms | **365 ms** | **168 ms** |

The gateway saves two trips over the slow network: 2 × 100 ms, minus 3 ms for the inner trips.

This collecting is called **aggregation**. It fits best in a **backend for frontend** (BFF): a small gateway for one kind of client, owned by the team that builds this client.

## In code
This is a simulation of steps 2 to 6 without a network. The token check is only a lookup in a table. The limit is 2 requests per caller, and the time window never ends here. All guests share one counter, while a real gateway would count them by IP address. Two requests try to cheat with their own `x-user-id` header.

```python
ROUTES = [("/v1/films", "catalog", False),      # prefix, service, login needed
          ("/v1/films/search", "search", False),
          ("/v1/bookings", "bookings", True)]
TOKENS = {"t-mia": "mia"}
LIMIT = 2
used = {}

def matches(path, prefix):                      # /v1/films must not match /v1/filmstrip
    return path == prefix or path.startswith(prefix + "/")

def handle(path, headers):
    found = [r for r in ROUTES if matches(path, r[0])]
    if not found:
        return "404"
    _, service, login = max(found, key=lambda r: len(r[0]))   # the longest prefix wins

    user = TOKENS.get(headers.get("authorization", ""), "guest")
    if login and user == "guest":
        return "401"

    used[user] = used.get(user, 0) + 1
    if used[user] > LIMIT:
        return "429"

    inner = dict(headers)
    inner.pop("authorization", None)
    inner["x-user-id"] = user                   # replaces whatever the client sent
    return f"200 {service} {path[len('/v1'):]} as {inner['x-user-id']}"

for path, headers in [
    ("/v1/films/7", {}),
    ("/v1/films/search", {"x-user-id": "admin"}),
    ("/v1/filmstrip", {}),
    ("/v1/bookings/3", {}),
    ("/v1/bookings/3", {"authorization": "t-mia", "x-user-id": "admin"}),
    ("/v1/bookings", {"authorization": "t-mia"}),
    ("/v1/bookings", {"authorization": "t-mia"}),
]:
    print(path, "->", handle(path, headers))
```

```java
import java.util.*;

public class Main {
    record Route(String prefix, String service, boolean login) {
        boolean matches(String path) {           // /v1/films must not match /v1/filmstrip
            return path.equals(prefix) || path.startsWith(prefix + "/");
        }
    }

    static final List<Route> ROUTES = List.of(
        new Route("/v1/films", "catalog", false),
        new Route("/v1/films/search", "search", false),
        new Route("/v1/bookings", "bookings", true));
    static final Map<String, String> TOKENS = Map.of("t-mia", "mia");
    static final int LIMIT = 2;
    static final Map<String, Integer> used = new HashMap<>();

    static String handle(String path, Map<String, String> headers) {
        var found = ROUTES.stream().filter(r -> r.matches(path))
            .max(Comparator.comparingInt(r -> r.prefix().length()));   // the longest prefix wins
        if (found.isEmpty()) return "404";
        Route route = found.get();

        String user = TOKENS.getOrDefault(headers.getOrDefault("authorization", ""), "guest");
        if (route.login() && user.equals("guest")) return "401";
        if (used.merge(user, 1, Integer::sum) > LIMIT) return "429";

        var inner = new HashMap<>(headers);
        inner.remove("authorization");
        inner.put("x-user-id", user);            // replaces whatever the client sent
        return "200 " + route.service() + " " + path.substring("/v1".length())
            + " as " + inner.get("x-user-id");
    }

    static void send(String path, Map<String, String> headers) {
        System.out.println(path + " -> " + handle(path, headers));
    }

    public static void main(String[] args) {
        send("/v1/films/7", Map.of());
        send("/v1/films/search", Map.of("x-user-id", "admin"));
        send("/v1/filmstrip", Map.of());
        send("/v1/bookings/3", Map.of());
        send("/v1/bookings/3", Map.of("authorization", "t-mia", "x-user-id", "admin"));
        send("/v1/bookings", Map.of("authorization", "t-mia"));
        send("/v1/bookings", Map.of("authorization", "t-mia"));
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>
#include <vector>

using Headers = std::map<std::string, std::string>;

struct Route {
    std::string prefix, service;
    bool login;
    bool matches(const std::string& path) const {   // /v1/films must not match /v1/filmstrip
        return path == prefix || path.starts_with(prefix + "/");
    }
};

const std::vector<Route> routes = {{"/v1/films", "catalog", false},
                                   {"/v1/films/search", "search", false},
                                   {"/v1/bookings", "bookings", true}};
const std::map<std::string, std::string> tokens = {{"t-mia", "mia"}};
const int limit = 2;
std::map<std::string, int> used;

std::string handle(const std::string& path, Headers headers) {   // a copy: we change it
    const Route* route = nullptr;
    for (auto& r : routes)                                       // the longest prefix wins
        if (r.matches(path) && (!route || r.prefix.size() > route->prefix.size())) route = &r;
    if (!route) return "404";

    std::string user = "guest";
    if (auto it = tokens.find(headers["authorization"]); it != tokens.end()) user = it->second;
    if (route->login && user == "guest") return "401";
    if (++used[user] > limit) return "429";

    headers.erase("authorization");
    headers["x-user-id"] = user;                 // replaces whatever the client sent
    return "200 " + route->service + " " + path.substr(3) + " as " + headers["x-user-id"];
}

int main() {
    const std::vector<std::pair<std::string, Headers>> requests = {
        {"/v1/films/7", {}},
        {"/v1/films/search", {{"x-user-id", "admin"}}},
        {"/v1/filmstrip", {}},
        {"/v1/bookings/3", {}},
        {"/v1/bookings/3", {{"authorization", "t-mia"}, {"x-user-id", "admin"}}},
        {"/v1/bookings", {{"authorization", "t-mia"}}},
        {"/v1/bookings", {{"authorization", "t-mia"}}}};
    for (auto& [path, headers] : requests)
        std::cout << path << " -> " << handle(path, headers) << "\n";
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"maps"
	"strings"
)

type Headers map[string]string
type Route struct {
	prefix, service string
	login           bool
}

const limit = 2

var routes = []Route{{"/v1/films", "catalog", false}, {"/v1/films/search", "search", false},
	{"/v1/bookings", "bookings", true}}
var tokens = map[string]string{"t-mia": "mia"}
var used = map[string]int{}

func handle(path string, headers Headers) string {
	var route Route
	for _, r := range routes { // the longest prefix wins, but /v1/films is not in /v1/filmstrip
		if strings.HasPrefix(path+"/", r.prefix+"/") && len(r.prefix) > len(route.prefix) {
			route = r
		}
	}
	user := cmp.Or(tokens[headers["authorization"]], "guest") // the first one that is not empty
	switch {
	case route.service == "":
		return "404"
	case route.login && user == "guest":
		return "401"
	}
	if used[user]++; used[user] > limit {
		return "429"
	}
	inner := maps.Clone(headers)
	delete(inner, "authorization")
	inner["x-user-id"] = user // replaces whatever the client sent
	return fmt.Sprintf("200 %s %s as %s", route.service, path[len("/v1"):], inner["x-user-id"])
}

func main() {
	send := func(path string, h Headers) { fmt.Println(path, "->", handle(path, h)) }
	send("/v1/films/7", Headers{})
	send("/v1/films/search", Headers{"x-user-id": "admin"})
	send("/v1/filmstrip", Headers{})
	send("/v1/bookings/3", Headers{})
	send("/v1/bookings/3", Headers{"authorization": "t-mia", "x-user-id": "admin"})
	send("/v1/bookings", Headers{"authorization": "t-mia"})
	send("/v1/bookings", Headers{"authorization": "t-mia"})
}
```

```js
const routes = [
  { prefix: '/v1/films', service: 'catalog', login: false },
  { prefix: '/v1/films/search', service: 'search', login: false },
  { prefix: '/v1/bookings', service: 'bookings', login: true },
];
const tokens = new Map([['t-mia', 'mia']]);
const LIMIT = 2;
const used = new Map();

// /v1/films must not match /v1/filmstrip
const matches = (path, prefix) => path === prefix || path.startsWith(prefix + '/');

function handle(path, headers) {
  const [route] = routes
    .filter(r => matches(path, r.prefix))
    .sort((a, b) => b.prefix.length - a.prefix.length); // the longest prefix wins
  if (!route) return '404';

  const user = tokens.get(headers.authorization) ?? 'guest';
  if (route.login && user === 'guest') return '401';

  used.set(user, (used.get(user) ?? 0) + 1);
  if (used.get(user) > LIMIT) return '429';

  const { authorization, ...inner } = headers; // the service does not get the token
  inner['x-user-id'] = user;                   // replaces whatever the client sent
  return `200 ${route.service} ${path.slice('/v1'.length)} as ${inner['x-user-id']}`;
}

for (const [path, headers] of [
  ['/v1/films/7', {}],
  ['/v1/films/search', { 'x-user-id': 'admin' }],
  ['/v1/filmstrip', {}],
  ['/v1/bookings/3', {}],
  ['/v1/bookings/3', { authorization: 't-mia', 'x-user-id': 'admin' }],
  ['/v1/bookings', { authorization: 't-mia' }],
  ['/v1/bookings', { authorization: 't-mia' }],
]) console.log(path, '->', handle(path, headers));
```

```output
/v1/films/7 -> 200 catalog /films/7 as guest
/v1/films/search -> 200 search /films/search as guest
/v1/filmstrip -> 404
/v1/bookings/3 -> 401
/v1/bookings/3 -> 200 bookings /bookings/3 as mia
/v1/bookings -> 200 bookings /bookings as mia
/v1/bookings -> 429
```

**What differs between the languages.** The headers must be copied before the change, or the log shows headers that the client never sent. The C++ function gets a copy because its parameter is passed by value. In the other four languages a map parameter refers to the caller's map, so the copy is explicit.

## What goes wrong
- **The gateway knows too much.** Someone adds a discount rule "only for now". After a year every team waits for a gateway release. Keep routes and general rules there, and nothing about films or prices.
- **The back door is open.** Services trust `x-user-id`, but any program inside the network can call them directly and write that header. Allow connections only from the gateway, or pass on a signed token that each service checks.
- **Retries multiply.** The gateway tries 3 times, and the service tries its database 3 times. One click becomes 9 queries, at the moment when the database is already slow. Retry in one layer only. See [[retry-backoff|retries and backoff]].
- **One slow service blocks all.** Requests to a slow service fill the shared connections of the gateway, and healthy routes wait too. Give each route its own timeout and its own limit of open requests, a [[bulkhead]].

| Choose | When |
|---|---|
| No gateway, a plain reverse proxy | One application, or two or three services of one team |
| One API gateway | Many services, clients outside your control |
| One BFF per client type | Web and mobile need very different answers |

## One level deeper
**Two planes.** Large gateways separate the **data plane**, which handles requests, from the **control plane**, which holds the routes. Envoy receives its routes over an API called xDS while it runs. If the control plane fails, the data plane continues with the last routes it knows.

**Shared or local limits.** With five gateway instances, a limit of 100 needs shared counters, for example in Redis. That adds a network call to every request. The cheaper way gives each instance 20. This is wrong when the traffic is not spread evenly. Decide also what happens when Redis is down: most teams let the requests pass, because a missing limit hurts less than a closed shop.

**A valid token can be an old decision.** A gateway checks a signed token without asking anyone. This is fast, but a user who was blocked a minute ago still gets in until the token expires. Short lifetimes, such as 5 to 15 minutes, limit the damage.

**Managed gateways have their own limits.** Amazon API Gateway waits at most 29 seconds for the backend of a REST API by default, and only Regional and private REST APIs can raise this. For its HTTP APIs, 30 seconds is a fixed maximum. A report that takes minutes needs another design: return `202`, and let the client ask for the result later.

**It is on the path of everything.** A bad route file can stop all services at once. Run several [[stateless|stateless]] instances, and roll out configuration in small steps, like code. The API style behind it is a separate choice: a gateway can offer [[rest|REST]] outside and call [[grpc|gRPC]] inside.

## Check yourself
? What does an API gateway do that a plain reverse proxy does not?
! It knows the API and its callers: routes per service, login check, limits per user or key, perhaps versions and aggregation.

? Why must the gateway delete an incoming `x-user-id` header, even on public routes?
! The services trust this header. If the gateway passes on what the client wrote, anybody can become any user. The gateway must always set the value itself.

? Should the gateway check that booking 3 belongs to the caller?
! No. Only the bookings service knows the owner. The gateway would have to load the booking first, and it would then depend on the data of this service. It passes on the checked identity, and the service decides.

? Since this morning all routes are slow, but only the search service has a problem. How can that be?
! All routes share something in the gateway: threads, connections or memory. Requests to search wait until a long timeout and hold these resources. Use a short timeout for search and a limit on its open requests, so that they fail fast and the others keep their share.
