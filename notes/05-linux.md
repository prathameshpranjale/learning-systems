# Linux Commands
> Files, text processing, processes, permissions, networking and a method for debugging a slow server.
@@lesson Files, finding things and permissions
## Everyday commands
```bash
ls -lah                      # sizes readable, include hidden
cp -r src/ backup/           # copy a folder
rsync -av src/ host:/dst/    # copy only what changed
tail -f app.log              # follow a file
tail -F app.log              # keep following after log rotation
less +G app.log              # open at the end; / searches, n goes to the next match
ln -s /opt/app-v2 current    # symbolic link
```

## find
```bash
find /var/log -name "*.log" -mtime +7             # 8 days or older (whole days are counted)
find . -type f -size +100M                        # larger than 100 MB
find . -name "*.tmp" -delete                      # test without -delete first
find . -name "*.js" -print0 | xargs -0 grep TODO  # safe with spaces
```

## Permissions
`-rwxr-x---` means: owner rwx, group r-x, others nothing. The digits are read 4, write 2, execute 1, so this is `750`.

```fields
type:1, r:1, w:1, x:1, r:1, -:1, x:1, -:1, -:1, -:1
file:1, owner 4+2+1 = 7:3, group 4+0+1 = 5:3, others 0:3
```

```bash
chmod 640 config.yml       # owner rw, group r
chmod u+x deploy.sh        # add execute for the owner
chown app:app /srv/app -R
umask                      # default bits removed from new files
```

On a **directory**, `r` lists names, `x` lets you enter and reach files, and `w` lets you create and delete entries. So deleting a file needs `w` and `x` on the *directory*, not a right on the file.

| Special bit | Effect |
|---|---|
| setuid (4xxx) | Program runs as the file's owner (`passwd`) |
| setgid (2xxx) | On a directory, new files inherit its group |
| sticky (1xxx) | Only the owner may delete their files (`/tmp`) |

```viz chmod
```


## Hard and symbolic links
An **inode** is the record of one file on the disk: its owner, mode, size, and where the data blocks are. The name is not in it. A name in a folder only points to an inode.

A **hard link** is another name for the same inode. The data survives until the last name is gone. It cannot cross filesystems. A **symlink** stores a path, can cross filesystems, and breaks if the target moves.

```graph
node soft.txt 0 0
node data.txt 1 0
node hard.txt 1 1
node Inode 4711 2 0.5
node Data blocks 3 0.5 store
soft.txt --> data.txt: stores this path
data.txt -> Inode 4711
hard.txt -> Inode 4711
Inode 4711 -> Data blocks
```

Delete `data.txt`: `hard.txt` still works, because the inode still has one name. `soft.txt` is broken, because its path leads nowhere.

```real
Where: A photo upload page of a small shop. Nginx serves the pictures from `/srv/shop/uploads`, and the application writes them there. Two programs run as two users, so owner, group and folder rights decide whether a customer sees the picture.
Problem: After a deploy, all new pictures answer 403 Forbidden, while old ones still work. The deploy script created the new monthly folder with mode 700, so the Nginx user cannot enter it.
Fix: Run `namei -l` on one broken path to find the folder that lacks `x`. Give the folder a shared group, set mode 2750 so that new files keep that group, and create folders in one place with a fixed `umask`.
Problem: Somebody "fixes" it quickly with `chmod -R 777`. Now an uploaded script could change other files, and every normal file is marked as executable, which nobody notices.
Fix: Use `find /srv/shop/uploads -type d -exec chmod 2750 {} +` for folders and `find ... -type f -exec chmod 640 {} +` for files. Folders need `x`, uploaded files do not.
```

@@lesson Text processing and pipes
This is the most tested practical area. Learn to build a pipeline step by step.

```bash
grep -rn "timeout" src/             # recursive, with line numbers
grep -i -C 3 "error" app.log        # ignore case, 3 lines of context
grep -v healthcheck access.log      # exclude
grep -c " 500 " access.log          # count lines
awk '{print $1, $9}' access.log     # columns 1 and 9
awk '$9 >= 500' access.log          # filter by a column
sed -i 's/old/new/g' file.txt       # replace in place
cut -d, -f2 data.csv                # second CSV column
sort | uniq -c | sort -rn | head    # the "top N" pattern
jq '.items[].id' response.json      # JSON
```

## Classic tasks
Top 10 IP addresses in an access log:
```bash
awk '{print $1}' access.log | sort | uniq -c | sort -rn | head -10
```
`uniq` only merges **neighbouring** lines, so `sort` must come first.

```cells
Input: A, B, A, A
uniq -c alone: 1 A, 1 B, *2 A
After sort: A, A, A, B
sort, then uniq -c: *3 A, 1 B
```

Average of a column:
```bash
awk '{s+=$10; n++} END {if (n) print s/n}' access.log
```

Requests per minute, with a timestamp such as `[25/Dec/2026:10:15:32`:
```bash
awk '{print substr($4, 2, 17)}' access.log | sort | uniq -c
```

## Redirection
A program normally has two outputs: **stdout** for results and **stderr** for error messages. Both go to your terminal until you redirect them. Each open file or output has a number, its **file descriptor**: stdout is 1 and stderr is 2. So `2>` means "send the error messages to".

| Syntax | Meaning |
|---|---|
| `> f` | stdout to a file, overwrite |
| `>> f` | Append |
| `2> f` | stderr to a file |
| `> f 2>&1` | Both to the file. Order matters. |
| `cmd1 && cmd2` | Run the second only if the first succeeds |
| `cmd1 \|\| cmd2` | Run the second only if the first fails |

`2>&1 > f` is a common mistake: stderr goes to the terminal, because it was copied before stdout was redirected.

Follow the two descriptors from left to right:

| Command | After the first step | After the second step |
|---|---|---|
| `> f 2>&1` | 1 = file, 2 = terminal | 1 = file, 2 = **file** |
| `2>&1 > f` | 1 = terminal, 2 = terminal | 1 = file, 2 = **terminal** |

## Safer scripts
```bash
#!/usr/bin/env bash
set -euo pipefail   # stop on error, unset variable, or a failure inside a pipe
file="$1"           # always quote variables
```

```real
Where: A food delivery app at 8 pm on a Sunday. Orders fail for some users, the dashboard shows only "errors are up", and the web server has an access log with four million lines from today. A pipeline answers questions faster than any new dashboard.
Problem: Support asks "who is affected?" and you have one line per request. Reading the log by eye is hopeless, and opening the 2 GB file in an editor may use up the memory of a busy server.
Fix: Filter first, then count: `awk '$9 >= 500 {print $7}' access.log | sort | uniq -c | sort -rn | head`. Then change `$7` to `$1` or to the minute. Three questions, path, client and time, usually show the pattern.
Problem: The numbers are wrong, because the log format has an extra field, so column 9 is no longer the status. The command runs without an error and prints nonsense.
Fix: Look at one line and its fields before you count: `head -1 access.log | awk '{for (i=1;i<=NF;i++) print i, $i}'`. For JSON logs use `jq` with field names, which do not move.
```

@@lesson Processes, signals and services
```bash
ps aux --sort=-%mem | head      # biggest memory users
pgrep -af java                  # find by name
top                             # live view; P sorts by CPU, M by memory
kill 1234                       # SIGTERM: please stop
kill -9 1234                    # SIGKILL: cannot be caught
nohup ./job.sh > job.log 2>&1 & # survives logout
```

## Signals
| Signal | Number | Notes |
|---|---|---|
| SIGHUP | 1 | Often used as "reload config" |
| SIGINT | 2 | Ctrl+C |
| SIGKILL | 9 | Cannot be handled, no cleanup |
| SIGTERM | 15 | Default of `kill`, allows cleanup |

Try SIGTERM first. **Graceful shutdown** means: stop accepting requests, finish current ones, close connections, exit. Kubernetes sends SIGTERM, waits 30 seconds by default, then sends SIGKILL.

```timeline
unit s
Good app: 0-10 finish requests; 10-14 close
Kubernetes: 0-30 SIGTERM sent, grace period
Bad app: 0-30 ignores SIGTERM; 30-36! SIGKILL
```

## Process states
- **R** running, **S** sleeping (normal).
- **D** uninterruptible sleep, usually waiting for disk or network storage. In the classic case, even `kill -9` has no effect until the wait ends. Since Linux 2.6.25 some waits are **killable**: `ps` still shows D, but SIGKILL ends them. Many waits in the NFS client are of this kind.
- **Z** zombie: finished, but its parent has not read the exit code. It uses no memory, only a process table slot. Fix or restart the **parent**.

```graph
node Running R 1 1
node Sleeping S 1 0
node Disk wait D 0 1
node Stopped T 1 2
node Zombie Z 2 1 bad
node Gone 3 1
Running R -> Sleeping S: waits
Sleeping S -> Running R: event
Running R -> Disk wait D: disk I/O
Disk wait D -> Running R: data
Running R -> Stopped T: Ctrl+Z
Stopped T -> Running R: fg or bg
Running R -> Zombie Z: exit()
Zombie Z -> Gone: parent wait()
```

`R` covers both "running now" and "ready, waiting for a CPU".

## Process and thread
A process has its own memory. Threads share the memory of their process, so they are cheaper and communicate easily, but need locks.

One process with three threads:

```fields
Shared: code + heap + global data + open files:90
Stack of thread 1:30, Stack of thread 2:30, Stack of thread 3:30
```

## systemd
```bash
systemctl status nginx
systemctl restart nginx
systemctl enable nginx                    # start at boot
journalctl -u nginx --since "10 min ago"
journalctl -u nginx -f
```

## cron
`*/5 * * * * /opt/job.sh` runs every 5 minutes. The fields are minute, hour, day of month, month, day of week. Cron has a minimal `PATH`, so use absolute paths and redirect output to a log.

Another example, 02:30 from Monday to Friday:

```fields
minute:1, hour:1, day of month:1, month:1, weekday:1
30:1, 2:1, *:1, *:1, 1-5:1
```

```real
Where: A ticket booking service that is deployed several times a day while people are paying. At each deploy the old process gets SIGTERM and has a few seconds to finish the payments that are in progress.
Problem: A few customers see "502 Bad Gateway" at every deploy, and some pay without getting a ticket. The process stops at once when the signal arrives, in the middle of requests.
Fix: Handle SIGTERM: stop accepting new requests, finish the open ones, close the database pool, then exit. Give the stop timeout more seconds than the slowest normal request, and take the server out of the load balancer first.
Story: Yelp wrote in 2016 about containers in which a process running as PID 1 did not react to SIGTERM, so `docker stop` had to wait and then kill it. They published dumb-init, a tiny program that runs as PID 1 and forwards signals to the real process. | https://engineeringblog.yelp.com/2016/01/dumb-init-an-init-for-docker.html
```

@@lesson Disk, memory and network commands
## Disk
```bash
df -h                          # free space per filesystem
df -i                          # free inodes
du -sh /var/* | sort -h        # what is big?
lsof +L1                       # deleted files still held open
iostat -xz 1                   # disk load and wait
```

> Classic puzzle: `df` says the disk is full but `du` finds little. A process still holds a **deleted** file open. Restart it or make it reopen its logs. If `df -h` shows space but writes fail, check `df -i`: you may be out of **inodes**.

```graph
node Name app.log 0 0 bad
node Process fd 3 0 1
node Inode 1 0.5
node Data blocks 2 0.5 store
Name app.log --> Inode: removed by rm
Process fd 3 -> Inode: still open
Inode -> Data blocks: not freed
```

`du` walks through names, so it cannot see this file. `df` counts used blocks, so it can.

## Memory
```bash
free -h
vmstat 1
dmesg -T | grep -i "out of memory"
```

Look at **available**, not **free**. Linux uses spare RAM as **page cache**, which means copies of file data, and gives it back when needed. If memory runs out, the **OOM killer** ends a process. A container killed this way usually shows exit code **137** (128 + 9).

A machine with 16 GB (example):

```fields
Used by programs 6 GB:6, Page cache 8 GB:8, Free 2 GB:2
Used by programs 6 GB:6, Available: about 10 GB:10
```

## Load average
The three numbers cover 1, 5 and 15 minutes. They count processes (more exactly, threads) that are running, waiting for CPU, **or in uninterruptible sleep**. Compare with the core count (`nproc`). A load of 8 on 8 cores is fully busy; on 2 cores it is overloaded. High load with an idle CPU points to disk waits.

**It is not a simple average.** About every 5 seconds the kernel counts these threads and moves each number a small step towards the count. Old values fade away, so the 1-minute number needs time to react:

- After a jump from 0 to 8 busy threads, the 1-minute load after 60 seconds is 8 x (1 - 1/e) = 8 x 0.63 = **5.1**, not 8.
- It needs about 3 minutes to pass 7.6 (95% of 8). When the work stops, it falls just as slowly.

```bars
max 8
After 30 seconds: 3.1
After 60 seconds: 5.1
After 2 minutes: 6.9
After 3 minutes: 7.6
```

So a short overload hides in the load average, and a problem that ended a minute ago still shows. Use it as a trend, and use `vmstat 1` for "now".

## Network
```bash
ss -tlnp                       # listening TCP ports and processes
ss -s                          # socket summary
ip addr ; ip route
curl -sS -o /dev/null -w '%{http_code} %{time_total}\n' https://example.com
nc -vz host 5432
dig +short example.com
traceroute example.com
```

## SSH
A **bastion** is a server that you can reach from outside. From there, you reach machines in the private network.

```bash
ssh -L 5433:db.internal:5432 bastion   # reach a private DB on localhost:5433
scp file.txt host:/tmp/
```

```graph
node psql 0 0 user
node Laptop :5433 1 0
node Bastion 2 0
node db.internal 3 0 store
psql -> Laptop :5433: localhost
Laptop :5433 -> Bastion: SSH tunnel
Bastion -> db.internal: port 5432
```

Only the middle part is protected by SSH. The last part is a normal connection from the bastion to the database.

## File descriptors
Sockets count as files. "Too many open files" means the limit was reached. Check `ulimit -n` and `ls /proc/PID/fd | wc -l`. Raise the limit, but look for a leak first.

```real
Where: A hospital booking server that has run without attention for a year. It writes logs, stores PDF letters and keeps a small database on one 100 GB disk. Nobody looks at `df` until something stops.
Problem: At 9 am the page loads, but every new booking fails with "No space left on device". Reading still works, so the first reports sound like an application bug.
Fix: Check `df -h` and `df -i`, find the big folder with `du -xh / | sort -h | tail`, and look for deleted open files with `lsof +L1`. Free space, then add log rotation, a separate volume for data, and an alert at 80%.
Story: In August 2023 Toyota stopped about 14 plants in Japan. During maintenance of a parts ordering system, a server ran out of disk space, and the backup servers ran on the same system and failed in the same way. The data was moved to a server with more capacity. | https://www.networkworld.com/article/3706291/disk-space-shortage-shuttered-toyota-assembly-plants.html
```

@@lesson Scenario: the server is slow
Say your plan aloud. One useful order follows the **USE method**: for each resource check Utilisation, Saturation and Errors.

```bash
uptime                                   # load trend: rising or falling?
dmesg -T | tail                          # OOM kills, disk errors
vmstat 1 5                               # ignore line 1 (average since boot); r = CPU queue, si/so = swapping, wa = IO wait
top                                      # which process?
iostat -xz 1 3                           # disk busy?
free -h                                  # memory
ss -s                                    # connection counts
journalctl -p err --since "30 min ago"   # recent errors
```

| You see | It suggests | Next step |
|---|---|---|
| High `us` CPU | Your code is busy | Profile it, thread dump |
| High `sy` CPU | Kernel work | System calls, context switches |
| High `wa` | Slow disk | `iostat`, `iotop` |
| `si`/`so` above 0 | Swapping | Find the memory user |
| High `st` | The host gives your VM less CPU: a noisy neighbour, or used-up burst credits | Move or resize the instance |
| All normal, still slow | Waiting on something remote | Check database, API latency, locks |

The same idea as a decision tree:

```tree
Slow server
  CPU busy (us + sy near 100%)
    us high | profile your code
    sy high | look at system calls and context switches
  CPU idle but load high
    many processes in state D | disk or network storage, use iostat
  si and so above 0
    swapping | find the memory user
  Everything looks idle
    waiting on something remote | database, other API, locks, connection pool
```

## Following one process
```bash
strace -p PID -f -e trace=network   # what is it waiting for?
lsof -p PID                         # its open files and sockets
```

`strace` slows the process down, so use it carefully in production.

> Finish with the business view: is it one server or all of them? What changed? If a deploy caused it, roll back first and investigate afterwards.

```real
Where: An exam results website at 10 am on results day. Traffic rises to many times the normal level within a minute, and the team has one terminal and a lot of impatient messages.
Problem: Everybody has a theory: "it is the database", "it is the network". Three people change three settings at once, the site recovers for a moment, and nobody knows which change mattered.
Fix: One person types, one writes notes. Go through CPU, memory, disk, network and errors in a fixed order, and write down each number. Change one thing at a time, and compare with a healthy server.
Problem: CPU, memory and disk all look calm, but pages take ten seconds. The workers are all waiting for a slow query, so the machine has nothing to do.
Fix: Look for waiting, not for work: count connections to the database port with `ss -tn`, read the slow query log, and take a thread dump. A cached results page would remove most of the queries.
```

@@lesson The filesystem tree, boot, mounts and LVM
## One tree, many disks
Linux has a single tree that starts at `/`. A disk does not get a letter such as `C:`. It is **mounted** on a folder, and its files then appear below that folder.

| Path | What lives there |
|---|---|
| `/etc` | Configuration, as text files |
| `/var` | Data that changes: logs, queues, caches |
| `/home`, `/root` | Home folders of users and of root |
| `/usr/bin`, `/usr/sbin` | Installed programs |
| `/opt` | Large third-party software |
| `/tmp` | Temporary files, often cleared at boot |
| `/proc`, `/sys` | Virtual files made by the kernel; nothing is on disk |
| `/dev` | Devices, for example `/dev/sda` and `/dev/null` |

`/proc` is useful in debugging. `/proc/1234/environ` holds the environment a process started with, `/proc/1234/cwd` links to its working folder, and `/proc/1234/fd` lists its open files.

Mounted disks inside one tree (the disk names are examples):

```tree
/ | disk sda2, ext4
  etc
  var
    log | disk sdc1, so logs cannot fill the root disk
  home
  data | disk sdb1
  proc | no disk, made by the kernel
```

## The boot process
```flow
Firmware > Boot loader > Kernel + initramfs > systemd (PID 1) > Target > Login
```

1. **Firmware** (UEFI, or BIOS on old machines) tests the hardware and finds a boot device.
2. The **boot loader**, usually GRUB, loads the kernel and the initramfs into memory.
3. The **kernel** starts its built-in drivers and unpacks the **initramfs**, a small temporary filesystem in RAM. It then starts `/init` from there. This is already **PID 1**. It loads the drivers for the disk, unlocks encryption or LVM if needed, and mounts the real root disk.
4. `/init` switches to the real root and calls `execve()` on its init program, which is systemd on most distributions. The program changes, the number stays: PID 1 is now the real systemd.
5. **systemd** reads its unit files, mounts what `/etc/fstab` lists, and starts services in parallel, in dependency order.
6. It reaches a **target**: `multi-user.target` for a server, or `graphical.target` for a desktop. Targets replaced the old runlevels 3 and 5.

```bash
systemctl get-default          # which target do we boot into?
systemd-analyze blame          # slowest units at startup
journalctl -b -1 -p err        # errors from the previous boot, if the journal is kept on disk
```

A good answer connects each step to a failure. No GRUB menu means a boot loader problem. A kernel panic saying it cannot mount root means a wrong root device or a missing driver. A drop to an emergency shell often means a bad line in `/etc/fstab`.

## What systemd does with all these units
Everything that systemd manages is a **unit**, described by a text file. The ending shows the type:

| Unit | Is |
|---|---|
| `nginx.service` | A program to start and watch |
| `ssh.socket` | A port that systemd opens itself. The service starts at the first connection |
| `data.mount` | A mount point. systemd creates these from `/etc/fstab` |
| `backup.timer` | A schedule that starts a service |
| `multi-user.target` | A name for a group of units, like a milestone |

At boot, systemd does not run a list from top to bottom. It builds a graph:

1. It takes the default target and collects everything the target **wants or requires**, then what those units require, and so on. `systemctl enable` only adds a link to such a list, in a folder like `multi-user.target.wants`.
2. It adds the **order** from `After=` and `Before=`. Units without an order between them start at the same time.
3. It starts each unit as soon as the units before it are ready. If a **required** unit with an order fails, the units that need it are not started. If a **wanted** one fails, the boot goes on.

```graph
node local-fs.target 0 0
node network-online.target 0 1
node postgresql.service 1 0
node shop.service 2 0.5
node multi-user.target 3 0.5
local-fs.target -> postgresql.service
postgresql.service -> shop.service
network-online.target -> shop.service
shop.service -> multi-user.target
```

The boot is as long as the longest chain in this graph, not the sum of all units. So `systemd-analyze blame` can mislead: its first line may be a slow unit that nobody waits for. `systemd-analyze critical-chain` shows the chain that really counts. The number after `@` is when the unit was ready, and the number after `+` is how long it took.

## Mounting a new disk
```bash
lsblk -f                               # disks, partitions, filesystems, UUIDs
sudo mkfs.ext4 /dev/sdb1               # creates a filesystem and ERASES the partition
sudo mkdir -p /data
sudo mount /dev/sdb1 /data             # works until the next reboot
findmnt /data                          # check it
```

To make it permanent, add a line to `/etc/fstab`:

```bash
UUID=1c2f-example  /data  ext4  defaults,nofail  0  2
```

The six fields are device, mount point, type, options, dump flag, and check order (1 for root, 2 for others, 0 for never). Use the UUID, because names such as `/dev/sdb` can change between boots. `nofail` lets the machine boot if the disk is missing.

> Always run `sudo mount -a` after editing fstab. An error now is cheap. The same error at the next reboot can leave you with a server that does not come up.

## LVM in five minutes
Plain partitions are hard to grow. **LVM** adds a flexible layer between disks and filesystems.

```graph
node Disk sdb 0 0 store
node Disk sdc 0 1 store
node Pool vg0 1 0.5
node Volume data 2 0
node Volume logs 2 1
node /data 3 0
node /var/log 3 1
Disk sdb -> Pool vg0: pvcreate
Disk sdc -> Pool vg0: vgextend
Pool vg0 -> Volume data: lvcreate
Pool vg0 -> Volume logs: lvcreate
Volume data -> /data: mkfs, mount
Volume logs -> /var/log: mkfs, mount
```

The volume group is a pool of space. Logical volumes are slices of the pool, and a slice can use several disks. To give `/data` 20 GB more:

```bash
sudo pvcreate /dev/sdc                      # prepare the new disk
sudo vgextend vg0 /dev/sdc                  # add it to the pool
sudo lvextend -r -L +20G /dev/vg0/data      # grow the volume; -r also grows the filesystem
```

**Common mistake**: growing the volume but not the filesystem. `lsblk` shows the new size and `df` shows the old one. Without `-r`, run `resize2fs` for ext4 or `xfs_growfs` for XFS.

**Follow-up**: "Can you shrink it?" ext4 can be shrunk while unmounted. For XFS, plan to back up and recreate it. Growing is safe while mounted; shrinking needs a backup first.

```real
Where: A cloud virtual machine that stores customer invoices on an extra disk, mounted at `/data`. The disk was added by hand one evening, and the machine was not restarted for eight months.
Problem: After a kernel update and a reboot, `/data` is empty and the application writes new invoices to the small root disk. Nobody had added the disk to `/etc/fstab`, so it was never mounted again.
Fix: Mount the disk, then copy the new files over from the root disk. Add the UUID to `/etc/fstab`, test with `mount -a`, and reboot once on purpose while you are watching. Let the service require the mount with `RequiresMountsFor=/data`.
Problem: The opposite case: a wrong line in `/etc/fstab` stops the boot, and SSH never comes up. You need a console, which takes much longer than the original change.
Fix: Use `nofail` for disks that the system can boot without, keep access to the provider's serial console, and practise attaching the root disk to another machine.
```

@@lesson Users, sudo and the shell environment
## Users and groups are numbers
The kernel only knows a **UID** and **GIDs**. Names come from text files.

```bash
$ id asha
uid=1001(asha) gid=1001(asha) groups=1001(asha),27(sudo),998(docker)

$ grep asha /etc/passwd
asha:x:1001:1001:Asha Rao:/home/asha:/bin/bash
```

The seven fields are name, password placeholder, UID, main GID, comment, home folder and login shell. The `x` means that the password **hash** is in `/etc/shadow`, which normal users cannot read. UID 0 is root. A service account usually has the shell `/usr/sbin/nologin`, so nobody can log in as it.

```bash
sudo useradd -m -s /bin/bash ravi       # -m creates the home folder
sudo passwd ravi
sudo usermod -aG docker ravi            # append to a group
sudo useradd -r -s /usr/sbin/nologin myapp   # service account
```

> `usermod -G docker ravi` without `-a` **replaces** all extra groups. If that removes `sudo`, the user loses admin rights. New groups also need a new login to take effect.

Membership of the `docker` group is almost the same as root, because its members can start a container that mounts the whole host disk.

## How a permission check works
The kernel picks **one** class and stops:

1. If you are root (UID 0), read and write are allowed. To run a file, at least one `x` bit must be set.
2. If you own the file, only the **owner** bits count.
3. Otherwise, if you are in the file's group, only the **group** bits count.
4. Otherwise the **other** bits count.

