short: A digital signature proves who made a message and that nobody changed it. A certificate is a signed message that says "this public key belongs to this name". Together they let a browser trust a server it never met.
lessons: http-https/3, http-https/9, http-https/8, http-https/19
---
## In plain words
A school gives you a certificate with a seal. A company that wants to hire you does not know you, but it knows the seal of the school. If somebody changes a grade on the paper, the seal no longer fits.

A **digital signature** is a seal made with mathematics. The owner of a private key computes a number from the message. Everybody with the matching public key can check that number, but nobody else can make it. A **certificate** uses this seal for one special sentence: "the public key K belongs to the name shop.test".

## Why it exists
[[public-key-crypto|Public-key cryptography]] lets you agree on a secret with a stranger. It does not tell you **who** the stranger is. An attacker on the Wi-Fi can send you their own public key and say "I am your bank".

A plain hash does not help. An attacker who changes the message computes a new hash too.

You could keep a list of the public keys of all websites. Nobody can keep such a list correct for hundreds of millions of names. So the list was made short: your system knows a short list of trusted organisations, and these confirm all the other keys.

## How it works
### Sign and verify
```flow
message > hash > sign with the PRIVATE key > signature
message + signature > check with the PUBLIC key > valid or not
```

The message is hashed first ([[hash-function]]), because the calculation works on a small number only. Then the private key turns this number into the signature. The check uses the message, the signature and the public key. If one bit of the message changes, the hash is different and the check fails.

### HMAC: the relative with a shared key
An **HMAC** also protects a message, but both sides use the same secret key in a hash. It is very fast. The difference is who can make it: everybody who can check an HMAC can also create one. So it proves nothing to a third person.

| | HMAC | Signature |
|---|---|---|
| Keys | One shared secret | Private key signs, public key checks |
| Good for | One service, or two that trust each other: webhooks, [[jwt]] with HS256 | Many receivers: certificates, software updates |

### Certificates and the chain
A web certificate has the format **X.509**. It contains the names, the public key, the dates, the allowed uses and the name of the issuer. The issuer, a **certificate authority** (CA), signs all of it. The CA first checks that you control the domain.

Your system trusts **root** CAs. They sign **intermediate** CAs, and these sign the servers. This is the **certificate chain**.

```graph
node Root CA 0 0 store
node Intermediate CA 1 0
node shop.test 2 0
node Trust store 0 1 user
Root CA -> Intermediate CA: signs
Intermediate CA -> shop.test: signs
Trust store -> Root CA: contains
```

The client walks from the server up to a root and checks for every certificate: does the signature fit the key of the issuer, are the dates right, and **may** this issuer sign others? For the server certificate it also checks the host name.

## Worked example
RSA with tiny numbers. The public key is n = 55 and e = 3. The private number is d = 27. Assume that the hash of "pay 100" is 9.

| Step | Calculation | Result |
|---|---|---|
| Powers of 9 mod 55 | 9² = 26, 9⁴ = 16, 9⁸ = 36, 9¹⁶ = 31 | |
| Sign: 9^27, and 27 = 16 + 8 + 2 + 1 | 31 × 36 = 16, × 26 = 31, × 9 = 4 (each mod 55) | signature **4** |
| Check: 4^3 | 64 mod 55 | **9**, equal to the hash: valid |
| Text changed to "pay 900", hash 14 | 4^3 is still 9 | 9 is not 14: **invalid** |

The attacker knows 55 and 3. To sign the hash 14 they need d, and for that the factors 5 and 11. Here you see them at once. For a number with 2,048 bits nobody can find them today.

## In code
The program uses three fixed keys, signs three certificates (an intermediate, a shop, and a false bank signed by the shop), and checks six chains. **It is a toy**: the keys have 31 bits, the hash is weak, and real RSA adds padding. The checks are the real ones, in simplified form.

