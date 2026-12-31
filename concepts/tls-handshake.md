short: The TLS handshake is the short talk at the start of an HTTPS connection. The two sides agree on secret keys, and the server proves that it really owns the domain name.
lessons: http-https/2, http-https/8, http-https/19, http-https/3
---
## In plain words
You call your bank from a room full of strangers. Everyone can hear you. First you and the clerk use a trick that gives both of you the same secret number, although the listeners hear every word. Then the clerk shows an official ID and signs a note about exactly this call. Now you know that you share a secret, and with whom.

The **TLS handshake** does the same for two programs: on top of a [[tcp-connection]], client and server agree on fresh encryption keys, and the server proves its identity with a certificate and a signature.

## Why it exists
TCP delivers bytes in order, but it protects nothing. Everybody on the path can read them and change them: the Wi-Fi owner, the internet provider, a hacked router.

Encryption needs a key that both sides know. But the client has never met this server. If the server sends the key over the network, the listener has it too. And even with a secret key, one question stays open: a secret shared with **whom**? The handshake must solve both problems in as few round trips as possible.

## How it works
```seq
Client -> Server: ClientHello: random, key share, SNI
Server --> Client: ServerHello: random, key share
note: Both sides compute the same secret. From here on, all is encrypted
Server --> Client: Certificate chain
Server --> Client: CertificateVerify: signature
Server --> Client: Finished
Client -> Server: Finished + first HTTP request
```

### 1. Agree on a secret
Each side picks a random private number and sends a value computed from it, the **key share**. Each side combines its own private number with the other share, and both get the same result. This is Diffie-Hellman, a form of [[public-key-crypto]]. A listener sees both shares and still cannot compute the result.

### 2. Prove the identity
The client names the host it wants in the **SNI** field (server name indication), because one IP address often serves many sites. The server answers with the certificate for that name: a file that ties the name to a public key.

The client checks three things. The name must match, the dates must be valid, and the signatures must lead to somebody it trusts. A company called a certificate authority (CA) signs the certificate, usually with an **intermediate** certificate, which is signed by a **root** certificate. The roots are already stored in the operating system or browser. So an attacker cannot simply make his own certificate for `bank.example`.

But a certificate is public, and anyone can copy it. That is why the server also sends a [[digital-signature]] over the **transcript**: a hash of all messages so far, with both key shares inside. Only the owner of the private key can create it.

### 3. Check that nothing was changed
Each side sends **Finished**, a checksum over the transcript made with a key from the shared secret. If somebody changed one byte of the hello messages, the values do not match, and the connection ends.

In TLS 1.3 this costs one round trip. The client guesses which key exchange the server likes and sends the share at once. TLS 1.2 asked first, so it needed two.

## Worked example
Public numbers: p = 47 and g = 5. Real numbers have hundreds of digits, or use elliptic curves.

| | Client | Server |
|---|---|---|
| Private number | 7 | 11 |
| Key share | 5^7 mod 47 = **11** | 5^11 mod 47 = **13** |
| Shared secret | 13^7 mod 47 = **39** | 11^11 mod 47 = **39** |

Now an attacker sits in the middle, picks the private number 4, and sends the share 5^4 mod 47 = 14 to both sides. The client computes 14^7 mod 47 = 24. The attacker computes 11^4 mod 47 = 24 as well, so he can read everything. The mathematics gives no warning.

The signature does. The server signed "client 14, server 13". The client saw "client 11, server 14". The signature does not fit, and the client stops.

The price in time, with a round trip of 80 ms:

| Connection | Round trips before the answer starts | Time |
|---|---|---|
| TCP + TLS 1.2 | 1 + 2 + 1 | 320 ms |
| TCP + TLS 1.3 | 1 + 1 + 1 | 240 ms |
| [[quic]], TLS 1.3 inside | 1 + 1 | 160 ms |
| Connection already open | 1 | 80 ms |

## In code
A simulation with toy numbers, **not secure**: Diffie-Hellman, a toy hash, and a toy RSA signature over the transcript. It shows an honest handshake, a swapped key share, and an old signature that an attacker sends again.

```python
P, G = 10007, 5                 # public numbers for Diffie-Hellman
N, E, D = 11413, 3, 7467        # toy RSA: (N, E) is in the certificate, D stays on the server

def digest(*values):            # toy hash of the transcript
    h = 7
    for v in values:
        h = (h * 131 + v) % N
    return h

def sign(h):
    return pow(h, D, N)

def client_check(name, secret, my_share, got_share, signature):
    # The client hashes what IT saw. A changed message gives another hash.
    ok = pow(signature, E, N) == digest(my_share, got_share)
    key = pow(got_share, secret, P)
    print(f"{name}: client key {key}, signature {'ok' if ok else 'wrong, stop'}")

a, b, m = 1234, 777, 4321       # private numbers: client, server, attacker
A, B, M = pow(G, a, P), pow(G, b, P), pow(G, m, P)
signature = sign(digest(A, B))  # the server signs both shares

print("server key", pow(A, b, P))
client_check("honest", a, A, B, signature)
client_check("swapped share", a, A, M, signature)
a2 = 2025                       # a new connection has a new private number
client_check("old signature", a2, pow(G, a2, P), B, signature)
```

