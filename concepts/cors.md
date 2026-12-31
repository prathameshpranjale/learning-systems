short: The same-origin policy stops a web page from reading data of other origins. CORS is the set of response headers with which a server allows chosen origins to read its answers.
lessons: http-https/11, http-https/14, http-https/4
---
## In plain words
A receptionist in an office building carries letters between companies. You may ask her to deliver a letter to any company. But before she shows you the reply, she looks for a note on it: "may be shown to the people from room 12". Without the note, she keeps the reply.

The receptionist is the browser. The rule that she keeps replies from others is the **same-origin policy**. The note is **CORS** (cross-origin resource sharing): response headers with which a server says which other origins may read its answer. An **origin** is the combination of scheme, host and port, such as `https://app.example.com`.

## Why it exists
Your browser is logged in to many sites at the same time. It attaches the [[cookie-session|cookies]] of a site to requests for that site. Imagine there were no rule. You open a page with a funny video, and its script runs `fetch('https://bank.example/accounts', { credentials: 'include' })`. The browser adds your bank cookie, and the script reads your balance and sends it away.

The same-origin policy came with the first browsers that could run scripts, in the 1990s. A script may read only what comes from its own origin.

But modern sites are split. The page comes from `app.example.com` and the data from `api.example.com`. For the policy these are strangers. Before CORS, developers used JSONP: they loaded the data as a script, which gave the other server full power over the page. CORS replaces this trick with a clear permission.

## How it works
The browser adds the header `Origin` to the [[http-request]]. Then there are two paths.

### Simple requests are sent at once
A request is simple if it is about as harmless as an old link or HTML form: GET, HEAD or POST, without special headers. A body must have one of the three form types: `application/x-www-form-urlencoded`, `multipart/form-data` or `text/plain`. The server runs it as usual. Only when the answer arrives does the browser decide whether the script may see it.

### All others need a preflight
A PUT, a JSON body or an `Authorization` header could surprise a server that was written before CORS. So the browser asks first, with an `OPTIONS` request, the **preflight**:

```seq
Page on app -> Browser: fetch PUT /orders/7, JSON
Browser -> API: OPTIONS: Origin, method PUT, content-type
API --> Browser: 204: this origin, method and header are allowed
Browser -> API: PUT /orders/7
API --> Browser: 200 + Access-Control-Allow-Origin
Browser --> Page on app: the script may read the answer
```

| Response header | Meaning |
|---|---|
| `Access-Control-Allow-Origin` | One exact origin, or `*` for everybody |
| `Access-Control-Allow-Methods` | Methods allowed after the preflight |
| `Access-Control-Allow-Headers` | Request headers allowed after the preflight |
| `Access-Control-Allow-Credentials` | `true` if the answer may be read when cookies were sent |
| `Access-Control-Max-Age` | Seconds for which the browser may remember the preflight |

By default, `fetch` sends no cookies to another origin. The page must ask for it with `credentials: 'include'`. Then the rules are stricter: `*` does not work in any of these headers, and the server must name the exact origin.

## Worked example
The API allows only `https://shop.example`, with the methods GET, POST and PUT. What happens to each request?

| From | Request | Preflight? | Does the handler run? | Can the script read? |
|---|---|---|---|---|
| `https://shop.example` | GET | No | Yes | Yes |
| `https://evil.example` | GET | No | **Yes** | No |
| `https://evil.example` | POST, `text/plain` | No | **Yes** | No |
| `https://evil.example` | PUT, JSON | Yes, refused | No | No |
| `http://shop.example` | GET | No | Yes | No, the scheme differs |
| `curl` | DELETE | No | Yes | Yes, there is no browser |

Look at the third row. CORS did not stop the POST. It only hid the answer. If this POST creates an order, the order exists.

The cost of a preflight: with a round trip of 80 ms, a PUT takes 160 ms, not 80. A page saves a draft to the same URL 10 times, once every 10 seconds. Without `Access-Control-Max-Age` the browser forgets the permission after 5 seconds, so each save asks again: 10 x 160 = 1,600 ms of waiting. With `Access-Control-Max-Age: 600` only the first one asks: 80 + 10 x 80 = 880 ms.

