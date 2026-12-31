short: Checksums find damaged data. Erasure coding repairs it: data is cut into k pieces, m parity pieces are added, and any k of all pieces are enough. It protects like several copies, with far less disk space.
lessons: storage-engines/13, storage-engines/14, case-studies/8
---
## In plain words
Three friends each keep one secret number: 7, 4 and 9. A fourth friend writes down only the sum: 20. If one of the three forgets the number, the others can calculate it from the sum. Nobody needed a full copy of all numbers. But if a friend *remembers wrongly*, the sum only shows that something is wrong, not who is wrong.

**Erasure coding** is this idea for storage: some extra calculated pieces replace lost ones. A **checksum**, a short fingerprint of the data, solves the second problem: it tells which piece is wrong.

## Why it exists
Large storage systems lose disks every day. The simple protection is [[replication]]: three full copies. It survives two lost disks, but 1 PB of data needs 3 PB of disk.

There is also a quiet failure. A disk or a cable sometimes returns wrong bytes and reports success. This is called **silent corruption** or bit rot. A copy does not help if you do not know which copy is right.

So a system needs two tools: the checksum *detects*, and the redundancy *repairs*. An "erasure" is a piece that is known to be missing. A checksum turns silent damage into an erasure.

## How it works
### Checksums
1. On write, calculate a number from the bytes and store it with them. CRC32 is common. It is a [[hash-function]] made to catch transmission errors, and it is not a protection against attackers.
2. On read, calculate it again and compare.
3. If they differ, treat the piece as lost.

### Erasure coding, k + m
1. Cut the data into **k** data pieces of equal size.
2. Calculate **m** parity pieces from them.
3. Store all k + m pieces on different disks, in different racks or buildings.
4. To read, take the k data pieces. If one is missing or damaged, take any k good pieces and calculate the rest.

```graph
node Object 0 1 store
node Data A 1.5 0
node Data B 1.5 1
node Data C 1.5 2
node Parity P 3 0.5
node Parity Q 3 1.5
Object -> Data A: cut
Object -> Data B: cut
Object -> Data C: cut
Data A -> Parity P
Data B -> Parity P
Data C -> Parity P
Data A -> Parity Q
Data B -> Parity Q
Data C -> Parity Q
```

P and Q are each calculated from **all** data pieces, but with different factors.

### Why one can solve for the missing pieces
Each parity piece is an equation. Two lost pieces are two unknowns, and two different equations are enough to find them. The common method is **Reed-Solomon**. It chooses the equations so that every selection of k pieces can be solved.

## Worked example
Three data values: A = 7, B = 4, C = 9. We store two parities:

- P = A + B + C = 7 + 4 + 9 = **20**
- Q = 1A + 2B + 3C = 7 + 8 + 27 = **42**

Now the disks with B and C fail. We still have A, P and Q.

| Step | Calculation |
|---|---|
| Remove A from P | B + C = 20 - 7 = 13 |
| Remove A from Q | 2B + 3C = 42 - 7 = 35 |
| Subtract two times the first line | C = 35 - 26 = **9** |
| Put C into the first line | B = 13 - 9 = **4** |

The factors 1, 2, 3 make Q different from P. With equal factors, both equations would say the same.

With plain sums, Q can become larger than one byte. Real systems use a different arithmetic, the finite field **GF(256)**. It has exactly 256 values, addition is XOR, and each result fits into one byte again. P and Q get other values, but the solving steps stay the same.

**Is it safe?** Assume that each disk is lost with a probability of 1% before it can be replaced, independently of the others.

| Scheme | Disk space for 1 PB | Data is lost if | Probability |
|---|---|---|---|
| 3 copies | 3 PB | All 3 are lost | 0.01 x 0.01 x 0.01 = 1 in a million |
| 10 + 4 | 1.4 PB | 5 or more of 14 are lost | About 0.2 in a million |

Less than half the disk, and still safer. The model is optimistic for both: real disks in one rack often fail together.

## In code
A simulation with 3 data pieces and the parities P and Q in GF(256). One piece is damaged silently, and one is missing. The checksum finds the first. Then both are rebuilt. The function repairs only this case, two lost data pieces, and assumes that P and Q are good. The factors are 1, 2, 4: powers of 2 are usual in GF(256), and all three are different.