```python
from dataclasses import dataclass, replace

E, FOREVER = 65537, 9999
ROOT = (2144430023, 566734337)           # (public n, private d)
INTER = (2144986427, 904405073)
SHOP = (2144430863, 165168065)

def toy_hash(text, n):
    h = 2166136261
    for b in text.encode():
        h = (h ^ b) * 16777619 % 2**32
    return h % n

@dataclass(frozen=True)
class Cert:
    name: str
    issuer: str
    last_day: int
    is_ca: bool
    n: int                               # the public key of "name"
    sig: int = 0

    def text(self):                      # everything except the signature is signed
        return f"{self.name}|{self.issuer}|{self.last_day}|{int(self.is_ca)}|{self.n}"

def sign(cert, key):
    n, d = key
    return replace(cert, sig=pow(toy_hash(cert.text(), n), d, n))

def check(chain, host, day):
    if chain[0].name != host:
        return "wrong name"
    for c, up in zip(chain, chain[1:] + [TRUSTED]):
        if c.issuer != up.name:
            return f"unknown issuer {c.issuer}"
        if not up.is_ca:
            return f"{up.name} may not sign others"
        if pow(c.sig, E, up.n) != toy_hash(c.text(), up.n):
            return f"bad signature on {c.name}"
        if day > c.last_day:
            return f"{c.name} has expired"
    return "OK"

TRUSTED = Cert("Root", "Root", FOREVER, True, ROOT[0])     # our own trust store
inter = sign(Cert("Inter", "Root", 900, True, INTER[0]), ROOT)
shop = sign(Cert("shop.test", "Inter", 90, False, SHOP[0]), INTER)
fake = sign(Cert("bank.test", "shop.test", 90, False, SHOP[0]), SHOP)
print("normal:", check([shop, inter], "shop.test", 50))
print("other host:", check([shop, inter], "bank.test", 50))
print("day 91:", check([shop, inter], "shop.test", 91))
print("date changed:", check([replace(shop, last_day=FOREVER), inter], "shop.test", 91))
print("no intermediate:", check([shop], "shop.test", 50))
print("shop signs a bank:", check([fake, shop, inter], "bank.test", 50))
```

