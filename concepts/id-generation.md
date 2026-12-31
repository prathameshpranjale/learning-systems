short: A way for many servers to create ids that never repeat, without asking one central counter each time. The common answers are UUIDv7 and Snowflake: put the time first, then something that is different on each machine.
lessons: system-design/3, distributed-systems/9, storage-engines/6, case-studies/0
---
## In plain words
A hospital gives each visitor a number from one machine at the door. This is simple, but with ten doors everybody must still walk to that one machine. So each door gets its own stamp. The stamp prints the time, the number of the door and a small counter. Two tickets can never be equal, and no door has to ask another one.

**Unique id generation** is the way a system gives every row, message or order an identifier that nobody else has used. In a distributed system, the hard part is to do it on many machines at once, fast, and without a common counter.

## Why it exists
One database can count: 1, 2, 3. PostgreSQL has `IDENTITY` columns and MySQL has `AUTO_INCREMENT`. For one database this is a very good choice. It becomes a problem in four situations:

- **Several databases.** After [[sharding]], each shard would count 1, 2, 3 for itself. The same id then exists many times.
- **The id is needed early.** A client that works offline, or a service that writes an order and an event together, wants the id before the database has answered.
- **Speed and failure.** With one counter service, each insert needs a network call. When it is down, nobody can write.
- **Ids tell secrets.** An order number 1,041 today and 1,141 tomorrow shows that the shop has 100 orders a day.

The next idea is a random number, big enough that two equal ones never happen in practice. UUIDv4 has 122 random bits. You would need about 2.7 x 10^18 of them to reach a 50% chance of one collision. This solves uniqueness, but random keys are slow in a large [[b-tree|B+ tree]] index. Each new key goes to a random page, so the whole index must be in memory. With ids that rise, only the last pages are busy.

So the wanted id is unique without a central counter, and it also rises with time.

## How it works
### Snowflake: 64 bits
Twitter published this layout in 2010. The bits, from left to right:

```fields
0:1, ms since a start date:41, machine:10, sequence:12
```

- **Time.** 2^41 milliseconds are about 69.7 years. The count starts at a date that you choose, not in 1970, so that no years are wasted.
- **Machine.** 2^10 = 1,024 different generators.
- **Sequence.** It counts ids inside the same millisecond, from 0 to 4,095. It goes back to 0 in the next millisecond.

The time is in the highest bits. So a plain comparison of two numbers compares the time first.

1. Read the clock.
2. If the millisecond is the same as last time, add 1 to the sequence. If the sequence is full, wait for the next millisecond.
3. If the millisecond is new, set the sequence to 0.
4. If the clock is **behind** the last time, stop. Wait for a small gap, and refuse for a large one. The program below draws the line at 5 ms.
5. Shift the three parts into place and join them.

All of this must happen under one lock or in one thread, because it reads and changes the last time and the sequence.

### UUIDv7: 128 bits
RFC 9562 defined it in May 2024. It has the Unix time in milliseconds first, and random bits after it:

```fields
Unix time in ms:48, version:4, random:12
variant:2, random:62
```

There is no machine number to manage. In exchange, uniqueness is only extremely probable, and the id is twice as long.

## Worked example
A generator starts its time at 1 January 2025. It has machine number 7. Now 1,000 ms have passed, and it needs two ids.

| Part | Calculation | Value |
|---|---|---|
| Time | 1,000 x 2^22 | 4,194,304,000 |
| Machine | 7 x 2^12 | 28,672 |
| Sequence | 0 | 0 |
| First id | sum | 4,194,332,672 |
| Second id | sequence 1 | 4,194,332,673 |

The time is multiplied by 2^22 because 10 + 12 = 22 bits stand to the right of it.

Go back from the id: 4,194,332,672 / 2^22 = 1,000 and a rest of 28,672. The rest / 2^12 = 7. So the id tells everybody who sees it when and where it was made.

The limit per machine is 4,096 ids per millisecond, about 4 million per second.

## In code
A Snowflake generator with a clock that the program moves by hand. So you can see the three special cases: a full millisecond, a clock that goes back a little, and one that goes back a lot.

