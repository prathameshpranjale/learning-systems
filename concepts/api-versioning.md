short: API versioning lets an API change while old clients keep working. Compatible changes need no version. For breaking changes, the server supports the old and the new contract side by side.
lessons: api-design/2, api-design/10, api-design/16, microservices/20
---
## In plain words
A wall socket has a fixed shape. Behind the wall, the power company can replace every cable, and your lamp still works. If the shape itself changes, every lamp in the country stops. The company would have to offer old and new sockets for years.

An API has such a shape: its **contract**. This is every URL, field, type and rule that a client may rely on. A **backward compatible** change keeps old clients working. A **breaking change** does not. **API versioning** is the set of rules for making breaking changes: the client names the contract it was built for, and the server keeps answering in that contract until it is officially retired.

## Why it exists
You can deploy your server in minutes. You cannot deploy your clients. A mobile app stays on a phone for years without an update. A partner company plans a change for next quarter. A script runs on a machine that nobody remembers.

So at any time, many generations of clients call one server. Without rules, two bad things happen. Either a harmless looking change, such as a renamed field, stops thousands of apps at once. Or the team is afraid of this and never cleans up anything.

The same problem exists between your own services, even if you own all of them. During a rolling deployment, old and new instances run together for some minutes.

## How it works
### 1. Decide if the change breaks anybody
Requests and responses follow opposite rules. In a request the server is the reader, so it may **accept more**. In a response the client is the reader, so the server must **keep every promise**.

| Change | In a request | In a response |
|---|---|---|
| Add an optional field | Safe | Safe, if clients ignore unknown fields |
| Remove a field | Safe only if the server ignores it | Breaking |
| Rename a field or change its type | Breaking | Breaking |
| Optional becomes required | Breaking | Safe |
| Required becomes optional | Safe | Breaking, the value may be missing |
| Add an enum value | Safe | Risky for clients with a fixed list |

### 2. If it breaks, let the client name its version
| Place | Example | Price |
|---|---|---|
| Path | `/v2/parcels/7` | The same parcel has two URLs |
| Header | `X-GitHub-Api-Version: 2026-03-10` | Invisible in a browser, and a cache needs `Vary` |
| Account setting | Stripe pins an account to a version | Harder to see which version answers |

All three work in a [[rest|REST]] API. The path is the easiest to understand, route and test, so many public APIs use it.

### 3. Keep one core and translate at the edge
Do not copy the whole program for each version. The business code knows only the newest shape. Small steps translate the answer backwards, one version at a time. Requests go the other way: the steps lift an old request up to the newest shape, oldest step first, before the core sees it.

```graph
node Client of 2024 0 0 user
node Client of 2026 0 1 user
node Step 2025 to 2024 1 0
node Step 2026 to 2025 2 0
node Current code 3 1
Current code -> Client of 2026: newest shape
Current code -> Step 2026 to 2025
Step 2026 to 2025 -> Step 2025 to 2024
Step 2025 to 2024 -> Client of 2024: old shape
```

### 4. Retire old versions in the open
Announce a date, mark the replies, measure who still calls, contact them, then switch off. Two headers help programs to notice: `Deprecation` (RFC 9745) says since when the version should not be used, `Sunset` (RFC 8594) says when it may stop.

```
Deprecation: @1801440000
Sunset: Tue, 01 Feb 2028 00:00:00 GMT
```

The first date is 1 February 2027 as a Unix time. The second one uses the usual HTTP date format.

## Worked example
A parcel API has three versions, named by date.

| Version | What changed | Reply for parcel 7 |
|---|---|---|
| 2024-03-01 | First version | `status: in_transit, weight: "1.5 kg"` |
| 2025-06-01 | Weight becomes a number in grams | `status: in_transit, weight_grams: 1500` |
| 2026-09-01 | New status `held` | `status: held, weight_grams: 1500` |

A client of 2024 asks for the parcel. The core returns `held` and `1500`. Two steps run, newest first:

1. Version 2026-09-01 is newer than the client. Its step replaces `held` with the nearest status that the client knows: `in_transit`.
2. Version 2025-06-01 is newer too. Its step turns `1500` into `"1.5 kg"`: 1500 / 1000 = 1.5.

A client of 2025 gets only step 1. With 3 versions there are 2 small steps. The next version adds one more step and touches no old one.

## In code
The same example as a program without a network. Each step contains the date of the version that introduced the change.

```python
def without_held(reply):
    if reply["status"] == "held":
        reply["status"] = "in_transit"          # the nearest value that old clients know

def weight_as_text(reply):
    grams = reply.pop("weight_grams")
    reply["weight"] = f"{grams // 1000}.{grams % 1000 // 100} kg"

# Newest first. Each step undoes the change that this version introduced.
STEPS = [("2026-09-01", without_held), ("2025-06-01", weight_as_text)]
VERSIONS = ["2024-03-01", "2025-06-01", "2026-09-01"]

def load_parcel():                              # the core knows only the newest shape
    return {"id": 7, "status": "held", "weight_grams": 1500}

def get_parcel(version=None):
    version = version or VERSIONS[0]            # old clients never sent a version
    if version not in VERSIONS:
        return "400 unknown version"
    reply = load_parcel()
    for introduced, undo in STEPS:
        if version < introduced:                # ISO dates sort correctly as text
            undo(reply)
    return "200 " + " ".join(f"{k}={reply[k]}" for k in sorted(reply))

for v in (*VERSIONS, None, "2023-01-01"):
    print(v or "no header", "->", get_parcel(v))
```

