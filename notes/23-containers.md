# Docker and Containers From the Inside
> A container is an ordinary Linux process. Namespaces, cgroups, images, networking and security, each one built by hand and measured.
@@lesson Container against virtual machine, and what Docker Desktop really runs
A **container** is a normal Linux process (or a few) that the kernel shows a private view of the system and holds to a budget. There is no container object in the kernel. This topic takes that sentence apart, one kernel feature at a time, and you can repeat almost every experiment without Docker.

The problem it solves: two programs on one machine want different libraries, the same port, and all the memory. Virtual machines solve that by giving each program a whole computer. A container solves it with one kernel and several restricted views.

## Where the line between them runs
A **virtual machine** (VM) has virtual hardware. A **hypervisor**, such as KVM or Hyper-V, uses CPU support to run a second kernel, which believes it owns a machine. A program in the VM calls the **guest** kernel. That kernel drives a virtual disk and a virtual network card, and the hypervisor turns this into real work.

A program in a container calls the **host** kernel directly. The path of a system call is the same as for any other process, so CPU work has almost no extra cost.

```graph
node App in a VM 0 0 user
node Guest kernel 1 0
node Hypervisor 2 0
node Host kernel 3 0
node Hardware 4 0
node App in a container 0 1 user
App in a VM -> Guest kernel: system call
Guest kernel -> Hypervisor: virtual device
Hypervisor -> Host kernel
Host kernel -> Hardware
App in a container -> Host kernel: system call, same as any process
```

| | Virtual machine | Container |
|---|---|---|
| Kernel | Its own, any version, any system | The host's. A Linux container needs a Linux kernel |
| What starts | Firmware, kernel, init system, then the app | One process |
| Start time | Often seconds. Tiny VMs: 125 ms or less to the first guest process (Firecracker specification) | Tens of milliseconds for the process itself |
| Memory of its own | Guest kernel and system services, often hundreds of MB | Only the pages the app touches |
| What an attacker must break | The hypervisor: a small surface | The shared kernel: hundreds of system calls |
| Resize | Often needs a restart or a driver | Write a new number into a file |

To feel the start time, I timed the small container runtime that we build later in this topic. Asking systemd for a control group, creating seven namespaces and a new root folder, and running `echo hi` took **33 to 47 ms** in total. Starting the same program directly took about 1 ms. (Measured in WSL2 on a laptop: Ubuntu 24.04, kernel 6.6, 12 logical CPUs. All measurements in this topic come from this machine unless the text says something else.)

## Density, worked out
A host has 64 GB. Each copy of a service needs 150 MB for itself.

- As VMs, with 350 MB for each guest system: `64,000 / 500 = 128` copies.
- As containers, with 4 GB kept for the host: `60,000 / 150 = 400` copies.

The gain comes from not repeating the operating system. If the service needs 8 GB, the same 350 MB is only 4% and the argument disappears. **Density matters for many small services, not for a few big ones.**

## What the shared kernel means in practice
- `uname -r` in a container prints the host's kernel version, whatever the image is called. An "Ubuntu image" is only Ubuntu's files.
- A kernel bug or a kernel setting affects all containers on the host.
- An image that needs a kernel feature, such as a module, cannot bring it along.
- An image is built for one CPU type. An arm64 program does not run on an amd64 kernel without emulation.

## What Docker Desktop runs
Docker Engine on Linux needs no VM. On Windows and macOS there is no Linux kernel, so **Docker Desktop** starts one Linux VM and runs the Docker daemon in it. Every container is a process inside that one VM.

| Your system | The VM comes from | Your files reach it through |
|---|---|---|
| Windows | WSL 2 (a real Linux kernel on Hyper-V technology), or Docker's own virtual machine manager | A file server between Windows and the VM |
| macOS | Apple's Virtualization framework, or Docker's own manager | VirtioFS, or the older gRPC FUSE |
| Linux with Docker Engine | No VM | The same kernel, so no server at all |

This explains three common surprises. `docker run -m 4g` cannot give more memory than the VM has. On a Mac, the host does not have the container's network interface, so you use published ports. And a bind mount from your drive is slow.

## Why a mounted source folder is slow
A read on Linux's own disk is one system call, and often only a copy from memory. A read on a mounted Windows folder leaves the VM: the Linux kernel sends a request to a file server on Windows, which opens the file, asks the Windows filesystem (and the virus scanner), and sends the answer back.

```seq
Container -> Linux kernel: open and read index.js
Linux kernel -> File server on the host: request over the VM border
File server on the host -> Windows: open, permissions, scan
Windows --> File server on the host: data
File server on the host --> Linux kernel: reply
Linux kernel --> Container: data
note: the same for every one of 30,000 files in node_modules
```

I had no Docker Desktop, so I measured the same border in WSL 2: 100 small files on Linux's own disk against `/mnt/c`, twice.

| 100 files of 1 KB | Linux disk | Windows drive |
|---|---|---|
| Create | 6 to 7 ms | 2,314 to 3,159 ms |
| `stat` and read | 4 ms | 3,424 to 5,027 ms |

That is several hundred times slower. This laptop runs a company virus scanner, so your factor will be smaller, but the shape is the same: the cost is **per file operation**, not per byte. One large file is fine. Thousands of tiny files are not.

The fix follows from the cause: keep the project inside the Linux filesystem (`~/project` in WSL), or keep `node_modules` in a named volume, which lives inside the VM.

## What it means for system design
Use containers to pack your own trusted services tightly and to ship the same files everywhere. Put a VM border between parties that do not trust each other, and between things that must not fail together. In the cloud you nearly always have both: containers inside VMs.

```real
Where: A web team of eight on Windows laptops. Everybody runs the front end, the API and PostgreSQL with Docker Desktop, with the source folder mounted from the C: drive.
Problem: The dev server needs 90 seconds to start and saving a file takes 10 seconds to show up. The same project starts in 6 seconds on the Linux build machine, so people blame Docker.
Fix: Move the clone into the WSL filesystem and open it from there with the editor's remote mode. Keep dependencies in a named volume. The number of files that cross the border falls from tens of thousands to almost none.
Problem: A container is killed for lack of memory although the laptop has 32 GB and no limit was set.
Fix: The limit is the VM. Check with `docker info`, which prints the memory that the daemon sees, and raise the VM's memory in the settings or in `.wslconfig`.
```
@@lesson What happens on docker run, from the command to execve
You type `docker run -d -p 8080:80 -m 512m nginx`. The command returns in a second, and nginx runs. Between the two, five programs hand the work to each other. Knowing them tells you what still runs when one of them dies.

| Program | Job | Lives how long |
|---|---|---|
| `docker` (CLI) | Turns your flags into JSON and sends it to the daemon | Until the command ends |
| `dockerd` | The Docker API, networks, volumes, logs | Always |
| `containerd` | Images, snapshots of file systems, starting and watching containers | Always |
| `containerd-shim-runc-v2` | The parent of one container: keeps its output open, reports its exit code | As long as the container |
| `runc` | Makes the namespaces, cgroup and root, then becomes your program | Milliseconds |

## Step by step
1. The **CLI** sends `POST /containers/create` with JSON over a Unix socket, `/var/run/docker.sock`. The answer is a container ID. A second request, `POST /containers/{id}/start`, starts it. `docker run` is these two calls, plus a pull if the image is missing.
2. **dockerd** checks the request, looks up the image, and asks containerd to prepare the file system: the image layers, read-only, with a new empty writable layer on top.
3. dockerd prepares the **network** part, which is still empty. The address, the cable and the rule for port 8080 follow between steps 8 and 9, when the network namespace exists.
4. **containerd** writes a **bundle**: a folder with the root filesystem and one file, `config.json`. That file is the full description: the arguments, the user, the namespaces, the limits, the mounts, the allowed system calls.
5. containerd starts a **shim**, and the shim runs `runc create`.
6. **runc** starts a child process and puts it into a new cgroup first, so that nothing can escape from it. Then the child gets its new namespaces with `clone` and `unshare`. If there is a user namespace, its mapping is written now.
7. The child, now inside, mounts `/proc`, `/sys` and `/dev`. runc makes sure that all limits are written, and then the child calls `pivot_root`. The image becomes `/`.
8. The child gives up power: it loads the seccomp filter (a list of allowed system calls) and drops capabilities. It sets `no_new_privs` only if you asked for it with `--security-opt no-new-privileges`.
9. It waits. `runc start` gives the signal, and the child calls **`execve("/docker-entrypoint.sh")`**. The runc code in that process is replaced by your program. The PID stays the same.
10. `runc` is gone: `runc create` ended before step 9, and `runc start` ends now. The shim has adopted the container process.

```seq
CLI -> dockerd: create, then start (JSON over a socket)
dockerd -> containerd: prepare layers, start container
containerd -> shim: start, here is the bundle
shim -> runc: runc create
runc -> Linux kernel: cgroup, namespaces, mounts, limits, pivot_root
runc -> Linux kernel: seccomp filter, drop capabilities
shim -> runc: runc start
runc -> Linux kernel: execve(your program)
note: runc is gone. The shim is now the parent.
shim --> containerd: later: exit code 0
```

The order in steps 6 to 9 is not random. The limits exist **before** your program runs, so it cannot use too much in the first millisecond. The rights are dropped **last**, because mounting and `pivot_root` still need them.

## What stays running
```tree
systemd | PID 1 of the host
  dockerd | the API
    docker-proxy | one per published address, unless switched off
  containerd | images and tasks
  containerd-shim-runc-v2 | one per container (one per Pod in Kubernetes)
    nginx: master process | PID 1 inside the container
      nginx: worker process | a normal child
```

This is the documented structure, not output from my machine, because Docker is not installed there. Notice that the shim is **not** a child of `containerd`. It detaches itself on purpose.

## What dies with what
| This stops | The container | Why |
|---|---|---|
| The `docker` CLI | Keeps running with `-d` | It was only a client |
| `runc` | Not affected | It ends in every normal start |
| `containerd` | Keeps running | The shim is its parent and holds its output |
| `dockerd`, default setting | **Is stopped** by the daemon on shutdown | A deliberate choice, not a technical need |
| `dockerd` with `"live-restore": true` | Keeps running | The daemon reconnects to the shims when it is back |
| The shim | Is treated as lost | Nobody can collect its exit code or its output |

**Live restore** has limits, and the documentation states them: it supports patch upgrades only (`29.1.1` to `29.1.2`, but not `29.1` to `29.2`), and not Swarm services. While the daemon is away, nobody reads the output pipe. Its buffer is 64 KB by default. When it is full, the next `print` in your app **blocks**. So an app that logs much can freeze during a daemon restart that "does not touch containers".

## The three standards
The **Open Container Initiative** (OCI) wrote down the borders between these programs, so each part can be replaced.

| Specification | Describes | So you can swap |
|---|---|---|
| Image | Manifest, config, layers | The builder: BuildKit, Buildah, Kaniko |
| Runtime | `config.json`, and the operations create, start, kill, delete | The runtime: runc, crun (written in C), gVisor's runsc, Kata |
| Distribution | The HTTP API of a registry | The registry: Docker Hub, GHCR, Harbor |

Kubernetes adds one more border, the **Container Runtime Interface** (CRI). It is a gRPC API that the kubelet, the agent on each node, uses to call containerd or CRI-O. There is no Docker daemon in that path. Kubernetes removed its adapter for Docker in version 1.24. Images built with Docker still work, because the image format is the shared standard.

```flow
docker CLI > dockerd > containerd > shim > runc > your process
kubelet > CRI (gRPC) > containerd > shim > runc > your process
```

## Where failures show up
| Message or code | Which step failed |
|---|---|
| `Cannot connect to the Docker daemon` | 1: no daemon, or no right to open the socket |
| `pull access denied`, `manifest unknown` | 2: registry, name or tag |
| `port is already allocated` | The network part, between 8 and 9: another process has the host port |
| Exit code 125 | Docker itself failed, for example with an unknown flag |
| Exit code 126 or 127 | End of 8: the file is not executable, or was not found |
| Any other code | Your program ran and ended by itself or by a signal |

## What it means for system design
The daemon is not in the data path. Requests go from the network card through the kernel to your process. A dead `dockerd` stops deployments and log reading, not traffic (with live restore). Plan node upgrades with that in mind: move the work to another node, then upgrade, instead of trusting a restart on a busy machine.

```real
Where: A small company runs 30 containers on one large server and updates Docker once a month with the system packages.
Problem: Each update restarted all 30 containers at once. Caches were cold, the database got a wave of reconnects, and the site was slow for ten minutes.
Fix: Set `live-restore` in `/etc/docker/daemon.json` for patch updates. For any bigger step, move the containers to a second server first. Give containers a restart policy with `docker run --restart unless-stopped`.
Problem: After live restore was on, one service froze during a long daemon stop. It had no error, and its threads were all inside `write()`.
Fix: The log pipe was full because nobody read it. Keep daemon stops short, reduce the log volume, or use the non-blocking log mode, which drops lines when its buffer is full instead of stopping the app.
```
@@lesson Namespaces 1: private process lists and private mounts
A **namespace** is a wrapper around one kind of global resource of the kernel. Processes in the same namespace see the same copy. Processes in another namespace see their own copy, and do not know that others exist.

It solves the "same name" problem. Two apps can both be PID 1, both use port 80, and both have a `/etc/app.conf`, because the kernel looks each name up in the caller's namespace.

## The eight types
| Namespace | Flag | What gets a private copy | Complete since Linux |
|---|---|---|---|
| Mount | `CLONE_NEWNS` | The list of mounts, so the file tree | 2.4.19 |
| UTS | `CLONE_NEWUTS` | Host name and domain name | 2.6.19 |
| IPC | `CLONE_NEWIPC` | Shared memory, semaphores, message queues | 2.6.19 (POSIX message queues 2.6.30) |
| PID | `CLONE_NEWPID` | Process numbers | 2.6.24 |
| Network | `CLONE_NEWNET` | Interfaces, addresses, routes, ports, firewall | 2.6.29 |
| User | `CLONE_NEWUSER` | User and group IDs, and capabilities | 3.8 |
| Cgroup | `CLONE_NEWCGROUP` | The root of the cgroup path that you see | 4.6 |
| Time | `CLONE_NEWTIME` | Boot-time and monotonic clocks | 5.6 |

**Not** in the list: the kernel itself, its log and most of its settings, the real-time clock, the CPU and memory totals in `/proc`. Everything missing here is shared by all containers.

## Three system calls
| Call | Does | Used by |
|---|---|---|
| `clone(flags)` | Creates a child that starts in new namespaces | A runtime starting a container |
| `unshare(flags)` | Moves the **calling** process into new namespaces | The `unshare` command, runc |
| `setns(fd, type)` | Joins a namespace that already exists | `docker exec`, `nsenter`, Pods in Kubernetes |

A namespace has no name. It is known by a file in `/proc/PID/ns/`. Two processes with the same number there share the namespace:

```
$ ls -l /proc/526/ns          (shortened)
cgroup -> cgroup:[4026531835]     the same as the host
net    -> net:[4026531840]        the same as the host
mnt    -> mnt:[4026532230]        its own
pid    -> pid:[4026532233]        its own
user   -> user:[4026532229]       its own
uts    -> uts:[4026532231]        its own
```

A namespace lives as long as something uses it: a process, an open file, or a bind mount of that file. When the last user is gone, the kernel removes it, with its interfaces and mounts.

## Make one now
You need Linux and no root rights. `-U` creates a user namespace, which gives an ordinary user the right to create the others (the next lesson explains why). `-r` makes you root inside, `-p` is PID, `-f` forks, `-u` is UTS and `-i` is IPC.

```bash
unshare -Urpfiu --mount-proc bash -c 'hostname box; hostname; id -u; ps -eo pid,ppid,user,comm'
```

Real output:

```
box
0
    PID    PPID USER     COMMAND
      1       0 root     bash
      5       1 root     ps
```

After it, `hostname` on the host still prints the old name.

## PID: two numbers for one process
A new PID namespace starts counting at 1. The process still exists in the parent namespace, with another number there. So one process has one PID in its own namespace and **one more for each level above it**. I started a `sleep` in a new PID namespace and looked from the host:

```
$ ps -o pid,ppid,user,comm -p 495
    PID    PPID USER     COMMAND
    495     493 asha     sleep
$ grep NSpid /proc/495/status
NSpid:  495     1
```

`NSpid` lists all numbers, from the outermost to the innermost. This is how you match a PID in a container's log with a PID in `top` on the host. (In all outputs of this topic, the user name is replaced by `asha`.)

```graph
node Host PID namespace 0 0.5
node systemd = 1 1 0
node sleep = 495 1 1
node Container PID namespace 2.5 1
node sleep = 1 3.5 1
Host PID namespace -> systemd = 1
Host PID namespace -> sleep = 495
sleep = 495 --> Container PID namespace: one process, two views
Container PID namespace -> sleep = 1
```

Visibility goes one way. The parent sees and can signal the child's processes. The child cannot name anything outside, so it cannot signal it.

Why the `-f`? A process never changes its own PID. After `unshare(CLONE_NEWPID)` the **next child** becomes PID 1 of the new namespace. Without the fork, you stay outside your own namespace.

And why `--mount-proc`? `ps` reads files in `/proc`. That mount belongs to the PID namespace in which it was made. With the old `/proc`, `ps` would still list all processes of the host, although you could not signal them.

## PID 1 is special
The first process of a PID namespace has three duties and rights that others do not have.

1. **It adopts orphans.** When a process ends, its children move to PID 1 (or to a "subreaper"). PID 1 must collect their exit codes with `wait()`. If it does not, they stay as **zombies**: dead, but still holding a process number.
2. **The kernel protects it from signals it does not handle.** From inside, even `kill -9 1` does nothing: I tried it, `kill` reported success, and PID 1 went on. From outside, SIGTERM without a handler is ignored too, and only SIGKILL and SIGSTOP always work.
3. **When it ends, the namespace ends.** The kernel sends SIGKILL to every other process in it. After that, a new process cannot be created there (`fork` fails with `ENOMEM`).

Point 3 is the reason that a container "stops" when its main process stops. I started two background `sleep` processes and let PID 1 exit with code 3:

```
$ unshare -Urpf --mount-proc bash -c 'sleep 77 & sleep 88 & sleep .5; exit 3'; echo "exit $?"
exit 3
$ pgrep -a sleep
(nothing: both were killed with PID 1)
```

The lesson on PID 1 later turns points 1 and 2 into working shutdown code.

## Mount: a private file tree
A new **mount namespace** starts as a **copy** of the parent's mount list. The files are not copied. After that, a mount or unmount in one namespace does not change the other's list, with one exception that surprises everybody: propagation.

Mounts can be **shared**. Then a new mount below them appears in the other namespaces too. This exists because a USB stick mounted by the system should be visible to all. Systemd marks every mount as shared at boot, so a runtime must turn this off first, or its mounts would leak to the host.

| Propagation | A mount made on the host appears in the container | A mount made in the container appears on the host |
|---|---|---|
| `private` (Docker default is `rprivate`) | No | No |
| `slave` | Yes | No |
| `shared` | Yes | Yes |

I made a shared mount, started one process with each type, and then mounted a new file system with the file `f` below it:

```
shared:  f
private:              (empty: the new mount is not visible)
slave:   f
```

Where you meet it: a container that mounts disks for others, such as a storage driver in Kubernetes, needs `Bidirectional` propagation, which is `shared`. A log collector that must see disks mounted later needs `HostToContainer`, which is `slave`.

## A new root: pivot_root, not chroot
The container must see the image as `/`. The old call `chroot` only changes where path lookup starts. The old tree is still mounted, and a process with enough rights can climb out through an open directory. **`pivot_root(new, old)`** swaps the root mount of the whole mount namespace. After it, the runtime unmounts the old root, and the host's files are not in the tree at all. There is nothing to climb to.

```flow
copy of the host's mounts > make them private > mount the image > mount /proc and /dev in it > pivot_root > unmount the old root
```

## Production: the leaked mount
A mount in a namespace keeps the disk busy even if the host has unmounted it. You see `device is busy`, and `mount` on the host shows nothing. Search all namespaces: `grep -l /mnt/data /proc/*/mountinfo` lists every process that still has it. Stopping that process frees the disk.

