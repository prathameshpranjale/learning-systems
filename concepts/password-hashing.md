short: A server must check passwords without storing them. It stores the result of a slow, salted one-way function, so that a stolen database does not give away the passwords.
lessons: http-https/4, http-https/7, api-design/3
---
## In plain words
Imagine a paint shop. A customer brings a secret mix of colours, and you keep only a dried sample of the result. When the customer returns and mixes again, you compare the two samples. A thief who steals your samples cannot see the recipe. The thief can only try mixes, one by one, and each takes a long time to dry.

**Password hashing** turns a password into a stored value with a function that is one-way, different for each user, and slow on purpose. At login the server repeats the calculation and compares. Nobody, not even the owner of the server, can read the password back.

## Why it exists
Databases get stolen: through an [[sql-injection|SQL injection]], a lost backup, or an employee. The question is what the thief then holds.

- **Plain text:** everything. Many people use one password for several sites, so their mail account falls too.
- **Encrypted:** the server needs the key to check a login. A thief who is inside the server usually finds the key, and then has all passwords at once.
- **A normal hash such as SHA-256:** you cannot reverse a [[hash-function]], but you can guess. SHA-256 is built to be fast. One good graphics card tests about 22 **billion** guesses per second.

People choose passwords that other people chose before. Lists with a billion real passwords from old leaks are in circulation. So the attacker does not search all possible texts. The attacker hashes the list and looks for matches.

## How it works
Two additions repair the plain hash.

**Salt.** For each user the server creates a random value, for example 16 bytes, and hashes it together with the password. Two users with the same password now have different hashes. A table of hashes computed in advance is useless, and each guess works against one user only. The salt is not secret. It stands next to the hash.

**Cost.** The function repeats its work many times, or fills a lot of memory. One login does not notice 200 milliseconds. An attacker with a billion guesses does. The known functions of this kind are **Argon2id**, **scrypt**, **bcrypt** and **PBKDF2**.

```graph
node Password 0 0 user
node Random salt 0 1
node Slow function 1 0.5
node Stored record 2 0.5 store
Password -> Slow function
Random salt -> Slow function: new per user
Slow function -> Stored record: hash
```

### The stored record
All settings stand in one text, so the server knows how to repeat the calculation:

```
$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>
algorithm, version, memory in KiB, rounds, threads, salt, hash
```

### At login
1. Load the record of this user. Read algorithm, settings and salt from it.
2. Compute the hash of the typed password with the same settings.
3. Compare in constant time: look at every byte, so that the time does not show where the first difference is.
4. If the password is right and the settings are older than today's rule, hash it again with the new settings and save. This is the only moment when the server knows the password.

## Worked example
An attacker has a stolen table with 1,000 users and a list of one billion (10⁹) known passwords. The speeds are rough values for one RTX 4090 card. For bcrypt, a cost of 5 means 2⁵ = 32 rounds, and the card reaches about 180,000 per second. A cost of 12 means 2¹² = 4,096 rounds, which is 128 times more work: 180,000 / 128 = about 1,400 per second.

| Stored as | Guesses per second | One user | All 1,000 users |
|---|---|---|---|
| SHA-256, no salt | 22,000,000,000 | 0.05 s | 0.05 s, one pass fits all |
| SHA-256 with salt | 22,000,000,000 | 0.05 s | 45 s |
| bcrypt, cost 12 | 1,400 | 8 days | 8,300 days, about 23 years |

The **salt** multiplies the work by the number of users. The **cost** multiplies each guess. You need both.

Now your side. If one hash takes 250 ms of processor time, one core checks 4 logins per second, and 8 cores check 32. Know this limit before a big sale starts.

## In code
The program uses **PBKDF2**, because it is the only one of the known functions that the standard libraries of Python, Java, Go and Node all contain. It repeats HMAC-SHA-256, a hash with a key mixed in. The password is the key. To keep the demo quick it uses 1,000 rounds, then raises the rule to 2,000. The real advice is 600,000. The salts are fixed here so that the output is always the same. Real salts come from a secure random generator.

