short: Permissions decide which user may read, write or execute a file. Capabilities split the power of root into small parts, so that a program gets only the one right that it needs.
lessons: linux/20, linux/0, linux/6, linux/12
---
## In plain words
An office building has rooms, and each door has a short list with three lines: what the owner of the room may do, what the team may do, and what everybody else may do. The guard looks for the first line that fits you and reads only that line. To reach a room on the third floor, you must also be allowed through every door on the way.

**Permissions** are these lists for files and folders. The kernel checks them when a process opens a file. The guard lets the building manager, called **root**, through nearly every door. **Capabilities** are single keys cut from the manager's key ring, so that a worker can get one key and not all of them.

## Why it exists
Many users and many programs share one machine. Without rules, any program could read the password file, change another user's data, or replace a system program.

The simple rule "root may do everything, others may not" is too rough. A web server needs one special right: to use port 443. If it runs as root for this, a bug in it gives an attacker the whole machine. The idea behind better rules is [[least-privilege]]: give each program what it needs and nothing more.

## How it works
Each file has an owner, a group and a **mode**. The mode has three digits, and each digit is a sum: read 4, write 2, execute 1.

```fields
Owner 7 = r w x:30, Group 5 = r - x:30, Others 0 = nothing:30
```

### The check
A process carries a user number (UID) and a list of groups. When it opens a file, the kernel goes through the path:

```flow
Every folder on the path needs x > First class that fits: owner, group, others > Are the wanted bits set? > Open file
```

The kernel uses **one** class only. The owner is judged by the owner digit, even if the group digit would allow more. Root may read and write in any case, and pass through every folder. To execute a file, even root needs at least one `x` bit.

The result of the check is a [[file-descriptor]]. Later reads do not check the mode again.

### Folders are different
| Bit | On a file | On a folder |
|---|---|---|
| r | Read the content | List the names |
| w | Change the content | Create, rename and delete entries, together with x |
| x | Run it as a program | Pass through and reach what is inside |

So the right to delete a file belongs to the **folder**, not to the file.

A fourth digit in front holds three special bits. 4 is **setuid**, explained below. 2 is **setgid**: on a folder, new files get the group of the folder. 1 is the **sticky bit**: in such a folder, only the owner of a file, the owner of the folder or root may delete the file. `/tmp` has the mode 1777 for this reason.

### New files: umask
A program asks for a mode, usually 666 for files and 777 for folders. The **umask** of the process lists the bits that are taken away: result = asked AND NOT umask. `chmod` changes the mode later. Only the owner or root may do this.

### setuid and capabilities
`passwd` must write to a file that only root may change. It has the setuid bit, mode 4755, shown as `s` in `-rwsr-xr-x`. The program then runs with the rights of the file's **owner**, whoever starts it. This is strong and dangerous: a bug in such a program can give root to everybody.

Capabilities are the finer tool. `CAP_NET_BIND_SERVICE` allows ports below 1024 and nothing else. `CAP_DAC_OVERRIDE` ignores read, write and most execute checks, so it is nearly root.

## Worked example
Everybody may pass through `/srv` (mode 755). The folder `/srv/team` has the mode 750, owner root, group team. In it, `plan.txt` has the mode 460, owner ana, group team. Ana and Ben are in the group team. Eve is not.

| User | Folder: x? | Class for the file | Digit | Read | Write |
|---|---|---|---|---|---|
| ana | group 5: yes | owner | 4 | yes | **no** |
| ben | group 5: yes | group | 6 | yes | yes |
| eve | others 0: no | not reached | | no | no |
| root | yes | not needed | | yes | yes |

Ana owns the file and may do less than Ben. The kernel stopped at the first class that fits. As the owner, she can fix it with `chmod 660 plan.txt`. Ben can write to the file, but he cannot delete it: the folder gives his group no `w`.

Now a umask with a trap. A program asks for 666, and the umask is 033. A subtraction gives 633, and this is wrong. In bits: 6 is `110`, and 3 is `011`. Only a bit that is set can be taken away, so `110` AND NOT `011` = `100`, which is 4. The new file gets **644**.

## In code
This is a **simulation** of the kernel's check, with the files and users from the example. Real programs should not repeat this check. They should open the file and handle the error.