```real
Where: A monitoring agent runs as a container on each server and reports CPU per process. It needs to see the processes of the host, not only its own.
Problem: The agent lists exactly one process: itself. Nothing is broken. It has its own PID namespace.
Fix: Start it with `--pid=host`, which skips this one namespace, and mount the host's `/proc` read-only. Give this right only to such tools, because the container can now see the command lines of all processes on the host.
Problem: The PID in the application log is always 1 or 7, so nobody can match it with the process that eats CPU in `top` on the host.
Fix: `grep NSpid /proc/*/status` shows both numbers side by side. `docker top NAME` lists a container's processes with their host PIDs.
```
@@lesson Namespaces 2: users, host name, IPC, cgroup and time, and how exec works
The **user namespace** is the most important one for security. It answers this question: how can a process be root inside and nobody outside?

## User: a table that translates numbers
The kernel stores users as numbers. A user namespace has a table that maps a range of inside numbers to outside numbers. It is a file, `/proc/PID/uid_map`, with three columns:

```
$ cat /proc/495/uid_map
         0       1000          1
```

Read it as: "inside ID **0** is outside ID **1000**, and this holds for **1** number". So my process is root (0) inside, and user 1000 on the host. A real runtime maps a longer range from `/etc/subuid`, which gives each user a block of spare numbers:

```
$ cat /etc/subuid
asha:100000:65536
```

With the map `0 1000 1` and `1 100000 65535`, some IDs translate like this:

| Inside | Rule | Outside |
|---|---|---|
| 0 (root) | First line | 1000 (asha) |
| 1 | `100000 + (1 - 1)` | 100000 |
| 33 (www-data) | `100000 + (33 - 1)` | 100032 |
| 70000 | Not in the table | Has no outside ID: shown as 65534, `nobody` |

An outside file whose owner is not in the table also appears as 65534 inside. If you see `nobody` as the owner of everything in a mounted folder, you are looking at a missing mapping.

## Capabilities belong to a namespace
Linux splits the power of root into about 40 **capabilities**, such as `CAP_NET_ADMIN` or `CAP_SYS_ADMIN`. The first process in a new user namespace gets **all** of them, but only over things that belong to that namespace.

I created a user namespace as an ordinary user and tried what root may do:

```
$ unshare -Ur bash
# id -u
0
# grep CapEff /proc/self/status
CapEff: 000001ffffffffff          all capabilities, and yet:
# cat /etc/shadow
cat: /etc/shadow: Permission denied
# mount /dev/sdd /mnt
mount: /mnt: permission denied.
# date -s 2020-01-01
date: cannot set date: Operation not permitted
# mknod n c 1 3
mknod: n: Operation not permitted
```

Each check in the kernel asks "does this process have the capability **in the user namespace that owns this object**?" The disk, the clock and the shadow file belong to the first user namespace, where I am still user 1000. A network namespace that I create after the user namespace belongs to me, so there I can add interfaces and use port 80.

That is why `unshare -U` comes first. It is also the base of **rootless** containers: even a full escape from the container lands on the host as an ordinary user.

| Mode | Who runs the daemon | Root inside is on the host | Limits |
|---|---|---|---|
| Docker default | root | **root**, with fewer capabilities | None |
| `userns-remap` | root | A spare user such as 231072 | One mapping for all containers. Volumes need matching owners |
| Rootless Docker, Podman | You | You | Needs 65,536 spare IDs per user. Ports below 1024 and some storage and network options need extra setup |
| Kubernetes `hostUsers: false` | root | A separate range for each Pod | Stable since version 1.36. Needs Linux 6.3 for all common mounts |

Remember the first line: **in default Docker, there is no user namespace.** Root in the container is UID 0 on the host. Only the other walls stop it.

## The smaller ones
**UTS** holds the host name. The strange name means "UNIX Time-sharing System", from the C structure that `uname` fills. Docker writes the short container ID there, which is why `hostname` prints something like `3f2a91c07d11`.

**IPC** isolates System V shared memory, semaphores and POSIX message queues. I created a segment on the host and listed them in a new namespace: the host shows it, the new list is empty. This matters for PostgreSQL, for browsers and for Python's `multiprocessing`, which use shared memory. The related folder `/dev/shm` is a separate small mount in the container, 64 MB by default in Docker. Headless Chrome or PyTorch data loaders crash with "bus error" when it is full. The fix is `--shm-size=1g`.

**Cgroup** hides where the process sits in the tree of limits. The file `/proc/self/cgroup` shows a long path on the host, and `/` in a new cgroup namespace:

```
$ cat /proc/self/cgroup
0::/init.scope
$ unshare -UrC cat /proc/self/cgroup
0::/
```

The limit still works. Only the name is hidden, so that the container does not learn about the host and can move to another host without seeing a new path.

**Time** can shift two clocks: `CLOCK_BOOTTIME` and `CLOCK_MONOTONIC`. It exists for moving a frozen container to another host, where the boot time is different. Programs that measure "time since start" would otherwise jump. It does **not** change the date: `CLOCK_REALTIME` is shared. I shifted boot time by ten days (864,000 seconds):

```
$ unshare -Ur -T --boottime 864000 -f uptime -p
up 1 week, 3 days, 0 minutes          the machine was up for 20 seconds
```

Docker does not create a time namespace by default. To test "what happens on 29 February", you need another tool, such as `libfaketime`, not a container.

**Network** gets its own lesson, because it is the largest. A new network namespace has one interface, `lo`, and it is down:

```
$ unshare -Urn ip -br addr
lo               DOWN
```

## What docker exec does
`docker exec -it web sh` does **not** talk to a program in the container. It starts a **new** process and puts it into the namespaces that exist:

1. containerd's shim runs `runc exec`.
2. runc starts a new process directly in the container's **cgroup**, so your shell counts against the container's memory from the first moment.
3. This process opens the files in `/proc/PID/ns/` of the container's main process and calls `setns()` for each.
4. It forks once more, because only a new child really enters the PID namespace.
5. The child drops capabilities and loads the same seccomp filter, and then calls `execve("sh")`.

This is the order since runc 1.4 on cgroup v2. Before that, and on cgroup v1, the process joins the cgroup only after the `setns()` calls.

```seq
docker exec -> runc: start sh in container web
runc -> Kernel: new process, directly in the container's cgroup
runc -> Kernel: setns(user, mnt, pid, net, uts, ipc)
runc -> Kernel: fork, because the PID namespace needs a new child
runc -> Kernel: drop rights, then execve("sh")
note: PID 1 of the container never notices
```

You can do steps 3 and 4, and the `execve` of step 5, by hand with `nsenter`. This is my own container from a later lesson, joined from outside. Its host PID was 640 (output shortened):

```
# nsenter -t 640 -U -m -p -u -i -n -r --preserve-credentials /bin/sh
# hostname
box
# ps
PID   USER     COMMAND
    1 0        sleep 4
    2 0        /bin/sh
    4 0        ps
# cat /proc/self/cgroup
0::/init.scope
```

Look at the last line. `nsenter` joined the namespaces but **not** the cgroup. My shell sees the container's world and is outside its limits. This is useful for debugging a container that is already at its memory limit: `docker exec` could be the allocation that gets something killed, and `nsenter` from the host is not.

Because the kernel can mix namespaces freely, you can also join only some of them:

| Goal | Command |
|---|---|
| The container's network with the host's tools | `nsenter -t PID -n ss -tlnp` |
| Two containers with one network | `docker run --network container:web ...` |
| See the container's files with the host's tools | `ls /proc/PID/root/` |

## What it means for system design
Isolation is a set of switches, not one property. A Pod in Kubernetes is several containers with a **shared** network, IPC and UTS namespace and **separate** mount and PID namespaces. A "privileged monitoring agent" is a container with some of the switches off. Say which walls you need, and why.

```real
Where: A build platform runs jobs from many teams in containers. Jobs run as root inside, because old build scripts install packages.
Problem: A job wrote files as root into a mounted workspace. The next job, which runs as a normal user, could not delete them, and the disk filled up.
Fix: The file owner is a number, not a name. Run the job with the user ID of the workspace owner, `--user $(id -u):$(id -g)`, or use rootless mode, where root inside is that user outside.
Problem: A headless browser in a test container crashed on large pages only. The memory limit was 4 GB and only 900 MB were in use.
Fix: `df -h /dev/shm` showed 64 MB at 100%. Start with `--shm-size=1g`. In Kubernetes, mount an `emptyDir` with `medium: Memory` at `/dev/shm`. This memory counts against the container's limit.
```
@@lesson cgroups v2 and the memory limit, step by step
Namespaces change what a process **sees**. **Control groups** (cgroups) limit what it **uses**. A cgroup is a folder in a special file system at `/sys/fs/cgroup`. You create a group with `mkdir`, set a limit by writing a number into a file, and add a process by writing its PID into another file. That is the whole interface.

## The tree
Version 2 has one tree for everything. Each process is in exactly one group. Children start in the group of their parent.

```tree
/sys/fs/cgroup | the root: the whole machine
  system.slice | services started by systemd
    docker-3f2a....scope | one Docker container
      memory.max | its limit
      cgroup.procs | the PIDs in it
  user.slice | logged-in users
    user@1000.service | delegated to user 1000
  kubepods.slice | all Pods, on a Kubernetes node
```

- A **controller** is the part of the kernel that manages one resource: `memory`, `cpu`, `cpuset`, `io`, `pids` and a few more.
- A parent decides which controllers its children get, by writing `+memory +cpu` into `cgroup.subtree_control`.
- **Limits add up from above.** A child can never use more than any of its ancestors allows. If a Pod has 1 GB and its two containers have 800 MB each, the Pod's limit can be hit first. In Kubernetes this needs a limit on the Pod itself (`spec.resources`, on by default since version 1.34, stable since 1.38). Without it, the Pod's limit is the sum of its containers' limits, and there is none if one container has no limit.
- **No processes in the middle.** A group that passes controllers to children cannot hold processes itself. Otherwise a process would compete with groups. I tried it: the kernel answered `Device or resource busy`, and it worked after I had moved the shell into a child group.
- **Delegation** means giving a user the ownership of a subtree. That user can create groups and limits below it, but cannot raise the limit of the subtree itself or move processes across its border. Rootless containers depend on this. Systemd gives each user `cpu`, `memory` and `pids` by default.

## Set a limit without Docker
You need a program that uses memory. It allocates 10 MB at a time and **writes** to it:

```c
/* eat N: allocate N MB in 10 MB steps and touch every page */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(int argc, char **argv) {
    int want = argc > 1 ? atoi(argv[1]) : 200;
    for (int mb = 10; mb <= want; mb += 10) {
        char *p = malloc(10 << 20);
        if (!p) { printf("malloc failed at %d MB\n", mb); return 1; }
        memset(p, 1, 10 << 20);          /* the page faults happen here */
        printf("%d ", mb); fflush(stdout);
    }
    puts("done");
}
```

```python
# eat.py: the same idea. bytearray writes zeros, so the pages are really used
blocks = []
for i in range(20):
    blocks.append(bytearray(10 * 1024 * 1024))
    print((i + 1) * 10, end=" ", flush=True)
print("done")
```

`systemd-run` asks systemd to create a group with limits and start a program in it. As an ordinary user on any modern Linux or in WSL 2:

```bash
gcc -O0 -o eat eat.c
systemd-run --user --scope -p MemoryMax=50M -p MemorySwapMax=0 ./eat 200
echo "exit $?"
```

Real output, the same for the C and the Python version:

```
10 20 30 40 Killed
exit 137
```

It died between 40 and 50 MB, because the program itself needs a little too. `docker run -m 50m` writes the same number, 52428800, into the same file, `memory.max`. **You have just replicated Docker's memory limit.**

## What exactly happens at the limit
1. `malloc` returns an address. **No memory is used yet.** The kernel only notes that the range is allowed. I mapped 1 GB in a group limited to 50 MB, and the program was fine until it wrote to it.
2. The first write to each 4 KB page causes a **page fault**. The kernel takes a free page and **charges** it to the cgroup: `memory.current` grows. (To save time, the kernel counts in small batches of pages.)
3. If the charge would go over `memory.max`, the kernel does not kill at once. It tries **reclaim**: it frees pages of this group that can be fetched again.
4. Clean page-cache pages (copies of file data) are simply dropped. Changed file pages are written to disk first. Anonymous pages (heap, stack) can only go to **swap** (space on the disk that is used like slow memory), if there is any.
5. If enough was freed, the write continues. Your program only noticed a delay.
6. If several attempts free nothing, the kernel calls the **OOM killer** for this group. It picks the process with the highest score, mostly the one with the most memory, and sends **SIGKILL**.
7. The process cannot catch it. There is no error message, no `finally`, no shutdown hook. The exit code is `128 + 9 = 137`.

```flow
write to a new page > charge 4 KB > over memory.max? > reclaim cache, then swap > still over? > OOM kill, exit 137
```

The kernel counts each of these events. This is the group after the kill:

```
memory.max      52428800
memory.peak     52428800      it touched the limit exactly
memory.events   low 0
                high 0
                max 35        35 times a charge hit the limit and reclaim ran
                oom 1         reclaim failed once
                oom_kill 1    one process was killed
```

`max` grows **before** anybody dies. A growing `max` counter is your early warning. `oom_kill` is the obituary.

## The kernel's own report
The host's log has the details (`dmesg`, or `journalctl -k`). This is the kill of the Python program, shortened:

```
oom-kill:constraint=CONSTRAINT_MEMCG, ... task=python3,pid=3359,uid=1000
Memory cgroup out of memory: Killed process 3359 (python3)
  total-vm:66588kB, anon-rss:50944kB, file-rss:6272kB, shmem-rss:0kB, UID:1000
```

- `CONSTRAINT_MEMCG` means: a **cgroup limit** was hit. `CONSTRAINT_NONE` means that the whole machine was out of memory, which is another problem with another fix.
- `total-vm` is the address space, a promise. `anon-rss` is the real memory: 50,944 KB, about 50 MB.

## What is counted
| Kind | Example | Can it be freed under pressure? |
|---|---|---|
| Anonymous (`anon`) | Heap, stack, JIT code | Only to swap |
| Page cache (`file`) | Data of files that you read or wrote | Yes, quickly if it is clean |
| Shared memory (`shmem`) | `/dev/shm`, tmpfs mounts | Only to swap. It looks like files and acts like heap |
| Kernel (`kernel`) | Thread stacks, page tables, socket and file objects | Partly |
| Sockets (`sock`) | Network buffers | As data is sent or read |

Two experiments show why the kind matters. Both have a limit of 50 MB:

| I did | Result | `memory.stat` after it |
|---|---|---|
| `cat` of a 200 MB file | **Fine**, exit 0 | `file` 51,568,640. The limit was hit 858 times, and each time old cache was dropped |
| Wrote 100 MB into `/dev/shm` | **Killed**, exit 137 | `shmem` 51,048,448 |

So "the container uses 100% of its memory" can be healthy: it is full of cache. The useful number is the **working set**, which is `memory.current` minus `inactive_file`. `docker stats` subtracts cache for the same reason, and Kubernetes uses the working set.

One more trap from the second row: after the kill, the file in `/dev/shm` still used its 48 MB. A process was killed and the memory was not free, because the data belongs to the mount, not to the process.

## Four limits, not one
```cells
Protected from the host: memory.min, memory.low
Slowed down above: memory.high
Killed above: *memory.max
```

| File | Meaning | Reaching it |
|---|---|---|
| `memory.min` | Never reclaim below this | If the host cannot keep the promise, it kills something |
| `memory.low` | Avoid reclaim below this | The kernel takes from others first |
| `memory.high` | Brake | The group is slowed down and reclaimed hard. **Never killed** |
| `memory.max` | Wall | Reclaim, then OOM kill |
| `memory.swap.max` | How much may go to swap | 0 means heap can never leave memory |

`memory.high` sounds kind, but look at it: with `memory.high` at 50 MB and no swap, my program printed `50` and then stood still. After 8 seconds I stopped it. No kill, no error, just no progress. A service that is stuck like this can be worse than one that restarts. The file `memory.pressure` shows it: `some avg10=40.75` means that for 41% of the last ten seconds, at least one task waited for memory.

With swap allowed, the 200 MB program finished under a 50 MB limit. 159 MB went to swap. This is the difference between Docker and Kubernetes defaults: with only `-m 512m`, Docker lets a container use the **same amount of swap again** if the host has swap, so it gets slow instead of killed. Kubernetes gives normal Pods no swap by default, so they are killed.

## One victim or all?
If a container runs several processes, the kernel kills only one by default. The rest go on, perhaps broken: a web server whose worker is gone. `memory.oom.group = 1` makes the group one unit. I ran `eat` together with two `sleep` processes:

| `memory.oom.group` | Killed | Survivors |
|---|---|---|
| 0 | `eat` | 2 |
| 1 | All 5 processes of the group, the helper shells included | 0 |

Since version 1.28, Kubernetes sets it to 1 on cgroup v2, so the whole container dies and restarts clean. The kubelet setting `singleProcessOOMKill` (since 1.32) brings the old behaviour back.

Try it. Tick "PID", "Mount" and "UTS" and compare the two cards: the app sees another world, and the host still sees process 4211. Then tick "Memory limit", leave the slider at 200 MB, and press "App allocates 50 MB" until the process dies. Press "Reset", tick "CPU limit" and press "App uses all CPUs": now it is throttled, and it lives.

```viz container
```

## Reading the state of a real container
```bash
docker inspect -f '{{.State.OOMKilled}} {{.State.ExitCode}}' web
kubectl describe pod web-7c9f        # Last State: Terminated, Reason: OOMKilled, Exit Code: 137
cat /sys/fs/cgroup/memory.events     # inside the container
```

(Commands from the documentation, not run here.) Exit code 137 alone is **not** proof of a memory problem. It only says SIGKILL. `docker stop` sends the same signal after its waiting time. Check `OOMKilled`, or `oom_kill` in `memory.events`.

```real
Where: A shared notebook platform for data scientists. Each user has a container with a memory limit, and inside it a notebook server and one process for each open notebook.
Problem: A user loads a table that is too big. Before an upgrade, only that notebook's process died, and the page said so. After the upgrade, the whole server vanished with all open notebooks.
Fix: The new nodes used cgroup v2, where Kubernetes sets `memory.oom.group`. Set the kubelet option `singleProcessOOMKill: true` for this kind of workload. Keep the default for normal services.
Problem: A dashboard shows an API at 98% of its memory limit all day. The team doubles the limit, and a day later it shows 98% again.
Fix: It was page cache. Compare `anon` and `file` in `memory.stat`, and alert on the working set and on `memory.events`, not on `memory.current`.
Story: 2i2c, which runs notebook servers for research groups, saw exactly this: after an upgrade from Kubernetes 1.32 to 1.34, an out-of-memory event killed every process in the user's Pod. The cause was the new node image with cgroup v2 and its group kill flag. | https://2i2c.org/blog/kubernetes-cgroup-changes/
```
@@lesson The CPU limit, throttling, and limits on processes and disk
Memory cannot be shared over time: a page is yours or it is not. CPU can. So a CPU limit does not kill. It makes the process **wait**. This wait is called **throttling**, and it is the most common hidden cause of slow requests in containers.

## Weight: a share when it is busy
`cpu.weight` (1 to 10000, default 100) matters only when tasks compete for a CPU. If the machine is idle, a group with weight 1 can use all of it.

I pinned two endless loops to one CPU, with weights 100 and 300, for 3 seconds:

| Weight | CPU time received | Expected |
|---|---|---|
| 100 | 0.77 s | 1/4 of 3 s = 0.75 s |
| 300 | 2.26 s | 3/4 of 3 s = 2.25 s |

`docker run --cpu-shares` and the CPU **request** in Kubernetes become this file. It costs nothing when there is room, and it is fair when there is none.

## Quota: a hard limit in every period
`cpu.max` holds two numbers in microseconds: the quota and the period. `50000 100000` means 50 ms of CPU time in every 100 ms, so half a CPU. `docker run --cpus 1.5` writes `150000 100000`.

The mechanism:

1. At the start of each period, the group's budget is filled up to the quota.
2. Each CPU that runs a thread of the group takes small slices of the budget (5 ms by default) and uses them.
3. When the budget is empty, **every** thread of the group is taken off the CPU. `nr_throttled` grows by one.
4. At the next period, the budget is full again and the threads go on.

The budget is shared by all threads. So more threads empty it faster.

## Set a CPU limit without Docker
This program starts some threads. Each one calculates until it has used its share of CPU time. The clock `CLOCK_THREAD_CPUTIME_ID` stands still while the thread waits, so a throttled thread needs more real time for the same work.

```c
/* burn THREADS MS: each thread uses MS milliseconds of CPU time */
#define _GNU_SOURCE
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

static int ms;

static double now(clockid_t clock) {              /* milliseconds */
    struct timespec t;
    clock_gettime(clock, &t);
    return t.tv_sec * 1e3 + t.tv_nsec / 1e6;
}

static void *work(void *arg) {
    double start = now(CLOCK_THREAD_CPUTIME_ID);  /* counts only while running */
    while (now(CLOCK_THREAD_CPUTIME_ID) - start < ms) { }
    return arg;
}

int main(int argc, char **argv) {
    int n = argc > 1 ? atoi(argv[1]) : 8;
    ms = argc > 2 ? atoi(argv[2]) : 100;
    if (n < 1 || n > 64) return 1;
    pthread_t t[64];
    double start = now(CLOCK_MONOTONIC);
    for (int i = 0; i < n; i++) pthread_create(&t[i], NULL, work, NULL);
    for (int i = 0; i < n; i++) pthread_join(t[i], NULL);
    printf("%d threads x %d ms CPU: %.0f ms\n", n, ms, now(CLOCK_MONOTONIC) - start);
}
```

`CPUQuota=200%` is systemd's way to write `200000 100000` into `cpu.max`. The last part of the command prints the counters of the group:

```bash
gcc -O2 -pthread -o burn burn.c
./burn 8 100                       # no limit
systemd-run --user --scope -q -p CPUQuota=200% bash -c \
  './burn 8 100; cat /sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup)/cpu.stat'
```

```
8 threads x 100 ms CPU: 108 ms         no limit
8 threads x 100 ms CPU: 363 ms         limit of 2 CPUs
nr_periods 4
nr_throttled 4
```

The work was the same, and it took three times as long. The next section calculates why.

## Worked example: 8 threads, 2 CPUs
A request uses 8 threads, and each needs 100 ms of CPU: 800 ms in total. The host has 12 CPUs. The limit is 2 CPUs, so the budget is 200 ms per period.

| Period | Running | CPU used | Done so far |
|---|---|---|---|
| 0 to 100 ms | 8 threads for 25 ms, then stopped for 75 ms | 200 ms | 200 |
| 100 to 200 ms | the same | 200 ms | 400 |
| 200 to 300 ms | the same | 200 ms | 600 |
| 300 to 325 ms | 8 threads for 25 ms | 200 ms | 800 |

```timeline
unit ms
8 threads: 0-25 run; 25-100! throttled; 100-125 run; 125-200! throttled; 200-225 run; 225-300! throttled; 300-325 run
```

The calculation says 325 ms. I measured **330 and 363 ms** in two runs, both with `nr_periods 4` and `nr_throttled 4`. Without a limit, it was 108 ms.

Now the other case, `./burn 2 400` with the same limit: 400 ms of wall time, `nr_throttled 0`. Two threads can never use more than 2 CPUs. **Same limit, same total work, and no throttling at all**, because the number of threads matches the limit.

## Throttled at a low average
This is the case that confuses teams. A service gets one request per second, which uses 8 threads for 30 ms each. The limit is 1 CPU.

- Work per second: `8 x 30 = 240 ms`, so about 24% of the limit. The graph looks relaxed.
- In the moment of the request: the budget of 100 ms is used up in `100 / 8 = 12.5 ms`. Then everything stops until the next period.
- The request needs 240 ms of budget, so it needs a part of three periods.

Measured with `./burn 8 30`: **135 to 199 ms** per request instead of about 30 ms, depending on where in a period the request starts. The average was 23% of one CPU. A dashboard with one point per minute can never show this. The counters do:

```
$ cat cpu.stat
usage_usec 753262
nr_periods 13
nr_throttled 6            46% of the periods were cut short
throttled_usec 3670594    summed over all CPUs, so it can be more than the real time
```

The number to watch is `nr_throttled / nr_periods`. In Prometheus: `container_cpu_cfs_throttled_periods_total` divided by `container_cpu_cfs_periods_total`.

| Fix | When |
|---|---|
| Fewer threads: match the pool, the garbage collector and `GOMAXPROCS` to the limit | First. It costs nothing |
| Raise the limit | The work really needs it |
| No CPU limit, only a request | Your own trusted services on a shared cluster. The weight still protects the neighbours |
| `cpu.max.burst` | Lets a group save unused budget for a short peak. Kubernetes does not set it for you |

## Should you set CPU limits at all?
| Limit set | No limit, only a request |
|---|---|
| Predictable: the test with the limit looks like production | Uses idle CPU, so better latency most of the time |
| Needed for customers who pay for a size | A busy neighbour takes the spare CPU. You fall back to your request |
| Bursts are cut | You may not notice that you depend on spare CPU until the node is full |

Both are defensible. Memory is different: **always set a memory limit**, because memory cannot be taken back without killing.

## cpuset: which CPUs, not how much
`cpuset.cpus = 2-3` lets the group run only on CPUs 2 and 3. There are no periods and no throttling, and the CPU caches stay warm. It is used for databases, for low-latency work and on machines with several memory nodes. The price is that these CPUs are not available to others when they are idle. Docker: `--cpuset-cpus 2-3`. Kubernetes does it for Pods of the Guaranteed class with whole CPUs, if the node uses the `static` CPU manager policy. My user has no right to this controller, so I could not run it. `taskset -c 0-2` gives a similar effect for one process, and the next lessons use it.

## pids.max: against the fork bomb
A process number is a limited resource too. A bug that starts processes in a loop can fill the table of the whole host, and then nobody can even log in to stop it. `pids.max` limits **tasks**, which means processes **and threads**.

```python
import os, time
n = 0
try:
    while True:
        if os.fork() == 0:
            time.sleep(2)
            os._exit(0)
        n += 1
except OSError as e:
    print("after", n, "children:", repr(e))
```

Save it as `forks.py` and run it with at most 10 tasks. `TasksMax` is systemd's name for `pids.max`:

```bash
systemd-run --user --scope -q -p TasksMax=10 python3 forks.py
```


```
after 9 children: BlockingIOError(11, 'Resource temporarily unavailable')
```

9 children plus the parent are 10. The host does not notice anything. With a limit of 20 and threads instead of processes, Python stopped after 19 threads with `can't start new thread`. Remember that message: people search for a memory problem when it is a `pids` limit. In Java, it is `OutOfMemoryError: unable to create native thread`, which is **not** a heap problem.

Docker sets no limit unless you use `--pids-limit`. In Kubernetes, the kubelet setting `podPidsLimit` applies.

## io.max: against the noisy disk
`io.max` limits bytes and operations per second for each disk, by its device number:

```
8:16 rbps=2097152 wbps=max riops=max wiops=120
```

This allows 2 MB/s of reads and 120 write operations per second on device 8:16. Docker's flags are `--device-read-bps`, `--device-write-iops` and so on. Kubernetes has no field for it. (Not run here: the `io` controller is not delegated to ordinary users.)

A detail for interviews: a normal `write()` only fills the page cache, and the kernel writes it to disk later. In cgroup v1, that later write was charged to nobody, so a write limit did nothing for normal files. In v2, memory and io know each other, and the write is charged to the group that made the page dirty.

## The freezer: what docker pause does
A group can also be stopped completely. Writing 1 into `cgroup.freeze` takes all its processes off the CPU, and 0 lets them go on. They keep their memory and connections, and they do not notice anything except lost time. `docker pause` uses this. I froze a busy loop and read its CPU time twice, half a second apart:

```
frozen     usage_usec 290576
0.5 s on   usage_usec 290576        it did not run at all
unfrozen   usage_usec 595482        it goes on
```

There is also `cgroup.kill`: writing 1 kills every process in the group at once, also those that fork quickly. That is how a runtime cleans up safely.

## All controllers side by side
| Resource | File | At the limit |
|---|---|---|
| Memory | `memory.max` | Reclaim, then SIGKILL |
| CPU time | `cpu.max` | Waits for the next period |
| CPU share | `cpu.weight` | Gets less while others want it |
| Tasks | `pids.max` | `fork` and new threads fail with `EAGAIN` |
| Disk | `io.max` | Requests wait |

Only one of the five kills. The others make things slow or return an error, which is harder to notice. Alert on their counters.

```real
Where: A search service in a cluster, 64 CPUs per node, CPU limit 2 per container. Average use is 30%, and the slowest 1% of requests take ten times as long as the median.
Problem: More copies did not help. Each copy still had long gaps of 50 to 90 ms, visible in traces as "nothing happens here".
Fix: `nr_throttled / nr_periods` was 40%. The thread pool had 64 threads, taken from the host's CPU count. With 2 to 4 threads, the gaps disappeared, without more hardware.
Problem: A worker with a leak of threads made the whole node unusable. Even `kubectl exec` failed with "resource temporarily unavailable".
Fix: Set `podPidsLimit` on the nodes, so that one container hits its own wall. Alert when `pids.current` is above 80% of `pids.max`.
Story: Indeed found services that were heavily throttled at normal CPU use. The cause was in the kernel's quota accounting, and the fix lowered the worst response time of one application from over two seconds to 30 milliseconds. | https://engineering.indeedblog.com/blog/2019/12/unthrottled-fixing-cpu-limits-in-the-cloud/
```
@@lesson From docker flags and Kubernetes YAML to kernel files
You now know the files. Docker and Kubernetes only write numbers into them. If you can translate both ways, you can check any claim about a limit on a running system.

## The translation table
(From the documentation, not read from a running Docker or Kubernetes here.)

