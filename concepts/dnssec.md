short: DNSSEC signs DNS records, so a resolver can detect a false answer. DoT and DoH encrypt the question on its way to the resolver, so that others cannot read it.
lessons: dns/10, dns/3, dns/16
---
## In plain words
You receive a letter from an office. Two worries are possible. Somebody may have **changed** the letter. A signature helps here: you compare it with one that you trust. Or somebody may have **read** the letter on its way. A closed envelope helps here. The signature does not hide the text, and the envelope does not prove who wrote it.

**DNSSEC** is the signature: the owner of a zone signs its records, and a resolver checks them. **DoT** (DNS over TLS) and **DoH** (DNS over HTTPS) are the envelope: they encrypt the path between you and your resolver.

## Why it exists
Classic DNS has no protection. Questions and answers travel as readable UDP packets, and the first answer that looks right wins. Two attacks follow:

- **A false answer.** An attacker sends a forged reply to a resolver before the real one arrives. The resolver stores it and gives it to all of its users. This is **cache poisoning**.
- **Listening.** Everyone on the path, for example the owner of the Wi-Fi, sees every name that you look up.

One tool cannot solve both. Encryption to the resolver does not help if the resolver itself was given a false answer. A signature does not help against listeners. So there are two separate techniques, on two separate parts of the path.

```graph
node Laptop 0 0 user
node Resolver 1 0
node Authoritative 2 0 store
Laptop -> Resolver: DoT, DoH: encrypted
Authoritative -> Resolver: DNSSEC: signed
```

## How it works
DNSSEC uses a [[digital-signature|digital signature]] for each record set. The zone owner signs with a private key. Everybody can check with the public key. That leaves one question: how do you know that the public key is real? The answer follows the [[dns-delegation|delegation]] of the zones. Each upper zone confirms the key of the zone below.

```graph
node Trust anchor 0 0 user
node Root key 1 0
node .com key 2 0
node example.com key 3 0
node A record 3 1 store
Trust anchor -> Root key: hash
Root key -> .com key: signs DS
.com key -> example.com key: signs DS
example.com key -> A record: signs
```

| Record | Content | Where it is |
|---|---|---|
| `DNSKEY` | public keys of the zone | in the zone |
| `RRSIG` | signature of one record set, with a start and an end date | in the zone |
| `DS` | hash of the key of the lower zone | in the **upper** zone |
| `NSEC`, `NSEC3` | signed proof that something does not exist | in the zone |

A resolver that checks signatures is a **validating resolver**. It does this:

1. It starts with the **trust anchor**, a hash of the root key that came with the software.
2. It fetches the root key and compares its hash.
3. With this key it checks the signature of the `DS` record of `.com`.
4. The `DS` must be the hash of the `.com` key. Repeat for the next zone.
5. The last key checks the record that you asked for.

The result has one of three states:

- **Secure**: the whole chain fits. The reply carries the flag `ad` (authentic data).
- **Bogus**: something does not fit. The client gets `SERVFAIL` and no address.
- **Insecure**: an upper zone proves with a signature that there is **no** `DS`. The zone is simply not signed, and the answer is used as in classic DNS.

### DoT and DoH
DoT makes a [[tls-handshake|TLS connection]] to the resolver on port 853. DoH sends the question inside an HTTPS request on port 443. The protection is equal, but a network can see and block port 853, while DoH looks like any other web traffic.

## Worked example
A team changes the key of `example.com`. The `DS` record at the registry has a TTL of one day. The team replaces key and `DS` at the same moment, Monday at 12:00.

| Time | Resolver X stored the old `DS` on Monday at 11:00 | Resolver Y has nothing stored |
|---|---|---|
| Monday 13:00 | old `DS`, fetches the new key: bogus | new `DS`, new key: secure |
| Tuesday 10:59 | still bogus | secure |
| Tuesday 11:01 | the `DS` copy has ended: secure | secure |

