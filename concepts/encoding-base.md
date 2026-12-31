short: The same number or the same bytes can be written with 2, 10, 16, 62 or 64 different signs. Base62 gives short codes for links, and Base64 carries any bytes through systems that accept only text.
lessons: case-studies/0, api-design/9, http-https/8
---
## In plain words
Imagine a car park with numbered places. With the digits 0 to 9, two signs give 100 different places. If letters are allowed too, two signs give 36 x 36 = 1,296 places. The place does not change, only its name gets shorter. More different signs mean fewer signs per name.

A **base** is the number of different signs that you may use. **Base62** writes a number with 0-9, a-z and A-Z, which makes a short name that is safe in a link. **Base64** writes bytes with 64 safe signs, so that a picture or a key can travel inside text. Both are only another way to write the same value. They hide nothing.

## Why it exists
There are two different problems.

**Long numbers are hard to use.** A link service gives link number 56,800,235,584 to somebody. In decimal that is 11 digits. In Base62 it is `1000000`, only 7 signs. In a text message or on a poster this matters.

**Many channels accept only text.** Bytes can have any value from 0 to 255. Some of these values mean something special: 0 ends a string in C, 10 is a new line, and a quote ends a string in JSON. Many byte sequences are also not valid UTF-8 text. Email was made for 7-bit text. If you put raw bytes into such a channel, something on the way changes or cuts them. So you write the bytes with a few signs that survive everywhere.

Hexadecimal, base 16, solves this too. It is easy to read, but it doubles the size, because each sign carries only 4 bits.

## How it works
### A number in Base62
Divide by 62 again and again. Each remainder is one digit, and the last remainder is the first digit of the result. To go back, start with 0. For each sign, multiply by 62 and add the value of the sign.

### Bytes in Base64
Here no division is needed, because 64 is 2^6. One sign carries exactly 6 bits. One byte has 8 bits. So 3 bytes and 4 signs both have 24 bits:

```cells
Bytes: C, a, t
Bits in groups of 8: 01000011, 01100001, 01110100
The same bits in groups of 6: 010000, 110110, 000101, 110100
Values: 16, 54, 5, 52
Signs: *Q, *2, *F, *0
```

The signs are A-Z for 0 to 25, a-z for 26 to 51, 0-9 for 52 to 61, then `+` and `/`.

If 1 or 2 bytes are left at the end, the encoder adds zero bits to fill the last group of 6. Then it adds `=` until the text has a multiple of 4 signs. One byte at the end gives `==`, and two bytes give `=`.

**Base64url** is the same with two other signs: `-` for `+` and `_` for `/`. In a URL, `/` separates parts of the path, and `+` can mean a space. The `=` is often left out. A [[jwt]] uses this form.

## Worked example
Write 3,000,000 in Base62. The digit values are 0-9 for 0 to 9, a-z for 10 to 35, and A-Z for 36 to 61.

| Step | Quotient | Remainder | Sign |
|---|---|---|---|
| 3,000,000 / 62 | 48,387 | 6 | 6 |
| 48,387 / 62 | 780 | 27 | r |
| 780 / 62 | 12 | 36 | A |
| 12 / 62 | 0 | 12 | c |

Read from the last row up: `cAr6`. Check: 12 x 238,328 + 36 x 3,844 + 27 x 62 + 6 = 3,000,000.

How many signs do you need for one value?

| Signs | Bits per sign | A 64-bit number | 16 bytes, such as a UUID |
|---|---|---|---|
| Decimal | 3.32 | up to 20 | up to 39 |
| Hexadecimal | 4 | 16 | 32 |
| Base62 | 5.95 | up to 11 | up to 22 |
| Base64 without `=` | 6 | 11 | 22 |

So Base62 is almost as short as Base64, and it has no special signs. Seven Base62 signs give 62^7 values, about 3.5 trillion.

For bytes in Base64, the length is 4 x (n / 3, rounded up). A photo of 3,000,000 bytes becomes 4,000,000 signs, which is 33% more.