| You write | Kernel file | Value |
|---|---|---|
| `docker run -m 512m` | `memory.max` | 536870912 |
| the same, without `--memory-swap` | `memory.swap.max` | 536870912 more, if the host has swap |
| `--memory-reservation 256m` | `memory.low` | 268435456 |
| `--cpus 1.5` | `cpu.max` | `150000 100000` |
| `--cpu-shares 512` | `cpu.weight` | Converted, see below |
| `--cpuset-cpus 0-1` | `cpuset.cpus` | `0-1` |
| `--pids-limit 200` | `pids.max` | 200 |
| Kubernetes `limits.memory: 512Mi` | `memory.max` | 536870912 |
| Kubernetes `limits.cpu: 500m` | `cpu.max` | `50000 100000` |
| Kubernetes `requests.cpu: 250m` | `cpu.weight` | See below |
| Kubernetes `requests.memory` | None by default | Used by the **scheduler** and for the kill order |

**Compose** adds nothing new here: `mem_limit`, `cpus` and `pids_limit` in a Compose file are the same flags, written into a file.

Two units to keep apart: `512Mi` is 512 x 1024 x 1024 = 536,870,912 bytes. `512M` is 512,000,000 bytes, 5% less.

## The odd conversion of the CPU request
Kubernetes still thinks in the units of cgroup v1, **shares**: `shares = millicores x 1024 / 1000`. Version 2 has weights from 1 to 10000. The container runtime converts, and the formula has changed. The old one was a straight line. Since runc 1.3.2 and crun 1.23 there is a curve that maps the old default (1024) to the new default (100).

| Request | Shares | Weight, old formula | Weight, new formula |
|---|---|---|---|
| 100m | 102 | 4 | 17 |
| 250m | 256 | 10 | 35 |
| 1000m | 1024 | 39 | 100 |
| 2000m | 2048 | 79 | 174 |

(Calculated with both formulas.) Why it matters: with the old formula, a Pod that asked for a whole CPU got weight 39, and a normal system service with the default 100 won against it. Also notice that the new curve is not proportional: 2000m gets 1.74 times the weight of 1000m, not 2 times.

## Requests and limits do different jobs
| | Request | Limit |
|---|---|---|
| Used by | The scheduler, when it chooses a node | The kernel, while the container runs |
| CPU | Becomes the weight | Becomes the quota: throttling |
| Memory | Counts as reserved on the node. Sets the order of killing | Becomes `memory.max`: OOM kill |
| If you leave it out | It is set to the limit, if there is one | No wall. The node is the wall |

The scheduler adds up requests, never real use. A node with 4 CPUs and Pods that request 4 CPUs is **full**, even if it is idle.

## QoS classes: who dies first
Kubernetes sorts each Pod into a class. You do not choose it. It follows from the numbers.

| Class | Rule | `oom_score_adj` |
|---|---|---|
| **Guaranteed** | Every container has request = limit, for both CPU and memory | -997 |
| **Burstable** | At least one request or limit, but not Guaranteed | Between 3 and 999 |
| **BestEffort** | Nothing set | 1000 |

`oom_score_adj` is a kernel setting for each process from -1000 (never) to 1000 (first). When the **node** is out of memory, the kernel adds it to the process's score. For Burstable, the formula is `1000 - 1000 x request / node memory`.

An example on a node with 16 GB:

- Pod A requests 4 GB: `1000 - 1000 x 4 / 16 = 750`
- Pod B requests 1 GB: `1000 - 1000 x 1 / 16 = 937.5`, which Kubernetes turns into 938

If both use the same amount, B is killed first. **An honest memory request protects you.** A tiny request to "fit on the node" puts you at the front of the queue.

## Three different deaths
| | OOM kill in the container | OOM kill on the node | Eviction |
|---|---|---|---|
| Who acts | Kernel | Kernel | The kubelet, a normal program |
| Trigger | `memory.max` of one group | The machine has no memory | A threshold, by default less than 100 MiB available |
| Victim | In this container | Highest score on the node | A Pod. First those that use more than their request, then lower priority, then how far they are over |
| Signal | SIGKILL, code 137 | SIGKILL, code 137 | At a hard threshold, immediate too |
| After it | Restarted in the same Pod | The same | The Pod is `Failed` and gone. A controller starts a new one, often elsewhere |

Other default thresholds are less than 10% free on the node's disk and less than 15% free on the image disk. So a full disk evicts Pods too, and then the message is `The node was low on resource: ephemeral-storage`.

```timeline
unit s
Node memory: 0-40 normal; 40-60! under 100 MiB free
kubelet: 40-50 ranks the Pods; 50-60 evicts the worst
Kernel: 60-70! kills by score, if the kubelet was too slow
```

(The times are only an example.) The kubelet checks at intervals, so a fast leak can be quicker than it.

## Memory protection is optional
Kubernetes can also write `memory.min`, `memory.low` and `memory.high`. The feature is called Memory QoS. It is beta since version 1.37, and with the default settings it changes nothing: you switch protection and braking on in the kubelet configuration. So do not say in an interview that a memory request "reserves" memory in the kernel. By default it does not.

## What a Pod is, in kernel terms
A Pod is not a kernel object either. The kubelet asks containerd for a **sandbox** first. It is one tiny container, called **pause**, whose program does nothing but wait.

```graph
node Pause container 1 0
node Network and IPC and UTS 1 1 store
node App container 0 2
node Sidecar 2 2
Pause container -> Network and IPC and UTS: creates and holds
App container -> Network and IPC and UTS: setns
Sidecar -> Network and IPC and UTS: setns
```

- The pause container **owns** the shared namespaces. If your app crashes and restarts, the Pod keeps its IP address, because the namespace is still held.
- All containers of the Pod share `localhost`. Two of them cannot listen on the same port.
- Each has its own root file system and, by default, its own PID namespace.
- With `shareProcessNamespace: true`, pause is PID 1 for all and collects their zombies.
- The limits form a tree: a group for the Pod, and in it a group for each container.

```tree
kubepods.slice
  kubepods-burstable.slice
    kubepods-burstable-pod7f3c....slice | the Pod
      cri-containerd-pause....scope
      cri-containerd-app....scope | memory.max = the container's limit
      cri-containerd-sidecar....scope
```

**Probes** are explained by the same mechanism. An `exec` probe is a new process in the container, like `docker exec`: it is charged to the container's memory and CPU. A throttled container answers its probe too late and is restarted, which makes the load worse. An `httpGet` probe comes from the kubelet through the network.

## How version 1 was different
You still meet cgroup v1 in old systems and in old answers on the web.

| | v1 | v2 |
|---|---|---|
| Trees | One **per controller**. A process has a different path in each | One tree |
| Files | `memory.limit_in_bytes`, `cpu.cfs_quota_us`, `cpu.shares` | `memory.max`, `cpu.max`, `cpu.weight` |
| Brake before the wall | None that works well | `memory.high` |
| Pressure figures per group | No | `memory.pressure`, `cpu.pressure`, `io.pressure` |
| Page cache writes and `io` limits | Not linked | Linked |
| Limits for ordinary users | Not safe | Delegation, so rootless limits work |

Check with `stat -fc %T /sys/fs/cgroup`: `cgroup2fs` is v2, and `tmpfs` is v1. Kubernetes deprecated v1 in version 1.35, and from that version the kubelet refuses to start on a v1 node unless you set `failCgroupV1: false`.

## What it means for system design
Give the services that must survive (login, payment, database proxies) **equal requests and limits for memory**, and a request based on measured use. Give batch jobs less and expect them to be killed. This decides what still works on a bad day. The scheduler and the kernel read these numbers, not the names of your services.

```real
Where: A cluster with twelve teams. A platform team set the default request to 64 MiB so that "more fits on a node".
Problem: On a busy evening a node ran out of memory. The kernel killed the login service, which used 700 MiB and had requested 64, and it did not touch a report job that had requested 4 GiB.
Fix: Compare the request with real use for every service, once a month. Set the memory request equal to the limit for critical services. Give them a high priority class, so that eviction takes others first.
Problem: A sidecar for logs used more and more memory. The app container next to it was fine, but the Pod was evicted again and again.
Fix: Eviction looks at the whole Pod. Set a limit on the sidecar too, and look at `kubectl top pod --containers`, which shows each container separately.
```
@@lesson What Java, Python, Go, Node and C++ see inside a limit
A namespace hides processes and mounts. It does **not** hide how big the machine is. `/proc/meminfo`, `/proc/cpuinfo` and `free` show the host. I ran `free -m` in a group limited to 50 MB, and it proudly reported 7,759 MB in total.

A runtime that sizes itself by the machine is therefore wrong twice: it starts too many threads, and it plans too much heap. The fix is that the runtime reads the cgroup files itself. Some do, some do not.

## Measured: CPU count with a limit of 2 CPUs
The host has 12. The group has `cpu.max = 200000 100000`. In the last column, the process was also pinned to 3 CPUs with `taskset`.

| Program | With the quota of 2 | Quota of 2, pinned to 3 CPUs |
|---|---|---|
| `nproc` | 12 | 3 |
| Python 3.12 `os.cpu_count()` | 12 | 12 |
| Python `len(os.sched_getaffinity(0))` | 12 | 3 |
| C++ `std::thread::hardware_concurrency()` (GCC 13) | 12 | 12 |
| Go 1.27 `runtime.NumCPU()` | 12 | 3 |
| Go 1.27 `runtime.GOMAXPROCS(0)` | **2** | **2** |

**There are two kinds of CPU limit, and most functions know only one or neither.** A pinned set (affinity, cpuset) is visible through an old system call. A quota is visible only in the cgroup files.

## What the wrong number costs
A service has a pool of "2 x CPUs" threads and a limit of 2 CPUs. On a host with 64 CPUs, it starts 128 threads.

- If all are busy, the budget of 200 ms is gone after `200 / 64 = 3.1 ms` (only 64 can run at once). Then the service stands still for 97 ms.
- With a stack of 1 MB of address space each, plus the runtime's own data, the threads also cost memory.
- The same image was fine on your laptop with 8 CPUs. It gets **slower on bigger machines**.

## Language by language
| Runtime | Sees the CPU quota | Sees the memory limit |
|---|---|---|
| Java | Yes, since 10 and 8u191 (cgroup v1), and since 15, 11.0.16 and 8u372 for v2 | Yes, the same versions |
| Python | No. `os.process_cpu_count()` (3.13) knows affinity only | No |
| Go | Since 1.25, if `go.mod` says 1.25 or higher | No. You set `GOMEMLIMIT` |
| Node.js | `os.availableParallelism()` does since libuv 1.49, so from Node 22.12. `os.cpus().length` does not | Heap size: yes, for cgroup v2 since 20.3 |
| C, C++ | No | No. `malloc` succeeds, then the kernel kills |

## Java
The JVM calls this **container support**, and it is on by default on Linux. It reads `cpu.max` and `memory.max` at the start.

- **CPU**: `availableProcessors()` is the quota divided by the period, rounded up. The garbage collector, the JIT compiler and the common pool take their thread numbers from it. Older versions also used the CPU **request** (shares), which gave a Pod with a small request only one CPU. JDK 19 stopped that.
- **Heap**: the default maximum is **25%** of the container's memory (`MaxRAMPercentage=25`). In a container of 2 GB, that is a heap of 512 MB, and much of the rest may stay unused.

```java
public class Limits {
    public static void main(String[] args) {
        Runtime r = Runtime.getRuntime();
        System.out.println("processors " + r.availableProcessors());
        System.out.println("max heap   " + r.maxMemory() / (1024 * 1024) + " MB");
    }
}
```

I have no Java on the Linux side, so I used JDK 25 on Windows and told it the memory size with `-XX:MaxRAM`:

| Options | Max heap |
|---|---|
| `-XX:MaxRAM=512m` | 128 MB |
| `-XX:MaxRAM=512m -XX:MaxRAMPercentage=75` | 384 MB |

In a container you do not need `MaxRAM`. The JVM reads the limit. You choose only the percentage.

**Heap below the limit, and killed anyway.** The JVM uses much more than the heap:

| Part | A typical service in a 1 GB container |
|---|---|
| Heap at 75% | 768 MB |
| Metaspace (classes) | 100 MB |
| Code cache (JIT) | 50 MB |
| 60 thread stacks, partly used | 30 MB |
| Garbage collector's own data | 40 MB |
| Direct buffers (network libraries) | 64 MB |
| **Sum** | **1,052 MB, over the limit of 1,024** |

(An illustration with plausible sizes. Measure yours with `jcmd PID VM.native_memory`, which needs `-XX:NativeMemoryTracking=summary`.) The kernel counts pages and does not know what a heap is. So the process dies with 137, while the heap graph shows 60% use. There is no `OutOfMemoryError` and no heap dump, because the JVM never got the chance.

The two failures side by side. The first one is easy to produce. This program fills the heap:

```java
import java.util.ArrayList;
import java.util.List;

public class HeapEater {
    public static void main(String[] args) {
        List<byte[]> kept = new ArrayList<>();
        try {
            while (true) {
                kept.add(new byte[10 * 1024 * 1024]);
                System.out.print(kept.size() * 10 + " ");
            }
        } catch (OutOfMemoryError e) {
            int n = kept.size() * 10;
            kept.clear();
            System.out.println("\nheap full after " + n + " MB: " + e.getMessage());
        }
    }
}
```

```
$ java -Xmx100m HeapEater
10 20 30 40 50 60 70 80
heap full after 80 MB: Java heap space
```

The JVM noticed it, and the program could react. (JDK 25 on Windows.) For the second failure, run it on Linux with a heap that is allowed to be **larger** than the group:

```bash
systemd-run --user --scope -q -p MemoryMax=100M -p MemorySwapMax=0 java -Xmx400m HeapEater
```

I could not run this one, because there is no JVM on my Linux side. By the mechanism, you should see a few numbers, then `Killed` and exit code 137, exactly as with the C and Python programs. The `catch` block never runs.


| | Heap full | Container limit reached |
|---|---|---|
| Who notices | The JVM | The kernel |
| What you see | `java.lang.OutOfMemoryError: Java heap space`, a stack trace | Exit code 137, `OOMKilled`, silence |
| Fix | Find the leak, or a bigger heap | A **smaller** heap share, or a bigger container |

## Go
Go's garbage collector lets the heap grow to about **twice** the live data before it collects (`GOGC=100`). It knows nothing about the container's limit. I ran a program that keeps 20 MB and creates 2 GB of short-lived garbage, in a group with 40 MB:

```go
package main

import (
	"fmt"
	"runtime/debug"
)

var keep [][]byte
var sink []byte

func main() {
	for i := 0; i < 20; i++ { // 20 MB stay in use
		b := make([]byte, 1<<20)
		for j := range b {
			b[j] = 1
		}
		keep = append(keep, b)
	}
	for i := 0; i < 2000; i++ { // 2 GB of short-lived garbage
		sink = make([]byte, 1<<20)
		for j := 0; j < len(sink); j += 4096 {
			sink[j] = 1
		}
	}
	fmt.Println("finished, limit", debug.SetMemoryLimit(-1)>>20, "MiB")
}
```

| Environment | Three runs |
|---|---|
| Nothing set | Killed, killed, killed (137) |
| `GOMEMLIMIT=34MiB` | Finished, finished, finished |

The live data fits easily. Without the hint, the collector waited until about 40 MB, and the kernel was faster. The Go documentation advises a memory limit 5 to 10% below the container's. In Kubernetes, you can fill the variable from the limit with `resourceFieldRef`, but that gives the full limit, so set the lower number yourself.

For CPU, Go 1.25 made the default `GOMAXPROCS` follow the quota. It rounds up, never goes below 2 when the machine has at least 2 CPUs, and checks for changes while running. My test with a quota of 0.5 CPU gave 2. Older versions need the `automaxprocs` library or the environment variable. The CPU **request** is not used, because it is not a maximum.

## Python
- CPython runs one thread of Python code at a time, so the CPU count matters for **processes**: Gunicorn's popular formula `2 x CPUs + 1` gives 129 workers on a host with 64 CPUs, and each has its own copy of the app in memory. `ProcessPoolExecutor()` and `multiprocessing.Pool()` use the CPU count too.
- NumPy's math libraries start one thread per CPU they see. Set `OMP_NUM_THREADS` to the limit.
- Read the quota yourself:

```python
import math, os

def cpu_limit():
    """CPUs this process may use: the smaller of affinity and cgroup v2 quota."""
    n = len(os.sched_getaffinity(0))
    try:
        quota, period = open("/sys/fs/cgroup/cpu.max").read().split()
        if quota != "max":
            n = min(n, max(1, math.ceil(int(quota) / int(period))))
    except OSError:
        pass                     # cgroup v1, or not Linux
    return n
```

```cpp
#include <algorithm>
#include <cmath>
#include <fstream>
#include <sched.h>
#include <string>

// CPUs this process may use: the smaller of affinity and cgroup v2 quota
int cpu_limit() {
    cpu_set_t set;
    int n = sched_getaffinity(0, sizeof set, &set) == 0 ? CPU_COUNT(&set) : 1;
    std::ifstream f("/sys/fs/cgroup/cpu.max");
    std::string quota;
    double period = 0;
    if (f >> quota >> period && quota != "max" && period > 0)
        n = std::min(n, std::max(1, (int)std::ceil(std::stod(quota) / period)));
    return n;
}
```

This works in a container because its cgroup namespace makes its own group appear at `/sys/fs/cgroup`. On the host, you must add the path from `/proc/self/cgroup`.

## Node.js, C and C++
Node runs your JavaScript on one thread, so a limit far above 1 CPU helps only the collector, the crypto pool and worker threads. The size of its heap has a default that depends on memory. Set it yourself with `--max-old-space-size`, to about 75% of the limit, because buffers live outside this heap.

In C and C++, `malloc` almost never returns `NULL` in a container. The address space is free, and the kill comes later, at the write. Code that handles `bad_alloc` with care does not help here. Limit your own caches by reading `memory.max`.

## What it means for system design
Write the thread count, the heap share and the pool sizes **into the deployment**, next to the limit, and change them together. Automatic detection is a good default and a bad contract: it changes with the runtime version and the size of the node.

```real
Where: A bank moves a Java 8 service into containers. The JDK is an old build from before container support.
Problem: The container has 2 GB, the host 128 GB. The JVM plans a maximum heap of a quarter of the host's memory. The heap grows happily past 2 GB, and the kernel kills the service every few hours, without any Java error.
Fix: Update the JDK, since support came to version 8 with 8u191 and for cgroup v2 with 8u372. Until then, set `-Xmx` by hand. At startup, log the processors and the max heap that the JVM sees.
Problem: After the update, the service is killed again. The heap is set to 90% of the limit "to use what we pay for".
Fix: Start at 60 to 75% and measure the rest with native memory tracking. Alert on the container's working set, and not on the heap.
Story: The release notes of JDK 19 describe a fix for the opposite mistake: the JVM read the cgroup's CPU shares as if they were a limit, and could use fewer CPUs than were available. Since then it ignores the shares. | https://www.oracle.com/java/technologies/javase/19-relnote-issues.html
```
@@lesson Images from the inside: digests, manifests and a pull by hand
An **image** is not one file. It is a small set of files that point at each other by **hash**: some archives with files in them (**layers**), one JSON file with settings (**config**), and one JSON file that lists the others (**manifest**).

It solves a transport problem: ship the same bytes to 500 servers, send only what is new, and be able to prove that nothing was changed on the way.

## The four parts
| Part | Contains | Typical size |
|---|---|---|
| **Index** | A list of manifests, one for each CPU type | A few KB |
| **Manifest** | The hash of the config and the hash of each layer, in order | About 1 KB |
| **Config** | Environment, command, user, working folder, history, and the hashes of the unpacked layers | A few KB |
| **Layer** | A tar archive, compressed with gzip or zstd: files that this step added, changed or marked as deleted | KB to GB |

```graph
node Tag alpine:3.22 0 0
node Index 1 0 store
node Manifest amd64 2 0 store
node Manifest arm64 2 1 store
node Config 3 0 store
node Layer 1 3 1 store
Tag alpine:3.22 --> Index: can move
Index -> Manifest amd64: by digest
Index -> Manifest arm64
Manifest amd64 -> Config: by digest
Manifest amd64 -> Layer 1: by digest
```

## Content addressing
The name of each part is the SHA-256 hash of its bytes: `sha256:9db2934...`. This is called a **digest**. The idea is **content addressing**: the name says what is inside, not where it is. Four things follow:

- **The same content has the same name.** A layer used by 20 images is stored and sent once.
- **A changed byte gives another name.** So nobody can swap the content behind a digest.
- **You can check it.** The client hashes what it received and compares.
- **A digest at the top fixes everything below it.** The manifest contains the hashes of all layers. If the manifest's hash is right, all the rest must be right too.

A **tag** is the opposite. `alpine:3.22` is a label in the registry that somebody can move to another manifest tomorrow. `latest` is only the tag that is used if you write none. It has no special meaning and does not update by itself.

| | Tag | Digest |
|---|---|---|
| Example | `orders:1.4` | `orders@sha256:9db2...` |
| Can change | Yes, unless the registry forbids it | Never |
| Good for | People | Deployments, base images in serious builds |

## A pull, step by step, with curl
A registry is an HTTP server with a few paths. You can pull an image with `curl` alone. I did this with the official Alpine image. The output is real and shortened.

1. **Ask without rights.** The registry answers 401 and says where to get a token:

```
GET https://registry-1.docker.io/v2/library/alpine/manifests/3.22
HTTP/1.1 401 Unauthorized
www-authenticate: Bearer realm="https://auth.docker.io/token",
   service="registry.docker.io", scope="repository:library/alpine:pull"
```

2. **Get a token** from that address. For a public image, no password is needed.
3. **Ask for the tag again.** The answer is the index, with its digest in a header and the pull limit for unknown users:

```
HTTP/1.1 200 OK
Content-Type: application/vnd.oci.image.index.v1+json
docker-content-digest: sha256:49340b346798875b...
ratelimit-limit: 100;w=3600
ratelimit-remaining: 99;w=3600
```

4. **Choose the platform.** The index had 16 entries: one manifest for each CPU type, and for each of them an entry with the platform `unknown`, which holds the attestations (how it was built, what is inside).
5. **Get that manifest by digest:**

```
{ "schemaVersion": 2,
  "config": { "digest": "sha256:812e99317af7...", "size": 611 },
  "layers": [ { "mediaType": "application/vnd.oci.image.layer.v1.tar+gzip",
                "digest": "sha256:710f3da1112f...", "size": 3794375 } ] }
```

6. **Get the config and each layer** from `/v2/library/alpine/blobs/DIGEST`. The registry may redirect to a storage or CDN address. Docker fetches three layers at a time by default.
7. **Check and unpack.** I hashed the files that I had received:

```
$ sha256sum index.json man.json conf.json layer.tgz
49340b346798875b...  index.json      equal to the header
9db2934886712d87...  man.json        equal to the entry in the index
812e99317af7009f...  conf.json       equal to the manifest
710f3da1112f360b...  layer.tgz       equal to the manifest
$ gzip -dc layer.tgz | sha256sum
fdc5834cb53a4bde...                  equal to diff_ids in the config
```

The last line shows a detail that interviewers like. A layer has **two** hashes: the digest of the compressed file (for the transport) and the **diff ID** of the unpacked tar (for the content). Compressing the same files with another tool changes the first and not the second. The layer was 3.8 MB on the network and 8.6 MB unpacked. In a later lesson, my own runtime starts this very folder.

```seq
Client -> Registry: GET manifest 3.22
Registry --> Client: 401, get a token there
Client -> Auth server: token for alpine, pull
Auth server --> Client: token
Client -> Registry: GET manifest 3.22 + token
Registry --> Client: index
Client -> Registry: GET manifest of amd64, by digest
Client -> Registry: GET config and missing layers
note: Client checks every hash, then unpacks
```

## Hit and miss, for each layer
Before it asks for a layer, the client looks for the digest in its local store.

| Case | What happens | You see |
|---|---|---|
| Layer hit | Nothing is sent | `Already exists` |
| Layer miss | Download, check, unpack | `Pull complete` |
| Tag moved, layers mostly equal | New manifest, only the changed layers | One or two layers load |
| The hash does not match | The layer is thrown away and the pull fails | A digest error. Suspect a proxy or a broken disk |
| Registry down, image on the host | The container starts from the local copy | Unless you force a pull |

Worked example: a 400 MB image has a base of 80 MB, libraries of 300 MB and code of 20 MB. A deployment to 50 hosts that already have the previous version sends `50 x 20 MB = 1 GB`. If a careless Dockerfile puts code and libraries into one layer, the same deployment sends `50 x 320 MB = 16 GB`. That difference is often the whole deployment time.

**The pull policy** in Kubernetes decides when to ask. With a fixed tag, the default is `IfNotPresent`: a node that has the tag never looks again. If you move the tag `1.4` to a new image, half of your nodes run the old one. With `latest` or no tag, the default is `Always`. That asks the registry for the digest each time, but loads only missing layers.