```python
import hashlib, hmac

def record(password, salt, rounds):
    raw = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), rounds, 16)
    return f"pbkdf2-sha256${rounds}${salt}${raw.hex()}"

users = {"asha": record("tiger42", "salt-1", 1000), "ravi": record("tiger42", "salt-2", 1000)}
RULE = 2000                                      # today's rule, higher than last year's

def login(name, password, new_salt):
    _, rounds, salt, _ = users[name].split("$")  # the record says how it was made
    if not hmac.compare_digest(record(password, salt, int(rounds)), users[name]):
        return "refused"
    if int(rounds) < RULE:                       # only now do we know the password
        users[name] = record(password, new_salt, RULE)
        return "ok, record upgraded"
    return "ok"

print("asha", users["asha"])
print("ravi", users["ravi"])
print("wrong password:", login("asha", "tiger43", "salt-3"))
print("right password:", login("asha", "tiger42", "salt-3"))
print("asha", users["asha"])
print("next login:", login("asha", "tiger42", "salt-4"))
```

```java
import java.security.MessageDigest;
import java.util.*;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

public class Main {
    static final int RULE = 2000;                    // today's rule, higher than last year's
    static final Map<String, String> users = new HashMap<>();

    static String record(String password, String salt, int rounds) throws Exception {
        var spec = new PBEKeySpec(password.toCharArray(), salt.getBytes(), rounds, 128); // bits
        byte[] raw = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
            .generateSecret(spec).getEncoded();
        return "pbkdf2-sha256$" + rounds + "$" + salt + "$" + HexFormat.of().formatHex(raw);
    }
    static String login(String name, String password, String newSalt) throws Exception {
        String stored = users.get(name);
        String[] part = stored.split("\\$");         // the record says how it was made
        int rounds = Integer.parseInt(part[1]);
        String typed = record(password, part[2], rounds);
        if (!MessageDigest.isEqual(typed.getBytes(), stored.getBytes())) return "refused";
        if (rounds < RULE) {                         // only now do we know the password
            users.put(name, record(password, newSalt, RULE));
            return "ok, record upgraded";
        }
        return "ok";
    }

    public static void main(String[] args) throws Exception {
        users.put("asha", record("tiger42", "salt-1", 1000));
        users.put("ravi", record("tiger42", "salt-2", 1000));
        System.out.println("asha " + users.get("asha"));
        System.out.println("ravi " + users.get("ravi"));
        System.out.println("wrong password: " + login("asha", "tiger43", "salt-3"));
        System.out.println("right password: " + login("asha", "tiger42", "salt-3"));
        System.out.println("asha " + users.get("asha"));
        System.out.println("next login: " + login("asha", "tiger42", "salt-4"));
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
string hmac(string key, const string& text) {        // two hashes with the key mixed in
    key.resize(64, '\0');                            // our passwords are shorter than one block
    string inner, outer;
    for (char c : key) { inner += char(c ^ 0x36); outer += char(c ^ 0x5c); }
    return sha256(outer + sha256(inner + text));
}
string record(const string& password, const string& salt, int rounds) {
    string u = hmac(password, salt + string("\0\0\0\1", 4)), sum = u;   // PBKDF2, block 1
    for (int i = 1; i < rounds; ++i) {
        u = hmac(password, u);                       // each round needs the one before
        for (size_t j = 0; j < sum.size(); ++j) sum[j] ^= u[j];
    }
    string out = "pbkdf2-sha256$" + std::to_string(rounds) + "$" + salt + "$";
    for (std::uint8_t c : sum.substr(0, 16)) {
        out += "0123456789abcdef"[c >> 4];
        out += "0123456789abcdef"[c & 15];
    }
    return out;
}
bool same(const string& a, const string& b) {        // always looks at every character
    int diff = a.size() != b.size();
    for (size_t i = 0; i < a.size() && i < b.size(); ++i) diff |= a[i] ^ b[i];
    return diff == 0;
}

constexpr int RULE = 2000;                           // today's rule, higher than last year's
std::map<string, string> users;

string login(const string& name, const string& password, const string& new_salt) {
    const string stored = users.at(name);            // the record says how it was made
    size_t a = stored.find('$') + 1, b = stored.find('$', a), c = stored.find('$', b + 1);
    int rounds = std::stoi(stored.substr(a, b - a));
    if (!same(record(password, stored.substr(b + 1, c - b - 1), rounds), stored)) return "refused";
    if (rounds >= RULE) return "ok";
    users[name] = record(password, new_salt, RULE);  // only now do we know the password
    return "ok, record upgraded";
}

int main() {
    users["asha"] = record("tiger42", "salt-1", 1000);
    users["ravi"] = record("tiger42", "salt-2", 1000);
    std::cout << "asha " << users["asha"] << "\n";
    std::cout << "ravi " << users["ravi"] << "\n";
    std::cout << "wrong password: " << login("asha", "tiger43", "salt-3") << "\n";
    std::cout << "right password: " << login("asha", "tiger42", "salt-3") << "\n";
    std::cout << "asha " << users["asha"] << "\n";
    std::cout << "next login: " << login("asha", "tiger42", "salt-4") << "\n";
}
```