For up to 24 hours some users cannot reach the domain at all, while others see no problem. The safe order needs both keys for some time:

```timeline
unit days
DNSKEY old: 0-5 published
DNSKEY new: 0-8 published next to the old one
DS: 0-2 old; 2-8 new
Copies of the old DS: 0-3 may still exist
```

Publish the new key first. Change the `DS` when all caches have the new key set. Remove the old key when no copy of the old `DS` can exist any more.

## In code
This simulation walks the chain for four cases. It uses toy RSA keys of 25 bits and a toy hash, so that the numbers fit into normal integers. **It is not secure**, but the checks happen in the real order. Each zone has one key here.

```python
E = 17        # the public exponent, the same for every key
KEYS = {      # name: (modulus = public key, private exponent)
    "root": (28267051, 18283553), "com": (30927979, 3637233),
    "example.com": (22069513, 11678849), "new key": (24034007, 2826353),
}

def digest(text):                         # FNV-1a, 32 bits. Real DNSSEC uses SHA-256
    h = 2166136261
    for byte in str(text).encode():
        h = (h ^ byte) * 16777619 % 2**32
    return h

def link(zone, text, key):                # one zone: its public key, a record, a signature
    n, private = KEYS[key]
    return [zone, n, text, pow(digest(text) % n, private, n)]

def ds(key):
    return str(digest(KEYS[key][0]))

def chain(ds_of_example, signer):
    return [link("root", "com DS " + ds("com"), "root"),
            link("com", "example.com DS " + ds_of_example, "com"),
            link("example.com", "www.example.com A 192.0.2.10", signer)]

def validate(links):
    expected = ds("root")                 # the trust anchor
    for zone, n, text, signature in links:
        if str(digest(n)) != expected:
            return f"BOGUS: key of {zone} does not fit DS"
        if pow(signature, E, n) != digest(text) % n:
            return f"BOGUS: wrong signature in {zone}"
        name, kind, value = text.split()
        if kind == "A":
            return "SECURE: " + value
        if value == "none":
            return f"INSECURE: {name} is not signed, answer used"
        expected = value                  # the DS must fit the key of the next zone

good = ds("example.com")
forged = chain(good, "example.com")
forged[2][2] = "www.example.com A 203.0.113.66"    # changed on the way, signature kept
print("untouched  ", validate(chain(good, "example.com")))
print("changed    ", validate(forged))
print("key swapped", validate(chain(good, "new key")))
print("no DS      ", validate(chain("none", "example.com")))
```