## Build the parts by hand
This program makes two layers and a manifest. It shows what the digest covers, and why a deleted secret is still there.

```python
import gzip, hashlib, io, json, tarfile

def sha(data): return "sha256:" + hashlib.sha256(data).hexdigest()

def layer(files, mtime):
    """Pack {name: bytes} as an uncompressed tar with fixed metadata."""
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w") as tar:
        for name, data in sorted(files.items()):
            info = tarfile.TarInfo(name)
            info.size, info.mtime = len(data), mtime
            tar.addfile(info, io.BytesIO(data))
    return out.getvalue()

app = {"app/main.py": b"print('hi')\n"}
print("same files, same time ", sha(layer(app, 0))[:19], sha(layer(app, 0))[:19])
print("same files, new time  ", sha(layer(app, 1))[:19])

# COPY .env, then RUN rm .env: two layers, the second one is only a whiteout
l1 = layer({"app/.env": b"DB_PASSWORD=hunter2\n"}, 0)
l2 = layer({"app/.wh..env": b""}, 0)
view = {}
for data in (l1, l2):                       # what the merged view shows
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        for m in tar.getmembers():
            folder, _, base = m.name.rpartition("/")
            if base.startswith(".wh."): view.pop(f"{folder}/{base[4:]}", None)
            else: view[m.name] = tar.extractfile(m).read()
print("container sees        ", view)
with tarfile.open(fileobj=io.BytesIO(l1)) as tar:
    print("layer 1 still contains", tar.extractfile("app/.env").read())

# config and manifest name everything by hash
config = json.dumps({"architecture": "amd64", "os": "linux",
    "rootfs": {"type": "layers", "diff_ids": [sha(l1), sha(l2)]}}).encode()
blobs = [gzip.compress(x, mtime=0) for x in (l1, l2)]
manifest = json.dumps({"schemaVersion": 2,
    "config": {"digest": sha(config), "size": len(config)},
    "layers": [{"digest": sha(b), "size": len(b)} for b in blobs]}).encode()
print("image digest          ", sha(manifest)[:19])
```

```
same files, same time  sha256:c3a0998d3ef3 sha256:c3a0998d3ef3
same files, new time   sha256:02c4d3079c96
container sees         {}
layer 1 still contains b'DB_PASSWORD=hunter2\n'
image digest           sha256:cf1e02420225
```

- **Line 2**: only the time stamp changed, and the digest is another one. This is why two builds of the same source usually give different images.
- **Lines 3 and 4**: the container sees no `.env`. Anybody who can pull the image can read it from layer 1. A deletion in a later layer is only a marker, a **whiteout**.

## Multi-architecture
An index lets one name work on several CPU types. The client picks its own platform. If you build only on an Apple laptop (arm64) and push, there is only an arm64 manifest. An amd64 server then says `no matching manifest for linux/amd64`, or, if a single manifest without an index is used, starts it and fails with `exec format error`. Build for both with `docker buildx build --platform linux/amd64,linux/arm64`. One of the two is then emulated or cross-compiled, and emulation is slow.

## What it means for system design
Deploy by digest. Then "what runs in production?" has one exact answer, and a rollback is the previous digest. Put a registry (or a pull-through cache) near your servers, because it is part of your **scaling** path: when it is down or limits you, new servers cannot start.

```real
Where: A shop scales from 20 to 200 servers for a sale. Each new server pulls the same images from a public registry, all through one company address.
Problem: After the first servers, the pulls fail with `429 Too Many Requests`. The autoscaler starts more machines, and these fail too.
Fix: The limit counts by account or address. Copy the needed images into your own registry and pull from there. Put the large base layers into the machine image of the servers.
Problem: The team moved the tag `2.7` to a fixed build. Some copies had the bug and some did not, and nobody could say which.
Fix: Never move a released tag. Switch on "immutable tags" in the registry, and let the pipeline write the digest into the deployment.
```
@@lesson overlayfs: read, copy-up and whiteout
An image has read-only layers, but a container wants to write. And 100 containers from one image should not need 100 copies. **overlayfs** solves both. It is a Linux file system that puts folders on top of each other and shows them as one.

## Four folders
| Folder | Role | In a container |
|---|---|---|
| `lowerdir` | One or more read-only folders, the first one on top | The image layers |
| `upperdir` | One writable folder | The container's writable layer |
| `workdir` | A helper folder on the same disk as `upperdir`, for preparing changes | Not visible |
| `merged` | The result | `/` of the container |

```layers
merged | what the container sees as /
upperdir | writable, starts empty, deleted with the container
lowerdir 2 | image layer from COPY app
lowerdir 1 | image layer of the base system
```

## Build one without root
Since Linux 5.11 you can mount overlayfs in your own user namespace. The option `userxattr` tells it to store its marks where an ordinary user may write. Work on a Linux disk, not under `/mnt/c`.

```bash
mkdir -p l1 l2 up work m
echo "base v1" > l1/app.conf
echo "from base" > l1/old.txt
dd if=/dev/zero of=l1/big.db bs=1M count=100
echo "patched in layer 2" > l2/app.conf
echo "new file" > l2/new.txt
unshare -Urm        # a shell that is root in its own user and mount namespace
mount -t overlay overlay -o lowerdir=l2:l1,upperdir=up,workdir=work,userxattr m
ls m; cat m/app.conf
```

```
app.conf  big.db  new.txt  old.txt
patched in layer 2
```

Both layers have an `app.conf`. The upper one wins.

## The three operations
**Read.** The kernel looks for the name from top to bottom and stops at the first hit. After opening, reads go straight to the real file. Several containers that read the same file of the same layer share **one copy in the page cache**, because it is the same file on the disk. A C library used by 100 containers is in memory once.

**First write: copy-up.** The lower file must not change. So overlayfs copies the **whole file** into `upperdir`, and then the write goes to the copy. I added one byte to the 100 MB file:

```
one byte added to m/big.db      222 ms
a second byte                     3 ms
$ ls -l up
-rw-r--r-- 1 root root 104857602  big.db       100 MB for two bytes
$ ls -l l1
-rw-r--r-- 1 root root 104857600  big.db       not changed
```

Even `chmod` or `chown` on a file needs a copy-up. That is why `RUN chown -R app /app` as its own Dockerfile step doubles the size of the folder in the image.

**Delete: whiteout.** The lower file cannot be removed. So overlayfs writes a marker into `upperdir`: a character device with number 0, 0.

```
$ rm m/old.txt; ls -l up
c--------- 2 root root 0, 0  old.txt           the whiteout
$ ls l1/old.txt
l1/old.txt                                     still there, still using space
```

If a folder is deleted and created again, the new folder is marked **opaque**, so that the old content does not shine through. I looked at the mark: `user.overlay.opaque = y`. In image layers, the same facts are stored in another form, as files called `.wh.old.txt` and `.wh..wh..opq`.

```flow
open for reading > in upper? > in lower 2? > in lower 1? > not found
open for writing > in upper? write it > else copy the whole file up > write the copy
delete > remove the copy in upper > write a whiteout if a lower layer has the name
```

Try it. Press "Read a file" several times and watch which layer answers. Press "Change a file (copy-up)" and see the space of the writable layer grow by the whole file. Then "Delete a file (whiteout)", and "Start a second container": it sees the original files again. At the end, "Remove the container" shows what is lost.

```viz layers
```

## Two containers from one image
I mounted a second overlay with the same lower folders and a new upper folder. It showed the original `old.txt` and `app.conf`. Starting a container costs an empty folder and a mount, whatever the size of the image.

Disk use for 50 containers from an image of 500 MB, with 10 MB of changes each:

- Full copies: `50 x 510 = 25,500 MB`
- overlayfs: `500 + 50 x 10 = 1,000 MB`

`docker ps -s` shows both numbers: `size` is the writable layer, and `virtual` includes the shared image.

## Where it surprises
| Surprise | Mechanism | Do |
|---|---|---|
| The first write to a large file is slow | Copy-up of the whole file | Keep databases and logs in a volume |
| Deleting files makes the container bigger or changes nothing | A whiteout is added | Clean up in the same build step, or start again |
| A program opens a file for reading, then again for writing, and sees different content | Before Linux 4.19 the first handle kept pointing to the lower file. Today this remains only for files mapped into memory with `MAP_SHARED` | Open once, or update the kernel |
| On an old kernel, `tail -f` stops following after a write | The old handle shows the lower file | The same |
| The disk has space but "no space left on device" | No free **inodes**: many small files | `df -i` |
| Slow start with many layers | A lookup may go through all layers | Fewer layers. The `overlay2` driver supports up to 128 |

## Storage drivers and snapshotters
The part of Docker that prepares these folders is called a **storage driver**. In containerd, it is a **snapshotter**.

| Name | How | When |
|---|---|---|
| `overlay2`, or containerd's `overlayfs` snapshotter | As above, copies whole files | The default nearly everywhere |
| `fuse-overlayfs` | The same idea in a normal program | Rootless on old kernels |
| `btrfs`, `zfs` | Snapshots of the file system, copies blocks | Only if the host already uses it |
| `vfs` | A full copy for each layer | Tests, or where nothing else works. Large and slow |

Since Docker Engine 29.0, new installations use containerd's image store. An upgraded installation keeps its old driver. The new store supports several platforms and attestations, and it needs more disk: it keeps the **compressed** layers and the unpacked ones. It also uses its own data folder, so check the free space there, not only in `/var/lib/docker`.

**Lazy pulling** is the next idea. Snapshotters such as stargz mount an image before it is fully loaded and fetch files when they are read. This makes sense because most of an image is never read at start: a study of 57 images found that only 6.4% of the loaded data was read.

## What it means for system design
Treat the writable layer as scratch paper: small, slow for big files, and gone with the container. A container that you can delete at any time without losing anything is what makes scaling, updates and repair simple. You can even enforce it with a read-only root (`--read-only`) and a tmpfs for `/tmp`.

```real
Where: A team ships a test database as an image, with 20 GB of data files already inside, so that each developer gets data at once.
Problem: The first query that writes takes over a minute. Each new container does this again.
Fix: The data files are in a lower layer, and the first write to each one copies it up completely. Copy the data into a volume once, or take snapshots of the volume.
Problem: The image was 2.1 GB. Somebody added `RUN rm -rf /root/.cache /src` as the last step, and it was still 2.1 GB.
Fix: The deletion only added whiteouts. Remove the files in the same `RUN` in which they appear, or copy only the result into a second stage.
Story: Researchers measured how 57 containerized applications start. Loading the packages took 76% of the start time, but only 6.4% of that data was read. They built a storage driver that loads data only when it is needed. | https://www.usenix.org/conference/fast16/technical-sessions/presentation/harter
```
@@lesson Building images: the cache, secrets, small bases and good Dockerfiles
A **Dockerfile** is a list of steps. Each step that changes files makes a layer. The builder in Docker is **BuildKit**. Knowing how it decides "I have this already" is the difference between a build of 5 seconds and one of 5 minutes.

## What BuildKit does
1. The client sends the **build context**, the folder that you name, without the files listed in `.dockerignore`. BuildKit asks only for files that it needs.
2. The Dockerfile becomes a **graph**, not a list. Stages that do not depend on each other run in parallel. A stage that the result does not need is not built at all.
3. For each step, BuildKit computes a **cache key** and looks for a stored result.
4. On a hit, it uses the stored layer. On a miss, it starts a container, runs the step and stores the changed files as a new layer.

## Hit or miss: the exact rules
| Instruction | The key is made of | Not part of the key |
|---|---|---|
| `RUN` | The **text** of the command and the key of the step before | The result. A changed package on the internet is not noticed |
| `COPY`, `ADD` | The content and the metadata of the files (names, rights) | The modification time |
| `FROM` | The digest of the base image | |
| `ARG`, `ENV` | The value, for the steps after it that can use it | |
| `RUN --mount=type=secret` | That the secret is used | The **value** of the secret |

And the most important rule: **after the first miss, every later step in that stage is a miss too**, because its key contains the one before it.

```cells
Code changed, bad order: hit FROM, *miss COPY all, *miss install (3 min), *miss build
Code changed, good order: hit FROM, hit COPY requirements, hit install, *miss COPY src
```

So sort the steps by how often they change: base, system packages, dependency list, install, source code.

The rule for `RUN` has a famous trap. `RUN apt-get update` on its own line stays in the cache for months. Later, somebody adds a package to the next line, and `apt-get install` works with an old list and fails with 404. Write both in one step: `RUN apt-get update && apt-get install -y curl`.

On build servers that start empty, the cache is empty too. Store it in the registry with `--cache-to` and `--cache-from`, or you never get a hit.

## A Dockerfile for Python, line by line
```
# syntax=docker/dockerfile:1
FROM python:3.13-slim AS build
WORKDIR /app
RUN python -m venv /venv
COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    /venv/bin/pip install -r requirements.txt

FROM python:3.13-slim
RUN useradd --uid 10001 app
COPY --from=build /venv /venv
COPY src/ /app/
WORKDIR /app
USER 10001
ENV PATH=/venv/bin:$PATH PYTHONUNBUFFERED=1
CMD ["gunicorn", "--workers", "2", "--bind", "0.0.0.0:8000", "main:app"]
```

- **`slim`**: Debian without compilers. If a package must be compiled, install the compiler in the first stage only.
- **`venv`**: all libraries are in one folder that can be copied to the second stage.
- **`requirements.txt` first**: the slow install is cached until the list changes. The list should contain exact versions, or the same cache key can hide different content.
- **`--mount=type=cache`**: pip's download folder is kept between builds and never enters the image.
- **`USER 10001`**: a number, so that Kubernetes can check "not root". It cannot do that for a user name.
- **`PYTHONUNBUFFERED`**: otherwise the last log lines before a crash are lost in a buffer.
- **`--workers 2`**: written down, not calculated from the host's CPUs.
- **`CMD [...]`**: the exec form, so Gunicorn is PID 1 and gets SIGTERM.

## Java
```
FROM eclipse-temurin:25-jdk AS build
WORKDIR /src
COPY mvnw pom.xml ./
COPY .mvn .mvn
RUN ./mvnw -q dependency:go-offline
COPY src src
RUN ./mvnw -q package -DskipTests \
 && java -Djarmode=tools -jar target/app.jar extract --layers --destination out

FROM eclipse-temurin:25-jre
WORKDIR /app
COPY --from=build /src/out/dependencies/ ./
COPY --from=build /src/out/spring-boot-loader/ ./
COPY --from=build /src/out/snapshot-dependencies/ ./
COPY --from=build /src/out/application/ ./
USER 10001
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=70", "-jar", "app.jar"]
```

A Spring Boot jar of 60 MB contains 59 MB of libraries that did not change. As one file, it is a new layer of 60 MB in every release. `extract --layers` splits it, so that a normal release sends 1 MB. This example uses JDK 25 for the build and only the runtime (JRE) in the result.

## C++ and Go
```
FROM golang:1.27 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /server .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /server /server
ENTRYPOINT ["/server"]
```

`CGO_ENABLED=0` makes a **static** program that needs no C library, so the result can be almost empty. C++ normally needs its libraries at run time:

```
FROM debian:13 AS build
RUN apt-get update && apt-get install -y --no-install-recommends g++ cmake make
WORKDIR /src
COPY CMakeLists.txt ./
COPY src src
RUN cmake -B out -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_EXE_LINKER_FLAGS="-static-libstdc++ -static-libgcc" \
 && cmake --build out -j 4 && strip out/server

FROM debian:13-slim
COPY --from=build /src/out/server /usr/local/bin/server
USER 10001
ENTRYPOINT ["/usr/local/bin/server"]
```

- **`-static-libstdc++`**: the C++ library is put into the program, so the second stage does not have to install it. The C library, glibc, still comes from the base.
- **The same Debian version in both stages.** A program built with a newer glibc does not start on an older one: `version 'GLIBC_2.38' not found`. The other direction works.
- **`-j 4`**: a fixed number. Without a limit on jobs, a compiler run on a large host starts dozens of processes and is killed for its memory.
- **`strip`** removes the debug symbols. Keep a copy of the file from before, so that you can read crash reports.

(The Dockerfiles in this lesson were not built here, because there is no Docker on my machine.)

## Which base image?
| Base | Contains | Good | Bad |
|---|---|---|---|
| `debian`, `ubuntu` | glibc, shell, package manager | Everything works, easy to debug | More packages, so more reported holes |
| `*-slim` | The same with less | The best default for Python, Node, Java | |
| `alpine` | musl instead of glibc, BusyBox | 8.6 MB unpacked | The musl trap |
| `distroless` | Runtime and certificates. No shell | Little to attack | You cannot `exec` a shell. See the debugging lesson |
| `scratch` | Nothing | A static Go or C program | No certificates, no time zones, no `/tmp` |

**The musl trap.** A program built for glibc asks for a loader at `/lib64/ld-linux-x86-64.so.2`. Alpine has musl, with another loader. I compiled the same C program twice on Ubuntu, dynamic and static, and started both in the real Alpine file system, with my own runtime:

```
/bin/sh: hello-dyn: not found       exit 127, and the file IS there
hello                               the static one works
```

"Not found" speaks about the **loader**, not about your program. Other differences: musl gives a new thread 128 KB of stack, where glibc usually gives 8 MB, so deep recursion crashes. And before Alpine 3.18, its DNS client had no TCP, so large DNS answers failed. In Python, packages without a ready build for musl must be compiled, which makes the build slow and the image larger, not smaller.

## Secrets in a build
| Way | Where the secret ends | |
|---|---|---|
| `COPY .env` and later `rm` | In a layer, for everybody who can pull | Wrong |
| `ARG TOKEN`, `ENV TOKEN` | In the config or the history: `docker history` shows it | Wrong |
| `RUN --mount=type=secret,id=npm ...` | A file in memory, for this one step. In no layer | Right |

```
RUN --mount=type=secret,id=npm,target=/root/.npmrc npm ci
docker build --secret id=npm,src=$HOME/.npmrc .
```

Also write `.env`, `.git`, `node_modules` and keys into **`.dockerignore`**. It keeps them out of `COPY . .`, keeps the context small, and stops a changed log file from breaking the cache. If a secret was in a pushed image, **change the secret**. Deleting the image does not help, because copies exist.

## Make it small, in this order
1. Look first: `docker history IMAGE` lists the size of each layer, and tools such as `dive` show the files.
2. Multi-stage: compilers, headers, tests and sources stay behind. Mostly this is the largest win.
3. A smaller base.
4. Install and clean in **one** `RUN`: `apt-get install --no-install-recommends ... && rm -rf /var/lib/apt/lists/*`.
5. No `chown -R` as its own step. Use `COPY --chown=10001`.

## Can you trust an image?
- **Reproducible**: the same source gives the same digest. You need fixed base digests, fixed versions and fixed time stamps (`SOURCE_DATE_EPOCH`). You saw in the lesson before that a time stamp alone changes the hash.
- **SBOM**, software bill of materials: a list of all packages in the image. Build with `--sbom=true`. When the next Log4Shell comes, you search the lists instead of asking 40 teams.
- **Provenance**: a signed note on which source and which builder made it.
- **Scanning**: compares the package list with known holes. It finds old packages, not your own bugs. Scan stored images **again** every day, because the holes are found later than the build.
- **Signing** with a tool such as cosign: the cluster accepts only images that your pipeline signed.

## What it means for system design
An image is part of your recovery time. A new copy must be pulled before it can help, so image size and layer order set a lower limit for how fast you can scale and roll back.

```real
Where: A pipeline builds 60 services. Each build runs on a fresh machine and takes 9 minutes, and the images have between 1 and 2 GB.
Problem: Only one line of code changed, and the build installed all libraries again.
Fix: Copy the dependency list before the code, and keep the cache in the registry. With a hit on the install step, builds take one to two minutes.
Problem: A scan of an old image found a cloud key. A developer had passed it as a build argument for one download, two years ago.
Fix: Disable the key at once, then look at its use. Use secret mounts, and let the pipeline scan for keys before it pushes.
Story: In 2023, researchers published an analysis of 337,171 images from Docker Hub and from thousands of private registries. 8.5% of them contained secrets: they found 52,107 private keys and 3,158 API secrets. | https://arxiv.org/abs/2307.03958
```
@@lesson PID 1: signals, zombies and a clean stop
Your program is PID 1 in its container. On a normal machine, PID 1 is an init system written for that job. Your web server was not. Two duties are missing, and both cause real failures: reacting to signals, and collecting dead children.

## How a container is stopped
```timeline
unit s
docker stop: 0-1 SIGTERM to PID 1; 1-10 waits; 10-11! SIGKILL
Good app: 0-3 finishes open requests, exit 0
Deaf app: 0-10! goes on as if nothing happened
```

`docker stop` sends **SIGTERM** ("please end") to PID 1 only, waits 10 seconds, and then sends **SIGKILL**. Kubernetes does the same with 30 seconds. `docker kill` sends SIGKILL at once. `STOPSIGNAL` in the Dockerfile changes the first signal: nginx uses SIGQUIT for a graceful stop.

## Four experiments
I started small programs as PID 1 of a new PID namespace, sent SIGTERM from outside, and waited two seconds.

| PID 1 is | Result | Exit code |
|---|---|---|
| `python3 nosig.py`, no signal handler | **Ignored.** Still alive after 2 s, needed SIGKILL | 137 in Docker |
| `python3 sig.py`, with a handler | Ended at once (about 9 ms) | 0 |
| `sh -c 'python3 sig.py; true'` | **Ignored.** The shell got the signal and did not pass it on | 137 in Docker |
| `sh -c 'exec python3 sig.py'` | Ended at once (about 9 ms) | 0 |

And the same `nosig.py` as a normal process, not PID 1: it ended at once with code 143 (`128 + 15`). The program is identical. Only the number 1 is different.

The reason for row 1: a signal has a default action, and for SIGTERM it is "end the process". For PID 1 of a namespace, the kernel **skips default actions**. Only a signal for which the process has installed a handler arrives. You can check this for any running container: `SigCgt` in `/proc/PID/status` is a bit mask of handled signals. In my test it was `0000000000000000` without a handler and `0000000000004000` with one. That is bit 14, counted from 0, so signal 15: SIGTERM.

## Exec form and shell form
| You write | Docker starts | PID 1 |
|---|---|---|
| `CMD ["node", "server.js"]` (exec form) | `node server.js` | node |
| `CMD node server.js` (shell form) | `/bin/sh -c "node server.js"` | A shell |

With the shell form, some shells replace themselves if the command is simple, and others stay. Do not rely on it. Use the exec form.

You need a start script to prepare something? End it with **`exec`**, which replaces the shell by your program and keeps PID 1:

```bash
#!/bin/sh
set -e
./migrate --check
exec "$@"          # not just "$@"
```

`ENTRYPOINT` and `CMD` work together here. `ENTRYPOINT ["./start.sh"]` with `CMD ["node", "server.js"]` runs `./start.sh node server.js`, so `"$@"` is the command. Arguments after the image name in `docker run` replace `CMD` and not `ENTRYPOINT`.

## Zombies
When a process ends, the kernel keeps a small record with its exit code until the parent asks for it with `wait()`. In this state it is a **zombie**: no memory, no CPU, but still a PID. If the parent dies first, the child is given to PID 1. A normal init calls `wait()` all the time. Your app does not expect children that it never started.

My PID 1 was a Python program that starts shells, which leave a `sleep` behind:

```
    PID    PPID STAT COMMAND
      1       0 S+   python3
      3       1 Z+   sleep          Z = zombie, parent is PID 1
      5       1 Z+   sleep
      7       1 Z+   sleep
      8       1 R+   ps
```

Each health check or image conversion can leave one. A thousand zombies use no memory worth naming, but they count against `pids.max`. One day `fork` fails, and the container is dead for a reason that nobody sees in a CPU or memory graph.

## A tiny init
`docker run --init` puts a small program called **tini** in front of yours. It starts your app as its child, passes signals on, and collects all zombies. Here is the whole idea:

```c
/* init.c: start one child, pass signals on, reap everything */
#include <signal.h>
#include <stdio.h>
#include <sys/wait.h>
#include <unistd.h>
int main(int argc, char **argv) {
    sigset_t all, old;
    if (argc < 2) return 125;
    sigfillset(&all);
    sigprocmask(SIG_BLOCK, &all, &old);          /* collect signals with sigwait */
    pid_t app = fork();
    if (app == 0) {
        sigprocmask(SIG_SETMASK, &old, NULL);
        execvp(argv[1], argv + 1);
        perror(argv[1]);
        _exit(127);
    }
    for (;;) {
        int sig, st;
        sigwait(&all, &sig);
        if (sig != SIGCHLD) { kill(app, sig); continue; }
        for (pid_t p; (p = waitpid(-1, &st, WNOHANG)) > 0; )   /* reap all */
            if (p == app)
                return WIFSIGNALED(st) ? 128 + WTERMSIG(st) : WEXITSTATUS(st);
    }
}
```

With `./init python3 zomb.py`, the process list showed only init, python3 and ps: no zombies. With `./init python3 nosig.py`, SIGTERM ended the program in about 5 ms with code 143, although it has no handler, because it is **no longer PID 1**. One small program fixes both duties.

