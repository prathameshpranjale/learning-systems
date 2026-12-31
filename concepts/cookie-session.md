short: A cookie is a small text that the browser stores and sends back with each request. A session is the server's memory behind it. Together they let HTTP remember who you are.
lessons: http-https/7, http-https/4
---
## In plain words
At a theatre you hand in your coat and get a token with a number. The token is worthless by itself. The coat hangs behind the counter, and the number tells the staff which one is yours. Whoever holds the token gets the coat, so you keep it safe.

A **cookie** is the token: a short text that the server gives to the browser, and that the browser sends back with every later request to that site. A **session** is the coat: a record on the server, found by the random number in the cookie, which says who is logged in.

## Why it exists
HTTP is [[stateless]]. Each [[http-request]] stands alone, and the server does not know that two of them come from the same person. A TCP connection does not help: browsers open several, close them, and proxies share them between users.

Without cookies there are two poor choices. You can send the password with every request, so that it is exposed all the time. Or you can put an ID into every link, such as `/cart?sid=8f3`. Many sites did this around the year 2000. The ID then appeared in logs, in bookmarks, and in links that users sent to friends, who were suddenly logged in as somebody else.

A cookie travels in a header, and the browser attaches it by itself.

## How it works
```seq
Browser -> Server: POST /login, name + password
Server -> Session store: save new ID, user 42, expiry
Server --> Browser: Set-Cookie: sid=<random>
Browser -> Server: GET /orders, Cookie: sid=<random>
Server -> Session store: who is this ID?
Session store --> Server: user 42
Server --> Browser: 200, the orders of user 42
```

1. The server checks the password and creates a long random ID.
2. It saves a record under this ID, usually in Redis or in a database table, so that every server can read it.
3. The header `Set-Cookie` gives the ID to the browser.
4. For each later request, the browser looks into its cookie jar and adds all cookies that fit the address.
5. Logout deletes the record on the server and the cookie in the browser. A copy of the ID is then only a meaningless text.

### The attributes decide where the cookie goes
A good session cookie looks like this:

```http
Set-Cookie: __Host-sid=Jx3v...; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800
```

| Attribute | Effect |
|---|---|
| `Secure` | Is sent only over HTTPS |
| `HttpOnly` | JavaScript cannot read it, which limits the damage of XSS |
| `SameSite=Lax` | Is not sent with POST requests that start on another site, which stops most [[csrf]] |
| `Max-Age` | Seconds to live. Without it, the cookie ends with the browser session |
| `Domain` | Sends it to all subdomains too. Without it, only the exact host gets it |

The prefix `__Host-` is a promise that the browser checks: `Secure` is set, `Path` is `/`, and there is no `Domain`.

## Worked example
The browser holds four cookies, all set by `https://shop.example`:

| Cookie | Attributes |
|---|---|
| `sid` | `Secure; HttpOnly; SameSite=Lax` |
| `lang` | `Domain=shop.example` |
| `adm` | `Path=/admin; Secure` |
| `pay` | `Secure; SameSite=Strict` |

Which ones does it send? Assume that `lang` and `adm` have `SameSite=Lax`.

| Request | Sent | Why |
|---|---|---|
| The page itself loads `https://shop.example/cart` | `sid`, `lang`, `pay` | The path does not start with `/admin` |
| The page loads `https://img.shop.example/a.png` | `lang` | Only `lang` has a `Domain` |
| The user types `http://shop.example/` | `lang` | The three others are `Secure` |
| The user clicks a link on `news.example` to the shop | `sid`, `lang` | Lax allows a click, Strict does not |
| `news.example` sends a hidden form with POST | none | Lax and Strict both stop it |

The fourth line explains a common surprise. With `Strict` on the session cookie, a user who comes from a link in a web mail looks logged out on the first page.

## In code
A simulation of the server side with a clock that we set by hand. A session dies after 30 minutes without use. The IDs are a simple counter, so that the output is always the same. Real IDs must come from a secure random source.

```python
IDLE = 30                                   # minutes without use

class Sessions:
    def __init__(self):
        self.data, self.count = {}, 0       # id -> [user, last use]

    def create(self, user, now):
        self.count += 1                     # real code: secrets.token_urlsafe(32)
        sid = f"s{self.count}"
        self.data[sid] = [user, now]
        return sid

    def login(self, old_sid, user, now):
        self.data.pop(old_sid, None)        # never keep an ID from before the login
        return self.create(user, now)

    def who(self, sid, now):
        s = self.data.get(sid)
        if s is None:
            return "unknown ID"
        if now - s[1] > IDLE:
            del self.data[sid]              # the server decides, not the cookie's Max-Age
            return "expired"
        s[1] = now                          # each use extends the life
        return s[0]

    def logout(self, sid):
        self.data.pop(sid, None)

s = Sessions()
before = s.create("guest", 0)
print("t=0 visitor:", before, s.who(before, 0))
sid = s.login(before, "asha", 1)
print("t=1 login gives", sid)
print("t=2 attacker with", before + ":", s.who(before, 2))
print("t=20 owner:", s.who(sid, 20))
print("t=51 owner:", s.who(sid, 51))
sid = s.login(sid, "asha", 52)
s.logout(sid)
print("t=53 copy of", sid, "after logout:", s.who(sid, 53))
```