```java
import java.util.*;
import java.util.function.Consumer;
import java.util.stream.Collectors;

public class Main {
    record Step(String introduced, Consumer<Map<String, String>> undo) {}

    static void withoutHeld(Map<String, String> reply) {
        reply.replace("status", "held", "in_transit"); // the nearest value that old clients know
    }

    static void weightAsText(Map<String, String> reply) {
        int grams = Integer.parseInt(reply.remove("weight_grams"));
        reply.put("weight", grams / 1000 + "." + grams % 1000 / 100 + " kg");
    }

    // Newest first. Each step undoes the change that this version introduced.
    static final List<Step> STEPS = List.of(
        new Step("2026-09-01", Main::withoutHeld), new Step("2025-06-01", Main::weightAsText));
    static final List<String> VERSIONS = List.of("2024-03-01", "2025-06-01", "2026-09-01");

    static Map<String, String> loadParcel() {          // the core knows only the newest shape
        return new TreeMap<>(Map.of("id", "7", "status", "held", "weight_grams", "1500"));
    }

    static String getParcel(String asked) {
        String version = asked == null ? VERSIONS.getFirst() : asked; // old clients sent none
        if (!VERSIONS.contains(version)) return "400 unknown version";
        var reply = loadParcel();
        for (Step s : STEPS)                           // ISO dates sort correctly as text
            if (version.compareTo(s.introduced()) < 0) s.undo().accept(reply);
        return "200 " + reply.entrySet().stream()
            .map(e -> e.getKey() + "=" + e.getValue()).collect(Collectors.joining(" "));
    }

    public static void main(String[] args) {
        for (String v : VERSIONS) System.out.println(v + " -> " + getParcel(v));
        System.out.println("no header -> " + getParcel(null));
        System.out.println("2023-01-01 -> " + getParcel("2023-01-01"));
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <map>
#include <string>
#include <vector>
using std::string;
using Reply = std::map<string, string>;

void without_held(Reply& reply) {
    if (reply["status"] == "held") reply["status"] = "in_transit";  // old clients know this one
}

void weight_as_text(Reply& reply) {
    int grams = std::stoi(reply.at("weight_grams"));
    reply.erase("weight_grams");
    string whole = std::to_string(grams / 1000), tenths = std::to_string(grams % 1000 / 100);
    reply["weight"] = whole + "." + tenths + " kg";
}

struct Step { string introduced; void (*undo)(Reply&); };

// Newest first. Each step undoes the change that this version introduced.
const std::vector<Step> STEPS = {{"2026-09-01", without_held}, {"2025-06-01", weight_as_text}};
const std::vector<string> VERSIONS = {"2024-03-01", "2025-06-01", "2026-09-01"};

Reply load_parcel() {                          // the core knows only the newest shape
    return {{"id", "7"}, {"status", "held"}, {"weight_grams", "1500"}};
}

string get_parcel(string version) {
    if (version.empty()) version = VERSIONS.front();   // old clients never sent a version
    if (std::find(VERSIONS.begin(), VERSIONS.end(), version) == VERSIONS.end())
        return "400 unknown version";
    Reply reply = load_parcel();
    for (auto& step : STEPS)
        if (version < step.introduced) step.undo(reply);   // ISO dates sort correctly as text
    string out = "200";
    for (auto& [key, value] : reply) out += " " + key + "=" + value;
    return out;
}

int main() {
    for (auto& v : VERSIONS) std::cout << v << " -> " << get_parcel(v) << "\n";
    std::cout << "no header -> " << get_parcel("") << "\n";
    std::cout << "2023-01-01 -> " << get_parcel("2023-01-01") << "\n";
}
```

```go
package main

import (
	"cmp"
	"fmt"
	"slices"
)

type reply map[string]any

func withoutHeld(r reply) {
	if r["status"] == "held" {
		r["status"] = "in_transit" // the nearest value that old clients know
	}
}

func weightAsText(r reply) {
	grams := r["weight_grams"].(int)
	delete(r, "weight_grams")
	r["weight"] = fmt.Sprintf("%d.%d kg", grams/1000, grams%1000/100)
}

// Newest first. Each step undoes the change that this version introduced.
var steps = []struct {
	introduced string
	undo       func(reply)
}{{"2026-09-01", withoutHeld}, {"2025-06-01", weightAsText}}

var versions = []string{"2024-03-01", "2025-06-01", "2026-09-01"}

func getParcel(version string) string {
	version = cmp.Or(version, versions[0]) // old clients never sent a version
	if !slices.Contains(versions, version) {
		return "400 unknown version"
	}
	r := reply{"id": 7, "status": "held", "weight_grams": 1500} // the core: only the newest shape
	for _, s := range steps {
		if version < s.introduced { // ISO dates sort correctly as text
			s.undo(r)
		}
	}
	out := "200"
	for _, key := range []string{"id", "status", "weight", "weight_grams"} {
		if value, ok := r[key]; ok {
			out += fmt.Sprintf(" %s=%v", key, value)
		}
	}
	return out
}

func main() {
	for _, v := range append(versions, "", "2023-01-01") {
		fmt.Println(cmp.Or(v, "no header"), "->", getParcel(v))
	}
}
```