```python
class Clock:
    def __init__(self, ms): self.ms = ms
    def wait(self): self.ms += 1            # a real one sleeps

class Snowflake:
    def __init__(self, machine, clock):
        self.machine, self.clock, self.last, self.seq = machine, clock, -1, 0

    def next(self):
        behind = self.last - self.clock.ms
        if behind > 5:
            raise RuntimeError(f"clock is {behind} ms behind")
        while self.clock.ms < self.last:    # a small step back: wait
            self.clock.wait()
        if self.clock.ms == self.last:
            self.seq = (self.seq + 1) & 4095
            if self.seq == 0:               # 4,096 ids used in this ms
                self.clock.wait()
        else:
            self.seq = 0
        self.last = self.clock.ms
        return self.last << 22 | self.machine << 12 | self.seq

def show(name, i):
    print(f"{name}: {i} = time {i >> 22}, machine {i >> 12 & 1023}, seq {i & 4095}")

clock = Clock(1000)
gen = Snowflake(7, clock)
ids = [gen.next() for _ in range(4097)]
show("first", ids[0])
show("second", ids[1])
show("number 4097", ids[4096])
clock.ms = 999
ids.append(gen.next())
show("after a small step back", ids[-1])
print("all rising:", "yes" if all(a < b for a, b in zip(ids, ids[1:])) else "no")
clock.ms = 500
try:
    gen.next()
except RuntimeError as e:
    print("refused:", e)
```

```java
import java.util.*;

public class Main {
    static class Clock {
        long ms;
        Clock(long ms) { this.ms = ms; }
        void await() { ms++; }                      // a real one sleeps
    }

    static class Snowflake {
        final long machine; final Clock clock;
        long last = -1, seq = 0;
        Snowflake(long machine, Clock clock) { this.machine = machine; this.clock = clock; }

        synchronized long next() {                  // one thread at a time
            long behind = last - clock.ms;
            if (behind > 5) throw new IllegalStateException("clock is " + behind + " ms behind");
            while (clock.ms < last) clock.await();  // a small step back: wait
            if (clock.ms == last) {
                seq = (seq + 1) & 4095;
                if (seq == 0) clock.await();        // 4,096 ids used in this ms
            } else seq = 0;
            last = clock.ms;
            return last << 22 | machine << 12 | seq;
        }
    }

    static void show(String name, long i) {
        System.out.printf("%s: %d = time %d, machine %d, seq %d%n",
            name, i, i >> 22, i >> 12 & 1023, i & 4095);
    }

    public static void main(String[] args) {
        var clock = new Clock(1000);
        var gen = new Snowflake(7, clock);
        var ids = new ArrayList<Long>();
        for (int k = 0; k < 4097; k++) ids.add(gen.next());
        show("first", ids.get(0));
        show("second", ids.get(1));
        show("number 4097", ids.get(4096));
        clock.ms = 999;
        ids.add(gen.next());
        show("after a small step back", ids.getLast());
        boolean rising = true;
        for (int k = 1; k < ids.size(); k++) rising &= ids.get(k - 1) < ids.get(k);
        System.out.println("all rising: " + (rising ? "yes" : "no"));
        clock.ms = 500;
        try { gen.next(); }
        catch (IllegalStateException e) { System.out.println("refused: " + e.getMessage()); }
    }
}
```

