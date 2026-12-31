short: OAuth 2.0 gives an app a limited, temporary key to your data, without your password. OpenID Connect adds a signed answer to the question "who logged in".
lessons: api-design/8, http-https/17, api-design/15
---
## In plain words
At a hotel you show your passport once, at the reception desk. You get a key card. The card opens your room and the pool until Sunday, and nothing else. The door of the pool does not know your name, and the cleaning staff never see your passport.

**OAuth 2.0** is the desk and the card. It is a set of rules by which a user lets an app use a part of their data at another service. The app receives an **access token**: a string that opens some doors for a short time. **OpenID Connect** (OIDC) adds a second paper, the **ID token**, which tells the app who the guest is.

## Why it exists
Around 2006, a site that wanted to find your friends asked for the password of your mail account. It logged in as you and read the address book. This had three faults:

- The app could do **everything**, not only read the addresses.
- The app had to store the real password, so one break-in exposed many mail accounts.
- You could stop one app only by changing the password, and that stopped all the others too.

OAuth separates two acts. You prove who you are to the service that already knows you. The app gets a different, weaker secret that can be limited and taken back.

## How it works
Four roles take part: the **user**, the **client** (the app that wants access), the **authorization server** (it logs the user in and issues tokens) and the **resource server** (the API with the data).

There are two channels, and the design follows from them. The **front channel** goes through the browser by redirects. Addresses there can end up in the history and in logs. The **back channel** is a direct HTTPS [[http-request|request]] from the client to the server. Only a short-lived **code** goes through the front channel. Tokens go through the back channel.

```seq
Client -> Browser: redirect: scope, state, challenge
Browser -> Auth server: user logs in and agrees
Auth server --> Browser: redirect back: code, state
Browser -> Client: code, state
Client -> Auth server: POST /token: code, verifier
Auth server --> Client: access token, ID token
Client -> API: GET /photos, Bearer token
```

1. The client creates a random **verifier** and sends only its SHA-256 hash, the **challenge**. This is **PKCE** (Proof Key for Code Exchange).
2. The user logs in at the authorization server and agrees to the **scope**, for example `photos.read`.
3. The server remembers the challenge next to a new code, and sends the code to the registered address.
4. The client compares `state` with the value in its own [[cookie-session|session]]. This blocks [[csrf|CSRF]]: an attacker cannot push their own code into your login.
5. The client sends code and verifier. The server hashes the verifier and compares. Whoever caught the code does not have the verifier.

### Which token is for whom?
| Token | Reader | Says |
|---|---|---|
| Access token | The API | What the holder may do |
| ID token | The client | Who logged in, when, and for which client |
| Refresh token | The authorization server | "Give me a new access token" |

The ID token is always a [[jwt|JWT]], so the client can check it, normally with a public key.

## Worked example
A calendar app wants to read your calendar. All times are in seconds after your click.

| Time | Event | What a thief could take |
|---|---|---|
| 0 | Redirect with the challenge | A hash, useless |
| 20 | You agree. Code `c1` is issued, valid for 60 s | The code, useless without the verifier |
| 21 | Client sends `c1` and the verifier | Nothing, this is direct HTTPS |
| 21 | Access token, valid for 600 s, and refresh token | |
| 621 | The access token ends, the client uses the refresh token | |

Suppose a log file with the access token leaks at second 300. The thief can read your calendar for 621 - 300 = **321 seconds**. The thief cannot send mail or change the password. With the old way, the same leak gives the whole account, until you notice it.

How hard is the verifier to guess? 32 random bytes have 256 bits. Written in Base64url with 6 bits per character, that is 256 / 6 = 42.7, so 43 characters. This is the minimum length in the standard.

## In code
A small simulation of the authorization server, without a network. The verifier and the challenge are the example from the PKCE standard, RFC 7636. The codes are fixed here so that the output is always the same. Real ones are random. A real server also lets a code expire, and it checks that the same client and the same redirect address come back with it.