So a file `----rw-rw-` owned by you is not readable by you, although everyone else can read it. Every folder on the path also needs `x`. To see the whole path at once:

```graph
node Are you root? 0 0
node Are you owner? 0 1
node In the group? 0 2
node Other bits 0 3
node Allowed 1 0
node Owner bits 1 1
node Group bits 1 2
Are you root? -> Allowed: yes
Are you root? -> Are you owner?: no
Are you owner? -> Owner bits: yes, stop
Are you owner? -> In the group?: no
In the group? -> Group bits: yes, stop
In the group? -> Other bits: no
```

```bash
$ namei -l /srv/app/config.yml
drwxr-xr-x root root /
drwxr-xr-x root root srv
drwx------ app  app  app          <- other users stop here
-rw-r--r-- app  app  config.yml
```

**umask** removes bits from new files. Programs usually ask for 666 for files and 777 for folders. With `umask 027`, files get 640 and folders get 750.

```cells
Program asks 666: r, w, -, r, w, -, r, w, -
umask 027 removes: -, -, -, -, *w, -, *r, *w, *x
Result 640: r, w, -, r, -, -, -, -, -
```

## su and sudo
`su - ravi` starts a login shell as another user and asks for **that user's** password. `sudo cmd` runs one command as root and asks for **your** password, if the rules allow it. sudo is better for teams: nobody shares the root password, rights can be limited, and each use is logged.

Edit rules with `sudo visudo`, which checks the syntax before saving. A broken sudoers file can lock everyone out.

```bash
# let the deploy user restart one service, without a password
deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart myapp
```

**Trap**: `sudo echo hi > /etc/motd` fails with "Permission denied". Your own shell opens the file before sudo starts. Use `echo hi | sudo tee /etc/motd`.

## Environment variables
A normal shell variable stays in the shell. `export` puts it in the environment, which child processes **copy**. A child can never change its parent's environment.

```bash
$ X=1;    bash -c 'echo "child: $X"'
child:
$ export X; bash -c 'echo "child: $X"'
child: 1
```

That is why a script that runs `cd` or `export` does not change your terminal. To run a file **in the current shell**, use `source env.sh`, or `. env.sh`.

## Which startup file is read?
| How bash starts | Files read |
|---|---|
| Login shell (SSH, `su -`) | `/etc/profile`, then the first found of `~/.bash_profile`, `~/.bash_login`, `~/.profile` |
| Interactive, not login (new terminal tab) | `~/.bashrc` |
| Script or cron job | Neither of these |

Most distributions make the login file load `~/.bashrc` as well. The last row explains a very common problem: a command works in your terminal, but cron says "command not found". Cron did not read your files, so `PATH` is short.

**PATH** is a list of folders, searched from left to right. Add to it, do not replace it: `export PATH="$HOME/bin:$PATH"`. If you break it, every external program fails with "command not found". Builtins such as `cd`, `echo` and `export` still work. Repair the session with `export PATH=/usr/bin:/bin:/usr/sbin:/sbin`.

```real
Where: A small company with ten developers and four servers. The deploy user may restart one service through sudo, developers log in with their own accounts, and the application reads its database password from its environment.
Problem: A service works when you start it by hand but fails under systemd with "DATABASE_URL is not set". The variable lives in your `~/.bashrc`, and systemd never reads that file.
Fix: Put the settings into a file such as `/etc/myapp.env`, readable by root only, and load it with `EnvironmentFile=`. Check what the process really got with `sudo cat /proc/PID/environ | tr '\0' '\n'`.
Problem: A person leaves the company, and the shared root password has to change on every server at once. Nobody is sure which scripts and colleagues still use the old one.
Fix: Give each person an account with a key and the sudo rights they need. Leaving then means removing one account, and the log shows who ran which command.
Story: In January 2021 Qualys published "Baron Samedit", CVE-2021-3156, a bug in sudo that had been there for nearly ten years. Any local user could become root with a default configuration, even without being listed in sudoers. | https://blog.qualys.com/vulnerabilities-research/2021/01/26/cve-2021-3156-heap-based-buffer-overflow-in-sudo-baron-samedit
```

@@lesson Bash scripting and the exercises that get asked
## Variables and quoting
```bash
name="Asha"                 # no spaces around =
files=$(ls | wc -l)         # command substitution
total=$((files + 1))        # integer arithmetic
echo "Hi $name, ${files} files"
```

Double quotes expand variables and keep the value as one word. Single quotes keep everything literal. Without quotes, bash splits the value at spaces and expands `*`. So `rm $file` with `file="my report.txt"` tries to delete two files.

## Arguments, traced
| Symbol | Meaning |
|---|---|
| `$0` | Script name |
| `$1`, `$2` | First and second argument |
| `$#` | Number of arguments |
| `"$@"` | All arguments, each kept separate |
| `"$*"` | All arguments joined into one string |
| `$?` | Exit code of the last command |
| `$$`, `$!` | PID of this shell, PID of the last background job |

```bash
show() { echo "got $# args"; }
show "$@"
show "$*"
show $@
```

Run it as `./args.sh "big file.txt" b`:

```bash
got 2 args        # "$@" keeps the space inside the first argument
got 1 args        # "$*" makes one string
got 3 args        # no quotes: split at the space
```

Use `"$@"` almost every time.

```cells
"$@": big file.txt, b
"$*": big file.txt b
$@ without quotes: big, file.txt, b
```

## Exit codes and conditions
0 means success and anything from 1 to 255 means failure. `if` runs a command and checks its exit code, so `if grep -q ERROR app.log; then` needs no brackets. Special values: 126 is "found but not executable", 127 is "not found", and 128 + N means "killed by signal N".

Use `[[ ]]` for text and files, and `(( ))` for numbers: `[[ -f $f ]]` file exists, `[[ -z $s ]]` empty string, `(( n > 10 ))`. Inside `[[ ]]`, the sign `>` compares text, so `[[ 9 > 10 ]]` is true. Use `-gt` or `(( ))`.

## A complete small script
```bash
#!/usr/bin/env bash
set -euo pipefail

usage() { echo "Usage: $0 DIR MAX_PERCENT" >&2; exit 2; }
[[ $# -eq 2 ]] || usage

dir="$1"
max="$2"
used=$(df -P "$dir" | awk 'NR==2 {gsub("%",""); print $5}')

if (( used > max )); then
  echo "ALERT: $dir is ${used}% full" >&2
  exit 1
fi
echo "OK: $dir is ${used}% full"
```

Point out four good habits: it checks its input, prints errors to stderr, quotes variables, and returns an exit code that a monitoring tool can use.

## Common exercises
Read a file line by line. `IFS=` keeps spaces at the ends, and `-r` keeps backslashes:

```bash
while IFS= read -r line; do echo "[$line]"; done < list.txt
```

Reverse a string without `rev`:

```bash
s=hello; r=""
for (( i=${#s}-1; i>=0; i-- )); do r+="${s:i:1}"; done
echo "$r"          # olleh
```

Factorial, and a prime check that returns success or failure:

```bash
fact() { local n=$1 r=1; while (( n > 1 )); do r=$((r * n)); n=$((n - 1)); done; echo "$r"; }
fact 5             # 120

is_prime() {
  local n=$1 i
  (( n >= 2 )) || return 1
  for (( i=2; i*i<=n; i++ )); do
    (( n % i == 0 )) && return 1
  done
  return 0
}
is_prime 13 && echo prime    # prime
```

A function sends text back with `echo` and a status with `return`. `return` only takes 0 to 255.

Rename every `.txt` file to `.md`:

```bash
for f in *.txt; do
  [[ -e $f ]] || continue        # no match leaves the text "*.txt"
  mv -- "$f" "${f%.txt}.md"
done
```

## Three traps
- **A loop after a pipe runs in a subshell.** After `cat f | while read x; do n=$((n+1)); done`, `n` is still 0 in your script. Use `done < f` instead.
- **`set -e` with counters.** When `i` is 0, `((i++))` returns status 1 and the script stops. Write `i=$((i+1))`.
- **`cd` that fails.** `cd "$dir"; rm -rf ./*` deletes from the wrong place if `cd` fails. Write `cd "$dir" || exit 1`.

```tree
while loop after a pipe | n = 0 in your script, before and after
  cat f
  while loop | a child process with its own copy of n, lost when it ends
```

To debug, run `bash -x script.sh`, which prints each command after expansion, and check the file with the tool ShellCheck.

```real
Where: A cleanup script that runs every night on a build server. It deletes old build folders, and its path comes from a variable that another tool sets. Ten lines of bash decide what disappears.
Problem: One night the variable is empty, because the other tool failed. The line `rm -rf "$BUILD_DIR/"*` becomes `rm -rf /*`, and the script deletes everything that its user may delete.
Fix: Stop on missing values with `"${BUILD_DIR:?not set}"`, check that the path starts with the folder you expect, and run the job as a user that owns only the build files. Print the target before deleting it.
Story: In January 2015 a user of Steam for Linux moved his Steam folder, started Steam again, and lost all files that he owned, including those on an external drive. People in the bug report pointed to the line `rm -rf "$STEAMROOT/"*`, which is dangerous when the variable is empty. | https://github.com/ValveSoftware/steam-for-linux/issues/3671
```

@@lesson Regular expressions with grep, sed and awk
All examples use this file, `app.log`:

```bash
2026-12-25 10:01:07 INFO  user=asha ms=120 GET /cart
2026-12-25 10:01:44 ERROR user=ravi ms=950 GET /pay
2026-12-25 10:02:10 INFO  user=asha ms=80 GET /home
2026-12-25 11:15:02 ERROR user=john ms=2100 POST /pay
2026-12-25 11:16:30 WARN  user=ravi ms=400 GET /cart
```

## The small regex set you need
| Pattern | Matches |
|---|---|
| `^` and `$` | Start and end of the line |
| `.` | Any one character |
| `[a-z]`, `[^0-9]` | One character in the set, or not in it |
| `*`, `+`, `?` | 0 or more, 1 or more, 0 or 1 of the item before |
| `{4,}` | Four or more |
| `(ERROR\|WARN)` | One or the other |
| `\.` | A real dot |

Plain `grep` uses basic syntax, where `+ ? { } ( ) |` are ordinary characters unless you escape them. `grep -E` uses the extended syntax in the table. `grep -F` uses no regex at all.

A regex `*` is not the shell `*`. In the shell it means "any text". In a regex it means "repeat the item before".

## grep: choose lines
```bash
$ grep -E 'ms=[0-9]{4,}' app.log          # requests of 1000 ms or more
2026-12-25 11:15:02 ERROR user=john ms=2100 POST /pay

$ grep -oE 'user=[a-z]+' app.log | sort | uniq -c | sort -rn
      2 user=ravi
      2 user=asha
      1 user=john
```

`-o` prints only the matching part, which turns grep into an extractor.

**Mistake**: `grep '10.0.0.1'` also matches `10a0b0c1`, because each dot means any character. Use `grep -F '10.0.0.1'`, and add `-w` so that it does not match `10.0.0.12`.

## sed: change the stream
sed reads a line, applies the commands, prints the line, and moves on.

```flow
Read a line > Does the address match? > Run the command > Print, unless -n > Next line
```

```bash
sed -n '2,3p' app.log            # print only lines 2 to 3
sed '/INFO/d' app.log            # delete lines that match
sed '/^$/d' notes.txt            # delete empty lines
sed 's#/var/log#/data/log#' f    # another separator avoids escaping slashes
```

The brackets in a pattern **capture** text, and `\1` puts it back:

```bash
$ sed -E 's/user=([a-z]+)/user=<\1>/' app.log | head -1
2026-12-25 10:01:07 INFO  user=<asha> ms=120 GET /cart
```

An address limits where a command works. This task asks: "from line 5 to the end, replace ABC with DEF, but only on lines containing MNO".

```bash
sed '5,$ { /MNO/ s/ABC/DEF/g }' file
```

Read it in order: line range, then line condition, then the replacement. Preview first, then write with `sed -i.bak`, which keeps a backup.

## awk: work with columns
awk runs `condition { action }` for every line. It splits each line on spaces.

- `$1` is the first column, `$NF` the last, and `$0` the whole line.
- `NR` is the line number and `NF` the number of columns.
- `BEGIN` runs before the first line and `END` after the last.
- `-F:` or `-F,` changes the separator.

The first line of `app.log`, as awk sees it. `NF` is 7:

```cells
Fields 1 to 4: $1 2026-12-25, $2 10:01:07, $3 INFO, $4 user=asha
Fields 5 to 7: $5 ms=120, $6 GET, *$7 /cart = $NF
```

Task: count requests and average time per path. Build it in steps.

1. The path is the last column: `$NF`.
2. The time is inside column 5, for example `ms=120`. `split($5, a, "=")` puts `120` in `a[2]`.
3. Use arrays with the path as the key: `n[$NF]++` counts, and `t[$NF] += a[2]` adds up.
4. Print in `END`.

```bash
$ awk '{split($5,a,"="); n[$NF]++; t[$NF]+=a[2]}
       END {for (p in n) printf "%s %d %.1f\n", p, n[p], t[p]/n[p]}' app.log | sort
/cart 2 260.0
/home 1 80.0
/pay 2 1525.0
```

Check one by hand: `/pay` has 950 and 2100, the sum is 3050, and half of it is 1525. The final `sort` is needed because awk does not promise an order for `for (p in n)`.

Task: errors per hour.

```bash
$ awk '$3=="ERROR" {c[substr($2,1,2)]++} END {for (h in c) print h, c[h]}' app.log | sort
10 1
11 1
```

## Which tool?
| Need | Tool |
|---|---|
| Find lines | grep |
| Replace or delete text | sed |
| Columns, sums, groups | awk |
| JSON or real CSV with quotes | jq, or a Python script |

**Follow-up**: "Why not `cat app.log | grep x`?" It works, but `grep x app.log` does the same with one process less, and grep can then show the file name.

```real
Where: A sign-up form that checks email addresses, a firewall that searches requests for attack patterns, and your own `grep` during an incident. All three use regular expressions, but only the first two run on text that a stranger controls.
Problem: One pattern is fast for normal input and extremely slow for a special input. CPU goes to 100%, and one request blocks a worker for minutes. This is called **catastrophic backtracking**.
Fix: Avoid nested or neighbouring repeats such as `.*.*=.*`. Limit the input length first, test the pattern with long text that does **not** match, and prefer an engine with a time guarantee, such as RE2.
Story: On 2 July 2019 Cloudflare deployed a firewall rule with a regular expression that backtracked enormously. CPU rose to nearly 100% on servers across its network, and websites behind it returned 502 errors for 27 minutes. | https://blog.cloudflare.com/details-of-the-cloudflare-outage-on-july-2-2019/
```

@@lesson Packages, archives, logs and scheduled jobs
## Package managers
A package holds program files plus a list of **dependencies**. The package manager downloads it from a repository, checks its signature and installs what it needs.

| Task | Debian, Ubuntu | RHEL, Fedora |
|---|---|---|
| Refresh the package list | `apt update` | done automatically by `dnf` |
| Install | `apt install nginx` | `dnf install nginx` |
| Upgrade everything | `apt upgrade` | `dnf upgrade` |
| Remove | `apt remove nginx` | `dnf remove nginx` |
| Which package owns this file? | `dpkg -S /usr/sbin/nginx` | `rpm -qf /usr/sbin/nginx` |
| List its files | `dpkg -L nginx` | `rpm -ql nginx` |

`apt update` installs nothing. It only refreshes the list, so run it before `install`. `apt purge` also removes the configuration in `/etc`, while `remove` keeps it. On old RHEL systems the command is `yum`; on new ones, `yum` is an alias of `dnf`.

## Archives
`tar` joins many files into one. gzip makes it smaller. They are separate jobs, which is why the name is `.tar.gz`.

```bash
tar -czf site.tar.gz site/                 # c create, z gzip, f file name
tar -tzf site.tar.gz                       # t list without extracting
tar -xzf site.tar.gz -C /srv               # x extract into /srv
tar -xzf site.tar.gz site/css/main.css     # extract only one file
```

List before you extract. A badly made archive can drop hundreds of files into your current folder. To take one file from a 30 GB archive, use the last form. tar still has to read through the compressed stream, so it is slow, but it does not need 30 GB of free disk.

`rsync -av src/ dst/` copies the **contents** of `src`. Without the slash, `rsync -av src dst/` creates `dst/src`. Test with `--dry-run`, above all if you use `--delete`.

## Where logs are
- `/var/log/syslog` on Debian and Ubuntu, `/var/log/messages` on RHEL: general messages, if a syslog service is installed.
- `/var/log/auth.log` or `/var/log/secure`: logins and sudo.
- `/var/log/nginx/`: the program's own files.
- The systemd **journal**: what services print to stdout and stderr. Read it with `journalctl -u myapp`.

Limit the journal with `journalctl --vacuum-size=500M`, or permanently with `SystemMaxUse=` in `/etc/systemd/journald.conf`.

## logrotate
Without rotation, a log grows until the disk is full. **logrotate** runs once a day from a timer or cron, and follows rules like this one in `/etc/logrotate.d/myapp`:

```bash
/var/log/myapp/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    create 640 app app
    postrotate
        systemctl kill -s HUP myapp
    endscript
}
```

What happens at night:

1. `app.log` is **renamed** to `app.log.1`. The older files each move up by one number.
2. The process still writes to the renamed file, because it holds the inode and not the name.
3. `create` makes a new, empty `app.log`.
4. `postrotate` sends a signal so that the application reopens its log. Now it writes to the new file. This only works if the application handles that signal.
5. `delaycompress` waits one more day before compressing, in case something still writes to the old file.

After step 3, before the signal in step 4:

```graph
node App 0 0.5
node Inode 10 1 0
node Inode 22 1 1
node app.log.1 2 0
node app.log 2 1
App -> Inode 10: still open
App --> Inode 22: after reopening
app.log.1 -> Inode 10: old name moved
app.log -> Inode 22: new, empty
```

If the application cannot reopen its log, use `copytruncate`. It copies the file and then empties the original. A few lines written between the two steps may be lost.

Test with `logrotate -d /etc/logrotate.d/myapp`, which is a dry run, and force a real run with `-f`.

## Reliable scheduled jobs
```bash
# minute hour day month weekday
0 2 * * *     /opt/backup.sh >> /var/log/backup.log 2>&1      # 02:00 every day
*/15 9-17 * * 1-5  /opt/sync.sh                               # every 15 min, office hours
```

In `9-17`, the last run is at 17:45. If you set both the day of the month and the weekday, cron runs when **either** one matches.

If a job can take longer than its interval, two copies overlap. Here is a job that starts every 5 minutes and needs 7:

```timeline
unit min
Run 1: 0-7 works
Run 2: 5-12! overlaps run 1
Run 3: 10-17! overlaps run 2
```

Prevent it with a lock:

```bash
*/5 * * * * flock -n /tmp/sync.lock /opt/sync.sh
```

`flock -n` gives up at once if another copy holds the lock. The kernel releases the lock when the process ends, even after a crash (a background child that it started keeps the lock until it ends too), so it is safer than creating your own lock file.

In a crontab, `%` means a new line. Write `date +\%F`, or move the command into a script. A **systemd timer** is the modern alternative: its output goes to the journal, and `Persistent=true` runs a job that was missed while the machine was off.

```real
Where: A group of web servers that install security updates at night, rotate their logs and send a daily report. Nobody starts these jobs by hand, so nobody notices at once when one of them behaves differently.
Problem: All servers update at the same time. If a new package restarts a network or database service badly, there is no healthy server left to take the traffic.
Fix: Update in groups: a test server, then a few production servers, then the rest hours later. Spread the start time with `RandomizedDelaySec=` in the systemd timer, and hold critical packages with `apt-mark hold`.
Problem: The report job failed three weeks ago, and nobody knew, because its output went to `/dev/null`. The managers simply thought that the report had been cancelled.
Fix: Let the job contact a monitoring service after each **success**. The alert fires when the message is missing, which also covers a server that is switched off.
Story: On 8 March 2023 a systemd security update was applied automatically to many of Datadog's virtual machines. The service systemd-networkd then deleted network routes, and tens of thousands of nodes in five regions went offline between 06:00 and 07:00 UTC. | https://www.datadoghq.com/blog/2023-03-08-multiregion-infrastructure-connectivity-issue/
```

@@lesson What happens when you run a command, and what a container really is
## From Enter to exit
You type `ls -l *.log > out.txt` and press Enter.

1. The shell splits the line into words and expands variables and wildcards. `ls` never sees `*.log`; it receives the file names.
2. It decides what `ls` is: alias, function, builtin, or a program found through `PATH`. `type ls` shows the answer.
3. It calls **fork()**. The kernel makes a copy of the shell process. Memory is shared until one side writes to it (**copy-on-write**), so fork is quick.
4. In the child, the shell opens `out.txt` and makes it file descriptor 1.
5. The child calls **execve()**. The same process, with the same PID, now runs the program `ls`. Open file descriptors stay open.
6. `ls` asks the kernel for work through **system calls**, such as `openat` and `write`.
7. `ls` ends with an exit code. The parent shell collects it with **wait()** and stores it in `$?`.

```seq
Shell -> Kernel: fork()
Kernel --> Shell: child PID 4321
note: the child opens out.txt as descriptor 1
Child -> Kernel: execve("/usr/bin/ls")
Child -> Kernel: write(1, "a.log ...")
Child -> Kernel: exit(0)
Shell -> Kernel: wait()
Kernel --> Shell: PID 4321 ended, status 0
```

Three interview topics come out of this picture:

- **Zombie**: the child ended, but the parent has not called `wait()`.
- **Orphan**: the parent ended first. The child is adopted by PID 1 or another "subreaper" process, which collects its exit status later. An orphan is usually harmless.
- **`cd` is a builtin**, because a child process could only change its own folder, not the shell's.

## File descriptors
A process sees open files, sockets and pipes as small numbers: 0 is stdin, 1 is stdout and 2 is stderr. Now the redirection rule is easy. `2>&1` means "make 2 a copy of what 1 is **now**".

```bash
$ sleep 300 > out.txt 2>&1 &
$ ls -l /proc/$!/fd
0 -> /dev/pts/0
1 -> /home/asha/out.txt
2 -> /home/asha/out.txt
```

In `a | b`, the shell makes a pipe, connects descriptor 1 of `a` to it, and descriptor 0 of `b`. Both run **at the same time**. If `b` is slow, the pipe buffer fills and `a` waits.

```graph
node Process a 0 0
node Pipe buffer 1 0 queue
node Process b 2 0
Process a -> Pipe buffer: writes to fd 1
Pipe buffer -> Process b: reads from fd 0
```

On Linux the buffer is 64 KB by default. If `b` ends early, as `head` does, the next write of `a` gets the signal SIGPIPE, which normally ends `a`.

Four rules explain most surprises with pipes:

1. **Full**: a write waits until `b` reads something. So the speed of a pipeline is the speed of its slowest part, and memory use stays small. This is backpressure for free.
2. **Empty**: a read waits. It returns "end of file" only when **every** copy of the write end is closed. A background child that inherited the write end keeps the reader waiting for ever.
3. **Several writers**: up to 4096 bytes (`PIPE_BUF`) per write arrive in one piece. Longer writes can be mixed with those of another process, so log lines get cut in half.
4. **The reader is gone**: SIGPIPE. A service that ignores the signal gets the error "Broken pipe" (`EPIPE`) instead.

You can see rule 4 in the exit codes. 141 is 128 + 13, and 13 is SIGPIPE:

```bash
$ yes | head -1 > /dev/null; echo "${PIPESTATUS[@]}"
141 0
```

With `set -o pipefail`, this normal end makes the whole pipeline "fail".

**Buffering is a different thing, and it happens in the program.** The C library, and Python too, collect output before they call `write()`. To a terminal they send each line. To a pipe or a file they wait for a full block, often 4 to 8 KB. I measured a small Python program that prints one line and then sleeps for a second:

```bars
Output to a pipe: 1.02 s until the line arrives
The same with python -u: 0.03 s
```

The line sat in the memory of the program until it ended. If the program is killed with `kill -9` before that, the line is lost, and the last log lines before a crash are missing. Use `python -u` or `PYTHONUNBUFFERED=1` in containers, `grep --line-buffered`, or `stdbuf -oL cmd` for C programs. Standard error is not buffered in C and is sent line by line in Python.

## A container is a normal process
This section is the short version. The topic Containers builds one by hand and measures every limit.

There is no "container" object in the kernel. A container is a process started with three features:

| Feature | Question it answers | Examples |
|---|---|---|
| **Namespaces** | What can it see? | pid, net, mnt, uts (host name), ipc, user |
| **cgroups** | How much can it use? | CPU, memory, number of processes |
| **Layered filesystem** | What is its root folder? | Image layers, often with overlayfs |

You can see it from the host. The process has two PIDs, one for each view:

```bash
$ docker run -d --name web -m 512m --cpus 1.5 nginx
$ docker inspect -f '{{.State.Pid}}' web
20817
$ ps -fp 20817                       # an ordinary process on the host
$ docker exec web cat /proc/1/comm   # the same process, seen from inside
nginx
```

With cgroup version 2, the limits are plain files:

```bash
$ docker exec web cat /sys/fs/cgroup/memory.max
536870912
$ docker exec web cat /sys/fs/cgroup/cpu.max
150000 100000
```

512 MB is 512 x 1024 x 1024 = 536870912 bytes. The CPU line means 150000 microseconds of CPU time in every 100000, which is 1.5 cores.

Going over the two limits has different results. Too much **CPU** makes the process **throttled**: slower, but alive. Too much **memory** makes the kernel's OOM killer end it, with exit code 137.

## Container or virtual machine?
All containers on a host **share the host kernel**, so they start quickly and use little memory. A VM runs its own kernel on virtual hardware, so it is heavier but better isolated.

Virtual machines:

```fields
App A:1, App B:1
Libraries A:1, Libraries B:1
Guest kernel A:1, Guest kernel B:1
Hypervisor:2
Hardware:2
```

Containers:

```fields
App A:1, App B:1
Libraries A:1, Libraries B:1
One shared host kernel:2
Hardware (or a VM):2
```

## How a container reaches the network
Each container has its own network namespace. By default, Docker connects it to a virtual switch on the host, the **bridge** `docker0`, through a virtual cable (a **veth pair**).

```graph
node Outside client 0 0.5 user
node Host :8080 1 0.5
node Bridge docker0 2 0.5
node web :80 3 0
node api :3000 3 1
Outside client -> Host :8080: request
Host :8080 -> Bridge docker0: port rule
Bridge docker0 -> web :80: 172.17.0.2
Bridge docker0 -> api :3000: 172.17.0.3
```

`docker run -p 8080:80` adds a rule that sends host port 8080 to port 80 of the container. Outgoing traffic uses NAT with the address of the host. On a network that you create with `docker network create`, containers also find each other **by name**. The default bridge does not offer that.

## A common follow-up: PID 1
"Why does `docker stop` take 10 seconds for my app?" The app runs as PID 1 in its namespace. The kernel does not apply the default action of SIGTERM to PID 1, so without a handler nothing happens. Docker waits 10 seconds by default and then sends SIGKILL. The same delay appears if a shell is PID 1 and does not pass the signal on. Handle SIGTERM in the app, use the exec form `CMD ["node","server.js"]`, or start the container with `--init`.

```real
Where: A shared build system, where code from many teams runs in containers on the same hosts. Each job believes it has its own machine, but all of them talk to one Linux kernel.
Problem: A container starts eight worker threads for each CPU it sees. It sees all 64 cores of the host, although its cgroup allows two, so it is throttled all the time and tests time out.
Fix: Read the limit and not the host: check `/sys/fs/cgroup/cpu.max`, set the number of workers yourself, and watch `nr_throttled` in `cpu.stat`. Recent language runtimes often read the limit, but verify it.
Problem: A bug in the kernel affects every container on the host at once, whatever image it uses. Updating the images does not help, because the kernel is not part of them.
Fix: Patch and restart the hosts regularly, do not run containers as root, and use virtual machines between customers who do not trust each other. Remove kernel rights (capabilities) that the application does not need.
Story: Max Kellermann investigated access logs that customers could not decompress and found "Dirty Pipe", a kernel bug since Linux 5.8. A normal user could overwrite data in files that they could only read. It was fixed in 5.16.11, 5.15.25 and 5.10.102. | https://dirtypipe.cm4all.com/
```

@@lesson Virtual memory, scheduling and how processes talk
"Operating system" questions often hide inside a Linux interview. These four areas cover most of them.

## Virtual memory
Each process believes that it has a large private memory. The addresses it uses are **virtual**. The CPU translates them to real RAM with a **page table**, in blocks called pages, usually 4 KB.

```graph
node Process A 0 0
node Process B 0 2
node Frame 7 1 0
node Shared libc 1 1
node Swap on disk 1 2 store
Process A -> Frame 7: private page
Process A -> Shared libc: read only
Process B -> Shared libc: read only
Process B -> Swap on disk: page moved out
```

Three advantages: processes cannot read each other's memory, one copy of a library can serve many processes, and a program can reserve more memory than it uses now.

A **page fault** happens when a page is not ready in RAM.

- **Minor fault**: no disk needed, for example the first use of new memory. Fast and normal.
- **Major fault**: the page must be read from disk. Slow. Many of them mean memory pressure.
- **Invalid address**: the kernel sends SIGSEGV, and you see "Segmentation fault".

## The memory of one process
```layers
Stack | local variables and function calls, one per thread
Mapped files | shared libraries such as libc
Heap | malloc, new, objects
Data | global variables
Code | the program itself, read only
```

`ps` shows two numbers. **VSZ** is all reserved virtual memory. **RSS** is what is in RAM now. A Java process with a VSZ of 10 GB and an RSS of 600 MB uses about 600 MB. RSS counts shared pages fully in every process, so the sum of all RSS values is too high.

```bash
ps -o pid,vsz,rss,comm -p 1234
grep -E 'VmRSS|VmSwap' /proc/1234/status
```

**Real failure**: RSS grows by 50 MB every hour and never falls. That suggests a leak. If RSS jumps under load and then stays flat, it may be normal, because many runtimes keep freed memory for later.

## Scheduling and context switches
The scheduler shares the CPU cores between all runnable threads. Changing from one thread to another is a **context switch**: save the registers of the first, load those of the second. If the process changes too, the memory mapping changes, and the CPU caches are less useful for a while.

```timeline
unit ms
Core 1: 0-4 thread A; 4-7 thread B; 7-11 thread A
Thread A: 0-4 runs; 4-7 ready, waits; 7-11 runs
```

- **Voluntary** switch: the thread waits for disk, network or a lock.
- **Involuntary** switch: its time is over and another thread needs the core.

`pidstat -w 1` shows both. Very many involuntary switches mean too many busy threads for the cores.

**nice** gives a hint about priority, from -20 (more CPU) to 19 (less). Only root can lower the number by default.

```bash
nice -n 10 ./report.sh        # start politely
renice -n 10 -p 1234          # change a running process
```

Nice matters only when the CPU is busy. It does not limit anything. For a hard limit, use a cgroup.

## How processes talk (IPC)
| Method | Good for | Note |
|---|---|---|
| Pipe | Related processes, one direction | `a \| b` |
| Named pipe (FIFO) | Unrelated processes on one host | `mkfifo` |
| Unix socket | Two directions on one host | nginx to PHP, the Docker API |
| TCP socket | Across machines | Works locally too |
| Shared memory | Very large or very fast data | Needs locks |
| Signal | A simple notice | Carries almost no data |

## Race condition and deadlock
A **race** means that the result depends on timing. Two threads both do `count = count + 1`, starting at 5:

```timeline
Thread A: 0-2 read 5; 4-6 write 6
Thread B: 2-4 read 5; 6-8! write 6
```

Two additions, but the result is 6 and not 7. A lock (mutex) around the read and the write fixes it.

A **deadlock** is a circle of waiting:

```graph
node Thread 1 0 0
node Lock B 1 0
node Thread 2 1 1
node Lock A 0 1
Thread 1 -> Lock B: waits for
Lock B -> Thread 2: held by
Thread 2 -> Lock A: waits for
Lock A -> Thread 1: held by
```

It needs four conditions together: only one holder at a time, holding one lock while waiting for another, no forced release, and a circle. Break one of them. The usual way is to take locks **in the same order** everywhere.

> Common mistake: calling every slow program "deadlocked". A deadlocked process normally uses no CPU and makes no progress. A process at 100% CPU is in a loop or is busy.

```real
Where: A video platform's worker server that converts uploads. Many processes share the cores and the memory, and each conversion reads large files through the page cache.
Problem: The service gets slower over the day, although CPU use is low. `vmstat` shows steady `si` and `so`, because the working memory of all jobs together is larger than the RAM, and pages move to disk and back.
Fix: Run fewer jobs in parallel, so that all of them fit into memory. Give each job a memory limit with a cgroup, and alert on major page faults and on memory pressure, not only on "free".
Problem: Website requests on the same machine become slow whenever a batch of conversions starts. The two kinds of work compete for the same cores, and the scheduler treats them equally.
Fix: Start batch work with a low priority (`nice -n 10`) or a small `CPUWeight=` in systemd. If that is not enough, move it to its own servers.
Story: LinkedIn described a search index that grew in memory while the kernel counted too little page cache for its cgroup after a restart. The limit never triggered, the host began to swap and stopped responding. They set a limit on the parent cgroup and added monitoring of the index size. | https://www.linkedin.com/blog/engineering/data-streaming-processing/overcoming-challenges-with-linux-cgroups-memory-accounting
```

@@lesson SSH keys, your own systemd service and basic hardening
Many practical tasks are "here is a fresh server, put this app on it". This lesson goes through it.

## How a key login works
You have two files. The **private key** stays on your laptop. The **public key** is copied to the server.

```seq
Client -> Server: connect, agree on encryption
Server --> Client: host key and signature
note: Client compares it with known_hosts
Client -> Server: I want to use this public key
note: Server looks in authorized_keys
Client -> Server: signature made with private key
Server --> Client: signature is valid, welcome
```

The private key never leaves the laptop. There are two checks: the server proves who it is, then the user does.

```bash
ssh-keygen -t ed25519 -C "asha laptop"    # create the pair, set a passphrase
ssh-copy-id asha@203.0.113.10             # append the public key on the server
ssh asha@203.0.113.10
```

Short names go into `~/.ssh/config`:

```bash
Host db1
    HostName 10.0.2.15
    User asha
    ProxyJump bastion