```python
import zlib

def mul(a, b):                               # multiplication in GF(256)
    r = 0
    while b:
        if b & 1:
            r ^= a                           # addition is XOR
        a = a << 1 ^ (0x11D if a & 0x80 else 0)   # back into one byte
        b >>= 1
    return r

def div(a, b):                               # 255 tries are fine for a demo
    return next(x for x in range(256) if mul(x, b) == a)

WEIGHT = [1, 2, 4]                           # Q = 1*A + 2*B + 4*C

def parity(data):
    p, q = bytearray(len(data[0])), bytearray(len(data[0]))
    for w, piece in zip(WEIGHT, data):
        for i, byte in enumerate(piece):
            p[i] ^= byte
            q[i] ^= mul(w, byte)
    return p, q

def repair(data, p, q, x, y):                # x and y are the lost pieces
    size = len(p)
    known = [bytes(size) if i in (x, y) else d for i, d in enumerate(data)]
    kp, kq = parity(known)                   # the part that the good pieces explain
    data[x], data[y] = bytearray(size), bytearray(size)
    for i in range(size):
        s, t = p[i] ^ kp[i], q[i] ^ kq[i]    # s = X + Y, t = wx*X + wy*Y
        data[x][i] = div(t ^ mul(WEIGHT[y], s), WEIGHT[x] ^ WEIGHT[y])
        data[y][i] = s ^ data[x][i]

text = b"storage is fun!"
data = [bytearray(text[i:i + 5]) for i in (0, 5, 10)]
sums = [zlib.crc32(d) for d in data]
p, q = parity(data)

data[0][1] ^= 4                              # one bit flips, and no error is reported
data[2] = bytearray()                        # this disk is gone
print("disks return:", data[0].decode(), "|", data[1].decode(), "| nothing")
bad = [i for i, d in enumerate(data) if zlib.crc32(d) != sums[i]]
print("checksum rejects pieces:", *bad)
repair(data, p, q, *bad)
print("rebuilt:", b"".join(data).decode())
print("checksums match:", "yes" if [zlib.crc32(d) for d in data] == sums else "no")
```

```java
import java.util.zip.CRC32;

public class Main {
    static final int[] WEIGHT = {1, 2, 4};                     // Q = 1*A + 2*B + 4*C

    static int mul(int a, int b) {                             // multiplication in GF(256)
        int r = 0;
        for (; b > 0; b >>= 1) {
            if ((b & 1) == 1) r ^= a;                          // addition is XOR
            a = a << 1 ^ ((a & 0x80) != 0 ? 0x11D : 0);        // back into one byte
        }
        return r;
    }
    static int div(int a, int b) {                             // 255 tries are fine for a demo
        int x = 0;
        while (mul(x, b) != a) x++;
        return x;
    }
    static byte[][] parity(byte[][] data) {
        var pq = new byte[2][5];
        for (int k = 0; k < 3; k++)
            for (int i = 0; i < 5; i++) {
                pq[0][i] ^= data[k][i];
                pq[1][i] ^= (byte) mul(WEIGHT[k], data[k][i] & 0xFF);   // bytes are signed
            }
        return pq;
    }
    static void repair(byte[][] data, byte[][] pq, int x, int y) {      // x and y are lost
        data[x] = new byte[5];
        data[y] = new byte[5];
        var known = parity(data);                              // what the good pieces explain
        for (int i = 0; i < 5; i++) {
            int s = (pq[0][i] ^ known[0][i]) & 0xFF;           // s = X + Y
            int t = (pq[1][i] ^ known[1][i]) & 0xFF;           // t = wx*X + wy*Y
            data[x][i] = (byte) div(t ^ mul(WEIGHT[y], s), WEIGHT[x] ^ WEIGHT[y]);
            data[y][i] = (byte) (s ^ data[x][i]);
        }
    }
    static long crc(byte[] d) { var c = new CRC32(); c.update(d); return c.getValue(); }

    public static void main(String[] args) {
        byte[][] data = {"stora".getBytes(), "ge is".getBytes(), " fun!".getBytes()};
        long[] sums = {crc(data[0]), crc(data[1]), crc(data[2])};
        var pq = parity(data);

        data[0][1] ^= 4;                                       // a bit flips without an error
        data[2] = new byte[0];                                 // this disk is gone
        System.out.println("disks return: " + new String(data[0]) + " | " + new String(data[1])
                + " | nothing");
        int[] bad = java.util.stream.IntStream.range(0, 3)
                .filter(i -> crc(data[i]) != sums[i]).toArray();
        System.out.println("checksum rejects pieces: " + bad[0] + " " + bad[1]);
        repair(data, pq, bad[0], bad[1]);
        var all = new StringBuilder();
        boolean ok = true;
        for (int i = 0; i < 3; i++) {
            all.append(new String(data[i]));
            ok &= crc(data[i]) == sums[i];
        }
        System.out.println("rebuilt: " + all + "\nchecksums match: " + (ok ? "yes" : "no"));
    }
}
```