```cpp
#include <algorithm>
#include <cstdint>
#include <functional>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

struct Clock {
    int64_t ms;
    void wait() { ms++; }                          // a real one sleeps
};

class Snowflake {
    int64_t machine, last = -1, seq = 0;
    Clock& clock;
public:
    Snowflake(int64_t m, Clock& c) : machine(m), clock(c) {}

    int64_t next() {                               // add a mutex for several threads
        int64_t behind = last - clock.ms;
        if (behind > 5)
            throw std::runtime_error("clock is " + std::to_string(behind) + " ms behind");
        while (clock.ms < last) clock.wait();      // a small step back: wait
        if (clock.ms == last) {
            seq = (seq + 1) & 4095;
            if (seq == 0) clock.wait();            // 4,096 ids used in this ms
        } else seq = 0;
        last = clock.ms;
        return (last << 22) | (machine << 12) | seq;
    }
};

void show(const std::string& name, int64_t i) {
    std::cout << name << ": " << i << " = time " << (i >> 22) << ", machine "
              << ((i >> 12) & 1023) << ", seq " << (i & 4095) << "\n";
}

int main() {
    Clock clock{1000};
    Snowflake gen(7, clock);
    std::vector<int64_t> ids;
    for (int k = 0; k < 4097; k++) ids.push_back(gen.next());
    show("first", ids[0]);
    show("second", ids[1]);
    show("number 4097", ids[4096]);
    clock.ms = 999;
    ids.push_back(gen.next());
    show("after a small step back", ids.back());
    bool rising = std::ranges::is_sorted(ids, std::less_equal<>());
    std::cout << "all rising: " << (rising ? "yes" : "no") << "\n";
    clock.ms = 500;
    try { gen.next(); } catch (const std::runtime_error& e) { std::cout << "refused: " << e.what() << "\n"; }
}
```

```go
package main

import "fmt"

type clock struct{ ms int64 }

func (c *clock) wait() { c.ms++ } // a real one sleeps

type snowflake struct { // add a sync.Mutex for several goroutines
	machine, last, seq int64
	clock              *clock
}

func (s *snowflake) next() (int64, error) {
	if behind := s.last - s.clock.ms; behind > 5 {
		return 0, fmt.Errorf("clock is %d ms behind", behind)
	}
	for s.clock.ms < s.last { // a small step back: wait
		s.clock.wait()
	}
	if s.clock.ms > s.last {
		s.seq = 0
	} else if s.seq = (s.seq + 1) & 4095; s.seq == 0 { // 4,096 ids used in this ms
		s.clock.wait()
	}
	s.last = s.clock.ms
	return s.last<<22 | s.machine<<12 | s.seq, nil
}

func show(name string, i int64) {
	fmt.Printf("%s: %d = time %d, machine %d, seq %d\n", name, i, i>>22, i>>12&1023, i&4095)
}

func main() {
	c := &clock{1000}
	gen := &snowflake{machine: 7, last: -1, clock: c}
	ids, rising := []int64{}, "yes"
	add := func() {
		id, _ := gen.next()
		if len(ids) > 0 && id <= ids[len(ids)-1] {
			rising = "no"
		}
		ids = append(ids, id)
	}
	for range 4097 {
		add()
	}
	show("first", ids[0])
	show("second", ids[1])
	show("number 4097", ids[4096])
	c.ms = 999
	add()
	show("after a small step back", ids[4097])
	fmt.Println("all rising:", rising)
	c.ms = 500
	_, err := gen.next()
	fmt.Println("refused:", err)
}
```

```js
class Clock {
  constructor(ms) { this.ms = ms; }
  wait() { this.ms++; }                       // a real one sleeps
}

class Snowflake {
  constructor(machine, clock) { Object.assign(this, { machine, clock, last: -1, seq: 0 }); }

  next() {
    const behind = this.last - this.clock.ms;
    if (behind > 5) throw new Error(`clock is ${behind} ms behind`);
    while (this.clock.ms < this.last) this.clock.wait(); // a small step back: wait
    if (this.clock.ms === this.last) {
      this.seq = (this.seq + 1) & 4095;
      if (this.seq === 0) this.clock.wait();  // 4,096 ids used in this ms
    } else this.seq = 0;
    this.last = this.clock.ms;
    // BigInt, because << on a normal number works with 32 bits only
    return BigInt(this.last) << 22n | BigInt(this.machine) << 12n | BigInt(this.seq);
  }
}

const show = (name, i) =>
  console.log(`${name}: ${i} = time ${i >> 22n}, machine ${i >> 12n & 1023n}, seq ${i & 4095n}`);

const clock = new Clock(1000), gen = new Snowflake(7, clock);
const ids = Array.from({ length: 4097 }, () => gen.next());
show('first', ids[0]);
show('second', ids[1]);
show('number 4097', ids[4096]);
clock.ms = 999;
ids.push(gen.next());
show('after a small step back', ids.at(-1));
console.log('all rising:', ids.every((x, k) => k === 0 || ids[k - 1] < x) ? 'yes' : 'no');
clock.ms = 500;
try { gen.next(); } catch (e) { console.log('refused:', e.message); }
```