```python
import base64, hashlib

def challenge_of(verifier):
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()

class AuthServer:
    def __init__(self):
        self.redirects = {"print-app": "https://print.test/cb"}
        self.grants, self.tokens = {}, {}

    def authorize(self, client, redirect, challenge, user):
        if self.redirects.get(client) != redirect:      # the exact text, no patterns
            return "redirect refused"
        code = f"c{len(self.grants) + 1}"
        self.grants[code] = {"challenge": challenge, "user": user, "used": False, "token": ""}
        return code

    def token(self, code, verifier):
        g = self.grants.get(code)
        if g is None:
            return "invalid_grant"
        if g["used"] or challenge_of(verifier) != g["challenge"]:
            g["used"] = True                            # someone has a copy of the code:
            self.tokens.pop(g["token"], None)           # take its token back too
            return "invalid_grant"
        g["used"] = True
        g["token"] = "at-" + code
        self.tokens[g["token"]] = g["user"]
        return g["token"]

    def photos(self, token):
        return "photos of " + self.tokens[token] if token in self.tokens else "401"

server, verifier = AuthServer(), "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
ch, home = challenge_of(verifier), "https://print.test/cb"
print("challenge:", ch)
print("other address:", server.authorize("print-app", home + "/evil", ch, "asha"))
stolen = server.authorize("print-app", home, ch, "asha")
print("thief guesses:", server.token(stolen, "a-guess"))
code = server.authorize("print-app", home, ch, "asha")
token = server.token(code, verifier)
print("app:", token)
print("API:", server.photos(token))
print("same code again:", server.token(code, verifier))
print("API afterwards:", server.photos(token))
```

```java
import java.security.MessageDigest;
import java.util.*;

public class Main {
    static class Grant {
        final String challenge, user;
        String token = "";
        boolean used;
        Grant(String challenge, String user) { this.challenge = challenge; this.user = user; }
    }
    static final Map<String, String> redirects = Map.of("print-app", "https://print.test/cb");
    static final Map<String, Grant> grants = new HashMap<>();
    static final Map<String, String> tokens = new HashMap<>();

    static String challengeOf(String verifier) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes("US-ASCII"));
        return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
    }
    static String authorize(String client, String redirect, String challenge, String user) {
        if (!redirect.equals(redirects.get(client))) return "redirect refused"; // exact text
        String code = "c" + (grants.size() + 1);
        grants.put(code, new Grant(challenge, user));
        return code;
    }
    static String token(String code, String verifier) throws Exception {
        Grant g = grants.get(code);
        if (g == null) return "invalid_grant";
        boolean bad = g.used || !challengeOf(verifier).equals(g.challenge);
        g.used = true;
        if (bad) {                                     // someone has a copy of the code:
            tokens.remove(g.token);                    // take its token back too
            return "invalid_grant";
        }
        g.token = "at-" + code;
        tokens.put(g.token, g.user);
        return g.token;
    }
    static String photos(String token) {
        return tokens.containsKey(token) ? "photos of " + tokens.get(token) : "401";
    }

    public static void main(String[] args) throws Exception {
        String verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        String ch = challengeOf(verifier), home = "https://print.test/cb";
        System.out.println("challenge: " + ch);
        System.out.println("other address: " + authorize("print-app", home + "/evil", ch, "asha"));
        String stolen = authorize("print-app", home, ch, "asha");
        System.out.println("thief guesses: " + token(stolen, "a-guess"));
        String code = authorize("print-app", home, ch, "asha"), token = token(code, verifier);
        System.out.println("app: " + token);
        System.out.println("API: " + photos(token));
        System.out.println("same code again: " + token(code, verifier));
        System.out.println("API afterwards: " + photos(token));
    }
}
```