```cpp
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>

using Pieces = std::vector<std::string>;
const int WEIGHT[] = {1, 2, 4};                          // Q = 1*A + 2*B + 4*C

int mul(int a, int b) {                                  // multiplication in GF(256)
    int r = 0;
    for (; b; b >>= 1) {
        if (b & 1) r ^= a;                               // addition is XOR
        a = (a << 1) ^ (a & 0x80 ? 0x11D : 0);           // back into one byte
    }
    return r;
}
int gf_div(int a, int b) { int x = 0; while (mul(x, b) != a) x++; return x; }  // slow but short
int at(const std::string& s, size_t i) { return static_cast<unsigned char>(s[i]); }

uint32_t crc(const std::string& s) {                     // CRC32, bit by bit
    uint32_t c = ~0u;
    for (unsigned char byte : s) {
        c ^= byte;
        for (int k = 0; k < 8; k++) c = (c >> 1) ^ (c & 1 ? 0xEDB88320u : 0);
    }
    return ~c;
}
Pieces parity(const Pieces& data) {
    Pieces pq(2, std::string(5, '\0'));
    for (size_t k = 0; k < 3; k++)
        for (size_t i = 0; i < 5; i++) {
            pq[0][i] = static_cast<char>(at(pq[0], i) ^ at(data[k], i));
            pq[1][i] = static_cast<char>(at(pq[1], i) ^ mul(WEIGHT[k], at(data[k], i)));
        }
    return pq;
}
void repair(Pieces& data, const Pieces& pq, size_t x, size_t y) {       // x and y are lost
    data[x] = data[y] = std::string(5, '\0');
    Pieces known = parity(data);                         // what the good pieces explain
    for (size_t i = 0; i < 5; i++) {
        int s = at(pq[0], i) ^ at(known[0], i), t = at(pq[1], i) ^ at(known[1], i);
        int lost = gf_div(t ^ mul(WEIGHT[y], s), WEIGHT[x] ^ WEIGHT[y]);  // s = X + Y
        data[x][i] = static_cast<char>(lost);
        data[y][i] = static_cast<char>(s ^ lost);
    }
}

int main() {
    Pieces data{"stora", "ge is", " fun!"};
    const std::vector<uint32_t> sums{crc(data[0]), crc(data[1]), crc(data[2])};
    const Pieces pq = parity(data);
    data[0][1] ^= 4;                                     // a bit flips without an error
    data[2].clear();                                     // this disk is gone
    std::cout << "disks return: " << data[0] << " | " << data[1] << " | nothing\n";
    std::vector<size_t> bad;
    for (size_t i = 0; i < 3; i++) if (crc(data[i]) != sums[i]) bad.push_back(i);
    std::cout << "checksum rejects pieces: " << bad.at(0) << " " << bad.at(1) << "\n";
    repair(data, pq, bad[0], bad[1]);
    bool ok = crc(data[0]) == sums[0] && crc(data[1]) == sums[1] && crc(data[2]) == sums[2];
    std::cout << "rebuilt: " << data[0] + data[1] + data[2] << "\n"
              << "checksums match: " << (ok ? "yes" : "no") << "\n";
}
```

