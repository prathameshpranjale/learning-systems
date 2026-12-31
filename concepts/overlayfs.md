short: overlayfs is a Linux file system that lays folders on top of each other and shows them as one. Containers use it to share read-only image files and to keep their own changes in a thin private folder.
lessons: containers/9, containers/8, containers/13
---
## In plain words
Put a sheet of clear plastic on a printed map. You draw a new road on the plastic. From above you see one map with your road in it. The paper below has not changed. A friend can put a second plastic sheet on the same paper and will not see your road.

**overlayfs** does this with folders. It is a file system that has no disk space of its own. It combines one or more read-only folders below with one writable folder above, and shows the result as a single tree. Reading takes the topmost version of a file. Every change goes to the upper folder.

## Why it exists
A server runs 40 containers from one image of 600 MB. Each container wants a complete file tree, and it wants to write into it.

The simple way is a full copy for each container. That is 24 GB of disk, and each start has to copy 600 MB first. The [[page-cache]] suffers too: the same library exists 40 times as different files, so it is in memory 40 times.

Sharing one folder for all is not possible either. One container would overwrite the files of the others.

Most files are never changed. So share everything, and store only the differences. Snapshots of block devices can do this as well. overlayfs works one level higher, with ordinary folders and files, so it needs no special disk format for the lower layers.

## How it works
A mount needs these folders:

- **lowerdir**: one or more folders that are only read. In a container, these are the layers of the [[container-image]].
- **upperdir**: one writable folder, empty at first.
- **workdir**: an empty helper folder on the same file system as the upper one. A copy is prepared here and then moved into place in one step.
- **merged**: the place where the combined view appears.

```layers
merged | the view: this is / in the container
upperdir | writable, private to one container
lowerdir 2 | read-only: the application
lowerdir 1 | read-only: the base system
```

The mount itself is made in the container's own mount namespace, see [[namespaces]].

### Read
The kernel looks for the name in the upper folder, then in each lower folder from top to bottom. The first hit wins. For folders it merges the lists of names. The data then comes from the real file in that folder. If the file is copied up later, a program that already has it open reads the copy from then on (since Linux 4.19).

### Change: copy-up
A lower file must not be touched. When a program **opens it for writing**, overlayfs first copies the **whole file** into the upper folder. This is **copy-up**. All later reads and writes use the copy. It is a kind of [[copy-on-write]] with a very large unit: a file, not a page.

### Delete: whiteout
A lower file cannot be removed. So overlayfs puts a marker with the same name into the upper folder. This **whiteout** says "stop searching, the file does not exist". It is a device file with the numbers 0, 0. If a whole folder is replaced, the new one is marked **opaque**, and nothing below it shines through.

```flow
open for reading > in upper? > in lower 2? > in lower 1? > not found
open for writing > in upper: use it > only below: copy the whole file up > write to the copy
delete > remove it from upper > exists below: add a whiteout
```

## Worked example
Two lower layers and an empty upper layer. The commands run one after another.

| Command | What overlayfs does | New data in upper |
|---|---|---|
| `cat /etc/app.conf` | Found in layer 2, layer 1 is not asked | 0 |
| `echo x >> /data/big.db` (100 MB, layer 1) | Copies 100 MB, then writes 2 bytes | 100 MB |
| `echo y >> /data/big.db` | Already in upper, writes 2 bytes | 2 bytes |
| `rm /etc/old.txt` (1 MB, layer 1) | Adds a whiteout | about 0 |
| `rm /data/big.db` | Removes the copy, adds a whiteout | -100 MB |

After the last line, the upper folder is almost empty again. But the image still has its 100 MB file. **Deleting never makes a lower layer smaller.**

Now the 40 containers from above, if each one changes 5 MB: 600 + 40 × 5 = **800 MB**, in place of 40 × 605 = 24,200 MB.

## In code
This is a simulation. A layer is a table from a path to a text and a size in MB. Two containers use the same lower layers.

