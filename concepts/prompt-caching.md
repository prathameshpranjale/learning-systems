short: Prompt caching keeps the work that a model did for the beginning of a prompt. The next request with exactly the same beginning skips that work, so it starts faster and costs much less.
lessons: ai-tools/20, caching/16, llm-architecture/13
---
## In plain words
A teacher reads a long story aloud before a test, and then asks one question. The next student gets the same story and another question. It would be silly to read the story again if the student could start with a head that already knows it. But if one word near the start of the story changes, everything after it may mean something else, and the reading must start again from there.

**Prompt caching** stores the state of a model after it has read the beginning of a prompt, called the **prefix**. A later request with the same prefix loads this state and reads only the rest. The answer itself is not stored. It is written new each time.

## Why it exists
A model reads the whole prompt on every request, because it has no memory between requests. A support agent with 5,000 tokens of rules and tool definitions sends the same 5,000 tokens thousands of times a day. For each of them the model calculates in every layer, and the result is the same every time.

The [[agent-loop]] makes this worse. In step 20 the prompt contains all 19 steps before it. Without a cache, the model reads step 1 twenty times.

A normal answer cache does not help here. It needs the same full question, and people hardly ever ask in the same words. Prompt caching reuses the common *part* of different questions.

## How it works
To write the next token, a model needs two vectors for each earlier token in each layer, the key and the value. Together they are the [[kv-cache]]. Within one request every server keeps it. Prompt caching keeps it for the *next* request too.

```graph
node Request 0 0
node Compare prefix 1 0
node Load state 2 0 store
node Read the rest 3 0
node Read all tokens 2 1
node Write answer 4 0
Request -> Compare prefix
Compare prefix -> Load state: same
Compare prefix -> Read all tokens: different
Load state -> Read the rest
Read the rest -> Write answer
Read all tokens -> Write answer
```

1. The server cuts the prompt into pieces and calculates a hash for each prefix. The hash of a piece includes the hash of everything before it.
2. It looks for the longest prefix that is already stored.
3. On a **hit**, it loads the state and calculates only the tokens after it.
4. On a **miss**, it calculates everything. If the prefix is marked for caching, it stores the state.
5. An entry that nobody uses for its lifetime is deleted.

### Why only the beginning?
The key and value of a token depend on all tokens before it, because [[attention]] mixes them in. The word "bank" after "river" has other values than "bank" after "money". So a stored piece is valid only when everything before it is identical. A change in the middle spoils all that follows and nothing that comes before.

```cells
Request 1: *tools, *rules, *document, question A
Request 2: *tools, *rules, *document, question B
Request 3: *tools, new rule, document, question B
```

In request 3 only the tools can come from the cache, and only if an entry was stored that ends exactly there. You ask for this with a second mark after the tools.

## Worked example
A user asks four questions about a document. Rules and document have 20,000 tokens. Each question has 100 tokens and each answer 300. The prices are typical for the Claude API: writing costs 1.25 times the normal input price, reading 0.1 times (newer models charge 0.05 or even 0.025). The unit is one normal input token.

| Request | Read from cache | Written | Cost | Cost without cache |
|---|---|---|---|---|
| 1 | 0 | 20,100 | 25,125 | 20,100 |
| 2 | 20,100 | 400 | 2,510 | 20,500 |
| 3 | 20,500 | 400 | 2,550 | 20,900 |
| 4 | 20,900 | 400 | 2,590 | 21,300 |
| Sum | | | 32,775 | 82,800 |

The saving is 60%. The first request is *more* expensive than without a cache. If the user asks only one question, you lose 25%. The second question already pays it back.

In requests 2 to 4, the 400 new tokens are the last answer and the new question.

## In code
A simulation of the bill. Four requests arrive at minutes 0, 2, 4 and 12, and an entry lives for 5 minutes after its last use. The program compares two orders of the same blocks. The mark `|` says how far to cache.

```python
SIZE = {"rules": 3000, "tools": 2000, "clock": 20, "question": 80}
LIFETIME = 5                                     # minutes since the last use

def run(title, layout):
    cache, total = {}, 0                         # prefix text -> minute of the last use
    print(title)
    for minute in (0, 2, 4, 12):
        fixed, rest = layout.split(" | ")
        # the clock shows another time in each request, so its text differs
        prefix = fixed.replace("clock", f"clock={minute}")
        size = sum(SIZE[b] for b in fixed.split())
        hit = prefix in cache and minute - cache[prefix] <= LIFETIME
        cache[prefix] = minute                   # written now, or its life starts again
        cost = size * (10 if hit else 125) // 100 + sum(SIZE[b] for b in rest.split())
        total += cost
        print(f"  minute {minute}: {'read' if hit else 'write'} {size}, cost {cost}")
    print("  total", total)

run("stable part first", "tools rules | clock question")
run("clock before rules", "tools clock rules | question")
print("no cache\n  total", 4 * sum(SIZE.values()))
```

