short: A container image is a list of read-only file layers plus a small description of how to start the program. Every part is named by the hash of its content, so equal parts are stored and sent only once.
lessons: containers/8, containers/10, containers/9
---
## In plain words
A recipe card says: take parcel 7f3a, then parcel 21c9, then parcel b04e, and start the oven at 180 degrees. The number on each parcel is calculated from what is inside. If you already have parcel 7f3a from another recipe, you do not order it again. If somebody changes the content of a parcel, its number no longer fits, and you notice.

A **container image** works like this. The parcels are **layers**, which are archives with files. The recipe card is the **manifest**, a short JSON text that lists the layers. The number is the **digest**, a [[hash-function|hash]] of the bytes. An image is only stored data. A container is a running [[process]] that uses it.

## Why it exists
A program needs more than its own file. It needs the right version of Python, some system libraries, certificates and a folder structure. "It works on my machine" often means that one of these is different on the server.

People solved this with long install scripts. They run on each server, and they give another result when a package has a new version. Disk images of virtual machines are exact, but large. Each one contains a whole system, and one changed file means a new file of several gigabytes.

An image keeps the exactness and removes the waste. It holds all files that the program needs, except the kernel. And because it is split into layers, ten images with the same base share that base on the disk and on the network.

## How it works
An image in the common OCI format has four kinds of parts:

- **Layer**: a tar archive, usually compressed. It contains the files that were added or changed, and markers for the deleted ones.
- **Config**: JSON with the start command, the environment variables, the user, the CPU type, and the hashes of the unpacked layers.
- **Manifest**: JSON with the digest and size of the config and of each layer.
- **Index** (optional): a list of manifests, one for each CPU type.

```graph
node Tag shop 1.4 0 1.5
node Manifest 1 1.5 store
node Config 2 0 store
node Layer code 2 1 store
node Layer libraries 2 2 store
node Layer base 2 3 store
Tag shop 1.4 -> Manifest: can move
Manifest -> Config: digest
Manifest -> Layer code: digest
Manifest -> Layer libraries: digest
Manifest -> Layer base: digest
```

### Names made from content
The digest is the SHA-256 of the bytes, written as `sha256:9db2...`. The same bytes always have the same name. One changed byte gives a completely different one. This is called **content addressing**.

The manifest contains the digests of its parts, and it has a digest too. So one hash at the top fixes everything below it.

A **tag** such as `shop:1.4` is different. It is a movable label in the registry, the server that stores images. Tomorrow it can point to another manifest.

### Pull
1. The client asks the registry for the tag and gets the manifest. If it gets an index, it picks the manifest for its CPU type.
2. It compares the digests with its local store.
3. It downloads only the missing parts, several at a time.
4. It hashes each part. If the hash does not match the name, it throws the part away.
5. It unpacks each layer into its own folder. At the start of a container, [[overlayfs]] puts these folders on top of each other.

## Worked example
Three services run on the same server. All sizes are unpacked, in MB.

| Layer | orders | search | mail |
|---|---|---|---|
| Base system | 75 | 75 (same) | 75 (same) |
| Python | 120 | 120 (same) | - |
| Libraries | 60 | 90 | 40 |
| Own code | 5 | 5 | 15 |
| **Sum** | **260** | **290** | **130** |

Without sharing: 260 + 290 + 130 = **680 MB**. With layers, base and Python are stored once: 75 + 120 + 60 + 90 + 40 + 5 + 5 + 15 = **410 MB**.

Now a new version of `orders`, in which only the code changed, goes to 30 servers:

- Good order, code in its own last layer: 30 × 5 = **150 MB** to unpack.
- Code and libraries copied in one step: 30 × 65 = **1,950 MB**.

Nothing about the program is different. Only the split into layers is.

## In code
A small registry in memory. It is a simulation: the parts are short texts, there is no config, and the hash is FNV-1a with 32 bits, because it fits into three lines. Real images use SHA-256. FNV shows the naming, but it gives **no protection**, since anybody can find two texts with the same value.

