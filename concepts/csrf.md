short: In CSRF, a foreign site makes your browser send a request to a site where you are logged in. The cookie goes along, so the server must check where the request really came from.
lessons: http-https/10, http-https/4, http-https/7
---
## In plain words
An office accepts every order form that carries the company stamp. The stamp lies on your desk, and your assistant puts it on every letter to that office without asking. One day a stranger leaves a completed form in your tray. Your assistant stamps it and sends it. The stamp is real, but the wish was not yours.

The browser is the assistant, and the cookie is the stamp. **Cross-site request forgery (CSRF)** means that another website causes a request to a site where the user is logged in. The browser adds the user's cookie, and the server takes the request for a real one.

## Why it exists
A [[cookie-session|session cookie]] answers the question "whose browser is this?" It does not answer "did this person want this action?" For many years browsers attached cookies to every request for a site, no matter which page had started it.

The web allows a page to send a form to any address. That is useful for search boxes and payment pages, and it is older than JavaScript. So an attacker needs no bug in your code that lets him in, and he never sees the cookie. This hidden form is enough:

```html
<form action="https://bank.example/transfer" method="post">
  <input name="to" value="attacker"><input name="amount" value="900">
</form>
<script>document.forms[0].submit()</script>
```

The same-origin policy does not help. It hides the answer from the foreign page, but the attacker does not need the answer. The money has moved.

## How it works
```seq
User -> bank.example: login
bank.example --> User: Set-Cookie: sid=...
User -> evil.example: opens a page
evil.example --> User: hidden form, aimed at the bank
User -> bank.example: POST /transfer + the cookie
note: The cookie is valid. Without another check, the bank pays
```

Three conditions must be true together: the action changes something, the browser sends the login by itself, and the attacker can guess all parameters. Defence 1 removes the second condition, and defence 2 removes the third. Defence 3 leaves all three as they are, but the server recognises the foreign request and refuses it.

### Defence 1: the cookie stays at home
The cookie attribute `SameSite` tells the browser when to leave the cookie out:

| Value | Another site sends a POST | The user clicks a link on another site |
|---|---|---|
| `Strict` | No cookie | No cookie |
| `Lax` | No cookie | Cookie is sent |
| `None` | Cookie is sent | Cookie is sent |

### Defence 2: a secret that the attacker cannot know
The server puts a random **CSRF token** into each of its own forms and compares it when the form comes back. The foreign page can send a form, but it cannot read your page, so it does not know the token.

### Defence 3: ask the browser who started it
Modern browsers add the header `Sec-Fetch-Site` with the value `same-origin`, `same-site`, `cross-site` or `none`. A script cannot change it. For a POST, the server accepts only `same-origin`, and also `none`, which means that the user started it himself. The header is missing in old browsers and on plain HTTP. Then compare the `Origin` header with your own host.

## Worked example
Asha is logged in at `bank.example`. The cookie has `SameSite=Lax`, and there is no other protection. Which requests carry the cookie?

| Started by | Request | Cookie? | Damage? |
|---|---|---|---|
| The bank's own form | POST `/transfer` | Yes | No, she wants it |
| Hidden form on `evil.example` | POST `/transfer` | No | No, the bank answers "please log in" |
| Image on `evil.example` | GET `/transfer?to=x` | No | No, an image does not open a page |
| Link on `evil.example` | GET `/transfer?to=x` | **Yes** | **Yes**, if the bank accepts GET here |
| Form on `old-blog.bank.example` | POST `/transfer` | **Yes** | **Yes**, it is the same site |

The last two rows are the gaps in `SameSite=Lax`. The first gap is your own mistake: a GET must never change data. The second one is a surprise for many people. A **site** is the scheme plus the registered domain, so all HTTPS subdomains belong to it. If a stranger controls one of them, `SameSite` does not stop him. A token does.

## In code
A simulation. The first function decides like a browser whether the cookie travels. Then two servers get the same requests: one checks only the cookie, the other one also checks a token for each POST.