```java
import java.math.BigInteger;
import java.util.List;

public class Main {
    record Key(long n, long d) { }                       // public n, private d
    static final Key ROOT = new Key(2144430023L, 566734337L),
        INTER = new Key(2144986427L, 904405073L), SHOP = new Key(2144430863L, 165168065L);

    static long pow(long b, long e, long n) {
        var exponent = BigInteger.valueOf(e);
        return BigInteger.valueOf(b).modPow(exponent, BigInteger.valueOf(n)).longValue();
    }
    static long toyHash(String text, long n) {
        int h = 0x811C9DC5;
        for (byte b : text.getBytes()) h = (h ^ b) * 16777619;
        return Integer.toUnsignedLong(h) % n;
    }
    // n is the public key of "name". Everything except the signature is signed.
    record Cert(String name, String issuer, int lastDay, boolean isCa, long n, long sig) {
        String text() { return name + "|" + issuer + "|" + lastDay + "|" + isCa + "|" + n; }
        Cert sign(Key k) {
            return new Cert(name, issuer, lastDay, isCa, n, pow(toyHash(text(), k.n), k.d, k.n));
        }
    }

    static final Cert TRUSTED = new Cert("Root", "Root", 9999, true, ROOT.n, 0); // our trust store

    static String check(List<Cert> chain, String host, int day) {
        if (!chain.get(0).name.equals(host)) return "wrong name";
        for (int i = 0; i < chain.size(); i++) {
            Cert c = chain.get(i), up = i + 1 < chain.size() ? chain.get(i + 1) : TRUSTED;
            if (!c.issuer.equals(up.name)) return "unknown issuer " + c.issuer;
            if (!up.isCa) return up.name + " may not sign others";
            if (pow(c.sig, 65537, up.n) != toyHash(c.text(), up.n))
                return "bad signature on " + c.name;
            if (day > c.lastDay) return c.name + " has expired";
        }
        return "OK";
    }

    public static void main(String[] args) {
        Cert inter = new Cert("Inter", "Root", 900, true, INTER.n, 0).sign(ROOT);
        Cert shop = new Cert("shop.test", "Inter", 90, false, SHOP.n, 0).sign(INTER);
        Cert fake = new Cert("bank.test", "shop.test", 90, false, SHOP.n, 0).sign(SHOP);
        Cert changed = new Cert("shop.test", "Inter", 9999, false, SHOP.n, shop.sig);
        List<Cert> good = List.of(shop, inter), bank = List.of(fake, shop, inter);
        System.out.println("normal: " + check(good, "shop.test", 50));
        System.out.println("other host: " + check(good, "bank.test", 50));
        System.out.println("day 91: " + check(good, "shop.test", 91));
        System.out.println("date changed: " + check(List.of(changed, inter), "shop.test", 91));
        System.out.println("no intermediate: " + check(List.of(shop), "shop.test", 50));
        System.out.println("shop signs a bank: " + check(bank, "bank.test", 50));
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>
using u64 = std::uint64_t;
using Text = std::string;
struct Key { u64 n, d; };                                // public n, private d
constexpr Key ROOT{2144430023, 566734337}, INTER{2144986427, 904405073},
    SHOP{2144430863, 165168065};
u64 power(u64 b, u64 e, u64 n) {                         // square and multiply
    u64 r = 1;
    for (b %= n; e; e >>= 1, b = b * b % n) if (e & 1) r = r * b % n;
    return r;
}
u64 toy_hash(const Text& text, u64 n) {
    std::uint32_t h = 2166136261u;
    for (unsigned char c : text) h = (h ^ c) * 16777619u;
    return h % n;
}
struct Cert {
    Text name, issuer;
    int last_day; bool is_ca;
    u64 n, sig = 0;                                      // n is the public key of "name"
    Text text() const {                                  // all except the signature is signed
        return name + "|" + issuer + "|" + std::to_string(last_day) + (is_ca ? "|1|" : "|0|")
            + std::to_string(n);
    }
    Cert sign(Key k) { sig = power(toy_hash(text(), k.n), k.d, k.n); return *this; }
};
const Cert TRUSTED{"Root", "Root", 9999, true, ROOT.n};  // our own trust store
Text check(const std::vector<Cert>& chain, const Text& host, int day) {
    if (chain[0].name != host) return "wrong name";
    for (size_t i = 0; i < chain.size(); ++i) {
        const Cert &c = chain[i], &up = i + 1 < chain.size() ? chain[i + 1] : TRUSTED;
        if (c.issuer != up.name) return "unknown issuer " + c.issuer;
        if (!up.is_ca) return up.name + " may not sign others";
        if (power(c.sig, 65537, up.n) != toy_hash(c.text(), up.n))
            return "bad signature on " + c.name;
        if (day > c.last_day) return c.name + " has expired";
    }
    return "OK";
}

int main() {
    Cert inter = Cert{"Inter", "Root", 900, true, INTER.n}.sign(ROOT);
    Cert shop = Cert{"shop.test", "Inter", 90, false, SHOP.n}.sign(INTER), changed = shop;
    Cert fake = Cert{"bank.test", "shop.test", 90, false, SHOP.n}.sign(SHOP);
    changed.last_day = 9999;
    std::cout << "normal: " << check({shop, inter}, "shop.test", 50) << "\nother host: "
              << check({shop, inter}, "bank.test", 50) << "\nday 91: "
              << check({shop, inter}, "shop.test", 91) << "\ndate changed: "
              << check({changed, inter}, "shop.test", 91)
              << "\nno intermediate: " << check({shop}, "shop.test", 50)
              << "\nshop signs a bank: " << check({fake, shop, inter}, "bank.test", 50) << "\n";
}
```

