short: A write-ahead log is a file to which a database appends every change before it changes the real data on disk. After a crash, the database reads the log and repeats what is missing.
lessons: storage-engines/5, sql/11, storage-engines/1, storage-engines/17
---
## In plain words
A shopkeeper has a large ledger with a page for each customer. Finding the right pages takes time. So at the counter he only writes each sale into a small notebook, line after line. In the evening he copies the lines into the ledger. If he is interrupted while copying, nothing is lost: he opens the notebook and continues.

The notebook is the **write-ahead log**, or **WAL**. The ledger is the data on disk. The precise rule is: the log record of a change must be safely on disk **before** the changed page is written there, and a commit counts only when its commit record is safely on disk.

## Why it exists
A [[transaction]] changes a row and two index entries. That is three pages at three different places. Two things can go wrong if the database writes them directly:

- **It is slow.** Each commit would have to wait for three scattered page writes.
- **It is unsafe.** The power can fail after the first page. Then the row is new and the indexes are old.

An older method copies the old pages to a second file, changes the originals, and then deletes the copy. SQLite offers it as its rollback journal. It is safe, but each commit waits more often.

The log solves both problems. It is **one** file that only grows at the end, so a commit is one small [[disk-io|sequential write]]. And it is an ordered list of what was meant to happen, so after a crash the database can finish the work or ignore it.

## How it works
Each log record has a position, the **LSN** (log sequence number). It says which transaction changed which page, and how.

```seq
Client -> Database: UPDATE two accounts
Database -> Pages in memory: change them, mark them dirty
Database -> Log in memory: append two records
Client -> Database: COMMIT
Database -> Log in memory: append the commit record
Database -> Log on disk: write and fsync
Database --> Client: OK
note: seconds or minutes later
Database -> Pages on disk: write the dirty pages
```

1. The change happens in the [[buffer-pool]], in memory only.
2. The log records are appended in memory too.
3. At COMMIT the log goes to the disk with `fsync`. This is needed because a plain write only reaches the [[page-cache]].
4. Now the client gets its OK. The data pages on disk are still old, and that is fine.

### Recovery
After a crash the memory is empty, and the pages on disk are a mix of old and new. The database starts at the last checkpoint and reads the log forward. Each page stores the LSN of its last change. If the page is older than the record, the change is applied again (**redo**). If not, it is skipped. So recovery can crash and start again without harm.

What about changes of transactions that never committed? InnoDB takes them back with stored old values (**undo**). PostgreSQL needs no undo. The unfinished row version stays in the table, but it is invisible, and [[mvcc]] ignores it.

### Checkpoint
The log cannot grow for ever. A **checkpoint** writes all pages that were dirty when it began. After it, the older part of the log is no longer needed for crash recovery. PostgreSQL does it every 5 minutes, or earlier if about 1 GB of log was written (`max_wal_size`).

## Worked example
Four accounts: A = 100, B = 100, C = 50, D = 50. Two transfers run at the same time. T1 moves 30 from A to B. T2 moves 30 from C to D. The data pages on disk are still old, so everything depends on the log.

| Last record on disk | Finished | After recovery | Sum |
|---|---|---|---|
| 1: T1 sets A to 70 | None | 100, 100, 50, 50 | 300 |
| 2: T2 sets C to 20 | None | 100, 100, 50, 50 | 300 |
| 3: T1 sets B to 130 | None | 100, 100, 50, 50 | 300 |
| 4: T1 COMMIT | T1 | 70, 130, 50, 50 | 300 |
| 5: T2 sets D to 80 | T1 | 70, 130, 50, 50 | 300 |
| 6: T2 COMMIT | T1, T2 | 70, 130, 20, 80 | 300 |

The sum is 300 in each line. There is no moment at which money disappears.

Now the cost. 1,000 such transactions each change 3 pages of 8 KB. Writing the pages at each commit would be 1,000 x 3 x 8 KB = 24 MB at scattered places. If one transaction needs about 300 bytes of log, the log is 300 KB in one place: 80 times less.

