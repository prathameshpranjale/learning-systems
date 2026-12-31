short: Symmetric encryption uses one shared key and is fast. Public-key cryptography uses a key pair and lets strangers agree on a key or prove who they are. HTTPS uses the second to start and the first for the data.
lessons: http-https/8, http-https/2, http-https/19
---
## In plain words
Two people can share a locked box if both have the same key. This is quick, but how does the second person get the key? If you post it, the postman can copy it.

A letter box is different. Everybody can put a letter in, and only the owner can open it.

**Symmetric encryption** is the locked box: the same secret key locks and unlocks. **Public-key cryptography** is the letter box: a **public key** that everybody may know, and a matching **private key** that never leaves its owner. Real systems use the second kind for a short moment, to agree on a key for the first kind.

## Why it exists
For most of history there was only the locked box. It has two problems.

- **Distribution.** Both sides need the same key before the first message. You cannot send it over the line that you want to protect.
- **Number of keys.** If each pair among n people needs its own key, that is n × (n - 1) / 2 keys. For 1,000 people it is 499,500.

A browser visits shops that it has never seen before. No secret was shared earlier. In 1976 Whitfield Diffie and Martin Hellman published a way to agree on a secret in public. RSA followed soon after. HTTPS, SSH keys and signed updates all depend on this idea.

## How it works
### Symmetric: fast, one key
**AES** is the usual cipher. It takes blocks of 16 bytes and mixes them with the key in 10 to 14 rounds. Processors have special instructions for it, so one core encrypts gigabytes per second. ChaCha20 is the common choice where these instructions are missing.

A cipher alone hides the text but does not detect changes. So modern systems use a mode such as AES-GCM, which does two things:

- **It hides the text.** AES encrypts a counter, not the text. The counter starts from a **nonce**, a number that may be used only once per key. The result is a row of bytes that looks random, the **key stream**. XOR combines it with the text bit by bit, and the same XOR again gives the text back.
- **It adds a tag.** This is a check value that only somebody with the key can compute. The receiver computes it again and rejects the message if one bit differs.

### Public key: slow, two keys
The pair rests on a calculation that is easy in one direction and very hard in the other. Multiplying two large primes is easy, finding them from the product is not. RSA uses this. Raising a number to a power modulo p (keep only the remainder after a division by p) is easy, finding the exponent is not. **Diffie-Hellman** uses that.

A key pair can do three different jobs:

| Job | Who uses which key | Example |
|---|---|---|
| Agree on a secret | Own private key + public key of the other side | X25519 |
| Encrypt to one person | Sender uses the receiver's public key | RSA-OAEP |
| Sign | Owner signs with the private key, all others check | ECDSA, see [[digital-signature]] |

### Together
```seq
Browser -> Server: my public value (new for this connection)
Server --> Browser: my public value (new too), signed
note: Both compute the same secret, which was never sent
note: A hash-based function turns the secret into AES keys
Browser -> Server: request, encrypted with AES-GCM
Server --> Browser: response, encrypted with AES-GCM
```

The secret is not used directly. A function built on a [[hash-function]] derives several keys from it, one for each direction. See [[tls-handshake]] for all messages.

## Worked example
Diffie-Hellman with small numbers. Everybody may know p = 47 and g = 5. Asha chooses a = 10, Ben chooses b = 11. Both keep their number secret.

| Step | Calculation | Result |
|---|---|---|
| Asha: squares | 5² = 25, 5⁴ = 25² mod 47 = 14, 5⁸ = 14² mod 47 = 8 | |
| Asha: 10 = 8 + 2 | 5⁸ × 5² = 8 × 25 = 200, mod 47 | sends A = **12** |
| Ben | 5^11 mod 47 | sends B = **13** |
| Asha computes B^10 | 13² = 28, 13⁴ = 32, 13⁸ = 37, then 37 × 28 mod 47 | **2** |
| Ben computes A^11 | 12^11 mod 47 | **2** |

Both get 2, because (g^b)^a and (g^a)^b are the same number. The listener saw 47, 5, 12 and 13.

Asha needs 4 multiplications for the power 10. For an exponent of 256 bits it is a few hundred. The listener must find the exponent. Here 46 tries are enough. With real sizes, no known method on today's computers finishes.

Why not use public keys for all data? RSA with 2,048 bits takes at most 190 bytes per operation with OAEP-SHA-256, the usual way to add random padding. One megabyte needs 1,048,576 / 190, or about 5,519 operations, and each decryption takes a large part of a millisecond. AES does the same megabyte in well under a millisecond.

## In code
The whole path in small: agree on a secret, encrypt, detect a change. **This is a toy.** The prime has 31 bits, and the mixing function is not secure. Never use it for real data. The last step shows a real mistake, the same nonce used twice.