```java
import java.math.BigInteger;
import java.util.*;

public class Main {
    record Key(long n, long secret) {}                 // n = modulus = public key
    record Link(String zone, long n, String text, long signature) {}

    static final long E = 17;                          // the same for every key
    static final Key ROOT = new Key(28267051, 18283553), COM = new Key(30927979, 3637233),
        EXAMPLE = new Key(22069513, 11678849), NEW = new Key(24034007, 2826353);

    static long digest(String text) {      // FNV-1a, 32 bits. Real DNSSEC uses SHA-256
        long h = 2166136261L;
        for (char c : text.toCharArray()) h = ((h ^ c) * 16777619L) & 0xffffffffL;
        return h;
    }
    static long power(long b, long exponent, long n) {
        return BigInteger.valueOf(b)
            .modPow(BigInteger.valueOf(exponent), BigInteger.valueOf(n)).longValue();
    }
    static Link link(String zone, String text, Key k) {
        return new Link(zone, k.n(), text, power(digest(text), k.secret(), k.n()));
    }
    static String ds(long n) { return "" + digest("" + n); }
    static List<Link> chain(String dsOfExample, String answer, Key signer) {
        return List.of(link("root", "com DS " + ds(COM.n()), ROOT),
            link("com", "example.com DS " + dsOfExample, COM),
            link("example.com", "www.example.com A " + answer, signer));
    }

    static String validate(List<Link> links) {
        String want = ds(ROOT.n());                    // the trust anchor
        for (Link l : links) {
            if (!ds(l.n()).equals(want)) return "BOGUS: key of " + l.zone() + " does not fit DS";
            if (power(l.signature(), E, l.n()) != digest(l.text()) % l.n())
                return "BOGUS: wrong signature in " + l.zone();
            String[] f = l.text().split(" ");          // name, type, value
            if (f[1].equals("A")) return "SECURE: " + f[2];
            if (f[2].equals("none")) return "INSECURE: " + f[0] + " is not signed, answer used";
            want = f[2];                           // must fit the key of the next zone
        }
        return "";
    }
    public static void main(String[] args) {
        String good = ds(EXAMPLE.n()), ip = "192.0.2.10";
        var forged = new ArrayList<>(chain(good, ip, EXAMPLE));
        Link old = forged.removeLast();                // changed on the way, signature kept
        forged.add(new Link(old.zone(), old.n(), old.text().replace(ip, "203.0.113.66"),
            old.signature()));
        System.out.println("untouched   " + validate(chain(good, ip, EXAMPLE)));
        System.out.println("changed     " + validate(forged));
        System.out.println("key swapped " + validate(chain(good, ip, NEW)));
        System.out.println("no DS       " + validate(chain("none", ip, EXAMPLE)));
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>
using Str = std::string;
using Num = std::uint64_t;

struct Key { Num n, secret; };                         // n = modulus = public key
struct Link { Str zone; Num n; Str text; Num signature; };
const Num E = 17;                                      // the same for every key
const Key ROOT{28267051, 18283553}, COM{30927979, 3637233},
    EXAMPLE{22069513, 11678849}, NEW{24034007, 2826353};
Num digest(const Str& text) {              // FNV-1a, 32 bits. Real DNSSEC uses SHA-256
    std::uint32_t h = 2166136261u;
    for (unsigned char c : text) h = (h ^ c) * 16777619u;
    return h;
}
Num power(Num base, Num exponent, Num n) {
    Num result = 1;
    for (base %= n; exponent; exponent >>= 1, base = base * base % n)
        if (exponent & 1) result = result * base % n;
    return result;
}
Link link(const Str& zone, const Str& text, const Key& k) {
    return {zone, k.n, text, power(digest(text), k.secret, k.n)};
}
Str ds(Num n) { return std::to_string(digest(std::to_string(n))); }
std::vector<Link> chain(const Str& ds_of_example, const Key& signer) {
    return {link("root", "com DS " + ds(COM.n), ROOT),
            link("com", "example.com DS " + ds_of_example, COM),
            link("example.com", "www.example.com A 192.0.2.10", signer)};
}
Str validate(const std::vector<Link>& links) {
    Str expected = ds(ROOT.n), name, type, value;      // begins with the trust anchor
    for (auto& l : links) {
        if (ds(l.n) != expected) return "BOGUS: key of " + l.zone + " does not fit DS";
        if (power(l.signature, E, l.n) != digest(l.text) % l.n)
            return "BOGUS: wrong signature in " + l.zone;
        std::istringstream(l.text) >> name >> type >> value;
        if (type == "A") return "SECURE: " + value;
        if (value == "none") return "INSECURE: " + name + " is not signed, answer used";
        expected = value;                              // must fit the key of the next zone
    }
    return "";
}
int main() {
    Str good = ds(EXAMPLE.n);
    auto forged = chain(good, EXAMPLE);
    forged[2].text = "www.example.com A 203.0.113.66"; // changed on the way, signature kept
    std::cout << "untouched   " << validate(chain(good, EXAMPLE)) << "\n"
              << "changed     " << validate(forged) << "\n"
              << "key swapped " << validate(chain(good, NEW)) << "\n"
              << "no DS       " << validate(chain("none", EXAMPLE)) << "\n";
}
```

