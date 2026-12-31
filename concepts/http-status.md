short: A three-digit number at the start of every HTTP response. It tells programs whether the request worked, who must act if it did not, and whether it makes sense to try again.
lessons: http-https/0, http-https/21, api-design/1, http-https/13
---
## In plain words
You send a parcel, and the tracking page shows one of a few stamps: "delivered", "moved to a new address", "wrong address on the label", "our van broke down". You do not need the full story to know what to do next. A wrong label is your job. A broken van is their job, and tomorrow it may work.

An HTTP **status code** is this stamp. It is a number of three digits in the first line of each response. The first digit gives the class: who must act now. The other two digits give the detail.

## Why it exists
The body of a response is made for one application. A shop returns JSON, a photo server returns an image. The programs between client and server cannot understand all of these formats: the browser, a cache, a [[load-balancer]], a retry library, a dashboard. But each of them must decide something. May I store this? Should I repeat it? Do I count it as a failure?

The status code gives all of them the same short answer without looking at the body. This works only if the code is honest. An API that sends `200` with `{"error": "no balance"}` tells every tool in the chain that all is well.

## How it works
The server puts the code in the status line of the answer to an [[http-request]], for example `HTTP/1.1 404 Not Found`. In HTTP/2 and HTTP/3 it is the field `:status`, and the words are gone. Programs read only the number.

```graph
node Response 0 1.5 user
node 2xx worked 1 0 store
node 3xx look elsewhere 1 1
node 4xx you fix it 1 2
node 5xx server failed 1 3
node Use the body 2 0
node Follow or use cache 2 1
node Do not just repeat 2 2
node Repeat if it is safe 2 3
Response -> 2xx worked
Response -> 3xx look elsewhere
Response -> 4xx you fix it
Response -> 5xx server failed
2xx worked -> Use the body
3xx look elsewhere -> Follow or use cache
4xx you fix it -> Do not just repeat
5xx server failed -> Repeat if it is safe
```

There is also 1xx for messages before the real answer, such as `103 Early Hints`.

### The codes that you really use
| Code | Says | Detail that people forget |
|---|---|---|
| 201 | Created | `Location` names the new resource |
| 202 | Accepted, not finished | Tell the client where to ask for the result |
| 204 | Worked, no body | Do not try to parse JSON |
| 301, 302 | Moved: 301 for good, 302 for now | Clients may change POST to GET |
| 308, 307 | The strict pair: 308 for good, 307 for now | The method and body stay the same |
| 304 | Your copy is still good | Part of [[http-cache]] |
| 400, 422 | Cannot read it, or the values are wrong | Say which field |
| 401 | Not logged in | Must contain `WWW-Authenticate` |
| 403 | Logged in, but not allowed | A new login does not help |
| 404, 410 | Not found, gone for good | 404 may also hide that something exists |
| 409, 412 | Conflict, condition failed | Read the new state first |
| 429 | Too many requests | Send `Retry-After` |

### The four 5xx codes
A 500 comes from the application: it had an error that nobody handled. The other three often come from a proxy in front of it.

- **502 Bad Gateway**: the next server gave no valid answer. It refused the connection, or closed it too early.
- **503 Service Unavailable**: not now. No healthy server, or overload.
- **504 Gateway Timeout**: the next server did not answer in time. It may still be working.

## Worked example
A client sends `POST /orders`. The proxy waits at most 60 seconds, and the database is slow today.

| Second | Client | Proxy | Application |
|---|---|---|---|
| 0 | sends the order | passes it on | starts |
| 60 | receives **504** | gives up | still working |
| 63 | | | saves order 1 |
| 65 | sends the order again | passes it on | starts again |
| 66 | receives **201** | | saves order 2 |

The client saw one failure and one success. The database has two orders. The 504 did not mean "it was not done". It meant "I do not know". With an [[idempotency|idempotency key]] the application recognises the second request at second 65 and returns order 1.