```python
R, W, X = 4, 2, 1
TEAM = 50
users = {"root": (0, {0}), "ana": (1001, {TEAM}), "ben": (1002, {TEAM}), "eve": (1003, set())}
files = {                                         # path: owner, group, mode
    "/srv": (0, 0, 0o755),
    "/srv/team": (0, TEAM, 0o750),
    "/srv/team/plan.txt": (1001, TEAM, 0o460),
}

def allowed(user, path, want):
    uid, groups = users[user]
    owner, group, mode = files[path]
    if uid == 0:                                  # root: to run a file, one x bit is needed
        return want != X or mode & 0o111 != 0
    if uid == owner:
        digit = mode >> 6                         # the first class that fits decides
    elif group in groups:
        digit = mode >> 3
    else:
        digit = mode
    return digit & want == want

def access(user, path, want):
    end = path.find("/", 1)
    while end != -1:                              # every folder on the way needs x
        if not allowed(user, path[:end], X):
            return "stopped at " + path[:end]
        end = path.find("/", end + 1)
    return "yes" if allowed(user, path, want) else "no"

plan = "/srv/team/plan.txt"
for user in ("ana", "ben", "eve", "root"):
    print(f"{user}: read {access(user, plan, R)}, write {access(user, plan, W)}")
print("root runs plan.txt:", access("root", plan, X))
for mask in (0o022, 0o077, 0o033):
    print(f"umask {mask:03o}: file {0o666 & ~mask:o}, folder {0o777 & ~mask:o}")
```

```java
import java.util.*;

public class Main {
    static final int R = 4, W = 2, X = 1, TEAM = 50;
    record User(int uid, Set<Integer> groups) {}
    record Node(int owner, int group, int mode) {}

    static final Map<String, User> users = Map.of(
        "root", new User(0, Set.of(0)), "ana", new User(1001, Set.of(TEAM)),
        "ben", new User(1002, Set.of(TEAM)), "eve", new User(1003, Set.of()));
    static final Map<String, Node> files = Map.of(
        "/srv", new Node(0, 0, 0755),
        "/srv/team", new Node(0, TEAM, 0750),
        "/srv/team/plan.txt", new Node(1001, TEAM, 0460));

    static boolean allowed(String user, String path, int want) {
        User u = users.get(user);
        Node f = files.get(path);
        if (u.uid() == 0) return want != X || (f.mode() & 0111) != 0;  // root: to run, one x bit
        int digit = f.mode();
        if (u.uid() == f.owner()) digit >>= 6;                  // the first class that fits decides
        else if (u.groups().contains(f.group())) digit >>= 3;
        return (digit & want) == want;
    }

    static String access(String user, String path, int want) {
        for (int end = path.indexOf('/', 1); end != -1; end = path.indexOf('/', end + 1)) {
            String folder = path.substring(0, end);             // every folder needs x
            if (!allowed(user, folder, X)) return "stopped at " + folder;
        }
        return allowed(user, path, want) ? "yes" : "no";
    }

    public static void main(String[] args) {
        String plan = "/srv/team/plan.txt";
        for (String user : List.of("ana", "ben", "eve", "root"))
            System.out.println(user + ": read " + access(user, plan, R)
                + ", write " + access(user, plan, W));
        System.out.println("root runs plan.txt: " + access("root", plan, X));
        for (int mask : new int[] {0022, 0077, 0033})
            System.out.printf("umask %03o: file %o, folder %o%n", mask, 0666 & ~mask, 0777 & ~mask);
    }
}
```