```python
P, G = 2147483647, 7          # a real group has 256 bits (curve) or 2,048 bits and more

def mix(h, v):                # toy, stands in for a real hash
    h = (h ^ v) * 16777619 % 2**32
    return h ^ (h >> 15)

def crypt(key, nonce, data):  # XOR with a key stream: the same call encrypts and decrypts
    start = mix(mix(2166136261, key), nonce)
    return bytes(b ^ (mix(start, i) & 255) for i, b in enumerate(data))

def tag(key, nonce, data):    # only somebody with the key can compute this
    h = mix(mix(84696351, key), nonce)
    for b in data:
        h = mix(h, b)
    return h

def open_box(key, nonce, box, t):
    if tag(key, nonce, box) != t:
        return "rejected"
    return crypt(key, nonce, box).decode()

a, b = 123456789, 987654321                   # private, never sent
A, B = pow(G, a, P), pow(G, b, P)             # public
print("sent in public:", A, B)
key_a, key_b = pow(B, a, P), pow(A, b, P)
print("same secret:", "yes" if key_a == key_b else "no")

box = crypt(key_a, 1, b"meet at 9")
t = tag(key_a, 1, box)
print("on the wire:", box.hex())
print("Ben reads:", open_box(key_b, 1, box, t))
print("wrong key:", open_box(key_b + 1, 1, box, t))
changed = box[:-1] + bytes([box[-1] ^ 1])
print("one bit changed:", open_box(key_b, 1, changed, t))

second = crypt(key_a, 1, b"meet at 7")        # mistake: nonce 1 again
print("nonce used twice, XOR of both:", bytes(x ^ y for x, y in zip(box, second)).hex())
```

```java
import java.math.BigInteger;
import java.util.HexFormat;

public class Main {
    // A real group has 256 bits (curve) or 2,048 bits and more
    static final BigInteger P = BigInteger.valueOf(2147483647), G = BigInteger.valueOf(7);

    static int mix(int h, int v) {                // toy, stands in for a real hash
        h = (h ^ v) * 16777619;                   // int overflow is the same as mod 2^32
        return h ^ (h >>> 15);
    }
    // XOR with a key stream: the same call encrypts and decrypts
    static byte[] crypt(int key, int nonce, byte[] data) {
        int start = mix(mix(0x811C9DC5, key), nonce);
        byte[] out = new byte[data.length];
        for (int i = 0; i < data.length; i++) out[i] = (byte) (data[i] ^ mix(start, i));
        return out;
    }
    static int tag(int key, int nonce, byte[] data) { // only somebody with the key can compute this
        int h = mix(mix(84696351, key), nonce);
        for (byte b : data) h = mix(h, b & 255);
        return h;
    }
    static String open(int key, int nonce, byte[] box, int t) {
        return tag(key, nonce, box) != t ? "rejected" : new String(crypt(key, nonce, box));
    }

    public static void main(String[] args) {
        BigInteger a = BigInteger.valueOf(123456789), b = BigInteger.valueOf(987654321); // private
        BigInteger A = G.modPow(a, P), B = G.modPow(b, P);                               // public
        System.out.println("sent in public: " + A + " " + B);
        int keyA = B.modPow(a, P).intValue(), keyB = A.modPow(b, P).intValue();
        System.out.println("same secret: " + (keyA == keyB ? "yes" : "no"));

        var hex = HexFormat.of();
        byte[] box = crypt(keyA, 1, "meet at 9".getBytes());
        int t = tag(keyA, 1, box);
        System.out.println("on the wire: " + hex.formatHex(box));
        System.out.println("Ben reads: " + open(keyB, 1, box, t));
        System.out.println("wrong key: " + open(keyB + 1, 1, box, t));
        byte[] changed = box.clone();
        changed[8] ^= 1;
        System.out.println("one bit changed: " + open(keyB, 1, changed, t));

        byte[] second = crypt(keyA, 1, "meet at 7".getBytes());  // mistake: nonce 1 again
        for (int i = 0; i < 9; i++) second[i] ^= box[i];
        System.out.println("nonce used twice, XOR of both: " + hex.formatHex(second));
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <string>
using u32 = std::uint32_t;
using u64 = std::uint64_t;

constexpr u64 P = 2147483647, G = 7;   // a real group has 256 bits (curve) or 2,048 and more

u64 power(u64 base, u64 e) {           // square and multiply
    u64 r = 1;
    for (; e; e >>= 1, base = base * base % P) if (e & 1) r = r * base % P;
    return r;
}
u32 mix(u32 h, u32 v) {                // toy, stands in for a real hash
    h = (h ^ v) * 16777619u;           // unsigned overflow is the same as mod 2^32
    return h ^ (h >> 15);
}
// XOR with a key stream: the same call encrypts and decrypts
std::string crypt(u32 key, u32 nonce, std::string data) {
    u32 start = mix(mix(2166136261u, key), nonce), i = 0;
    for (char& c : data) c = static_cast<char>(c ^ mix(start, i++));
    return data;
}
u32 tag(u32 key, u32 nonce, const std::string& data) {  // only somebody with the key can do this
    u32 h = mix(mix(84696351u, key), nonce);
    for (unsigned char c : data) h = mix(h, c);
    return h;
}
std::string open(u32 key, u32 nonce, const std::string& box, u32 t) {
    return tag(key, nonce, box) != t ? "rejected" : crypt(key, nonce, box);
}
std::string hex(const std::string& s) {
    std::string out, digits = "0123456789abcdef";
    for (unsigned char c : s) (out += digits[c >> 4]) += digits[c & 15];
    return out;
}

int main() {
    u64 a = 123456789, b = 987654321;                   // private, never sent
    u64 A = power(G, a), B = power(G, b);               // public
    std::cout << "sent in public: " << A << " " << B << "\n";
    u32 key_a = static_cast<u32>(power(B, a)), key_b = static_cast<u32>(power(A, b));
    std::cout << "same secret: " << (key_a == key_b ? "yes" : "no") << "\n";
    std::string box = crypt(key_a, 1, "meet at 9");
    u32 t = tag(key_a, 1, box);
    std::cout << "on the wire: " << hex(box) << "\nBen reads: " << open(key_b, 1, box, t)
              << "\nwrong key: " << open(key_b + 1, 1, box, t) << "\n";
    std::string changed = box, second = crypt(key_a, 1, "meet at 7");  // mistake: nonce 1 again
    changed[8] ^= 1;
    std::cout << "one bit changed: " << open(key_b, 1, changed, t) << "\n";
    for (int i = 0; i < 9; ++i) second[i] ^= box[i];
    std::cout << "nonce used twice, XOR of both: " << hex(second) << "\n";
}
```