Now the same codes as numbers. Of 10,000 requests, 9,700 end with 2xx, 240 with 4xx and 60 with 5xx. The server error rate is 60 / 10,000 = 0.6%. The 240 are mostly mistakes of clients, so they belong on another graph. If the app sent `200` for its 60 failures, the graph would show 0%.

## In code
A client that decides from the method and the code. The answers come from a list and the clock is only a number, so this is a simulation without a network. It makes at most three attempts. It never repeats a 501, because that means "this server does not support the method". The program knows only GET, PUT and POST. A real one must treat PATCH as carefully as POST.

```python
def decide(method, has_key, status):
    if status < 400:
        return "done"
    # An unknown code counts as the x00 of its class: 599 is handled like 500
    temporary = status == 429 or (status >= 500 and status != 501)
    if not temporary:
        return "fix the request"
    # 429 means "not processed". After a 5xx the work may be done already.
    if status != 429 and method == "POST" and not has_key:
        return "result unknown, look before you repeat"
    return "retry"

def call(name, method, has_key, replies):
    print(name + ":")
    clock = 0
    for attempt, (status, retry_after) in enumerate(replies, 1):
        action = decide(method, has_key, status)
        if action == "retry" and attempt == 3:
            action = "give up"
        if action != "retry":
            print(f"  {clock} s: {status}, {action}")
            return
        wait = retry_after or 2 ** (attempt - 1)     # the server knows better than we do
        print(f"  {clock} s: {status}, wait {wait} s")
        clock += wait

call("GET", "GET", False, [(503, 7), (599, 0), (200, 0)])
call("POST without key", "POST", False, [(504, 0), (201, 0)])
call("POST with key", "POST", True, [(504, 0), (201, 0)])
call("POST, too fast", "POST", False, [(429, 5), (201, 0)])
call("POST, bad field", "POST", True, [(422, 0), (201, 0)])
call("PUT", "PUT", False, [(502, 0), (502, 0), (502, 0)])
```

```java
public class Main {
    record Reply(int status, int retryAfter) { }

    static String decide(String method, boolean hasKey, int status) {
        if (status < 400) return "done";
        // An unknown code counts as the x00 of its class: 599 is handled like 500
        boolean temporary = status == 429 || (status >= 500 && status != 501);
        if (!temporary) return "fix the request";
        // 429 means "not processed". After a 5xx the work may be done already.
        if (status != 429 && method.equals("POST") && !hasKey)
            return "result unknown, look before you repeat";
        return "retry";
    }

    static void call(String name, String method, boolean hasKey, Reply... replies) {
        System.out.println(name + ":");
        int clock = 0, attempt = 0;
        for (Reply r : replies) {
            attempt++;
            String action = decide(method, hasKey, r.status);
            if (action.equals("retry") && attempt == 3) action = "give up";
            if (!action.equals("retry")) {
                System.out.printf("  %d s: %d, %s%n", clock, r.status, action);
                return;
            }
            // the server knows better than we do
            int wait = r.retryAfter > 0 ? r.retryAfter : 1 << (attempt - 1);
            System.out.printf("  %d s: %d, wait %d s%n", clock, r.status, wait);
            clock += wait;
        }
    }
    static Reply r(int status, int retryAfter) { return new Reply(status, retryAfter); }

    public static void main(String[] args) {
        call("GET", "GET", false, r(503, 7), r(599, 0), r(200, 0));
        call("POST without key", "POST", false, r(504, 0), r(201, 0));
        call("POST with key", "POST", true, r(504, 0), r(201, 0));
        call("POST, too fast", "POST", false, r(429, 5), r(201, 0));
        call("POST, bad field", "POST", true, r(422, 0), r(201, 0));
        call("PUT", "PUT", false, r(502, 0), r(502, 0), r(502, 0));
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <vector>

struct Reply { int status, retry_after; };

std::string decide(const std::string& method, bool has_key, int status) {
    if (status < 400) return "done";
    // An unknown code counts as the x00 of its class: 599 is handled like 500
    bool temporary = status == 429 || (status >= 500 && status != 501);
    if (!temporary) return "fix the request";
    // 429 means "not processed". After a 5xx the work may be done already.
    if (status != 429 && method == "POST" && !has_key)
        return "result unknown, look before you repeat";
    return "retry";
}

void call(const std::string& name, const std::string& method, bool has_key,
          const std::vector<Reply>& replies) {
    std::cout << name << ":\n";
    int clock = 0, attempt = 0;
    for (auto [status, retry_after] : replies) {
        ++attempt;
        std::string action = decide(method, has_key, status);
        if (action == "retry" && attempt == 3) action = "give up";
        std::cout << "  " << clock << " s: " << status << ", ";
        if (action != "retry") {
            std::cout << action << "\n";
            return;
        }
        // the server knows better than we do
        int wait = retry_after ? retry_after : 1 << (attempt - 1);
        std::cout << "wait " << wait << " s\n";
        clock += wait;
    }
}

int main() {
    call("GET", "GET", false, {{503, 7}, {599, 0}, {200, 0}});
    call("POST without key", "POST", false, {{504, 0}, {201, 0}});
    call("POST with key", "POST", true, {{504, 0}, {201, 0}});
    call("POST, too fast", "POST", false, {{429, 5}, {201, 0}});
    call("POST, bad field", "POST", true, {{422, 0}, {201, 0}});
    call("PUT", "PUT", false, {{502, 0}, {502, 0}, {502, 0}});
}
```