```python
def digest(text):                        # FNV-1a, 32 bits. Real images: SHA-256
    h = 2166136261
    for byte in text.encode():
        h = (h ^ byte) * 16777619 & 0xFFFFFFFF
    return f"{h:08x}"

class Registry:
    def __init__(self):
        self.blobs, self.tags = {}, {}   # digest -> content, tag -> digest of a manifest

    def push(self, tag, layers):
        manifest = "\n".join(digest(x) for x in layers)
        new = 0
        for part in [*layers, manifest]:
            if digest(part) not in self.blobs:
                self.blobs[digest(part)] = part
                new += 1
        self.tags[tag] = digest(manifest)
        print(f"push {tag}: {new} new of {len(layers) + 1} parts, manifest {self.tags[tag]}")

def pull(registry, store, ref):
    top = registry.tags.get(ref, ref)    # a tag is looked up, a digest is used as it is
    todo, loaded = [top], 0
    for name in todo:
        if name not in store:
            part = registry.blobs[name]
            if digest(part) != name:
                print(f"pull {ref}: {name} is damaged, stop")
                return
            store[name] = part
            loaded += 1
        if name == top:
            todo += store[top].split("\n")     # the manifest names the layers
    print(f"pull {ref}: loaded {loaded} of {len(todo)} parts, code is '{store[todo[-1]]}'")

reg, node1, node2 = Registry(), {}, {}
reg.push("shop:1.0", ["base system", "libraries", "code A"])
old = reg.tags["shop:1.0"]
pull(reg, node1, "shop:1.0")
reg.push("shop:1.1", ["base system", "libraries", "code B"])
pull(reg, node1, "shop:1.1")
reg.push("shop:1.0", ["base system", "libraries", "code A fixed"])   # the tag moves
pull(reg, node2, "shop:1.0")
pull(reg, node2, old)
reg.blobs[digest("code B")] = "code B with a virus"
pull(reg, node2, "shop:1.1")
```

```java
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    static String digest(String text) {        // FNV-1a, 32 bits. Real images: SHA-256
        int h = 0x811c9dc5;                    // int overflow gives the same low 32 bits
        for (byte b : text.getBytes(StandardCharsets.UTF_8)) h = (h ^ (b & 0xff)) * 16777619;
        return String.format("%08x", h);
    }

    static class Registry {
        final Map<String, String> blobs = new HashMap<>();  // digest -> content
        final Map<String, String> tags = new HashMap<>();   // tag -> digest of a manifest

        void push(String tag, String... layers) {
            String manifest = String.join("\n", Arrays.stream(layers).map(Main::digest).toList());
            var parts = new ArrayList<>(List.of(layers));
            parts.add(manifest);
            int added = 0;
            for (String p : parts) if (blobs.putIfAbsent(digest(p), p) == null) added++;
            tags.put(tag, digest(manifest));
            System.out.printf("push %s: %d new of %d parts, manifest %s%n",
                    tag, added, parts.size(), tags.get(tag));
        }
    }

    static void pull(Registry registry, Map<String, String> store, String ref) {
        String top = registry.tags.getOrDefault(ref, ref); // a digest is used as it is
        var todo = new ArrayList<>(List.of(top));
        int loaded = 0;
        for (int i = 0; i < todo.size(); i++) {
            String name = todo.get(i);
            if (!store.containsKey(name)) {
                String part = registry.blobs.get(name);
                if (!digest(part).equals(name)) {
                    System.out.printf("pull %s: %s is damaged, stop%n", ref, name);
                    return;
                }
                store.put(name, part);
                loaded++;
            }
            if (i == 0) todo.addAll(List.of(store.get(top).split("\n"))); // it names the layers
        }
        System.out.printf("pull %s: loaded %d of %d parts, code is '%s'%n",
                ref, loaded, todo.size(), store.get(todo.getLast()));
    }

    public static void main(String[] args) {
        var reg = new Registry();
        var node1 = new HashMap<String, String>();
        var node2 = new HashMap<String, String>();
        reg.push("shop:1.0", "base system", "libraries", "code A");
        String old = reg.tags.get("shop:1.0");
        pull(reg, node1, "shop:1.0");
        reg.push("shop:1.1", "base system", "libraries", "code B");
        pull(reg, node1, "shop:1.1");
        reg.push("shop:1.0", "base system", "libraries", "code A fixed"); // the tag moves
        pull(reg, node2, "shop:1.0");
        pull(reg, node2, old);
        reg.blobs.put(digest("code B"), "code B with a virus");
        pull(reg, node2, "shop:1.1");
    }
}
```