```go
package main

import (
	"fmt"
	"math/big"
)

var P, G = big.NewInt(2147483647), big.NewInt(7) // a real group has 2,048 bits and more

func mix(h, v uint32) uint32 { // toy, stands in for a real hash
	h = (h ^ v) * 16777619 // unsigned overflow is the same as mod 2^32
	return h ^ h>>15
}

func crypt(key, nonce uint32, data string) string { // XOR: the same call encrypts and decrypts
	start, out := mix(mix(2166136261, key), nonce), []byte(data)
	for i := range out {
		out[i] ^= byte(mix(start, uint32(i)))
	}
	return string(out)
}

func tag(key, nonce uint32, data string) uint32 { // only somebody with the key can compute this
	h := mix(mix(84696351, key), nonce)
	for _, b := range []byte(data) {
		h = mix(h, uint32(b))
	}
	return h
}

func open(key, nonce uint32, box string, t uint32) string {
	if tag(key, nonce, box) != t {
		return "rejected"
	}
	return crypt(key, nonce, box)
}

func main() {
	a, b := big.NewInt(123456789), big.NewInt(987654321)         // private, never sent
	A, B := new(big.Int).Exp(G, a, P), new(big.Int).Exp(G, b, P) // public
	fmt.Println("sent in public:", A, B)
	keyA := uint32(new(big.Int).Exp(B, a, P).Uint64())
	keyB := uint32(new(big.Int).Exp(A, b, P).Uint64())
	fmt.Println("same secret:", map[bool]string{true: "yes", false: "no"}[keyA == keyB])
	box := crypt(keyA, 1, "meet at 9")
	t := tag(keyA, 1, box)
	fmt.Printf("on the wire: %x\nBen reads: %s\n", box, open(keyB, 1, box, t))
	fmt.Println("wrong key:", open(keyB+1, 1, box, t))
	xor := []byte(crypt(keyA, 1, "meet at 7")) // mistake: nonce 1 again
	for i := range xor {
		xor[i] ^= box[i]
	}
	fmt.Println("one bit changed:", open(keyB, 1, box[:8]+string([]byte{box[8] ^ 1}), t))
	fmt.Printf("nonce used twice, XOR of both: %x\n", xor)
}
```

