short: A Dockerfile is a list of steps that make an image. The build cache keeps the result of each step, so that the next build repeats only the steps after the first change.
lessons: containers/10, containers/8, microservices/7
---
## In plain words
You cook a soup from a recipe with five steps, and you put a small portion of each stage into the fridge. Tomorrow you change the spice in step 4. You take the portion from step 3 and continue from there. If you change step 1, all portions are useless, because each one contains the step before it.

A **Dockerfile** is the recipe for a [[container-image|container image]]. The **build cache** stores the result of every step under a key. The key is made from the step itself, its input files, and the key of the step before.

## Why it exists
A build does slow things: it downloads a base image, installs hundreds of libraries, and compiles. A developer changes one line and builds again, 30 times a day. Without a cache, each of these builds repeats all the work.

The hard part is not to store the results. It is to know when a stored result is still right. If the builder reuses too much, you ship old code. If it reuses too little, you wait. So the builder needs a rule that is cheap to check. It cannot ask "would this command give the same result?", because only running the command can answer that. It asks a simpler question: "are the inputs that I know about the same?"

## How it works
**BuildKit**, the builder in Docker, calculates one key per step with a [[hash-function]].

```graph
node FROM 0 0
node COPY package files 1 0
node RUN npm ci 2 0
node COPY source 3 0
node RUN build 4 0
node package.json, lock 1 1 store
node Source files 3 1 store
FROM -> COPY package files: key
COPY package files -> RUN npm ci: key
RUN npm ci -> COPY source: key
COPY source -> RUN build: key
package.json, lock -> COPY package files: content
Source files -> COPY source: content
```

1. For `FROM`, the key comes from the digest of the base image.
2. For `COPY` and `ADD`, it comes from the files: their content, names and rights. The modification time does not count.
3. For `RUN`, it comes from the **text** of the command. Environment variables and build arguments that the command can see count too. The builder does not look at what the command would download.
4. The key of the step before is part of every key.
5. If the store has a result for this key, that is a **hit**, and the step is skipped. If not, it is a **miss**: the step runs, and its changed files are stored as a new layer.

Rule 4 has a strong effect. One changed file changes the key of its `COPY`, and so the keys of all steps after it in this stage.

### Multi-stage builds
A Dockerfile can have several `FROM` lines. Each one starts a new **stage**. A later stage takes only the files that it needs:

```
FROM node:24 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.29
COPY --from=build /app/dist /usr/share/nginx/html
```

The compiler, the sources and `node_modules` stay in the first stage. The second one has a web server and the finished files. Each stage has its own chain of keys.

## Worked example
Let us use a toy hash: `key = (3 × key before + number of the input) mod 100`. The inputs have these numbers: `FROM` 7, package files 12, `npm ci` 40, all sources 25, `build` 31. Then one source file changes, and 25 becomes 26.

| Good order | Before | After | |
|---|---|---|---|
| FROM | 7 | 7 | hit |
| COPY package files | 3 × 7 + 12 = 33 | 33 | hit |
| RUN npm ci | 99 + 40 = 139 → 39 | 39 | hit |
| COPY all | 117 + 25 = 142 → 42 | 143 → **43** | miss |
| RUN build | 126 + 31 = 157 → 57 | 160 → **60** | miss |

| Bad order | Before | After | |
|---|---|---|---|
| FROM | 7 | 7 | hit |
| COPY all | 21 + 25 = 46 | **47** | miss |
| RUN npm ci | 138 + 40 = 178 → 78 | 181 → **81** | miss |
| RUN build | 234 + 31 = 265 → 65 | 274 → **74** | miss |

Suppose a `COPY` takes 1 second, `npm ci` 60 and the build 20. After a code change, the bad order needs 1 + 60 + 20 = 81 seconds, and the good one 1 + 20 = 21 seconds. With 30 builds a day, that is 40.5 minutes against 10.5 minutes. The good order even has one step more: a cheap `COPY` of the package files. The gain comes from moving the source behind the install.