## In code
A simulation of both sides: a small server with a list of allowed origins, and the decision that a browser makes. It assumes that the server also sends `Access-Control-Allow-Credentials: true` for the shop. The counter shows how often the server really did the work.

```python
SHOP, EVIL = "https://shop.example", "https://evil.example"
METHODS = {"GET", "POST", "PUT"}                 # what the server allows after a preflight
handled = 0

def allow_origin(path, origin):                  # server: the header it would send
    if path == "/public":
        return "*"
    return origin if origin == SHOP else ""      # a fixed list, never a copy of any Origin

def may_read(allowed, origin, cookies):          # browser: compare the header with the page
    return allowed == origin or (allowed == "*" and not cookies)

def fetch(origin, method, path, kind="", cookies=False):
    global handled
    simple = method in ("GET", "HEAD", "POST") and kind != "json"
    allowed = allow_origin(path, origin)
    if not simple:                               # preflight: ask before sending
        if not may_read(allowed, origin, cookies) or method not in METHODS:
            return "refused by preflight"
    handled += 1                                 # the server does the work here
    return "script reads" if may_read(allowed, origin, cookies) else "answer hidden"

for args in [(SHOP, "GET", "/orders", "", True),
             (EVIL, "GET", "/orders", "", True),
             (EVIL, "POST", "/orders", "text", True),
             (EVIL, "PUT", "/orders", "json", True),
             (SHOP, "PUT", "/orders", "json", True),
             (SHOP, "DELETE", "/orders", "", True),
             (EVIL, "GET", "/public", "", False),
             (EVIL, "GET", "/public", "", True)]:
    result = fetch(*args)
    print(f"{args[0][8:12]} {args[1]} {args[2]}: {result}, handled {handled}")
```

```java
import java.util.*;

public class Main {
    static final String SHOP = "https://shop.example", EVIL = "https://evil.example";
    static final Set<String> METHODS = Set.of("GET", "POST", "PUT"); // allowed after a preflight
    static int handled = 0;

    record Request(String origin, String method, String path, String kind, boolean cookies) {}

    static String allowOrigin(String path, String origin) {     // server: the header it sends
        if (path.equals("/public")) return "*";
        return origin.equals(SHOP) ? origin : "";    // a fixed list, never a copy of any Origin
    }

    static boolean mayRead(String allowed, Request r) {         // browser: compare with the page
        return allowed.equals(r.origin) || (allowed.equals("*") && !r.cookies);
    }

    static String fetch(Request r) {
        boolean simple = Set.of("GET", "HEAD", "POST").contains(r.method)
            && !r.kind.equals("json");
        String allowed = allowOrigin(r.path, r.origin);
        if (!simple && (!mayRead(allowed, r) || !METHODS.contains(r.method)))
            return "refused by preflight";                      // ask before sending
        handled++;                                              // the server does the work here
        return mayRead(allowed, r) ? "script reads" : "answer hidden";
    }

    public static void main(String[] args) {
        for (Request r : List.of(
                new Request(SHOP, "GET", "/orders", "", true),
                new Request(EVIL, "GET", "/orders", "", true),
                new Request(EVIL, "POST", "/orders", "text", true),
                new Request(EVIL, "PUT", "/orders", "json", true),
                new Request(SHOP, "PUT", "/orders", "json", true),
                new Request(SHOP, "DELETE", "/orders", "", true),
                new Request(EVIL, "GET", "/public", "", false),
                new Request(EVIL, "GET", "/public", "", true))) {
            String result = fetch(r);
            System.out.println(r.origin.substring(8, 12) + " " + r.method + " " + r.path
                + ": " + result + ", handled " + handled);
        }
    }
}
```