```go
package main

import (
	"fmt"
	"hash/fnv"
	"math/big"
	"strings"
)

type key struct{ n, secret int64 } // n = modulus = public key
type link struct {
	zone, text   string
	n, signature int64
}
const e = 17 // the same for every key
var root, com = key{28267051, 18283553}, key{30927979, 3637233}
var example, other = key{22069513, 11678849}, key{24034007, 2826353}
func digest(text string) int64 { // FNV-1a, 32 bits. Real DNSSEC uses SHA-256
	h := fnv.New32a()
	h.Write([]byte(text))
	return int64(h.Sum32())
}
func power(b, exponent, n int64) int64 {
	return new(big.Int).Exp(big.NewInt(b), big.NewInt(exponent), big.NewInt(n)).Int64()
}
func ds(n int64) string { return fmt.Sprint(digest(fmt.Sprint(n))) }
func sign(zone, text string, k key) link {
	return link{zone, text, k.n, power(digest(text), k.secret, k.n)}
}
func chain(dsOfExample string, signer key) []link {
	return []link{sign("root", "com DS "+ds(com.n), root),
		sign("com", "example.com DS "+dsOfExample, com),
		sign("example.com", "www.example.com A 192.0.2.10", signer)}
}

func validate(links []link) string {
	expected := ds(root.n) // the trust anchor
	for _, l := range links {
		f := strings.Fields(l.text) // name, type, value
		switch {
		case ds(l.n) != expected:
			return "BOGUS: key of " + l.zone + " does not fit DS"
		case power(l.signature, e, l.n) != digest(l.text)%l.n:
			return "BOGUS: wrong signature in " + l.zone
		case f[1] == "A":
			return "SECURE: " + f[2]
		case f[2] == "none":
			return "INSECURE: " + f[0] + " is not signed, answer used"
		}
		expected = f[2] // must fit the key of the next zone
	}
	return ""
}
func main() {
	good := ds(example.n)
	forged := chain(good, example)
	forged[2].text = "www.example.com A 203.0.113.66" // changed on the way, signature kept
	fmt.Println("untouched  ", validate(chain(good, example)))
	fmt.Println("changed    ", validate(forged))
	fmt.Println("key swapped", validate(chain(good, other)))
	fmt.Println("no DS      ", validate(chain("none", example)))
}
```

```js
const E = 17;        // the public exponent, the same for every key
const KEYS = {       // name: [modulus = public key, private exponent]
  root: [28267051, 18283553], com: [30927979, 3637233],
  example: [22069513, 11678849], other: [24034007, 2826353],
};

function digest(text) {                    // FNV-1a, 32 bits. Real DNSSEC uses SHA-256
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}

function power(base, exponent, n) {        // n < 2^26, so every product is exact
  let result = 1;
  for (base %= n; exponent > 0; exponent = Math.floor(exponent / 2), base = base * base % n)
    if (exponent % 2) result = result * base % n;
  return result;
}

const ds = n => String(digest(n));
function link(zone, text, [n, secret]) {   // one zone: its public key, a record, a signature
  return { zone, n, text, signature: power(digest(text), secret, n) };
}
const chain = (dsOfExample, signer) => [
  link('root', 'com DS ' + ds(KEYS.com[0]), KEYS.root),
  link('com', 'example.com DS ' + dsOfExample, KEYS.com),
  link('example.com', 'www.example.com A 192.0.2.10', signer)];

function validate(links) {
  let expected = ds(KEYS.root[0]);         // the trust anchor
  for (const { zone, n, text, signature } of links) {
    if (ds(n) !== expected) return `BOGUS: key of ${zone} does not fit DS`;
    if (power(signature, E, n) !== digest(text) % n) return `BOGUS: wrong signature in ${zone}`;
    const [name, type, value] = text.split(' ');
    if (type === 'A') return 'SECURE: ' + value;
    if (value === 'none') return `INSECURE: ${name} is not signed, answer used`;
    expected = value;                      // the DS must fit the key of the next zone
  }
}

const good = ds(KEYS.example[0]);
const forged = chain(good, KEYS.example);
forged[2].text = 'www.example.com A 203.0.113.66';   // changed on the way, signature kept
console.log('untouched  ', validate(chain(good, KEYS.example)));
console.log('changed    ', validate(forged));
console.log('key swapped', validate(chain(good, KEYS.other)));
console.log('no DS      ', validate(chain('none', KEYS.example)));
```