## In code
This is a simulation of the cache. No command really runs: each step has a fixed cost in seconds. The hash is FNV-1a with 32 bits, where a real builder uses SHA-256. Five builds use the same store. In the last one, the developer takes back both changes.

```python
def fnv(text):
    h = 2166136261
    for b in text.encode():
        h = (h ^ b) * 16777619 & 0xFFFFFFFF
    return f"{h:08x}"

BASE, DEPS = ("FROM node", "", 5), ("COPY package.json", "p", 1)
INSTALL, ALL, BUILD = ("RUN npm ci", "", 60), ("COPY all", "ps", 1), ("RUN build", "", 20)
FILES = [("first build", "p1", "s1"), ("no change", "p1", "s1"), ("code changed", "p1", "s2"),
         ("package changed", "p2", "s2"), ("both undone", "p1", "s1")]

def run(name, steps):
    print(name)
    store = set()
    for title, package, source in FILES:
        key, line, seconds = "", "", 0
        for text, reads, cost in steps:
            content = (package if "p" in reads else "") + (source if "s" in reads else "")
            key = fnv(key + text + content)     # the key before is part of the new key
            if key in store:
                line += " hit"
            else:
                line += " MISS"
                seconds += cost                 # only a miss does the work
                store.add(key)
        print(f"  {title}:{line}, {seconds} s, image {key}")

run("copy all first", [BASE, ALL, INSTALL, BUILD])
run("package file first", [BASE, DEPS, INSTALL, ALL, BUILD])
```

```java
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    record Step(String text, String reads, int cost) {}
    record Files(String title, String pack, String source) {}

    static String fnv(String text) {
        int h = (int) 2166136261L;
        for (byte b : text.getBytes(StandardCharsets.UTF_8)) h = (h ^ (b & 0xff)) * 16777619;
        return String.format("%08x", h);
    }

    static final List<Files> FILES = List.of(
        new Files("first build", "p1", "s1"), new Files("no change", "p1", "s1"),
        new Files("code changed", "p1", "s2"), new Files("package changed", "p2", "s2"),
        new Files("both undone", "p1", "s1"));

    static void run(String name, Step... steps) {
        System.out.println(name);
        var store = new HashSet<String>();
        for (Files f : FILES) {
            String key = "";
            var line = new StringBuilder();
            int seconds = 0;
            for (Step s : steps) {
                String content = (s.reads.contains("p") ? f.pack : "")
                               + (s.reads.contains("s") ? f.source : "");
                key = fnv(key + s.text + content);     // the key before is part of the new key
                boolean miss = store.add(key);         // false if the key is already there
                line.append(miss ? " MISS" : " hit");
                if (miss) seconds += s.cost;           // only a miss does the work
            }
            System.out.printf("  %s:%s, %d s, image %s%n", f.title, line, seconds, key);
        }
    }

    public static void main(String[] args) {
        var base = new Step("FROM node", "", 5);
        var deps = new Step("COPY package.json", "p", 1);
        var install = new Step("RUN npm ci", "", 60);
        var all = new Step("COPY all", "ps", 1);
        var build = new Step("RUN build", "", 20);
        run("copy all first", base, all, install, build);
        run("package file first", base, deps, install, all, build);
    }
}
```