```java
import java.util.*;

public class Main {
    static final int IDLE = 30;                         // minutes without use

    static class Session {
        final String user; int lastUse;
        Session(String user, int now) { this.user = user; this.lastUse = now; }
    }

    static final Map<String, Session> data = new HashMap<>();
    static int count = 0;

    static String create(String user, int now) {
        String sid = "s" + ++count;                     // real code: 32 bytes of SecureRandom
        data.put(sid, new Session(user, now));
        return sid;
    }

    static String login(String oldSid, String user, int now) {
        data.remove(oldSid);                            // never keep an ID from before the login
        return create(user, now);
    }

    static String who(String sid, int now) {
        Session s = data.get(sid);
        if (s == null) return "unknown ID";
        if (now - s.lastUse > IDLE) {
            data.remove(sid);                           // the server decides, not Max-Age
            return "expired";
        }
        s.lastUse = now;                                // each use extends the life
        return s.user;
    }

    public static void main(String[] args) {
        String before = create("guest", 0);
        System.out.println("t=0 visitor: " + before + " " + who(before, 0));
        String sid = login(before, "asha", 1);
        System.out.println("t=1 login gives " + sid);
        System.out.println("t=2 attacker with " + before + ": " + who(before, 2));
        System.out.println("t=20 owner: " + who(sid, 20));
        System.out.println("t=51 owner: " + who(sid, 51));
        sid = login(sid, "asha", 52);
        data.remove(sid);                               // logout
        System.out.println("t=53 copy of " + sid + " after logout: " + who(sid, 53));
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <unordered_map>
using std::string;

class Sessions {
    static constexpr int idle = 30;                     // minutes without use
    struct Session { string user; int last_use; };
    std::unordered_map<string, Session> data;
    int count = 0;
public:
    string create(const string& user, int now) {
        string sid = "s" + std::to_string(++count);     // real code: the OS random source
        data[sid] = {user, now};
        return sid;
    }
    string login(const string& old_sid, const string& user, int now) {
        data.erase(old_sid);                            // never keep an ID from before the login
        return create(user, now);
    }
    string who(const string& sid, int now) {
        auto it = data.find(sid);
        if (it == data.end()) return "unknown ID";
        if (now - it->second.last_use > idle) {
            data.erase(it);                             // the server decides, not Max-Age
            return "expired";
        }
        it->second.last_use = now;                      // each use extends the life
        return it->second.user;
    }
    void logout(const string& sid) { data.erase(sid); }
};

int main() {
    Sessions s;
    const string before = s.create("guest", 0);
    std::cout << "t=0 visitor: " << before << " " << s.who(before, 0) << "\n";
    string sid = s.login(before, "asha", 1);
    std::cout << "t=1 login gives " << sid << "\n";
    std::cout << "t=2 attacker with " << before << ": " << s.who(before, 2) << "\n";
    std::cout << "t=20 owner: " << s.who(sid, 20) << "\n";
    std::cout << "t=51 owner: " << s.who(sid, 51) << "\n";
    sid = s.login(sid, "asha", 52);
    s.logout(sid);
    std::cout << "t=53 copy of " << sid << " after logout: " << s.who(sid, 53) << "\n";
}
```

```go
package main

import "fmt"

const idle = 30 // minutes without use

type session struct {
	user    string
	lastUse int
}

var data = map[string]*session{}
var count int

func create(user string, now int) string {
	count++ // real code: rand.Text() from crypto/rand
	sid := fmt.Sprint("s", count)
	data[sid] = &session{user, now}
	return sid
}

func login(oldSid, user string, now int) string {
	delete(data, oldSid) // never keep an ID from before the login
	return create(user, now)
}

func who(sid string, now int) string {
	s, ok := data[sid]
	if !ok {
		return "unknown ID"
	}
	if now-s.lastUse > idle {
		delete(data, sid) // the server decides, not the cookie's Max-Age
		return "expired"
	}
	s.lastUse = now // each use extends the life
	return s.user
}

func main() {
	before := create("guest", 0)
	fmt.Println("t=0 visitor:", before, who(before, 0))
	sid := login(before, "asha", 1)
	fmt.Println("t=1 login gives", sid)
	fmt.Println("t=2 attacker with", before+":", who(before, 2))
	fmt.Println("t=20 owner:", who(sid, 20))
	fmt.Println("t=51 owner:", who(sid, 51))
	sid = login(sid, "asha", 52)
	delete(data, sid) // logout
	fmt.Println("t=53 copy of", sid, "after logout:", who(sid, 53))
}
```