## In code
Both methods by hand, without a library, so that the division and the bit groups are visible. In real programs, use the Base64 functions of the standard library.

```python
D62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
D64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

def to62(n):
    out = ""
    while True:
        n, rest = divmod(n, 62)
        out = D62[rest] + out               # the last remainder comes first
        if n == 0:
            return out

def from62(text):
    n = 0
    for c in text:
        n = n * 62 + D62.index(c)
    return n

def to64(data):
    out = ""
    for i in range(0, len(data), 3):
        part = data[i:i + 3]
        bits = int.from_bytes(part.ljust(3, b"\0"), "big")   # 24 bits, filled with zeros
        for k in range(4):
            # n bytes give n + 1 signs, the rest is padding
            out += D64[bits >> (18 - 6 * k) & 63] if k <= len(part) else "="
    return out

for n in (0, 61, 62, 3000000, 56800235584):
    print(n, "->", to62(n), "->", from62(to62(n)))
print("Cat ->", to64(b"Cat"))
print("Hi ->", to64(b"Hi"))
raw = to64(bytes([251, 255]))
print("251 255 ->", raw, "url form", raw.replace("+", "-").replace("/", "_").rstrip("="))
```

```java
public class Main {
    static final String D62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
    static final String D64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    static String to62(long n) {
        var out = new StringBuilder();
        do {
            out.append(D62.charAt((int) (n % 62)));
            n /= 62;
        } while (n > 0);
        return out.reverse().toString();        // the last remainder comes first
    }

    static long from62(String text) {
        long n = 0;
        for (char c : text.toCharArray()) n = n * 62 + D62.indexOf(c);
        return n;
    }

    static String to64(byte[] data) {
        var out = new StringBuilder();
        for (int i = 0; i < data.length; i += 3) {
            int have = Math.min(3, data.length - i), bits = 0;
            for (int k = 0; k < 3; k++)         // 24 bits, filled with zeros
                bits = bits << 8 | (k < have ? data[i + k] & 0xFF : 0);
            for (int k = 0; k < 4; k++)         // n bytes give n + 1 signs, the rest is padding
                out.append(k <= have ? D64.charAt(bits >> (18 - 6 * k) & 63) : '=');
        }
        return out.toString();
    }

    public static void main(String[] args) {
        for (long n : new long[] {0, 61, 62, 3000000, 56800235584L})
            System.out.println(n + " -> " + to62(n) + " -> " + from62(to62(n)));
        System.out.println("Cat -> " + to64("Cat".getBytes()));
        System.out.println("Hi -> " + to64("Hi".getBytes()));
        String raw = to64(new byte[] {(byte) 251, (byte) 255});
        System.out.println("251 255 -> " + raw + " url form "
            + raw.replace('+', '-').replace('/', '_').replace("=", ""));
    }
}
```

```cpp
#include <algorithm>
#include <cstdint>
#include <iostream>
#include <string>

const std::string D62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const std::string D64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

std::string to62(uint64_t n) {
    std::string out;
    do {
        out += D62[n % 62];
        n /= 62;
    } while (n > 0);
    std::ranges::reverse(out);                  // the last remainder comes first
    return out;
}

uint64_t from62(const std::string& text) {
    uint64_t n = 0;
    for (char c : text) n = n * 62 + D62.find(c);
    return n;
}

std::string to64(const std::string& data) {
    std::string out;
    for (size_t i = 0; i < data.size(); i += 3) {
        size_t have = std::min<size_t>(3, data.size() - i);
        uint32_t bits = 0;
        for (size_t k = 0; k < 3; k++)          // 24 bits, filled with zeros
            bits = bits << 8 | (k < have ? static_cast<unsigned char>(data[i + k]) : 0u);
        for (size_t k = 0; k < 4; k++)          // n bytes give n + 1 signs, the rest is padding
            out += k <= have ? D64[bits >> (18 - 6 * k) & 63] : '=';
    }
    return out;
}

int main() {
    for (uint64_t n : {0ULL, 61ULL, 62ULL, 3000000ULL, 56800235584ULL})
        std::cout << n << " -> " << to62(n) << " -> " << from62(to62(n)) << "\n";
    std::cout << "Cat -> " << to64("Cat") << "\nHi -> " << to64("Hi") << "\n";
    std::string raw = to64("\xFB\xFF"), url = raw;
    std::ranges::replace(url, '+', '-');
    std::ranges::replace(url, '/', '_');
    std::erase(url, '=');
    std::cout << "251 255 -> " << raw << " url form " << url << "\n";
}
```