```go
package main

import (
	"fmt"
	"net/http"
)

type reply struct{ status, retryAfter int }

func decide(method string, hasKey bool, status int) string {
	if status < 400 {
		return "done"
	}
	// An unknown code counts as the x00 of its class: 599 is handled like 500
	limited := status == http.StatusTooManyRequests
	if !limited && (status < 500 || status == http.StatusNotImplemented) {
		return "fix the request"
	}
	// 429 means "not processed". After a 5xx the work may be done already.
	if !limited && method == "POST" && !hasKey {
		return "result unknown, look before you repeat"
	}
	return "retry"
}

func call(name, method string, hasKey bool, replies ...reply) {
	fmt.Println(name + ":")
	clock := 0
	for i, r := range replies {
		action := decide(method, hasKey, r.status)
		if action == "retry" && i == 2 {
			action = "give up"
		}
		if action != "retry" {
			fmt.Printf("  %d s: %d, %s\n", clock, r.status, action)
			return
		}
		wait := r.retryAfter // the server knows better than we do
		if wait == 0 {
			wait = 1 << i
		}
		fmt.Printf("  %d s: %d, wait %d s\n", clock, r.status, wait)
		clock += wait
	}
}

func main() {
	call("GET", "GET", false, reply{503, 7}, reply{599, 0}, reply{200, 0})
	call("POST without key", "POST", false, reply{504, 0}, reply{201, 0})
	call("POST with key", "POST", true, reply{504, 0}, reply{201, 0})
	call("POST, too fast", "POST", false, reply{429, 5}, reply{201, 0})
	call("POST, bad field", "POST", true, reply{422, 0}, reply{201, 0})
	call("PUT", "PUT", false, reply{502, 0}, reply{502, 0}, reply{502, 0})
}
```

```js
function decide(method, hasKey, status) {
  if (status < 400) return 'done';
  // An unknown code counts as the x00 of its class: 599 is handled like 500
  const temporary = status === 429 || (status >= 500 && status !== 501);
  if (!temporary) return 'fix the request';
  // 429 means "not processed". After a 5xx the work may be done already.
  if (status !== 429 && method === 'POST' && !hasKey) {
    return 'result unknown, look before you repeat';
  }
  return 'retry';
}

function call(name, method, hasKey, replies) {
  console.log(name + ':');
  let clock = 0;
  for (const [i, [status, retryAfter]] of replies.entries()) {
    let action = decide(method, hasKey, status);
    if (action === 'retry' && i === 2) action = 'give up';
    if (action !== 'retry') return console.log(`  ${clock} s: ${status}, ${action}`);
    const wait = retryAfter || 2 ** i;              // the server knows better than we do
    console.log(`  ${clock} s: ${status}, wait ${wait} s`);
    clock += wait;
  }
}

call('GET', 'GET', false, [[503, 7], [599, 0], [200, 0]]);
call('POST without key', 'POST', false, [[504, 0], [201, 0]]);
call('POST with key', 'POST', true, [[504, 0], [201, 0]]);
call('POST, too fast', 'POST', false, [[429, 5], [201, 0]]);
call('POST, bad field', 'POST', true, [[422, 0], [201, 0]]);
call('PUT', 'PUT', false, [[502, 0], [502, 0], [502, 0]]);
```

