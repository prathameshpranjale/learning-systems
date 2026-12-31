short: A reverse proxy stands in front of your servers, accepts each request, and sends its own request to the right server. It is the place for TLS, buffering, caching and limits.
lessons: networks/3, linux/15, distributed-systems/13, linux/14
---
## In plain words
In a big hotel you do not walk into the kitchen. You tell the reception what you want. The reception writes its own note for the kitchen, waits, and brings you the answer. You never learn who cooked, and the kitchen sees only notes from the reception.

A **reverse proxy** is this reception for servers. The client connects to the proxy and believes that the proxy is the server. A **forward proxy** stands on the other side: it acts for the clients, for example for all computers of a company, and the website sees only the proxy.

## Why it exists
An application server is good at business logic. A server on the open internet has other work too: certificates, thousands of slow phones, very large uploads, attacks, static files. If each application does all of this, you write and patch it many times, once per language.

There is also a practical problem. You have one address and one port 443, but a shop, a blog and an API behind it. Something must read the request and send it to the right program.

A reverse proxy such as nginx, HAProxy, Envoy or Caddy does this common work in one place. The application then listens on a private address and stays simple.

## How it works
The important point: there are **two separate connections**. The proxy ends the first one and opens, or reuses, a second one. It does not pass packets through. It reads a request and writes a new one.

```seq
Browser -> Proxy: TLS handshake, then GET /api/orders
note: The proxy checks limits and chooses a target by host and path
Proxy -> App: GET /orders, X-Forwarded-For: 203.0.113.9
App --> Proxy: 200 and the body, at full speed
note: The proxy buffers the answer. The app is free again
Proxy --> Browser: 200 and the body, at the speed of the phone
```

1. **Accept.** The [[tls-handshake]] ends here, so the proxy holds the certificate.
2. **Read** the [[http-request]]. nginx also reads the complete body before it calls the app, by default.
3. **Choose a target** by host name and path. If there are several equal servers, the proxy also works as a [[load-balancer]].
4. **Rewrite the request.** The path may change, as in the diagram. Some headers belong to one connection only, for example `Connection` and `Transfer-Encoding`. The proxy removes them. It adds information that the app would otherwise lose.
5. **Return** the answer. It may compress it or store it in an [[http-cache]].

### Who is the client?
The app sees a connection from the proxy, so every user seems to have the same IP address. The proxy can therefore append the address that it saw to the header `X-Forwarded-For`. nginx does this only if you ask for it: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`. With two proxies the header becomes a list, and the newest entry stands on the right.

The client can send this header too, with any content. Only the entries that your own proxies added are true. So read the list **from the right**, skip your own proxies, and take the first other address.

## Worked example
Why does buffering matter? An application has 20 worker threads. It needs 50 ms to build an answer of 1 MB. The clients are phones that receive 1 Mbit/s, so the download takes 8 × 1,000,000 / 1,000,000 = 8 seconds.

| | Without a proxy | With a buffering proxy |
|---|---|---|
| A worker is busy for | 50 ms + 8 s = 8.05 s | 50 ms + a few ms to the proxy, about 55 ms |
| Answers per second with 20 workers | 20 / 8.05 = **2.5** | 20 / 0.055 = **364** |
| Who waits for the phone | A thread of the app | An entry in the event loop of nginx |

This is a simple model: each worker writes with blocking calls. The app code did not change. The proxy can wait cheaply, because it uses an [[event-loop]] and not one thread per client.

## In code
This is a simulation of the header work, without sockets. `forward` is what each proxy does. The app then looks for the client address in two ways: the first entry, which is a common mistake, and the safe way from the right. The own proxies have addresses that start with `10.`.

```python
HOP = {"connection", "keep-alive", "te", "transfer-encoding", "upgrade"}  # for one connection

def entries(headers):
    return [x.strip() for x in headers.get("x-forwarded-for", "").split(",") if x.strip()]

def forward(headers, peer):
    drop = HOP | {x.strip().lower() for x in headers.get("connection", "").split(",")}
    out = {k: v for k, v in headers.items() if k not in drop}
    out["x-forwarded-for"] = ", ".join(entries(headers) + [peer])   # append, never trust
    return out

def first_entry(headers, peer):            # wrong: the client can write this entry
    return (entries(headers) or [peer])[0]

def from_the_right(headers, peer):
    ip, rest = peer, entries(headers)
    while ip.startswith("10.") and rest:   # our own proxy: believe the entry that it added
        ip = rest.pop()
    return ip