```go
package main

import (
	"fmt"
	"strings"
)

const d62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
const d64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

func to62(n uint64) string {
	out := ""
	for {
		out = string(d62[n%62]) + out // the last remainder comes first
		n /= 62
		if n == 0 {
			return out
		}
	}
}

func from62(text string) uint64 {
	var n uint64
	for _, c := range text {
		n = n*62 + uint64(strings.IndexRune(d62, c))
	}
	return n
}

func to64(data []byte) string {
	out := ""
	for i := 0; i < len(data); i += 3 {
		have := min(3, len(data)-i)
		var part [3]byte // filled with zeros
		copy(part[:], data[i:i+have])
		bits := uint32(part[0])<<16 | uint32(part[1])<<8 | uint32(part[2])
		for k := 0; k <= have; k++ { // n bytes give n + 1 signs
			out += string(d64[bits>>(18-6*k)&63])
		}
		out += strings.Repeat("=", 3-have) // the rest is padding
	}
	return out
}

func main() {
	for _, n := range []uint64{0, 61, 62, 3000000, 56800235584} {
		fmt.Println(n, "->", to62(n), "->", from62(to62(n)))
	}
	fmt.Println("Cat ->", to64([]byte("Cat")))
	fmt.Println("Hi ->", to64([]byte("Hi")))
	raw := to64([]byte{251, 255})
	url := strings.NewReplacer("+", "-", "/", "_", "=", "").Replace(raw)
	fmt.Println("251 255 ->", raw, "url form", url)
}
```

```js
const D62 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const D64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function to62(n) {                              // exact up to 2^53; use BigInt above that
  let out = '';
  do {
    out = D62[n % 62] + out;                    // the last remainder comes first
    n = Math.floor(n / 62);
  } while (n > 0);
  return out;
}

const from62 = text => [...text].reduce((n, c) => n * 62 + D62.indexOf(c), 0);

function to64(data) {
  let out = '';
  for (let i = 0; i < data.length; i += 3) {
    const have = Math.min(3, data.length - i);
    // 24 bits; a missing byte is undefined and counts as 0
    const bits = data[i] << 16 | data[i + 1] << 8 | data[i + 2];
    for (let k = 0; k < 4; k++) {               // n bytes give n + 1 signs, the rest is padding
      out += k <= have ? D64[bits >> (18 - 6 * k) & 63] : '=';
    }
  }
  return out;
}

for (const n of [0, 61, 62, 3000000, 56800235584]) {
  console.log(n, '->', to62(n), '->', from62(to62(n)));
}
console.log('Cat ->', to64(Buffer.from('Cat')));
console.log('Hi ->', to64(Buffer.from('Hi')));
const raw = to64(Buffer.from([251, 255]));
const url = raw.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
console.log('251 255 ->', raw, 'url form', url);
```

```output
0 -> 0 -> 0
61 -> Z -> 61
62 -> 10 -> 62
3000000 -> cAr6 -> 3000000
56800235584 -> 1000000 -> 56800235584
Cat -> Q2F0
Hi -> SGk=
251 255 -> +/8= url form -_8
```