| Situation | Use |
|---|---|
| One process, handles SIGTERM | Nothing |
| The app does not handle SIGTERM, or starts other programs | `--init`, or tini in the image |
| Kubernetes Pod with the same need | tini in the image, or `shareProcessNamespace: true` |

An init makes the stop **quick**, not **clean**. For a clean stop, the app must do something itself.

## A graceful shutdown
1. Stop accepting new connections.
2. Finish the requests that are running, with a time limit below the platform's.
3. Give back what others would miss: commit offsets, return unfinished jobs to the queue, close database connections.
4. Exit with 0.

```python
import signal, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        time.sleep(0.5)                         # pretend to work
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"ok\n")

server = ThreadingHTTPServer(("0.0.0.0", 8080), Handler)
server.daemon_threads = False                   # wait for open requests

def stop(signum, frame):
    print("SIGTERM: no new requests", flush=True)
    # shutdown() waits for serve_forever, so it must run in another thread
    threading.Thread(target=server.shutdown).start()

signal.signal(signal.SIGTERM, stop)
print("ready", flush=True)
server.serve_forever()
server.server_close()                           # joins the request threads
print("all requests finished", flush=True)
```

```java
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class Server {
    public static void main(String[] args) throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress(8080), 0);
        ExecutorService pool = Executors.newFixedThreadPool(16);
        server.setExecutor(pool);
        server.createContext("/", exchange -> {
            byte[] body = "ok\n".getBytes();
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        // The JVM runs this thread on SIGTERM, before it exits
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            System.out.println("stopping");
            server.stop(20);          // no new connections, up to 20 s for open requests
            pool.shutdown();
            try {
                pool.awaitTermination(5, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            System.out.println("stopped");
        }));
        server.start();
        System.out.println("ready");
    }
}
```

```c
/* server.c: an accept loop that stops cleanly on SIGTERM */
#include <errno.h>
#include <netinet/in.h>
#include <signal.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

static volatile sig_atomic_t stopping;
static void on_term(int sig) { (void)sig; stopping = 1; }

int main(void) {
    struct sigaction sa;
    memset(&sa, 0, sizeof sa);
    sa.sa_handler = on_term;            /* no SA_RESTART: accept() must return */
    sigaction(SIGTERM, &sa, NULL);

    int s = socket(AF_INET, SOCK_STREAM, 0), one = 1;
    setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
    struct sockaddr_in a = { .sin_family = AF_INET, .sin_port = htons(8080) };
    if (bind(s, (struct sockaddr *)&a, sizeof a) || listen(s, 128)) {
        perror("listen");
        return 1;
    }
    puts("ready"); fflush(stdout);
    while (!stopping) {
        int c = accept(s, NULL, NULL);
        if (c < 0) { if (errno == EINTR) continue; perror("accept"); break; }
        char req[2048];
        const char *r = "HTTP/1.1 200 OK\r\nContent-Length: 3\r\n\r\nok\n";
        if (read(c, req, sizeof req) > 0 && write(c, r, strlen(r)) < 0)
            perror("write");
        close(c);
    }
    close(s);
    puts("closed"); fflush(stdout);
    return 0;
}
```

I tested the Python version with a request in progress: SIGTERM arrived in the middle of the 0.5 seconds, the client still got its 200, and the exit code was 0. The Java version was tested with `System.exit`, which runs the same hook.

- **Java** handles SIGTERM without your help: the JVM installs a handler and runs the shutdown hooks. The exit code is then 143, not 0, and this is normal.
- **C** has a small gap here: a signal between the test of `stopping` and `accept()` is noticed only at the next connection. Real servers use `signalfd` or `ppoll`.
- **Node.js** as PID 1 does not react to SIGTERM unless you add `process.on('SIGTERM', ...)`.

> The times must fit: what the app needs at most (here 20 + 5 seconds) must be shorter than the grace period (30 seconds). If the app wants 60 seconds and the platform gives 30, the platform wins with SIGKILL.

## What it means for system design
A stop is a normal event: every release, every scale-down, every node upgrade. A service that loses requests at each stop loses them several times a day. Design work so that a **SIGKILL** at any line is survivable (idempotent jobs, messages acknowledged after the work), and use SIGTERM only to make it cheap.

```real
Where: A video platform with worker containers that convert uploads. A conversion takes up to 8 minutes. The autoscaler removes workers in the evening.
Problem: Each scale-down kills running conversions after 30 seconds. The jobs start again on another worker, which is removed in the next step.
Fix: On SIGTERM, stop taking new jobs. Either raise the grace period above the longest job, or save the progress and put the job back in the queue at once.
Problem: Releases of one Node service always take 30 seconds for each copy, and the log has no line about stopping.
Fix: The image used `CMD npm start`, so npm and a shell stood between the signal and the app. Use `CMD ["node", "server.js"]` and add a SIGTERM handler. A stop now takes under a second.
```
@@lesson Container networking: veth, bridge, NAT and overlay, built by hand
A new network namespace is empty: one loopback interface, no address, no route. To connect it, the runtime builds a small network inside the host: virtual cables, a virtual switch, and address translation at the edge.

## The parts
| Part | What it is |
|---|---|
| **veth pair** | A virtual cable with two ends. What goes in at one end comes out at the other. Each end can live in another namespace |
| **Bridge** (`docker0`) | A virtual switch in the host's kernel. It learns which MAC address is behind which port |
| **Routes** | In the container: "everything else goes to the bridge's address" |
| **NAT rules** | iptables or nftables rules in the host that change addresses in packets |
| **conntrack** | The kernel's table of connections. It remembers each change, so that the reply can be changed back |

## Build it by hand, without root
In my own user namespace, I am root over my own network namespaces. The outer one plays the host. Two inner ones, A and B, play containers.

```bash
unshare -Urn bash                 # this shell plays "the host"
unshare -n sleep 600 & A=$!
unshare -n sleep 600 & B=$!
sleep 1                           # let both enter their namespaces
ip link add br0 type bridge
ip addr add 172.30.0.1/24 dev br0
ip link set br0 up
i=2
for P in $A $B; do
  ip link add veth$i type veth peer name eth0 netns $P    # one end in the container
  ip link set veth$i master br0 up                        # the other end in the switch
  nsenter -t $P -n ip addr add 172.30.0.$i/24 dev eth0
  nsenter -t $P -n ip link set eth0 up
  nsenter -t $P -n ip link set lo up
  nsenter -t $P -n ip route add default via 172.30.0.1
  i=$((i+1))
done
```

The result on the "host" and in A (shortened):

```
br0              UP    172.30.0.1/24
veth2@if2        UP    master br0
veth3@if2        UP    master br0
--- in A
lo               UNKNOWN   127.0.0.1/8
eth0@if3         UP        172.30.0.2/24
default via 172.30.0.1 dev eth0
```

`eth0@if3` tells you the other end: interface number 3 in the host's namespace. This is how you find the cable of a container on a real host. I started a web server in B and asked it from A:

```
from A: http://172.30.0.3/      hello from B
from A: ping 172.30.0.3         3 received, average 0.126 ms
from A: http://localhost/       Connection refused
```

The last line is the classic beginner's error, proven: `localhost` in A is A.

## A packet from container to container
1. A wants `172.30.0.3`. Its route says: same network, so directly on `eth0`.
2. A asks with ARP: who has this address? The bridge sends the question to all ports. B answers with its MAC address.
3. The packet goes into A's `eth0` and comes out at `veth2`, which is a port of the bridge.
4. The bridge looks up B's MAC address in its table and sends the packet out at `veth3`. It arrives at B's `eth0`.

No NAT is involved. B sees the real address of A.

```graph
node A eth0 172.30.0.2 0 0
node veth2 1 0
node Bridge br0 2 0.5
node veth3 1 1
node B eth0 172.30.0.3 0 1
A eth0 172.30.0.2 -> veth2: cable
veth2 -> Bridge br0
Bridge br0 -> veth3
veth3 -> B eth0 172.30.0.3: cable
```

## A packet out to the internet
Private addresses such as `172.17.0.2` mean nothing outside. So the host replaces the source address. This is **masquerading**, a kind of source NAT.

| Place | Source | Destination |
|---|---|---|
| In the container | 172.17.0.2:51000 | 203.0.113.9:443 |
| After `POSTROUTING` on the host | **192.168.1.10:51000** | 203.0.113.9:443 |
| The reply arrives | 203.0.113.9:443 | 192.168.1.10:51000 |
| conntrack restores it | 203.0.113.9:443 | **172.17.0.2:51000** |

If two containers use the same source port, the kernel picks another port for the second. For one destination, one host address can hold at most about 64,000 connections at a time. A busy crawler can reach that.

## A packet in: published ports
`docker run -p 8080:80` creates rules on the host:

```
iptables -t nat -A PREROUTING ... -j DOCKER
iptables -t nat -A DOCKER ! -i docker0 -p tcp --dport 8080 -j DNAT --to-destination 172.17.0.2:80
iptables -t nat -A POSTROUTING -s 172.17.0.0/16 ! -o docker0 -j MASQUERADE
```

(Simplified from the documented behaviour. Not run here: it needs root.) The path:

```flow
network card > PREROUTING: DNAT to 172.17.0.2:80 > routing > FORWARD: allowed? > docker0 > veth > eth0 in the container
```

- **DNAT** changes the destination before the routing decision. So the packet is **forwarded**, and never delivered to the host itself.
- This is why **ufw does not protect published ports**: its rules are on the INPUT path, and this packet takes the FORWARD path. Put your own rules into the `DOCKER-USER` chain (it does not exist with the nftables backend, which is experimental in Docker 29), or publish only on one address: `-p 127.0.0.1:5432:5432`. Without an address, Docker publishes on **all** interfaces.
- `docker-proxy` is a small normal program for cases that the rules do not cover, such as some connections from the host to itself.
- The server in the container normally sees the real client address. In Docker Desktop and rootless mode, it may see an internal one.
- A server that listens on `127.0.0.1` **inside** the container cannot be reached, although the port is published. It must listen on `0.0.0.0`.
- `EXPOSE` in a Dockerfile creates none of these rules. It is a note in the config.

## Names: the embedded DNS server
In a network that you created, `/etc/resolv.conf` in the container says `nameserver 127.0.0.11`. That is Docker's own DNS server. It answers names of containers and Compose services on the same network and passes everything else to the host's DNS servers. The **default** bridge does not have it: there, containers know each other only by address. So "two containers cannot find each other by name" is nearly always "they are on the default bridge, or on two different networks".

## The network modes
| Mode | How | When | Price |
|---|---|---|---|
| `bridge` | As above | One host. The default | NAT, a little CPU |
| `host` | No network namespace | Very many packets, or thousands of ports | No isolation, port conflicts |
| `none` | Only `lo` | Jobs that must not talk | |
| `container:NAME` | Joins another container's namespace | Sidecars, debugging. It is what a Pod does | Shared ports |
| `macvlan`, `ipvlan` | An own address in the real network | Old software that needs it | The network must allow it. The host cannot reach the container directly |
| `overlay` | A virtual network over several hosts | Clusters | Headers and CPU. See below |

## Over several hosts: VXLAN
Container networks on two hosts do not know each other. An **overlay** packs the whole Ethernet frame of the container into a UDP packet (port 4789 is the official one, Linux and Flannel use 8472 by default) between the hosts. The receiving host unpacks it. This is **VXLAN**.

```fields
Outer IP and UDP (host to host):3, VXLAN header:1, Inner Ethernet and IP:3, Data:6
```

The wrapping costs **50 bytes** per packet with IPv4: 14 for the inner Ethernet header, 8 VXLAN, 8 UDP, 20 outer IP. With a normal limit of 1500 bytes per packet (the **MTU**), 1450 are left. The kernel knows this. When I created a VXLAN interface on my bridge, it chose the number by itself:

```
vx0: <BROADCAST,MULTICAST> mtu 1450
```

Some Kubernetes networks avoid this and announce the Pod addresses to real routers (BGP), or use the addresses of the cloud network.

## The MTU trap
If one part of the path takes 1450 or 1400 bytes and the sender believes 1500, large packets disappear. Normally a router answers with an ICMP message "too big", and the sender adapts. Many firewalls block ICMP. I set one side of my cable to 1400 and sent pings that may not be split:

| Size with headers | Result |
|---|---|
| 1500 bytes | 100% loss, no error message |
| 1400 bytes | 0% loss |

The symptom in production is typical: **the connection opens, small answers work, and large ones hang.** `curl` stops after the TLS hello, `git clone` hangs. Test with `ping -M do -s 1472 HOST`, and set the network's MTU to the smallest on the path, for example with the network option `com.docker.network.driver.mtu`.

## conntrack: the table that can be full
Each connection through NAT needs an entry. The table has a limit (`nf_conntrack_max`). When it is full, new connections are dropped, and the kernel log says `nf_conntrack: table full, dropping packet`. Many short connections fill it, since closed ones stay for a while. Compare `/proc/sys/net/netfilter/nf_conntrack_count` with the maximum, and alert at 80%. Connection reuse (keep-alive, pools) lowers the number.

UDP has a special problem. A DNS client sends the A and the AAAA question at the same moment from the same port. Two CPUs create the entry at the same time, one loses, and its packet is dropped. The client waits 5 seconds, the usual default, and tries again. Kernel patches from 2018 and 2019 repair most of these clashes, so you see it mostly on old systems. If you see delays of **exactly 5 seconds**, think of DNS. The usual cure is a DNS cache on each node, reached without NAT.

## What it means for system design
On one host, the network cost of containers is small: my ping took about a tenth of a millisecond. The risks are in the shared tables of the host: ports, conntrack entries, addresses. Plan them like memory. And calls inside a Pod or host are cheap, but calls between zones are not, so the shape of the services matters more than the network mode.

```real
Where: A company moves its internal tools to one server with Docker. PostgreSQL runs in a container with `-p 5432:5432` so that the developers can reach it. The firewall ufw blocks everything except 22 and 443.
Problem: A security scan finds the database open to the internet.
Fix: Published ports go around ufw, because they are forwarded and not delivered to the host. Publish on `127.0.0.1` only, or do not publish at all and let the app reach `db:5432` on a private Docker network.
Problem: After a move to a VPN, file uploads from containers hang, but from the host they work.
Fix: The VPN allows 1420 bytes, and Docker's bridge used 1500. Set the MTU of the Docker networks to 1420 or less and create them again.
Story: In an issue opened in December 2017, users of Kubernetes reported that DNS lookups in Pods sometimes took 5 seconds longer, or a multiple of 5. A comment from January 2018 explains it as a DNS timeout: "some packet got dropped somewhere". | https://github.com/kubernetes/kubernetes/issues/56903
```
@@lesson Storage and logs: volumes, bind mounts, tmpfs and a full disk
The writable layer dies with the container. Everything that must live longer goes through a **mount**: a folder from somewhere else that appears in the container's file tree. The mount does not pass through overlayfs, so it is also as fast as the disk below it.

## Three kinds
| | Volume | Bind mount | tmpfs |
|---|---|---|---|
| Where the data is | A folder managed by Docker, `/var/lib/docker/volumes/NAME/_data` | Any path of the host that you name | Memory |
| Command | `-v pgdata:/var/lib/postgresql` | `-v /srv/conf:/etc/app:ro` | `--tmpfs /tmp:size=64m` |
| Lives until | You delete the volume | You delete the files | The container stops |
| First use, empty | **Filled** with the files that the image has at that path | Shows the host's folder, even if empty. The image's files are hidden | Empty |
| Good for | Databases, uploads | Configuration, source code while developing | Secrets, scratch files |
| Danger | Forgotten volumes fill the disk | Depends on the host's paths and owners. Can expose the host | Counts against the memory limit |

In the kernel, the first two are the same thing: `mount(source, target, NULL, MS_BIND)`. My own runtime later uses this call for `/dev/null`. Docker only adds names and care for volumes.

Two traps from the table:

- **Mounting over a folder hides it.** `-v ./app:/app` for development hides the `node_modules` that the build put into `/app`. The usual trick is a second, named volume at `/app/node_modules`.
- **A path that does not exist.** `-v /srv/confg:/etc/app` with a typing error creates an empty folder on the host, and the app starts with no configuration. `--mount type=bind,src=...` gives an error instead. Prefer it.

## Who owns the file? A number
Files store a user **number**. The names come from `/etc/passwd`, and the image has its own copy of that file. So the same file can show different names (an example, not real output):

```
host:       -rw-r----- 1 1000 1000  data.db     "asha"
container:  -rw-r----- 1 1000 1000  data.db     "node", or just 1000
```

An app that runs as UID 10001 cannot write there: `Permission denied`, although "root made it writable". Solutions, from best to worst:

1. Run the container with the owner's number: `--user 1000:1000`.
2. Let the image own the path before the volume is filled: `COPY --chown=10001` or `RUN install -d -o 10001 /data`.
3. In Kubernetes: `securityContext.fsGroup: 10001`. The files get this group at mount time.
4. `chmod 777`. It works, and every process may change the data.

With a user namespace, the number is translated too. Root inside writes files as UID 100000 or so on the host.

## A database in a container
Is it a good idea? The process does not run slower: the same kernel, and the volume is a normal folder. What matters is everything around it:

| Question | Bad | Good |
|---|---|---|
| Where is the data? | Writable layer: lost with the container, and copy-up on each file | A volume at the **right path** |
| How does it stop? | SIGKILL after 10 seconds, then a long recovery | `--stop-timeout 120` |
| Memory | The limit is equal to the buffer pool | Buffer pool plus connections plus space for the page cache |
| Two copies on one volume | Two servers write the same files: broken data | Exactly one writer. In Kubernetes, a StatefulSet, which gives each Pod a fixed name and its own storage |
| Backup | A copy of the folder while it runs | The database's own backup tool |

The path deserves attention. The official PostgreSQL image changed it: up to version 17, the volume belongs at `/var/lib/postgresql/data`. From version 18, it belongs at `/var/lib/postgresql`. If you mount the wrong one in version 17, the database runs perfectly in an unnamed volume, and the data seems to be gone after the container is created again. The image's documentation warns about this in capital letters.

> `docker compose down` keeps named volumes. `docker compose down -v` deletes them. One letter, one database.

## Test that your data survives
```bash
docker run -d --name t -e POSTGRES_PASSWORD=x -v pgtest:/var/lib/postgresql postgres:18
docker exec t psql -U postgres -c "create table proof(id int)"
docker rm -f t
docker run -d --name t -e POSTGRES_PASSWORD=x -v pgtest:/var/lib/postgresql postgres:18
docker exec t psql -U postgres -c "\d proof"
```

(Give the server a few seconds after each start. Not run here.) Do this once for every stateful container that you own. It takes two minutes.

## Logs: the pipe and the file
Your program writes to standard output. That is a pipe, or a terminal device, held by the shim. dockerd reads it, and a **log driver** stores it.

```graph
node Your app 0 0
node Pipe 64 KB 1 0 queue
node dockerd log driver 2 0
node JSON file on disk 3 0 store
Your app -> Pipe 64 KB: write()
Pipe 64 KB -> dockerd log driver: read
dockerd log driver -> JSON file on disk: append
```

**The default driver, `json-file`, never deletes anything.** The documentation says so: no rotation is performed by default. A service with 200 lines per second of 300 bytes each writes `200 x 300 x 86,400 = 5.2 GB` a day, and more with the JSON around each line. A disk of 100 GB is full in under three weeks.

```
{ "log-driver": "local",
  "log-opts": { "max-size": "20m", "max-file": "5" } }
```

This goes into `/etc/docker/daemon.json`. The `local` driver keeps five files of 20 MB per container by default and compresses old ones. The setting is valid only for containers created **after** the change. Existing ones keep their old setting until you create them again.

**Blocking.** In the normal mode, a slow log driver slows the app: the pipe is full, and `write()` waits. This is real with drivers that send logs over the network. `--log-opt mode=non-blocking` puts a buffer in between, 1 MB by default. When the buffer is full, lines are **lost**. You choose: a slow app or missing lines. For most services, missing lines are better.

In Kubernetes, containerd writes the files under `/var/log/pods`, and the kubelet rotates them (10 MB and 5 files by default).

## Where did the disk go?
(The Docker commands in this section are from the documentation, not run here.)

```bash
df -h; df -i                       # space, and number of files
docker system df -v                # images, containers, volumes, build cache
docker ps -s                       # writable layer of each container
du -xsh /var/lib/docker/* /var/lib/containerd/*
lsof +L1                           # deleted files that are still open
```

| Found | Clean with |
|---|---|
| Old images | `docker image prune -a --filter "until=240h"` |
| Build cache | `docker builder prune` |
| Stopped containers | `docker container prune` |
| A large writable layer | Find the writer with `docker diff NAME`. Move it to a volume or tmpfs |
| A large JSON log | `truncate -s 0 FILE`, then set the rotation |
| Volumes that nobody uses | `docker volume prune`, by default only unnamed ones, with `-a` also named ones. **Read the list first**: this is data |

The last command in the list above explains a mystery: `du` shows 20 GB and `df` shows 95 GB. A deleted file keeps its space while a process has it open. I deleted an open 30 MB file, and `/proc/PID/fd/0` still pointed to it, marked `(deleted)`. If you `rm` a log file that dockerd is writing, you free nothing until dockerd closes it. Use `truncate`.

## What it means for system design
Split your services into those that hold data and those that do not. The second kind is easy: any copy, anywhere, deleted at any time. For the first kind, the storage decides: a local disk ties the service to one machine, and a network disk can follow it but is slower. Many teams run the stateless part in containers and use a managed database. This is not a lack of courage. It buys backups and failover.

```real
Where: A startup runs its whole product with Compose on one server: web, API, PostgreSQL and a job runner.
Problem: At 3 am everything fails with "no space left on device". PostgreSQL stops too, since it cannot write its log.
Fix: One debug log of the job runner had 61 GB. Set rotation in `daemon.json` and create the containers again. Alert at 80% disk use, and keep the database's volume on its own disk, so that a log can never stop it.
Problem: An upgrade recreated the PostgreSQL container, and all customers were gone.
Fix: The volume was mounted one folder too high, so the data was in an unnamed volume. `docker volume ls` still showed it, so it could be saved. Test "remove and create again" before the first real customer.
```
@@lesson Security: what stands between a container and the host
One kernel serves the host and all containers. If a container process finds a hole in the kernel, or keeps a right that it should not have, it is on the host. So container security is a set of independent layers. Each one should hold when another fails.

```layers
User | not root, or root only in a user namespace
Capabilities | which parts of root's power are left
no-new-privileges | sudo and setuid programs give nothing
seccomp | which system calls are allowed at all
AppArmor or SELinux | which files and actions, by policy
Namespaces and cgroups | what is visible, and how much can be used
Kernel | everything above is only as good as this
```

## Capabilities: root in pieces
The kernel has about 40 separate rights. Docker gives a container 14 of them by default. I decoded the default mask on my machine:

```
$ capsh --decode=00000000a80425fb
cap_chown, cap_dac_override, cap_fowner, cap_fsetid, cap_kill, cap_setgid, cap_setuid,
cap_setpcap, cap_net_bind_service, cap_net_raw, cap_sys_chroot, cap_mknod,
cap_audit_write, cap_setfcap
```

What is **missing** is more interesting:

| Not given | It would allow |
|---|---|
| `CAP_SYS_ADMIN` | Mounts, namespaces and much more. Nearly the same as root |
| `CAP_NET_ADMIN` | Changing addresses, routes, firewall |
| `CAP_SYS_PTRACE` | Reading the memory of other users' processes |
| `CAP_SYS_MODULE` | Loading code into the kernel |
| `CAP_SYS_TIME` | Changing the clock for everybody |

Most web services need **none** of the 14. The good default is:

```bash
docker run --cap-drop ALL --security-opt no-new-privileges --read-only \
  --tmpfs /tmp --user 10001 --pids-limit 200 -m 512m app@sha256:...
```

A port below 1024 used to need `CAP_NET_BIND_SERVICE`. Docker sets a kernel option so that containers may use any port in their own network namespace. Listening on 8080 avoids the question.

## no_new_privs
A **setuid** program such as `sudo` runs with its owner's rights, whoever starts it. An attacker in your container looks for one. The flag `no_new_privs` switches this off for a process and all its children, for ever. I tried it:

```
$ setpriv --no-new-privs sudo -n true
sudo: The "no new privileges" flag is set, which prevents sudo from running as root.
```

## seccomp: a filter for system calls
Linux has over 300 system calls. A web server uses perhaps 70. Each one that is allowed is a door into the kernel. **seccomp** runs a small filter program before every system call of a process. The filter looks at the number (and simple arguments) and answers: allow, return an error, or kill.

Docker's default profile blocks around 44 calls, for example loading kernel modules, `reboot`, `mount`, and `unshare`. You can write a filter yourself. This one forbids `unshare` and allows the rest:

```c
/* deny one system call with a seccomp filter, then run a program */
#include <errno.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <stddef.h>
#include <stdio.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <unistd.h>
int main(int argc, char **argv) {
    struct sock_filter f[] = {
        BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, arch)),
        BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, AUDIT_ARCH_X86_64, 1, 0),
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
        BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr)),
        BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, SYS_unshare, 0, 1),
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | EPERM),
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
    };
    struct sock_fprog p = { sizeof f / sizeof *f, f };
    if (argc < 2) return 125;
    prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0);
    if (prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &p)) { perror("seccomp"); return 125; }
    execvp(argv[1], argv + 1);
    return 127;
}
```

```
$ ./sec grep Seccomp: /proc/self/status
Seccomp:        2                              2 = filter mode
$ ./sec unshare -U true
unshare: unshare failed: Operation not permitted
$ ./sec id -u
1000                                           everything else works
```

(A real filter must also handle the second number range of x86-64, called x32, and should be a list of **allowed** calls. This one is for understanding.) Kubernetes does not apply a profile unless you ask for it: `seccompProfile: { type: RuntimeDefault }`, or the kubelet option `seccompDefault`.

**AppArmor** (Ubuntu, Debian) and **SELinux** (Red Hat) check something else: *which file* or *which action*, by rules that even root cannot change. With SELinux, a file from a volume may be refused although all `rwx` rights are correct. Docker's `:z` or `:Z` at the end of `-v` sets the right label.

## Two settings that remove the walls
**`--privileged`** gives all capabilities and all devices, makes `/sys` and the cgroup files writable, and switches off seccomp, AppArmor and the SELinux label. The container can mount the host's disk and change anything on it. It is a way to run an administration tool, not a fix for "permission denied". Find the single capability or device that is missing.

**Mounting `/var/run/docker.sock`** into a container gives it the Docker API. Everybody who can use this API can start a new container with `-v /:/host` and is root on the host. The Docker documentation says that only trusted users should control the daemon, for this reason. It does not matter whether the mount is read-only, since the socket still accepts requests. The same is true for the `docker` group: its members are root. Use rootless builders for CI, or a proxy that allows only a few API calls.

## How containers were broken: two cases
Escapes fall into a few classes: a **configuration** that gives too much, a hole in the **kernel**, a mistake in the **runtime**, and a **mount** or open file that leads outside. Two well-known cases were in runc.

**CVE-2019-5736: the container overwrites runc.** During `docker exec`, or when a container starts, the runc program is for a moment a process in the container. `/proc/self/exe` is a link to the program file of a process. A malicious container could make runc start itself again, open that link and write to the host's runc file. The next container start ran the attacker's code as root on the host. The fix: runc works from a protected copy of itself. A user namespace was a protection, since root inside had no right to write a file of the host's root.

**CVE-2024-21626: a file left open.** runc up to 1.1.11 forgot to close a file handle to the host's `/sys/fs/cgroup` before starting the container. An image could set its working folder to `/proc/self/fd/7`, and the process then stood **in the host's file tree**. `pivot_root` had removed the paths, but not the open handle. Version 1.1.12 closes the handles and checks the working folder.

> I made the same mistake. The first version of my runtime left `/proc/PID/cgroup` of the host open as file number 3 in the container. I saw it with `ls -l /proc/self/fd`. An open file is a right that stays, whatever happens to the namespaces.

Both cases teach the same: **patch the runtime and the kernel**, run images that you trust, and do not be root.

## Stronger walls
| | What is between the app and the host kernel | Price |
|---|---|---|
| runc | Namespaces, seccomp | Almost none |
| **gVisor** (`runsc`) | A second kernel in Go, as a normal program, that answers most system calls itself | System calls and file access are slower, some are missing |
| **Kata Containers** | A small VM for each Pod, with its own kernel | Memory for a guest kernel, a slower start. Needs hardware virtualization |
| **Firecracker** | A minimal VM monitor for tiny VMs. Used by AWS Lambda | At most 5 MiB for the monitor, at most 125 ms to the guest's first process, by its specification |

For your own services, runc with the options above is normal. For code of strangers (CI for the public, plugins, AI-written code), use one of the other three.

## A checklist in the order of value
1. Not root, `no-new-privileges`, no `--privileged`, no Docker socket.
2. Drop all capabilities, add back single ones.
3. Limits for memory and pids.
4. Default seccomp profile, also in Kubernetes.
5. Read-only root file system.
6. Images from known sources, fixed by digest, scanned every day.
7. User namespaces: rootless mode, or `hostUsers: false`.
8. No secrets in environment variables if you can avoid it. Everybody with the same user or with `docker inspect` can read them: `/proc/PID/environ` showed me `DB_PASSWORD=hunter2`. A mounted file is better, and a short-lived token is best.

```real
Where: A company's CI server builds images for 30 teams. Each build container has the Docker socket mounted, because the scripts call `docker build`.
Problem: One team adds an open-source action that was taken over by an attacker. It starts a container with the host's root folder and reads the credentials of all 30 teams.
Fix: The socket made every build an administrator. Use rootless BuildKit, or a fresh VM for each build, and give each job only its own short-lived credentials.
Problem: A security review asks for containers without root, and after the change the app cannot write its cache.
Fix: Give the user a writable place: a tmpfs or volume with the right owner. Do not go back to root for one folder.
Story: In 2019, Unit 42 found Graboid, a worm that mined cryptocurrency and had spread to more than 2,000 Docker hosts. It came in through Docker daemons that were open to the internet without a login. | https://unit42.paloaltonetworks.com/graboid-first-ever-cryptojacking-worm-found-in-images-on-docker-hub/
```
@@lesson Build your own container in about 100 lines
You have seen each part alone. Now one small program puts them together. It takes a folder, limits and a command, and runs the command as a container: own process list, own root, own host name, own users, own network, and limits for memory, CPU and processes. It works **without root and without Docker**.

## What we need
- A Linux with cgroup v2, systemd, and user namespaces for ordinary users. WSL 2 with Ubuntu works. Some distributions, such as Ubuntu 24.04 outside WSL, restrict user namespaces with AppArmor, and `unshare -Ur` then fails.
- A folder that will be the root. The smallest one contains a static BusyBox, which is over 250 commands in one file:

```bash
mkdir -p rootfs/bin rootfs/proc rootfs/dev rootfs/tmp
cp /usr/bin/busybox rootfs/bin/
for c in sh ls ps hostname id cat sleep grep; do ln -s busybox rootfs/bin/$c; done
gcc -static -O0 -o rootfs/bin/eat eat.c              # from the memory lesson
gcc -static -O2 -pthread -o rootfs/bin/burn burn.c   # from the CPU lesson
```

- A cgroup that belongs to us. `systemd-run --user --scope -p Delegate=yes` creates one.

## The plan
```seq
Parent -> Kernel: make a cgroup, write the limits
Parent -> Kernel: clone(new namespaces)
note: the child exists, and waits at a pipe
Parent -> Kernel: write uid_map and gid_map of the child
Parent -> Kernel: put the child into the cgroup
Parent -> Child: one byte through the pipe: go on
Child -> Kernel: host name, mounts, pivot_root
Child -> Kernel: drop capabilities, no_new_privs, close files
Child -> Kernel: execve(command)
Kernel --> Parent: the child ended, with this status
```

The pipe is the important detail. The child must not run a single line of the user's program before its limits and its user mapping exist. If the parent dies early, `read` returns 0 and the child ends, instead of running without limits.

## The program
Read it from `main`. The Python version does the same with `os.unshare` (Python 3.12) and three calls into the C library.

```c
/* box.c: a tiny container runtime.  gcc -Wall -o box box.c
   use: box ROOTFS MEMORY CPU_MAX PIDS COMMAND [ARGS...]                      */
#define _GNU_SOURCE
#include <fcntl.h>
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mount.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>

#define TRY(x) do { if ((x) < 0) { perror(#x); exit(125); } } while (0)

static int ready[2];                       /* pipe: the parent says "go on" */

static void put(const char *path, const char *text) {
    int fd = open(path, O_WRONLY);
    if (fd < 0 || write(fd, text, strlen(text)) < 0) { perror(path); exit(125); }
    close(fd);
}

static void bind_file(const char *root, const char *dev) {   /* no mknod here */
    char to[512];
    snprintf(to, sizeof to, "%s%s", root, dev);
    TRY(close(open(to, O_CREAT | O_WRONLY, 0666)));
    TRY(mount(dev, to, NULL, MS_BIND, NULL));
}

static int child(void *arg) {
    char **argv = arg, *root = argv[1], c, path[512];
    close(ready[1]);
    if (read(ready[0], &c, 1) != 1) return 125;  /* wait for map and cgroup */

    TRY(unshare(CLONE_NEWCGROUP));         /* our cgroup now looks like "/" */
    TRY(sethostname("box", 3));

    TRY(mount(NULL, "/", NULL, MS_REC | MS_PRIVATE, NULL)); /* keep mounts here */
    TRY(mount(root, root, NULL, MS_BIND | MS_REC, NULL));   /* must be a mount */
    snprintf(path, sizeof path, "%s/proc", root);
    TRY(mount("proc", path, "proc", MS_NOSUID | MS_NODEV | MS_NOEXEC, NULL));
    bind_file(root, "/dev/null");
    bind_file(root, "/dev/urandom");
    TRY(chdir(root));
    TRY(syscall(SYS_pivot_root, ".", "."));  /* old root is now on top of new */
    TRY(umount2(".", MNT_DETACH));           /* take the old root away */
    TRY(chdir("/"));

    for (int cap = 0; prctl(PR_CAPBSET_READ, cap) >= 0; cap++)
        TRY(prctl(PR_CAPBSET_DROP, cap));    /* execve will gain nothing */
    TRY(prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0));

    TRY(close_range(3, ~0U, CLOSE_RANGE_CLOEXEC)); /* no open files of the host */

    char *env[] = { "PATH=/bin", "HOME=/", NULL };
    execvpe(argv[5], argv + 5, env);
    perror(argv[5]);
    return 127;
}

int main(int argc, char **argv) {
    if (argc < 6) { fprintf(stderr, "box ROOTFS MEM CPU PIDS CMD...\n"); return 125; }

    /* 1. cgroup: our own group is delegated to us by systemd-run */
    char line[256], cg[300], p[600], t[64];
    FILE *f = fopen("/proc/self/cgroup", "re");  /* e: close on exec */
    if (!f || !fgets(line, sizeof line, f)) return 125;
    line[strcspn(line, "\n")] = 0;
    snprintf(cg, sizeof cg, "/sys/fs/cgroup%s", line + 3);
    snprintf(p, sizeof p, "%s/runtime", cg);           TRY(mkdir(p, 0755));
    snprintf(p, sizeof p, "%s/runtime/cgroup.procs", cg); put(p, "0"); /* 0 = me */
    snprintf(p, sizeof p, "%s/cgroup.subtree_control", cg);
    put(p, "+memory +cpu +pids");
    snprintf(p, sizeof p, "%s/box", cg);               TRY(mkdir(p, 0755));
    snprintf(p, sizeof p, "%s/box/memory.max", cg);      put(p, argv[2]);
    snprintf(p, sizeof p, "%s/box/memory.swap.max", cg); put(p, "0");
    snprintf(p, sizeof p, "%s/box/cpu.max", cg);         put(p, argv[3]);
    snprintf(p, sizeof p, "%s/box/pids.max", cg);        put(p, argv[4]);

    /* 2. a new process in new namespaces */
    static char stack[1 << 20];
    TRY(pipe2(ready, O_CLOEXEC));          /* do not leak it into the app */
    int uid = getuid(), gid = getgid();
    pid_t pid = clone(child, stack + sizeof stack,
                      CLONE_NEWUSER | CLONE_NEWPID | CLONE_NEWNS | CLONE_NEWUTS |
                      CLONE_NEWIPC | CLONE_NEWNET | SIGCHLD, argv);
    TRY(pid);

    /* 3. root inside = us outside; then the limits; then "go on" */
    snprintf(p, sizeof p, "/proc/%d/setgroups", pid);    put(p, "deny");
    snprintf(p, sizeof p, "/proc/%d/uid_map", pid);
    snprintf(t, sizeof t, "0 %d 1", uid);                put(p, t);
    snprintf(p, sizeof p, "/proc/%d/gid_map", pid);
    snprintf(t, sizeof t, "0 %d 1", gid);                put(p, t);
    snprintf(p, sizeof p, "%s/box/cgroup.procs", cg);
    snprintf(t, sizeof t, "%d", pid);                    put(p, t);
    fprintf(stderr, "[box] host pid %d\n", pid);
    TRY(write(ready[1], "x", 1));

    /* 4. wait, and turn the result into an exit code as Docker does */
    int st;
    TRY(waitpid(pid, &st, 0));
    int code = WIFSIGNALED(st) ? 128 + WTERMSIG(st) : WEXITSTATUS(st);
    snprintf(p, sizeof p, "%s/box/memory.events", cg);
    if ((f = fopen(p, "r")))
        while (fgets(line, sizeof line, f))
            if (!strncmp(line, "oom_kill ", 9)) fprintf(stderr, "[box] %s", line);
    fprintf(stderr, "[box] exit code %d\n", code);
    snprintf(p, sizeof p, "%s/box", cg); rmdir(p);
    return code;
}
```

```python
"""box.py: the same tiny container runtime in Python 3.12 or newer."""
import ctypes, os, socket, sys

libc = ctypes.CDLL(None, use_errno=True)
MS_NOSUID, MS_NODEV, MS_NOEXEC = 2, 4, 8
MS_BIND, MS_REC, MS_PRIVATE = 4096, 16384, 1 << 18
MNT_DETACH, PIVOT_ROOT = 2, 155            # 155 is the number on x86-64
PR_CAPBSET_READ, PR_CAPBSET_DROP, PR_SET_NO_NEW_PRIVS = 23, 24, 38

def call(fn, *args):
    if fn(*args) < 0:
        e = ctypes.get_errno()
        raise OSError(e, os.strerror(e), str(args))

def put(path, text):
    with open(path, "w") as f:
        f.write(text)

def mount(src, dst, kind, flags):
    enc = lambda s: s.encode() if s else None
    call(libc.mount, enc(src), enc(dst), enc(kind), ctypes.c_ulong(flags), None)

def container(root, argv, go):
    if not os.read(go, 1):                           # wait for map and cgroup
        os._exit(125)                                # the parent died
    os.unshare(os.CLONE_NEWCGROUP)
    socket.sethostname("box")
    mount(None, "/", None, MS_REC | MS_PRIVATE)      # keep our mounts here
    mount(root, root, None, MS_BIND | MS_REC)        # new root must be a mount
    mount("proc", root + "/proc", "proc", MS_NOSUID | MS_NODEV | MS_NOEXEC)
    for dev in ("/dev/null", "/dev/urandom"):
        open(root + dev, "a").close()
        mount(dev, root + dev, None, MS_BIND)
    os.chdir(root)
    call(libc.syscall, PIVOT_ROOT, b".", b".")       # swap the roots
    call(libc.umount2, b".", MNT_DETACH)             # drop the old one
    os.chdir("/")
    cap = 0
    while libc.prctl(PR_CAPBSET_READ, cap, 0, 0, 0) >= 0:
        call(libc.prctl, PR_CAPBSET_DROP, cap, 0, 0, 0)
        cap += 1
    call(libc.prctl, PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)
    os.closerange(3, os.sysconf("SC_OPEN_MAX"))      # no open files of the host
    os.execvpe(argv[0], argv, {"PATH": "/bin", "HOME": "/"})

def main():
    root, mem, cpu, pids, *argv = sys.argv[1:]
    cg = "/sys/fs/cgroup" + open("/proc/self/cgroup").read().strip()[3:]
    os.mkdir(cg + "/runtime")                        # a group for ourselves
    put(cg + "/runtime/cgroup.procs", "0")
    put(cg + "/cgroup.subtree_control", "+memory +cpu +pids")
    os.mkdir(cg + "/box")                            # a group for the container
    for name, value in (("memory.max", mem), ("memory.swap.max", "0"),
                        ("cpu.max", cpu), ("pids.max", pids)):
        put(f"{cg}/box/{name}", value)

    uid, gid, me = os.getuid(), os.getgid(), os.getpid()
    go_r, go_w = os.pipe()
    ask_r, ask_w = os.pipe()
    helper = os.fork()
    if helper == 0:                                  # stays in the old user namespace
        os.read(ask_r, 1)
        put(f"/proc/{me}/setgroups", "deny")
        put(f"/proc/{me}/uid_map", f"0 {uid} 1")
        put(f"/proc/{me}/gid_map", f"0 {gid} 1")
        os._exit(0)
    os.unshare(os.CLONE_NEWUSER | os.CLONE_NEWPID | os.CLONE_NEWNS |
               os.CLONE_NEWUTS | os.CLONE_NEWIPC | os.CLONE_NEWNET)
    os.write(ask_w, b"x")
    os.waitpid(helper, 0)

    pid = os.fork()                                  # first child = PID 1 inside
    if pid == 0:
        os.close(go_w)                               # or read never sees the end
        try:
            container(root, argv, go_r)
        except OSError as e:
            print("box:", e, file=sys.stderr)
        os._exit(127)
    put(cg + "/box/cgroup.procs", str(pid))
    os.write(go_w, b"x")
    status = os.waitpid(pid, 0)[1]
    code = os.waitstatus_to_exitcode(status)
    code = 128 - code if code < 0 else code          # -9 becomes 137
    print("[box] exit code", code, file=sys.stderr)
    sys.exit(code)

main()
```

Two differences between the versions are worth a look:

- **C uses `clone`**, so the child is born in the new namespaces. **Python uses `unshare`** and then `fork`, because the process that calls `unshare` never enters the new PID namespace itself.
- After `unshare(CLONE_NEWUSER)`, the Python process has no rights in the old user namespace any more. So a helper process, started before, writes the mapping.

## Run it
```bash
gcc -Wall -O1 -o box box.c
R="systemd-run --user --scope -q -p Delegate=yes -p OOMPolicy=continue"
$R ./box $PWD/rootfs 50M "50000 100000" 20 sh
```

A small script inside printed this. The output is real (the list of mounts is left out), and it is the same for both versions:

```
host name: box   pid of this shell: 1   uid=0 gid=0 groups=65534,...
files in /: bin dev proc tmp
cgroup:    0::/
uid map:            0       1000          1
CapEff:  0000000000000000
CapBnd:  0000000000000000
NoNewPrivs:  1
PID   USER     COMMAND
    1 0        {look} /bin/sh /bin/look
   10 0        {ps} /bin/sh /bin/look
1: lo: <LOOPBACK> mtu 65536 qdisc noop qlen 1000
```

Every line is one lesson of this topic: UTS, PID and user namespace, `pivot_root`, cgroup namespace, dropped rights, an empty network.

## See each limit act
| Command in the box | Limit | Result |
|---|---|---|
| `eat 200` (allocates 200 MB) | 50 MB | `10 20 30 40`, then killed. `oom_kill 1`, exit code **137** |
| `burn 1 500` (500 ms of CPU work) | Half a CPU | 951 to 973 ms of real time. Alive, only slow |
| Six times `sleep 1 &` | 5 processes | `sh: can't fork: Resource temporarily unavailable` |
| `nosuch` | | Exit code 127 |

```timeline
unit ms
burn without a limit: 0-500 works
burn with half a CPU: 0-50 works; 50-100! waits; 100-150 works; 150-200! waits; 200-950 and so on
```

## See the same process from the host
While a `sleep 4` was running in the box with 100 MB, I looked from outside:

```
$ ps -o pid,ppid,user,cmd -p 640
    PID    PPID USER     CMD
    640     638 asha     sleep 4
$ grep NSpid /proc/640/status
NSpid:  640     1
$ cat /sys/fs/cgroup/user.slice/.../box/memory.max
104857600
$ ls /proc/640/root/
bin  dev  proc  tmp
```

An ordinary process of an ordinary user, with a number in a file. That is a container.

## Start a real image
In the images lesson, I fetched Alpine's only layer with `curl`. Unpacked, it is a root folder, so:

```bash
mkdir alpine && tar -xzf layer.tgz -C alpine
$R ./box $PWD/alpine 50M "50000 100000" 20 /bin/sh
```

It started, with `bin dev etc home lib ... var` in `/`. Pull, unpack, isolate, limit, run: this is the core of `docker run`, with nothing from Docker.

## Compared with runc
| Step | `box` | runc | Why the difference matters |
|---|---|---|---|
| Configuration | Four arguments | `config.json`, defined by the OCI | Any tool can create it |
| Root folder | The folder itself, writable | overlayfs with layers | Ours changes the "image" |
| User mapping | One number | A range. In rootless mode, the setuid tools `newuidmap` and `newgidmap` write it | With one number, `apt` and `su` fail inside, since they need other users |
| `/dev` | `null` and `urandom` | A tmpfs with about ten devices, a terminal, `/dev/shm` | Many programs expect them |
| `/proc`, `/sys` | `/proc` only | Both, with dangerous files hidden or read-only | `/proc/sys` could change the host, if root is real |
| Network | Only `lo`, down | Connected by Docker or a CNI plugin (the program that connects a Pod in Kubernetes) | See the networking lesson |
| Capabilities | All dropped | A list from the configuration | |
| seccomp, AppArmor, SELinux | None | Yes | Our box has a much larger way into the kernel |
| Start | At once | `create`, then `start` | The network can be connected between the two |
| Own program file | Not protected | Runs from a protected copy | CVE-2019-5736 |

## Mistakes that are easy to make
- **No `MS_PRIVATE`**: `pivot_root` returns `EINVAL` if the mount is shared, and mounts could reach the parent namespace.
- **Old root removed before `/proc` is mounted**: the kernel refuses a new `/proc` in a user namespace unless the process can already see a complete one.
- **An open file**: my first version passed a file of the host's `/proc` to the container. `O_CLOEXEC` and `close_range` fixed it.
- **A process in the middle**: the program must leave its own cgroup for a child group before it can switch on controllers. Otherwise: `Device or resource busy`.

## What it means for system design
When somebody says "containers are magic" or "containers are secure", you can now ask which of these steps they mean. And when a platform offers "sandboxes" for untrusted code, you know what to ask: Is there a second kernel? Who is root? Which system calls are open?

```real
Where: A company with a website for coding tasks runs programs that visitors write. The first version starts each program with a time limit in the web server's own container.
Problem: One visitor's program starts processes in a loop, and the site stops for everybody. Another reads the configuration file of the web server.
Fix: Start each program in its own sandbox with the steps of this lesson: own PID, mount and network namespace, an ordinary user outside, 100 MB, 20 tasks, half a CPU, read-only root. Tools such as bubblewrap or nsjail do exactly this.
Problem: A security review says that a hole in the kernel would still be enough to escape.
Fix: That is right. Run the sandbox inside a small VM or gVisor, throw it away after each run, and give the machine no credentials.
Story: runc itself had the open-file mistake: up to version 1.1.11, a handle to the host's cgroup folder stayed open in the new container, and an image could use it to reach the host's files (CVE-2024-21626). | https://github.com/opencontainers/runc/security/advisories/GHSA-xr7r-f8xq-vfvv
```
@@lesson Debugging containers, and ten production cases
A container is a process, so you debug it like one: the exit code, the kernel's counters, the network, the files. Only two things are different: you must look from the right namespace, and the image may have no tools.

## Read the exit code first
| Code | Meaning | First question |
|---|---|---|
| 0 | The main process ended normally | Should it end at all? A service with 0 often started something in the background and left |
| 1, 2 ... | The program's own error | `docker logs` |
| 125 | Docker could not start the container | The flag, the mount, the port |
| 126 | The command was found but cannot run | `chmod +x`? |
| 127 | The command was not found | `PATH`? A typing error? If a shell started it: glibc program on Alpine? |
| 134 | 128 + 6, SIGABRT | The program stopped itself: `abort()`, an assertion, a fatal JVM error |
| 137 | 128 + 9, SIGKILL | Memory limit? Or a stop that took too long? |
| 139 | 128 + 11, SIGSEGV | A crash in native code |
| 143 | 128 + 15, SIGTERM | Somebody stopped it. Normal |
| 255 | With `exec ...` in the log: runc found the file, but the kernel could not start it (1 in runc before 1.2) | `no such file or directory`: a missing loader, or a Windows line end after `#!/bin/sh`. `exec format error`: wrong CPU type |

Codes 126, 127, 134, 137, 139 and 143 were all reproduced on my machine with a shell and small C programs. They are not a Docker invention. 125 is Docker's. 255 is from the source code of runc, not run here.

## The commands, by question
(From the documentation, not run here.)

| Question | Command |
|---|---|
| Why did it stop? | `docker inspect -f '{{json .State}}' NAME` |
| What did it say? | `docker logs --tail 100 -t NAME`, `kubectl logs POD --previous` |
| What is it using now? | `docker stats --no-stream`, `kubectl top pod` |
| What happened on this host? | `docker events --since 1h` |
| Which processes, with host PIDs? | `docker top NAME` |
| Which files did it change? | `docker diff NAME` |
| Is it throttled or near its limits? | `cat /sys/fs/cgroup/cpu.stat /sys/fs/cgroup/memory.events` |
| What did the kernel do? | `journalctl -k --grep oom` on the host |