```java
import java.util.*;

public class Main {
    static final Map<String, Integer> SIZE =
        Map.of("rules", 3000, "tools", 2000, "clock", 20, "question", 80);
    static final int LIFETIME = 5;                       // minutes since the last use

    static int size(String blocks) {
        return Arrays.stream(blocks.split(" ")).mapToInt(SIZE::get).sum();
    }

    static void run(String title, String fixed, String rest) {
        var cache = new HashMap<String, Integer>();      // prefix text -> minute of the last use
        int total = 0;
        System.out.println(title);
        for (int minute : new int[]{0, 2, 4, 12}) {
            // the clock shows another time in each request, so its text differs
            String prefix = fixed.replace("clock", "clock=" + minute);
            Integer used = cache.put(prefix, minute);    // written now, or its life starts again
            boolean hit = used != null && minute - used <= LIFETIME;
            int cost = size(fixed) * (hit ? 10 : 125) / 100 + size(rest);
            total += cost;
            System.out.println("  minute " + minute + ": " + (hit ? "read " : "write ")
                + size(fixed) + ", cost " + cost);
        }
        System.out.println("  total " + total);
    }

    public static void main(String[] args) {
        run("stable part first", "tools rules", "clock question");
        run("clock before rules", "tools clock rules", "question");
        System.out.println("no cache\n  total " + 4 * size("rules tools clock question"));
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>
#include <vector>
using std::string;
using Blocks = std::vector<string>;

const std::map<string, int> SIZE = {
    {"rules", 3000}, {"tools", 2000}, {"clock", 20}, {"question", 80}};
const int LIFETIME = 5;                              // minutes since the last use

int size_of(const Blocks& blocks) {
    int sum = 0;
    for (const auto& b : blocks) sum += SIZE.at(b);
    return sum;
}

void run(const string& title, const Blocks& fixed, const Blocks& rest) {
    std::map<string, int> cache;                     // prefix text -> minute of the last use
    int total = 0;
    std::cout << title << "\n";
    for (int minute : {0, 2, 4, 12}) {
        string prefix;
        for (const auto& b : fixed) {                // the clock text differs in each request
            prefix += b;
            prefix += b == "clock" ? "=" + std::to_string(minute) + " " : " ";
        }
        const auto it = cache.find(prefix);
        const bool hit = it != cache.end() && minute - it->second <= LIFETIME;
        cache[prefix] = minute;                      // written now, or its life starts again
        const int cost = size_of(fixed) * (hit ? 10 : 125) / 100 + size_of(rest);
        total += cost;
        std::cout << "  minute " << minute << ": " << (hit ? "read " : "write ")
                  << size_of(fixed) << ", cost " << cost << "\n";
    }
    std::cout << "  total " << total << "\n";
}

int main() {
    run("stable part first", {"tools", "rules"}, {"clock", "question"});
    run("clock before rules", {"tools", "clock", "rules"}, {"question"});
    std::cout << "no cache\n  total "
              << 4 * size_of({"rules", "tools", "clock", "question"}) << "\n";
}
```

```go
package main

import (
	"fmt"
	"strings"
)

var size = map[string]int{"rules": 3000, "tools": 2000, "clock": 20, "question": 80}

const lifetime = 5 // minutes since the last use

func sizeOf(blocks string) (sum int) {
	for _, b := range strings.Fields(blocks) {
		sum += size[b]
	}
	return sum
}

func run(title, fixed, rest string) {
	cache, total := map[string]int{}, 0 // prefix text -> minute of the last use
	fmt.Println(title)
	for _, minute := range []int{0, 2, 4, 12} {
		// the clock shows another time in each request, so its text differs
		prefix := strings.Replace(fixed, "clock", fmt.Sprint("clock=", minute), 1)
		used, ok := cache[prefix]
		cache[prefix] = minute // written now, or its life starts again
		word, percent := "write", 125
		if ok && minute-used <= lifetime {
			word, percent = "read", 10
		}
		cost := sizeOf(fixed)*percent/100 + sizeOf(rest)
		total += cost
		fmt.Printf("  minute %d: %s %d, cost %d\n", minute, word, sizeOf(fixed), cost)
	}
	fmt.Println("  total", total)
}

func main() {
	run("stable part first", "tools rules", "clock question")
	run("clock before rules", "tools clock rules", "question")
	fmt.Println("no cache\n  total", 4*sizeOf("rules tools clock question"))
}
```