```python
WHITEOUT = ("", 0)                       # compared by identity: "stop searching here"

class Overlay:
    def __init__(self, name, *lower):
        self.name, self.upper, self.lower = name, {}, lower    # lower: top layer first

    def find(self, path):
        for i, layer in enumerate((self.upper, *self.lower)):
            if path in layer:
                return None if layer[path] is WHITEOUT else (i, layer[path])
        return None

    def read(self, path):
        hit = self.find(path)
        print(f"{self.name} reads {path}:", f"{hit[1][0]} (level {hit[0]})" if hit else "not found")

    def append(self, path, text):
        level, (old, mb) = self.find(path)
        copied = mb if level > 0 else 0  # not in upper yet: the whole file is copied
        self.upper[path] = (old + text, mb)
        print(f"{self.name} appends to {path}: copied up {copied} MB")

    def remove(self, path):
        self.upper.pop(path, None)
        below = any(path in layer for layer in self.lower)
        if below:
            self.upper[path] = WHITEOUT
        print(f"{self.name} removes {path}:", "whiteout" if below else "really deleted")

    def show(self):
        names = {p for layer in (self.upper, *self.lower) for p in layer}
        print(f"{self.name} lists:", *sorted(p for p in names if self.find(p)))
        print(f"{self.name} upper layer: {sum(mb for _, mb in self.upper.values())} MB")

base = {"app.conf": ("v1", 1), "big.db": ("rows", 100), "old.txt": ("old", 1)}
app = {"app.conf": ("v2", 1)}
a, b = Overlay("A", app, base), Overlay("B", app, base)
a.read("app.conf")
a.append("big.db", "+x")
a.append("big.db", "+y")
a.remove("old.txt")
a.read("old.txt")
a.read("big.db")
b.read("big.db")
a.show()
b.show()
```