## In code
A simulation with the log of the example as text. It cuts the log after **every possible byte**, as if the power had failed there, and recovers each time. Each line ends with a checksum, so that a half-written or damaged record is noticed. The simulation is redo only: it assumes that no unfinished change has reached the data on disk.

```python
START = {"A": 100, "B": 100, "C": 50, "D": 50}

def checksum(text):
    h = 0
    for c in text:
        h = (h * 31 + ord(c)) % 9973
    return h

def record(body):
    return f"{body} #{checksum(body)}\n"

def recover(log):
    data, open_changes = dict(START), {}
    for line in log.split("\n")[:-1]:              # the part after the last newline is torn
        body, _, check = line.partition(" #")
        if check != str(checksum(body)):
            break                                  # nothing after a damaged record is trusted
        tx, name, *value = body.split(" ")
        if name == "COMMIT":
            data.update(open_changes.pop(tx, {}))  # only now the changes count
        else:
            open_changes.setdefault(tx, {})[name] = int(value[0])
    return " ".join(f"{k}={v}" for k, v in data.items()) + f" sum={sum(data.values())}"

bodies = ["1 A 70", "2 C 20", "1 B 130", "1 COMMIT", "2 D 80", "2 COMMIT"]
log = "".join(record(b) for b in bodies)

first, state = 0, recover("")
for cut in range(1, len(log) + 1):
    now = recover(log[:cut])
    if now != state:
        print(f"cut after {first} to {cut - 1} bytes: {state}")
        first, state = cut, now
print(f"complete, {first} bytes: {state}")
print("record 4 damaged:", recover(log.replace("1 COMMIT", "1 COMMYT")))
```

```java
import java.util.*;

public class Main {
    static int checksum(String text) {
        int h = 0;
        for (char c : text.toCharArray()) h = (h * 31 + c) % 9973;
        return h;
    }

    static String recover(String log) {
        var data = new TreeMap<>(Map.of("A", 100, "B", 100, "C", 50, "D", 50));
        var open = new HashMap<String, Map<String, Integer>>();
        String whole = log.substring(0, log.lastIndexOf('\n') + 1);  // the rest is a torn record
        for (String line : whole.lines().toList()) {
            String[] part = line.split(" #");
            if (!part[1].equals("" + checksum(part[0])))
                break;                             // nothing after a damaged record is trusted
            String[] f = part[0].split(" ");
            var changes = open.computeIfAbsent(f[0], tx -> new HashMap<>());
            if (f[1].equals("COMMIT")) data.putAll(changes);         // only now they count
            else changes.put(f[1], Integer.valueOf(f[2]));
        }
        var out = new StringBuilder();
        data.forEach((k, v) -> out.append(k).append('=').append(v).append(' '));
        return out + "sum=" + data.values().stream().mapToInt(v -> v).sum();
    }

    public static void main(String[] args) {
        String log = "";
        for (String b : List.of("1 A 70", "2 C 20", "1 B 130", "1 COMMIT", "2 D 80", "2 COMMIT"))
            log += b + " #" + checksum(b) + "\n";

        int first = 0;
        String state = recover("");
        for (int cut = 1; cut <= log.length(); cut++) {
            String now = recover(log.substring(0, cut));
            if (now.equals(state)) continue;
            System.out.println("cut after " + first + " to " + (cut - 1) + " bytes: " + state);
            first = cut;
            state = now;
        }
        System.out.println("complete, " + first + " bytes: " + state);
        System.out.println("record 4 damaged: " + recover(log.replace("1 COMMIT", "1 COMMYT")));
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <sstream>
#include <string>

int checksum(const std::string& text) {
    int h = 0;
    for (char c : text) h = (h * 31 + c) % 9973;
    return h;
}

std::string recover(const std::string& log) {
    std::map<std::string, int> data{{"A", 100}, {"B", 100}, {"C", 50}, {"D", 50}};
    std::map<std::string, std::map<std::string, int>> open;
    size_t from = 0;
    for (size_t end; (end = log.find('\n', from)) != std::string::npos; from = end + 1) {
        std::string line = log.substr(from, end - from);   // text without a newline is torn
        size_t mark = line.find(" #");
        std::string body = line.substr(0, mark);
        if (line.substr(mark + 2) != std::to_string(checksum(body)))
            break;                                 // nothing after a damaged record is trusted
        std::istringstream fields(body);
        std::string tx, name;
        fields >> tx >> name;
        if (name == "COMMIT") for (auto& [k, v] : open[tx]) data[k] = v;   // only now they count
        else fields >> open[tx][name];
    }
    std::ostringstream out;
    int sum = 0;
    for (auto& [k, v] : data) { out << k << "=" << v << " "; sum += v; }
    out << "sum=" << sum;
    return out.str();
}

int main() {
    std::string log;
    for (std::string b : {"1 A 70", "2 C 20", "1 B 130", "1 COMMIT", "2 D 80", "2 COMMIT"})
        log += b + " #" + std::to_string(checksum(b)) + "\n";

    size_t first = 0;
    std::string state = recover("");
    for (size_t cut = 1; cut <= log.size(); cut++) {
        std::string now = recover(log.substr(0, cut));
        if (now == state) continue;
        std::cout << "cut after " << first << " to " << cut - 1 << " bytes: " << state << "\n";
        first = cut;
        state = now;
    }
    std::cout << "complete, " << first << " bytes: " << state << "\n";
    log.replace(log.find("1 COMMIT"), 8, "1 COMMYT");
    std::cout << "record 4 damaged: " << recover(log) << "\n";
}
```