```python
def site(host):                     # toy rule: last two labels. Browsers use a public list
    return ".".join(host.split(".")[-2:])

def cookie_sent(same_site, from_host, to_host, method, top_level):
    if site(from_host) == site(to_host) or same_site == "None":
        return True
    # Lax: only when the user moves to the page, and only with a safe method
    return same_site == "Lax" and top_level and method == "GET"

TOKEN = "t-4711"                    # real code: random, one for each session

def careless(cookie, method, token):
    return "PAID" if cookie else "login page"

def careful(cookie, method, token):
    if not cookie:
        return "login page"
    if method != "POST":
        return "nothing changed"    # GET only shows the form
    return "PAID" if token == TOKEN else "403"

BANK = "bank.example"
for name, same_site, host, method, token in [
        ("own form", "Lax", BANK, "POST", TOKEN),
        ("evil form, None", "None", "evil.example", "POST", ""),
        ("evil form, Lax", "Lax", "evil.example", "POST", ""),
        ("evil link, Lax", "Lax", "evil.example", "GET", ""),
        ("evil link, Strict", "Strict", "evil.example", "GET", ""),
        ("subdomain form, Lax", "Lax", "old." + BANK, "POST", "")]:
    cookie = cookie_sent(same_site, host, BANK, method, True)
    a, b = careless(cookie, method, token), careful(cookie, method, token)
    print(f"{name}: cookie {'yes' if cookie else 'no'}, careless {a}, careful {b}")
```

```java
import java.util.*;

public class Main {
    static final String BANK = "bank.example";
    static final String TOKEN = "t-4711";            // real code: random, one for each session

    record Request(String name, String sameSite, String from, String method, String token) {}

    static String site(String host) {   // toy rule: last two labels. Browsers use a public list
        String[] p = host.split("\\.");
        return p[p.length - 2] + "." + p[p.length - 1];
    }

    static boolean cookieSent(Request r, String to, boolean topLevel) {
        if (site(r.from).equals(site(to)) || r.sameSite.equals("None")) return true;
        // Lax: only when the user moves to the page, and only with a safe method
        return r.sameSite.equals("Lax") && topLevel && r.method.equals("GET");
    }

    static String careless(boolean cookie) { return cookie ? "PAID" : "login page"; }

    static String careful(boolean cookie, Request r) {
        if (!cookie) return "login page";
        if (!r.method.equals("POST")) return "nothing changed";  // GET only shows the form
        return r.token.equals(TOKEN) ? "PAID" : "403";
    }

    public static void main(String[] args) {
        for (Request r : List.of(
                new Request("own form", "Lax", BANK, "POST", TOKEN),
                new Request("evil form, None", "None", "evil.example", "POST", ""),
                new Request("evil form, Lax", "Lax", "evil.example", "POST", ""),
                new Request("evil link, Lax", "Lax", "evil.example", "GET", ""),
                new Request("evil link, Strict", "Strict", "evil.example", "GET", ""),
                new Request("subdomain form, Lax", "Lax", "old." + BANK, "POST", ""))) {
            boolean cookie = cookieSent(r, BANK, true);
            System.out.println(r.name + ": cookie " + (cookie ? "yes" : "no")
                + ", careless " + careless(cookie) + ", careful " + careful(cookie, r));
        }
    }
}
```