```cpp
#include <iostream>
#include <set>
#include <string>
using std::string;

const string SHOP = "https://shop.example", EVIL = "https://evil.example";
const std::set<string> METHODS{"GET", "POST", "PUT"};   // allowed after a preflight
const std::set<string> SIMPLE{"GET", "HEAD", "POST"};
int handled = 0;

struct Request { string origin, method, path, kind; bool cookies; };

string allow_origin(const string& path, const string& origin) {  // server: the header it sends
    if (path == "/public") return "*";
    return origin == SHOP ? origin : "";         // a fixed list, never a copy of any Origin
}

bool may_read(const string& allowed, const Request& r) {   // browser: compare with the page
    return allowed == r.origin || (allowed == "*" && !r.cookies);
}

string fetch(const Request& r) {
    const bool simple = SIMPLE.contains(r.method) && r.kind != "json";
    const string allowed = allow_origin(r.path, r.origin);
    if (!simple && (!may_read(allowed, r) || !METHODS.contains(r.method)))
        return "refused by preflight";           // ask before sending
    ++handled;                                   // the server does the work here
    return may_read(allowed, r) ? "script reads" : "answer hidden";
}

int main() {
    const Request requests[] = {
        {SHOP, "GET", "/orders", "", true},
        {EVIL, "GET", "/orders", "", true},
        {EVIL, "POST", "/orders", "text", true},
        {EVIL, "PUT", "/orders", "json", true},
        {SHOP, "PUT", "/orders", "json", true},
        {SHOP, "DELETE", "/orders", "", true},
        {EVIL, "GET", "/public", "", false},
        {EVIL, "GET", "/public", "", true}};
    for (const auto& r : requests) {
        const string result = fetch(r);
        std::cout << r.origin.substr(8, 4) << " " << r.method << " " << r.path
                  << ": " << result << ", handled " << handled << "\n";
    }
}
```

```go
package main

import "fmt"

const shop, evil = "https://shop.example", "https://evil.example"

var allowedMethods = map[string]bool{"GET": true, "POST": true, "PUT": true}
var simpleMethods = map[string]bool{"GET": true, "HEAD": true, "POST": true}
var handled int

type request struct {
	origin, method, path, kind string
	cookies                    bool
}

func allowOrigin(path, origin string) string { // server: the header it would send
	if path == "/public" {
		return "*"
	}
	if origin == shop { // a fixed list, never a copy of any Origin
		return origin
	}
	return ""
}

func mayRead(allowed string, r request) bool { // browser: compare with the page
	return allowed == r.origin || (allowed == "*" && !r.cookies)
}

func fetch(r request) string {
	simple := simpleMethods[r.method] && r.kind != "json"
	allowed := allowOrigin(r.path, r.origin)
	if !simple && (!mayRead(allowed, r) || !allowedMethods[r.method]) {
		return "refused by preflight" // ask before sending
	}
	handled++ // the server does the work here
	if mayRead(allowed, r) {
		return "script reads"
	}
	return "answer hidden"
}

func main() {
	for _, r := range []request{
		{shop, "GET", "/orders", "", true}, {evil, "GET", "/orders", "", true},
		{evil, "POST", "/orders", "text", true}, {evil, "PUT", "/orders", "json", true},
		{shop, "PUT", "/orders", "json", true}, {shop, "DELETE", "/orders", "", true},
		{evil, "GET", "/public", "", false}, {evil, "GET", "/public", "", true},
	} {
		result := fetch(r)
		fmt.Printf("%s %s %s: %s, handled %d\n", r.origin[8:12], r.method, r.path, result, handled)
	}
}
```

```js
const SHOP = 'https://shop.example', EVIL = 'https://evil.example';
const METHODS = ['GET', 'POST', 'PUT'];          // what the server allows after a preflight
let handled = 0;

function allowOrigin(path, origin) {             // server: the header it would send
  if (path === '/public') return '*';
  return origin === SHOP ? origin : '';          // a fixed list, never a copy of any Origin
}

const mayRead = (allowed, origin, cookies) =>    // browser: compare the header with the page
  allowed === origin || (allowed === '*' && !cookies);

function browserFetch(origin, method, path, kind, cookies) {
  const simple = ['GET', 'HEAD', 'POST'].includes(method) && kind !== 'json';
  const allowed = allowOrigin(path, origin);
  if (!simple && (!mayRead(allowed, origin, cookies) || !METHODS.includes(method))) {
    return 'refused by preflight';               // ask before sending
  }
  handled++;                                     // the server does the work here
  return mayRead(allowed, origin, cookies) ? 'script reads' : 'answer hidden';
}

for (const [origin, method, path, kind, cookies] of [
  [SHOP, 'GET', '/orders', '', true],
  [EVIL, 'GET', '/orders', '', true],
  [EVIL, 'POST', '/orders', 'text', true],
  [EVIL, 'PUT', '/orders', 'json', true],
  [SHOP, 'PUT', '/orders', 'json', true],
  [SHOP, 'DELETE', '/orders', '', true],
  [EVIL, 'GET', '/public', '', false],
  [EVIL, 'GET', '/public', '', true],
]) {
  const result = browserFetch(origin, method, path, kind, cookies);
  console.log(`${origin.slice(8, 12)} ${method} ${path}: ${result}, handled ${handled}`);
}
```