def show(title, headers, proxies):
    peer = "203.0.113.9"                   # the real client
    for proxy in proxies:
        headers, peer = forward(headers, peer), proxy
    print(f"{title}: list [{', '.join(entries(headers))}],"
          f" first {first_entry(headers, peer)}, safe {from_the_right(headers, peer)}")

show("one proxy", {}, ["10.0.0.2"])
show("two proxies", {}, ["10.0.0.1", "10.0.0.2"])
show("forged header", {"x-forwarded-for": "127.0.0.1"}, ["10.0.0.2"])
show("past the proxy", {"x-forwarded-for": "127.0.0.1"}, [])
sent = {"host": "shop.example", "connection": "keep-alive, X-Debug",
        "keep-alive": "timeout=5", "x-debug": "1", "accept": "*/*"}
print("the app receives:", *sorted(forward(sent, "203.0.113.9")))
```

```java
import java.util.*;

public class Main {
    static final Set<String> HOP = Set.of(             // headers for one connection only
        "connection", "keep-alive", "te", "transfer-encoding", "upgrade");

    static List<String> list(Map<String, String> headers, String name) {
        return Arrays.stream(headers.getOrDefault(name, "").split(","))
            .map(String::strip).filter(x -> !x.isEmpty()).toList();
    }
    static Map<String, String> forward(Map<String, String> headers, String peer) {
        var out = new TreeMap<>(headers);  // sorted by name
        out.keySet().removeAll(HOP);
        for (String name : list(headers, "connection")) out.remove(name.toLowerCase(Locale.ROOT));
        var ips = new ArrayList<>(list(headers, "x-forwarded-for"));
        ips.add(peer);                     // append, never trust
        out.put("x-forwarded-for", String.join(", ", ips));
        return out;
    }
    static String firstEntry(Map<String, String> headers, String peer) {
        var ips = list(headers, "x-forwarded-for");    // wrong: the client can write this entry
        return ips.isEmpty() ? peer : ips.getFirst();
    }
    static String fromTheRight(Map<String, String> headers, String peer) {
        var rest = new ArrayList<>(list(headers, "x-forwarded-for"));
        String ip = peer;                  // our own proxy: believe the entry that it added
        while (ip.startsWith("10.") && !rest.isEmpty()) ip = rest.removeLast();
        return ip;
    }
    static void show(String title, Map<String, String> headers, String... proxies) {
        String peer = "203.0.113.9";       // the real client
        for (String proxy : proxies) {
            headers = forward(headers, peer);
            peer = proxy;
        }
        System.out.println(title + ": list " + list(headers, "x-forwarded-for") + ", first "
            + firstEntry(headers, peer) + ", safe " + fromTheRight(headers, peer));
    }
    public static void main(String[] args) {
        show("one proxy", Map.of(), "10.0.0.2");
        show("two proxies", Map.of(), "10.0.0.1", "10.0.0.2");
        show("forged header", Map.of("x-forwarded-for", "127.0.0.1"), "10.0.0.2");
        show("past the proxy", Map.of("x-forwarded-for", "127.0.0.1"));
        var sent = Map.of("host", "shop.example", "connection", "keep-alive, X-Debug",
            "keep-alive", "timeout=5", "x-debug", "1", "accept", "*/*");
        System.out.println("the app receives: "
            + String.join(" ", forward(sent, "203.0.113.9").keySet()));
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <sstream>
#include <string>
#include <vector>

using Headers = std::map<std::string, std::string>;    // sorted by name
using List = std::vector<std::string>;

List list(const Headers& h, const std::string& name) {
    List out;
    auto it = h.find(name);
    std::istringstream in(it == h.end() ? "" : it->second);
    for (std::string x; std::getline(in >> std::ws, x, ',');) out.push_back(x);
    return out;
}
std::string join(const List& l) {
    std::string s;
    for (auto& x : l) s += (s.empty() ? "" : ", ") + x;
    return s;
}
Headers forward(const Headers& h, const std::string& peer) {
    Headers out = h;
    for (auto name : {"connection", "keep-alive", "te", "transfer-encoding", "upgrade"})
        out.erase(name);                   // headers for one connection only
    for (auto name : list(h, "connection")) {
        for (char& c : name) if (c >= 'A' && c <= 'Z') c = char(c + 32);
        out.erase(name);
    }
    List ips = list(h, "x-forwarded-for");
    ips.push_back(peer);                   // append, never trust
    out["x-forwarded-for"] = join(ips);
    return out;
}
void show(const std::string& title, Headers h, const List& proxies) {
    std::string peer = "203.0.113.9";      // the real client
    for (auto& proxy : proxies) { h = forward(h, peer); peer = proxy; }
    List rest = list(h, "x-forwarded-for");
    std::cout << title << ": list [" << join(rest) << "], first "
              << (rest.empty() ? peer : rest.front());   // wrong: the client can write it
    for (; peer.starts_with("10.") && !rest.empty(); rest.pop_back())
        peer = rest.back();                // our own proxy: believe the entry that it added
    std::cout << ", safe " << peer << "\n";
}
int main() {
    show("one proxy", {}, {"10.0.0.2"});
    show("two proxies", {}, {"10.0.0.1", "10.0.0.2"});
    show("forged header", {{"x-forwarded-for", "127.0.0.1"}}, {"10.0.0.2"});
    show("past the proxy", {{"x-forwarded-for", "127.0.0.1"}}, {});
    Headers sent{{"host", "shop.example"}, {"connection", "keep-alive, X-Debug"},
                 {"keep-alive", "timeout=5"}, {"x-debug", "1"}, {"accept", "*/*"}};
    std::cout << "the app receives:";
    for (auto& [name, value] : forward(sent, "203.0.113.9")) std::cout << " " << name;
    std::cout << "\n";
}
```

```go
package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

type headers map[string]string

func (h headers) list(name string) []string {
	return strings.FieldsFunc(h[name], func(r rune) bool { return r == ',' || r == ' ' })
}

func forward(h headers, peer string) headers {
	out := maps.Clone(h)
	hop := []string{"connection", "keep-alive", "te", "transfer-encoding", "upgrade"}
	for _, name := range append(hop, h.list("connection")...) {
		delete(out, strings.ToLower(name)) // headers for one connection only
	}
	ips := append(h.list("x-forwarded-for"), peer) // append, never trust
	out["x-forwarded-for"] = strings.Join(ips, ", ")
	return out
}

func show(title string, h headers, proxies ...string) {
	peer := "203.0.113.9" // the real client
	for _, proxy := range proxies {
		h, peer = forward(h, peer), proxy
	}
	rest := h.list("x-forwarded-for")
	first := peer
	if len(rest) > 0 {
		first = rest[0] // wrong: the client can write this entry
	}
	fmt.Printf("%s: list [%s], first %s", title, strings.Join(rest, ", "), first)
	for strings.HasPrefix(peer, "10.") && len(rest) > 0 { // our own proxy: believe its entry
		peer, rest = rest[len(rest)-1], rest[:len(rest)-1]
	}
	fmt.Println(", safe", peer)
}

func main() {
	show("one proxy", headers{}, "10.0.0.2")
	show("two proxies", headers{}, "10.0.0.1", "10.0.0.2")
	show("forged header", headers{"x-forwarded-for": "127.0.0.1"}, "10.0.0.2")
	show("past the proxy", headers{"x-forwarded-for": "127.0.0.1"})
	sent := headers{"host": "shop.example", "connection": "keep-alive, X-Debug",
		"keep-alive": "timeout=5", "x-debug": "1", "accept": "*/*"}
	names := slices.Sorted(maps.Keys(forward(sent, "203.0.113.9")))
	fmt.Println("the app receives:", strings.Join(names, " "))
}
```

```js
const HOP = ['connection', 'keep-alive', 'te', 'transfer-encoding', 'upgrade']; // one connection

const list = (headers, name) =>
  (headers[name] ?? '').split(',').map(x => x.trim()).filter(Boolean);

function forward(headers, peer) {
  const out = { ...headers };
  for (const name of [...HOP, ...list(headers, 'connection')]) delete out[name.toLowerCase()];
  out['x-forwarded-for'] = [...list(headers, 'x-forwarded-for'), peer].join(', '); // append
  return out;
}

// wrong: the client can write this entry
const firstEntry = (headers, peer) => list(headers, 'x-forwarded-for')[0] ?? peer;

function fromTheRight(headers, peer) {
  const rest = list(headers, 'x-forwarded-for');
  let ip = peer;
  while (ip.startsWith('10.') && rest.length) ip = rest.pop(); // our own proxy: believe its entry
  return ip;
}

function show(title, headers, ...proxies) {
  let peer = '203.0.113.9';                // the real client
  for (const proxy of proxies) {
    headers = forward(headers, peer);
    peer = proxy;
  }
  const ips = list(headers, 'x-forwarded-for').join(', ');
  const first = firstEntry(headers, peer), safe = fromTheRight(headers, peer);
  console.log(`${title}: list [${ips}], first ${first}, safe ${safe}`);
}

show('one proxy', {}, '10.0.0.2');
show('two proxies', {}, '10.0.0.1', '10.0.0.2');
show('forged header', { 'x-forwarded-for': '127.0.0.1' }, '10.0.0.2');
show('past the proxy', { 'x-forwarded-for': '127.0.0.1' });
const sent = { host: 'shop.example', connection: 'keep-alive, X-Debug',
  'keep-alive': 'timeout=5', 'x-debug': '1', accept: '*/*' };
console.log('the app receives:', ...Object.keys(forward(sent, '203.0.113.9')).sort());
```

```output
one proxy: list [203.0.113.9], first 203.0.113.9, safe 203.0.113.9
two proxies: list [203.0.113.9, 10.0.0.1], first 203.0.113.9, safe 203.0.113.9
forged header: list [127.0.0.1, 203.0.113.9], first 127.0.0.1, safe 203.0.113.9
past the proxy: list [127.0.0.1], first 127.0.0.1, safe 203.0.113.9
the app receives: accept host x-forwarded-for
```

**What differs between the languages.** Header names ignore upper and lower case, but ordinary maps do not, so the programs use lower-case names. Real servers handle this for you: Node.js gives you lower-case names, and Go's `http.Header` turns them into the form `X-Forwarded-For`. Go also has a complete reverse proxy in its standard library, `httputil.ReverseProxy`. In the other four you use a package or a separate program.

## What goes wrong
- **502 or 504?** 502 Bad Gateway: the proxy got no valid answer, for example because the app is not running or closed the connection. 504 Gateway Timeout: the app was too slow. In nginx, `proxy_read_timeout` is 60 seconds by default. It limits the pause between two reads, not the whole answer.
- **The forged address.** A limit per IP or an admin page trusts the first entry of `X-Forwarded-For`. An attacker writes `127.0.0.1` there. Read from the right, and let the app listen only where the proxy can reach it.
- **One slash changes the path.** In nginx, `location /api/` with `proxy_pass http://app:3000/;` turns `/api/users` into `/users`. Without the last slash the app gets `/api/users`. Both are correct, but you must know which one the app expects.
- **Uploads fail with 413.** The limit `client_max_body_size` in nginx is 1 MB by default. The app never sees the request, so its log is empty.
- **Live updates arrive in blocks.** The proxy buffers a stream of server-sent events. Turn buffering off for this path, or send `X-Accel-Buffering: no`. [[websocket-sse|WebSockets]] also need the `Upgrade` header passed on explicitly.

## One level deeper
**Where the buffered answer lives.** By default, nginx has 8 buffers of one memory page (4 or 8 KB) for each request, so 32 or 64 KB. A larger answer, such as the 1 MB above, goes to a temporary file on disk, up to 1 GB.

**Reusing connections to the app.** A new connection for each request costs time and ports. nginx did this by default for years: HTTP/1.0 and `Connection: close` to the backend. Since version 1.29.7 it uses HTTP/1.1 and keeps connections open. On older versions you must set `keepalive`, `proxy_http_version 1.1` and an empty `Connection` header.

**Request smuggling.** The proxy sends requests of many users over one connection to the app. Both must agree where a request ends. If one believes `Content-Length` and the other `Transfer-Encoding`, an attacker can hide a second request inside the first. The app treats the hidden part as the start of the next user's request. Reject requests that contain both headers.

**When the proxy cannot read HTTP.** A layer 4 proxy cannot add a header. It can send the *PROXY protocol*: a short block with the client address before the first byte of data (text in version 1, binary in version 2). Both sides must be configured for it. Otherwise the server reads this block as a broken request.

**The proxy is powerful.** It sees all traffic in clear text, and everything stops when it fails. Run at least two, and encrypt the way to the app when that network is shared.

**Names.** An [[api-gateway]] is a reverse proxy with knowledge of your API: login, quotas, versions. A CDN is a reverse proxy in many cities.

## Check yourself
? What is the difference between a forward and a reverse proxy?
! A forward proxy acts for clients: the website does not see who asked. A reverse proxy acts for servers: the client does not see which server answered.

? Why does the application see the same client address for all users?
! There are two connections, and the second one comes from the proxy. The original address is only in a header such as `X-Forwarded-For`, if the proxy adds it.

? Your app reads the last entry of `X-Forwarded-For`. You put a second proxy in front, and now all users share one rate limit. Why?
! The last entry is now the address of the new outer proxy, because the inner proxy saw a connection from it. Tell the app which proxies are yours. It then skips them from the right and finds the client.

? Users see 504 after exactly 60 seconds for a large report. The app log shows that the report was finished after 90 seconds. What happened, and what is a good solution?
! The app sent nothing for 60 seconds, so the proxy gave up after its read timeout, while the app went on. A longer timeout for this path helps for now. Better: start a job, answer at once with 202 and a job address, and let the client ask for the result later.