```js
const P = 2147483647n, G = 7n;       // a real group has 256 bits (curve) or 2,048 bits and more

function power(base, e) {            // square and multiply
  let r = 1n;
  for (; e; e >>= 1n, base = base * base % P) if (e & 1n) r = r * base % P;
  return r;
}
function mix(h, v) {                 // toy, stands in for a real hash
  h = Math.imul(h ^ v, 16777619);    // multiplies in 32 bits, a normal * would lose digits
  return h ^ (h >>> 15);
}
// XOR with a key stream: the same call encrypts and decrypts
function crypt(key, nonce, data) {
  const start = mix(mix(2166136261, key), nonce);
  return Buffer.from(data.map((b, i) => b ^ mix(start, i)));
}
function tag(key, nonce, data) {     // only somebody with the key can compute this
  return data.reduce((h, b) => mix(h, b), mix(mix(84696351, key), nonce));
}

function open(key, nonce, box, t) {
  return tag(key, nonce, box) !== t ? 'rejected' : crypt(key, nonce, box).toString();
}

const a = 123456789n, b = 987654321n;               // private, never sent
const A = power(G, a), B = power(G, b);             // public
console.log(`sent in public: ${A} ${B}`);
const keyA = Number(power(B, a)), keyB = Number(power(A, b));
console.log('same secret:', keyA === keyB ? 'yes' : 'no');

const box = crypt(keyA, 1, Buffer.from('meet at 9'));
const t = tag(keyA, 1, box);
console.log('on the wire:', box.toString('hex'));
console.log('Ben reads:', open(keyB, 1, box, t));
console.log('wrong key:', open(keyB + 1, 1, box, t));
const changed = Buffer.from(box);
changed[8] ^= 1;
console.log('one bit changed:', open(keyB, 1, changed, t));

const second = crypt(keyA, 1, Buffer.from('meet at 7'));   // mistake: nonce 1 again
console.log('nonce used twice, XOR of both:', second.map((x, i) => x ^ box[i]).toString('hex'));
```

```output
sent in public: 510444705 1018773341
same secret: yes
on the wire: 46fdb4cad705e92aaa
Ben reads: meet at 9
wrong key: rejected
one bit changed: rejected
nonce used twice, XOR of both: 00000000000000000e
```

**What differs between the languages.** Python and JavaScript (`BigInt`) have large integers in the language, Java and Go have them in the library, and C++ has none, so this prime fits in 64-bit multiplication on purpose. For real work use `javax.crypto`, Go's `crypto` packages, `node:crypto`, the `cryptography` package for Python, or OpenSSL or libsodium for C++.

## What goes wrong
- **The nonce repeats.** The same key and nonce give the same key stream. In the last output line, the XOR of two messages is zero wherever they are equal, so the listener learns about the text without a key. With AES-GCM a repeat also helps to forge tags. Count, or let the library choose.
- **Nobody checks the public key.** An attacker in the middle can give each side their own public value. Both sides then share a secret, with the attacker. A certificate or a known fingerprint must prove whose key it is.
- **The same input gives the same output.** AES in ECB mode encrypts equal blocks to equal blocks, so patterns stay visible. Use AES-GCM or ChaCha20-Poly1305.
- **The private key is in the repository.** Deleting the file does not help, because the history keeps it. Replace the key.
- **Encoding is taken for encryption.** Base64 has no key.

## One level deeper
**TLS 1.3 does not encrypt a secret with the server's public key.** Older versions could do it with RSA. If the private key was stolen years later, all recorded traffic could be read. TLS 1.3 makes new Diffie-Hellman values for each connection and throws them away. This property is **forward secrecy**. The long-lived key only signs.

**Curves make keys small.** The same idea works with points of an elliptic curve. An X25519 public key has 32 bytes. An RSA key of similar strength (about 128 bits) needs about 3,072 bits, which is 384 bytes.

**Quantum computers hit the two kinds differently.** A large one would break RSA and all Diffie-Hellman forms above. AES with 256 bits would stay strong. Someone can record traffic today and wait. So browsers already combine X25519 with a new method, ML-KEM-768. The price is size: its public key has 1,184 bytes.

**Files work like this too.** Tools encrypt the file once with a random symmetric key, and then encrypt this small key for each receiver.

## Check yourself
? What is the main difference between symmetric and public-key cryptography?
! Symmetric encryption uses one secret key on both sides and is fast. Public-key cryptography uses a pair: the public key may be known, the private key stays with its owner. It is slow, so it handles only small values.

? Why does HTTPS use both?
! The browser and the server share no secret before. Public-key methods let them agree on one and prove who the server is. Then AES or ChaCha20 protects the data at full speed.

? In Diffie-Hellman the listener sees p, g and both public values. Why is that not enough?
! The secret needs one of the private exponents. Finding an exponent from the public value is the hard direction, and with real sizes no known method on today's computers can do it.

? Is Diffie-Hellman alone safe against an attacker who can change messages?
! No. The attacker does one exchange with each side and passes the data on. The public value must be signed by a key that the other side trusts.

? A team encrypts two backups with AES-GCM, the same key and a fixed nonce. What is the danger?
! Both use the same key stream. The XOR of the two files shows where they are equal and how they differ, and tags can be forged. Each encryption needs a new nonce.