```go
package main

import (
	"fmt"
	"hash/crc32"
)

type piece = []byte

var weight = []byte{1, 2, 4} // Q = 1*A + 2*B + 4*C

func mul(a, b byte) (r byte) { // multiplication in GF(256)
	for ; b > 0; b >>= 1 {
		r ^= a * (b & 1)       // addition is XOR
		a = a<<1 ^ (a>>7)*0x1D // the high bit falls out, so 0x11D becomes 0x1D
	}
	return r
}

func div(a, b byte) (x byte) { // 255 tries are fine for a demo
	for mul(x, b) != a {
		x++
	}
	return x
}

func parity(data []piece) (p, q piece) {
	p, q = make(piece, 5), make(piece, 5)
	for k, d := range data {
		for i, b := range d {
			p[i] ^= b
			q[i] ^= mul(weight[k], b)
		}
	}
	return p, q
}

func repair(data []piece, p, q piece, x, y int) { // x and y are the lost pieces
	data[x], data[y] = make(piece, 5), make(piece, 5)
	kp, kq := parity(data) // the part that the good pieces explain
	for i := range p {
		s, t := p[i]^kp[i], q[i]^kq[i] // s = X + Y, t = wx*X + wy*Y
		data[x][i] = div(t^mul(weight[y], s), weight[x]^weight[y])
		data[y][i] = s ^ data[x][i]
	}
}

func rejected(data []piece, sums []uint32) (bad []int) {
	for i, d := range data {
		if crc32.ChecksumIEEE(d) != sums[i] {
			bad = append(bad, i)
		}
	}
	return bad
}

func main() {
	data := []piece{piece("stora"), piece("ge is"), piece(" fun!")}
	var sums []uint32
	for _, d := range data {
		sums = append(sums, crc32.ChecksumIEEE(d))
	}
	p, q := parity(data)
	data[0][1] ^= 4 // a bit flips without an error
	data[2] = nil   // this disk is gone
	fmt.Printf("disks return: %s | %s | nothing\n", data[0], data[1])
	bad := rejected(data, sums)
	fmt.Println("checksum rejects pieces:", bad[0], bad[1])
	repair(data, p, q, bad[0], bad[1])
	fmt.Printf("rebuilt: %s%s%s\n", data[0], data[1], data[2])
	answer := "yes"
	if rejected(data, sums) != nil {
		answer = "no"
	}
	fmt.Println("checksums match:", answer)
}
```

```js
const { crc32 } = require('node:zlib');
const WEIGHT = [1, 2, 4];                      // Q = 1*A + 2*B + 4*C

function mul(a, b) {                           // multiplication in GF(256)
  let r = 0;
  for (; b; b >>= 1) {
    if (b & 1) r ^= a;                         // addition is XOR
    a = a << 1 ^ (a & 0x80 ? 0x11D : 0);       // back into one byte
  }
  return r;
}

function div(a, b) {                           // 255 tries are fine for a demo
  let x = 0;
  while (mul(x, b) !== a) x++;
  return x;
}

function parity(data) {
  const p = Buffer.alloc(5), q = Buffer.alloc(5);
  data.forEach((d, k) => d.forEach((byte, i) => {
    p[i] ^= byte;
    q[i] ^= mul(WEIGHT[k], byte);
  }));
  return [p, q];
}

function repair(data, [p, q], x, y) {          // x and y are the lost pieces
  data[x] = Buffer.alloc(5);
  data[y] = Buffer.alloc(5);
  const [kp, kq] = parity(data);               // the part that the good pieces explain
  for (let i = 0; i < 5; i++) {
    const s = p[i] ^ kp[i], t = q[i] ^ kq[i];  // s = X + Y, t = wx*X + wy*Y
    data[x][i] = div(t ^ mul(WEIGHT[y], s), WEIGHT[x] ^ WEIGHT[y]);
    data[y][i] = s ^ data[x][i];
  }
}

const data = ['stora', 'ge is', ' fun!'].map(s => Buffer.from(s));
const sums = data.map(d => crc32(d));
const pq = parity(data);

data[0][1] ^= 4;                               // a bit flips without an error
data[2] = Buffer.alloc(0);                     // this disk is gone
console.log(`disks return: ${data[0]} | ${data[1]} | nothing`);
const bad = [0, 1, 2].filter(i => crc32(data[i]) !== sums[i]);
console.log('checksum rejects pieces:', ...bad);
repair(data, pq, ...bad);
console.log('rebuilt:', Buffer.concat(data).toString());
console.log('checksums match:', data.every((d, i) => crc32(d) === sums[i]) ? 'yes' : 'no');
```