```java
public class Main {
    static final int P = 10007, G = 5;               // public numbers for Diffie-Hellman
    static final int N = 11413, E = 3, D = 7467;     // toy RSA: D stays on the server

    static int pow(int base, int exp, int mod) {
        int result = 1;
        for (base %= mod; exp > 0; exp >>= 1) {
            if ((exp & 1) == 1) result = result * base % mod;
            base = base * base % mod;                // fits in an int, because mod < 46341
        }
        return result;
    }

    static int digest(int... values) {               // toy hash of the transcript
        int h = 7;
        for (int v : values) h = (h * 131 + v) % N;
        return h;
    }

    static void clientCheck(String name, int secret, int myShare, int gotShare, int signature) {
        // The client hashes what IT saw. A changed message gives another hash.
        boolean ok = pow(signature, E, N) == digest(myShare, gotShare);
        System.out.println(name + ": client key " + pow(gotShare, secret, P)
            + ", signature " + (ok ? "ok" : "wrong, stop"));
    }

    public static void main(String[] args) {
        int a = 1234, b = 777, m = 4321;             // private: client, server, attacker
        int shareA = pow(G, a, P), shareB = pow(G, b, P), shareM = pow(G, m, P);
        int signature = pow(digest(shareA, shareB), D, N); // the server signs both shares

        System.out.println("server key " + pow(shareA, b, P));
        clientCheck("honest", a, shareA, shareB, signature);
        clientCheck("swapped share", a, shareA, shareM, signature);
        int a2 = 2025;                               // a new connection, a new private number
        clientCheck("old signature", a2, pow(G, a2, P), shareB, signature);
    }
}
```

```cpp
#include <initializer_list>
#include <iostream>
#include <string>

constexpr int P = 10007, G = 5;             // public numbers for Diffie-Hellman
constexpr int N = 11413, E = 3, D = 7467;   // toy RSA: D stays on the server

int power(int base, int exp, int mod) {
    int result = 1;
    for (base %= mod; exp > 0; exp >>= 1) {
        if (exp & 1) result = result * base % mod;
        base = base * base % mod;           // fits in an int, because mod < 46341
    }
    return result;
}

int digest(std::initializer_list<int> values) {   // toy hash of the transcript
    int h = 7;
    for (int v : values) h = (h * 131 + v) % N;
    return h;
}

void client_check(const std::string& name, int secret, int mine, int got, int signature) {
    // The client hashes what IT saw. A changed message gives another hash.
    const bool ok = power(signature, E, N) == digest({mine, got});
    std::cout << name << ": client key " << power(got, secret, P)
              << ", signature " << (ok ? "ok" : "wrong, stop") << "\n";
}

int main() {
    const int a = 1234, b = 777, m = 4321;  // private numbers: client, server, attacker
    const int A = power(G, a, P), B = power(G, b, P), M = power(G, m, P);
    const int signature = power(digest({A, B}), D, N);   // the server signs both shares

    std::cout << "server key " << power(A, b, P) << "\n";
    client_check("honest", a, A, B, signature);
    client_check("swapped share", a, A, M, signature);
    const int a2 = 2025;                    // a new connection has a new private number
    client_check("old signature", a2, power(G, a2, P), B, signature);
}
```

```go
package main

import "fmt"

const (
	P, G    = 10007, 5       // public numbers for Diffie-Hellman
	N, E, D = 11413, 3, 7467 // toy RSA: D stays on the server
)

func pow(base, exp, mod int) int {
	result := 1
	for base %= mod; exp > 0; exp >>= 1 {
		if exp&1 == 1 {
			result = result * base % mod
		}
		base = base * base % mod
	}
	return result
}

func digest(values ...int) int { // toy hash of the transcript
	h := 7
	for _, v := range values {
		h = (h*131 + v) % N
	}
	return h
}

func clientCheck(name string, secret, mine, got, signature int) {
	verdict := "wrong, stop"
	// The client hashes what IT saw. A changed message gives another hash.
	if pow(signature, E, N) == digest(mine, got) {
		verdict = "ok"
	}
	fmt.Printf("%s: client key %d, signature %s\n", name, pow(got, secret, P), verdict)
}

func main() {
	a, b, m := 1234, 777, 4321 // private numbers: client, server, attacker
	shareA, shareB, shareM := pow(G, a, P), pow(G, b, P), pow(G, m, P)
	signature := pow(digest(shareA, shareB), D, N) // the server signs both shares

	fmt.Println("server key", pow(shareA, b, P))
	clientCheck("honest", a, shareA, shareB, signature)
	clientCheck("swapped share", a, shareA, shareM, signature)
	a2 := 2025 // a new connection has a new private number
	clientCheck("old signature", a2, pow(G, a2, P), shareB, signature)
}
```