```output
GET:
  0 s: 503, wait 7 s
  7 s: 599, wait 2 s
  9 s: 200, done
POST without key:
  0 s: 504, result unknown, look before you repeat
POST with key:
  0 s: 504, wait 1 s
  1 s: 201, done
POST, too fast:
  0 s: 429, wait 5 s
  5 s: 201, done
POST, bad field:
  0 s: 422, fix the request
PUT:
  0 s: 502, wait 1 s
  1 s: 502, wait 2 s
  3 s: 502, give up
```

**What differs between the languages.** The rules are the same, but the HTTP clients are not. In JavaScript `fetch` does not throw on 404 or 500, so check `response.ok`. Go returns no error for them either. Python's `urllib.request` raises `HTTPError`. Java's `HttpClient` returns a normal response. Real clients also add a random part to the wait, see [[retry-backoff]].

## What goes wrong
- **200 for errors.** Dashboards stay green, caches store the error, and clients continue with bad data. Send 4xx or 5xx, and put the details in the body.
- **500 for bad input.** An unhandled exception for a missing field alarms the team at night, and clients repeat a request that can never work. Validate first and send 400 or 422.
- **Retries on every 4xx.** A 422 stays a 422. Only a few codes are temporary, such as 429 and 408 (the program leaves out 408).
- **A permanent redirect by mistake.** Browsers may store a 301 for a long time, so users still go to the wrong place after your fix. Test with 302 first.
- **401 and 403 mixed up.** The app sends the user to the login page for a missing right. The user logs in, gets the same error, and is in a loop.

## One level deeper
**Find out who made the code.** With a CDN, a balancer and Nginx in a row, any of them can create a 502. The duration helps. A 502 after 1 ms is often a refused connection. A 504 after exactly 60 s points to a setting: `proxy_read_timeout` in Nginx is 60 s by default. In the Nginx log, `$upstream_status` shows what the next server said, next to the code that Nginx sent.

**Some codes are private.** Nginx writes `499` in its log when the client closed the connection before the answer. No client ever receives it. A wave of 499 usually means that clients lose patience, so your server is too slow.

**Unknown codes are allowed.** RFC 9110 says that a client must treat a code that it does not know as the x00 code of its class. So a new code breaks nobody, if clients check ranges and do not compare with one fixed list.

**The code is sent first.** When a server streams a long answer, `200` leaves before the work is finished. If the database fails in the middle, the code cannot change. The server can only break the connection or stream, or report the error inside the data. [[grpc|gRPC]] therefore sends its own status at the end, in trailers.

## Check yourself
? What does the first digit tell you?
! The class: 2 worked, 3 needs another step such as a redirect, 4 is a problem in the request, 5 is a failure of the server. 1 is only a message before the real answer.

? What is the difference between 401 and 403?
! 401 means that the server does not know who you are, so log in. 403 means that it knows you and says no. A new login does not change a 403.

? A POST ends with 504. May the client send it again?
! Not blindly. The proxy stopped waiting, but the application may have finished the work. Repeat it only with an idempotency key, or ask first whether the order exists.

? During each deployment you see a few 502 errors that take 1 to 3 ms. What do you suspect?
! The proxy sends requests to a process that has stopped already, so the connection is refused or closed. Take the server out of the balancer first, let it finish its open requests, and stop it then. This is [[graceful-shutdown]].