```output
untouched   SECURE: 192.0.2.10
changed     BOGUS: wrong signature in example.com
key swapped BOGUS: key of example.com does not fit DS
no DS       INSECURE: example.com is not signed, answer used
```

"Key swapped" stands for two situations that look the same: an attacker who signs with a key of his own, and an owner who changed the key and forgot the `DS`.

**What differs between the languages.** Python integers have no size limit, so `pow(a, b, n)` is enough. JavaScript numbers are exact only up to 2^53, and that is why the toy keys are so small. For real keys use `BigInteger.modPow` in Java, `math/big` in Go and `BigInt` in JavaScript, or better a tested crypto library.

## What goes wrong
| Symptom | Cause | Fix |
|---|---|---|
| `SERVFAIL` for the whole domain, but `dig +cd` gives an answer | The chain is broken, `+cd` switches the check off | Compare the `DS` in the upper zone with the `DNSKEY` |
| It breaks on a day when nobody changed anything | The signatures reached their end date, because the signing job had stopped | Watch the remaining time of the `RRSIG` records |
| It breaks right after a move to another DNS provider | The new provider signs with another key, or not at all, and the old `DS` remains | Remove the `DS` first, wait for its TTL, then move |
| Internal names stop working in the browser | DoH sends the questions to an outside resolver | Set the browser policy of the company |

## One level deeper
**Two keys per zone.** Many zones split the work. The key signing key (KSK) signs only the `DNSKEY` set, and the `DS` holds its hash. The zone signing key (ZSK) signs the other records. So the owner can change the ZSK without asking the registry.

**Proof of absence.** A signed "no" cannot be made in advance for every possible name. `NSEC` signs a gap: "after `a.example.com` comes `m.example.com`, nothing in between". By following the gaps, anybody can list the zone. `NSEC3` uses hashes of the names. Guessing is still possible, and extra hash rounds only cost time, so RFC 9276 demands 0 extra iterations.

**Size.** Signatures make answers larger. An RSA-2048 signature has 256 bytes, an ECDSA P-256 signature only 64. Smaller answers fit into one UDP packet and are less useful for amplification attacks.

**Even the trust anchor changes.** On 11 October 2026 the root zone began to sign with a new key (tag 38696). Resolvers that follow RFC 5011 had learned it before. A validating resolver with only the 2017 key fails for **every** name.

**The subtle point is the last step.** The resolver does the check, and your laptop normally just believes the `ad` flag. On the path between them, DNSSEC protects nothing. DoT or DoH closes this gap against outsiders. A resolver that lies itself is found only if your own machine checks the signatures.

## Check yourself
? Does DNSSEC hide which names you look up?
! No. It signs data and encrypts nothing. DoT and DoH hide the question from the network, but not from the resolver.

? What is a `DS` record, and why is it in the upper zone?
! It is a hash of the key of the lower zone. The upper zone signs it, and so it confirms that key. A key that only confirms itself would prove nothing.

? What happens to a domain without a `DS` record at a resolver that checks signatures?
! It still works. The upper zone proves that there is no `DS`, so the resolver treats the zone as insecure and uses the answer. Only a wrong `DS` leads to an error.

? Some users get "server not found" since this morning, others have no problem. The website is healthy. Yesterday the DNS provider was changed. What do you check?
! Whether an old `DS` record remains at the registry. Resolvers that check signatures reject the new answers, and others accept them. Test with `dig` and `dig +cd`: an answer only with `+cd` confirms it.