```cpp
#include <cstdint>
#include <format>
#include <iostream>
#include <map>
#include <sstream>
#include <string>
#include <vector>

using Store = std::map<std::string, std::string>;

std::string digest(const std::string& text) {      // FNV-1a, 32 bits. Real images: SHA-256
    std::uint32_t h = 2166136261u;
    for (unsigned char c : text) h = (h ^ c) * 16777619u;
    return std::format("{:08x}", h);
}

struct Registry {
    Store blobs{}, tags{};               // digest -> content, tag -> digest of a manifest

    void push(const std::string& tag, std::vector<std::string> parts) {
        std::string manifest;
        for (auto& layer : parts) manifest += (manifest.empty() ? "" : "\n") + digest(layer);
        parts.push_back(manifest);
        int added = 0;
        for (auto& p : parts) if (blobs.try_emplace(digest(p), p).second) ++added;
        tags[tag] = digest(manifest);
        std::cout << "push " << tag << ": " << added << " new of " << parts.size()
                  << " parts, manifest " << tags[tag] << "\n";
    }
};

void pull(const Registry& registry, Store& store, const std::string& ref) {
    auto tag = registry.tags.find(ref);  // a digest is no tag and is used as it is
    std::vector<std::string> todo{tag == registry.tags.end() ? ref : tag->second};
    int loaded = 0;
    for (size_t i = 0; i < todo.size(); ++i) {
        const std::string name = todo[i];
        if (!store.contains(name)) {
            const std::string& part = registry.blobs.at(name);
            if (digest(part) != name) {
                std::cout << "pull " << ref << ": " << name << " is damaged, stop\n";
                return;
            }
            store[name] = part;
            ++loaded;
        }
        if (i == 0) {                    // the manifest names the layers
            std::istringstream lines(store[name]);
            for (std::string line; std::getline(lines, line);) todo.push_back(line);
        }
    }
    std::cout << "pull " << ref << ": loaded " << loaded << " of " << todo.size()
              << " parts, code is '" << store[todo.back()] << "'\n";
}

int main() {
    Registry reg;
    Store node1, node2;
    reg.push("shop:1.0", {"base system", "libraries", "code A"});
    const std::string old = reg.tags["shop:1.0"];
    pull(reg, node1, "shop:1.0");
    reg.push("shop:1.1", {"base system", "libraries", "code B"});
    pull(reg, node1, "shop:1.1");
    reg.push("shop:1.0", {"base system", "libraries", "code A fixed"});   // the tag moves
    pull(reg, node2, "shop:1.0");
    pull(reg, node2, old);
    reg.blobs[digest("code B")] = "code B with a virus";
    pull(reg, node2, "shop:1.1");
}
```