```

Now `ssh db1` goes through the bastion by itself. **ProxyJump** is safer than copying your private key to the bastion.

## A service of your own
Put this in `/etc/systemd/system/myapp.service`:

```bash
[Unit]
Description=My API
After=network-online.target
Wants=network-online.target

[Service]
User=myapp
WorkingDirectory=/opt/myapp
EnvironmentFile=/etc/myapp.env
ExecStart=/usr/bin/node server.js
Restart=on-failure
RestartSec=5
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload          # read the new file
sudo systemctl enable --now myapp     # start now and at every boot
journalctl -u myapp -f
```

What an interviewer asks about it:

- **Why `User=`?** A hacked app should not be root.
- **`start` or `enable`?** `start` runs it now. `enable` only makes it start at boot. You usually want both.
- **Does `After=` start the other service?** No, it only sets the order. `Wants=` or `Requires=` pulls it in.
- **Why no `&` in ExecStart?** systemd must follow the main process. Run it in the foreground.

**When is the service "started"?** This is the most common misunderstanding, and `Type=` decides it:

| Type | systemd says "started" when | Use for |
|---|---|---|
| `simple` (default) | The process was forked, even before the program is loaded | Simple programs. A wrong path is noticed only afterwards |
| `exec` | The program was really executed | Better than simple in most cases |
| `notify` | The program itself says "ready" | Servers that need time to load. The best choice if the program supports it |
| `forking` | The first process ends and leaves a background process | Old daemons |
| `oneshot` | The program has finished | Setup steps, jobs of a timer |

So with `simple`, a service that is ordered `After=myapp.service` can start before your app listens on its port. That is a race that appears "only sometimes at boot". Let the client retry in any case.

**What does `systemctl stop` do?** Each service lives in its own cgroup, so systemd knows all its processes, also grandchildren. It runs `ExecStop=` if there is one, sends SIGTERM to **all** processes in the cgroup, waits up to `TimeoutStopSec=` (90 seconds by default), and sends SIGKILL to those that remain.

```seq
You -> systemd: systemctl stop myapp
systemd -> All processes in the cgroup: SIGTERM
note: up to TimeoutStopSec for a clean end
systemd -> All processes in the cgroup: SIGKILL, if any are left
systemd --> You: inactive, or failed (timeout)
```

```graph
node inactive 0 0
node activating 1 0
node active 2 0
node auto-restart 1 1
node failed 2 1 bad
inactive -> activating: start
activating -> active: ready
active -> auto-restart: crash
auto-restart -> activating: RestartSec
auto-restart -> failed: too many tries
```

By default systemd gives up after 5 starts within 10 seconds, with the message "start request repeated too quickly". `RestartSec=5` spreads the tries, so with this file it keeps trying.

## Basic hardening
1. Create a normal user with sudo. Log in with a key.
2. In the SSH configuration, set `PasswordAuthentication no` and `PermitRootLogin no`.
3. Check with `sudo sshd -t`, reload the service, and **test in a second terminal before you close the first**.
4. Open only the needed ports.
5. Install security updates automatically.

```bash
sudo ufw default deny incoming
sudo ufw allow 22/tcp          # BEFORE enabling, or you lock yourself out
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status numbered
```

`ufw` is a simple front end on Ubuntu for the kernel's packet filter. RHEL systems use `firewalld`.

**Trap**: ports published by Docker can be reachable although ufw denies them, because Docker adds its own rules. Publish on `127.0.0.1:8080:80` if only the host should reach it.

## Enough vim to survive
On a bare server, vim or vi may be the only editor.

| Keys | Action |
|---|---|
| `i`, then `Esc` | Insert text, then go back to normal mode |
| `:w`, `:q`, `:wq`, `:q!` | Save, quit, both, quit without saving |
| `/text`, `n` | Search, next match |
| `dd`, `u` | Delete a line, undo |
| `gg`, `G` | First line, last line |

> For a file in `/etc`, use `sudoedit file` instead of `sudo vim file`. The editor then runs as you, not as root, and only the copy back uses root rights.

```real
Where: A side project on a rented server with a public address. Within a short time the log shows login attempts for `root`, `admin` and `test` from unknown addresses, although nobody knows about the project.
Problem: `/var/log/auth.log` is full of failed logins, and one old account still has a simple password. It needs only one correct guess, and automatic programs try many of them each hour.
Fix: Allow keys only, forbid root login, and list accounts that have a login shell. Better still, open port 22 only for a VPN or a bastion. A tool such as fail2ban reduces the noise but does not replace keys.
Problem: A laptop is stolen, and its key opens twelve servers. Nobody knows in which `authorized_keys` files it is, so nobody can say when the danger is over.
Fix: Protect keys with a passphrase, manage the key files with a configuration tool, and add a comment with owner and device to each key. Then removing one key is a single change.
Story: On 29 March 2024 Andres Freund reported a backdoor in xz 5.6.0 and 5.6.1. He had noticed that SSH logins used a lot of CPU and were slower than normal. sshd does not use xz directly, but some distributions link it to libsystemd, which does. | https://www.openwall.com/lists/oss-security/2024/03/29/4
```

@@lesson Mock interview: Linux
Read the bold question, answer aloud, then compare. Say what you would check and why, not only the name of a command.

## Chain 1: a one-liner that grows
**Interviewer: Here is an nginx access log. Show me which URLs return the most 5xx errors.**
Column 9 is the status and column 7 is the path in the common format:

```bash
awk '$9 ~ /^5/ {print $7}' access.log | sort | uniq -c | sort -rn | head
```

**One URL has 200 errors and another has 50. Which one is worse?**
I cannot say without the total. 200 of 1 million is less serious than 50 of 60. So I calculate the rate:

```bash
awk '{t[$7]++} $9 ~ /^5/ {e[$7]++}
     END {for (u in t) if (e[u]) printf "%.1f%% %d/%d %s\n", 100*e[u]/t[u], e[u], t[u], u}' access.log | sort -rn