```java
import java.util.*;

public class Main {
    record File(String text, int mb) {}
    record Hit(int level, File file) {}
    static final File WHITEOUT = new File("", 0);      // the marker: "stop searching here"

    static class Overlay {
        final String name;
        final List<Map<String, File>> layers = new ArrayList<>();  // upper first, then lower ones
        final Map<String, File> upper = new TreeMap<>();

        Overlay(String name, List<Map<String, File>> lower) {
            this.name = name;
            layers.add(upper);
            layers.addAll(lower);
        }
        Hit find(String path) {
            for (int i = 0; i < layers.size(); i++) {
                File f = layers.get(i).get(path);
                if (f != null) return f == WHITEOUT ? null : new Hit(i, f);
            }
            return null;
        }
        void read(String path) {
            Hit h = find(path);
            System.out.println(name + " reads " + path + ": "
                    + (h == null ? "not found" : h.file.text + " (level " + h.level + ")"));
        }
        void append(String path, String text) {
            Hit h = find(path);
            int copied = h.level > 0 ? h.file.mb : 0;  // not in upper yet: copy the whole file
            upper.put(path, new File(h.file.text + text, h.file.mb));
            System.out.println(name + " appends to " + path + ": copied up " + copied + " MB");
        }
        void remove(String path) {
            upper.remove(path);
            boolean below = layers.stream().anyMatch(l -> l.containsKey(path));
            if (below) upper.put(path, WHITEOUT);
            System.out.println(name + " removes " + path + ": "
                    + (below ? "whiteout" : "really deleted"));
        }
        void show() {
            var names = new TreeSet<String>();
            for (var layer : layers) names.addAll(layer.keySet());
            names.removeIf(p -> find(p) == null);
            System.out.println(name + " lists: " + String.join(" ", names));
            int mb = upper.values().stream().mapToInt(File::mb).sum();
            System.out.println(name + " upper layer: " + mb + " MB");
        }
    }

    public static void main(String[] args) {
        var base = Map.of("app.conf", new File("v1", 1), "big.db", new File("rows", 100),
                "old.txt", new File("old", 1));
        var app = Map.of("app.conf", new File("v2", 1));
        var a = new Overlay("A", List.of(app, base));
        var b = new Overlay("B", List.of(app, base));
        a.read("app.conf");
        a.append("big.db", "+x");
        a.append("big.db", "+y");
        a.remove("old.txt");
        a.read("old.txt");
        a.read("big.db");
        b.read("big.db");
        a.show();
        b.show();
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <optional>
#include <set>
#include <string>
#include <vector>

struct File { std::string text; int mb; bool whiteout = false; };   // whiteout: stop searching
using Layer = std::map<std::string, File>;
struct Hit { size_t level; File file; };

class Overlay {
    std::string name;
    Layer upper{};
    std::vector<const Layer*> lower;          // shared and const: nobody can change them

    const Layer& at(size_t i) const { return i == 0 ? upper : *lower[i - 1]; }
public:
    Overlay(std::string n, std::vector<const Layer*> l) : name(std::move(n)), lower(std::move(l)) {}

    std::optional<Hit> find(const std::string& path) const {
        for (size_t i = 0; i <= lower.size(); ++i) {
            auto it = at(i).find(path);
            if (it == at(i).end()) continue;
            if (it->second.whiteout) return std::nullopt;
            return Hit{i, it->second};
        }
        return std::nullopt;
    }
    void read(const std::string& path) const {
        std::cout << name << " reads " << path << ": ";
        if (auto h = find(path)) std::cout << h->file.text << " (level " << h->level << ")\n";
        else std::cout << "not found\n";
    }
    void append(const std::string& path, const std::string& text) {
        auto h = find(path).value();
        int copied = h.level > 0 ? h.file.mb : 0;    // not in upper yet: copy the whole file
        upper[path] = {h.file.text + text, h.file.mb};
        std::cout << name << " appends to " << path << ": copied up " << copied << " MB\n";
    }
    void remove(const std::string& path) {
        upper.erase(path);
        bool below = false;
        for (auto* layer : lower) below = below || layer->contains(path);
        if (below) upper[path] = {"", 0, true};
        std::cout << name << " removes " << path << ": "
                  << (below ? "whiteout" : "really deleted") << "\n";
    }
    void show() const {
        std::set<std::string> names;
        for (size_t i = 0; i <= lower.size(); ++i) for (auto& [p, f] : at(i)) names.insert(p);
        std::cout << name << " lists:";
        for (auto& p : names) if (find(p)) std::cout << " " << p;
        int mb = 0;
        for (auto& [p, f] : upper) mb += f.mb;
        std::cout << "\n" << name << " upper layer: " << mb << " MB\n";
    }
};

int main() {
    const Layer base{{"app.conf", {"v1", 1}}, {"big.db", {"rows", 100}}, {"old.txt", {"old", 1}}};
    const Layer app{{"app.conf", {"v2", 1}}};
    Overlay a("A", {&app, &base}), b("B", {&app, &base});
    a.read("app.conf");
    a.append("big.db", "+x");
    a.append("big.db", "+y");
    a.remove("old.txt");
    a.read("old.txt");
    a.read("big.db");
    b.read("big.db");
    a.show();
    b.show();
}
```