```cpp
#include <cstdint>
#include <cstdio>
#include <iostream>
#include <string>
#include <unordered_set>
#include <vector>

struct Step { std::string text, reads; int cost; };
struct Files { std::string title, package, source; };

std::string fnv(const std::string& text) {
    std::uint32_t h = 2166136261u;
    for (unsigned char b : text) h = (h ^ b) * 16777619u;   // unsigned: wraps around
    char hex[9];
    std::snprintf(hex, sizeof hex, "%08lx", static_cast<unsigned long>(h));
    return hex;
}

const std::vector<Files> files = {
    {"first build", "p1", "s1"}, {"no change", "p1", "s1"}, {"code changed", "p1", "s2"},
    {"package changed", "p2", "s2"}, {"both undone", "p1", "s1"}};

void run(const std::string& name, const std::vector<Step>& steps) {
    std::cout << name << "\n";
    std::unordered_set<std::string> store;
    for (const auto& f : files) {
        std::string key, line;
        int seconds = 0;
        for (const auto& s : steps) {
            std::string content;
            if (s.reads.find('p') != std::string::npos) content += f.package;
            if (s.reads.find('s') != std::string::npos) content += f.source;
            key = fnv(key + s.text + content);      // the key before is part of the new key
            bool miss = store.insert(key).second;
            line += miss ? " MISS" : " hit";
            if (miss) seconds += s.cost;            // only a miss does the work
        }
        std::cout << "  " << f.title << ":" << line << ", " << seconds
                  << " s, image " << key << "\n";
    }
}

int main() {
    Step base{"FROM node", "", 5}, deps{"COPY package.json", "p", 1};
    Step install{"RUN npm ci", "", 60}, all{"COPY all", "ps", 1}, build{"RUN build", "", 20};
    run("copy all first", {base, all, install, build});
    run("package file first", {base, deps, install, all, build});
}
```

```go
package main

import (
	"fmt"
	"hash/fnv"
	"strings"
)

type step struct {
	text, reads string
	cost        int
}

func hash(text string) string {
	h := fnv.New32a()
	h.Write([]byte(text))
	return fmt.Sprintf("%08x", h.Sum32())
}

var files = []struct{ title, pack, source string }{
	{"first build", "p1", "s1"}, {"no change", "p1", "s1"}, {"code changed", "p1", "s2"},
	{"package changed", "p2", "s2"}, {"both undone", "p1", "s1"}}

func run(name string, steps ...step) {
	fmt.Println(name)
	store := map[string]bool{}
	for _, f := range files {
		key, line, seconds := "", "", 0
		for _, s := range steps {
			content := ""
			if strings.Contains(s.reads, "p") {
				content += f.pack
			}
			if strings.Contains(s.reads, "s") {
				content += f.source
			}
			key = hash(key + s.text + content) // the key before is part of the new key
			if store[key] {
				line += " hit"
			} else {
				line += " MISS"
				seconds += s.cost // only a miss does the work
				store[key] = true
			}
		}
		fmt.Printf("  %s:%s, %d s, image %s\n", f.title, line, seconds, key)
	}
}

func main() {
	base, deps := step{"FROM node", "", 5}, step{"COPY package.json", "p", 1}
	install, all := step{"RUN npm ci", "", 60}, step{"COPY all", "ps", 1}
	run("copy all first", base, all, install, step{"RUN build", "", 20})
	run("package file first", base, deps, install, all, step{"RUN build", "", 20})
}
```

```js
function fnv(text) {
  let h = 2166136261;
  for (const b of Buffer.from(text)) h = Math.imul(h ^ b, 16777619); // a true 32-bit product
  return (h >>> 0).toString(16).padStart(8, '0');
}

const base = ['FROM node', '', 5], deps = ['COPY package.json', 'p', 1];
const install = ['RUN npm ci', '', 60], all = ['COPY all', 'ps', 1], build = ['RUN build', '', 20];
const files = [['first build', 'p1', 's1'], ['no change', 'p1', 's1'], ['code changed', 'p1', 's2'],
  ['package changed', 'p2', 's2'], ['both undone', 'p1', 's1']];

function run(name, steps) {
  console.log(name);
  const store = new Set();
  for (const [title, pack, source] of files) {
    let key = '', line = '', seconds = 0;
    for (const [text, reads, cost] of steps) {
      const content = (reads.includes('p') ? pack : '') + (reads.includes('s') ? source : '');
      key = fnv(key + text + content);        // the key before is part of the new key
      if (store.has(key)) {
        line += ' hit';
      } else {
        line += ' MISS';
        seconds += cost;                      // only a miss does the work
        store.add(key);
      }
    }
    console.log(`  ${title}:${line}, ${seconds} s, image ${key}`);
  }
}

run('copy all first', [base, all, install, build]);
run('package file first', [base, deps, install, all, build]);
```