```

**The older logs are compressed. Do you unpack them?**
No. `zcat access.log.*.gz | awk ...` reads them as a stream and needs no extra disk space.

**Now follow it live. You run `tail -F access.log | grep " 500 " | awk '{print $7}'` and see nothing for minutes. Why?**
Buffering. When grep writes to a pipe and not to a terminal, it collects output in a block, often 4 KB or more. `grep --line-buffered` writes each line at once.

*A weak answer* opens the file in an editor, or knows the pipeline by heart but cannot say what `$9` is.

## Chain 2: the process that will not die
**Interviewer: You ran `kill 4321` and the process is still there. What now?**
`kill` sends SIGTERM, which the program can handle or ignore. It may still be closing down. I wait a few seconds and look at its log and state: `ps -o pid,ppid,stat,wchan,cmd -p 4321`.

**You use `kill -9` and it is still in the list.**
Then the state tells me why. `Z` means it is already dead and the parent has not collected it. `D` means it is stuck in the kernel, usually waiting for storage, and the signal waits until that ends.

**It is D, and the files are on NFS.**
The file server or the network to it is probably down. I check it with `dmesg` and a connection test to the server. Many NFS waits can be ended with SIGKILL since Linux 2.6.25, so `kill -9` often works here. This one is stuck in a place that is not killable. When NFS returns, the process continues or dies. If it never returns, I may have to unmount by force or reboot.

**Why not always start with `kill -9`?**
The program gets no chance to finish writes, remove lock files or tell its child processes. I could turn a stop into data damage.

*A weak answer* repeats `kill -9` with more and more force.

## Chain 3: permission denied
**Interviewer: `/srv/app/config.yml` has mode 644, but the app gets "Permission denied" when reading it. How?**
644 only speaks about the file. The app also needs `x` on every folder of the path. I run `namei -l /srv/app/config.yml` and check which user the app runs as.

**A colleague suggests `chmod -R 777 /srv/app`.**
No. Then any user or hacked process can change the code and read the secrets. It also makes normal files executable. I would give a group access: `chgrp -R app`, then `chmod -R g+rX`. The capital `X` adds execute only to folders and to files that already have it.

**The folder permissions are correct and it still fails.**
Then I look past the classic bits: SELinux or AppArmor (`ls -Z`, the audit log), an ACL (`getfacl`), or the service's own limits in systemd, such as `ProtectHome=`.

**New files made by one team member cannot be edited by the others.**
The files get the member's own main group. I set setgid on the shared folder with `chmod g+s`, and a umask of 002 so that the group may write.

*A weak answer* is 777, or "use sudo".

## Chain 4: the memory question
**Interviewer: A server has 32 GB of RAM and `free` shows 300 MB free. Your manager wants to buy more. Do you agree?**
Not yet. I look at "available". Linux fills spare RAM with cached file data and gives it back when programs need it.

**How would you know that memory really is short?**
Available is low, `vmstat` shows steady `si` and `so`, there are major page faults, or `dmesg` shows OOM kills. Newer kernels also report memory pressure in `/proc/pressure/memory`.

**The host has 20 GB available, but one container is killed with code 137. How can that be?**
The container has its own cgroup limit. It reached that limit, so the kernel killed it, whatever the host had left. I confirm with `docker inspect` and look at the `OOMKilled` field.

**Would you raise the limit?**
Only after I look at the graph. If memory grows without end, a higher limit only delays the crash, so I look for the leak. If it is flat and close to the limit, I raise it. For Java or Node I also check that the heap setting fits below the limit.

*A weak answer* says "free is low, so add RAM".

## Chain 5: review my script
**Interviewer: A cleanup script contains these two lines. What do you think?**

```bash
cd $1
rm -rf $2/*
```

It is dangerous. If `cd` fails, the script continues in the wrong folder. Worse, if `$2` is empty, the second line becomes `rm -rf /*`.

**Does putting quotes around the variables fix it?**
Quotes fix names with spaces. They do not fix the empty value: `"$2"/*` with an empty `$2` is still `/*`. I need a check:

```bash
#!/usr/bin/env bash
set -euo pipefail
base="${1:?usage: clean.sh BASE SUBDIR}"
sub="${2:?usage: clean.sh BASE SUBDIR}"
cd -- "$base"
rm -rf -- "./$sub"/*
```

`:?` stops the script when the value is missing **or empty**. `set -u` alone would not catch an empty string.

**Is it safe now?**
Safer. Someone can still pass `..` as the second argument. If the arguments come from outside, I compare them with a list of allowed names.

**How would you test it?**
First with `echo rm` in place of `rm`, then in a temporary folder made by `mktemp -d`, with names that contain spaces. ShellCheck also finds the missing quotes.

*A weak answer* only comments on the style.

## Chain 6: slow after the deploy
**Interviewer: Ten minutes after a deploy the site is slow. Load average is 40 on 8 cores. What do you do first?**
I ask how many users are affected. If the timing clearly fits the deploy, I roll back first and keep one server for analysis.

**The rollback takes 15 minutes. Meanwhile you look: the CPU is 85% idle.**
Then the load comes from processes that wait in state D, not from computing. I list them with `ps -eo stat,pid,wchan,cmd | grep '^D'` and check the disk with `iostat -xz 1`.

**`iostat` shows a full disk queue with many writes. Which process?**
`pidstat -d 1` or `iotop` shows writes per process. After a deploy I would guess that debug logging was left on.

**It is the log. Can you fix it without the rollback?**
If the log level can be changed at runtime, yes. I must not delete the open log file, because that frees nothing. After the incident I want log limits, an alert on disk wait, and the log level as part of the deploy check.

*A weak answer* reads "load 40" and says "we need more CPU".

@@lesson Incident walk-through: from the alert to the fix
"Tell me about an incident" and "the site returns 502, what do you do?" need the same skill: a calm order of steps. The names and numbers here are made up, but the commands and the pattern are real.

```flow
Alert > Scope > Protect users > Find the cause > Fix > Prevent
```

The system: Nginx passes requests to an application on port 3000. The application calls a payment service.

```graph
node Users 0 0 user
node Nginx 1 0
node shop app :3000 2 0 bad
node Payment API 3 0
Users -> Nginx: HTTPS
Nginx -> shop app :3000: proxy
shop app :3000 -> Payment API: HTTPS
```

## 14:02 Alert, scope, protection
The alert says: "5xx rate is 12% on the shop". Before you open a terminal, ask three questions.

1. **Who is affected?** The errors come from one of three servers, `web-2`.
2. **Since when?** They started slowly at about 13:15.
3. **What changed?** `web-2` got version 2.14 at 12:30, as the first server.

So you take `web-2` out of the load balancer. Users are fine now, and you still have a sick server to examine. Do not restart it yet, because a restart deletes the evidence.

## 14:06 Follow the request
Start at the outside and move inwards.

```bash
$ sudo tail -1 /var/log/nginx/error.log
... upstream timed out (110: Connection timed out) while reading response
header from upstream, upstream: "http://127.0.0.1:3000/cart"
```

Nginx is healthy. The application does not answer. (A stopped application would give "connect() failed (111: Connection refused)".)

```bash
$ systemctl is-active shop
active
$ journalctl -u shop --since "14:00" -n 1 --no-pager
... shop[2310]: open /opt/shop/views/cart.html: too many open files
```

The process runs but cannot open anything. Compare the use with the limit:

```bash
$ sudo ls /proc/2310/fd | wc -l
4096
$ sudo grep "open files" /proc/2310/limits
Max open files            4096                 4096                 files
```

## 14:10 What are these 4096 files?
Sockets are files too, so count the TCP states:

```bash
$ ss -tan | awk 'NR>1 {print $1}' | sort | uniq -c | sort -rn
   3987 CLOSE-WAIT
     61 ESTAB
     14 TIME-WAIT
      6 LISTEN
$ ss -tan state close-wait | awk 'NR>1 {print $4}' | sort | uniq -c
   3987 10.0.5.20:443
```

`CLOSE-WAIT` means: the **other side** closed the connection, and **our** program has not closed its end. All of them go to the payment service.

```seq
Payment API -> App: FIN (I am done)
App --> Payment API: ACK
note: the socket is now in CLOSE-WAIT
note: the app must call close(), but never does
note: one file descriptor is lost for each call
```

| Many sockets in | Meaning | Look at |
|---|---|---|
| `CLOSE-WAIT` | Our code does not close | The application |
| `TIME-WAIT` | We closed first; the kernel waits 60 seconds | Usually normal, reuse connections |
| `SYN-SENT` | No answer to our connect | Firewall, or the other host is down |

## 14:15 Cause and fix
The comparison of 2.13 and 2.14 shows a new retry around the payment call. On an error, the code returns early and forgets to close the response. That also explains the slow start: only failed calls leak.

```bash
$ sudo sh -c 'ss -tanp > /root/inc-ss.txt; lsof -p 2310 > /root/inc-lsof.txt'
$ sudo ln -sfn /opt/shop/releases/2.13 /opt/shop/current
$ sudo systemctl restart shop
$ curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/health
200
```

Save the evidence, go back to 2.13, check from the inside, and put `web-2` back. Then watch the number of descriptors for a while.

**Common mistake**: raising the limit to 100,000 and closing the ticket. The leak then needs a day instead of an hour, and the next crash comes at night.

You can calculate this. Between 12:30 and 13:15, in 45 minutes, about 4,000 descriptors were lost:

- Rate: 4,000 / 45 = about 89 per minute.
- With a limit of 100,000: 100,000 / 89 = 1,124 minutes, which is nearly **19 hours**. The deploy at 12:30 then fails at about 7 the next morning.

The same calculation is a good alert. Take two samples of the count, get the rate, and warn when "limit reached in less than 12 hours", long before 70% is reached.

**Which descriptors leak?** Sort them by kind, and compare two moments. The kind points to the code:

| Kind that grows in `/proc/PID/fd` | Usual cause |
|---|---|
| `socket:` in CLOSE-WAIT | A response or connection is not closed on the error path |
| `socket:` in ESTAB | A new client object per request, each with its own connection pool |
| The same file name many times | `open()` without close, often in an error path |
| `pipe:` | Child processes are started, and their output is never closed |
| `anon_inode:[eventpoll]` | A new event loop or HTTP client is created per request |

A child process inherits every open descriptor that is not marked **close-on-exec** (`O_CLOEXEC`). So a small helper program can keep the port or a deleted log open after the parent has stopped, and the restart fails with "Address already in use". Python marks new descriptors this way since version 3.4. In C, pass the flag yourself.

## The next day
Write a short report without blame: what users saw, the timeline, the cause, what helped, what was slow. Then add actions with an owner:

- close the response in every path, with a test for the error case
- a graph and an alert for open descriptors, at 70% of the limit
- keep the first server on a new version for longer before the others follow

> In the interview, say it in this order: impact, scope, protect users, evidence, cause, fix, prevention. Many candidates start with the cause.

```real
Where: Any service that keeps connections to others: a payment app talking to banks, or an API with a pool of database connections. Files, sockets and threads are all counted, and each count has a limit that nobody sees until it is reached.
Problem: The service works for hours after a deploy and then fails suddenly, on all servers at nearly the same time. CPU and memory look normal, so the first graphs show nothing.
Fix: Put "used compared with the limit" on a graph for descriptors, threads and connections. Roll out in steps, so that a slow leak hits one server first. Restarting buys time, but save the evidence before you do it.
Story: On 25 November 2020 Amazon added a small amount of capacity to the front-end servers of Kinesis. Each server keeps threads for all the others, so every one of them passed the maximum number of threads that the operating system allowed. | https://aws.amazon.com/message/11201/
```

@@lesson Deploying a web app on a fresh server: Nginx, TLS and releases
The SSH lesson gave you a user with a key, a firewall and a systemd unit. This lesson puts a real website in front of it. The task is popular, because it touches everything: network, permissions, services and logs.

## The target picture
```graph
node Browser 0 0 user
node Nginx :443 1 0
node App :3000 2 0
node Database 3 0 store
node Static files 2 1 store
Browser -> Nginx :443: HTTPS
Nginx :443 -> App :3000: HTTP, local
App :3000 -> Database: SQL
Nginx :443 -> Static files: /assets
```

**Why Nginx in front?** It handles TLS, serves files quickly, protects the app from slow clients, and may use port 443. The app runs as a normal user on port 3000 and listens on `127.0.0.1` only, so nobody can go around Nginx.

## Step 1: DNS and firewall
Point an A record to the server and check it with `dig +short shop.example.com`. Open ports 80 and 443. Port 80 is needed for the redirect to HTTPS, and often for the certificate check.

## Step 2: Nginx as a reverse proxy
File `/etc/nginx/sites-available/shop` (Debian and Ubuntu), with a link in `sites-enabled`:

```bash
server {
    listen 80;
    server_name shop.example.com;

    location /assets/ {
        root /opt/shop/current/public;
    }
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Without the headers, the app sees every visitor as `127.0.0.1` and believes that each request is plain HTTP.

```bash
sudo ln -s /etc/nginx/sites-available/shop /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx     # test first, then reload
```

`reload` keeps running connections. `restart` drops them, and if the config is broken, Nginx stays down.

## Step 3: TLS
```bash
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d shop.example.com      # gets the certificate, edits the config
sudo certbot renew --dry-run                  # test the renewal now
systemctl list-timers | grep certbot          # is the timer active?
```

Certbot shows a certificate authority that you control the name, installs the certificate and can add the redirect. Certificates are short-lived, so the **renewal** matters more than the first setup. Check the end date from outside, as a visitor sees it:

```bash
echo | openssl s_client -connect shop.example.com:443 \
  -servername shop.example.com 2>/dev/null | openssl x509 -noout -enddate
```

## Step 4: Releases you can undo
Do not copy new files over old ones. Give each version its own folder and move a link:

```tree
/opt/shop
  releases
    2.13 | still there for a rollback
    2.14
  current | symlink to releases/2.14
/etc/shop.env | settings and secrets, not part of a release
/var/lib/shop/uploads | user data, not part of a release
```

```bash
sudo mkdir -p /opt/shop/releases/2.14
sudo tar -xzf shop-2.14.tar.gz -C /opt/shop/releases/2.14
sudo ln -sfn /opt/shop/releases/2.14 /opt/shop/current
sudo systemctl restart shop
curl -fsS http://127.0.0.1:3000/health || echo "roll back"
```

A rollback is the same `ln` with 2.13 and a restart. `-n` matters: without it, `ln` follows the old link and creates a new link **inside** the old release.

Database changes do not go back with the link. So a new version should only add columns that the old version can ignore.

## Step 5: Check from the inside to the outside
| Test | If it fails |
|---|---|
| `curl http://127.0.0.1:3000/health` | The app: `journalctl -u shop` |
| `curl -H "Host: shop.example.com" http://127.0.0.1/` | Nginx: `nginx -t`, error log |
| `curl https://shop.example.com/` on your laptop | DNS, firewall or certificate |
| Reboot once, then test again | `systemctl enable` was forgotten |

| Status | Usual meaning |
|---|---|
| 502 | Nginx gets no valid answer: app stopped, wrong port |
| 504 | The app is too slow |
| 403 on files | Nginx user cannot read the folder |
| 413 | Upload larger than `client_max_body_size` (1 MB by default) |

**Follow-up**: "How do you deploy without a short outage?" A restart on one server always has a small gap. Use two copies of the app and restart one after the other, or several servers behind a load balancer.

```real
Where: A clinic's website with an appointment form, on a single server. The setup took one afternoon, and then nobody logged in for three months, which is about the lifetime of its certificate.
Problem: On a Monday morning every visitor gets a full-page browser warning. The certificate has expired. The renewal job has failed for weeks, because somebody closed port 80 "for security".
Fix: Test with `certbot renew --dry-run` after every firewall change. Monitor the end date from **outside** and alert 14 days before. If your tool does not reload Nginx by itself, add a deploy hook, or the old certificate stays in memory.
Story: On 7 March 2024 tailscale.com was down for about 90 minutes because its certificate had expired. Extra DNS records for an IPv6 proxy stopped the automatic renewal at the hosting provider, and the monitoring checked only over IPv6, where the proxy had a valid certificate. | https://tailscale.com/blog/tls-outage-20240307
```

@@lesson Git and the shell in daily work
Interviewers often move from Linux to Git, because both show how you work every day. They rarely ask for exotic options. They ask: "you made this mistake, now what?"

## Four places
```graph
node Working folder 0 0
node Staging area 1 0
node Local repo 2 0 store
node Remote repo 3 0 store
Working folder -> Staging area: git add
Staging area -> Local repo: git commit
Local repo -> Remote repo: git push
```

`git fetch` downloads new commits but does not touch your files. `git pull` is a fetch followed by a merge or a rebase.

## Merge or rebase?
Your branch has F1 and F2. Meanwhile, main got M1.

```cells
main: A, B, M1
feature: A, B, F1, F2
Merge main into feature: A, B, F1, F2, M1, *merge commit
Rebase feature on main: A, B, M1, *F1 new, *F2 new
```

- **Merge** keeps the history as it happened and adds a commit with two parents.
- **Rebase** writes your commits again on top of main. The history is straight, but the commits have **new ids**.

> Rule: rebase only commits that nobody else uses. If you must push your own rebased branch, use `git push --force-with-lease`. It refuses if somebody else pushed in the meantime.

## Undo, from harmless to dangerous
| Situation | Command |
|---|---|
| Discard a change in one file | `git restore file` (the change is lost) |
| Remove a file from staging | `git restore --staged file` |
| Fix the last commit, not pushed | `git commit --amend` |
| Undo the last commit, keep the changes | `git reset --soft HEAD~1` |
| Undo a commit that is already **pushed** | `git revert abc123` |
| Put work aside for a moment | `git stash`, later `git stash pop` |

`revert` adds a new commit that does the opposite, so other people have no problem. `reset` moves the branch back, which is wrong for shared history.

**"I ran `git reset --hard` and lost three commits."** They still exist for a while. The **reflog** lists where HEAD was:

```bash
$ git reflog
1d0269a HEAD@{0}: reset: moving to HEAD~3
71f0ddb HEAD@{1}: commit: c8
$ git reset --hard 71f0ddb        # the three commits are back
```

Changes that were never committed or staged cannot be saved this way. So commit often.

## Which commit broke it?
`git bisect` does a binary search. With 1000 commits, it needs about 10 tests.

```bash
git bisect start HEAD v2.13          # bad version, good version
git bisect run ./check.sh            # exit 0 = good, 1 = bad
git bisect reset                     # go back to your branch
```

```cells
Commits 1 to 8: 1 good, 2, 3, *4 good, 5, 6, 7, 8 bad
Next test: 1, 2, 3, 4 good, 5, *6 bad, 7, 8
Last test: 1, 2, 3, 4, *5 good, 6 first bad, 7, 8
```

Other searches: `git log -S'max_retries'` finds commits that added or removed this text, and `git blame -L 40,60 file` shows who last changed some lines. Read the commit message before you ask the author.

## A secret in a commit
Someone committed `.env` with a password and pushed it. Deleting the file in a new commit does **not** help, because the old commit still has it.

1. **Change the password now.** Treat it as known.
2. Check the logs for use of the old one.
3. Then clean the history with a tool such as `git filter-repo`, and tell everybody to clone again.
4. Add `.env` to `.gitignore`, and a scanner to the build.

## Faster in the shell
| Keys or command | Effect |
|---|---|
| `Ctrl+R` | Search the command history |
| `Ctrl+A`, `Ctrl+E`, `Ctrl+W` | Start of line, end of line, delete a word |
| `!!`, `sudo !!` | Repeat the last command, now with sudo |
| `Alt+.` | Insert the last argument of the previous command |
| `cd -` | Back to the previous folder |
| `diff <(cmd1) <(cmd2)` | Compare the output of two commands |
| `cmd \| tee out.txt` | See the output and save it |
| `watch -n 2 'ss -s'` | Repeat a command every 2 seconds |

Keep small helpers in `~/.bashrc`, for example `alias gs='git status -sb'`. Do not type passwords on the command line: they stay in the history, and other users can see them in `ps`.

```real
Where: A team of eight developers with one repository and twenty merges a day. On Friday at 5 pm the checkout calculates a wrong total, and forty commits went live since the last good release.
Problem: Reading forty changes takes hours, and two people already suspect the wrong commit. Customers pay wrong amounts in the meantime, and each guess costs another build and another test.
Fix: Roll back or `git revert` the release first. Then write a five line script that shows the wrong total and give it to `git bisect run`. About six tests find the commit. Small commits make the answer useful.
Problem: A key for a cloud account was pushed "only to the private repository", and many laptops, build servers and former colleagues have a copy of it.
Fix: Replace the key at once, then clean up. Use short-lived credentials where possible, turn on secret scanning, and require two-factor login for the repository. Check the cloud logs for unknown use of the old key.
Story: The US Federal Trade Commission wrote that in 2016 intruders used an access key, which an Uber engineer had posted on a code-sharing website, to download unencrypted files from Uber's cloud storage. They held 25 million names and email addresses, among other data. | https://www.ftc.gov/news-events/press-releases/2018/04/uber-agrees-expanded-settlement-ftc-related-privacy-security
```

@@lesson Backups and restore: a plan that works on a bad day
A backup is only a wish until you have restored it. Interviewers like this topic, because a good answer shows experience.

## Two numbers decide the plan
- **RPO**, recovery point objective: how much data may we lose? With one backup per night, up to 24 hours.
- **RTO**, recovery time objective: how long may we be down while we restore?

A backup runs at 2:00. The disk dies at 15:00, and the restore takes three hours:

```timeline
unit h
Data: 0-2 safe; 2-15! lost: 13 hours
Site: 0-15 works; 15-18! down: 3 hours
```

Ask for these numbers before you choose a tool. A blog can lose a day. An order system cannot.

## What to save, and where
- the database
- uploaded files
- configuration and secrets in `/etc` (encrypted)
- **not** the code and packages, which come from Git and the package manager

The **3-2-1 rule**: three copies, on two kinds of storage, one of them in another place. Today, add one copy that cannot be changed or deleted for some weeks, because an attacker with admin rights deletes backups first.

```graph
node Server 0 0.5
node Local copy 1 0 store
node Other region 2 0.5 store
Server -> Local copy: every night
Local copy -> Other region: encrypted, locked
```

## What is not a backup
| Thing | Why not |
|---|---|
| RAID | Protects against a dead disk, not against `rm` |
| A database replica | Copies your mistake within a second |
| `rsync --delete` to one folder | The next run deletes the good copy too |
| A snapshot on the same account | Gone if the account or the disk system is gone |

## A small script, read critically
```bash
#!/usr/bin/env bash
set -euo pipefail

src="${1:?usage: backup.sh SOURCE_DIR TARGET_DIR}"
dst="${2:?usage: backup.sh SOURCE_DIR TARGET_DIR}"
name="$(basename "$src")-$(date +%F)"

tar -czf "$dst/$name.tmp" -C "$(dirname "$src")" "$(basename "$src")"
tar -tzf "$dst/$name.tmp" > /dev/null          # can it be read back?
mv "$dst/$name.tmp" "$dst/$name.tar.gz"        # only a complete file gets the real name
( cd "$dst" && sha256sum "$name.tar.gz" > "$name.sha256" )
find "$dst" -type f -name "$(basename "$src")-*" -mtime +14 -delete
```

Points to mention:

1. If `tar` fails, the script stops. It does not reach the `find` line, so old good backups are not deleted while new ones fail.
2. The `.tmp` name makes sure that nobody uses half a file.
3. The checksum shows later whether the file changed during the copy.

Run it from a systemd timer, and send a "success" message to your monitoring as the last step. **No message means an alert.**

## Databases are different
Do not copy the data folder of a running database with `tar`. The files change during the copy, so the result is inconsistent. Use its own tools:

```bash
pg_dump -Fc shop > shop.dump            # logical copy of one database
createdb shop_test
pg_restore -d shop_test shop.dump       # restore into a NEW database
```

| Method | RPO | Note |
|---|---|---|
| Nightly `pg_dump` | Up to 24 hours | Simple, slow to restore when large |
| Base backup plus archived WAL | Minutes or less | **Point-in-time recovery**: restore to 14:31, just before the mistake |

For uploads and a database together, save the database first and the files second. Then every file named in the database exists in the backup, if files are not deleted in between.

## The restore drill
Once a month, on an empty machine and with a stopwatch:

1. Fetch the newest backup, using only the written instructions.
2. Check the checksum and restore.
3. Compare: number of rows, newest record, open three uploaded files.
4. Write down the time. Is it below the RTO?

A drill finds the usual surprises: nobody has the encryption key, the dump is empty, or the restore takes nine hours.

**Follow-up**: "You deleted the wrong folder one minute ago. What first?" Stop everything that writes to the disk or runs the next backup. Then look whether a process still holds the files open, and only then restore, to a **different** folder.

```real
Where: An accounting service for small shops. Its customers must keep invoices for years, and one engineer looks after the database, the uploads and the backups next to other work.
Problem: The backup job reports "OK" each night, but the files are 0 KB, because the password of the dump user was changed in spring. The team finds out on the day it needs the data.
Fix: Check the result, not the exit code alone: size compared with yesterday, a test restore by a scheduled job, and the age of the newest record. Alert when the message is missing. Let a colleague run the drill, not the author.
Story: On 31 January 2017 a GitLab engineer removed the data folder of the primary database, believing it was the secondary. The pg_dump backups had failed unnoticed because of a wrong version, and the failure emails were rejected. A snapshot about six hours old saved the site, and the data created after it was lost. | https://about.gitlab.com/blog/2017/02/10/postmortem-of-database-outage-of-january-31/
```

@@lesson Open files inside the kernel: descriptors, inodes and name lookups
"Everything is a file" becomes useful when you know what the kernel stores for each file. This lesson follows `open`, `read` and `rm`. It explains full disks with no visible files, logs written to the wrong place, and lookups that get slow. How the data itself travels through the page cache to the disk is in the topic Storage Engines.

## Three tables
```graph
node Process A: fd 3 0 0
node Process A: fd 5 0 1
node Child of A: fd 5 0 2
node Open file 1 1 0
node Open file 2 1 1.5
node Inode 4711 2 0.5 store
Process A: fd 3 -> Open file 1
Process A: fd 5 -> Open file 2
Child of A: fd 5 -> Open file 2: after fork
Open file 1 -> Inode 4711: offset 3
Open file 2 -> Inode 4711: offset 900
```

| Table | One per | Holds |
|---|---|---|
| **File descriptor table** | Process | A small number, and a pointer to an open file. Also the flag close-on-exec |
| **Open file** (the manuals say "open file description") | Call of `open()` | The current **offset**, the mode, flags such as append |
| **Inode** | File on disk | Owner, mode, size, times, number of names, where the data blocks are |

Why three? Because different things must be shared. Two programs that open the same file need the same data, but each its own position. A parent and its child after `fork()` need the **same** position, or their output would overwrite each other.

This C program shows both cases:

```c
#include <stdio.h>
#include <fcntl.h>
#include <unistd.h>
#include <sys/stat.h>
#include <sys/wait.h>

int main(void) {
    char a[4] = {0}, b[4] = {0}, c[4] = {0};
    struct stat s;

    int w = open("demo.txt", O_CREAT | O_TRUNC | O_WRONLY, 0644);
    if (write(w, "ABCDEFGHI", 9) != 9) return 1;
    close(w);

    int fd1 = open("demo.txt", O_RDONLY);
    int fd2 = open("demo.txt", O_RDONLY);   /* second open: own offset */
    if (fork() == 0) {                      /* child: shares fd1's offset */
        if (read(fd1, a, 3) != 3) return 1;
        _exit(0);
    }
    wait(NULL);
    if (read(fd1, b, 3) != 3 || read(fd2, c, 3) != 3) return 1;
    printf("parent after child, same open: %s\n", b);
    printf("second open:                   %s\n", c);

    unlink("demo.txt");                     /* the name goes, the file stays */
    fstat(fd1, &s);
    printf("links %ld, size %ld, still open\n", (long)s.st_nlink, (long)s.st_size);
    if (read(fd1, a, 3) != 3) return 1;
    printf("read after unlink:             %s\n", a);
    return 0;                               /* exit closes all: now it is freed */
}
```

It prints (Ubuntu 24.04):

```bash
parent after child, same open: DEF
second open:                   ABC
links 0, size 9, still open
read after unlink:             GHI
```

The child read `ABC` through the shared open file, so the parent continues at `D`. The second `open()` starts at the beginning. After `unlink`, the file has **0 names** and can still be read.

## open(), step by step
`open("/srv/shop/app.log", O_RDONLY)`:

1. The kernel starts at the root folder and handles one part of the path at a time: `srv`, then `shop`, then `app.log`.
2. For each part, it checks that you have `x` on the folder, and looks for the name in the **dentry cache**.
3. **Hit**: the cache gives the inode at once, with no disk access.
4. **Miss**: the file system reads the folder's blocks, finds "name = inode number", loads the inode into the **inode cache**, and adds a new **dentry** (directory entry) to the cache.
5. The rights of the file itself are checked against the mode you asked for. This happens **only now**. A later `chmod` does not stop a process that has the file open.
6. A new open file is created with offset 0. The **lowest free number** in the descriptor table points to it, and that number is returned.

`read(fd, buf, n)` needs no path. It goes from the number to the open file, takes the offset, copies the bytes from the page cache, and moves the offset. So a rename or a `rm` after the open changes nothing for this process.

## rm does not delete a file
The system call is called `unlink`, and the name is honest:

1. Remove the name from the folder. This is a change of the **folder**, so you need `w` and `x` there.
2. Reduce the link count in the inode by one.
3. If the count is 0 **and** no process has the file open, free the inode and its blocks. If someone has it open, this step waits for the last `close()`.

| Situation | Names | Open | Space freed? |
|---|---|---|---|
| Normal `rm` | 0 | No | Yes, at once |
| `rm` of one of two hard links | 1 | No | No |
| `rm` of a log that is being written | 0 | Yes | No, only after close or restart |
| `mv` inside one filesystem | 1, with another name | Any | Nothing changes, same inode |
| `mv` to another filesystem | New file, old name removed | Any | A real copy, then an unlink |

To empty a log that is open, use `truncate -s 0 app.log` and not `rm`. One detail decides if this works well: a program that opened the log in **append** mode (`O_APPEND`, in the shell `>>`) writes at the new end, which is 0. Without append mode, it continues at its old offset. The file then gets a hole of zeros at the start, and `ls` shows the old size again.

## The name cache has a memory for things that do not exist
A lookup that finds nothing is cached too, as a **negative dentry**: "there is no such file". This makes repeated searches cheap. A shell looks for a command in every folder of `PATH`, and an interpreter tries many folders for each import.

I asked for 200,000 different missing files on a test machine and read `/proc/sys/fs/dentry-state` before and after. The first number counts all entries, the fifth counts the negative ones:

```bash
before: 16824   11625  45  0    2324  0
after:  216824  211626 45  0  202324  0
```

So 200,000 entries for files that never existed. The kernel gives this memory back when programs need it. `free` counts it as part of "available", and `/proc/meminfo` shows it in `SReclaimable`. `slabtop` shows it under the name `dentry`.

Path length costs little when the names are cached. The same test took about 1.3 microseconds for a `stat` of a file, and 2.2 microseconds when it was 20 folders deeper (in Python, so most of it is Python).

## Closing in every path
The kernel closes all descriptors when a process ends. A server does not end, so each path through the code must close, also the path with an error:

```python
def first_line(path):
    with open(path) as f:           # closed at the end of the block, also after an error
        return f.readline()
```

```java
static String firstLine(Path path) throws IOException {
    try (BufferedReader r = Files.newBufferedReader(path)) {   // closed, also after an exception
        return r.readLine();
    }
}
```

```c
/* returns 0 on success. One exit point, so close is never forgotten */
int first_line(const char *path, char *buf, int size) {
    int rc = -1;
    FILE *f = fopen(path, "re");    /* "e" = close-on-exec */
    if (!f) return -1;
    if (fgets(buf, size, f)) rc = 0;
    fclose(f);
    return rc;
}
```

```cpp
std::string first_line(const std::string& path) {
    std::ifstream in(path);         // the destructor closes it (RAII)
    std::string line;
    std::getline(in, line);
    return line;
}
```

In CPython, a file object without `with` is usually closed when its last reference disappears. Do not depend on it: an exception that is stored somewhere, or a reference cycle, keeps it open.

> What it changes in a design: write a new file and rename it, instead of changing a file in place. Readers keep the old inode until they finish, and new readers get the new one. This is why a release by symlink or rename needs no lock.

```real
Where: A print shop's server that receives PDF files, checks for a "stop" file before each job, and writes one log file per customer. It has run for months, and it does more file name lookups than real reading.
Problem: Someone deletes a 60 GB log with `rm` to rescue a full disk. `df` does not change, so they delete more files, and then the logs that the team needs for the analysis are gone too.
Fix: Look for the holder first with `lsof +L1`. Empty the file through the descriptor: `sudo truncate -s 0 /proc/PID/fd/7`. Then make the log rotate and check that the program opens it in append mode.
Problem: After a rotation without a signal, the program writes into `app.log.1` for days. The log shipper follows the new name and sends nothing, so the alert on error messages stays silent.
Fix: Compare the inode that the process holds with the one behind the name: `ls -li app.log` against `sudo stat -Lc %i /proc/PID/fd/7`. Alert when a log has no new line for an unusual time.
Story: Sysdig described a host where one container kept opening files that did not exist. The kernel cached a negative entry for each name: 103 million entries used 20 GB, and the lookups of an unrelated container on the same host became slow. It ran an old kernel, 2.6.32, which did not count this memory for each container. | https://www.sysdig.com/blog/container-isolation-gone-wrong
```

@@lesson Signals from the inside: pending, blocked, handled
`kill` does not kill. It leaves a note for a process, and the process finds the note at a certain moment. This lesson shows when that is, why a signal can get lost, and what a handler may do. The special case of PID 1 in a container is in the topic Containers.

## The life of one signal
```seq
You -> Kernel: kill(4321, SIGTERM)
note: Kernel checks: same user, or root?
Kernel -> Process: set the bit of SIGTERM in "pending"
note: if the process sleeps in a wait that may be interrupted, wake it
Kernel -> Process: on the way back to user code, look at the pending bits
note: blocked? keep it pending. Not blocked: act
Process -> Kernel: handler has ended, restore the old state
```

1. **Generate.** `kill()`, Ctrl+C, a timer, a closed pipe or an illegal memory access creates the signal.
2. **Pending.** The kernel sets one bit in the process. Nothing else happens yet.
3. **Deliver.** Each time a thread returns from the kernel to its own code (after a system call or an interrupt), the kernel checks: is a pending signal not blocked? Then it acts.
4. **Act.** One of three: the **default** action (end, stop, ignore), **ignore**, or your **handler**. For a handler, the kernel saves the registers on the stack and lets the thread continue in the handler function. When the function returns, the thread goes on exactly where it was.

This explains two facts. A process in state D does not return to its own code, so nothing is delivered. And SIGKILL and SIGSTOP cannot be caught, because the kernel acts on them itself and never asks the program.

A signal for a **process** with several threads goes to **one** thread that has not blocked it. You cannot choose which one.

## A bit is not a queue
A normal signal has only one pending bit. Five signals before the delivery are one signal:

```c
#define _GNU_SOURCE
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

static volatile sig_atomic_t normal, realtime;
static void on_usr1(int s) { (void)s; normal++; }
static void on_rt(int s)   { (void)s; realtime++; }
static void on_alarm(int s){ (void)s; }