```go
package main

import (
	"crypto/pbkdf2"
	"crypto/sha256"
	"crypto/subtle"
	"fmt"
	"strconv"
	"strings"
)

const rule = 2000 // today's rule, higher than last year's

var users = map[string]string{}

func record(password, salt string, rounds int) string {
	raw, err := pbkdf2.Key(sha256.New, password, []byte(salt), rounds, 16)
	if err != nil {
		panic(err)
	}
	return fmt.Sprintf("pbkdf2-sha256$%d$%s$%x", rounds, salt, raw)
}

func login(name, password, newSalt string) string {
	stored := users[name]
	part := strings.Split(stored, "$") // the record says how it was made
	rounds, _ := strconv.Atoi(part[1])
	typed := record(password, part[2], rounds)
	if subtle.ConstantTimeCompare([]byte(typed), []byte(stored)) != 1 {
		return "refused"
	}
	if rounds < rule { // only now do we know the password
		users[name] = record(password, newSalt, rule)
		return "ok, record upgraded"
	}
	return "ok"
}

func main() {
	users["asha"] = record("tiger42", "salt-1", 1000)
	users["ravi"] = record("tiger42", "salt-2", 1000)
	fmt.Println("asha", users["asha"])
	fmt.Println("ravi", users["ravi"])
	fmt.Println("wrong password:", login("asha", "tiger43", "salt-3"))
	fmt.Println("right password:", login("asha", "tiger42", "salt-3"))
	fmt.Println("asha", users["asha"])
	fmt.Println("next login:", login("asha", "tiger42", "salt-4"))
}
```

```js
const crypto = require('crypto');

const RULE = 2000;                              // today's rule, higher than last year's

function record(password, salt, rounds) {
  const raw = crypto.pbkdf2Sync(password, salt, rounds, 16, 'sha256');
  return `pbkdf2-sha256$${rounds}$${salt}$${raw.toString('hex')}`;
}
const users = new Map([
  ['asha', record('tiger42', 'salt-1', 1000)],
  ['ravi', record('tiger42', 'salt-2', 1000)],
]);

function same(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function login(name, password, newSalt) {
  const stored = users.get(name);
  const [, rounds, salt] = stored.split('$');   // the record says how it was made
  if (!same(record(password, salt, Number(rounds)), stored)) return 'refused';
  if (Number(rounds) < RULE) {                  // only now do we know the password
    users.set(name, record(password, newSalt, RULE));
    return 'ok, record upgraded';
  }
  return 'ok';
}

console.log('asha', users.get('asha'));
console.log('ravi', users.get('ravi'));
console.log('wrong password:', login('asha', 'tiger43', 'salt-3'));
console.log('right password:', login('asha', 'tiger42', 'salt-3'));
console.log('asha', users.get('asha'));
console.log('next login:', login('asha', 'tiger42', 'salt-4'));
```