```cpp
#include <array>
#include <bit>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <map>
#include <string>
using std::string, std::rotr;
using u32 = std::uint32_t;

string sha256(string m) {            // the constants are fraction bits of roots of the first primes
    std::array<u32, 64> k{}, w{};
    std::array<u32, 8> h{};
    auto frac = [](double x) { return u32((x - std::floor(x)) * 4294967296.0); };
    for (int p = 2, n = 0; n < 64; ++p) {
        int d = 2;
        while (p % d) ++d;
        if (d < p) continue;         // not a prime
        if (n < 8) h[n] = frac(std::sqrt(p));
        k[n++] = frac(std::cbrt(p));
    }
    std::uint64_t bits = m.size() * 8;
    m += char(0x80);
    while (m.size() % 64 != 56) m += '\0';
    for (int s = 56; s >= 0; s -= 8) m += char(bits >> s);
    for (size_t at = 0; at < m.size(); at += 64) {
        for (int i = 0; i < 64; ++i) {
            if (i < 16) {
                for (int j = 0; j < 4; ++j) w[i] = w[i] << 8 | std::uint8_t(m[at + 4 * i + j]);
            } else w[i] = w[i - 16] + w[i - 7]
                + (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ w[i - 15] >> 3)
                + (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ w[i - 2] >> 10);
        }
        auto [a, b, c, d, e, f, g, z] = h;
        for (int i = 0; i < 64; ++i) {
            u32 t = z + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g));
            t += k[i] + w[i];
            u32 u = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c));
            z = g; g = f; f = e; e = d + t; d = c; c = b; b = a; a = t + u;
        }
        u32 add[] = {a, b, c, d, e, f, g, z};
        for (int i = 0; i < 8; ++i) h[i] += add[i];
    }
    string out;
    for (u32 x : h) for (int s = 24; s >= 0; s -= 8) out += char(x >> s);
    return out;
}
string challenge_of(const string& verifier) {
    const string abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    string out;
    u32 buffer = 0;
    int bits = 0;
    for (std::uint8_t c : sha256(verifier))
        for (buffer = buffer << 8 | c, bits += 8; bits >= 6; bits -= 6)
            out += abc[buffer >> (bits - 6) & 63];
    return bits ? out + abc[buffer << (6 - bits) & 63] : out;
}

struct Grant { string challenge, user, token; bool used = false; };
struct AuthServer {
    std::map<string, string> redirects{{"print-app", "https://print.test/cb"}}, tokens;
    std::map<string, Grant> grants;

    string authorize(const string& client, const string& redirect, string ch, string user) {
        if (!redirects.contains(client) || redirects[client] != redirect) return "redirect refused";
        string code = "c" + std::to_string(grants.size() + 1);
        grants[code] = {ch, user, ""};
        return code;
    }
    string token(const string& code, const string& verifier) {
        auto it = grants.find(code);
        if (it == grants.end()) return "invalid_grant";
        Grant& g = it->second;
        bool bad = g.used || challenge_of(verifier) != g.challenge;
        g.used = true;
        if (bad) { tokens.erase(g.token); return "invalid_grant"; }  // a copy exists: revoke
        tokens[g.token = "at-" + code] = g.user;
        return g.token;
    }
    string photos(const string& t) { return tokens.contains(t) ? "photos of " + tokens[t] : "401"; }
};

int main() {
    AuthServer server;
    const string verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const string ch = challenge_of(verifier), home = "https://print.test/cb";
    std::cout << "challenge: " << ch << "\n";
    std::cout << "other address: "
              << server.authorize("print-app", home + "/evil", ch, "asha") << "\n";
    string stolen = server.authorize("print-app", home, ch, "asha");
    std::cout << "thief guesses: " << server.token(stolen, "a-guess") << "\n";
    string code = server.authorize("print-app", home, ch, "asha");
    string token = server.token(code, verifier);
    std::cout << "app: " << token << "\n";
    std::cout << "API: " << server.photos(token) << "\n";
    std::cout << "same code again: " << server.token(code, verifier) << "\n";
    std::cout << "API afterwards: " << server.photos(token) << "\n";
}
```

```go
package main

import (
	"crypto/sha256"
	"encoding/base64"
	"fmt"
)

type grant struct {
	challenge, user, token string
	used                   bool
}

var redirects = map[string]string{"print-app": "https://print.test/cb"}
var grants = map[string]*grant{}
var tokens = map[string]string{}

func challengeOf(verifier string) string {
	digest := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(digest[:]) // Raw = without padding
}

func authorize(client, redirect, challenge, user string) string {
	if known, ok := redirects[client]; !ok || known != redirect { // the exact text
		return "redirect refused"
	}
	code := fmt.Sprintf("c%d", len(grants)+1)
	grants[code] = &grant{challenge: challenge, user: user}
	return code
}

func exchange(code, verifier string) string {
	g, ok := grants[code]
	if !ok {
		return "invalid_grant"
	}
	bad := g.used || challengeOf(verifier) != g.challenge
	g.used = true
	if bad { // someone has a copy of the code: take its token back too
		delete(tokens, g.token)
		return "invalid_grant"
	}
	g.token = "at-" + code
	tokens[g.token] = g.user
	return g.token
}

func photos(token string) string {
	if user, ok := tokens[token]; ok {
		return "photos of " + user
	}
	return "401"
}

func main() {
	verifier, home := "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", "https://print.test/cb"
	ch := challengeOf(verifier)
	fmt.Println("challenge:", ch)
	fmt.Println("other address:", authorize("print-app", home+"/evil", ch, "asha"))
	stolen := authorize("print-app", home, ch, "asha")
	fmt.Println("thief guesses:", exchange(stolen, "a-guess"))
	code := authorize("print-app", home, ch, "asha")
	token := exchange(code, verifier)
	fmt.Println("app:", token)
	fmt.Println("API:", photos(token))
	fmt.Println("same code again:", exchange(code, verifier))
	fmt.Println("API afterwards:", photos(token))
}
```