int main(void) {
    struct sigaction sa = {0};
    sigset_t block;
    char line[256], ch;
    int p[2];

    sa.sa_handler = on_usr1; sigaction(SIGUSR1, &sa, NULL);
    sa.sa_handler = on_rt;   sigaction(SIGRTMIN, &sa, NULL);

    sigemptyset(&block);
    sigaddset(&block, SIGUSR1);
    sigaddset(&block, SIGRTMIN);
    sigprocmask(SIG_BLOCK, &block, NULL);
    for (int i = 0; i < 5; i++) {
        kill(getpid(), SIGUSR1);
        sigqueue(getpid(), SIGRTMIN, (union sigval){0});
    }

    FILE *f = fopen("/proc/self/status", "r");
    while (f && fgets(line, sizeof line, f))
        if (!strncmp(line, "ShdPnd", 6) || !strncmp(line, "SigBlk", 6) || !strncmp(line, "SigCgt", 6))
            fputs(line, stdout);
    if (f) fclose(f);
    sigprocmask(SIG_UNBLOCK, &block, NULL);          /* both are delivered here */
    printf("sent 5 each: SIGUSR1 handled %d, SIGRTMIN handled %d\n", (int)normal, (int)realtime);

    if (pipe(p)) return 1;
    sa.sa_handler = on_alarm; sa.sa_flags = 0;       /* no SA_RESTART */
    sigaction(SIGALRM, &sa, NULL);
    alarm(1);
    if (read(p[0], &ch, 1) == -1) printf("read: %s\n", strerror(errno));
    return 0;
}
```

```bash
ShdPnd:	0000000200000200
SigBlk:	0000000200000200
SigCgt:	0000000200000200
sent 5 each: SIGUSR1 handled 1, SIGRTMIN handled 5
read: Interrupted system call
```

SIGUSR1 was handled **once**. The real-time signals (numbers from `SIGRTMIN`) have a queue, so all five arrived.

**Read the masks.** `/proc/PID/status` shows them for every process, without a debugger. Bit 0 is signal 1. The hexadecimal value `200` is bit 9, so signal 10, SIGUSR1. `200000000` is bit 33, so signal 34, SIGRTMIN.

| Line | Answers |
|---|---|
| `SigPnd`, `ShdPnd` | What waits, for this thread and for the whole process |
| `SigBlk` | What is blocked now |
| `SigIgn` | What is ignored |
| `SigCgt` | What has a handler ("caught") |

Practical use: does the program handle SIGTERM? That is signal 15, bit 14, value `4000`. If this bit is not set in `SigCgt`, there is usually no graceful shutdown, whatever the documentation says. One exception: some programs block the signal and read it with `signalfd` or `sigwait`. Then the bit is in `SigBlk`.

## What a handler may do
A handler can start in the middle of **any** line, also inside `malloc()` or `printf()`, while a lock is held. If the handler then calls `malloc()` too, it waits for a lock that its own thread holds: a deadlock, or damaged memory. Only a short list of functions is **async-signal-safe** (see `man 7 signal-safety`): `write()` is on it, `printf()` and `malloc()` are not.

So there is one good pattern: **the handler sets a flag, and the normal code does the work.**

```python
import signal, time

stopping = False

def on_term(signum, frame):
    global stopping
    stopping = True          # only set a flag; the loop does the work

signal.signal(signal.SIGTERM, on_term)

while not stopping:
    time.sleep(0.2)          # stands for: take one job and finish it
print("clean end: jobs finished, connections closed")
```

```java
import java.util.concurrent.CountDownLatch;

public class Safe {
    static volatile boolean stopping = false;

    public static void main(String[] args) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        // Java has no portable signal handler: SIGTERM starts the shutdown hooks
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            stopping = true;
            try { done.await(); } catch (InterruptedException e) { }
        }));
        while (!stopping) {
            Thread.sleep(200);          // take one job and finish it
        }
        System.out.println("clean end: jobs finished, connections closed");
        done.countDown();               // now the JVM may exit
    }
}
```

```c
#include <signal.h>
#include <stdio.h>
#include <unistd.h>

static volatile sig_atomic_t stopping;
static void on_term(int s) { (void)s; stopping = 1; }

int main(void) {
    struct sigaction sa = {0};
    sa.sa_handler = on_term;            /* no SA_RESTART: blocking calls return */
    sigaction(SIGTERM, &sa, NULL);
    while (!stopping)
        usleep(200000);                 /* take one job and finish it */
    printf("clean end: jobs finished, connections closed\n");
    return 0;
}
```

| | Where your code runs | Watch out for |
|---|---|---|
| C, C++ | In the interrupted thread, in the middle of anything | Only async-signal-safe functions |
| Python | In the **main thread**, between two bytecode instructions | One long call in a C library delays the handler |
| Java | In a new thread, as a shutdown hook | After SIGTERM the JVM ends when all hooks end. It does not wait for `main` by itself |

## Interrupted system calls
If a signal with a handler arrives while the program waits in `read()`, the call can return early with the error `EINTR`. The last line of the output above shows it. With the flag `SA_RESTART`, many calls continue by themselves, but not all: `epoll_wait`, `poll` and `nanosleep` always return. In C, repeat the call. Python has repeated it for you since version 3.5.

## SIGCHLD and the zombie, one step deeper
When a child ends, the kernel frees its memory and files, but keeps the PID, the exit status and the used CPU time. It sends SIGCHLD to the parent. The entry is removed when the parent calls `wait()`:

```bash
$ ps -o pid,ppid,stat,comm -p 2594
    PID    PPID STAT COMMAND
   2594    2587 Z+   python3
$ # after waitpid(2594) in the parent: the entry is gone, the status is 768
```

768 is 3 x 256: the exit code 3 is stored in the higher byte, and the lower bits hold the number of a signal that killed the child.

**The trap**: a parent that calls `wait()` **once** per SIGCHLD leaves zombies, because two children that end together may cause only one signal. The correct handler loops: call `waitpid(-1, ..., WNOHANG)` until there is nothing more to collect.

> What it changes in a design: a signal is a hint and not a message. It can be merged and carries nearly no data. Use it for "stop" and "look again", and use a queue, a socket or a database for everything that must not get lost.

```real
Where: A worker that creates monthly statements for a bank's customers. One job needs up to 40 seconds, and the service is restarted at every deploy.
Problem: The SIGTERM handler closes the database connection directly. Sometimes it interrupts the program in the middle of a query. The process hangs until SIGKILL, and a statement is half written.
Fix: Set only a flag in the handler. The loop checks it between jobs, finishes the current one, closes everything and exits. Set `TimeoutStopSec=60` in the systemd unit, because a job may need 40 seconds.
Problem: A supervisor script starts a helper every few seconds and never collects the exit codes. After weeks, `fork` fails with "Resource temporarily unavailable", although memory and CPU are free.
Fix: Count the zombies with `ps -eo stat | grep -c '^Z'` and find their parent by the PPID. Make the parent call `wait()`. Until then, a restart of the parent clears them, because PID 1 adopts and collects them.
Story: In July 2024 Qualys published regreSSHion, CVE-2024-6387. When a client did not log in within the time limit, the SIGALRM handler of OpenSSH called functions that are not async-signal-safe, such as `syslog()`. With about 10,000 tries on average, an attacker could win this race on glibc-based Linux and run code as root. The mistake was fixed in 2006 and came back in October 2020 when a line was removed. | https://www.qualys.com/2024/07/01/cve-2024-6387/regresshion.txt
```

@@lesson Rights below chmod: ACLs, setuid, capabilities and hardened services
The first lesson covered `rwx`. This one answers the next questions: how can `ping` or `passwd` do what you may not, why can a normal user not use port 80, and how do you run a service so that a hacked process can do little? What containers do with the same tools is in the topic Containers.

## Who is asking? Several numbers, not one
A process carries more than one user number:

| Number | Meaning |
|---|---|
| **Real UID** | Who started it |
| **Effective UID** | Whose rights count for most checks |
| **Saved UID** | An earlier effective UID, so that a program can give up rights and take them back |
| Groups | One main group and a list of extra groups, copied at **login** |

Normally all are the same. The groups are copied at login and then inherited, which is why a new group needs a new login. `id` without a name shows the numbers of your shell. `id asha` reads the files again. If they differ, you have found the reason for "but I am in that group".

## When rwx is not enough: ACLs
The classic bits know one owner and one group. An **ACL** (access control list) adds single users or groups:

```bash
$ setfacl -m u:nobody:r report.txt     # give one more user the right to read
$ ls -l report.txt
-rw-r-----+ ...                        # the + says: there is an ACL
$ getfacl report.txt
user::rw-
user:nobody:r--
group::r--
mask::r--
other::---
```

The **mask** is the upper limit for every entry except the owner and "other". Here is the trap: on a file with an ACL, the group digit of `chmod` changes the **mask** and not the group.

```bash
$ chmod g-r report.txt
$ getfacl report.txt
user:nobody:r--      #effective:---    # the entry is still there and does nothing
mask::---
```

So an innocent `chmod 600` in a deploy script switches off all extra rights, and `getfacl` still lists them. Read the word `#effective`.

A **default ACL** on a folder is inherited by new files, and it replaces the umask. With `umask 027`, a new file in a folder with `setfacl -d -m g::rwx` still got `-rw-rw----` in my test. For a shared folder this is more reliable than hoping that everybody has the right umask.

## setuid: borrow the rights of a file's owner
`/etc/shadow` is not readable for you, but you can change your password:

```bash
$ ls -l /usr/bin/passwd
-rwsr-xr-x 1 root root ... /usr/bin/passwd
```

1. You start `passwd`. The shell calls `fork()` and `execve()`.
2. In `execve()`, the kernel sees the `s` bit and sets the **effective** UID to the file's owner, 0. The real UID stays yours.
3. The program runs with root's rights. It looks at the real UID to know that you may change only **your** password.

So everything depends on this program: one mistake in it gives root to everybody. The kernel protects some points. It ignores the setuid bit on scripts, on filesystems mounted with `nosuid`, and if the process has `no_new_privs`. The loader removes dangerous variables such as `LD_PRELOAD`.

Find them all, and remove the bit where nobody needs it: `find / -xdev -perm -4000 -type f -ls`.

## Capabilities: root in small parts
A web server needs one right of root: to open port 443. Giving it all the others is a bad trade. Linux splits the rights into about 40 **capabilities**:

| Capability | Allows | Typical user |
|---|---|---|
| `CAP_NET_BIND_SERVICE` | Ports below 1024 | Web servers |
| `CAP_NET_RAW` | Raw packets | `ping`, packet capture |
| `CAP_NET_ADMIN` | Interfaces, routes, firewall | VPN, container tools |
| `CAP_DAC_OVERRIDE` | Ignore `rwx` | Nearly the same as root |
| `CAP_SYS_PTRACE` | Look into other processes | Debuggers |
| `CAP_SYS_ADMIN` | Mount and very many other things | Treat it like root |

```bash
$ getcap /usr/bin/ping
/usr/bin/ping cap_net_raw=ep
$ grep Cap /proc/self/status           # a normal shell
CapPrm:	0000000000000000                # permitted: may be switched on
CapEff:	0000000000000000                # effective: counts now
CapBnd:	000001ffffffffff                # bounding: never more than this
$ capsh --decode=0000000000003000      # translate a mask
0x0000000000003000=cap_net_admin,cap_net_raw
```

What happens to them in `execve()`, for a normal user:

- A normal program file: the new program gets **nothing**, even if the old one had capabilities.
- A file with file capabilities (like `ping`): it gets those, cut by the bounding set.
- **Ambient** capabilities are the exception: they survive the start of a normal file. This is what systemd uses.

Four ways to give your app port 443:

| Way | Judgement |
|---|---|
| Run it as root | Bad. A bug in the app is a bug as root |
| `setcap cap_net_bind_service=+ep /usr/bin/node` | Every script that any user runs with this `node` may do it. And a package update replaces the file, so the right is lost |
| `AmbientCapabilities=CAP_NET_BIND_SERVICE` in the unit | Good: only this service |
| Nginx or a load balancer in front, app on port 8080 | Usual, and brings TLS as well |

## A service with few rights
systemd can apply all of this with some lines. Start from a normal unit and add them step by step:

```bash
[Service]
User=shop
# setuid programs give nothing, for all children too
NoNewPrivileges=yes
# empty: no capability, ever
CapabilityBoundingSet=
# the whole file tree is read only
ProtectSystem=strict
# except this folder
ReadWritePaths=/var/lib/shop
ProtectHome=yes
# an own, empty /tmp
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
# seccomp: a list of allowed system calls
SystemCallFilter=@system-service
```

Put comments on their own line, as here. systemd has no comments at the end of a line: it reads them as part of the value, and the setting can be ignored with only a warning in the log.

`systemd-analyze security` gives a unit a score from 0 (closed) to 10 (open). I tested both versions with systemd 255:

```bars
max 10
Unit with only ExecStart: 9.4
With the lines above: 3.1
```

The score counts settings and does not prove security. But compare what an attacker can do after a break-in: before, read `/home` and keys, install a program in `/usr/local/bin`, use a kernel bug through a rare system call. After: write into one folder.

`NoNewPrivileges` is easy to see. In a service with this line, even `sudo` cannot help:

```bash
sudo: The "no new privileges" flag is set, which prevents sudo from running as root.
```

**When the hardened service fails**: the message is often only "Permission denied" or "Read-only file system" for a path with perfect `rwx`. Then look at the unit with `systemctl show shop -p ProtectSystem -p ReadWritePaths`. A forbidden system call normally ends the process with the signal SIGSYS, and `systemctl status` shows `code=killed, status=31/SYS`.

## All the checks, in order
```flow
Path: x on every folder > Mount: read only? nosuid? > rwx bits or ACL > Capability that overrides > SELinux or AppArmor > Allowed
```

`strace -f -e trace=file CMD` shows which call was refused and with which error. `EACCES` (Permission denied) usually comes from bits, ACL or SELinux. `EPERM` (Operation not permitted) usually means that a capability is missing or the file is immutable. `EROFS` means a read-only mount.

```real
Where: A company server where a payroll app, a web shop and a backup job run side by side. Each has its own user, and an employee may read one report folder of another department.
Problem: After a release, one auditor can no longer open the reports. The ACL still lists the name. The deploy script ran `chmod -R 640`, and this set the mask of folders and files, so folders lost their `x`.
Fix: Compare with `getfacl -R`, restore with `setfacl`, and use `chmod -R u=rwX,g=rX,o=` in the script, which gives `x` only to folders and to files that already have an `x`. Better: a default ACL on the parent folder, and no recursive `chmod` at all.
Problem: The shop runs as root "because of port 443". A bug in an image library lets an attacker run code. The payroll files on the same machine are readable too.
Fix: Give the service its own user, take the port with an ambient capability or a proxy, and add `ProtectSystem=strict`, `ProtectHome=yes` and `NoNewPrivileges=yes`. Then keep payroll on another machine.
Story: In January 2022 Qualys published PwnKit, CVE-2021-4034, in `pkexec`, a setuid root program that is installed by default on every major Linux distribution. It had been vulnerable since May 2009, and any local user could become root. As a temporary protection, Qualys named removing the setuid bit from `pkexec`. | https://www.qualys.com/2022/01/25/cve-2021-4034/pwnkit.txt
```

@@lesson Memory pressure: reclaim, swap, PSI and the OOM report
"The server ran out of memory" is not one event. It is a road with several stations, and you can notice it at each of them. Page tables and page faults are in the topic CPU Caches and Memory, and the limits of a container are in the topic Containers. Here we look at a whole server.

## Promised is not used
`malloc` reserves addresses. RAM is taken only at the first write to each page. So Linux promises more than it has, which is called **overcommit**. On a machine with 8 GB of RAM and 2 GB of swap, I reserved memory without touching it:

```bash
reserved 39 GB
VmSize: 40909936 kB          # promised
VmRSS:     10240 kB          # really in RAM
CommitLimit:   6069860 kB
Committed_AS: 41395436 kB
```

| `vm.overcommit_memory` | Rule |
|---|---|
| 0 (default) | Refuses only a single request that is obviously too large. One request of 100 GB failed at once here |
| 1 | Always says yes |
| 2 | Never promises more than `CommitLimit` (swap plus a part of RAM, 50% by default) |

The result: `malloc` returns success, and the trouble comes later, at a harmless write, perhaps in another process. This is why you cannot handle "out of memory" in your program with an `if`. Redis asks for the value 1, because its `fork()` for a snapshot reserves a second copy that it hardly uses. PostgreSQL's manual recommends 2 on a server for the database: it makes a kill much less likely, but does not rule it out.

## The road to the OOM killer
```tree
A process needs a page
  Free list has one | normal, less than a microsecond
  Free is below the "low" mark | kswapd wakes up and frees pages in the background
    Clean file pages | dropped at once, they can be read again
    Dirty file pages | written first, then dropped
    Anonymous pages (heap, stack) | need swap, no swap means they stay
  Free is below the "min" mark | direct reclaim: your process must free pages itself, and waits
  Nothing can be freed | OOM killer
```

- **kswapd** works in the background. You notice nothing except some CPU use and `si`/`so`.
- **Direct reclaim** is the dangerous part. A request that needs one page suddenly waits for the disk. Latency jumps, and the CPU looks calm.
- Without swap, the kernel can free only file pages. In the end it also drops the **program code** of running programs and reads it again from disk, again and again. This is **thrashing**. The machine still answers `ping`, but SSH hangs, for minutes. The OOM killer does not act, because each round frees "something".

## Swap: how much, and what does swappiness mean?
`vm.swappiness` (0 to 200, default 60) is **not** a percentage of memory. It says how expensive the kernel thinks swapping is, compared with reading files again. At 100 both cost the same. A low value protects the heap and drops file pages first.

| Server | Common choice | Reason |
|---|---|---|
| Web or app server | A little swap (1 to 4 GB), swappiness 10 to 60 | Idle pages can leave, and you win time to react |
| Database | Little swap, low swappiness (1 to 10) | Its own cache must not go to disk |
| Kubernetes node | Often no swap | The limits of the containers decide |

Swap does not prevent the end. It turns a sudden death into a slow phase, which is good only if an alert uses that time.

## PSI: the number that really says "short of memory"
"Free" is misleading, and "available" is an estimate. **Pressure stall information** (PSI) measures the pain directly: which part of the time did tasks have to **wait** because memory was short? I limited a small program to 40 MB (with `memory.high`) and let it ask for 96 MB:

```bash
$ cat memory.pressure
some avg10=30.12 avg60=6.36 avg300=1.36 total=4316076
full avg10=29.82 avg60=6.29 avg300=1.35 total=4283112
```

Read it like this:

- `some`: at least one task was waiting. `full`: **all** tasks that wanted to work were waiting, so nothing got done.
- `avg10=30.12`: 30% of the last 10 seconds. `avg60` and `avg300` cover 1 and 5 minutes.
- `total` is the sum in microseconds, here 4.3 seconds. Your monitoring should store this one and calculate the difference.

For the whole server, read `/proc/pressure/memory`, `/proc/pressure/io` and `/proc/pressure/cpu`. A server with 95% used memory and PSI 0 is fine. A server with 80% used and `full avg60=10` is losing a tenth of its time. This is the best single number for an alert on memory.

`systemd-oomd` and Facebook's oomd use exactly this value. They end a group of processes early, by your rules, before the kernel must do it late.

## Who is killed?
For each process the kernel calculates points (function `oom_badness`):

```flow
Pages in RAM + pages in swap + page tables > plus oom_score_adj x (total pages / 1000) > The highest wins
```

Example with 16 GB of RAM and no swap. One unit of `oom_score_adj` is worth 16 GB / 1000 = about 16 MB:

| Process | Uses | `oom_score_adj` | Points, as memory |
|---|---|---|---|
| PostgreSQL main process | 0.2 GB | -900 | below 0, safe |
| Java app | 7 GB | 0 | 7 GB |
| Report script with a leak | 6 GB | 200 | 6 + 3.2 = **9.2 GB**, killed |
| sshd | 0.01 GB | -1000 | never |

Without the 200, the Java app would have the most points and die, although the script has the leak. The kernel looks at size, not at guilt. So set the order yourself: `OOMScoreAdjust=-500` in the unit of the database, `+500` for batch jobs. For a running process, use `choom -p PID -n 500`.

## Read the OOM report
I gave a unit 64 MB and ran a program that takes 8 MB at a time. It printed `56 MB` and disappeared. This is the kernel log (`journalctl -k`), shortened:

```bash
memory: usage 65536kB, limit 65536kB, failcnt 41
anon 66859008
file 0
Tasks state (memory values in pages):
[  pid  ]   uid  tgid total_vm      rss pgtables_bytes swapents oom_score_adj name
[   2280]  1000  2280    20231    17824   196608        0           200 python3
oom-kill:constraint=CONSTRAINT_MEMCG,...,task=python3,pid=2280,uid=1000
Memory cgroup out of memory: Killed process 2280 (python3) total-vm:80924kB,
  anon-rss:65152kB, file-rss:6144kB, shmem-rss:0kB, UID:1000 oom_score_adj:200
```

Answer five questions, in this order:

1. **Whose limit?** `CONSTRAINT_MEMCG` and "Memory cgroup" mean one group reached **its** limit. The host may have plenty. `CONSTRAINT_NONE` and only "Out of memory" mean the whole machine.
2. **Which limit?** `usage 65536kB, limit 65536kB`: it was 64 MB.
3. **What kind of memory?** `anon 66859008` (64 MB) and `file 0`: it is heap, not cache. Much `shmem` points to files in `/dev/shm` or a `tmpfs`. Much `slab` points to the kernel.
4. **Who used it?** The table lists all candidates. `rss` is in **pages**: 17,824 x 4 kB = 71,296 kB, which is `anon-rss` 65,152 plus `file-rss` 6,144.
5. **Who was killed?** The last line. Compare it with question 4: is it the one that grew, or only the largest?

The program itself logs **nothing**, because SIGKILL gives it no chance. If a service disappears without a last line, look in the kernel log first. `systemctl status` then says `Result: oom-kill`.

```real
Where: A travel agency's server with 16 GB: a Java booking app, PostgreSQL, and a nightly export written in Python that loads "all bookings" into memory.
Problem: The export has grown from 1 GB to 6 GB over two years. At 2:10 the kernel kills PostgreSQL because it is the largest process, and the booking site is down until morning. The export finishes successfully and reports "OK".
Fix: Run the export with `systemd-run -p MemoryMax=2G` so that it fails alone, read the rows in batches, and give the database `OOMScoreAdjust=-900`. Then the limit names the guilty program.
Problem: On another evening nothing is killed, but the server does not answer for 25 minutes. It has no swap and thrashes: the disk reads program code all the time.
Fix: Alert on PSI (`full avg60` above 5), add a little swap, and turn on `systemd-oomd`, which acts on pressure and not only when everything is used up.
Story: Facebook wrote in 2018 that the kernel's OOM killer sometimes acts too late, and a machine then hangs in a livelock for an unknown time. With oomd, which watches PSI and kills by its own rules, it saw livelocks of 30 minutes disappear completely. | https://engineering.fb.com/2018/07/19/production-engineering/oomd/
```

@@lesson Reading the tools line by line: vmstat, iostat, ss, strace, perf, bpftrace
The lesson about the slow server gives the order of the commands. This one teaches you to read what they print. For each tool: what it measures, one real output, and the mistake that most people make.

## Where each tool looks
```graph
node Your program 0 0
node System calls 1 0
node File system 2 0
node Disk 3 0 store
node Sockets 2 1
node Scheduler 0 1
Your program -> System calls
System calls -> File system
File system -> Disk
System calls -> Sockets
Scheduler -> Your program
```

| Place | Tool |
|---|---|
| Inside your program | `perf`, a profiler of your language |
| System calls | `strace`, `bpftrace` |
| Scheduler and memory | `vmstat`, `pidstat`, `/proc/pressure` |
| Disk | `iostat`, `biolatency` |
| Sockets | `ss`, `tcpdump` |

## vmstat 1: the whole machine in one line
Four real lines from a machine with 12 CPUs, one for each kind of load (from the second sample, because the first line is the average since boot):

```bash
 r  b   swpd   free   buff  cache   si   so    bi    bo   in   cs us sy id wa st gu
 0  0      0 7125292 53612 420540    0    0     0     4   77   74  0  0 100 0  0  0   # idle
18  0      0 6912308 54580 614900    0    0     0     0 4245 4403 95  5  0  0  0  0   # 16 busy loops
 8  0      0 6858900 54588 614756    0    0     0     0 1662  139 29 16 54  0  0  0   # one-byte copies
 1  1      0 6837692 58516 614288    0    0    32  3984 2600 3424  8  3 82  7  0  0   # synced writes
```

- **`r`** counts threads that run **or** want to run. 18 with 12 CPUs: about 6 are waiting. The rule: compare `r` with `nproc`.
- **`b`** counts threads that are blocked, usually on the disk.
- **`us` against `sy`**: line 3 copies one byte per system call. Half as much time is spent in the kernel as in the program. A high `sy` means many small system calls, many context switches, or a lot of network.
- **`wa` is the most misunderstood number.** Line 4 has one thread that waits for the disk nearly all the time, and `wa` shows 7. The reason: one of 12 CPUs is idle and waiting, and 100 / 12 = 8.3 is the most that one thread can cause. And `wa` is a kind of **idle** time: if other work uses the CPU, `wa` goes to 0, although the disk is as slow as before. So a low `wa` proves nothing. Look at `b`, at `iostat` and at `/proc/pressure/io`.
- **`cs`**: a few thousand per second is normal. Compare it with yesterday, not with a fixed limit.

## iostat -xz 1: the disk
I ran one thread, then eight, that write 4 KB and wait for the disk each time. These are the values in `iostat` terms, calculated from `/proc/diskstats`:

| | `w/s` | `w_await` | `aqu-sz` | `%util` |
|---|---|---|---|---|
| 1 writer | 1,154 | 0.81 ms | 1.6 | 89 |
| 8 writers | 2,489 | 3.16 ms | 14.0 | 100 |

- **`r/s`, `w/s`**: finished requests per second, as the **disk** counts them. This is not the number of `write()` calls: here, one synced block caused two write requests.
- **`r_await`, `w_await`**: average time of one request, **including** the wait in the queue. This is what your program feels. For SSDs, expect less than about 1 ms for reads. For a cloud disk 1 to 5 ms is common.
- **`aqu-sz`**: average number of requests in the queue or on the disk.
- **`%util`**: the part of the time in which **at least one** request was running. At 89%, the disk looked nearly full, but with 8 writers it did more than twice the work. So on SSDs, RAID and cloud disks, 100% does **not** mean "full". The manual page says so as well.