```go
package main

import (
	"fmt"
	"strconv"
	"strings"
)

func checksum(text string) string {
	h := 0
	for _, c := range text {
		h = (h*31 + int(c)) % 9973
	}
	return strconv.Itoa(h)
}

func recoverLog(log string) string {
	data := map[string]int{"A": 100, "B": 100, "C": 50, "D": 50}
	open := map[string]map[string]int{"1": {}, "2": {}}
	lines := strings.Split(log, "\n")
	for _, line := range lines[:len(lines)-1] { // the part after the last newline is torn
		body, check, _ := strings.Cut(line, " #")
		if check != checksum(body) {
			break // nothing after a damaged record is trusted
		}
		f := strings.Split(body, " ")
		if f[1] == "COMMIT" {
			for k, v := range open[f[0]] { // only now the changes count
				data[k] = v
			}
		} else {
			open[f[0]][f[1]], _ = strconv.Atoi(f[2])
		}
	}
	a, b, c, d := data["A"], data["B"], data["C"], data["D"]
	return fmt.Sprintf("A=%d B=%d C=%d D=%d sum=%d", a, b, c, d, a+b+c+d)
}

func main() {
	log := ""
	for _, b := range []string{"1 A 70", "2 C 20", "1 B 130", "1 COMMIT", "2 D 80", "2 COMMIT"} {
		log += b + " #" + checksum(b) + "\n"
	}
	first, state := 0, recoverLog("")
	for cut := 1; cut <= len(log); cut++ {
		if now := recoverLog(log[:cut]); now != state {
			fmt.Printf("cut after %d to %d bytes: %s\n", first, cut-1, state)
			first, state = cut, now
		}
	}
	fmt.Printf("complete, %d bytes: %s\n", first, state)
	fmt.Println("record 4 damaged:", recoverLog(strings.Replace(log, "1 COMMIT", "1 COMMYT", 1)))
}
```

```js
const START = { A: 100, B: 100, C: 50, D: 50 };

function checksum(text) {
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) % 9973;
  return String(h);
}

function recover(log) {
  const data = { ...START }, open = {};
  for (const line of log.split('\n').slice(0, -1)) { // the part after the last newline is torn
    const [body, check] = line.split(' #');
    if (check !== checksum(body)) break;             // nothing after a damaged record is trusted
    const [tx, name, value] = body.split(' ');
    open[tx] ??= {};
    if (name === 'COMMIT') Object.assign(data, open[tx]);   // only now the changes count
    else open[tx][name] = Number(value);
  }
  const sum = Object.values(data).reduce((a, b) => a + b);
  return Object.entries(data).map(([k, v]) => `${k}=${v}`).join(' ') + ` sum=${sum}`;
}

const bodies = ['1 A 70', '2 C 20', '1 B 130', '1 COMMIT', '2 D 80', '2 COMMIT'];
const log = bodies.map(b => `${b} #${checksum(b)}\n`).join('');

