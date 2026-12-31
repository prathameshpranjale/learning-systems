short: A JWT is a small signed JSON text that says who you are and until when. A service can check it with a key and without asking a database. Everybody can read it, but nobody can change it unnoticed.
lessons: api-design/9, api-design/3, http-https/4
---
## In plain words
A festival gives you a wristband. It shows your ticket type and the last day. The guards at ten gates know what a real band looks like, so they let you in without a call to the office. The office has one problem: it cannot take the band back from a distance. It can only wait until the last day.

A **JSON Web Token** (JWT, standard RFC 7519) is the wristband. It is a text with three parts: a header, a set of statements called **claims**, and a [[digital-signature|signature]] over both. Whoever has the right key can check that the issuer wrote these claims and that nobody changed them.

## Why it exists
With a [[cookie-session|session]], the client holds a random number and the server holds the facts. Each request needs a lookup: which user is number 8f2? For one application with one store this is simple and good.

Now a page calls eight services. Each asks the session store. The store gets eight lookups for one click, and when it stops, all eight services stop.

A JWT turns this around: the client carries the facts, and the signature protects them. A service loads the key once and then decides alone. It stays [[stateless]].

The price is **revocation**. No central place is asked, so no central place can say "not any more". The token stays good until it expires.

## How it works
```fields
Header:26, Payload:120, Signature:32
```

1. The issuer writes two small JSON texts. The header names the algorithm (`alg`) and often the key (`kid`). The payload holds the claims.
2. It encodes each in **Base64url**, which uses only letters, digits, `-` and `_`. These characters are safe in an HTTP header and in a web address. It is **not encryption**.
3. It signs the text `header.payload`, and appends the encoded signature after a second dot.
4. The client sends the token with each request: `Authorization: Bearer eyJ...`.

```graph
node Auth server 0 0
node Client 1 0 user
node Service 2 0
node Key list JWKS 1 1 store
Auth server -> Client: signed token
Client -> Service: token
Auth server -> Key list JWKS: public keys
Key list JWKS --> Service: loaded, then cached
```

### What the service checks
The order matters. Until step 3 is done, the content is only text from a stranger.

1. Split at the dots. Read `kid`, and find this key in your **own** list.
2. Compare `alg` with the algorithm that **you** stored for this key.
3. Check the signature over the exact bytes that arrived.
4. Check the time: `exp` (expires) and, if present, `nbf` (not before). Both are seconds since 1970.
5. Check `iss` (who issued it) and `aud` (for which service it is meant).

Only then use `sub`, the user. Whether this user may do the action is a separate question: see [[least-privilege|access control]].

### Shared key or key pair
**HS256** is an HMAC, a hash with a secret key mixed in: the same secret signs and checks. **RS256** and **ES256** sign with a private key and check with a public one. With HS256, every service that can check a token can also create one. Use it inside one application. For many services use a key pair.

## Worked example
Why do JWTs start with `eyJ`? A header starts with the characters `{"a`. Take the three bytes, write the bits, and cut them into groups of six:

| Step | Value |
|---|---|
| Bytes | `7B 22 61` |
| Bits | 01111011 00100010 01100001 |
| Groups of six | 011110 110010 001001 100001 |
| Numbers | 30, 50, 9, 33 |
| Base64url letters | `e`, `y`, `J`, `h` |

No key was used. You just encoded it by hand, and anybody can go the other way.

Now the size. Three bytes become four characters, so n bytes need n × 4 / 3 characters, rounded up.

| Part | Bytes | HS256 | RS256, 2,048-bit key |
|---|---|---|---|
| Header | 26 | 35 | 35 |
| Payload | 120 | 160 | 160 |
| Signature | 32 or 256 | 43 | 342 |
| Two dots | | 2 | 2 |
| **Total** | | **240** | **539** |

A session ID needs about 22 characters. If somebody adds a list of 50 permissions of 20 bytes each, the payload grows by 1,000 bytes, so the token grows by about 1,333 characters. Three such lists do not fit into a cookie, because browsers limit a cookie to about 4,096 bytes.