How do you see a disk that is really full? `await` rises, and `w/s` does **not** rise any more. Check with Little's law: 2,489 requests/s x 0.00316 s = 7.9 requests at the same time, close to the 8 writers. (`aqu-sz` is higher, because it also counts the flush requests.)

## ss: sockets
```bash
$ ss -ltn 'sport = :8099'
State  Recv-Q Send-Q Local Address:Port  Peer Address:Port
LISTEN 6      5          127.0.0.1:8099       0.0.0.0:*
```

The same two columns mean different things:

| Socket | `Recv-Q` | `Send-Q` |
|---|---|---|
| **LISTEN** | Connections that wait for `accept()` | The limit of this queue |
| **ESTAB** | Bytes received that **your program** has not read | Bytes sent that the **other side** has not confirmed |

So one line often answers "whose fault is it?":

- `Recv-Q` of an open connection stays high: your program is too slow or stuck.
- `Send-Q` stays high: the network or the other side is slow.
- `Recv-Q` of a listening socket is near the limit: the program does not accept fast enough. See the next lesson.

`ss -ti` adds TCP details such as `rtt`, `cwnd` and `retrans`. A growing `retrans` means lost packets.

## strace: what does it ask the kernel?
```bash
$ strace -f -T -p 4321
[pid 4321] openat(AT_FDCWD, "/etc/shop.conf", O_RDONLY) = -1 ENOENT (No such file or directory) <0.000014>
[pid 4325] connect(9, {sa_family=AF_INET, sin_port=htons(5432), ...}, 16) = -1 EINPROGRESS (...) <0.000031>
[pid 4325] poll([{fd=9, events=POLLOUT}], 1, 5000) = 0 (Timeout) <5.005102>
```

(An example to show the format.) Read a line as **name(arguments) = result <seconds>**. `-1` is an error, followed by its name. Here the story is complete: a config file is missing, so the program uses a default address, and the connection to port 5432 waits 5 seconds and gives up.

- A line that stops in the middle, such as `read(7,` with nothing after it, is the call in which the process waits **now**. `ls -l /proc/4321/fd/7` tells you what 7 is.
- `strace -c -p PID` counts for a while and prints a table: calls, errors and time per call type.
- strace stops the program twice for each call, at the start and at the end. This makes the program much slower. Attach for some seconds only, and prefer `perf trace` or `bpftrace` on a busy server.
- No output at all and 100% CPU: the program is busy in its **own** code. strace cannot see that. Use `perf`.

## perf: where does the CPU time go?
```bash
sudo perf record -F 99 -g -p 4321 -- sleep 30    # take the call stack 99 times per second
sudo perf report --stdio | head -40
```

perf interrupts the program 99 times per second and writes down the call stack. A function that is in 40% of the samples used about 40% of the CPU time. Drawn as a **flame graph**, the width of a box is its share of the samples, and the height is only the call depth. Look for **wide** boxes, not for high ones. Why 99 and not 100? So that the samples do not run in step with timers that fire 100 times per second.

Two limits: a process that **waits** has no samples, so perf does not explain slow requests with an idle CPU. And for Java, Node and Python, the names of functions are missing unless the runtime helps (for Python, `python -X perf` since 3.12). Tools such as async-profiler and py-spy are easier there.

## bpftrace: ask your own question
eBPF runs a small, checked program inside the kernel and sends you only the result. It costs far less than strace, because not every event goes to user space.

```bash
# which programs open files, and how often? (Ctrl+C prints the table)
bpftrace -e 'tracepoint:syscalls:sys_enter_openat { @[comm] = count(); }'

# how long do read() calls take? prints a histogram in microseconds
bpftrace -e 'tracepoint:syscalls:sys_enter_read { @t[tid] = nsecs; }
  tracepoint:syscalls:sys_exit_read /@t[tid]/ { @us = hist((nsecs - @t[tid]) / 1000); delete(@t[tid]); }'
```

Read it as **place /condition/ { action }**. `@` is a table that is kept in the kernel. The ready-made tools of the package bcc cover most needs: `biolatency` (disk times as a histogram), `opensnoop` (who opens which file), `execsnoop` (short processes that `top` never shows), `tcpretrans`.

A histogram is worth more than an average: "2 ms on average" can be 95% at 0.1 ms and 5% at 40 ms.

## What is it waiting for? Without any extra tool
```bash
$ ps -eo pid,stat,wchan:20,comm | grep ' D'
   2666 D    jbd2_log_wait_commit dd
```

`wchan` is the kernel function in which the process sleeps. `jbd2` is the journal of ext4: this process waits until the file system has written its journal. `futex_...` means a lock, `ep_poll` an event loop with nothing to do, `nfs...` or `rpc...` a file server, `pipe_...` the other end of a pipe.

```real
Where: The booking service of a car rental chain, on virtual machines with cloud disks. The dashboards show CPU, "disk busy" and free memory, copied from an old server with spinning disks.
Problem: An alert fires each night: "disk 100% busy". Two teams plan a faster and expensive disk. But `w_await` is 0.6 ms, and no request is slow at that time.
Fix: Alert on `await` and on io pressure, not on `%util`. A parallel disk is "busy" as soon as one request is always on its way.
Problem: Requests need 3 seconds, CPU is at 10%, and `perf` shows nothing useful, because the program does not compute.
Fix: Look for the wait: `wchan`, a thread dump, and `strace -f -T -p PID` for five seconds. Here every slow line is a `poll` on one socket, and `ss -tnp` shows that it leads to the price service of a partner.
Story: Marc Brooker of AWS showed both traps with one SSD: `iostat` called it 78.4% utilised at 13,823 reads per second, and 100% utilised at 72,914 reads per second. The busy time had said nothing about how much the drive could still do. | https://brooker.co.za/blog/2014/07/04/iostat-pct.html
```

@@lesson Limits a server meets: descriptors, queues, ports and maps
A server often fails with plenty of CPU and memory left, because it has reached a number in a config file. This lesson lists the limits that are met in practice: what counts against them, the exact symptom, and how to change them so that the change is still there tomorrow.

## Two kinds of limits
| | `ulimit` (rlimit) | `sysctl` |
|---|---|---|
| Belongs to | One process, inherited by its children | The whole kernel (some per network namespace) |
| Show | `cat /proc/PID/limits` | `sysctl net.core.somaxconn` |
| Change for now | `prlimit --pid PID --nofile=65535:65535` | `sysctl -w name=value` |
| Change for ever | `LimitNOFILE=` in the unit | A file in `/etc/sysctl.d/`, then `sysctl --system` |

Three typical mistakes:

1. `ulimit -n 65535` in your shell changes your shell. The running service does not notice.
2. `/etc/security/limits.conf` is read by PAM at **login**. A systemd service never logs in, so the file does nothing for it.
3. `sysctl -w` is lost at the next reboot.

So always check the limit **of the running process**: `grep 'open files' /proc/PID/limits`.

## Limit 1: open files
There are three levels, and each has its own error:

```layers
Process: RLIMIT_NOFILE | soft often 1024, error EMFILE: "Too many open files"
Ceiling for one process: fs.nr_open | 1,048,576 by default
Whole system: fs.file-max | error ENFILE: "Too many open files in system"
```

With a soft limit of 32, a Python program could open 29 files, and the last descriptor was 31:

```bash
EMFILE Too many open files after 29 files; highest fd 31
```

Three were already used by stdin, stdout and stderr, and the limit is "highest number plus one".

Why is the soft limit still 1024 in many places? The old call `select()` stores descriptors in a fixed set of 1024 bits, and a number above that writes over other memory. Programs that use `epoll` or `poll` raise their own soft limit up to the hard limit. Nginx has `worker_rlimit_nofile` for this. The Java VM on Linux and Node do it by themselves. A Python program with many connections depends on what you set.

**How many does a server need?** A proxy uses **two** per request (client and backend). 10,000 clients need about 20,000, plus logs and libraries. 65,535 is a sensible start.

## Limit 2: the accept queue
When a client connects, the kernel does the TCP handshake **alone**. Then the connection waits in the accept queue until your program calls `accept()`.

```seq
Client -> Kernel: SYN
Kernel --> Client: SYN-ACK
Client -> Kernel: ACK
note: the connection is ready and waits in the accept queue
App -> Kernel: accept()
Kernel --> App: a new socket
```

The length is the **smaller** of two numbers: the argument of `listen()` in the program, and `net.core.somaxconn` (4096 since Linux 5.4, 128 before).

I wrote a server with `listen(5)` that never calls `accept()`, and connected eight clients:

```bash
1 to 6 connected
7 TimeoutError
8 TimeoutError
State  Recv-Q Send-Q Local Address:Port
LISTEN 6      5          127.0.0.1:8099        # 6 waiting, limit 5: the test is "more than"
TcpExtListenOverflows           3
```

What the client sees is the important part. The first six are "connected", although nobody serves them. They will wait for an answer. Number 7 gets **no answer at all**: the kernel drops the packet, and the client tries again after about 1 second, and then again later (after 1, 3 and 7 seconds in older kernels, after 1, 2, 3 and 4 since Linux 6.5). So a full queue looks like "sometimes a request takes 1 or 2 seconds longer", with no error in any log of the server.

- Notice it: `nstat -az TcpExtListenOverflows` grows, and `ss -ltn` shows `Recv-Q` near `Send-Q`.
- A longer queue helps against short bursts. If the program is too slow all the time, it only makes the wait longer. Then add workers.
- Raise both numbers. Nginx uses 511 on Linux by default (`listen 443 backlog=4096`), and many frameworks have their own setting.

## Limit 3: outgoing ports
A TCP connection is known by four values: source address, source port, target address, target port. If your proxy talks to **one** backend address and port, only the source port can vary. `net.ipv4.ip_local_port_range` is 32768 to 60999:

- 60,999 - 32,768 + 1 = 28,232 ports.
- The side that closes first keeps the port in TIME-WAIT for 60 seconds.
- 28,232 / 60 = about **470 new connections per second** to one target. Above that: "Cannot assign requested address" (`EADDRNOTAVAIL`).

The best fix is not a sysctl but **keep-alive**: with 100 connections that stay open, the same proxy handles many thousand requests per second. After that come more target addresses, and a wider port range. Leave `tcp_tw_reuse` alone: the kernel's own documentation says not to change it without the advice of experts.

## Limit 4: processes, threads and maps
| Limit | Counts | Symptom |
|---|---|---|
| `ulimit -u` (`LimitNPROC=`) | Processes **and threads** of a **user**, over all services with this user | "Resource temporarily unavailable", Java: "unable to create native thread" |
| `TasksMax=` in systemd | Processes and threads of a **service** | The same message |
| `kernel.pid_max`, `kernel.threads-max` | The whole machine | The same message, everywhere |
| `vm.max_map_count` | Memory areas of a process: mapped files, libraries, thread stacks | "Out of memory" with free memory. Search engines such as Elasticsearch ask for 262144 or more |

One error text has four possible reasons. Compare each count with its limit: `ps -L -u shop | wc -l`, `systemctl status shop` (line `Tasks:`), and `wc -l /proc/PID/maps`.

## A sensible start for a web server
```bash
# /etc/sysctl.d/90-web.conf
net.core.somaxconn = 4096
net.ipv4.ip_local_port_range = 15000 60999
vm.swappiness = 10

# in the unit of the service
LimitNOFILE=65535
TasksMax=4096
```

Do not copy long lists of "tuning" values from the internet. Many are years old: they switch off useful protection, or set by hand what the kernel now decides better by itself, such as the TCP buffer sizes. Change a value when you have seen its counter grow, and write the reason beside it.

> What it changes in a design: every box in your diagram has these four numbers. Say aloud how many connections a proxy holds and where they come from: "10,000 clients, 2 descriptors each, 200 pooled connections to the backends".

```real
Where: A ticket shop has a small Nginx proxy. It sends everything to **one** internal address, a load balancer with four app servers behind it. In normal weeks, 80 requests per second pass through it.
Problem: At the start of a festival sale, 900 requests per second arrive. Some fail at once with 502, and the error log says "Cannot assign requested address". CPU is at 15%. The proxy opens a new backend connection for each request.
Fix: Turn on keep-alive to the backends: a `keepalive 64` line in the `upstream` block. In versions before 1.29.7, also set `proxy_http_version 1.1` and an empty `Connection` header. The number of new connections drops from 900 per second to nearly none.
Problem: Some buyers report that the page needs almost exactly one or two seconds longer. No log shows a slow request, because the time is lost before the application knows about the connection.
Fix: `nstat` shows growing `ListenOverflows`: the app calls `listen()` with 128, and its single process is busy during a burst. Raise the backlog, run more workers, and put this counter on the dashboard.
```

@@lesson Two scenarios: memory that only grows, and a disk that became slow
The incident lesson traced a leak of file descriptors. Here are the two other classics, step by step, with real output from small test programs. The method is the same each time: **prove it, narrow it down, find the line, fix it, watch it.**

## Scenario 1: the memory only grows
The alert says: "shop uses 90% of its memory limit". Three days ago it was 40%.

### Step 1: is it a leak at all?
Draw RSS against time **and** against load.

```timeline
unit h
Cache that fills up: 0-6 grows; 6-24 flat
Leak: 0-24! grows all the time, also at night, falls only at a restart
Traffic: 0-8 night; 8-20 day; 20-24 night
```

| Shape | Meaning |
|---|---|
| Grows, then stays flat | A cache or a pool that fills up. Normal |
| Follows the traffic | Memory per request. Normal, but calculate the peak |
| Steps, one per event | One kind of request keeps something |
| Straight line, independent of the time of day | A timer or a background job leaks |
| Grows with the **number of requests** so far | The classic leak |

Calculate how much time you have: 2,000 MB limit, 1,800 MB used, and 1,000 MB more in the last 72 hours, so about 14 MB per hour: 200 / 14 = **about 14 hours**. Is there a night in between? Then plan a restart now, and search in peace.

### Step 2: which kind of memory?
```bash
$ cat /proc/856/smaps_rollup
Rss:               92068 kB
Pss:               87998 kB
Pss_Anon:          85760 kB        # heap, stacks: this is what programs leak
Pss_File:           2238 kB        # mapped files, can be dropped
Pss_Shmem:             0 kB        # shared memory, /dev/shm
```

- `Pss_Anon` grows: the heap of the program or of a native library. Go to step 3.
- `Pss_Shmem` grows: files in `/dev/shm` or shared segments that nobody deletes.
- RSS is stable, but the **container** grows: look at `memory.stat` in its cgroup: page cache, `tmpfs` files, or another process.
- No process grows, but "available" falls: the kernel. Look at `Slab` in `/proc/meminfo` and at `slabtop`.

For Java, there is one more split: compare the used heap with RSS. The heap is flat and RSS grows: threads, direct buffers or a native library, and a heap dump will show nothing.

### Step 3: which line of code?
Every language can answer "what has grown between two moments?" Take one snapshot after the warm-up and one later, and compare:

```python
import tracemalloc

seen = {}                                   # the "cache" that nobody ever empties

def handle(request_id):
    body = "x" * 1000
    seen[request_id] = body + str(request_id)

tracemalloc.start()
for i in range(10_000):                     # warm up first
    handle(i)
before = tracemalloc.take_snapshot()
for i in range(10_000, 60_000):
    handle(i)
after = tracemalloc.take_snapshot()

for line in after.compare_to(before, "lineno")[:2]:
    print(line)
# leak.py:7: size=62.3 MiB (+52.1 MiB), count=60001 (+50000), average=1089 B
# leak.py:13: size=1562 KiB (+1562 KiB), count=50000 (+50000), average=32 B
```

```java
import java.util.HashMap;
import java.util.Map;

public class Leak {
    static final Map<Integer, byte[]> SEEN = new HashMap<>();   // never emptied

    public static void main(String[] args) throws Exception {
        for (int i = 0; i < 50_000; i++) {
            SEEN.put(i, new byte[1000]);
        }
        System.out.println("pid " + ProcessHandle.current().pid());
        Thread.sleep(8_000);        // time for: jcmd PID GC.class_histogram
    }
}
//  num     #instances         #bytes  class name
//    1:         58787       51196224  [B                      (byte arrays)
//    2:         51026        1632832  java.util.HashMap$Node
//    3:         50134         802144  java.lang.Integer
```

```c
#include <stdlib.h>
#include <string.h>

static void handle(int id) {
    char *body = malloc(1000);
    if (!body) return;
    memset(body, 'x', 1000);
    if (id % 10 == 0) return;       /* the error path forgets free() */
    free(body);
}

int main(void) {
    for (int i = 0; i < 1000; i++) handle(i);
    return 0;
}
/* gcc -g -fsanitize=address leak.c && ./a.out
   Direct leak of 100000 byte(s) in 100 object(s) allocated from:
       #1 in handle leak.c:5
       #2 in main leak.c:13                                        */
```

Read the results:

- **Python**: line 7 has 50,000 new objects after 50,000 requests. Exactly one per request: that is the leak. `tracemalloc` makes the program slower, so turn it on for one instance only.
- **Java**: many byte arrays, and nearly the same number of `HashMap$Node`. So a map holds them. The histogram says **what**, and a heap dump (`jcmd PID GC.heap_dump file`) says **who** holds it: look for the path to the root.
- **C and C++**: the report names the line of the allocation. It can only see blocks that nobody points to any more. A map that grows for ever is not a "leak" for this tool.

In languages with a garbage collector, a leak is always a **reference that you forgot**: a static map, a listener that was never removed, a value in a thread-local, a closure in a queue.

### Step 4: fix and watch
Give every cache a maximum size and an expiry time. Then compare RSS per **number of requests** before and after, and not only "it looks better today". Restarting each night is not a fix, but it is an honest protection until the fix is live. Say so in the interview.

> Memory that was freed does not always return to the system. The C library and the runtimes keep it for the next request, and one small object can hold a whole area. So "RSS does not fall after the peak" is no proof of a leak. "RSS rises with each peak" is.

## Scenario 2: the disk became slow
Orders are saved in 5 ms. Since 10:00 it is 60 ms. CPU is calm.

### Step 1: is it the disk?
`cat /proc/pressure/io` shows `some avg10=35`: tasks wait for I/O 35% of the time. `ps -eo stat,wchan:20,comm | grep '^D'` shows the database in `jbd2_log_wait_commit`: waiting for the journal of the file system.

### Step 2: more work, or a slower disk?
Compare `iostat -xz 1` with a normal day. This is the fork in the road:

| `w/s` and `wkB/s` | `w_await` | Meaning | Next |
|---|---|---|---|
| Much higher than normal | Higher | Somebody writes more | Step 3: who? |
| **The same** | Higher | The disk is slower | Step 4: limits, neighbours, hardware |
| Exactly flat at a round number | Higher | You have reached the **limit of the volume** | For example 3,000 operations/s for a basic AWS gp3 volume |
| Lower | Normal | It is not the disk | Back to locks and remote calls |

The flat line is the most frequent case in the cloud. A volume has a limit for operations **and** one for bytes, and the virtual machine has its own limit for all volumes together. Some older types also have a burst credit: fast for hours, and then suddenly slow, while nothing changed.

### Step 3: who writes?
`pidstat -d 1` or `iotop -o` shows bytes per process. Two traps:

- Normal writes go to the page cache first, and a kernel thread (`kworker`) writes them to the disk later. So the guilty process may not be the one in the list at this moment.
- **Small but synced** writes: a process that writes only 100 KB per second but calls `fsync` for every line can use up all operations. Count them: `bpftrace -e 'tracepoint:syscalls:sys_enter_fdatasync { @[comm] = count(); }'`, and the same with `sys_enter_fsync`.

My small test shows how bad this can be: one writer that syncs every 4 KB block saved only about 577 blocks per second, which is 2.3 MB/s, and the disk was 89% busy. The disk counted 1,154 write requests for them, two per block, plus 577 flushes.

### Step 4: why does one slow writer hurt others?
```graph
node Backup job 0 0
node Page cache 1 0 store
node Order service 0 1
node File system journal 1 1 queue
node Disk 2 0.5 store
Backup job -> Page cache: 5 GB dirty
Page cache -> Disk: written back
Order service -> File system journal: fsync
File system journal -> Disk: waits its turn
```

1. The backup writes fast, into the page cache. Dirty pages pile up.
2. At `vm.dirty_background_ratio` (10% of the available memory), kernel threads start to write them. At `vm.dirty_ratio` (20%), the writing processes themselves must wait.
3. The order service writes only 4 KB, but its `fsync` needs a journal commit. The disk queue is full of backup data, so its 4 KB wait behind megabytes.

Fixes, from quick to thorough: limit the job (`rsync --bwlimit`, or `IOWriteBandwidthMax=` in its unit), start writing earlier with `vm.dirty_background_bytes = 67108864` (64 MB), move the job to a replica or another volume, and give the log of the database its own volume.

### Step 5: prove it
Stop the job for two minutes (`kill -STOP PID`, later `kill -CONT PID`) and watch `w_await`. If it falls at once, you have the cause. A pause is a better experiment than a kill, because you can take it back.

> In both scenarios, the first question was not "what is broken?" but "**what is different from yesterday?**" Keep graphs of the normal state. Without them, 60 ms is only a number.

```real
Where: An invoice service of a wholesaler: a Java API, a PDF library written in C, and PostgreSQL on one cloud volume. All three write logs to the same volume.
Problem: The container is killed for memory every 30 hours. The Java heap is at 300 MB all the time, and three heap dumps show nothing unusual. RSS grows by about 40 MB per hour.
Fix: Heap flat and RSS growing means native memory. The number fits the PDF count: about 200 KB per document. The C library needs an explicit `close()` for each document, which was missing on the error path. Use try-with-resources, and add a test that creates 10,000 documents.
Problem: Each day at noon, saving an order becomes ten times slower for 15 minutes. The database team finds no slow query.
Fix: `iostat` shows writes flat at 3,000 per second, the limit of the volume, and `pidstat -d` shows a debug log with a sync after every line. Turn the sync off for logs, move them to another volume, and alert when a volume uses 80% of its operations.
```