## The image has no shell
Distroless images have no `sh`, so `docker exec` has nothing to start. Bring your tools to the namespaces instead of putting tools into the image:

```bash
# a second container that shares the network and process list of the first
docker run -it --rm --network container:web --pid container:web nicolaka/netshoot

# the same in Kubernetes
kubectl debug -it web-7c9f --image=busybox --target=app

# from the host, with the host's own tools
PID=$(docker inspect -f '{{.State.Pid}}' web)
sudo nsenter -t $PID -n ss -tlnp        # its sockets
sudo ls /proc/$PID/root/etc             # its files
```

(Not run here.) With a shared PID namespace, you see the app's files in `/proc/1/root`.

## A container that dies at once
```flow
exit code > logs > inspect the command and mounts > start it with a shell instead: docker run -it --entrypoint sh IMAGE > run the command by hand
```

## Symptoms and where to look
(The Docker and Kubernetes rows come from the documentation and the mechanisms, not from a run here.)

| Symptom | Likely | Confirm |
|---|---|---|
| Exit 137, no error in the log | Memory limit | `OOMKilled: true` |
| Exit 137, 10 or 30 s after a stop | Signal ignored | PID 1 is a shell, or `SigCgt` has no SIGTERM bit (`4000`) |
| Slow, average CPU is low | Throttling | `nr_throttled` grows |
| `exec format error` | Wrong CPU type, or a script without `#!` | `docker image inspect -f '{{.Architecture}}'` |
| `no space left on device` | Logs, layers, or inodes | `df -h`, `df -i` |
| `can't fork`, `can't start new thread` | `pids.max` | `pids.events` |
| Connection refused from another container | Listens on 127.0.0.1, or the wrong name | `ss -tlnp` in its namespace |
| Connects, then hangs with large data | MTU | `ping -M do -s 1472` |
| Lookups take 5 s | A lost DNS packet | `time getent hosts NAME`, several times |

## Ten cases from production
Each of these is a pattern that you will meet. Learn the mechanism, and the fix follows from it.

**1. OOMKilled, but the heap is below its limit.**
- *Mechanism*: the kernel counts all pages: heap, thread stacks, metaspace, direct buffers, tmpfs.
- *Confirm*: `anon` in `memory.stat` is much larger than the heap in the app's own graph. For Java: `jcmd 1 VM.native_memory`.
- *Fix*: heap at 60 to 75% of the limit, a cap for direct memory and threads, or a larger container.

**2. Throttled at a low average CPU.**
- *Mechanism*: many threads use the budget of a 100 ms period in the first milliseconds, and all wait for the rest.
- *Confirm*: `nr_throttled / nr_periods` above about 5% while the CPU graph looks fine.
- *Fix*: as many busy threads as CPUs in the limit. Then a higher limit, or only a request.

**3. The disk is full.**
- *Mechanism*: `json-file` logs without rotation, old images, build cache, or files written into the container.
- *Confirm*: `docker system df`, `docker ps -s`, the size of `*-json.log`.
- *Fix*: rotation in `daemon.json`, a weekly prune with an age filter, data in volumes, an alert at 80%.

**4. Zombies pile up.**
- *Mechanism*: PID 1 does not call `wait()` for children that it adopted.
- *Confirm*: `ps -eo stat,ppid,comm` shows many `Z` with parent 1, and `pids.current` rises.
- *Fix*: `--init`, or stop starting a shell for each health check.

**5. DNS fails now and then.**
- *Mechanism*: a full conntrack table, the race of two UDP packets, too many search domains (with `ndots:5`, a name with fewer than 5 dots is first tried with every search domain added), or a DNS server with too little CPU.
- *Confirm*: delays of exactly 5 seconds, `conntrack -S` shows `insert_failed`, the DNS Pods are throttled.
- *Fix*: a DNS cache on each node, reuse of connections, full names with a dot at the end, more resources for DNS.

**6. "Works on my machine", and not on the server.**
- *Mechanism*: the image was built on an arm64 laptop, or the tag points to another image there.
- *Confirm*: compare `Architecture` and the digest on both sides.
- *Fix*: build in the pipeline, for the server's platform, and deploy by digest.

**7. Deployments are slow.**
- *Mechanism*: each node loads and unpacks a large layer that changes with every build.
- *Confirm*: the events show `Pulling` for a minute or more. `docker history` shows one huge layer with the code in it.
- *Fix*: dependencies before code, multi-stage, a registry in the same region.

**8. A secret is in the image.**
- *Mechanism*: layers are never changed. A later `rm` adds a whiteout.
- *Confirm*: `docker history --no-trunc`, or unpack each layer with `docker save` and search it.
- *Fix*: change the secret first. Then use secret mounts and `.dockerignore`, and scan in the pipeline.

**9. Data is gone after the container was created again.**
- *Mechanism*: it was in the writable layer or in an unnamed volume.
- *Confirm*: `docker inspect -f '{{json .Mounts}}'` shows no named volume at the data path.
- *Fix*: a named volume at the path that the image documents. If the old container still exists, `docker cp` saves the data. Look in `docker volume ls` too.

**10. SIGTERM is ignored.**
- *Mechanism*: PID 1 has no handler, or it is a shell that does not pass the signal on.
- *Confirm*: each stop takes exactly the grace period. `docker top` shows `sh -c` as the first process.
- *Fix*: the exec form, `exec` in scripts, a handler, or `--init`.

## One method for all of them
1. Which limit or wall could give this symptom?
2. Which kernel counter shows it? Read it before and after.
3. Change one thing. Read the counter again.

> In an interview, name the counter. "I would check whether it is throttled" is fine. "I would compare `nr_throttled` with `nr_periods` in `cpu.stat`" shows that you have done it.

```real
Where: A company runs 300 services on Kubernetes. Some requests take 100 ms longer, at random, and no service looks guilty.
Problem: Every team looked at its own dashboards. All averages were normal, and the traces showed only a gap between two services.
Fix: They measured with the simplest possible test, one packet and its answer, and moved the two ends closer together until only one machine was left. Then they asked the kernel what it did in the slow moment.
Problem: On that machine, a monitoring agent read the cgroup statistics of all containers, and each read kept a CPU in the kernel for too long.
Fix: Update the agent and the kernel. Also measure the cost of the monitoring itself: many agents read many files for each container.
Story: GitHub described such a case. Connections in its clusters randomly took over 100 ms longer, and the search led to cAdvisor reading a container's `memory.stat` file, a call that blocked network processing on the same CPU. | https://github.blog/engineering/infrastructure/debugging-network-stalls-on-kubernetes/
```
@@lesson System design with containers: sizing, density, sidecars and when not to use them
In a design interview, "I run it in containers" is not an answer yet. The answer is a number of copies, a size for each, a rule for what happens when one dies, and a reason why this is not a VM or a function.

## Size one service with numbers
A checkout API must take 2,000 requests per second at the peak. Measurements of one copy in a load test:

- Each request needs 4 ms of CPU and takes 50 ms, mostly waiting for the database.
- The process uses 180 MB when idle and 0.5 MB for each request in progress.

**Step 1, CPU.** `2,000 x 4 ms = 8,000 ms` of CPU per second, so 8 CPUs. For quiet tail latency, plan for about 60% use: `8 / 0.6 = 13.3`, so 14 CPUs.

**Step 2, copies.** With 1 CPU for each copy: 14 copies. In three zones, one zone may fail, so the other two must carry the load: `14 x 3 / 2 = 21` copies, 7 in each zone.

**Step 3, memory.** One copy serves `2,000 / 14 = 143` requests per second with one zone down. Little's law: `143 x 0.05 = 7.2` in progress. Memory: `180 + 7.2 x 0.5 = 184 MB`. But if the database gets slow and each request takes 2 s, there are `143 x 2 = 286` in progress and `180 + 143 = 323 MB`. So the limit is 512 MB, and at most 400 requests may be in progress: `180 + 200 = 380 MB`. **Size the memory for the bad day, and limit the concurrency so that the bad day has a maximum.**

**Step 4, nodes.** A node with 8 CPUs and 32 GB, minus about 0.5 CPU and 2 GB for the system: `7.5` CPUs and 30 GB. With requests of 1 CPU and 512 MB, 7 copies fit by CPU and 60 by memory. CPU is the limit. 21 copies need 3 nodes, one in each zone.

```bars
max 100
CPU used by requests on a node (7 of 7.5): 93 %
Memory used by requests (3.5 of 30 GB): 12 %
```

The memory is nearly unused. Choose a machine type with less memory, or put services that need memory on the same nodes. This is **bin packing**: the bill depends on the resource that is full first.

## Overcommit: how much is safe?
Requests decide the packing, limits decide the worst case.

| | Requests on the node | Limits on the node | At the peak |
|---|---|---|---|
| CPU | 100% | 300% is normal | Everybody gets their share. Slower, no kill |
| Memory | 100% | Near 100% | Over 100%, and all want it: the kernel or kubelet kills |

**CPU can be overcommitted. Memory should not be, or only for work that may die.**

## One process per container?
The rule is really: **one responsibility and one life**. nginx with its workers is fine: they belong together, and the master process looks after them. A web server and a cron daemon in one container are not:

- If cron dies, the container still looks healthy.
- Scaling the web part to 20 copies runs the jobs 20 times.
- A new version of one restarts both.
- The memory limit is shared, so the job can kill the web server.

## Sidecars
A **sidecar** is a second container in the same Pod: a proxy, a log shipper, a token refresher. It shares the network and the life, and has its own image and limits.

| Good reasons | Costs |
|---|---|
| The same function for services in many languages | CPU and memory in **every** copy: 21 copies with 100 MB each are 2.1 GB |
| Own release by another team | One more thing that must be ready, and must stop **after** the app |
| Own rights: only the sidecar has the key | One more hop: a request goes through two proxies |

The order of start and stop was a problem for years. Kubernetes has real sidecars now, stable since version 1.33: an init container with `restartPolicy: Always` starts before the app and stops after it.

If the function can be one program for each **node**, such as a log collector, that is cheaper: 3 copies instead of 21.

## Stateless, so that death is cheap
A copy may be removed at any second. So nothing that matters may be only in it.

| State | Move it to |
|---|---|
| Session | A signed cookie or Redis |
| Uploaded file | Object storage |
| Job in progress | A queue, with an acknowledgement after the work |
| Local cache | May stay. It is lost, and it fills again. Think about 21 empty caches after a release |

## Cold start: from "we need more" to "it helps"
```timeline
unit s
Metrics notice: 0-30 the average rises
New node (if none is free): 30-90! machine starts
Image pull: 90-115 800 MB over the network
Container start: 115-116 namespaces and cgroup
App start: 116-136! JVM, caches, connections
Ready: 136-150 takes traffic
```

(An example, not a measurement.) The part that belongs to the container is **the shortest of all**. In my test, it was under 50 ms. So work on the others: keep some free capacity, make images small or load them in advance, start the app faster, and scale on a signal that rises early, such as the queue length. A load that doubles in ten seconds cannot be met by scaling. It needs spare capacity, a queue, or refusing some work.

## Container, VM, or function?
| | Containers | VMs | Serverless functions |
|---|---|---|---|
| Good for | Many services, steady or changing load | Own kernel or system settings, strong isolation, old software | Rare or very irregular work |
| You pay for | Nodes, used or not | Machines | Each call |
| Start of a new copy | Seconds, with a node ready | Tens of seconds to minutes | Under a second to a few seconds |
| Your work | Cluster, images, limits | System updates | Almost none, but limits on time, size and local state |
| Bad for | Code of strangers, without extra walls | Many tiny services | Long jobs, steady high load, open connections |

A quick cost check for functions: 1 million calls a day, 200 ms each with 0.5 GB, are `1,000,000 x 0.2 x 0.5 = 100,000 GB-seconds` a day. That is the same as `100,000 / 86,400 = 1.16 GB` of memory running all the time. If one small server would do this at 30% use, the function is more expensive per unit and still may be cheaper for you, because nobody maintains the server. At 100 times the traffic, the servers win clearly.

**When not to use Kubernetes:** three services, one team, one server or two. Compose or a managed container service gives the same images and the same limits, with much less to learn and to break.

## Isolation as a design decision
| Who shares a kernel? | Use |
|---|---|
| Your own services | Containers, limits, no root |
| Teams with different secrets | Separate node pools, so an escape reaches only that team's nodes |
| Customers' code | gVisor, Kata or Firecracker, or one VM for each customer |

## Say it in one minute
"Each service is one stateless container. I size it from measured CPU per request, with 60% target use and one zone of spare. Memory request equals limit, and I cap the concurrency so that the memory has a maximum. The CPU gets a request, and a limit only where I need predictability. Images are fixed by digest and small, since the pull is a large part of a cold start. State is in the database, the cache and object storage. Code from strangers runs in microVMs, because containers share the kernel."

```real
Where: A ticket shop has quiet weeks and then a sale at 10:00 with forty times the traffic within one minute.
Problem: The autoscaler reacted at 10:01, new nodes came at 10:04, and the app was ready at 10:06. The sale was over at 10:05.
Fix: Scale by the calendar at 9:45, load the images on all nodes in advance, and put a waiting room in front that lets in as many users as the tested copies can serve.
Problem: The bill for the cluster was high although the average CPU use was 14%.
Fix: The requests were guessed, five times too high, so the nodes were "full" while idle. Set requests from a week of measurements, and use the free capacity at night for batch jobs with a low priority.
```
@@lesson Mock interview: containers
Answer aloud before you read. The interviewer takes one word from your answer and asks what is below it.

## Chain 1: what is a container?
**What is a container?**
An ordinary Linux process with a private view and a budget. Namespaces give the view: processes, mounts, network, users. Cgroups set the budget. The root folder comes from image layers.

**So can I see it on the host?**
Yes. It has two PIDs. `NSpid` in `/proc/PID/status` shows both. The host can signal it like any process.

**Create one for me without Docker.**
`unshare -Urpf --mount-proc bash`. The user namespace makes me root inside, so I may create the others. For the memory limit, I use `systemd-run --user --scope -p MemoryMax=50M`.

**Why do you need the f?**
A process never changes its own PID. The next child becomes PID 1, so `unshare` must fork.

**Is it as safe as a VM?**
No. All containers use the host's kernel, so one kernel hole reaches all of them. For strangers' code, I want a second kernel: gVisor or a small VM.

A weak answer: "A container is a lightweight VM." There is no guest kernel, and everything else follows from that.

## Chain 2: the memory limit
**Our Java service dies with 137. What is that?**
128 plus 9: SIGKILL. Usually the memory limit, but a slow stop gives the same code. I check `OOMKilled` first.

**It is true. But the heap graph shows only 60%.**
The kernel does not count the heap, it counts pages. Thread stacks, metaspace, direct buffers and tmpfs are outside the heap. I compare `anon` in `memory.stat` with the heap.

**What does the kernel do before it kills?**
It reclaims. It drops clean page cache, writes dirty pages, and swaps if that is allowed. Only when nothing can be freed does it kill. `memory.events` counts each time in `max`.

**So usage at 98% is a problem?**
Not by itself. It may be cache. I look at the working set, and whether `max` rises quickly.

**Can the app catch it and save its data?**
No. It is SIGKILL. The design must survive it: work is acknowledged after it is done. With `memory.high`, the kernel slows the group first, but then somebody must react to it.

A weak answer: "I double the memory," without knowing what uses it.

## Chain 3: slow at 30% CPU
**An API has slow requests, and the CPU graph shows 30% of the limit.**
I suspect throttling. The limit is a budget for each 100 ms. I compare `nr_throttled` with `nr_periods`.

**How can 30% be throttled?**
With threads. Limit 2 CPUs means 200 ms per period. With 40 busy threads on 40 CPUs, it is gone after 5 ms, and they wait for 95.

**What do you change?**
First the threads: as many as the limit. Then I ask whether a limit is needed here at all, or only a request.

**What goes wrong without limits?**
A neighbour can take the spare CPU, but not my share, because the request becomes a weight. The risk is that I get used to the spare CPU and notice it only when the node is full.

A weak answer: "Then we add more copies." Each copy has the same threads and the same gaps.

## Chain 4: the image
**Your image is 1.8 GB. Make it smaller.**
I look at `docker history` first. Usually it is compilers and caches. Multi-stage: build in the first stage, copy the result to a slim base.

**I added `RUN rm -rf /cache` at the end. Why did it not help?**
Layers are never changed. The deletion is a whiteout in a new layer. The files are still in the layer below. It must happen in the same `RUN`.

**A colleague did that with a password file. Is it fine?**
No. Everybody who can pull the image can read the lower layer. I change the password first and then the build, with a secret mount.

**Does the size matter in production?**
At the start of new copies on new nodes, yes. What matters is the changed layer, not the total: hosts load only the layers that they do not have.

A weak answer: "Use Alpine," and then the glibc library in the image fails with "not found".

## Chain 5: the network
**Two containers on one host. How does a packet get from one to the other?**
Out of `eth0`, which is one end of a virtual cable. The other end is a port of a bridge on the host. The bridge finds the MAC address and sends it into the other cable. No address is changed.

**And from the internet?**
A NAT rule on the host changes the destination from host port 8080 to the container's address, before routing. The connection table remembers it for the reply.

**I blocked 8080 in ufw. It still works. Why?**
The packet is forwarded, not delivered to the host. ufw's rules are on the other path. I publish on 127.0.0.1, or, with Docker's default iptables rules, use the `DOCKER-USER` chain.

**Small requests work, and large ones hang. Now what?**
MTU. An overlay or a VPN takes 50 bytes or more, and somebody blocks the ICMP message. I test with a ping that may not be split.

A weak answer: "I restart Docker."

## Chain 6: design it
**We want to run code that users upload. Design the sandbox.**
What code, how long, how many at once? Say Python, 10 seconds, 100 at the same time.

I put a queue in front and a pool of workers. Each run gets a fresh sandbox: no network, read-only root, an ordinary user, 256 MB, one CPU, 50 tasks, killed after 10 seconds.

**Is a normal container enough?**
Not for strangers. One kernel hole and they are on the host. I use Firecracker or gVisor, on machines without credentials, in their own network.

**Starting a VM for each run is slow.**
A microVM starts in about an eighth of a second. I can also keep some started and waiting, use each once, and throw it away.

**How many machines?**
100 runs with 256 MB and one CPU: 25.6 GB and 100 CPUs, if all calculate. So the CPU decides: about seven machines with 16 CPUs, and one more for failures. Then I measure, because most programs of beginners end quickly.

**A user mines cryptocurrency. What stops that?**
The time limit, the CPU limit, no network, and a limit of runs for each account.

A weak answer: "Docker is isolated, so I just run it."
@@quiz
? What is a container, from the kernel's point of view?
- A special object with its own scheduler
- A small virtual machine with a reduced kernel
+ An ordinary process with its own namespaces and a cgroup
- A chroot folder managed by dockerd
! The kernel has no container object. It has processes, and each has namespaces and a cgroup.
? You run an Ubuntu 24.04 image on a Debian host. Which kernel does the program use?
+ The host's kernel
- Ubuntu's kernel from the image
- A kernel chosen by containerd
- None, since system calls are emulated
! An image has only files. `uname -r` in the container prints the host's version.
? Which program is the parent of a container's main process after the start?
- runc
- dockerd
- The Docker CLI
+ The containerd shim
! runc ends after it has started the process. The shim stays, holds the output and collects the exit code.
? With live-restore on, dockerd is down for an hour. Why might a container freeze?
- Its namespaces expire
+ The pipe for its log output is full, so `write()` blocks
- The kernel pauses containers without a daemon
- Its IP address is taken away
! Nobody reads the pipe. Its buffer is 64 KB by default.
? Kubernetes removed its adapter for Docker. Why do images built with Docker still run?
- Kubernetes converts them when they are pulled
- containerd starts a hidden dockerd
+ The image format is an OCI standard that containerd reads too
- They do not, and must be rebuilt
! The build tool and the runtime are separated by the OCI image specification.
? A process is PID 1 in its namespace and PID 495 on the host. How many processes are there?
+ One, with a number in each namespace
- Two, a parent and a copy
- Two, connected by a pipe
- One, but the host number is only an alias of the shim
! `NSpid` in `/proc/495/status` lists both numbers.
? Why does `unshare -p` need `-f` to be useful?
- To make the files private
- To run in the foreground
- To force the mount of `/proc`
+ Because only the next child enters the new PID namespace
! A process never changes its own PID. The first child becomes PID 1.
? PID 1 of a container ends while three other processes still run in it. What happens?
- They are given to PID 1 of the host and go on
+ The kernel kills them with SIGKILL
- They become zombies for ever
- The shim starts PID 1 again and they continue
! The end of a namespace's init ends the namespace.
? In default Docker, a process runs as root in the container. Who is it on the host?
- `nobody`
- The user who typed `docker run`
+ Root, but with fewer capabilities
- UID 100000
! There is no user namespace by default. Rootless mode or `userns-remap` changes this.
? In a new user namespace, you are root with all capabilities. Why can you not read `/etc/shadow`?
- The file is encrypted
- seccomp blocks it
- `/etc` is not mounted there
+ The file belongs to the outer user namespace, where you are still an ordinary user
! A capability counts only for objects that your user namespace owns.
? What does `docker exec` do?
+ It starts a new process that joins the container's namespaces and cgroup
- It sends the command to PID 1, which starts it
- It opens an SSH connection
- It starts a second container from the same image
! The main call is `setns()`. PID 1 does not notice anything.
? A program calls `malloc(1 GB)` in a container limited to 50 MB and does not touch the memory. What happens?
- `malloc` returns NULL
- It is killed at once
+ Nothing. Memory is charged when a page is first written
- The container is slowed down
! The kernel only reserves addresses. The page fault at the first write is what counts.
? A container with a limit of 50 MB reads a file of 200 MB with `cat`. What happens?
- It is killed with 137
+ It works. Old page cache is dropped when the limit is reached
- It fails with "no space left on device"
- The file is read without the cache
! Clean cache can be freed. In the test, `max` in `memory.events` rose to 858, and nobody was killed.
? What does `memory.high` do?
- Kills the largest process at that value
- Reserves that amount for the group
- Sends SIGTERM to the group
+ Slows the group down and reclaims its memory, without killing
! The wall is `memory.max`. `memory.high` is a brake, and a group can get stuck there.
? With `docker run -m 512m` and no `--memory-swap`, on a host with swap, how much swap may be used?
- None
+ Another 512 MB
- 1 GB
- As much as the host has
! The default lets the container use as much swap as memory. So it may get slow instead of being killed.
? Eight threads each need 100 ms of CPU. The limit is 2 CPUs, and the host has 12. How long does it take, roughly?
- 100 ms
- 200 ms
+ 325 ms
- 800 ms
! 200 ms of budget is used in 25 ms per period. Three full periods and 25 ms make 325 ms. Measured: 330 ms.
? Which number proves CPU throttling?
+ `nr_throttled` compared with `nr_periods` in `cpu.stat`
- `load average` on the host
- `cpu.weight`
- The average CPU use in percent
! The average can be 20% while each request runs into the limit.
? The machine is idle. One container has `cpu.weight` 1 and no quota. How much CPU can it use?
- 1% of one CPU
- One CPU
- 1/100 of the machine
+ All of it
! A weight counts only when others compete. Only a quota is a hard limit.
? Python fails with `can't start new thread`. Memory is fine. What is a likely cause?
- `cpu.max`
+ `pids.max`, which counts threads too
- The mount namespace
- A full page cache
! `pids` limits tasks: processes and threads.
? A Pod has request = limit for memory and only a request for CPU. Which QoS class is it?
- Guaranteed
- BestEffort
+ Burstable
- Reserved
! Guaranteed needs request = limit for both CPU and memory, in every container.
? What is the job of the pause container in a Pod?
- It delays the start until the image is loaded
- It collects the logs
- It enforces the limits
+ It holds the shared namespaces, so the Pod keeps its IP when an app restarts
! The app containers join its network, IPC and UTS namespaces.
? Go 1.27, `go.mod` says 1.25, limit 2 CPUs, host with 12. What is the default `GOMAXPROCS`?
+ 2
- 12
- 1
- 24
! Since Go 1.25 the default follows the cgroup quota.
? What is the default maximum heap of a modern JVM in a container with 2 GB?
- 2 GB
- 1.5 GB
+ About 512 MB
- A quarter of the host's memory
! `MaxRAMPercentage` is 25 by default, and the JVM reads the container's limit.
? Two builds from the same source give different image digests. What is the most common reason?
- SHA-256 uses a random start value
+ Time stamps in the layers and the config
- The registry adds its name
- Layers are stored in a random order
! The digest covers every byte of the tar file, including the times.
? A deployment uses `app@sha256:...`. Somebody pushes a new image with the same tag. What runs?
- The new image after the next restart
- A mix, depending on the node
- Nothing, the pull fails
+ Still the old image
! A digest names the content. Tags can move, digests cannot.
? A container appends one byte to a 1 GB file from the image. What does overlayfs do?
- Writes one byte into the image layer
- Copies one 4 KB block up
+ Copies the whole file into the writable layer, then writes
- Refuses, because the layer is read-only
! Copy-up works on whole files. In the test, one byte to a 100 MB file took 222 ms.
? What is a whiteout?
+ A marker in the upper layer that hides a file of a lower layer
- A layer that was removed from the registry
- An empty image
- A file overwritten with zeros
! The file below still exists and still takes space.
? In a Dockerfile, what decides whether `RUN apt-get update` is a cache hit?
- Whether the package lists on the internet changed
- The age of the layer
- The modification time of `/var/lib/apt`
+ The text of the command and the step before it
! The builder does not look at the outside world. So write update and install in one `RUN`.
? A program works on Ubuntu. On Alpine, the shell says "not found", but the file is there. Why?
- The file lost its execute right
+ It needs glibc's loader, which Alpine does not have
- Alpine has another CPU type
- The program is too old
! The missing file is the loader named in the program. A static build works.
? `CMD npm start` and SIGTERM: why does the stop take the full waiting time?
- npm saves its cache first
- Docker sends SIGTERM only to child processes
+ A shell or npm is PID 1 and does not pass the signal to the app
- SIGTERM is blocked by seccomp
! Use the exec form with the real program, and handle SIGTERM in it.
? Which problem does `docker run --init` solve completely?
+ Zombies are collected, and signals reach the app
- Requests are finished before the stop
- The memory limit is respected
- The container starts again after a crash
! The app still has to finish its own requests. tini only passes the signal on.
? A web server in a container listens on 127.0.0.1:8080 and is published with `-p 8080:8080`. What happens?
- It works
- It works only from the host
- Docker changes the address to 0.0.0.0
+ Connections fail, because the server listens only on the container's own loopback
! The packet arrives at `eth0` of the container. The server must listen on 0.0.0.0.
? Why does a ufw rule not block a published Docker port?
- ufw works only with IPv6
+ The packet is forwarded after DNAT, and does not take the INPUT path
- Docker stops ufw at start
- ufw rules are read only at boot
! Publish on 127.0.0.1, or put rules into the DOCKER-USER chain.
? How many bytes does VXLAN over IPv4 add to each packet?
- 8
- 20
+ 50
- 500
! 14 inner Ethernet, 8 VXLAN, 8 UDP, 20 IP. So the inner MTU is 1450.
? What does `docker run -v data:/app` show in `/app` when the volume `data` is new and the image has files there?
+ The image's files, which are copied into the volume first
- An empty folder
- An error
- The image's files, but read-only
! An empty volume is filled from the image. A bind mount instead hides the image's files.
? Why is mounting `/var/run/docker.sock` into a container dangerous?
- It makes the socket slow
- It stops live-restore
- Only one container can use it at a time
+ Whoever uses it can start a container with the host's root folder
! Access to the Docker API is the same as root on the host.
? What was the core of CVE-2024-21626 in runc?
- A weak hash for layers
+ An open file handle to a host folder leaked into the container
- A missing check of the image signature
- A bug in the bridge driver
! `pivot_root` removes paths, not handles that are already open.
? Exit code 139 means:
- The memory limit was reached
- The program was stopped by SIGTERM
+ A segmentation fault: 128 + 11
- The command was not found
! 137 is SIGKILL, 143 is SIGTERM, 127 is "not found".
? `df` shows a full disk, but `du` finds only a fifth of it. A big log was deleted yesterday. What is the reason?
+ A process still has the deleted file open
- `du` does not count log files
- The log was moved to swap
- overlayfs hides its size
! The space is freed when the last handle is closed. Use `truncate` for logs that are in use.
? You need to run code that strangers upload. Which choice adds a second kernel between it and the host?
- A read-only root file system
- A user namespace
- Dropping all capabilities
+ gVisor or a Firecracker microVM
! The other three are useful, but the code still talks to the host's kernel.
@@qa
? {0-1*} How does a container differ from a virtual machine, below the surface?
! A VM has virtual hardware and runs its own kernel. A container is a process on the host's kernel. Its system calls go straight to that kernel.