```cpp
#include <cstdio>
#include <iostream>
#include <map>
#include <set>
#include <string>

constexpr int R = 4, W = 2, X = 1, TEAM = 50;
struct User { int uid; std::set<int> groups; };
struct Node { int owner, group, mode; };

const std::map<std::string, User> users = {
    {"root", {0, {0}}}, {"ana", {1001, {TEAM}}}, {"ben", {1002, {TEAM}}}, {"eve", {1003, {}}}};
const std::map<std::string, Node> files = {
    {"/srv", {0, 0, 0755}},
    {"/srv/team", {0, TEAM, 0750}},
    {"/srv/team/plan.txt", {1001, TEAM, 0460}}};

bool allowed(const std::string& user, const std::string& path, int want) {
    const User& u = users.at(user);
    const Node& f = files.at(path);
    if (u.uid == 0) return want != X || (f.mode & 0111) != 0;   // root: to run, one x bit
    int digit = f.mode;
    if (u.uid == f.owner) digit >>= 6;                          // the first class that fits decides
    else if (u.groups.count(f.group)) digit >>= 3;
    return (digit & want) == want;
}

std::string access_(const std::string& user, const std::string& path, int want) {
    for (size_t end = path.find('/', 1); end != std::string::npos; end = path.find('/', end + 1)) {
        std::string folder = path.substr(0, end);               // every folder on the way needs x
        if (!allowed(user, folder, X)) return "stopped at " + folder;
    }
    return allowed(user, path, want) ? "yes" : "no";
}

int main() {
    const std::string plan = "/srv/team/plan.txt";
    for (const char* user : {"ana", "ben", "eve", "root"})
        std::cout << user << ": read " << access_(user, plan, R)
                  << ", write " << access_(user, plan, W) << "\n";
    std::cout << "root runs plan.txt: " << access_("root", plan, X) << std::endl;
    for (int mask : {0022, 0077, 0033})
        std::printf("umask %03o: file %o, folder %o\n", static_cast<unsigned>(mask),
                    static_cast<unsigned>(0666 & ~mask), static_cast<unsigned>(0777 & ~mask));
}
```

```go
package main

import "fmt"

const R, W, X, TEAM = 4, 2, 1, 50

type user struct{ uid, group int } // one group is enough here, -1 = none
type node struct{ owner, group, mode int }

var users = map[string]user{
	"root": {0, 0}, "ana": {1001, TEAM}, "ben": {1002, TEAM}, "eve": {1003, -1},
}
var files = map[string]node{
	"/srv":               {0, 0, 0o755},
	"/srv/team":          {0, TEAM, 0o750},
	"/srv/team/plan.txt": {1001, TEAM, 0o460},
}

func allowed(name, path string, want int) bool {
	u, f := users[name], files[path]
	switch { // the first class that fits decides
	case u.uid == 0:
		return want != X || f.mode&0o111 != 0 // root: to run a file, one x bit is needed
	case u.uid == f.owner:
		return f.mode>>6&want == want
	case u.group == f.group:
		return f.mode>>3&want == want
	}
	return f.mode&want == want
}

func access(name, path string, want int) string {
	for i := 1; i < len(path); i++ { // every folder on the way needs x
		if path[i] == '/' && !allowed(name, path[:i], X) {
			return "stopped at " + path[:i]
		}
	}
	if allowed(name, path, want) {
		return "yes"
	}
	return "no"
}

func main() {
	plan := "/srv/team/plan.txt"
	for _, name := range []string{"ana", "ben", "eve", "root"} {
		fmt.Printf("%s: read %s, write %s\n", name, access(name, plan, R), access(name, plan, W))
	}
	fmt.Println("root runs plan.txt:", access("root", plan, X))
	for _, mask := range []int{0o022, 0o077, 0o033} {
		fmt.Printf("umask %03o: file %o, folder %o\n", mask, 0o666&^mask, 0o777&^mask)
	}
}
```

```js
const R = 4, W = 2, X = 1, TEAM = 50;
const users = {
  root: { uid: 0, groups: [0] },
  ana: { uid: 1001, groups: [TEAM] },
  ben: { uid: 1002, groups: [TEAM] },
  eve: { uid: 1003, groups: [] },
};
const files = {
  '/srv': { owner: 0, group: 0, mode: 0o755 },
  '/srv/team': { owner: 0, group: TEAM, mode: 0o750 },
  '/srv/team/plan.txt': { owner: 1001, group: TEAM, mode: 0o460 },
};

function allowed(user, path, want) {
  const { uid, groups } = users[user];
  const { owner, group, mode } = files[path];
  if (uid === 0) return want !== X || (mode & 0o111) !== 0; // root: to run, one x bit
  let digit = mode;
  if (uid === owner) digit >>= 6; // the first class that fits decides
  else if (groups.includes(group)) digit >>= 3;
  return (digit & want) === want;
}

function access(user, path, want) {
  for (let end = path.indexOf('/', 1); end !== -1; end = path.indexOf('/', end + 1)) {
    const folder = path.slice(0, end); // every folder on the way needs x
    if (!allowed(user, folder, X)) return `stopped at ${folder}`;
  }
  return allowed(user, path, want) ? 'yes' : 'no';
}

const plan = '/srv/team/plan.txt';
for (const user of ['ana', 'ben', 'eve', 'root']) {
  console.log(`${user}: read ${access(user, plan, R)}, write ${access(user, plan, W)}`);
}
console.log('root runs plan.txt:', access('root', plan, X));
const octal = (n) => n.toString(8).padStart(3, '0');
for (const mask of [0o022, 0o077, 0o033]) {
  console.log(`umask ${octal(mask)}: file ${octal(0o666 & ~mask)}, folder ${octal(0o777 & ~mask)}`);
}
```