```js
const crypto = require('crypto');

const challengeOf = verifier => crypto.createHash('sha256').update(verifier).digest('base64url');

class AuthServer {
  redirects = new Map([['print-app', 'https://print.test/cb']]);
  grants = new Map();
  tokens = new Map();

  authorize(client, redirect, challenge, user) {
    if (this.redirects.get(client) !== redirect) return 'redirect refused'; // the exact text
    const code = `c${this.grants.size + 1}`;
    this.grants.set(code, { challenge, user, used: false, token: '' });
    return code;
  }
  token(code, verifier) {
    const g = this.grants.get(code);
    if (!g) return 'invalid_grant';
    const bad = g.used || challengeOf(verifier) !== g.challenge;
    g.used = true;
    if (bad) {                          // someone has a copy of the code:
      this.tokens.delete(g.token);      // take its token back too
      return 'invalid_grant';
    }
    g.token = 'at-' + code;
    this.tokens.set(g.token, g.user);
    return g.token;
  }
  photos(token) {
    return this.tokens.has(token) ? 'photos of ' + this.tokens.get(token) : '401';
  }
}

const server = new AuthServer(), home = 'https://print.test/cb';
const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const ch = challengeOf(verifier);
console.log('challenge:', ch);
console.log('other address:', server.authorize('print-app', home + '/evil', ch, 'asha'));
const stolen = server.authorize('print-app', home, ch, 'asha');
console.log('thief guesses:', server.token(stolen, 'a-guess'));
const code = server.authorize('print-app', home, ch, 'asha');
const token = server.token(code, verifier);
console.log('app:', token);
console.log('API:', server.photos(token));
console.log('same code again:', server.token(code, verifier));
console.log('API afterwards:', server.photos(token));
```

```output
challenge: E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
other address: redirect refused
thief guesses: invalid_grant
app: at-c2
API: photos of asha
same code again: invalid_grant
API afterwards: 401
```

**What differs between the languages.** C++ has no hash functions for security in its standard library, so the program contains SHA-256 itself. In a real project use OpenSSL or libsodium. The others have SHA-256 built in, but watch the encoding: PKCE needs Base64**url** without `=` at the end. Python always adds the padding, so you must strip it. In Go choose `RawURLEncoding`, in Java `withoutPadding()`.

## What goes wrong
- **An access token used as a login.** An app receives an access token, asks an API "whose is this?", and logs that person in. A token that was issued to another app also passes. Use the ID token, and check that its `aud` is your own client ID.
- **Loose redirect addresses.** A rule such as `https://*.shop.test/*` also matches a forgotten test page, and the code goes there. Register exact addresses.
- **A secret inside a mobile app.** Everyone can unpack the app and read it. Such a client is **public**: it has no secret and relies on PKCE.
- **Scope taken for ownership.** `photos.read` says that the app may read photos. The API must still check whose photo it is. See [[least-privilege|access control]].
- **Tokens in `localStorage`.** One [[xss|XSS]] hole gives them away. Let your backend keep the tokens, and give the browser only a session cookie.

| Situation | Grant to use |
|---|---|
| A user is present: web, mobile, single-page app | Authorization code with PKCE |
| A nightly job, no user | Client credentials |
| A TV without a keyboard | Device authorization: the user types a short code on a phone |
| Any new system | Never the password grant or the implicit grant |

## One level deeper
**The token is only a string to the client.** The standard does not say what is in an access token. It can be a JWT, which the API checks alone, or a random string, which the API looks up at the authorization server (**introspection**, RFC 7662). The second way costs a call but allows an immediate stop.

**Bearer means "whoever holds it".** A stolen token works from any machine. **DPoP** (RFC 9449) ties a token to a key pair of the client. Each request carries a small signed proof, so a copied token alone is useless.

**Identity is `iss` plus `sub`.** An email address can change or pass to another person. The pair of issuer and subject stays stable, so use it as the key in your user table.

**The `nonce` ties the ID token to one login.** The client sends a random `nonce` with the first redirect. The server writes it into the signed ID token, and the client compares. An ID token from an older login, or one stolen elsewhere, has a different value.

**Logout has several layers.** Your app session, the session at the provider and the tokens are separate. Deleting your cookie does not log the user out at the provider, so the next click on "Log in" may succeed without a password.

## Check yourself
? What is the difference between OAuth 2.0 and OpenID Connect?
! OAuth 2.0 is about access: an app gets a limited token for an API. OpenID Connect builds on it and is about identity: the app also gets an ID token that says who logged in.

? Why does the server return a code first and not the token?
! The first answer travels through the browser, where addresses can be logged or caught. The code is short-lived, works once, and needs the verifier. The token then goes over a direct HTTPS connection.

? PKCE and `state` both use random values. What does each one protect?
! PKCE protects a stolen code: only the client that started the flow can exchange it. `state` ties the answer to the browser session that started the login, so an attacker cannot slip in a code of their own.

? Users report that some of them must log in again at random times. The log shows `invalid_grant` for refresh requests, two at nearly the same time. What do you suspect?
! The server rotates refresh tokens, so each one works once. Two tabs or two servers refresh at the same moment with the same token. The second looks like theft, and the server revokes everything. Let only one request refresh at a time and share the result.