```js
function withoutHeld(reply) {
  if (reply.status === 'held') reply.status = 'in_transit'; // the nearest value old clients know
}

function weightAsText(reply) {
  const grams = reply.weight_grams;
  delete reply.weight_grams;
  reply.weight = `${Math.floor(grams / 1000)}.${Math.floor((grams % 1000) / 100)} kg`;
}

// Newest first. Each step undoes the change that this version introduced.
const STEPS = [['2026-09-01', withoutHeld], ['2025-06-01', weightAsText]];
const VERSIONS = ['2024-03-01', '2025-06-01', '2026-09-01'];

// The core knows only the newest shape
const loadParcel = () => ({ id: 7, status: 'held', weight_grams: 1500 });

function getParcel(version = VERSIONS[0]) {     // old clients never sent a version
  if (!VERSIONS.includes(version)) return '400 unknown version';
  const reply = loadParcel();
  for (const [introduced, undo] of STEPS) {
    if (version < introduced) undo(reply);      // ISO dates sort correctly as text
  }
  return '200 ' + Object.keys(reply).sort().map((k) => `${k}=${reply[k]}`).join(' ');
}

for (const v of [...VERSIONS, undefined, '2023-01-01']) {
  console.log(v ?? 'no header', '->', getParcel(v));
}
```

```output
2024-03-01 -> 200 id=7 status=in_transit weight=1.5 kg
2025-06-01 -> 200 id=7 status=in_transit weight_grams=1500
2026-09-01 -> 200 id=7 status=held weight_grams=1500
no header -> 200 id=7 status=in_transit weight=1.5 kg
2023-01-01 -> 400 unknown version
```

A request without a version gets the **oldest** contract. If it got the newest one, each release would break the clients that never sent a version.

**What differs between the languages.** The important difference is what a *client* does with an unknown field. `JSON.parse` in JavaScript, `json.loads` in Python and `encoding/json` in Go accept it. In Java, Jackson 2 throws an exception by default when it fills a class (`FAIL_ON_UNKNOWN_PROPERTIES`). Spring Boot switches this off, and Jackson 3 changed the default. So even an added field can break a strict client.

## What goes wrong
- **"It is only a new status."** Old apps have a `switch` without a default branch and show an empty screen. Fix: say in the documentation from day one that new values can come, and translate them for old versions.
- **The meaning changes, the shape does not.** `price` was without tax and is now with tax. No schema tool notices it. Fix: a new field with a new name.
- **A new version for every small thing.** After two years there are nine versions to test and secure. Fix: prefer additions, and collect breaking changes for one rare release.
- **Switched off by calendar only.** The date comes, and a large customer stops working. Fix: count calls per version **and per client** before the date.

| Choose | When |
|---|---|
| Add a field, no version | Nearly always |
| [[expand-contract]] | You control all clients and can see when the last one has moved |
| New version | Outside clients, and the old shape cannot stay |

## One level deeper
**Old clients can destroy new data.** A new version adds the field `note`. An old app reads the parcel, drops the unknown field, changes the address and sends everything back with PUT. PUT means "replace", so the note is deleted. Nobody made an error in their own code. Fixes: use PATCH for partial changes, or let the server keep fields that this client version does not know.

**Binary formats move the promise.** In Protocol Buffers, the field *number* is the contract, not the name. A deleted number must be marked `reserved`, or a later field may read old bytes with a wrong meaning. See [[serialization]].

**Your real contract is larger than the documented one.** With enough users, somebody depends on the order of a list, the text of an error or the length of an ID. This is known as Hyrum's law. Change such details slowly, and watch the error rate.

**Real policies.** GitHub names versions by date. A request without the version header gets `2022-11-28`, and a version is supported for 24 months after a newer one appears. Asking for a version that is no longer supported returns 410. Its list of breaking changes includes a new validation rule on an existing parameter, which many teams forget.

## Check yourself
? Is making an optional request field required a breaking change?
! Yes. Old clients do not send it, so their requests now fail. In a response, the same change is safe, because clients then get more than was promised.

? Why should a client ignore fields that it does not know?
! Then the server can add fields without a new version. A strict client turns every addition into a breaking change.

? Your API uses a version header. A CDN sometimes returns the wrong shape. What is missing?
! `Vary` with the name of the version header. Without it, the cache treats all versions of a URL as the same content and gives the reply of one version to clients of another.

? After a release, notes on some parcels disappear. It happens only to users who also have an old phone. Explain it.
! The old app does not know the field `note`. It reads the parcel, loses the field, and writes the full object back with PUT. The server understands the missing field as "delete it". Offer PATCH, or treat a field that this version does not know as unchanged.