```cpp
#include <iostream>
#include <string>
using std::string;

const string BANK = "bank.example";
const string TOKEN = "t-4711";              // real code: random, one for each session

struct Request { string name, same_site, from, method, token; };

string site(const string& host) {   // toy rule: last two labels. Browsers use a public list
    const auto last = host.rfind('.');
    const auto dot = host.rfind('.', last - 1);
    return dot == string::npos ? host : host.substr(dot + 1);
}

bool cookie_sent(const Request& r, const string& to, bool top_level) {
    if (site(r.from) == site(to) || r.same_site == "None") return true;
    // Lax: only when the user moves to the page, and only with a safe method
    return r.same_site == "Lax" && top_level && r.method == "GET";
}

string careless(bool cookie) { return cookie ? "PAID" : "login page"; }

string careful(bool cookie, const Request& r) {
    if (!cookie) return "login page";
    if (r.method != "POST") return "nothing changed";   // GET only shows the form
    return r.token == TOKEN ? "PAID" : "403";
}

int main() {
    const Request requests[] = {
        {"own form", "Lax", BANK, "POST", TOKEN},
        {"evil form, None", "None", "evil.example", "POST", ""},
        {"evil form, Lax", "Lax", "evil.example", "POST", ""},
        {"evil link, Lax", "Lax", "evil.example", "GET", ""},
        {"evil link, Strict", "Strict", "evil.example", "GET", ""},
        {"subdomain form, Lax", "Lax", "old." + BANK, "POST", ""}};
    for (const auto& r : requests) {
        const bool cookie = cookie_sent(r, BANK, true);
        std::cout << r.name << ": cookie " << (cookie ? "yes" : "no") << ", careless "
                  << careless(cookie) << ", careful " << careful(cookie, r) << "\n";
    }
}
```

```go
package main

import (
	"fmt"
	"strings"
)

const bank, token = "bank.example", "t-4711" // real code: a random token for each session

type request struct{ name, sameSite, from, method, token string }

func site(host string) string { // toy rule: last two labels. Browsers use a public list
	p := strings.Split(host, ".")
	return strings.Join(p[len(p)-2:], ".")
}

func cookieSent(r request, to string, topLevel bool) bool {
	if site(r.from) == site(to) || r.sameSite == "None" {
		return true
	}
	// Lax: only when the user moves to the page, and only with a safe method
	return r.sameSite == "Lax" && topLevel && r.method == "GET"
}

func pick(ok bool, yes, no string) string {
	if ok {
		return yes
	}
	return no
}

func careful(cookie bool, r request) string {
	switch {
	case !cookie:
		return "login page"
	case r.method != "POST":
		return "nothing changed" // GET only shows the form
	}
	return pick(r.token == token, "PAID", "403")
}

func main() {
	for _, r := range []request{
		{"own form", "Lax", bank, "POST", token},
		{"evil form, None", "None", "evil.example", "POST", ""},
		{"evil form, Lax", "Lax", "evil.example", "POST", ""},
		{"evil link, Lax", "Lax", "evil.example", "GET", ""},
		{"evil link, Strict", "Strict", "evil.example", "GET", ""},
		{"subdomain form, Lax", "Lax", "old." + bank, "POST", ""},
	} {
		c := cookieSent(r, bank, true)
		fmt.Printf("%s: cookie %s, careless %s, careful %s\n",
			r.name, pick(c, "yes", "no"), pick(c, "PAID", "login page"), careful(c, r))
	}
}
```

```js
// toy rule: last two labels. Browsers use a public list
const site = host => host.split('.').slice(-2).join('.');

function cookieSent(sameSite, from, to, method, topLevel) {
  if (site(from) === site(to) || sameSite === 'None') return true;
  // Lax: only when the user moves to the page, and only with a safe method
  return sameSite === 'Lax' && topLevel && method === 'GET';
}

const TOKEN = 't-4711';                 // real code: random, one for each session

const careless = cookie => (cookie ? 'PAID' : 'login page');

function careful(cookie, method, token) {
  if (!cookie) return 'login page';
  if (method !== 'POST') return 'nothing changed';   // GET only shows the form
  return token === TOKEN ? 'PAID' : '403';
}

const BANK = 'bank.example';
for (const [name, sameSite, from, method, token] of [
  ['own form', 'Lax', BANK, 'POST', TOKEN],
  ['evil form, None', 'None', 'evil.example', 'POST', ''],
  ['evil form, Lax', 'Lax', 'evil.example', 'POST', ''],
  ['evil link, Lax', 'Lax', 'evil.example', 'GET', ''],
  ['evil link, Strict', 'Strict', 'evil.example', 'GET', ''],
  ['subdomain form, Lax', 'Lax', `old.${BANK}`, 'POST', ''],
]) {
  const cookie = cookieSent(sameSite, from, BANK, method, true);
  console.log(`${name}: cookie ${cookie ? 'yes' : 'no'}, ` +
    `careless ${careless(cookie)}, careful ${careful(cookie, method, token)}`);
}
```