## In code
The program signs tokens with HS256 and checks them in the order from above. The time is a fixed number, so the output never changes. The search for a field in the JSON text (Java and C++) is enough for this demo only. In a real project use a maintained library for everything here.

```python
import base64, hashlib, hmac, json

KEYS = {"k2": ("HS256", b"new secret, 32 random bytes in reality")}  # the retired k1 is gone

def b64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

def unb64(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))

def sign(kid, secret, claims):
    text = b64(b'{"alg":"HS256","kid":"%s"}' % kid.encode()) + "." + b64(claims.encode())
    return text + "." + b64(hmac.digest(secret, text.encode(), "sha256"))

def check(token, audience, now):
    head, body, sig = token.split(".")
    header = json.loads(unb64(head))
    if header["kid"] not in KEYS:
        return "unknown key"
    alg, secret = KEYS[header["kid"]]             # our list decides, not the token
    if header["alg"] != alg:
        return "wrong algorithm"
    want = b64(hmac.digest(secret, f"{head}.{body}".encode(), "sha256"))
    if not hmac.compare_digest(want, sig):
        return "bad signature"
    claims = json.loads(unb64(body))              # from here on we trust the text
    if now >= claims["exp"]:
        return "expired"
    if claims["aud"] != audience:
        return "wrong audience"
    return "user " + claims["sub"]

text = '{"sub":"u7","aud":"orders","exp":1800000900}'
good = sign("k2", KEYS["k2"][1], text)
head, body, sig = good.split(".")
print("starts with:", good[:8])
print("read without a key:", unb64(body).decode())
print("orders:", check(good, "orders", 1800000000))
print("billing:", check(good, "billing", 1800000000))
print("15 minutes later:", check(good, "orders", 1800000900))
edited = ".".join([head, b64(text.replace("u7", "u1").encode()), sig])
print("edited:", check(edited, "orders", 1800000000))
print("old key:", check(sign("k1", b"old secret", text), "orders", 1800000000))
```