```js
const SIZE = { rules: 3000, tools: 2000, clock: 20, question: 80 };
const LIFETIME = 5; // minutes since the last use
const sizeOf = blocks => blocks.reduce((sum, b) => sum + SIZE[b], 0);

function run(title, fixed, rest) {
  const cache = new Map(); // prefix text -> minute of the last use
  let total = 0;
  console.log(title);
  for (const minute of [0, 2, 4, 12]) {
    // the clock shows another time in each request, so its text differs
    const prefix = fixed.map(b => b === 'clock' ? `clock=${minute}` : b).join(' ');
    const hit = cache.has(prefix) && minute - cache.get(prefix) <= LIFETIME;
    cache.set(prefix, minute); // written now, or its life starts again
    const cost = sizeOf(fixed) * (hit ? 10 : 125) / 100 + sizeOf(rest);
    total += cost;
    console.log(`  minute ${minute}: ${hit ? 'read' : 'write'} ${sizeOf(fixed)}, cost ${cost}`);
  }
  console.log(`  total ${total}`);
}

run('stable part first', ['tools', 'rules'], ['clock', 'question']);
run('clock before rules', ['tools', 'clock', 'rules'], ['question']);
console.log(`no cache\n  total ${4 * sizeOf(Object.keys(SIZE))}`);
```

```output
stable part first
  minute 0: write 5000, cost 6350
  minute 2: read 5000, cost 600
  minute 4: read 5000, cost 600
  minute 12: write 5000, cost 6350
  total 13900
clock before rules
  minute 0: write 5020, cost 6355
  minute 2: write 5020, cost 6355
  minute 4: write 5020, cost 6355
  minute 12: write 5020, cost 6355
  total 25420
no cache
  total 20400
```

With the clock before the rules, the cache costs about 25% more than no cache at all, and no error appears anywhere. There is only one mark, at the end of the fixed part, so even the unchanged tools are written again each time.

**What differs between the languages.** The danger sits in how you build the prefix. Go visits a map in a random order on purpose, so a prompt built from `range` over a map changes from call to call. Java's `HashMap` promises no order, and `Map.of` can change its order between program starts. A Python `set` of strings does too. `json.Marshal` in Go sorts map keys. In Python use `json.dumps(x, sort_keys=True)`.

## What goes wrong
- **A changing value stands at the top.** A time, a request id or a user name makes each prefix unique. Move it to the end.
- **The tool list changes during the run.** Tools stand before everything else, so all is lost. Keep one list and refuse forbidden tools in code.
- **The prefix is too short.** Below a minimum length, nothing is cached, and there is no error. The newest Claude models need 512 tokens, older ones 1,024 to 4,096. Check the usage fields in the response.
- **Many requests start at once.** An entry can be used only after the first response has started. Fifty parallel requests all write. Send one first, then the rest.
- **History is shortened at each step.** Each cut changes the middle, and everything behind it is a miss. Cut rarely, and then a lot.

| Choose | When |
|---|---|
| Prompt cache | Many requests share a long beginning |
| Cache of full answers | The same input comes back exactly, as in a batch job |
| No cache mark | The long text is used only once |

## One level deeper
**What a server stores.** For a model with 32 layers and 8 key/value heads of size 128, the state is about 128 KB per token with 16-bit numbers. A prefix of 20,000 tokens needs about 2.6 GB. That is why entries live for minutes, and why providers charge for writing. A server of your own does the same: vLLM cuts prompts into blocks, for example of 16 tokens, gives each a chained hash, and removes blocks that were not used recently ([[lru]]).

**The router matters.** The state lies in the memory of one machine. If a [[load-balancer]] sends the next request to another one, it is a miss. Large systems route by a hash of the prefix, and must take care that one popular prefix does not overload a machine.

**A mark looks back only a little.** The Claude API checks at most 20 positions per mark, counting the mark itself, for an older entry. A row of parallel tool calls counts as one position, and so does a row of their results. If one step of an agent adds more than that, the old entry is not found. Set a second mark, up to four are allowed.

Prices, limits and lifetimes change several times a year. The stable knowledge is this: the cache changes cost and [[latency-bandwidth|latency]], never the content of the [[context-window]]. A cached token still takes its place in the window.

## Check yourself
? Does prompt caching return old answers?
! No. It stores the state after reading the prefix. The model still writes a new answer for each request.

? Why must the prefix be identical from the first token on?
! The stored values of each token depend on all tokens before it. If an early token changes, the stored values of all later tokens are wrong.

? A release adds the user's name to the first line of the rules. What do you see on the dashboards?
! The answers stay good, but the hit rate falls, and cost and time to first token rise. Each user now has a separate prefix, so users no longer share one entry. Move the name behind the common part.

? A job sends one request every 10 minutes with the same 50,000 tokens. The cache lives for 5 minutes and writing costs 1.25. What do you advise?
! Each request is a miss and pays 25% extra. Use a longer lifetime such as one hour: writing costs more once (2 times), and then each request reads. Or send the requests close together.