```output
own form: cookie yes, careless PAID, careful PAID
evil form, None: cookie yes, careless PAID, careful 403
evil form, Lax: cookie no, careless login page, careful login page
evil link, Lax: cookie yes, careless PAID, careful nothing changed
evil link, Strict: cookie no, careless login page, careful login page
subdomain form, Lax: cookie yes, careless PAID, careful 403
```

**What differs between the languages.** The support around them differs. Go has `http.CrossOriginProtection` in the standard library since version 1.25. It uses `Sec-Fetch-Site` and `Origin`, so you need no token. Django in Python and Spring Security in Java check tokens by default. In Express for Node you must add a check yourself. Compare real tokens with a function that takes the same time for every input, such as `hmac.compare_digest` in Python.

## What goes wrong
- **A GET changes data.** `/logout`, `/delete?id=7` or a confirmation link. `Lax` sends the cookie when the user follows a link. Use POST for every change.
- **`SameSite` is not set at all.** Chrome and Edge then use Lax, but Firefox and Safari do not by default. And this automatic Lax is weaker: for two minutes after the cookie was set, it still travels with a form POST from another site. Write the attribute yourself.
- **The JSON API reads any body.** A form can send `text/plain` whose content looks like JSON. Refuse every content type except `application/json`. Then a foreign page needs a preflight, which [[cors]] refuses.
- **The check is switched off, because "the token is invalid".** The usual cause is a cached page with an old token, or a session that ended. Do not cache pages with tokens.
- **The login form has no protection.** The attacker logs the victim in to **his** account, and the victim then saves a credit card there. This is login CSRF.

## One level deeper
**Who is not affected?** An API that reads a token from the `Authorization: Bearer` header. The browser never adds this header by itself. The browser does repeat HTTP Basic logins and client certificates, so those are affected just like cookies.

**Token without storage.** With the *double submit* method, the server sends the token in a cookie and also expects it in a form field or a header. The foreign page cannot read the cookie, so it cannot fill the field. But a hostile subdomain can **set** a cookie and so knows both values. The stronger version binds the token to the session with an HMAC, a checksum that needs a secret key.

**The order of the walls.** A script inside your own page can read the token and send perfect requests from the correct origin. So [[xss]] defeats all three defences. CSRF protection is no replacement for escaping.

**Why not Strict for all?** Users who come from a link would look logged out. Some sites use two cookies: a Lax cookie to show the name, and a Strict cookie that is needed for changes.

A good answer in an interview: `SameSite=Lax` as a base, no changes by GET, and a token or a `Sec-Fetch-Site` check on the server.

## Check yourself
? Does the attacker see the cookie in a CSRF attack?
! No. He never reads it, and he never reads the answer. He only makes the victim's browser send a request, and the browser adds the cookie.

? Why does a CSRF token work, although the attacker can load the form page himself?
! He gets a token for his own session, not for the session of the victim. And the same-origin policy stops his page from reading the form in the victim's browser.

? Your API uses `fetch` with an `Authorization: Bearer` header. Do you need CSRF tokens?
! No, because the browser does not attach this header by itself. But if the same API also accepts the login from a cookie, you do need a defence.

? All cookies have `SameSite=Lax`. Still, accounts were changed by requests whose `Origin` was `https://promo.shop.example`. How is that possible?
! `promo.shop.example` and `www.shop.example` are the same site, so the cookie was sent. Someone controls the subdomain, for example through an old DNS record, or a page there has an XSS bug. Remove the subdomain, and check a token or the exact origin on the server.