```java
import java.security.MessageDigest;
import java.util.*;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

public class Main {
    record Key(String alg, String secret) {}
    static final Map<String, Key> KEYS =          // the retired k1 is gone
        Map.of("k2", new Key("HS256", "new secret, 32 random bytes in reality"));

    static String b64(byte[] raw) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
    }
    static String unb64(String text) { return new String(Base64.getUrlDecoder().decode(text)); }

    static String mac(String secret, String text) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(), "HmacSHA256"));
        return b64(mac.doFinal(text.getBytes()));
    }
    static String sign(String kid, String secret, String claims) throws Exception {
        String head = "{\"alg\":\"HS256\",\"kid\":\"" + kid + "\"}";
        String text = b64(head.getBytes()) + "." + b64(claims.getBytes());
        return text + "." + mac(secret, text);
    }
    static String field(String json, String name) {   // demo only: flat JSON without escapes
        String rest = json.substring(json.indexOf("\"" + name + "\":") + name.length() + 3);
        return rest.split("[,}]")[0].replace("\"", "");
    }
    static String check(String token, String audience, long now) throws Exception {
        String[] p = token.split("\\.");
        String header = unb64(p[0]);
        Key key = KEYS.get(field(header, "kid"));     // our list decides, not the token
        if (key == null) return "unknown key";
        if (!field(header, "alg").equals(key.alg())) return "wrong algorithm";
        byte[] want = mac(key.secret(), p[0] + "." + p[1]).getBytes();
        if (!MessageDigest.isEqual(want, p[2].getBytes())) return "bad signature";
        String claims = unb64(p[1]);                  // from here on we trust the text
        if (now >= Long.parseLong(field(claims, "exp"))) return "expired";
        if (!field(claims, "aud").equals(audience)) return "wrong audience";
        return "user " + field(claims, "sub");
    }

    public static void main(String[] args) throws Exception {
        String text = "{\"sub\":\"u7\",\"aud\":\"orders\",\"exp\":1800000900}";
        String good = sign("k2", KEYS.get("k2").secret(), text);
        String[] p = good.split("\\.");
        System.out.println("starts with: " + good.substring(0, 8));
        System.out.println("read without a key: " + unb64(p[1]));
        System.out.println("orders: " + check(good, "orders", 1800000000));
        System.out.println("billing: " + check(good, "billing", 1800000000));
        System.out.println("15 minutes later: " + check(good, "orders", 1800000900));
        String edited = p[0] + "." + b64(text.replace("u7", "u1").getBytes()) + "." + p[2];
        System.out.println("edited: " + check(edited, "orders", 1800000000));
        String old = sign("k1", "old secret", text);
        System.out.println("old key: " + check(old, "orders", 1800000000));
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
const string ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
string b64(const string& raw) {
    string out;
    u32 buffer = 0;
    int bits = 0;
    for (std::uint8_t c : raw)
        for (buffer = buffer << 8 | c, bits += 8; bits >= 6; bits -= 6)
            out += ABC[buffer >> (bits - 6) & 63];
    return bits ? out + ABC[buffer << (6 - bits) & 63] : out;
}
string unb64(const string& text) {
    string out;
    u32 buffer = 0;
    int bits = 0;
    for (char c : text) {
        buffer = buffer << 6 | u32(ABC.find(c));
        if ((bits += 6) >= 8) out += char(buffer >> (bits -= 8));
    }
    return out;
}
string mac(string key, const string& text) {          // HMAC: two hashes with the key mixed in
    key.resize(64, '\0');                             // our keys are shorter than one block
    string inner, outer;
    for (char c : key) { inner += char(c ^ 0x36); outer += char(c ^ 0x5c); }
    return b64(sha256(outer + sha256(inner + text)));
}
string sign(const string& kid, const string& secret, const string& claims) {
    string text = b64("{\"alg\":\"HS256\",\"kid\":\"" + kid + "\"}") + "." + b64(claims);
    return text + "." + mac(secret, text);
}
string field(const string& json, const string& name) {  // demo only: flat JSON without escapes
    size_t from = json.find("\"" + name + "\":") + name.size() + 3;
    string v = json.substr(from, json.find_first_of(",}", from) - from);
    return v[0] == '"' ? v.substr(1, v.size() - 2) : v;
}
bool same(const string& a, const string& b) {         // always looks at every character
    int diff = a.size() != b.size();
    for (size_t i = 0; i < a.size() && i < b.size(); ++i) diff |= a[i] ^ b[i];
    return diff == 0;
}

struct Key { string alg, secret; };
const std::map<string, Key> KEYS{{"k2", {"HS256", "new secret, 32 random bytes in reality"}}};

string check(const string& token, const string& audience, long long now) {
    size_t a = token.find('.'), b = token.find('.', a + 1);
    string header = unb64(token.substr(0, a));
    auto key = KEYS.find(field(header, "kid"));       // our list decides, not the token
    if (key == KEYS.end()) return "unknown key";      // the retired k1 is gone
    if (field(header, "alg") != key->second.alg) return "wrong algorithm";
    if (!same(mac(key->second.secret, token.substr(0, b)), token.substr(b + 1)))
        return "bad signature";
    string claims = unb64(token.substr(a + 1, b - a - 1));   // from here on we trust the text
    if (now >= std::stoll(field(claims, "exp"))) return "expired";
    if (field(claims, "aud") != audience) return "wrong audience";
    return "user " + field(claims, "sub");
}

int main() {
    const string text = R"({"sub":"u7","aud":"orders","exp":1800000900})";
    const string good = sign("k2", KEYS.at("k2").secret, text);
    size_t a = good.find('.'), b = good.find('.', a + 1);
    std::cout << "starts with: " << good.substr(0, 8) << "\n";
    std::cout << "read without a key: " << unb64(good.substr(a + 1, b - a - 1)) << "\n";
    std::cout << "orders: " << check(good, "orders", 1800000000) << "\n";
    std::cout << "billing: " << check(good, "billing", 1800000000) << "\n";
    std::cout << "15 minutes later: " << check(good, "orders", 1800000900) << "\n";
    string changed = text;
    changed.replace(changed.find("u7"), 2, "u1");
    string edited = good.substr(0, a + 1) + b64(changed) + good.substr(b);
    std::cout << "edited: " << check(edited, "orders", 1800000000) << "\n";
    string old = sign("k1", "old secret", text);
    std::cout << "old key: " << check(old, "orders", 1800000000) << "\n";
}
```