```output
ana: read yes, write no
ben: read yes, write yes
eve: read stopped at /srv/team, write stopped at /srv/team
root: read yes, write yes
root runs plan.txt: no
umask 022: file 644, folder 755
umask 077: file 600, folder 700
umask 033: file 644, folder 744
```

**What differs between the languages.** Modes are octal numbers. Python, Go and JavaScript write `0o640`, C++ and Java write `0640`. Without the zero, `chmod(640)` sets a completely different mode, because decimal 640 is octal 1200. In Go, `os.WriteFile` takes the mode as an argument, and the umask still removes bits from it. Java's `Files.createTempFile` creates files with the mode 600 on Linux.

## What goes wrong
- **"Permission denied" on a file with mode 644.** A folder on the path lacks `x`. `namei -l /full/path` shows each step.
- **`chmod -R 777` as a cure.** Now every user and every attacked program can change the code. Find out which user the process has, and give a group access.
- **A new group has no effect.** The list of groups is set at login and inherited. Log in again, or restart the service.
- **Check first, open later.** A program checks the rights and then opens the file. Between the two steps, an attacker replaces the file with a link. This is a [[race-condition]]. Open directly and handle the error.
- **A secret is readable for a moment.** The program creates a file with 644 and calls `chmod 600` afterwards. Create it with 600 from the start.

## One level deeper
Linux has 41 capabilities today. A process has several sets of them. The **effective** set counts in a check, and the **bounding** set is an upper limit. `/proc/PID/status` shows them as masks: `CapEff: 0000000000000400` has bit 10 set, which is `CAP_NET_BIND_SERVICE`. For a service, `AmbientCapabilities=` in its [[systemd-service|systemd unit]] is better than `setcap` on a program such as `node`, because `setcap` gives the right to everybody who may run that file. The **ambient** set exists for this case: without it, a process that is not root loses its capabilities when it calls exec on a normal program file.

The flag `no_new_privs` closes the setuid door: after it is set, no exec can add rights, for the process and all its children. In containers, root is a normal UID 0 with a reduced set of capabilities. Only with user [[namespaces]] is it an ordinary user without special rights on the host.

The mode is not the last word. An ACL can add single users or groups. SELinux or AppArmor can still refuse, and a read-only mount stops writes. The error gives a hint. `EACCES` ("Permission denied") usually comes from modes, ACLs or SELinux. `EPERM` ("Operation not permitted") usually means that the action needs ownership or a capability.

## Check yourself
? What does the mode 640 mean?
! The owner may read and write (4 + 2), the group may read (4), and all others may do nothing.

? A file has mode 444 and belongs to root. Can you delete it?
! Yes, if you have `w` and `x` on the folder, and the folder has no sticky bit. Deleting changes the folder, not the file. In `/tmp`, the sticky bit prevents it.

? The umask is 027. Which modes do new files and folders normally get?
! Files get 640 and folders get 750. The umask takes `w` from the group and everything from the others.

? A Node service must listen on port 443. Someone wants to run it as root. What do you propose?
! Run it as its own user. Put a proxy in front, or give the service only `CAP_NET_BIND_SERVICE` through its systemd unit. A bug then does not give an attacker full control of the machine.

? You remove the read right from a file, but a running process continues to read it. Why?
! The mode is checked at open. The process already has a descriptor, and it stays valid until it is closed. Restart the process to end its access.