@@quiz
? df shows the disk is 100% full, but du finds only a few GB. Why?
- The disk is encrypted
+ A process holds deleted files open
- du needs root to count
- The inode table is empty
! Space is freed only when the last open handle closes. Find them with lsof +L1.
? Which permission lets you delete a file in a directory?
- Write on the file
- Read on the directory
+ Write and execute on the directory
- Execute on the file
! Deleting changes the directory's entries, not the file itself. The sticky bit adds an ownership check.
? Why does sort come before uniq -c?
- uniq needs numbers
+ uniq only merges adjacent duplicate lines
- sort removes blank lines
- It is only for speed
! Without sorting, the same value in separate places is counted separately.
? What does chmod 640 give?
- Owner rwx, group r, others none
+ Owner rw, group r, others none
- Owner rw, group rw, others r
- Owner r, group w, others none
! 6 = 4+2 (rw), 4 = r, 0 = none.
? A container exits with code 137. What probably happened?
- A syntax error
- It finished normally
+ It received SIGKILL, often from the OOM killer
- The port was in use
! 137 = 128 + 9, and signal 9 is SIGKILL.
? How do you get rid of a zombie process?
- kill -9 the zombie
- Free some memory
+ Make its parent collect the exit status, or restart the parent
- Run sync
! A zombie is already dead. Only its entry remains until the parent calls wait().
? Load average is 20 on 4 cores but the CPU is mostly idle. What do you suspect?
- Too many cron entries
+ Processes blocked on disk or network storage
- A DNS cache problem
- A wrong umask
! Linux load includes uninterruptible (D state) processes, which usually wait for I/O.
? Which command sends both stdout and stderr to out.log?
- cmd 2>&1 > out.log
+ cmd > out.log 2>&1
- cmd > out.log 1>&2
- cmd 2> out.log
! Redirections are processed left to right, so stdout must point to the file before stderr copies it.
? Which command shows which process listens on port 8080?
- df -h
- ping localhost:8080
+ ss -tlnp
- uptime
! -t TCP, -l listening, -n numeric, -p process.
? What does tail -F do that tail -f may not?
- Shows line numbers
- Filters errors
+ Keeps following after the file is rotated
- Reads compressed files
! -F follows the name and reopens the file when it is replaced.
? free -h shows little "free" memory but plenty "available". What should you do?
- Add RAM now
- Restart the server
- Disable swap
+ Nothing, the page cache is using spare memory
! Cache is reclaimed when applications need it. "Available" is the useful figure.
? Which line in a crontab runs a job at 02:00 every day?
- 2 0 * * * /backup.sh
+ 0 2 * * * /backup.sh
- * 2 * * * /backup.sh
- 0 0 2 * * /backup.sh
! The first field is the minute and the second is the hour. The line with * 2 would run every minute from 02:00 to 02:59.
? A script is called with "big file.txt" and b. How many arguments does a function receive from "$*"?
+ One
- Two
- Three
- None
! "$*" joins everything into one string. "$@" would pass two arguments.
? What does usermod -G docker ravi do without -a?
- Adds docker and keeps the other extra groups
- Fails, because -a is required
- Changes the main group to docker
+ Replaces all his extra groups with docker
! The -a option means append. Forgetting it can remove a user from the sudo group.
? Why does sudo echo hi > /etc/motd fail for a normal user?
- echo cannot run under sudo
- sudo removes the text output
+ Your own shell opens the file, not sudo
- /etc/motd cannot be changed by root
! The redirection is done by your shell before sudo starts. Use echo hi | sudo tee /etc/motd.
? What is the exit code when a shell cannot find a command?
- 1
- 126
+ 127
- 255
! 127 means not found, and 126 means found but not executable.
? You own a file with mode 077 and you are not root. Can you read it?
+ No, only the owner bits are checked for you
- Yes, through the group or other bits
- Yes, the owner can always read a file
- Only if you are also in the file's group
! The kernel picks the owner class and stops. You can still run chmod, because you own the file.
? What happens if you edit /etc/fstab wrongly and reboot?
- Linux ignores the file until mount is run
- The kernel repairs the line by itself
- Only the /tmp folder is affected
+ The boot may stop in an emergency shell
! systemd treats a failed mount as a boot problem unless it has nofail. Test with mount -a before a reboot.
? Which feature limits how much memory a container may use?
- Namespaces
+ cgroups
- chroot
- overlayfs
! cgroups limit resources. Namespaces limit what a process can see.
? After lvextend, lsblk shows the new size but df shows the old one. What is missing?
- A reboot of the server
- A new entry in /etc/fstab
+ Growing the filesystem itself
- Another physical volume
! Use lvextend -r, or run resize2fs for ext4 and xfs_growfs for XFS.
? What does grep -F 'a.c' match that is different from grep 'a.c'?
+ Only the literal text a.c
- Lines that start with a.c
- Upper and lower case versions
- Whole words such as abc
! -F switches regex off, so the dot is a real dot. Plain grep would also match abc.
? In cat f | while read x; do n=$((n+1)); done, why is n unchanged afterwards in bash?
- read removes the variable
- n must be exported first
- Arithmetic fails inside loops
+ The loop runs in a subshell
! Each part of a pipe normally runs in its own process. Use done < f to keep the loop in the current shell.
? After rotation by rename, why does an app keep writing to app.log.1?
- logrotate copies new lines there
+ Its open descriptor points to the same inode
- The new app.log is read-only
- The journal redirects the output
! Renaming does not change the inode. The app must reopen its log, or you use copytruncate.
? What is an orphan process?
+ A running process whose parent has ended
- A finished process with an unread exit code
- A process that ignores every signal
- A process that is waiting for disk
! It is adopted by PID 1 or a subreaper. The second option describes a zombie.
? Which command prints lines 2 to 3 of a file and nothing else?
- sed '2,3p' f
- sed '2,3d' f
+ sed -n '2,3p' f
- head -3 f
! Without -n, sed also prints every line by default, so lines 2 and 3 would appear twice.
? A server has 4,000 sockets in CLOSE-WAIT to one remote address. What does this point to?
- A firewall drops the replies of the remote host
- The kernel is waiting after a normal close
+ The local program does not close its connections
- The remote host refuses new connections
! CLOSE-WAIT means that the other side has closed and our program has not called close(). Look for a leak in the code.
? One of three web servers fails after it got the new version. What is the best first step?
+ Take it out of the load balancer
- Restart it immediately
- Raise its limits and wait
- Install the new version on the others
! Users are protected at once, and the broken server stays available for analysis. A restart would delete evidence.
? Why test with nginx -t before a reload or restart?
- It installs a missing certificate
+ It finds syntax errors while the old config still runs
- It clears the cache of the proxy
- It closes old connections gently
! A restart with a broken config leaves Nginx stopped. The test costs a second and changes nothing.
? Nginx returns 502 for every request. What do you check first?
- The browser cache of the user
- The size limit for uploads
- The expiry date of the certificate
+ Whether the application behind it is running
! 502 means that the upstream gave no valid answer. A stopped app or a wrong port is the usual reason.
? You must undo a commit that is already pushed to the shared main branch. Which command fits?
- git reset --hard HEAD~1
- git commit --amend
+ git revert
- git stash
! revert adds a new commit with the opposite change, so the shared history stays valid for everyone.
? You ran git reset --hard and lost two local commits. Where can you find them?
+ In the output of git reflog
- In the staging area
- In git stash list
- In the .gitignore file
! The reflog records earlier positions of HEAD. Reset or branch to the old id to get the commits back.
? A backup runs once a day at 02:00, and the business may lose at most one hour of data. What is wrong?
- The RTO is not met
+ The RPO is not met
- The 3-2-1 rule is not met
- Nothing, daily is enough
! RPO is about lost data. A failure at 01:00 would lose 23 hours. More frequent backups or archived logs are needed.
? Why is a database replica not a backup?
- It stores only the indexes
- It is always a day behind
- It cannot be read by applications
+ It also copies a wrong DELETE
! Replication protects against a dead server. A mistake is repeated on the replica almost at once.
? A process opens a file, and a child is created with fork(). The child reads 3 bytes. Where does the parent continue to read?
- At byte 0, each process has its own position
+ At byte 3, because both share one open file
- At a random position, depending on timing
- It cannot read until the child closes the file
! fork() copies the descriptor table, but the numbers point to the same open file, which holds the offset. A second open() would have its own offset.
? A file has two hard links, and no process has it open. You rm one of them. What happens to the data?
+ Nothing, one name is still left
- It is freed when the page cache is written
- It moves to the folder lost+found
- It is freed at once, and the second name breaks
! rm removes one name and lowers the link count to 1. The blocks are freed when the count is 0 and nobody has the file open.
? You send SIGUSR1 five times to a process that has the signal blocked. Then it unblocks it. How often does the handler run?
- Five times
- Never, blocked signals are thrown away
+ Once
- It depends on the number of threads
! A normal signal has one pending bit and no counter. Real-time signals have a queue.
? Why should a signal handler in C not call printf()?
- printf() is too slow for a handler
- The output would go to the wrong terminal
- The kernel blocks write() inside handlers
+ It may interrupt printf() or malloc() while a lock is held
! The handler can start in the middle of any function. Only async-signal-safe functions are allowed. Set a flag and let the main loop do the work.
? What does chmod g-r do on a file that has an ACL with an extra user?
- It removes the extra user from the ACL
+ It lowers the mask, so the extra user can lose the right as well
- It fails until the ACL is deleted
- It changes only the owning group
! With an ACL, the group bits of chmod are the mask, the upper limit for all named users and groups. getfacl then shows #effective.
? A service needs port 443 and nothing else from root. What is the narrowest solution?
- Run it as root and drop rights in the code
- Set the setuid bit on the program
- Give CAP_SYS_ADMIN to its user
+ AmbientCapabilities=CAP_NET_BIND_SERVICE in its unit
! Only this service gets this one right. CAP_SYS_ADMIN is nearly the same as root.
? /proc/pressure/memory shows full avg60=10. What does it mean?
- 10% of the memory is free
- 10 processes were killed in the last minute
+ For 10% of the last minute, all tasks that wanted to run waited for memory
- 10% of the swap space is in use
! PSI measures lost time. "some" means that at least one task waited, "full" that no task could make progress.
? An OOM report contains CONSTRAINT_MEMCG. What do you know?
+ A cgroup reached its own limit, the host may have free memory
- The whole machine was out of memory and swap
- A process asked for one block that was too large
- The kernel itself has a memory leak
! For the whole machine, it would be CONSTRAINT_NONE. Read the line "usage ... limit ..." to see which limit it was.
? A machine with 16 CPUs runs one thread that always waits for the disk. What does wa show at most?
- 100
- 50
+ About 6
- 0
! wa is the share of all CPU time that is idle with I/O waiting. One of 16 CPUs is 6.25%. A low wa does not prove a fast disk.
? iostat shows an SSD with 100% util, w_await 0.5 ms, and more writes per second than yesterday. What do you conclude?
- The disk is full of data
- The disk is overloaded and must be replaced
- The numbers contradict each other, so iostat is broken
+ It is busy all the time, but not at its limit
! %util means that at least one request was running. A parallel device can still take more. Look for a rising await with no more requests per second.
? ss -ltn shows a listening socket with Recv-Q 129 and Send-Q 128. What is happening?
- 128 bytes are waiting to be read
+ The accept queue is full, the program accepts too slowly
- 128 clients have been rejected with an error
- The network card has lost 128 packets
! For a LISTEN socket, Recv-Q is the number of connections waiting for accept(), and Send-Q is the limit. Further clients get no answer and try again.
? You put a higher nofile limit into /etc/security/limits.conf. A systemd service still has the old one. Why?
- The kernel reads the file only at boot
- The limit cannot be above 1024
+ That file is applied at login, and a service does not log in
- The service must be started with sudo
! Set LimitNOFILE= in the unit, and check with /proc/PID/limits.
? The Java heap of a service is flat, but its RSS grows every hour. Where do you look?
+ At native memory: threads, direct buffers, C libraries
- At static maps in the Java code
- At the page cache of the host
- At the size of the young generation
! A heap dump shows only the heap. If the heap is flat, the growth is outside of it.
? Python prints a line, sleeps, and is killed with kill -9. The output went to a file, and the line is missing. Why?
- The kernel lost the page cache of the file
- SIGKILL removes files that are open
- print() is forbidden in the background
+ The line was still in the buffer of the program
! To a file or a pipe, output is collected in a block first. Use python -u or flush. Data that reached write() survives the end of the process.
@@qa
? {1-2} Find the top 10 IPs in an access log.
! `awk '{print $1}' access.log | sort | uniq -c | sort -rn | head -10`. Explain each step: take column one, group equal lines, count, sort by count descending, take ten.
? {0-1*} What is the difference between SIGTERM and SIGKILL?
! SIGTERM can be caught, so the process can finish requests and close files. SIGKILL is applied by the kernel and cannot be caught, so there is no cleanup. Send TERM, wait, then KILL.
? {1-2} The disk is full on a production server. What do you do?
! Confirm with `df -h` and `df -i`. Find the big directories with `du -sh`. Check for deleted open files with `lsof +L1`. Free space safely: compress or truncate old logs, not databases. Then fix the cause with log rotation, retention and an alert at 80%.
? {0-1*} What is an inode?
! The structure holding a file's metadata: owner, permissions, size, times and pointers to data blocks. It does not hold the name; directories map names to inodes. A filesystem can run out of inodes with many tiny files.
? {1-2*} How do you find which process uses a port, and stop it?
! `ss -tlnp | grep :8080` shows the PID (use sudo for other users' processes). Check what it is with `ps -fp PID`, then `kill PID`, and use `kill -9` only if it does not stop. If systemd manages it, use `systemctl stop`.
? {0-1*} What is the difference between a process and a thread?
! A process has its own address space. Threads within it share memory and open files. Threads are cheaper to create and switch, but need synchronisation, and one crash can end the whole process.
? {0-1*} What is a shell, and how is it different from the kernel?
! The kernel is the core of the system. It manages CPU time, memory, disks and network, and it is the only part that talks to the hardware directly. A shell is a normal program that reads my commands, expands variables and wildcards, and asks the kernel to start programs. Bash, zsh, sh and dash are shells. `echo $SHELL` shows my login shell, `ps -p $$` shows the one I am using now, and `cat /etc/shells` lists the installed ones. If the shell crashes, I open another one. If the kernel crashes, the machine stops.
? {0-1*} What is the difference between Unix and Linux?
! Unix is a family of operating systems that began at Bell Labs around 1970. AIX, Solaris and macOS belong to that family. Linux is a kernel written from scratch by Linus Torvalds in 1991. It behaves like Unix and follows most of the POSIX standard, but it does not share the original Unix code.

A **distribution** such as Ubuntu or Red Hat combines the Linux kernel with GNU tools, a package manager and an init system. In daily work the commands are similar, but options can differ. For example, `sed -i` needs an extra argument on macOS.
? {0-1*} What is the difference between an absolute and a relative path?
! An absolute path starts at the root, `/`, and means the same thing from everywhere: `/var/log/app.log`. A relative path starts from the current folder: `logs/app.log` or `../config.yml`. `.` is the current folder, `..` is its parent, and `~` is replaced by my home folder.

In scripts and cron jobs I use absolute paths, because the working folder may be different from what I expect. If a script needs files next to itself, I find its folder first: `dir="$(cd "$(dirname "$0")" && pwd)"`.
? {0-1*} What does -rwxr-xr-- mean, and what does chmod 755 do?
! The first character is the type: `-` is a file, `d` a directory, `l` a symlink. Then there are three groups of three: owner `rwx`, group `r-x`, others `r--`. As digits this is 754, because read is 4, write is 2 and execute is 1.

`chmod 755 file` gives the owner all rights, and everyone else read and execute. That is normal for programs and folders. Normal files are often 644, and private files such as SSH keys are 600. I avoid 777, because then any user or any hacked process can change the file.
? {0-1*} What is the difference between a hard link and a symbolic link?
! A hard link is a second name for the same inode, so both names are equal. If I delete one, the data is still there through the other. It must be on the same filesystem and normally cannot point to a directory.

A symbolic link is a small separate file that stores a path. It can cross filesystems and point to a directory, but it breaks if the target is deleted or moved.

```bash
ln data.txt hard.txt       # ls -li shows the same inode number
ln -s data.txt soft.txt    # different inode, shown as soft.txt -> data.txt
```

A typical use of a symlink is `current -> /opt/app-v2`, so a release or a rollback only changes the link.
? {0-1*} What is the difference between >, >> and 2>&1?
! `>` sends standard output to a file and empties the file first. `>>` appends to the end. `2>&1` sends standard error to the same place where standard output points at that moment.

So `job.sh > job.log 2>&1` puts normal output and errors into one file. The order matters: in `job.sh 2>&1 > job.log`, errors still go to the terminal. To see the output and save it at the same time, I use `job.sh 2>&1 | tee job.log`. To throw everything away, I use `> /dev/null 2>&1`, but not for cron jobs, because it hides failures.
? {0-1*} What is cron, and what does 0 2 * * * /backup.sh mean?
! Cron is a background service that runs commands on a schedule. The five fields are minute, hour, day of month, month and day of week. This entry runs `/backup.sh` at 02:00 every day.

I edit my own jobs with `crontab -e` and list them with `crontab -l`. System jobs can be placed in `/etc/cron.d`, where there is one more field for the user. I always use absolute paths and write the output to a log. If the machine is off at 02:00, cron does not run the job later. A systemd timer with `Persistent=true` or anacron can do that.
? {0-1*} What is a shebang line?
! It is the first line of a script, for example `#!/bin/bash`. When I run `./script.sh`, the kernel reads this line and starts the named interpreter with the script as its argument. `#!/usr/bin/env bash` searches `PATH` for bash, which is more portable.

If I run `bash script.sh`, the shebang is ignored. A common bug is a script with `#!/bin/sh` that uses bash features such as arrays or `[[ ]]`. On Ubuntu, `/bin/sh` is dash, so it fails. Another one is Windows line endings: the error says "bad interpreter" with `^M`, and `dos2unix` or `sed -i 's/\r$//'` fixes it.
? {0-1*} What does $? show, and what are common exit codes?
! `$?` holds the exit code of the last command. 0 means success and everything else means failure. The value changes after every command, so I save it if I need it later: `rc=$?`.

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | General error |
| 2 | Often wrong usage |
| 126 | Found, but not executable |
| 127 | Command not found |
| 130 | Stopped by Ctrl+C (128 + 2) |
| 137 | Killed by SIGKILL (128 + 9) |

Often I do not need `$?` at all, because `if cmd; then` and `cmd && next` check the code directly. CI pipelines use the same rule to decide whether a step failed.
? {0-1*} How do you find files by name, size or age?
! I use `find`, starting with the folder and then adding conditions.

```bash
find /var/log -name "*.log" -size +20M     # larger than 20 MB
find . -type f -mmin -60                   # changed in the last 60 minutes
find . -type f -mtime -2                   # changed in the last 2 days
find . -name "*.pyc" -delete               # delete, after a test run without -delete
```

`-` means less than and `+` means more than. find counts whole 24 hour periods and drops the fraction, so `-mtime +7` starts to match when a file is at least 8 days old. `locate` is faster but searches an index that may be old. To search inside files, I use `grep -rn text folder/`.
? {0-1*} What is swap space? Is it bad if it is used?
! Swap is disk space that the kernel uses to hold memory pages that are not needed right now. It gives the machine some extra room and time when RAM is full. But disk is much slower than RAM.

Some used swap is not a problem by itself. Old, idle pages may stay there for days. The problem is constant movement. I run `vmstat 1` and look at `si` and `so`. If they stay above zero, the server is thrashing, and I look for the process that uses too much memory. `vm.swappiness` controls how willing the kernel is to swap. Many database servers set it low.
? {0-1*} What is in /etc/passwd, and where is the password?
! Each line describes one account with seven fields separated by colons: name, `x`, UID, main group ID, comment, home folder and login shell. Every user can read this file, because programs need it to turn user IDs into names.

The password is not there. A salted **hash** is stored in `/etc/shadow`, which only root can read, together with password age rules. Nobody can read the original password, not even root. Root can only set a new one with `passwd user`. To stop logins for a service account, I set its shell to `/usr/sbin/nologin`.
? {0-1} What is the difference between su and sudo?
! `su` changes to another user and asks for that user's password, so everybody who uses it needs to know the root password. `sudo` runs a command as root, or as another user, and asks for my own password. The rules are in `/etc/sudoers` and are edited with `visudo`.

sudo is better in a team. I can allow one person to restart one service only, each command is logged with a name, and access is removed without changing a shared password. `su - user`, with the dash, also loads the environment of the target user. `sudo -i` does the same for root.
? {1-2*} How do you run a job in the background, and keep it running after logout?
! `cmd &` starts it in the background. Ctrl+Z pauses a running command, `bg` continues it in the background, `fg` brings it back, and `jobs` lists them.

A background job can still receive SIGHUP when the session closes. Options:

- `nohup cmd > job.log 2>&1 &` ignores SIGHUP from the start.
- `disown` removes a job that is already running from the shell's list.
- `tmux` or `screen` keeps the whole session, so I can come back to it after a lost SSH connection.

For anything that must always run, I write a systemd service instead. It restarts after a crash and starts at boot.
? {1-2*} Explain the Linux boot process.
! 1. The firmware, UEFI or BIOS, tests the hardware and finds the boot device.
2. The boot loader, usually GRUB, loads the kernel and the initramfs.
3. The kernel starts its drivers. The initramfs contains what is needed to find and mount the real root filesystem.
4. The kernel starts PID 1. With an initramfs, this is first the `/init` in it, which mounts the real root file system and hands over to the real init, normally systemd.
5. systemd mounts the filesystems from `/etc/fstab` and starts services in dependency order until it reaches the default target, for example `multi-user.target`.
6. The login prompt and SSH are available.

To debug it, I use `journalctl -b` for this boot, `journalctl -b -1` for the previous one, and `systemd-analyze blame` to find slow services.
? {1-2*} What is a zombie process, and how is it different from an orphan?
! A **zombie** has finished, but its parent has not read its exit status with `wait()`. It uses no CPU or memory, only a process ID. It cannot be killed, because it is already dead. A few are harmless. Thousands can use up all process IDs, and they point to a bug in the parent.

An **orphan** is still running, but its parent has ended. PID 1 or a subreaper adopts it and collects its status later, so it is usually not a problem.

```bash
ps -eo pid,ppid,stat,cmd | awk '$3 ~ /^Z/'    # zombies with their parent PID
```

I fix or restart the parent. When the parent ends, the zombies are adopted and cleaned.
? {1-2*} What is the difference between "$@" and "$*"?
! Both hold all script arguments. With double quotes they differ. `"$@"` keeps each argument as a separate word. `"$*"` joins them into one string, with the first character of `IFS` between them, which is normally a space.

If I call the script with `"big file.txt" b`, a loop over `"$@"` runs twice and gets the correct file name. A loop over `"$*"` runs once with `big file.txt b`. Without quotes, both split at spaces and give three words. So I use `"$@"` to pass arguments on, and `"$*"` only to build a message for a log.
? {1-2*} What does set -euo pipefail do? Does it catch everything?
! It makes a script stop early instead of continuing after a problem.

- `-e`: exit when a command fails.
- `-u`: using an unset variable is an error.
- `-o pipefail`: a pipe fails if any part fails. Normally only the last command counts, so `false | true` looks successful.

It does not catch everything. `-e` is ignored for commands inside an `if` condition, or before `&&` and `||`. `local x=$(cmd)` hides a failure of `cmd`, because `local` itself succeeds. And `grep` returns 1 when it finds nothing, which can stop the script by surprise. So I still check important commands myself, and use `trap cleanup EXIT` to remove temporary files.
? {1-2*} A script works in the terminal but fails in cron. Why?
! The environment is different. I check these in order:

1. **PATH** is short, so commands are "not found". I use full paths or set `PATH` at the top of the crontab.
2. **Working folder**: relative paths start in the home folder.
3. **Startup files** are not read, so variables from `~/.bashrc` are missing.
4. **User**: the job may run as another user, without my permissions or SSH keys.
5. **Shell**: cron uses `/bin/sh` by default, so bash syntax can fail.
6. A `%` in the crontab line means a new line and must be escaped.

First I add `>> /tmp/job.log 2>&1` to see the real error. I can imitate cron with `env -i /bin/sh -c '/path/job.sh'`.
? {1-2*} What are SUID, SGID and the sticky bit?
! They are three extra permission bits.

- **SUID** on a program (`rwsr-xr-x`): it runs with the rights of the file's owner. `passwd` needs it, because it must change `/etc/shadow`. It is a risk on badly written programs.
- **SGID** on a directory: new files get the group of the directory, which is useful for shared folders. On a program, it runs with the file's group.
- **Sticky bit** on a directory (`drwxrwxrwt`): only the owner of a file, the owner of the directory, or root can delete it. `/tmp` uses it.

A shared team folder where members cannot delete each other's files is `chmod 3770 /srv/team`. To check a server, I list SUID programs with `find / -perm -4000 -type f 2>/dev/null`.
? {1-2*} What does load average measure? Is a load of 6 bad?
! It is the average number of processes that are running, waiting for a CPU, or blocked in uninterruptible sleep, usually on disk. The three values cover 1, 5 and 15 minutes.

Whether 6 is bad depends on the number of cores, which I check with `nproc`. On 16 cores it is fine. On 2 cores, about four processes are waiting. I also compare the values: 6, 3, 1 means load is rising, and 1, 3, 6 means a problem is ending. Then I look at the CPU. High load with a busy CPU means computation. High load with an idle CPU means processes are stuck on disk or network storage, so I look for state `D` in `ps`.
? {1-2*} What are environment variables, and where do you set them?
! They are name and value pairs that a process gets from its parent at start. Programs use them for settings, such as `PATH`, `HOME` or `DATABASE_URL`. `env` lists them and `export NAME=value` sets one for this shell and its children.

Where I set them depends on who needs them:

- one command: `LOG_LEVEL=debug ./app`
- my user: `~/.bashrc` or `~/.profile`
- all logins: `/etc/environment` or a file in `/etc/profile.d`
- a service: `Environment=` or `EnvironmentFile=` in its systemd unit

A running process does not see later changes, so it must be restarted. I am careful with secrets, because root and the same user can read `/proc/PID/environ`.
? {1-2} What is a file descriptor, and what do you do about "Too many open files"?
! A file descriptor is a small number that a process uses for an open file, socket or pipe. 0, 1 and 2 are stdin, stdout and stderr. Each process has a limit. The **soft** limit is what applies now, and the process may raise it up to the **hard** limit.

```bash
cat /proc/1234/limits | grep "open files"    # limits of the running process
ls /proc/1234/fd | wc -l                     # how many it uses now
lsof -p 1234 | awk '{print $5}' | sort | uniq -c    # which types
```

If the number grows all the time, it is a leak, for example connections or files that are never closed. I fix that. If it is stable but high, I raise the limit. For a systemd service that is `LimitNOFILE=`, not `ulimit` in my shell.
? {1-2} How do you print the 10th line of a file, delete blank lines, and show lines common to two files?
! ```bash
sed -n '10p' file                     # 10th line
awk 'NR==10' file                     # the same with awk
head -10 file | tail -1               # with head and tail
sed '/^$/d' file                      # remove empty lines
awk 'NF' file                         # also removes lines that hold only spaces
comm -12 <(sort a.txt) <(sort b.txt)  # lines in both files
```

`comm` needs sorted input, which is why I sort first. One small trap: if the file has only 7 lines, the `head` and `tail` version prints line 7, but `sed` and `awk` correctly print nothing. For a very large file, `sed -n '10{p;q}'` stops after line 10.
? {1-2} How do you list a 30 GB .tgz archive and extract one file from it?
! `tar -tzf archive.tgz | grep config` lists the names and finds the exact path. Then `tar -xzf archive.tgz path/inside/config.yml` extracts only that file, and `-C /tmp/out` chooses the target folder. The path must be written exactly as in the list, including a leading `./` if there is one.

It takes a while, because gzip has no index and tar must read the stream from the start. But I do not need space for the full content. If I only want to read the file, `tar -xzOf archive.tgz path/file | less` sends it to standard output. In a real incident I would also check free space with `df -h` first.
? {1-2} A service does not start after you changed its config. What do you do?
! I read the error before I change anything else.

1. `systemctl status myapp` shows the state and the last lines.
2. `journalctl -u myapp -n 50 --no-pager` shows the full message.
3. I test the config if the program supports it, for example `nginx -t` or `sshd -t`.
4. I look for the usual causes: a syntax error, a port already in use (`ss -tlnp`), a file the service user cannot read, or a missing folder.
5. If I changed the unit file, I run `systemctl daemon-reload`.
6. I start the program by hand as the service user to see its output.

If users are affected, I restore the old config first and find the reason afterwards. To avoid this next time: test before restart, and keep configs in version control.
? {1-2} An application writes a huge log file every day. How do you stop it from filling the disk?
! In the short term, I free space without breaking the process. If I delete an open log, the space is not returned. So I empty it: `: > /var/log/app.log` or `truncate -s 0 /var/log/app.log`.

In the long term, I add a logrotate rule: rotate daily or at a size, keep for example 14 files, and compress the old ones. The app must reopen its log after rotation. If it cannot, I use `copytruncate`.

Then I ask why it is so big. Often debug level is on in production, or one error repeats in a loop. Finally I put logs on a separate volume and add an alert at 80% disk use.
? {2-3*} You cannot SSH into a server. How do you troubleshoot it?
! The error message already says which layer has the problem.

| Message | Meaning | Check |
|---|---|---|
| Timed out | Packets get no answer | Server down, wrong IP, firewall or security group |
| Connection refused | Host is up, nothing listens on the port | sshd stopped or on another port |
| Permission denied (publickey) | Login rejected | User name, key, file permissions |
| Host key verification failed | The server's key changed | Rebuilt server, or a possible attack |

I run `ssh -vvv user@host` and `nc -vz host 22`. If I have a cloud console, I look at `systemctl status sshd` (the unit is called `ssh` on Debian and Ubuntu), `df -h`, memory, and the log in `/var/log/auth.log` or `/var/log/secure`. For keys, `~/.ssh` must be 700 and `authorized_keys` 600, owned by the user. If it broke after a reboot, I also check `/etc/fstab` and whether sshd is enabled at boot.
? {2-3*} What does the OOM killer do, and how does it choose a process?
! When the kernel cannot free enough memory, it ends a process to save the system. Each process has a score in `/proc/PID/oom_score`, based mainly on how much memory it uses. The highest score is killed with SIGKILL. `oom_score_adj`, from -1000 to 1000, changes the score, and -1000 protects a process.

I confirm it with `dmesg -T | grep -i "killed process"` or `journalctl -k`. The victim is not always the guilty one: a large database can be killed because a small job leaked memory.

In a container, the limit belongs to its cgroup. The process can be killed although the host has free memory. The sign is exit code 137 and `OOMKilled` in `docker inspect`. The fix is to find the leak or to set a realistic limit.
? {2-3} What is the difference between namespaces and cgroups?
! Namespaces control what a process can **see**. cgroups control how much it can **use**. Together with a separate root filesystem, they make a container.

With its own PID namespace, the app sees itself as PID 1. With its own network namespace, it has its own interfaces and ports, so ten containers can all listen on port 80 inside. A cgroup sets limits, for example 512 MB of memory and 1.5 CPUs, and counts the usage.

The effects are different. Above the CPU limit, a process is slowed down. Above the memory limit, it is killed. All containers share one kernel, so isolation is weaker than with a virtual machine. `lsns` lists namespaces, and `systemd-cgtop` shows usage per cgroup.
? {2-3} What happens when you type ls and press Enter?
! The shell splits the line and expands variables and wildcards. It checks if `ls` is an alias, a function or a builtin, and then searches the folders in `PATH`. It finds `/usr/bin/ls`.

Then it calls `fork()`, which makes a child process. The child sets up any redirections and calls `execve()`, which replaces its program with `ls` but keeps the PID and the open file descriptors. The kernel checks the execute permission, loads the program, and the dynamic linker loads its shared libraries.

`ls` reads the directory with system calls and writes to file descriptor 1, which is the terminal. It exits with a code. The shell was waiting, reads the code into `$?`, and prints the prompt again. `strace -f -e trace=process bash -c 'ls; true'` shows these steps. The fork appears there as `clone`. (With only `ls`, bash skips the fork and replaces itself.)
? {2-3} You own a file but cannot write to it. What are the possible reasons?
! I go from simple to rare:

1. The owner has no write bit: `ls -l`, then `chmod u+w`.
2. A folder on the path has no `x` for me: `namei -l /path/file`.
3. The filesystem is mounted read-only, sometimes automatically after disk errors: `findmnt -T file` and `dmesg`.
4. The disk is full, has no free inodes, or my quota is used: `df -h`, `df -i`, `quota`.
5. The file has the immutable flag: `lsattr file` shows `i`, and `chattr -i` removes it.
6. SELinux or AppArmor blocks it: `ls -Z` and `ausearch -m avc`.
7. It is a running program: the error is "Text file busy".

The exact error text helps: "Permission denied", "Read-only file system" and "No space left on device" point to different lines in this list.
? {2-3} How do you stop a cron job from running twice at the same time?
! I use a lock that the kernel manages:

```bash
*/5 * * * * flock -n /tmp/sync.lock /opt/sync.sh >> /var/log/sync.log 2>&1
```

`flock -n` tries to take a lock on the file. If another run holds it, it exits at once. The lock disappears when the process ends, also after a crash or `kill -9`. Only a background child that is still running keeps it.

A script that checks `if [ -f lock ]` and then creates the file is weaker. Two runs can check at the same moment, and after a crash the old file stays and blocks every later run.

`flock` only works on one machine. With several servers I need a shared lock, for example in the database, or a scheduler that starts one instance. I also make the job safe to repeat and add a `timeout`.
? {2-3} Someone added a wrong line to /etc/fstab and the server does not boot. How do you repair it?
! systemd waits for the disk, the mount fails, and the machine stops in emergency mode. I need the console, because SSH is not up yet.

1. Log in as root at the emergency prompt.
2. The root filesystem may be read-only, so I run `mount -o remount,rw /`.
3. I read `journalctl -xb` to find the failed mount.
4. I comment out the wrong line in `/etc/fstab`, then run `systemctl daemon-reload` and `mount -a`.
5. I reboot.

On a cloud server without a console, I stop it, attach its disk to another machine, fix the file there, and attach it back. To prevent this, I use UUIDs, add `nofail` for disks that are not essential, and always test with `mount -a` before a reboot.
? {2-3} Someone ran chmod -x on /bin/chmod. How do you fix it?
! The program file is still fine. Only the execute bit is missing, so I need another way to run it or to change the bit.

- Start it through the dynamic loader: `/lib64/ld-linux-x86-64.so.2 /bin/chmod +x /bin/chmod`. The path depends on the CPU and the distribution.
- Use another language: `python3 -c 'import os; os.chmod("/bin/chmod", 0o755)'`, or `perl -e 'chmod 0755, "/bin/chmod"'`.
- Copy a file that already has the bit and fill it: `cp /bin/ls /tmp/c; cat /bin/chmod > /tmp/c; /tmp/c +x /bin/chmod`. `cat` changes the content but keeps the mode.
- Reinstall the package: `apt install --reinstall coreutils`.

All of this is done as root. The question tests whether I understand that permissions are data in the inode, and not part of the program.
? {0-1} How do you look at a very large log file without loading all of it?
! I use `less`, not an editor. `less` reads only the part it shows, so a 20 GB file opens at once. `G` goes to the end, `/text` searches forward, `?text` searches backward, and `F` follows new lines like `tail -f`.

`cat` prints everything, which is useless for a big file. An editor may load the whole file into memory and hurt the server. For a time window I cut the part out first, for example `sed -n '/10:15/,/10:20/p' app.log | less`. Both times must appear in the log for that to work.
? {0-1} What is the difference between kill, pkill and killall?
! They all send a signal, SIGTERM by default. `kill` needs a process ID. `killall nginx` uses the exact program name. `pkill` uses a pattern, and with `-f` it compares the whole command line.

`pkill -f` is easy to misuse, because `pkill -f app` also matches every other command that contains "app". I run `pgrep -af app` first to see what would match. On some old Unix systems, `killall` really kills all processes, so I avoid it there.
? {0-1} Why do you need ./ to run a script in the current folder?
! The shell searches for commands only in the folders of `PATH`, and the current folder is normally not in it. With `./deploy.sh` I give a path, so no search is needed. The file also needs the execute permission.

It is a security choice. If the current folder were searched first, an attacker could put a file called `ls` into a shared folder, and I would run it by accident.
? {1-2} You get "Argument list too long" when you run rm *.log. Why, and how do you solve it?
! The shell expands `*.log` into all file names before `rm` starts. The kernel limits the total size of the arguments, and hundreds of thousands of names are too much. So `rm` never runs.

`find . -maxdepth 1 -name '*.log' -delete` solves it, because find goes through the files itself. `find ... -print0 | xargs -0 rm` also works, since xargs splits the names into several calls. A `for` loop works too, because no new program gets the full list, but it is slow.
? {1-2} How do you update a configuration file so that no program ever reads half of it?
! I write the new content to a temporary file **on the same filesystem** and then rename it: `cp new.conf app.conf.tmp && mv app.conf.tmp app.conf`. A rename inside one filesystem is atomic. A reader sees the old file or the new one, never a mixture.

If the temporary file is on another filesystem, `mv` copies and deletes, and that is not atomic. I also check owner and permissions, because the new file is a new inode. A program that already has the old file open still sees the old content until it reopens it.
? {1-2} What is the difference between VSZ and RSS, and which one tells you about a leak?
! VSZ is the virtual memory that the process has reserved. RSS is the part that is in RAM now. A large VSZ is often harmless, because reserved memory costs nothing until it is used.

For a leak I watch RSS over hours. If it rises steadily while the load is constant, I suspect a leak. I also watch swap, because pages that were moved out are missing from RSS. The sum of all RSS values is too high, since shared libraries are counted in each process. PSS divides shared pages fairly, and `smem` or `/proc/PID/smaps_rollup` shows it.
? {1-2} You need to copy two million small files to another server. scp is very slow. Why, and what do you do?
! The network is not the limit. Each small file costs extra steps: open, create, set permissions, and messages between the two sides. I send one stream instead:

```bash
tar -cf - photos/ | ssh host 'tar -xf - -C /srv'
```

If the copy may be interrupted, I use `rsync -a`, because it can be repeated and continues with the missing files. Several rsync processes on different folders can also help. Afterwards I compare the number of files on both sides.
? {1-2} Your systemd service shows "start request repeated too quickly". What happened?
! The program crashed again and again, and systemd stopped trying. By default the limit is 5 starts within 10 seconds. The message is not the cause. The cause is in the first crashes, so I read `journalctl -u myapp -n 100`.

After the fix, I run `systemctl reset-failed myapp` and start it again. I also set `RestartSec=` to a few seconds. Otherwise a short database outage can use up all tries in one second, and the service stays down after the database is back.
? {2-3} A Java or Node process uses 100% CPU. How do you find the code that causes it?
! 100% in `top` means one full core. I look inside the process with `top -H -p PID`, which lists its threads.

For Java, I convert the thread ID to hexadecimal with `printf '%x\n' TID` and find it as `nid` in the output of `jstack PID`. (Newer Java versions print `nid` in decimal, so no conversion is needed.) I take three dumps, some seconds apart. A method that is on top each time is the suspect. For Node, the main thread runs the JavaScript, so I take a CPU profile or a flame graph.

Typical causes are an endless loop, a slow regular expression, a very large JSON body, or constant garbage collection because the heap is nearly full. I then ask which request started it.
? {2-3} Someone deleted a log or data file that a running process still has open. Can you get it back?
! Yes, as long as the process keeps it open. The name is gone, but the inode and the data still exist. I must **not** restart the process.

```bash
sudo lsof -p 1234 | grep deleted           # shows the descriptor, for example 7w
sudo cp /proc/1234/fd/7 /srv/recovered.log
```

If the process is still writing, the copy is only the state at that moment. For a database file I first stop new writes or make a proper backup from the database. When the process closes the file, the space is freed and this way is lost.
? {2-3} Why can a container be killed for memory when the application's heap looks small?
! The cgroup counts more than the heap. It includes thread stacks, native libraries, memory-mapped files, buffers outside the heap, other processes in the container, and files written to a `tmpfs` such as `/dev/shm`. Page cache is counted too, but the kernel can usually free it before it kills anything.

I compare the heap with RSS and read `memory.stat` in the cgroup. For Java I leave room between `-Xmx` and the limit, or use `-XX:MaxRAMPercentage`. Many threads are a common surprise, because each one has its own stack.
? {1-2} A website returns 502 Bad Gateway. How do you investigate?
! 502 means that Nginx, or another proxy, got no valid answer from the application. I check scope first: all servers or one, all URLs or one, and since when.

1. `tail /var/log/nginx/error.log`. "Connection refused" means nothing listens on that port. "Upstream prematurely closed connection" often means the app crashed during the request.
2. `systemctl status shop` and `journalctl -u shop -n 50` for the reason.
3. `ss -tlnp | grep 3000` to see whether the app listens on the port and address that Nginx uses.
4. `curl http://127.0.0.1:3000/health` to test the app without Nginx.

If it started with a deploy, I roll back first. A 504 is different: the app answers too slowly, so I look at slow queries and remote calls.
? {2-3} What do many sockets in CLOSE-WAIT mean, and how is that different from TIME-WAIT?
! `CLOSE-WAIT` means that the other side has closed the connection and my program has not. The kernel keeps the socket until the program calls `close()`, so there is no timeout. A growing number is a bug in my code, for example an HTTP response that is not closed on an error. In the end the process has no file descriptors left.

`TIME-WAIT` appears on the side that closed first. The kernel keeps it for 60 seconds on Linux, to handle late packets. It is normal and goes away. Thousands of them usually mean many short connections, and keep-alive or a connection pool reduces them.

I count states with `ss -tan | awk 'NR>1 {print $1}' | sort | uniq -c`.
? {1-2} Why do you put Nginx in front of an application server?
! It takes over work that the application should not do. It terminates TLS, serves static files, compresses, limits request size and rate, and buffers slow clients so that they do not block an application worker. It can also spread requests over several copies of the app.

The app can run as a normal user on a high port and listen only on `127.0.0.1`. I pass `Host`, `X-Forwarded-For` and `X-Forwarded-Proto`, or the app does not know the real client and protocol. The app must trust these headers only when they come from the proxy, because a client can send them too.
? {0-1} What is the difference between git merge and git rebase?
! Both bring the changes of one branch into another. Merge creates a commit with two parents and leaves existing commits unchanged. Rebase takes my commits and writes them again on top of the other branch, so they get new ids and the history is a straight line.

I rebase my own feature branch before a pull request, because it is easier to read. I do not rebase a branch that other people work on, because their copies no longer match. After a rebase of my own branch, I push with `--force-with-lease` and not with `--force`.
? {0-1} What is the difference between git fetch and git pull?
! `git fetch` downloads new commits from the remote and updates `origin/main`. My branch and my files stay as they are, so it is always safe. `git pull` is a fetch plus a merge, or plus a rebase with `--rebase`, so it changes my branch and can cause conflicts.

When I want to look first, I run `git fetch` and then `git log HEAD..origin/main --oneline` to see what is new.
? {1-2} You committed a password and pushed it. What do you do?
! I change the password first. Everything else comes later, because I must assume that somebody or some bot has already seen it. A new commit that deletes the file is not enough, since the old commit still contains it.

Then I check the access logs for the old password. After that I remove it from the history with `git filter-repo`, force-push after telling the team, and ask everybody to clone again. Forks and caches may still have it, which is why the change of the password is the real fix. To prevent it, I use `.gitignore`, a secret scanner in the build, and a secret store in place of files.
? {1-2} What are RPO and RTO? Give an example.
! RPO is the maximum amount of data we accept to lose, measured in time. RTO is the maximum time until the service works again.

Example: a shop has a nightly backup at 02:00, and the disk fails at 15:00. We lose 13 hours of orders. If the restore takes 3 hours, we are down for 3 hours. If the business says "RPO 5 minutes, RTO 1 hour", this plan fails on both. I would archive the database log continuously to get a small RPO, and keep a standby server ready to get a small RTO. Both cost money, so the numbers must come from the business.
? {2-3} How do you know that your backups work?
! Only by restoring them. I automate a restore into an empty environment, for example each week, and compare facts: the number of rows, the time of the newest record, and some files opened at random. The job measures its own duration, so I also know whether the RTO is realistic.

Every day I monitor three simple things: the backup is there, its size is close to yesterday's, and the "success" message arrived. A missing message raises an alert. I also check that one copy is outside the main account and cannot be deleted for some weeks, and that at least two people can reach the encryption key.
? {1-2} What is the difference between a file descriptor, an open file and an inode?
! They are three levels. The **descriptor** is a number in one process. It points to an **open file** in the kernel, which holds the position and the mode. That one points to the **inode**, which holds the owner, the rights, the size and the place of the data.

I use this to explain daily effects. After `fork()`, parent and child share one open file, so they also share the position. Two separate `open()` calls have separate positions. A rename changes only a folder entry, so a process that has the file open does not notice. And the rights are checked at `open()`, so a later `chmod` does not stop a process that already has the file.
? {2-3} What does the kernel do when you delete a file that is in use?
! `rm` calls `unlink()`. The kernel removes the name from the folder and lowers the link count in the inode. If the count is 0 and nobody has the file open, it frees the blocks. If a process has it open, the inode stays until the last descriptor is closed.

So the space does not come back, `du` does not see the file, and `df` still counts it. I find it with `lsof +L1`. If I cannot restart the process, I empty the file through its descriptor: `truncate -s 0 /proc/PID/fd/7`.

The same rule is useful too. A program can create a temporary file and unlink it at once. The kernel then removes the data even if the program crashes.
? {2-3} How does a signal reach a process? Can one get lost?
! `kill()` sets a bit in the process. When a thread returns from the kernel to its own code, the kernel looks at the pending bits that are not blocked, and runs the default action or the handler.

Yes, signals can merge. A normal signal is one bit, so five SIGUSR1 before the delivery count as one. That matters for SIGCHLD: two children can end with only one signal, so the handler must call `waitpid` with WNOHANG in a loop. Real-time signals have a queue.

A process in uninterruptible sleep does not return to its own code, so nothing is delivered until the wait ends. Some waits in the kernel are "killable": only these end early for SIGKILL.
? {1-2} What may you do inside a signal handler?
! Very little. The handler can interrupt any line of the program, also `malloc()` while its lock is held. If I call `malloc()` or `printf()` there, the program can hang or damage its memory. In C, only async-signal-safe functions are allowed.

So the handler sets a flag of the type `volatile sig_atomic_t`, and the main loop checks it. In Python the handler runs in the main thread between two bytecode instructions, so it is less dangerous, but I use the same pattern. In Java I use a shutdown hook, which runs in its own thread and must wait until the current work is finished.
? {1-2} What are Linux capabilities? Give an example.
! They divide the power of root into about 40 separate rights. A process can have one without the others. `CAP_NET_BIND_SERVICE` allows ports below 1024, and `CAP_NET_RAW` allows raw packets, which `ping` needs.

If my app must listen on port 443, I do not run it as root. I set `AmbientCapabilities=CAP_NET_BIND_SERVICE` in its systemd unit, or I put a proxy in front. I look at the current set with `grep Cap /proc/PID/status` and `capsh --decode`. `CAP_SYS_ADMIN` covers so much that I treat it like root.
? {2-3} How does setuid work, and what protects against misuse?
! When I start a program with the setuid bit, `execve()` sets the effective user ID to the owner of the file, often root. The real user ID stays mine, so the program can check who called it. `passwd` works like this.

Every bug in such a program gives root to local users. PwnKit in 2022 was such a case in `pkexec`. Protections: the kernel ignores the bit for scripts, on `nosuid` mounts and when `no_new_privs` is set. The loader ignores dangerous environment variables. I list these files with `find / -perm -4000`, remove the bit where it is not needed, and set `NoNewPrivileges=yes` for services.
? {2-3} free shows enough memory, but the server is slow. How do you check for memory pressure?
! "Available" is only an estimate. I read `/proc/pressure/memory`. `some` is the share of time in which at least one task waited for memory, and `full` is the share in which nobody could work. A `full avg60` of 10 means that a tenth of the time is lost.

Then I look at `vmstat 1` for `si` and `so`, at major page faults, and at the cgroups: a container can be short of memory while the host has plenty. If the pressure is 0, memory is not the reason, and I look at I/O pressure and at remote calls.
? {2-3} Read this: "Memory cgroup out of memory: Killed process 2280 (python3) anon-rss:65152kB". What do you do next?
! "Memory cgroup" says that a group reached its own limit, and not the whole host. `anon-rss` says that the process had 64 MB of heap or stack.

I read the lines above it: `usage` and `limit` for the size of the limit, and the task table for the other processes in the group. Its `rss` column is in pages of 4 kB. Then I ask if the memory grew slowly, which suggests a leak, or in one jump, which suggests one large request. If it is flat and just below the limit, I raise the limit. If it grows for ever, I take two memory snapshots and look for the line. For the time until then, I calculate when it will happen again.
? {1-2} iostat shows %util at 100. Is the disk the bottleneck?
! Not necessarily. `%util` is the part of the time in which at least one request was running. An SSD or a cloud volume handles many requests at the same time, so it can be at 100% and still do much more.

I look at `r_await` and `w_await`, which are the times that the program feels, and at the number of requests. If the wait rises and the number of requests does not, the disk is at its limit. In the cloud, a flat line at a round number, such as 3,000 per second, is the limit of the volume. I compare all of this with a normal day.
? {2-3} Clients see delays of almost exactly one second, but the application logs are fast. What do you suspect?
! A lost packet at the start of a connection, because the first repeat of a SYN comes after about one second. A common reason is a full accept queue: the kernel has finished the handshake for the waiting connections, the program does not call `accept()` fast enough, and new packets are dropped. The application never sees the lost time.

I check `nstat -az TcpExtListenOverflows` and `ss -ltn`, where `Recv-Q` is the current queue and `Send-Q` its limit. The limit is the smaller of the `listen()` argument and `net.core.somaxconn`. A longer queue helps against bursts. If it is always full, the program needs more workers. If the counters are 0, I look for packet loss or a slow DNS server.
? {2-3} A proxy logs "Cannot assign requested address". What is the reason, and what is the fix?
! It has no free source port left for this target. The default range is 32768 to 60999, so 28,232 ports, and each closed connection keeps its port in TIME-WAIT for 60 seconds. This allows about 470 new connections per second to one address and port.

The fix is to reuse connections: keep-alive from the proxy to the backends. Then a few hundred connections are enough. More backend addresses or a wider port range also help. I do not begin with `tcp_tw_reuse`.
? {1-2} What is the difference between Type=simple and Type=notify in a systemd unit?
! It decides when systemd thinks that the service has started. With `simple`, this is right after the fork, even before the program has loaded. With `notify`, the program sends a message when it is really ready.

It matters for the order. If service B has `After=A`, and A is `simple`, B can start while A still loads, and its first connection fails. With `exec`, systemd at least notices a wrong path. I use `notify` if the program supports it, and I let B retry in any case, because A can also restart later.
? {2-3} How do you prove and find a memory leak in production?
! First I draw RSS over time and over the number of requests. A line that rises with the requests and never falls, also at night, is a leak. A curve that becomes flat is a cache. From the slope I calculate how long I have.

Then I look at the kind of memory in `smaps_rollup`: anonymous, file or shared. For a garbage collected language I compare the heap with RSS. If the heap grows, I take two snapshots and compare them: `tracemalloc` in Python, a class histogram and a heap dump in Java. If only RSS grows, it is native memory or threads.

I do this on one instance that is out of the load balancer or has little traffic, because snapshots cost time. The fix is usually a limit for a cache, or a missing close on an error path.
? {1-2} What does the shell show as exit code 141, and is it an error?
! 141 is 128 + 13, and signal 13 is SIGPIPE. The program wrote to a pipe whose reader had already ended. `yes | head -1` is the usual example: `head` has its line and exits, and the next write of `yes` ends it.

It is normal in such a pipeline. But with `set -o pipefail`, the whole line counts as failed, and with `set -e` the script stops. If this is expected, I let the reader read everything, for example with `awk 'NR==1'` in place of `head -1`, or I handle the code 141.
@@sources
- Linux interview questions and answers (beginner to advanced), GUVI | https://www.guvi.in/blog/linux-interview-questions-and-answers/
- Linux interview questions, KodeKloud | https://kodekloud.com/blog/linux-interview-questions/
- Linux sysadmin and DevOps interview questions, GitHub (dikshie) | https://github.com/dikshie/linux-sysadmin-interview-questions
- Test your sysadmin skills, GitHub (trimstray) | https://github.com/trimstray/test-your-sysadmin-skills
- Shell scripting interview questions, Codecademy | https://www.codecademy.com/resources/blog/shell-scripting-interview-questions
- Shell scripting interview questions, upGrad | https://www.upgrad.com/blog/shell-scripting-interview-questions
- Shell scripting interview questions, junyangz | https://note.junyangz.com/2019/shell-scripting-interview-questions/
- Signals overview, signal(7), Linux man-pages | https://man7.org/linux/man-pages/man7/signal.7.html
- Pipes and PIPE_BUF, pipe(7), Linux man-pages | https://man7.org/linux/man-pages/man7/pipe.7.html
- Capabilities, capabilities(7), Linux man-pages | https://man7.org/linux/man-pages/man7/capabilities.7.html
- listen(2), Linux man-pages | https://man7.org/linux/man-pages/man2/listen.2.html
- iostat(1), sysstat manual | https://man7.org/linux/man-pages/man1/iostat.1.html
- systemd.service(5), systemd manual | https://man7.org/linux/man-pages/man5/systemd.service.5.html
- Pressure stall information, Linux kernel documentation | https://docs.kernel.org/accounting/psi.html
- Virtual memory settings, Linux kernel documentation | https://docs.kernel.org/admin-guide/sysctl/vm.html
- IP settings, Linux kernel documentation | https://docs.kernel.org/networking/ip-sysctl.html
- Ramfs, rootfs and initramfs, Linux kernel documentation | https://docs.kernel.org/filesystems/ramfs-rootfs-initramfs.html
- The OOM killer, Linux 6.12 source code | https://github.com/torvalds/linux/blob/v6.12/mm/oom_kill.c
- TASK_KILLABLE, LWN.net | https://lwn.net/Articles/288056/