```go
package main

import (
	"fmt"
	"hash/fnv"
	"math/big"
)

type key struct{ n, d int64 } // public n, private d
type cert struct {
	name, issuer    string
	isCA            bool
	lastDay, n, sig int64 // n is the public key of "name"
}

var root, inter = key{2144430023, 566734337}, key{2144986427, 904405073}
var shop, trusted = key{2144430863, 165168065}, cert{"Root", "Root", true, 9999, root.n, 0}

func power(b, e, n int64) int64 {
	return new(big.Int).Exp(big.NewInt(b), big.NewInt(e), big.NewInt(n)).Int64()
}
func (c cert) hash(n int64) int64 { // toy hash of everything except the signature
	h := fnv.New32a()
	fmt.Fprint(h, c.name, "|", c.issuer, "|", c.lastDay, c.isCA, c.n)
	return int64(h.Sum32()) % n
}
func (c cert) sign(k key) cert { c.sig = power(c.hash(k.n), k.d, k.n); return c }
func check(host string, day int64, chain ...cert) string {
	for i, up := range append(chain, trusted)[1:] { // trusted: our own store
		switch c := chain[i]; {
		case i == 0 && c.name != host:
			return "wrong name"
		case c.issuer != up.name:
			return "unknown issuer " + c.issuer
		case !up.isCA:
			return up.name + " may not sign others"
		case power(c.sig, 65537, up.n) != c.hash(up.n):
			return "bad signature on " + c.name
		case day > c.lastDay:
			return c.name + " has expired"
		}
	}
	return "OK"
}
func main() {
	ca := cert{"Inter", "Root", true, 900, inter.n, 0}.sign(root)
	site := cert{"shop.test", "Inter", false, 90, shop.n, 0}.sign(inter)
	fake := cert{"bank.test", "shop.test", false, 90, shop.n, 0}.sign(shop)
	changed := cert{"shop.test", "Inter", false, 9999, shop.n, site.sig}
	fmt.Println("normal:", check("shop.test", 50, site, ca))
	fmt.Println("other host:", check("bank.test", 50, site, ca))
	fmt.Println("day 91:", check("shop.test", 91, site, ca))
	fmt.Println("date changed:", check("shop.test", 91, changed, ca))
	fmt.Println("no intermediate:", check("shop.test", 50, site))
	fmt.Println("shop signs a bank:", check("bank.test", 50, fake, site, ca))
}
```

```js
const ROOT = { n: 2144430023n, d: 566734337n };          // public n, private d
const INTER = { n: 2144986427n, d: 904405073n };
const SHOP = { n: 2144430863n, d: 165168065n };

function power(b, e, n) {                                // square and multiply
  let r = 1n;
  for (; e; e >>= 1n, b = b * b % n) if (e & 1n) r = r * b % n;
  return r;
}
function toyHash(text, n) {
  let h = 2166136261;
  for (const b of Buffer.from(text)) h = Math.imul(h ^ b, 16777619);
  return BigInt(h >>> 0) % n;
}
// n is the public key of "name". Everything except the signature is signed.
const text = c => [c.name, c.issuer, c.lastDay, Number(c.isCA), c.n].join('|');

function sign(name, issuer, lastDay, isCA, n, key) {
  const cert = { name, issuer, lastDay, isCA, n };
  return { ...cert, sig: power(toyHash(text(cert), key.n), key.d, key.n) };
}

const TRUSTED = { name: 'Root', isCA: true, n: ROOT.n };  // our own trust store

function check(chain, host, day) {
  if (chain[0].name !== host) return 'wrong name';
  for (const [i, c] of chain.entries()) {
    const up = chain[i + 1] ?? TRUSTED;
    if (c.issuer !== up.name) return `unknown issuer ${c.issuer}`;
    if (!up.isCA) return `${up.name} may not sign others`;
    if (power(c.sig, 65537n, up.n) !== toyHash(text(c), up.n)) return `bad signature on ${c.name}`;
    if (day > c.lastDay) return `${c.name} has expired`;
  }
  return 'OK';
}

const inter = sign('Inter', 'Root', 900, true, INTER.n, ROOT);
const shop = sign('shop.test', 'Inter', 90, false, SHOP.n, INTER);
const fake = sign('bank.test', 'shop.test', 90, false, SHOP.n, SHOP);
console.log('normal:', check([shop, inter], 'shop.test', 50));
console.log('other host:', check([shop, inter], 'bank.test', 50));
console.log('day 91:', check([shop, inter], 'shop.test', 91));
console.log('date changed:', check([{ ...shop, lastDay: 9999 }, inter], 'shop.test', 91));
console.log('no intermediate:', check([shop], 'shop.test', 50));
console.log('shop signs a bank:', check([fake, shop, inter], 'bank.test', 50));
```