**What differs between the languages.** The ready functions are `base64.urlsafe_b64encode` in Python, `Base64.getUrlEncoder()` in Java, `base64.RawURLEncoding` in Go and `toString('base64url')` in Node. The first two keep the `=`: in Java add `.withoutPadding()`, in Python use `rstrip(b"=")`. Python also needs the `=` back before it decodes. C++ has no such function in its standard library. A Java `byte` has a sign, so 251 is stored as -5, and `& 0xFF` is needed to get the 8 bits back. None of these programs checks for wrong signs. Real decoding code must reject them.

## What goes wrong
- **Base64 is used as protection.** Anybody can decode it without a key. Passwords in a configuration file, or the values of a Kubernetes Secret, are still open text. Use encryption, see [[public-key-crypto]].
- **The database ignores upper and lower case.** The default collation of MySQL 8 treats `aZ3` and `Az3` as equal. Two different short codes then collide, or a link opens the wrong page. Give this column a binary collation such as `utf8mb4_bin`.
- **The wrong alphabet.** A token in standard Base64 goes into a URL without escaping. The server reads `+` as a space, and the check fails, but only for some tokens. Use Base64url.
- **Large files inside JSON.** Base64 adds 33%, and many programs hold the whole text in memory. Upload the bytes directly, or use a binary format, see [[serialization]].
- **Different digit orders.** Base62 has no common standard. Some libraries put A-Z before a-z. Write your alphabet down and test it, or two services read different numbers from the same code.

| Choose | When |
|---|---|
| Hexadecimal | People compare or debug the value: hashes, colours, bytes |
| Base62 | Short codes for numbers in links |
| Base64url | Tokens, signatures and keys in URLs and headers |
| Base32 or Base58 | People read the code aloud or type it |

## One level deeper
**Powers of two are special.** For base 16, 32 and 64, each sign takes a fixed group of bits. The encoder reads a stream and needs almost no memory, and fast libraries handle many bytes at once with [[simd]]. 62 is not a power of two. To write a long byte array in Base62, you must treat it as one huge number and divide it many times. The simple method costs O(n^2). So use Base62 for ids of 8 to 16 bytes, not for files.

**Sorting can survive or break.** The plain byte order of text is 0-9, then A-Z, then a-z. The standard Base64 alphabet has another order, so sorted bytes do not give sorted texts. If your short ids must sort like the numbers, choose the alphabet in byte order and fill all codes to the same length. This matters for time-ordered ids, see [[id-generation]]. The alphabet in the program above does not have this property.

**People need fewer signs.** Base58, known from Bitcoin addresses, leaves out 0, O, I and l because they look alike. Crockford's Base32 leaves out I, L, O and U, and ignores case. A ULID uses it: 128 bits in 26 signs.

**One value, several texts.** In `SGk=`, the last sign carries 2 bits that mean nothing. A tolerant decoder accepts `SGl=` too and returns the same bytes. If you compare tokens as text, or block a token by its text, the second form passes. RFC 4648 allows a decoder to reject such input. Strict decoders do so. It is safest to compare the decoded bytes.

## Check yourself
? Why does Base64 make data 33% larger?
! One sign carries 6 bits but takes 8 bits as a character. So 3 bytes become 4 characters, and 4 / 3 is 1.33.

? How many short links do 6 Base62 signs give?
! 62^6 = 56,800,235,584, about 57 billion. With 7 signs it is 62 times more, about 3.5 trillion.

? What does the `=` at the end of a Base64 text mean?
! It is padding. The input had 1 or 2 bytes more than a multiple of 3. The `=` signs fill the text to a multiple of 4 and carry no data.

? About 30% of the password reset links do not work. Each token is 16 random bytes in text form. All failing tokens contain a plus sign. What is wrong?
! The token is in standard Base64, and in the query part of a URL a plus sign is read as a space. Create tokens in Base64url, or percent-encode them. The number fits too: 21 of the 22 signs can be a plus, so the chance is 1 - (63/64)^21 = 28%.

? A colleague says that the token is safe because it is Base64. What do you answer?
! Base64 has no key, so everybody can read the content. If nobody may read it, encrypt it. If nobody may change it, add a signature.