```go
package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
)

type key struct{ alg, secret string }

var keys = map[string]key{"k2": {"HS256", "new secret, 32 random bytes in reality"}} // k1 is gone
var b64 = base64.RawURLEncoding

func mac(secret, text string) string {
	h := hmac.New(sha256.New, []byte(secret))
	h.Write([]byte(text))
	return b64.EncodeToString(h.Sum(nil))
}

func sign(kid, secret, claims string) string {
	head := fmt.Sprintf(`{"alg":"HS256","kid":"%s"}`, kid)
	text := b64.EncodeToString([]byte(head)) + "." + b64.EncodeToString([]byte(claims))
	return text + "." + mac(secret, text)
}

func check(token, audience string, now int64) string {
	p := strings.Split(token, ".")
	var header struct{ Alg, Kid string }
	var claims struct {
		Sub, Aud string
		Exp      int64
	}
	raw, _ := b64.DecodeString(p[0])
	if json.Unmarshal(raw, &header) != nil {
		return "malformed"
	}
	k, ok := keys[header.Kid] // our list decides, not the token
	if !ok {
		return "unknown key"
	}
	if header.Alg != k.alg {
		return "wrong algorithm"
	}
	if !hmac.Equal([]byte(mac(k.secret, p[0]+"."+p[1])), []byte(p[2])) {
		return "bad signature"
	}
	raw, _ = b64.DecodeString(p[1]) // from here on we trust the text
	if json.Unmarshal(raw, &claims) != nil {
		return "malformed"
	}
	if now >= claims.Exp {
		return "expired"
	}
	if claims.Aud != audience {
		return "wrong audience"
	}
	return "user " + claims.Sub
}

func main() {
	text := `{"sub":"u7","aud":"orders","exp":1800000900}`
	good := sign("k2", keys["k2"].secret, text)
	p := strings.Split(good, ".")
	readable, _ := b64.DecodeString(p[1])
	fmt.Println("starts with:", good[:8])
	fmt.Println("read without a key:", string(readable))
	fmt.Println("orders:", check(good, "orders", 1800000000))
	fmt.Println("billing:", check(good, "billing", 1800000000))
	fmt.Println("15 minutes later:", check(good, "orders", 1800000900))
	p[1] = b64.EncodeToString([]byte(strings.Replace(text, "u7", "u1", 1)))
	fmt.Println("edited:", check(strings.Join(p, "."), "orders", 1800000000))
	fmt.Println("old key:", check(sign("k1", "old secret", text), "orders", 1800000000))
}
```

```js
const crypto = require('crypto');

const KEYS = new Map([['k2', { alg: 'HS256', secret: 'new secret, 32 random bytes in reality' }]]);
const b64 = text => Buffer.from(text).toString('base64url');
const unb64 = text => Buffer.from(text, 'base64url').toString();
const mac = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('base64url');

function sign(kid, secret, claims) {
  const text = b64(`{"alg":"HS256","kid":"${kid}"}`) + '.' + b64(claims);
  return text + '.' + mac(secret, text);
}
function same(a, b) {                              // takes the same time for every wrong guess
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function check(token, audience, now) {
  const [head, body, sig] = token.split('.');
  const header = JSON.parse(unb64(head));
  const key = KEYS.get(header.kid);                // our list decides, not the token
  if (!key) return 'unknown key';                  // the retired k1 is gone
  if (header.alg !== key.alg) return 'wrong algorithm';
  if (!same(mac(key.secret, `${head}.${body}`), sig)) return 'bad signature';
  const claims = JSON.parse(unb64(body));          // from here on we trust the text
  if (now >= claims.exp) return 'expired';
  if (claims.aud !== audience) return 'wrong audience';
  return 'user ' + claims.sub;
}

const text = '{"sub":"u7","aud":"orders","exp":1800000900}';
const good = sign('k2', KEYS.get('k2').secret, text);
const [head, body, sig] = good.split('.');
console.log('starts with:', good.slice(0, 8));
console.log('read without a key:', unb64(body));
console.log('orders:', check(good, 'orders', 1800000000));
console.log('billing:', check(good, 'billing', 1800000000));
console.log('15 minutes later:', check(good, 'orders', 1800000900));
const edited = [head, b64(text.replace('u7', 'u1')), sig].join('.');
console.log('edited:', check(edited, 'orders', 1800000000));
console.log('old key:', check(sign('k1', 'old secret', text), 'orders', 1800000000));
```