```js
const IDLE = 30;                                // minutes without use

class Sessions {
  data = new Map();
  count = 0;

  create(user, now) {
    const sid = `s${++this.count}`;             // real code: crypto.randomBytes(32)
    this.data.set(sid, { user, lastUse: now });
    return sid;
  }
  login(oldSid, user, now) {
    this.data.delete(oldSid);                   // never keep an ID from before the login
    return this.create(user, now);
  }
  who(sid, now) {
    const s = this.data.get(sid);
    if (!s) return 'unknown ID';
    if (now - s.lastUse > IDLE) {
      this.data.delete(sid);                    // the server decides, not the cookie's Max-Age
      return 'expired';
    }
    s.lastUse = now;                            // each use extends the life
    return s.user;
  }
  logout(sid) { this.data.delete(sid); }
}

const s = new Sessions();
const before = s.create('guest', 0);
console.log('t=0 visitor:', before, s.who(before, 0));
let sid = s.login(before, 'asha', 1);
console.log('t=1 login gives', sid);
console.log(`t=2 attacker with ${before}:`, s.who(before, 2));
console.log('t=20 owner:', s.who(sid, 20));
console.log('t=51 owner:', s.who(sid, 51));
sid = s.login(sid, 'asha', 52);
s.logout(sid);
console.log(`t=53 copy of ${sid} after logout:`, s.who(sid, 53));
```

```output
t=0 visitor: s1 guest
t=1 login gives s2
t=2 attacker with s1: unknown ID
t=20 owner: asha
t=51 owner: expired
t=53 copy of s3 after logout: unknown ID
```

**What differs between the languages.** The random source is the part to remember: `secrets` in Python (not `random`), `SecureRandom` in Java (not `Random`), `crypto/rand` in Go (not `math/rand`), `crypto.randomBytes` in Node (not `Math.random`). Standard C++ has no source that is guaranteed to be secure, so use the operating system or a library. A server with several threads also needs a lock around the map, except in Node.

## What goes wrong
- **Session fixation.** The attacker gets a valid ID first and makes the victim use it. If the login keeps the ID, the attacker is logged in too. Create a new ID at every login, as the line `t=2` shows.
- **Logout only deletes the cookie.** A stolen copy still works. Delete the record on the server.
- **Sessions live in the memory of one server.** Behind a [[load-balancer]], users are logged out at random and after each deployment. Use a shared store.
- **The cookie has `Domain=shop.example`.** Now every subdomain receives the session ID, also the forgotten blog on an old server. Leave `Domain` out.
- **Data inside the cookie is trusted.** `role=admin` in a cookie can be edited by the user. Keep it on the server, or sign it.

## One level deeper
**Session or token?** A [[jwt]] puts the user data itself into a signed text, so no store is needed. The price is logout: a signed token stays valid until it expires. Many systems combine both: a token that lives for some minutes, and a long-lived record on the server that can be deleted.

**Is the lookup slow?** Usually not. Redis answers in well under a millisecond inside one data centre. To save writes, do not update the "last use" on every request, but at most once per minute.

**Two time limits.** The idle limit ends unused sessions. An absolute limit, for example 12 hours, also ends a stolen session that the thief keeps busy.

**Store a hash.** The session ID works like a password. If the table holds only its SHA-256 hash, a leaked backup gives no usable IDs. A fast hash is fine here, because a random ID of 128 bits cannot be guessed.

**Limits in the browser.** A cookie holds about 4 KB. All matching cookies travel with every request, also with images, so 3 KB of cookies on 100 requests are 300 KB of upload before compression. Chrome also cuts every lifetime to 400 days.

**The weak point of the design.** Cookies do not know the port, and an old subdomain can set a cookie for the whole domain. The server sees only name and value, not who set it. The `__Host-` prefix closes the subdomain gap, because the browser accepts such a cookie only from the exact host. Two programs on different ports of one host still share their cookies.

## Check yourself
? What is in the cookie, and what is on the server?
! The cookie holds only a long random ID. The server holds the record: user, creation time, last use. Whoever has the ID has the session, so it must be protected like a password.

? Which attribute protects against what: `Secure`, `HttpOnly`, `SameSite`?
! `Secure` stops the cookie from travelling over plain HTTP. `HttpOnly` stops scripts from reading it. `SameSite` stops it from travelling with most requests that another site starts.

? Why must the ID change at login?
! Somebody else may know the old one, for example because he planted it. If the same ID becomes a logged-in session, that person is logged in as well.

? After a move from one server to three, users say "I am logged out on every second click". What is the cause?
! Each server keeps sessions in its own memory, and the balancer sends the requests to different servers. Put the sessions into a shared store such as Redis. Sticky sessions hide the problem, but a restart still logs users out.