```go
package main

import (
	"fmt"
	"hash/fnv"
	"strings"
)

func digest(text string) string { // FNV-1a, 32 bits. Real images: SHA-256
	h := fnv.New32a()
	h.Write([]byte(text))
	return fmt.Sprintf("%08x", h.Sum32())
}

type Store map[string]string
type Registry struct {
	blobs Store // digest -> content
	tags  Store // tag -> digest of a manifest
}

func (r *Registry) push(tag string, layers ...string) {
	names := []string{}
	for _, l := range layers {
		names = append(names, digest(l))
	}
	manifest := strings.Join(names, "\n")
	added := 0
	for _, p := range append(layers, manifest) {
		if _, ok := r.blobs[digest(p)]; !ok {
			r.blobs[digest(p)] = p
			added++
		}
	}
	r.tags[tag] = digest(manifest)
	fmt.Printf("push %s: %d new of %d parts, manifest %s\n",
		tag, added, len(layers)+1, r.tags[tag])
}

func pull(r *Registry, store Store, ref string) {
	top, ok := r.tags[ref]
	if !ok {
		top = ref // not a tag, so it is a digest
	}
	todo, loaded := []string{top}, 0
	for i := 0; i < len(todo); i++ { // the list grows after the first step
		name := todo[i]
		if _, have := store[name]; !have {
			part := r.blobs[name]
			if digest(part) != name {
				fmt.Printf("pull %s: %s is damaged, stop\n", ref, name)
				return
			}
			store[name] = part
			loaded++
		}
		if i == 0 {
			todo = append(todo, strings.Split(store[top], "\n")...) // the manifest names them
		}
	}
	fmt.Printf("pull %s: loaded %d of %d parts, code is '%s'\n",
		ref, loaded, len(todo), store[todo[len(todo)-1]])
}

func main() {
	reg := &Registry{Store{}, Store{}}
	node1, node2 := Store{}, Store{}
	reg.push("shop:1.0", "base system", "libraries", "code A")
	old := reg.tags["shop:1.0"]
	pull(reg, node1, "shop:1.0")
	reg.push("shop:1.1", "base system", "libraries", "code B")
	pull(reg, node1, "shop:1.1")
	reg.push("shop:1.0", "base system", "libraries", "code A fixed") // the tag moves
	pull(reg, node2, "shop:1.0")
	pull(reg, node2, old)
	reg.blobs[digest("code B")] = "code B with a virus"
	pull(reg, node2, "shop:1.1")
}
```

```js
function digest(text) { // FNV-1a, 32 bits. Real images: SHA-256
  let h = 2166136261;
  for (const byte of Buffer.from(text)) h = Math.imul(h ^ byte, 16777619);
  return (h >>> 0).toString(16).padStart(8, '0');
}

class Registry {
  blobs = new Map(); // digest -> content
  tags = new Map();  // tag -> digest of a manifest

  push(tag, ...layers) {
    const manifest = layers.map(digest).join('\n');
    let added = 0;
    for (const part of [...layers, manifest]) {
      if (this.blobs.has(digest(part))) continue;
      this.blobs.set(digest(part), part);
      added++;
    }
    this.tags.set(tag, digest(manifest));
    console.log(`push ${tag}: ${added} new of ${layers.length + 1} parts, ` +
      `manifest ${this.tags.get(tag)}`);
  }
}

function pull(registry, store, ref) {
  const top = registry.tags.get(ref) ?? ref; // a tag is looked up, a digest is used as it is
  const todo = [top];
  let loaded = 0;
  for (const name of todo) {
    if (!store.has(name)) {
      const part = registry.blobs.get(name);
      if (digest(part) !== name) return console.log(`pull ${ref}: ${name} is damaged, stop`);
      store.set(name, part);
      loaded++;
    }
    if (name === top) todo.push(...store.get(top).split('\n')); // the manifest names the layers
  }
  console.log(`pull ${ref}: loaded ${loaded} of ${todo.length} parts, ` +
    `code is '${store.get(todo.at(-1))}'`);
}

const reg = new Registry(), node1 = new Map(), node2 = new Map();
reg.push('shop:1.0', 'base system', 'libraries', 'code A');
const old = reg.tags.get('shop:1.0');
pull(reg, node1, 'shop:1.0');
reg.push('shop:1.1', 'base system', 'libraries', 'code B');
pull(reg, node1, 'shop:1.1');
reg.push('shop:1.0', 'base system', 'libraries', 'code A fixed'); // the tag moves
pull(reg, node2, 'shop:1.0');
pull(reg, node2, old);
reg.blobs.set(digest('code B'), 'code B with a virus');
pull(reg, node2, 'shop:1.1');
```