```output
first: 4194332672 = time 1000, machine 7, seq 0
second: 4194332673 = time 1000, machine 7, seq 1
number 4097: 4198526976 = time 1001, machine 7, seq 0
after a small step back: 4198526977 = time 1001, machine 7, seq 1
all rising: yes
refused: clock is 501 ms behind
```

**What differs between the languages.** JavaScript needs `BigInt`. A normal number is exact only up to 2^53, and a real Snowflake id is larger. `JSON.parse` then changes the last digits without an error. So an API should send such ids as **strings**. Java has a `synchronized` method here. In C++ and Go you must add the lock yourself.

## What goes wrong
- **The clock goes back.** A time correction can set the clock some milliseconds back, see [[clocks]]. A generator that ignores this gives out the same ids a second time. Remember the last time, and wait or refuse. After a restart that memory is gone, so wait a moment before the first id, or store the last time.
- **Two machines have the same number.** This happens when somebody copies a virtual machine or a configuration file. Take the number from a [[lease-fencing|lease]] in etcd or in the database.
- **The id is used as a secret.** Snowflake ids can be guessed, and UUIDv7 shows the creation time. An id never replaces an access check. For links that open a document, use at least 128 random bits.
- **The order is trusted too much.** Two machines have slightly different clocks. A reply can get a smaller id than its question. Such ids are roughly sorted, not exactly.

| Choose | When |
|---|---|
| Database counter, 64 bits | One database, and ids are not public |
| UUIDv7 | The default for many services or for ids made by clients |
| Snowflake | You need 64 bits and can manage machine numbers |
| UUIDv4 or random text | The creation time must stay hidden |

## One level deeper
**PostgreSQL 18** has a built-in `uuidv7()`. It uses the 12 bits after the version for a fraction of a millisecond, in steps of about 0.25 microseconds. Each connection also remembers its last time. If the clock stands still or goes back, it takes the last time plus one small step. So the ids that one connection makes with `uuidv7()` always rise. Two connections have no such promise between them.

**A database counter is not free of gaps.** A PostgreSQL sequence does not go back when a transaction fails. If two transactions run at the same time, number 11 can become visible before number 10. A job that reads "all rows with id > last id" can therefore miss row 10 for ever. This is the subtle point: neither a counter nor a time-based id tells you the order of the **commits**.

**The storage engine changes the price.** InnoDB keeps the whole row inside the primary key index, and each secondary index holds a copy of the primary key. A random 16-byte key makes inserts random and all other indexes larger. In PostgreSQL the table is a separate heap, so the effect stays inside the indexes.

**Rising ids can be bad too.** If a database splits its data by **ranges** of the key, all new rows go to the last range, and one server takes all writes. Such systems want a hash of the id, or a random part first.

**Other layouts.** Instagram described 41 bits of time, 13 bits for the logical shard and 10 bits of sequence, made inside PostgreSQL. Another way is to reserve ranges. A server takes the numbers 5,001 to 6,000 from the database and gives them out from memory. Short links often do this, and then write the number in [[encoding-base|Base62]].

## Check yourself
? Why does the time stand in the highest bits of a Snowflake id?
! A comparison of two numbers starts with the highest bits. With the time there, newer ids are larger. They sort by age, and new rows go to the end of an index.

? Users report that a link opens the wrong post. The id in the database is 1849302847561728013, and the browser shows 1849302847561728000. What happened?
! The API sent the id as a JSON number. JavaScript stores numbers with 53 exact bits, so the last digits were rounded. Send the id as a string.

? Why is UUIDv7 usually better than UUIDv4 as a primary key, and when is it not?
! New UUIDv7 keys go to the end of the index, so only a few pages are busy. Random UUIDv4 keys touch pages everywhere. UUIDv7 is wrong when nobody may learn the creation time, or when the database splits data by key ranges.

? A job copies new rows with "id larger than the last one that I saw". Sometimes a row is missing. Why?
! A transaction can take its id early and commit late. The job has already passed that id when the row becomes visible. Read again with some overlap and ignore repeats, or read the changes from the log of the database.