```output
shop GET /orders: script reads, handled 1
evil GET /orders: answer hidden, handled 2
evil POST /orders: answer hidden, handled 3
evil PUT /orders: refused by preflight, handled 3
shop PUT /orders: script reads, handled 4
shop DELETE /orders: refused by preflight, handled 4
evil GET /public: script reads, handled 5
evil GET /public: answer hidden, handled 6
```

**What differs between the languages.** The rule is the same, but only one of these languages ever meets it in real life. `fetch` in a browser enforces CORS. `fetch` in Node, `requests` in Python, `HttpClient` in Java and `net/http` in Go ignore it completely, because no foreign page can use their cookies. So a test from your backend proves nothing about CORS.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| "No Access-Control-Allow-Origin header", but the status is 500 | The error page was made without the CORS headers | Fix the crash, and add the headers to errors too |
| The preflight gets 401 | The login check runs before the CORS code, and a preflight carries no cookies | Answer `OPTIONS` first |
| It works for one partner and fails for the other, at random | A cache stored the answer with the first origin | Send `Vary: Origin` |
| `*` fails after cookies were added | Credentials need an exact origin | Name the origin, and send `Access-Control-Allow-Credentials: true` |

- **Every origin is copied back, together with credentials.** Any website can then read the private data of your users. The same happens with careless checks: `endsWith('shop.example')` also accepts `evilshop.example`. Compare the whole origin with a list.
- **`null` is allowed.** Sandboxed frames send `Origin: null`, and an attacker can create one easily.

## One level deeper
**CORS opens a door, it does not close one.** The protection is the same-origin policy. CORS headers only make it weaker, for chosen origins. An API without any CORS header is the strictest one. For the same reason CORS is no login check and no firewall.

**Writing was always possible.** Forms could send a POST to any site long before CORS. That is why simple requests need no preflight, and why you need a separate defence against [[csrf]]. A JSON API gets some protection from the preflight, but only if the server refuses a body with the type `text/plain`.

**Origin is not site.** `app.example.com` and `api.example.com` are different origins, but the same **site**. CORS looks at the origin, `SameSite` cookies look at the site.

**The preflight cache has limits.** Without the header, the browser remembers a preflight for 5 seconds. Chromium accepts at most 2 hours and Firefox at most 24 hours, whatever you send. The entry belongs to one URL, so `/orders/1` and `/orders/2` each need their own preflight.

**The simplest solution is no CORS.** Serve the page and the API from one origin, with a [[reverse-proxy]] that sends `/api` to the backend. There is no preflight, no list, and nothing to misconfigure.

## Check yourself
? What is an origin?
! Scheme, host and port together. `https://a.example` and `https://a.example:8443` are different origins. The path does not matter.

? Who enforces CORS?
! The browser. The server only sends headers. A program such as curl ignores them, so CORS does not protect an API from other programs.

? A request fails with a CORS error. Can it have changed data on the server?
! Yes, if it was a simple request, such as a POST with a form content type. The server ran it, and the browser only hid the answer. If the preflight was refused, the real request was never sent.

? The frontend works on your machine. In production, one of two partner sites sees CORS errors about every second time. What do you check?
! Whether a CDN or proxy caches the answer. It stores `Access-Control-Allow-Origin` for one partner and gives it to the other. Add `Vary: Origin`, or use `*` if the data is public and needs no cookies.