```output
push shop:1.0: 4 new of 4 parts, manifest ff3ec185
pull shop:1.0: loaded 4 of 4 parts, code is 'code A'
push shop:1.1: 2 new of 4 parts, manifest dc238dcf
pull shop:1.1: loaded 2 of 4 parts, code is 'code B'
push shop:1.0: 2 new of 4 parts, manifest ce39537a
pull shop:1.0: loaded 4 of 4 parts, code is 'code A fixed'
pull ff3ec185: loaded 2 of 4 parts, code is 'code A'
pull shop:1.1: 56cb12da is damaged, stop
```

After the tag has moved, node 1 and node 2 both have "shop:1.0", but with different code. The old digest still gives exactly the old version. The damaged part is refused, because its content no longer fits its name.

**What differs between the languages.** The hash needs a multiplication that keeps only the low 32 bits. In C++ with `uint32_t`, this happens by itself. In Java, `int` overflows in a defined way and gives the same bits. Python has numbers without a limit and needs a mask. JavaScript needs `Math.imul`, because a normal product would lose low bits. Go has FNV in its standard library. SHA-256 is also included in Python, Java, Go and Node, but not in C++.

## What goes wrong
- **Two servers run different code under one tag.** The tag was moved, and one server had the old image already. Deploy by digest, `shop@sha256:...`, or never reuse a tag.
- **A secret is in the image, although it was deleted.** The deletion is a marker in a later layer. The earlier layer still holds the file. Replace the secret and use build secrets.
- **Every release sends hundreds of megabytes.** Code and libraries are in one layer, or the code is copied before the libraries are installed. Put what changes often at the end. See [[build-cache]].
- **`exec format error` at the start.** The image was built for another CPU type, for example on an ARM laptop for an x86 server. Build for both, so that the index has both manifests.
- **The same source gives another digest.** File times in the archive are different. It is not an error, but the layer is sent again.

| Refer to an image by | When |
|---|---|
| Tag | People read it, or you want updates of the base |
| Digest | Production, rollbacks, audits |

## One level deeper
**Each layer has two hashes.** The manifest lists the digest of the **compressed** archive, which is what travels over the network. The config lists the **diff ID**, the digest of the **unpacked** tar. Compress the same files with another tool or level, and the first one changes, but the second does not.

**A layer does not know what is below it.** Its digest depends only on its own bytes. But the unpacked result of a stack depends on all layers in it. For this the specification defines a **chain ID**: the hash of the chain ID below, a space, and the next diff ID. Local stores use it to know which unpacked stack they can reuse. So a new base layer changes the chain IDs of everything above it, while a download can still skip upper layers whose bytes are the same.

**Old parts need cleaning.** When a tag moves, the old manifest and its layers stay. A registry finds unused parts by starting at all manifests that are kept and marking what they reach, like a garbage collector. Until you configure this, the storage only grows.

**A digest proves equality, not origin.** It says that you got the bytes you asked for. It does not say who built them. For that you need a [[digital-signature]] on the digest, for example with Sigstore's `cosign`.

## Check yourself
? What is the difference between an image and a container?
! An image is stored data that never changes: layers and a description. A container is a running process with its own writable layer on top of these files. Many containers can use one image.

? Why can a server skip some layers in a pull?
! The manifest lists the layers by digest. If a digest is in the local store, the bytes are the same, so a download is useless.

? You move the tag `2.3` to a fixed build. Half of the servers still show the bug. Why?
! These servers already have an image with the tag `2.3` and do not ask again. This is the default in Kubernetes for a fixed tag: `IfNotPresent`. Give the fix a new tag, or deploy the digest.

? An image has 900 MB. You add a last step that deletes 400 MB of build files. How large is it now?
! Still about 900 MB. The step adds a layer with markers. Delete the files in the step that creates them, or copy only the result into a second build stage.