```output
starts with: eyJhbGci
read without a key: {"sub":"u7","aud":"orders","exp":1800000900}
orders: user u7
billing: wrong audience
15 minutes later: expired
edited: bad signature
old key: unknown key
```

**What differs between the languages.** All compare signatures with a function that looks at every byte: `compare_digest`, `MessageDigest.isEqual`, `hmac.Equal`, `timingSafeEqual`. A normal comparison stops at the first difference, and that time can leak information. `timingSafeEqual` in Node throws an error if the lengths differ, so check them first. In C++ you write this function yourself, here `same`. Java has no JSON parser in its standard library. C++ has neither a JSON parser nor cryptographic hash functions, so that program is longer because it brings its own SHA-256. All five expect a text with three parts. A real library also refuses broken input without a crash.

## What goes wrong
- **Decoded but not verified.** Libraries often have a `decode` function next to `verify`. Code that calls only `decode` accepts any claims that a stranger types. Test it: change one letter of the signature and expect a 401.
- **The token chooses the algorithm.** A header with `alg: none`, or HS256 signed with your public RSA key as the secret, must fail. Store the algorithm with the key.
- **No check of `aud`.** A token for the harmless newsletter service also opens the payment service, because both trust the same issuer.
- **A long life.** With `exp` in 12 hours, a dismissed employee keeps access for the rest of the day. Use 5 to 15 minutes, plus a refresh token that the server can cancel.
- **A weak HS256 secret.** An attacker with one token can test secrets offline. `secret123` falls at once. Use 32 random bytes.

| Choose | When |
|---|---|
| Server session | One web application with its own store. The simplest choice, and logout works at once |
| JWT with a key pair | Many services or companies must check the same user |
| Random token and a lookup | You must be able to cancel each token immediately |

## One level deeper
**Bugs in the mathematics.** Java 15 to 18 had a fault in the check of ECDSA signatures (CVE-2022-21449, repaired in April 2022). A signature made only of zeros was accepted for **any** message. A JWT with ES256 could be forged without a key. The lesson: keep the runtime up to date, not only the library.

**Kubernetes mixes both ideas.** Each pod gets a JWT for its service account and replaces it about once an hour. For old clients that never reload it, the API server by default accepts this token for up to a year. But it checks more than the signature: the pod must still exist. So deleting the pod ends the token early. You can do the same: verify locally for normal reads, and add a lookup for dangerous actions.

**Clocks differ.** The issuer's clock can run two seconds ahead of yours, so a new token with `nbf` seems to come from the future. Libraries accept a small tolerance, often called leeway. Keep it at a minute or less.

**Signed is not encrypted.** The normal form is a JWS (signed). A second form, JWE, encrypts the payload. It is rarer. Most teams keep private data out of the token.

## Check yourself
? Can a user read the claims in their own JWT? Can they change them?
! They can read all of them, because Base64url is only an encoding. If they change one, the signature does not fit any more, and the check fails.

? What does a service need in order to check an RS256 token?
! The public key of the issuer, its own expected values for algorithm, issuer and audience, and a correct clock. It needs no connection to the issuer at that moment.

? How do you log a user out at once when the system uses JWTs?
! Cancel the refresh token, so that no new access token is issued. The current one lives for a few more minutes. If that is too long, keep a short list of cancelled token IDs (`jti`) and look into it. This brings back a lookup.

? After a key change, one of ten services answers 401 to everybody. The others work. What is likely?
! That service still has the old key list in memory and does not know the new `kid`. Load the list again when an unknown `kid` arrives, at most once per minute or so, because attackers can send invented key IDs. Also publish a new key some time before you use it.