```js
const P = 10007, G = 5;                 // public numbers for Diffie-Hellman
const N = 11413, E = 3, D = 7467;       // toy RSA: D stays on the server

function pow(base, exp, mod) {          // ** would lose digits long before the % is applied
  let result = 1;
  for (base %= mod; exp > 0; exp >>= 1) {
    if (exp & 1) result = result * base % mod;
    base = base * base % mod;
  }
  return result;
}

// toy hash of the transcript
const digest = (...values) => values.reduce((h, v) => (h * 131 + v) % N, 7);

function clientCheck(name, secret, mine, got, signature) {
  // The client hashes what IT saw. A changed message gives another hash.
  const ok = pow(signature, E, N) === digest(mine, got);
  const verdict = ok ? 'ok' : 'wrong, stop';
  console.log(`${name}: client key ${pow(got, secret, P)}, signature ${verdict}`);
}

const a = 1234, b = 777, m = 4321;      // private numbers: client, server, attacker
const A = pow(G, a, P), B = pow(G, b, P), M = pow(G, m, P);
const signature = pow(digest(A, B), D, N);   // the server signs both shares

console.log('server key', pow(A, b, P));
clientCheck('honest', a, A, B, signature);
clientCheck('swapped share', a, A, M, signature);
const a2 = 2025;                        // a new connection has a new private number
clientCheck('old signature', a2, pow(G, a2, P), B, signature);
```

```output
server key 2183
honest: client key 2183, signature ok
swapped share: client key 657, signature wrong, stop
old signature: client key 2011, signature wrong, stop
```

**What differs between the languages.** Python has modular power built in: `pow(base, exp, mod)`. The others need a loop, and the numbers here are small so that a product fits in 32 bits. In real programs you never write this yourself: Go and Java have their own TLS, Python and Node use OpenSSL, and C++ needs a library. The dangerous setting is the one that skips verification: `InsecureSkipVerify`, `verify=False`, `rejectUnauthorized: false`.

## What goes wrong
- **Verification is switched off to "fix" an error.** The traffic is still encrypted, but perhaps to the attacker. This is the swapped share from above. Add the missing root or intermediate certificate instead.
- **The server does not send the intermediate certificate.** Browsers often find it by themselves, but curl or a Java service fails. Configure the full chain on the server.
- **A new connection for each call.** Every call pays for TCP and TLS again. Keep connections open in a [[connection-pool]].
- **The client sends no SNI.** The server then answers with its default certificate, and the client reports a wrong host name.
- **0-RTT data runs twice.** TLS 1.3 can send a request in the very first packet of a repeat visit. An attacker can record and resend it. Allow it only for requests that change nothing.

## One level deeper
**Forward secrecy.** The certificate key only signs. The secret comes from private numbers that are deleted after use. If the server's key is stolen next year, traffic recorded today stays closed. In the old RSA key exchange, the client encrypted the secret with the server's public key, so one stolen key opened every recording. TLS 1.3 removed that method.

**What exactly is signed?** In TLS 1.2 the signature covered the two random values and the server's key share, but not the list of offered ciphers. In TLS 1.3 it covers the whole transcript up to that point. This makes it much harder to push both sides to a weaker choice.

**Resumption.** After the handshake the server sends a **ticket**. On the next visit the client shows it, and both sides skip the certificate and the signature. In TLS 1.3 this saves bytes and processor time. Only 0-RTT also saves the round trip.

**A wrong guess costs a trip.** If the server does not support the key exchange that the client guessed, it answers `HelloRetryRequest`, and the client starts again.

**Quantum computers.** Browsers now send the hybrid share X25519MLKEM768. It has 1,216 bytes, against 32 for X25519 alone. The ClientHello then no longer fits into one packet of about 1,500 bytes.

**What stays visible:** IP addresses, sizes, timing, and normally the host name in the SNI. Encrypted Client Hello hides the name, if browser, DNS and server all support it.

## Check yourself
? What are the two separate jobs of the handshake?
! To agree on fresh secret keys, and to prove who the server is. Diffie-Hellman does the first job. The certificate and the signature do the second.

? The certificate is valid and belongs to bank.example. Why is that not enough?
! A certificate is public, so everybody can copy and send it. The server must also sign the transcript of this connection with the matching private key. That shows that it owns the key now, and that the key share came from it.

? An attacker recorded a year of traffic and then steals the server's private key. What can he read?
! With TLS 1.3, nothing from the recordings, because the key only signed and the temporary private numbers are gone. He can pretend to be the server from now on, until the certificate is replaced. With the old RSA key exchange he could read all of it.

? A service calls another one 200 times per second. Processor use is high, and each call takes 90 ms although the other side needs 5 ms. What do you suspect?
! A new connection for each call. Every call then pays for the TCP and TLS round trips and for a signature. Count the handshakes, then reuse connections with a pool and keep-alive.