```output
normal: OK
other host: wrong name
day 91: shop.test has expired
date changed: bad signature on shop.test
no intermediate: unknown issuer Inter
shop signs a bank: shop.test may not sign others
```

**What differs between the languages.** The trust store is not the same everywhere. Java reads its own file, `cacerts`, which some Linux packages fill from the system. Node.js has a built-in list of roots. On Linux, Go and Python's `ssl` normally use the store of the system, but the popular Python package `requests` brings its own list (`certifi`). So a company CA that you add to the system works in one program and fails in another.

## What goes wrong
- **The intermediate is missing.** The server sends only its own certificate. Many browsers find the missing one. Java does not by default, and Go on Linux and often curl do not either. They report an unknown issuer. Send the full chain without the root.
- **The certificate expires.** Renewal failed, or the new file is there but the server was not reloaded. Alert on the days that visitors really see.
- **Checks are switched off.** `verify=False` or `curl -k` accepts every certificate, also that of an attacker. Add the right CA in its place.
- **An HMAC is compared with `==`.** The comparison may stop at the first different byte, and the time gives a hint. Use `hmac.compare_digest` or `MessageDigest.isEqual`.
- **A valid certificate is read as "honest site".** It proves control of the name. A phishing site can have one too.

## One level deeper
**The certificate is public, so it proves nothing alone.** Anybody can copy it from the server. In the [[tls-handshake]] the server therefore signs the messages of this connection. Only the owner of the private key can do that.

**Signing is not "encrypting with the private key".** This picture comes from RSA, where both use a power modulo n. ECDSA and Ed25519 have no such step. ECDSA also needs a new secret random number for each signature. If it repeats, the private key can be calculated. This happened with the PlayStation 3 in 2010. Ed25519 computes this number from the key and the message.

**Roots stay offline.** An intermediate does the daily work. If its key leaks, it can be replaced without changing billions of devices. The signature of a root on itself has no value. The root is trusted because it is in the store.

**CAs can fail.** In 2011 attackers broke into DigiNotar and got a false certificate for Google names. Today CAs write new certificates to public logs, called **Certificate Transparency**. Chrome, Safari and Firefox expect a proof from such logs. Watch these logs for your own domain.

**A stolen key stays dangerous until the certificate ends.** The CA can **revoke** a certificate, which means to declare it invalid early. But the signature still fits, so a client must learn this from a separate list, and many programs never look. The better protection is a short life. Public web certificates may be valid for at most 200 days since March 2026, and 47 days from March 2029. So renewal must be automatic.

## Check yourself
? What does a valid signature prove?
! That the owner of the private key signed exactly this message, and that nobody changed it. It does not hide the message.

? What is the difference between an HMAC and a signature?
! An HMAC uses one shared secret, so each side could have made it. A signature is made with a private key and checked with a public one, so it also convinces a third person.

? Why can the owner of a certificate for shop.test not sign one for bank.test?
! The certificate has a field that says it is not a CA. The client checks this for each issuer in the chain and stops.

? A site works in the browser, but your Java service reports that it cannot build a path. What do you check?
! First, whether the server sends the intermediate. Many browsers get it in other ways. Then whether the root is in the trust store of this Java version.