```go
package main

import (
	"fmt"
	"slices"
)

type File struct {
	text     string
	mb       int
	whiteout bool // the marker: "stop searching here"
}
type Layer map[string]File
type Overlay struct {
	name   string
	layers []Layer // 0 is the upper layer, the others are read-only
}

func newOverlay(name string, lower ...Layer) *Overlay {
	return &Overlay{name, append([]Layer{{}}, lower...)}
}

func (o *Overlay) find(path string) (int, File, bool) {
	for i, layer := range o.layers {
		if f, ok := layer[path]; ok {
			return i, f, !f.whiteout
		}
	}
	return 0, File{}, false
}

func (o *Overlay) read(path string) {
	if level, f, ok := o.find(path); ok {
		fmt.Printf("%s reads %s: %s (level %d)\n", o.name, path, f.text, level)
	} else {
		fmt.Printf("%s reads %s: not found\n", o.name, path)
	}
}

func (o *Overlay) appendTo(path, text string) {
	level, f, _ := o.find(path)
	copied := 0
	if level > 0 {
		copied = f.mb // not in upper yet: the whole file is copied
	}
	f.text += text // f is a copy, so the lower layer stays as it is
	o.layers[0][path] = f
	fmt.Printf("%s appends to %s: copied up %d MB\n", o.name, path, copied)
}

func (o *Overlay) remove(path string) {
	delete(o.layers[0], path)
	how := "really deleted"
	for _, layer := range o.layers[1:] {
		if _, ok := layer[path]; ok {
			o.layers[0][path] = File{whiteout: true}
			how = "whiteout"
		}
	}
	fmt.Printf("%s removes %s: %s\n", o.name, path, how)
}

func (o *Overlay) show() {
	names, mb := []string{}, 0
	for i, layer := range o.layers {
		for p, f := range layer {
			if _, _, ok := o.find(p); ok && !slices.Contains(names, p) {
				names = append(names, p)
			}
			if i == 0 {
				mb += f.mb
			}
		}
	}
	slices.Sort(names) // a Go map has no order
	fmt.Print(o.name, " lists:")
	for _, p := range names {
		fmt.Print(" ", p)
	}
	fmt.Printf("\n%s upper layer: %d MB\n", o.name, mb)
}

func main() {
	base := Layer{"app.conf": {text: "v1", mb: 1}, "big.db": {text: "rows", mb: 100},
		"old.txt": {text: "old", mb: 1}}
	app := Layer{"app.conf": {text: "v2", mb: 1}}
	a, b := newOverlay("A", app, base), newOverlay("B", app, base)
	a.read("app.conf")
	a.appendTo("big.db", "+x")
	a.appendTo("big.db", "+y")
	a.remove("old.txt")
	a.read("old.txt")
	a.read("big.db")
	b.read("big.db")
	a.show()
	b.show()
}
```

```js
const WHITEOUT = Object.freeze({ text: '', mb: 0 }); // the marker: "stop searching here"

class Overlay {
  constructor(name, ...lower) {
    this.name = name;
    this.upper = new Map();
    this.lower = lower; // top layer first
  }
  find(path) {
    for (const [level, layer] of [this.upper, ...this.lower].entries()) {
      const file = layer.get(path);
      if (file) return file === WHITEOUT ? null : { level, file };
    }
    return null;
  }
  read(path) {
    const h = this.find(path);
    console.log(`${this.name} reads ${path}:`,
      h ? `${h.file.text} (level ${h.level})` : 'not found');
  }
  append(path, text) {
    const { level, file } = this.find(path);
    const copied = level > 0 ? file.mb : 0; // not in upper yet: the whole file is copied
    this.upper.set(path, { ...file, text: file.text + text });
    console.log(`${this.name} appends to ${path}: copied up ${copied} MB`);
  }
  remove(path) {
    this.upper.delete(path);
    const below = this.lower.some(layer => layer.has(path));
    if (below) this.upper.set(path, WHITEOUT);
    console.log(`${this.name} removes ${path}:`, below ? 'whiteout' : 'really deleted');
  }
  show() {
    const names = new Set([this.upper, ...this.lower].flatMap(layer => [...layer.keys()]));
    console.log(`${this.name} lists:`, ...[...names].filter(p => this.find(p)).sort());
    const mb = [...this.upper.values()].reduce((sum, f) => sum + f.mb, 0);
    console.log(`${this.name} upper layer: ${mb} MB`);
  }
}

const base = new Map([['app.conf', { text: 'v1', mb: 1 }], ['big.db', { text: 'rows', mb: 100 }],
  ['old.txt', { text: 'old', mb: 1 }]]);
const app = new Map([['app.conf', { text: 'v2', mb: 1 }]]);
const a = new Overlay('A', app, base), b = new Overlay('B', app, base);
a.read('app.conf');
a.append('big.db', '+x');
a.append('big.db', '+y');
a.remove('old.txt');
a.read('old.txt');
a.read('big.db');
b.read('big.db');
a.show();
b.show();
```