```output
asha pbkdf2-sha256$1000$salt-1$dc20598ceb44758846038c6d9abf3926
ravi pbkdf2-sha256$1000$salt-2$9d1edffc34a7ebe30b8f7a6951ea3b55
wrong password: refused
right password: ok, record upgraded
asha pbkdf2-sha256$2000$salt-3$00336594d854c58d3d4ad77046f308a8
next login: ok
```

**What differs between the languages.** The length is in bytes everywhere except in Java, where `PBEKeySpec` wants **bits**. In Node, `pbkdf2Sync` blocks the [[event-loop]], so a server must use the version with a callback. Go has PBKDF2 in its standard library since version 1.24. C++ has no such functions, so this program builds SHA-256, HMAC and PBKDF2 itself, to show the inside. In real C++ code use libsodium. For Argon2id or bcrypt you need a package in most languages.

## What goes wrong
- **Bcrypt cuts long input.** It reads only the first 72 bytes. In 2024 Okta reported that it had hashed user ID + username + password together with bcrypt, to make a key for its login cache. With a username of 52 characters or more, no byte of the password was left inside the limit, and under certain conditions a login passed without a check of the password.
- **One salt for everybody.** Then equal passwords have equal hashes again, and one pass attacks all users. Libraries create a random salt by themselves. Let them do it.
- **Logins as an attack.** Each request costs 200 ms of processor time and some memory. A few hundred false logins per second stop the server. Put [[rate-limiting]] in front, and limit how many hashes run at once.
- **The answer time tells who exists.** If an unknown name returns in 2 ms and a known one in 200 ms, an attacker can collect valid names. For an unknown name, hash against a fixed dummy record.

| Choose | Minimum settings (OWASP) |
|---|---|
| Argon2id, the first choice | 19 MiB memory, 2 rounds, 1 thread |
| scrypt | N = 2¹⁷, r = 8, p = 1, which uses 128 MiB |
| bcrypt, for existing systems | Cost 10 or more, at most 72 bytes of password |
| PBKDF2, when a rule demands FIPS, the US government standard | 600,000 rounds with HMAC-SHA-256 |

## One level deeper
**Why memory matters.** PBKDF2 needs almost no memory, so a graphics card runs thousands of copies side by side. Argon2id fills megabytes and reads them again in an order that is hard to shortcut. A card with 24 GB has room for only about 1,200 copies of 19 MiB, however many small cores it has. The attacker loses most of the advantage over your server.

**Pepper.** A pepper is a secret key that is mixed in for all users and kept **outside** the database, for example in a key service. A thief with only the database cannot even start to guess. It never replaces the salt.

**Who uses what.** Django uses PBKDF2 by default and raises the rounds with its releases: 1,200,000 in version 6.0 and 1,500,000 in 6.1. PostgreSQL stores passwords for its own users with SCRAM-SHA-256, which contains PBKDF2 with 4,096 rounds by default. So choose long random ones for database users.

**When a fast hash is right.** An API key or a session ID with 128 or more random bits is on no list, and nobody can guess it. SHA-256 is enough there, and it is quick enough for every request. Slowness protects **weak** secrets only.

## Check yourself
? Why do you hash passwords and not encrypt them?
! Encryption can be reversed with the key, and the server would need this key all the time. A thief with server and key gets all passwords. The server never needs the password back, only a yes or no, and a hash is enough for that.

? The salt is stored in clear text next to the hash. What is it good for then?
! It makes each user a separate problem. Equal passwords get different hashes, tables made in advance do not work, and each guess tests only one user.

? You want to move 2 million users from bcrypt cost 8 to Argon2id. You do not know their passwords. How?
! Upgrade at login: check with bcrypt, then store an Argon2id record. For users who do not come back, you can wrap the old value: store Argon2id of the bcrypt hash and mark the record so that the login does both steps. This protects everybody at once.

? After a change to stronger settings, the login page takes 6 seconds at nine in the morning, and the processors are at 100%. What happened?
! Each hash now costs more, and everybody logs in at the same time. If one hash takes 500 ms, 8 cores do only 16 per second, and the rest wait. Measure the time per hash on the real servers, lower the cost to what the peak allows, or add cores for logins.