let first = 0, state = recover('');
for (let cut = 1; cut <= log.length; cut++) {
  const now = recover(log.slice(0, cut));
  if (now === state) continue;
  console.log(`cut after ${first} to ${cut - 1} bytes: ${state}`);
  first = cut;
  state = now;
}
console.log(`complete, ${first} bytes: ${state}`);
console.log('record 4 damaged:', recover(log.replace('1 COMMIT', '1 COMMYT')));
```

```output
cut after 0 to 53 bytes: A=100 B=100 C=50 D=50 sum=300
cut after 54 to 81 bytes: A=70 B=130 C=50 D=50 sum=300
complete, 82 bytes: A=70 B=130 C=20 D=80 sum=300
record 4 damaged: A=100 B=100 C=50 D=50 sum=300
```

**What differs between the languages.** Only the text handling. In a real log you write bytes and use a real checksum: `zlib.crc32` in Python, `CRC32C` in Java, `hash/crc32` in Go and `zlib.crc32` in newer versions of Node. Standard C++ has none. The more important step is missing in all five: after the append comes `fsync`, and only then the OK to the client.

## What goes wrong
- **One commit per row.** An import of a million rows waits a million times for the disk. Put 1,000 rows into one transaction, and the log is synced once for all of them.
- **`fsync = off` in production.** The order "log first, page second" is then no longer guaranteed. After a power cut the database can be damaged, not only a little old. If a second of loss is acceptable, use `synchronous_commit = off`: the newest commits may be lost, but the data stays consistent.
- **The log fills the disk.** In PostgreSQL, a replication slot keeps the log until its reader has read it. If the reader is dead, the log grows until the server stops. Set `max_slot_wal_keep_size` and raise an alarm early.
- **Long recovery.** With rare checkpoints, there is much log to repeat after a crash. With very frequent ones, the disk is busy with pages all the time.

## One level deeper
**Group commit.** If an `fsync` takes 1 ms, are 1,000 commits per second the limit? Only for a single connection. While one `fsync` runs, other transactions add their commit records. The next `fsync` covers all of them. More load makes the groups larger.

**Torn pages.** A page of 8 KB can be half written when the power fails. A small log record cannot repair such a page. PostgreSQL therefore writes the **whole page** into the log at its first change after a checkpoint. So the log volume jumps after each checkpoint. InnoDB writes pages to a separate area first, the doublewrite buffer.

**The log is more than a safety net.** It contains every change in order. [[replication]] sends it to another server, which repeats it. An old backup plus the log since then gives the state of any second in between.

**The same idea is everywhere.** An [[lsm-tree]] protects its memory table with a WAL. File systems such as ext4 call it a journal, and by default ext4 puts only metadata into it (names, sizes, block lists), not the content of files. The append-only file of Redis is a relative, but not write-ahead: Redis runs the command first and logs it afterwards, see [[persistence-redis]].

The subtle point: for everything since the last checkpoint, the log is the truth. The data files only catch up with it later.

## Check yourself
? Why is it faster to write a change twice, to the log and later to the page?
! The client waits only for the log, and the log is one small sequential write. The page is written later, without a waiting client, and many changes to one page become one write.

? The server crashes after COMMIT returned OK, but before the data page was written. What happens at the restart?
! The page on disk is old, and its LSN is smaller than that of the log record. Recovery applies the record again. The change is there before the first client connects.

? What is the difference between losing the last commits and having a corrupt database?
! In the first case, the state is a correct older one: complete transactions, only the newest are missing. In the second case, pages do not fit together, for example an index points to a row that does not exist. The order of log and page writes prevents the second.

? Every five minutes, the write latency of a PostgreSQL server rises and the log grows faster. What do you suspect?
! Checkpoints. After each one, the first change to every page puts the whole page into the log. In addition, the dirty pages are written. Check the checkpoint statistics. If they come early because `max_wal_size` was reached, raise `max_wal_size`.