```output
copy all first
  first build: MISS MISS MISS MISS, 86 s, image fb299981
  no change: hit hit hit hit, 0 s, image fb299981
  code changed: hit MISS MISS MISS, 81 s, image d25c20dc
  package changed: hit MISS MISS MISS, 81 s, image e8d20fb7
  both undone: hit hit hit hit, 0 s, image fb299981
package file first
  first build: MISS MISS MISS MISS MISS, 87 s, image 40a83906
  no change: hit hit hit hit hit, 0 s, image 40a83906
  code changed: hit hit hit MISS MISS, 21 s, image b3df3145
  package changed: hit MISS MISS MISS MISS, 82 s, image 35e25f14
  both undone: hit hit hit hit hit, 0 s, image 40a83906
```

The last build is a full hit. The store keeps more than the newest result, so going back to old files finds the old keys.

**What differs between the languages.** The hash multiplies 32-bit numbers and must drop the upper bits. C++ does this by itself with an unsigned type, Go has the hash ready in `hash/fnv`, and Java's `int` gives the same bits. Python integers grow without limit, so the program cuts them with a mask. A JavaScript number loses exact digits above 2^53, so `*` would be wrong here, and `Math.imul` is needed.

## What goes wrong
- **Old packages stay for months.** `RUN apt-get update` has the same text every day, so it is always a hit. A later `apt-get install` then uses an old list and may fail with 404. Write both in one `RUN`, joined with `&&`.
- **The cache misses although no code changed.** `COPY . .` also takes `.git`, logs and test reports. Each new log line changes the key. List such files in `.dockerignore`, together with `node_modules`.
- **Every build in the pipeline is slow.** The build machine is new each time, and its store is empty. Save the cache in the registry with `--cache-to` and load it with `--cache-from`.
- **The image stays large after a delete.** `RUN rm` in a later step makes a new layer that only hides the files. See [[overlayfs]]. Delete in the same `RUN`, or use a second stage.
- **A password is in the image.** `ARG` and `COPY` leave it in the history or in a layer. Use `RUN --mount=type=secret`.

| Choose | When |
|---|---|
| Dependency list before source | Always, if a package manager installs libraries |
| `RUN --mount=type=cache` | The install step must run, but the downloads can be reused |
| `--no-cache` | A planned build, such as once a week, that must fetch new security updates |

## One level deeper
**A miss does not always travel into the next stage.** For `COPY`, BuildKit can calculate the key from the content of the files, also when they come from another stage. Suppose you change a comment. The build stage runs again, but the compiler produces exactly the same bytes. Then `COPY --from=build` finds the same content, and the final stage is a hit. This works only if the build is **reproducible**. A time stamp in the program breaks it.

**BuildKit works on a graph, not on a list.** Stages that do not depend on each other run at the same time. A stage that the result does not need is not built at all. This is why a test stage can be skipped without a warning: build it by name with `--target`.

**The exported cache has two sizes.** With `mode=min`, the default, only the layers of the final image are saved. The expensive install in the first stage is missing. `mode=max` saves the steps of all stages, for more storage and upload time.

**A hit is not a proof.** The key covers only the inputs that the builder knows. `npm ci` with a lock file is safe, because the lock file fixes every version. `pip install flask` without a version is not: two machines with the same key text can hold different libraries. The secret in a secret mount is not part of the key either, so a new token alone does not run the step again.

## Check yourself
? Why do you copy `package.json` and the lock file before the rest of the source?
! The install step then depends only on these two files. A normal code change leaves its key the same, so the slow install is a hit.

? You run `touch main.js` and build again. Does `COPY` miss?
! No. The key uses the content and some metadata such as names and rights, but not the modification time.

? A step prints the current date with `RUN date > /built.txt`. You build again a day later without changes. Which date is in the image?
! The old one. The text of the command is the same and so is the key before it, so the step is a hit and does not run.

? The pipeline uses a registry cache, but `npm ci` in the first stage of a multi-stage build still runs every time. What do you check first?
! The mode of the exported cache. With `mode=min` only layers of the final image are saved, so the first stage is missing. Use `mode=max`. Then check that nothing before the step changes, such as a build argument with the commit number.