```output
disks return: spora | ge is | nothing
checksum rejects pieces: 0 2
rebuilt: storage is fun!
checksums match: yes
```

**What differs between the languages.** Python, Java, Go and Node have CRC32 in the standard library. C++ does not, so the program calculates it bit by bit. Java bytes are signed: without `& 0xFF`, a byte above 127 becomes negative and the multiplication gives wrong results. In production, use a tested library such as Intel ISA-L, which processes many bytes per instruction with [[simd]].

## What goes wrong
- **One parity without checksums.** One piece is silently wrong. The parity does not fit, but it does not say which piece is guilty. A rebuild may then spread the error into good data. Store a checksum with each piece.
- **Nobody reads the old data.** Damage in a cold file stays hidden. When a disk then fails, the second damage appears during the repair. Run a **scrub**: a job that regularly reads everything and compares the checksums.
- **All pieces fall together.** 10 + 4 pieces in one rack do not survive a power failure of this rack. Spread them, so that no rack or zone holds more than m pieces.
- **Used as a backup.** A user deletes a file, and the system deletes all pieces correctly. You still need versions or backups.

| Choose | When |
|---|---|
| Copies | Hot data, small objects, frequent changes in place |
| Erasure coding | Large objects that are written once: video, archives, backups |

## One level deeper
**Repair is expensive.** A lost copy of 1 GB is restored by reading 1 GB. A lost 1 GB piece in 10 + 4 needs ten other pieces: 10 GB over the network. **Local reconstruction codes** reduce this. Azure described a layout with 12 data pieces in two groups of six, one local parity per group and two global parities. One lost data piece needs 6 reads, not 12, and the space factor is 16 / 12 = 1.33. The price: "any k pieces are enough" is no longer true. It survives every loss of 3 pieces, but only about 86% of the losses of 4.

**Small writes are expensive.** To change one block, the system must also update each parity: read the old data and old parities, then write all of them. RAID 5 and 6 do the same. If the power fails between these writes, data and parity do not match, the "write hole". Object stores avoid it, because they never change an object in place.

**Where checksums sit.** PostgreSQL stores one per page, on by default for new clusters since version 18. ZFS stores the checksum of a block in its parent block. So it also notices a write that never reached the disk, where the old block still has a correct checksum of its own.

**Known and unknown places.** With m parities you can repair m pieces if you know *which* are bad. If you do not know, only m / 2, rounded down. Example from above: B is read as 5. Now P is wrong by 1 and Q by 2. The ratio 2 is the factor of B, so B is guilty. Two parities repaired only one error. A checksum of 4 bytes gives the place, so both parities can repair.

**The subtle point.** A checksum protects only the path after it was calculated. If memory damages the bytes before that, the checksum confirms the wrong data. So calculate it as early as possible, in the client, and check it at the end. This is an *end-to-end* check.

## Check yourself
? What is the difference between a checksum and a parity piece?
! A checksum is tiny and only shows that data is wrong. A parity piece is as large as a data piece and helps to calculate a lost one.

? How much disk does 6 + 3 need, and how many lost pieces does it survive?
! (6 + 3) / 6 = 1.5 times the data. It survives any 3 lost pieces. Three copies need 3 times the data and survive only 2.

? Why does a database seldom use erasure coding for its hot tables?
! It changes small blocks all the time. Every change needs reads and writes of the parities, and a read of a lost piece needs many disks. Copies are simpler and faster here.

? Reads from an erasure coded store are slower at the 99th percentile than reads from one disk. Why, and what helps?
! A read waits for the slowest of k disks. Ask for one or two pieces more than needed, and calculate the object from the first k that arrive. See [[tail-latency]].

? A RAID 5 array reports no error for a year. One disk dies, and the rebuild fails with unreadable sectors on another disk. What was missing?
! A regular scrub. The bad sectors were old, but nobody had read them. RAID 5 has one parity, so with one disk gone it cannot repair a second problem. Scrub regularly, and use two parities for large disks.