```output
A reads app.conf: v2 (level 1)
A appends to big.db: copied up 100 MB
A appends to big.db: copied up 0 MB
A removes old.txt: whiteout
A reads old.txt: not found
A reads big.db: rows+x+y (level 0)
B reads big.db: rows (level 2)
A lists: app.conf big.db
A upper layer: 100 MB
B lists: app.conf big.db old.txt
B upper layer: 0 MB
```

**What differs between the languages.** Each version must tell "not in this layer" from "deleted here". Python, Java and JavaScript use one special object and compare by identity. C++ and Go use a flag in the value. C++ is the only one here that lets the compiler protect the lower layers, with `const`. In Java, `Map.of` protects them at run time and throws an exception on a write.

## What goes wrong
- **The first write to a big file takes seconds.** The whole file is copied up. Keep databases in a volume, which is a normal mount and does not pass through overlayfs.
- **The image does not get smaller after `rm`.** A later layer only adds a whiteout. Delete in the same build step that created the files.
- **`chown -R` doubles the image.** A change of owner is a change of the file, so each file is copied up. Set the owner while copying: `COPY --chown=app`.
- **Data is gone after an update.** The upper folder belongs to one container and is deleted with it. Anything worth keeping needs a volume.
- **Somebody edits a lower folder on the host.** The kernel documentation does not allow this while it is mounted, and the result is undefined. Build a new layer in its place.

| Kind of data | Put it in |
|---|---|
| Program files and libraries | Image layers |
| Small temporary files | Upper folder, or a tmpfs |
| Databases, uploads, large logs | A volume |

## One level deeper
**A copy-up can be cheap.** If the upper and lower folders are on one file system that can share blocks between files, such as Btrfs or XFS with reflinks, the kernel clones the file. Blocks are then copied only when they change. On ext4, it is a real copy. There is also the mount option `metacopy=on`: a `chown` or `chmod` then copies only the metadata, and the data follows at the first open for writing.

**It is not exactly a normal file system.** If the layers are on different file systems, the inode number of a file can change at copy-up. A program that has mapped a lower file into memory (`mmap`) keeps the old pages and does not see changes made after the copy-up. Hard links can break too: of two names for one [[file-descriptor|inode]], only the changed name gets the copy, unless the `index` feature is on.

**Renaming a folder can fail.** For a folder that comes from a lower layer, `rename` returns the error `EXDEV` by default, as if source and target were on different disks. `mv` handles this and copies everything. A program that calls `rename` directly must do the same.

**Memory is shared for free.** Because reads go to the real lower file, all containers use the same pages in the page cache. A library of 2 MB used by 40 containers is in memory once. A copy-up ends the sharing of that file, but only for the container that made it.

**Lookups cost per layer.** A name that does not exist is searched in every layer. The kernel caches the answer, so you notice it mostly at a cold start.

## Check yourself
? What is in the upper folder just after a container has started?
! Almost nothing. All files come from the lower layers. This is why a start is fast and does not depend on the size of the image.

? A program changes one byte in a file of 2 GB that belongs to the image. What does it cost?
! The whole file is copied into the upper folder first, so 2 GB of reading, writing and disk space. Later changes to the same file are cheap. A file system with reflinks avoids most of it.

? How can a container delete a file that is in a read-only layer?
! It does not delete it. overlayfs creates a whiteout with the same name in the upper folder. The search stops there and reports "not found". The data stays in the image.

? An image has a step `COPY secrets.txt .` and later `RUN rm secrets.txt`. Is the secret safe?
! No. The file is still in its own layer, and anybody with the image can unpack that layer. The whiteout only hides it in the merged view. Use build secrets, and replace a secret that has been shipped.