From this follow the differences: a container starts in the time of a process, uses memory only for the app, and can be packed tightly. But all containers share one kernel, so the isolation is weaker, and a Linux container needs a Linux kernel. That is why Docker Desktop runs a Linux VM on Windows and macOS.
? {0-1*} What is the difference between an image and a container?
! An image is a set of read-only files: layers, a config, and a manifest that lists them by hash. A container is a running process whose root folder is made of those layers plus one writable layer.

Many containers can use one image without copying it. If I remove the container, the writable layer is gone and the image stays.
? {0-1*} What is the difference between CMD and ENTRYPOINT?
! `ENTRYPOINT` is the program, `CMD` gives the default arguments. Docker joins the two lists. Arguments after the image name replace `CMD`. To replace the entry point, I need `--entrypoint`.

I use the list form for both. With the text form, a shell becomes PID 1 and may not pass SIGTERM to my app.
? {0-1*} COPY or ADD?
! `COPY`, because it only copies. `ADD` also unpacks local archives and can load from a URL, which surprises the reader. I use `ADD` only when I want exactly that.
? {0-1*} What is the difference between EXPOSE and publishing a port with -p?
! `EXPOSE` is a note in the image config. It opens nothing. `-p 8080:80` creates NAT rules on the host, so that connections to host port 8080 reach port 80 of the container.

Containers on the same Docker network can reach each other's ports without either of them.
? {0-1*} Volume or bind mount?
! Both are bind mounts in the kernel. A volume is a folder that Docker manages, does not depend on the host's paths, and is filled from the image at first use. I use it for data. A bind mount shows a path that I choose, so it is good for configuration and for source code in development.

For data that may not touch the disk, I use tmpfs, and remember that it counts as memory.
? {0-1} What happens to data written inside a container when it is removed?
! It is lost, because it is in the writable layer, which belongs to this container. Data must go into a volume or an outside system. Stopping and starting the same container keeps it. Only removing deletes it.
? {0-1*} How do the Docker client and the daemon work together?
! The client is a small program that sends HTTP requests over a Unix socket. The daemon does the work, with containerd and runc below it. So the client can be on another machine, and closing the client does not stop a container.

It also means that access to the socket is the same as root on the host.
? {0-1} Which namespaces are there, in one line each?
! PID: process numbers. Mount: the file tree. Network: interfaces, routes, ports. UTS: host name. IPC: shared memory. User: user IDs and capabilities. Cgroup: the visible path of the limits. Time: boot and monotonic clocks.

Docker uses the first five and the cgroup one by default. User is optional, and time is not used.
? {0-1} What does exit code 137 tell you, and what does it not tell you?
! It tells me that SIGKILL ended the process: 128 + 9. It does not tell me who sent it. It may be the OOM killer, or `docker stop` after its waiting time. I check `OOMKilled` in `docker inspect`, or `oom_kill` in `memory.events`.
? {0-1} Why does localhost not work between containers?
! Each container has its own network namespace with its own loopback interface. `localhost` in A is A. I put both on one Docker network and use the container or service name. In a Pod, containers share the namespace, so there `localhost` does work.
? {0-1} What does the latest tag mean?
! Nothing special. It is the name that is used if you write no tag. It is not updated by itself, and it can point to different images on different days. In production I use a fixed version, or better the digest.
? {0-1*} How do you make a container restart by itself?
! With a restart policy: `on-failure` restarts after an error, `always` restarts always, and `unless-stopped` does too, but not after I stopped it. Docker waits longer between the tries. In Kubernetes, the kubelet does it, and repeated failures show as `CrashLoopBackOff`.

A restart hides a problem, so I also count restarts and alert on them.
? {1-2} What happens when you type docker run?
! The client sends "create" and "start" to dockerd. If the image is missing, its manifest and missing layers are pulled. containerd prepares the root folder with overlayfs and starts a shim, which calls runc.

runc creates the cgroup and the namespaces, mounts the root, writes the limits and calls `pivot_root`, loads the seccomp filter, drops capabilities, and finally calls `execve` with my program. Then runc is gone, and the shim is the parent.
? {1-2} How would you limit a process to 100 MB without Docker?
! `systemd-run --user --scope -p MemoryMax=100M -p MemorySwapMax=0 ./app`. This makes a cgroup and writes 104857600 into `memory.max`. By hand: `mkdir` a group, write the number, and write the PID into `cgroup.procs`.

It is the same file that `docker run -m 100m` writes.
? {1-2} What happens when a container reaches its memory limit?
! The next page fault cannot be charged. The kernel first reclaims: it drops clean page cache, writes dirty pages, and swaps if it may. If that is not enough, the OOM killer picks a process in this cgroup and sends SIGKILL.

The app gets no message. Other containers are not touched. Kubernetes sets `memory.oom.group` with cgroup v2, so all processes of the container die together.
? {1-2} What happens when a container reaches its CPU limit?
! It is throttled. The limit is a budget for each period, normally 100 ms. When the budget is used, all threads of the group stop until the next period. Nothing is killed.

It shows as latency, not as an error. I check `nr_throttled` in `cpu.stat`.
? {1-2} What is the difference between CPU shares and a CPU quota?
! Shares, or the weight in cgroup v2, decide how CPU is divided when several groups want it. On an idle machine they limit nothing. A quota is a hard maximum in every period, also on an idle machine.

In Kubernetes, the request becomes the weight, and the limit becomes the quota.
? {1-2*} How do image layers and the build cache work together?
! Each step gets a key from its text and the step before it. For `COPY`, the content of the files counts too. If the key is known, the stored layer is used. After the first miss, all later steps run again.

So I order the steps by how often they change: base, dependency list, install, code. A code change then reuses the slow install.
? {1-2*} What is a multi-stage build, and why use it?
! A Dockerfile with several `FROM` lines. The first stage has compilers and sources. The last one starts from a small base and copies only the result.

The image gets smaller, which speeds up pulls. It also has less inside for an attacker, and build secrets and sources stay behind.
? {1-2*} Your image is over a gigabyte. How do you shrink it?
! I measure first with `docker history`, since one or two layers are usually the reason. Then: multi-stage, a slim base, install and clean in one `RUN`, no recommended packages, `.dockerignore`, and no separate `chown -R`.

I also look at which layer changes with each release. A big base that never changes costs little. A 300 MB layer that changes every day costs a lot.
? {1-2} Why does deleting a file in a later Dockerfile step not make the image smaller?
! Layers are never changed. The deletion adds a small marker, a whiteout, in the new layer. The file is still in the lower one, takes space, and can be read by anybody with the image.

So the file must be removed in the same `RUN`, or it must stay in an earlier stage.
? {1-2*} How do you handle secrets with containers?
! At build time with `RUN --mount=type=secret`, which leaves nothing in a layer. Never with `ARG`, `ENV` or `COPY` and delete.

At run time as a mounted file from a secret manager, not in the image. Environment variables are common, but they show up in `docker inspect`, in `/proc/PID/environ` and often in crash reports. If a secret was in a pushed image, I change it at once.
? {1-2*} Which network modes does Docker have, and when do you use them?
! Bridge is the default: an own namespace, a virtual cable, a switch and NAT. I create my own bridge network, because only there names are resolved. Host shares the host's network, for very high packet rates. None is for jobs without network. Overlay connects several hosts with VXLAN. Macvlan gives an own address in the real network.
? {1-2} Two containers cannot reach each other by name. What do you check?
! Are they on the same network, and is it one that I created? The default bridge has no name service. Then: is the name right, `docker network inspect`, and `getent hosts name` in the container.

If the name works and the connection does not, I check that the server listens on 0.0.0.0 and that I use the container's port, not the published one.
? {1-2*} A container starts and exits immediately. How do you find out why?
! Exit code and logs first: `docker ps -a`, `docker logs`. 0 means that the main process is simply finished, often a service that went to the background. 126 and 127 mean a wrong or missing command. 1 is an error of the app, often a missing setting. 137 is a kill.

If it is not clear, I start the image with a shell as entry point and run the command by hand.
? {1-2} Why does docker stop take ten seconds for some containers?
! PID 1 did not react to SIGTERM, so Docker waited and then sent SIGKILL. The kernel does not apply the default action of signals to PID 1. Either the app has no handler, or a shell is PID 1 and keeps the signal.

I use the list form of `CMD`, `exec` in start scripts, and a handler. `--init` helps if I cannot change the app.
? {1-2} What is a zombie process, and why are containers prone to it?
! A process that ended, but whose parent has not read the exit code. Orphans are given to PID 1. A real init collects them. An app that happens to be PID 1 usually does not.

They cost no CPU or memory, but each keeps a process number, and at `pids.max` nothing can start any more. `--init` solves it.
? {1-2} A container cannot write to a mounted folder. The host's root owns it. What do you do?
! Files belong to a number, and the app's user has another number. I run the container with the owner's UID, or change the owner of the folder to the app's UID. In Kubernetes, `fsGroup` does this.

I do not switch to root and avoid `chmod 777`. With SELinux, a missing label gives the same message, so I check that too.
? {1-2} How can logs of a container take down a host?
! The default `json-file` driver does not rotate. A talkative service fills the disk, and then everything on it fails, also the database. I set `max-size` and `max-file`, or the `local` driver, for the whole daemon, and create the containers again, because the old ones keep their setting.
? {1-2} How does a published port work?
! Docker adds a destination NAT rule. A packet to host port 8080 gets the container's address and port before routing, then it is forwarded through the bridge and the virtual cable. The connection table changes the reply back.

It is on all interfaces if I give no address, and it passes ufw. For a local database, I write `127.0.0.1:5432:5432`.
? {1-2} What does Docker Desktop do on Windows or macOS?
! It runs a Linux VM, since containers need a Linux kernel. On Windows it is usually WSL 2. All containers are processes in that VM.

So the memory limit of the VM counts, and mounts from the Windows or Mac disk are slow, because each file operation leaves the VM. I keep projects in the Linux file system.
? {2-3} A Java service is OOMKilled, but the heap is below its maximum. Explain it.
! The limit counts all pages of the cgroup. Outside the heap are metaspace, the JIT's code, thread stacks, the collector's data, direct buffers of network libraries, and tmpfs. With a heap at 90% of the limit, there is no room for them.

I compare `anon` with the heap, use native memory tracking to find the part that grows, set the heap to 60 to 75%, and limit direct memory and threads. There is no heap dump, because the kernel killed it, not the JVM.
? {2-3} P99 latency is bad while the CPU is at 25% of the limit. What do you suspect?
! Throttling. The budget counts per 100 ms, and the graph per minute. A burst of many threads uses the budget early in the period, and then all wait.

I confirm it with `nr_throttled / nr_periods`. Then I set the thread pools, the collector's threads and `GOMAXPROCS` to the limit. If it is still there, I raise the limit or remove it and keep the request.
? {2-3} Would you set CPU limits in Kubernetes?
! It depends on what I need. Without a limit, a container may use idle CPU, and the request still protects the others through the weight. This gives better latency. With a limit, behaviour is predictable, and tests are like production. It is also needed if customers pay for a size.

I always set a CPU request, and always a memory request and limit, because memory cannot be taken back.
? {2-3} How do requests and QoS classes decide which Pod dies when a node is out of memory?
! There are two mechanisms. The kubelet evicts first, below a threshold: Pods that use more than their request, ordered by priority and by how much they are over. If the kernel is faster, it uses the score of each process. Kubernetes sets `oom_score_adj` from the class: -997 for Guaranteed, 1000 for BestEffort, and between them for Burstable, where a larger request gives a lower value.

So an honest memory request is the best protection.
? {2-3} What is different in cgroup v2?
! There is one tree instead of one for each controller. That allows safe delegation to ordinary users, so rootless containers can have limits. Memory and disk writes are linked. New are `memory.high`, pressure figures, and killing the group as one.

In practice, the files have other names, so old monitoring and old runtimes, such as Java before 8u372, read nothing and see the host. Kubernetes deprecated v1 in 1.35.
? {2-3} How does a program know how much CPU it may use in a container?
! Often it does not. Affinity is visible through `sched_getaffinity`, which `nproc` uses. A quota is only in `cpu.max`. Java reads it, Go does since 1.25, Node through a newer libuv. Python and C++ do not.

I write the number into the deployment, next to the limit, instead of trusting detection.
? {2-3} How does overlayfs handle a write to a large file from the image?
! It copies the whole file to the upper layer first, and then writes. The first write to a 10 GB file is a 10 GB copy. Later writes go directly to the copy.

That is one reason why databases belong in a volume, which does not go through overlayfs at all. The other is that the upper layer is deleted with the container.
? {2-3} How does a user namespace make containers safer?
! It translates user numbers. Root in the container is an unprivileged number on the host. All capabilities count only for things that this namespace owns. If a process escapes, it lands on the host as a user without rights. The runc hole of 2019 was stopped by it.

It does not close holes in the kernel. It even opens more kernel code to ordinary users, which is why some distributions restrict it. In Kubernetes it is `hostUsers: false`, stable since 1.36.
? {2-3*} How do you harden a container?
! First, not root, `no-new-privileges`, never `--privileged`, and no Docker socket inside. Then drop all capabilities and add single ones back. Keep the default seccomp profile, which Kubernetes needs to be told. Read-only root, with tmpfs where the app must write. Limits for memory and pids.

Then the image: small, from a known source, by digest, scanned daily. And I patch the kernel and the runtime, because everything depends on them.
? {2-3} Why is access to the Docker socket the same as root?
! The API lets me start a container with any mount and any right. `docker run -v /:/host -it alpine chroot /host` is a root shell on the host. A read-only mount of the socket does not help, since requests are still possible.

For CI builds I use rootless BuildKit or a new VM for each job.
? {2-3} How do you debug a container without a shell?
! I join its namespaces from outside. `docker run --network container:web --pid container:web` with an image full of tools, or `kubectl debug --target`. From the host, `nsenter -t PID -n` uses the host's tools in the container's network, and `/proc/PID/root` shows its files.

A useful detail: `nsenter` does not join the cgroup, so my tools do not use the container's memory.
? {2-3} Large responses hang, small ones work. Containers run on an overlay network. What is it?
! Probably the MTU. VXLAN takes 50 bytes, so only 1450 fit. If a side sends 1500 and the message "too big" is blocked by a firewall, the large packets disappear and are sent again for ever.

I test with `ping -M do` and different sizes, and set the MTU of the container network to the smallest value on the path.
? {2-3} How would you run code from strangers?
! Not in a normal container alone, since it shares my kernel. I use a second kernel: Firecracker, Kata or gVisor. Each run gets a new sandbox with limits for memory, CPU, processes and time, no network, a read-only root and an ordinary user.

The hosts have no credentials and are in their own network. To hide the start time, I keep some sandboxes ready, use each once and throw it away.
? {2-3} New copies take two minutes until they help. Where does the time go?
! Mostly not in the container start, which is far below a second. I measure the parts: the metric's delay, waiting for a node, the image pull, the start of the app, the readiness check.

Then: spare capacity or low-priority filler Pods for the node, a smaller changed layer or images loaded in advance, a faster app start, and a signal that rises earlier, such as the queue length. For a jump within seconds, only capacity that is already there helps.
? {2-3} When would you not use containers or Kubernetes?
! For a few services and one small team, Kubernetes costs more than it gives. One server with Compose, or a managed service, is enough. For work that is rare, functions are cheaper. For software that needs its own kernel or hard isolation between customers, VMs. For the main database, I prefer a managed one, because failover and backups are the hard part, not the packaging.
? {2-3} What does a sidecar cost, and what are the alternatives?
! It costs memory and CPU in each copy, another hop, and an order of start and stop. With 200 copies and 100 MB each, that is 20 GB. I use one if the function must be next to the app in every language, such as mTLS.

Alternatives are a library, if all services use one language, or one agent for each node, for logs and metrics.
? {2-3} How do you make sure that exactly the tested image runs in production?
! I build once and deploy the digest, not a tag. The digest covers the manifest, which covers every layer, so equal digests mean equal bytes. The pipeline signs it, and the cluster accepts only signed images.

The configuration comes from outside and has its own version. "What runs now?" is then one digest and one commit.
@@sources
- Control Group v2, Linux kernel documentation | https://docs.kernel.org/admin-guide/cgroup-v2.html
- Overlay Filesystem, Linux kernel documentation | https://docs.kernel.org/filesystems/overlayfs.html
- pid_namespaces(7), Linux manual page | https://man7.org/linux/man-pages/man7/pid_namespaces.7.html
- user_namespaces(7), Linux manual page | https://man7.org/linux/man-pages/man7/user_namespaces.7.html
- mount_namespaces(7), Linux manual page | https://man7.org/linux/man-pages/man7/mount_namespaces.7.html
- time_namespaces(7), Linux manual page | https://man7.org/linux/man-pages/man7/time_namespaces.7.html
- pivot_root(2), Linux manual page | https://man7.org/linux/man-pages/man2/pivot_root.2.html
- OCI runtime specification: lifecycle | https://github.com/opencontainers/runtime-spec/blob/main/runtime.md
- OCI distribution specification | https://github.com/opencontainers/distribution-spec/blob/main/spec.md
- runc libcontainer specification | https://github.com/opencontainers/runc/blob/main/libcontainer/SPEC.md
- runc advisory for CVE-2024-21626 | https://github.com/opencontainers/runc/security/advisories/GHSA-xr7r-f8xq-vfvv
- CVE-2019-5736 announcement, oss-security | https://seclists.org/oss-sec/2019/q1/119
- Resource constraints, Docker documentation | https://docs.docker.com/engine/containers/resource_constraints/
- Live restore, Docker documentation | https://docs.docker.com/engine/daemon/live-restore/
- containerd image store, Docker documentation | https://docs.docker.com/engine/storage/containerd/
- OverlayFS storage driver, Docker documentation | https://docs.docker.com/engine/storage/drivers/overlayfs-driver/
- Logging drivers, Docker documentation | https://docs.docker.com/engine/logging/configure/
- Local logging driver, Docker documentation | https://docs.docker.com/engine/logging/drivers/local/
- Build cache invalidation, Docker documentation | https://docs.docker.com/build/cache/invalidation/
- Build secrets, Docker documentation | https://docs.docker.com/build/building/secrets/
- Packet filtering and firewalls, Docker documentation | https://docs.docker.com/engine/network/packet-filtering-firewalls/
- Kernel patch for the lost DNS packets, 2019 | https://github.com/torvalds/linux/commit/4e35c1cb9460240e983a01745b5f29fe3a4d8e39
- Docker with nftables, Docker documentation | https://docs.docker.com/engine/network/firewall-nftables/
- Docker networking overview | https://docs.docker.com/engine/network/
- Seccomp security profiles, Docker documentation | https://docs.docker.com/engine/security/seccomp/
- Docker Engine security | https://docs.docker.com/engine/security/
- Rootless mode, Docker documentation | https://docs.docker.com/engine/security/rootless/
- Default capabilities in Docker's source code | https://github.com/moby/moby/blob/master/daemon/pkg/oci/caps/defaults.go
- About cgroup v2, Kubernetes documentation | https://kubernetes.io/docs/concepts/architecture/cgroups/
- The shift to cgroup v2 in Kubernetes | https://kubernetes.io/blog/2026/10/06/kubernetes-cgroups-v2-shift/
- New conversion from CPU shares to CPU weight | https://www.kubernetes.io/blog/2026/01/30/new-cgroup-v1-to-v2-cpu-conversion-formula/
- Resource management for Pods, Kubernetes documentation | https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/
- Pod quality of service classes, Kubernetes documentation | https://kubernetes.io/docs/concepts/workloads/pods/pod-qos/
- Node-pressure eviction, Kubernetes documentation | https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/
- User namespaces for Pods, Kubernetes documentation | https://kubernetes.io/docs/concepts/workloads/pods/user-namespaces/
- Sidecar containers, Kubernetes documentation | https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/
- Container-aware GOMAXPROCS, Go blog | https://go.dev/blog/container-aware-gomaxprocs
- A guide to the Go garbage collector | https://go.dev/doc/gc-guide
- The java command, JDK 25 | https://docs.oracle.com/en/java/javase/25/docs/specs/man/java.html
- JDK 8u191 release notes | https://www.oracle.com/java/technologies/javase/8u191-relnotes.html
- os module, Python documentation | https://docs.python.org/3/library/os.html
- Functional differences of musl from glibc | https://wiki.musl-libc.org/functional-differences-from-glibc.html
- Firecracker specification | https://github.com/firecracker-microvm/firecracker/blob/main/SPECIFICATION.md
- gVisor documentation | https://gvisor.dev/docs/
- PostgreSQL image documentation | https://github.com/docker-library/docs/blob/master/postgres/content.md
- Docker interview questions, KodeKloud | https://kodekloud.com/blog/docker-interview-questions/
- Docker interview questions, Linux Handbook | https://linuxhandbook.com/docker-interview-questions/
- Docker interview questions, Dataquest | https://www.dataquest.io/blog/docker-interview-questions-and-answers
- Docker and Kubernetes interview questions, techinterview.org | https://www.techinterview.org/post/3233460493/docker-kubernetes-interview-questions/
