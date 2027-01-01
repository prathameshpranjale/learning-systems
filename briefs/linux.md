@@ 0 | Files, finding things and permissions
Simple: Many people and programs share one Linux computer. So each file carries a small table that says who may read it, change it or run it. There are three groups of people: the owner, a team, and everybody else. Folders have such a table too, and it decides who may add or remove files.
Like: A shared binder in an office
- user=owner users=team > file-text | One page has its own rule: the author may write on it, the team may read it. | The rights of a file: read, write, execute
- user-x > book-open* file-text! | Somebody who may not touch the page can still take it out, because the binder is open to all. | Deleting needs write and execute on the folder, not on the file
- bookmark bookmark! > file-text* | Two labels lead to one page. Pull one off, and the page is still found by the other. | Hard links: the data stays until the last name is gone
Remember:
- Read counts 4, write 2, execute 1. So 640 means: owner reads and writes, group reads, others nothing.
- On a folder, `x` lets you enter and reach the files. Without it, the rights of the file do not help.
- Never repair a problem with 777 (everybody may do everything). Find the folder or file that lacks one right, and add only that.
Quiz: 1, 3, 9

@@ 1 | Text processing and pipes
Simple: A server writes one line of text for each request, often millions a day. Nobody can read that. Linux has many small tools that each do one job, such as picking lines or counting them. You connect them in a row, called a pipe, so that each tool works on the result of the one before.
Like: Counting the coins in a jar
- coins > filter > coins* | Pour out the jar and keep only the coins you ask about. | `grep` or `awk` keeps the lines and columns you need
- coins coins~ > layers* | Put equal coins next to each other. Otherwise you count the same kind twice. | `sort` comes first, because `uniq` only merges neighbours
- layers > calculator > trophy | Count each pile, and place the highest pile in front. | `uniq -c` counts, `sort -rn` and `head` show the top
Remember:
- The pattern `sort | uniq -c | sort -rn | head` answers most "top ten" questions.
- Build a pipe one step at a time, and look at the output after each step.
- Redirections work from left to right: `> f 2>&1` puts errors into the file too, `2>&1 > f` does not.
Quiz: 2, 7

@@ 2 | Processes, signals and services
Simple: A process is a program that is running. Sometimes it has to stop, for example to install a new version. Linux can ask it to stop, and then it may finish its work first. Linux can also end it by force, and then nothing is saved or cleaned up.
Like: Closing time at a swimming pool
- bell > waves user | A bell asks the swimmers to leave. They finish the lap, dry off and pack their things. | SIGTERM: a request, the program can clean up
- user-x timer! | One swimmer does not react. The lifeguard waits for some minutes. | The grace period, 30 seconds by default in Kubernetes, a system that runs programs on many servers
- zap! > door-closed | Then the lifeguard pulls the swimmer out at once. Towel and bag stay behind. | SIGKILL: cannot be refused, no cleanup
Breaks: A lifeguard can always pull a swimmer out. A process that waits for a disk (state D) may not react even to SIGKILL until the wait ends.
Remember:
- Send SIGTERM first and wait. Use `kill -9` only when that did not work.
- A zombie is already dead. Its parent has to collect the exit code, so repair or restart the parent.
- systemd starts, stops and watches services, and `journalctl` shows what they wrote.
Quiz: 5

@@ 3 | Disk, memory and network commands
Simple: Linux can tell you how full the disk is, how much memory is left and who uses the network. But some of these numbers mislead. A disk can be full although you find no big files, and memory can look used up although the computer is fine.
Like: A full hotel with an empty guest list
- clipboard-list=3_names hotel!=full | The list shows only three guests, yet the hotel has no free room. | `du` adds up the files with a name, `df` counts the used space
- eraser > user bed* | Names were crossed off, but those guests are still asleep in their rooms. | A deleted file that a program still has open
- door-open > bed=free | The rooms are free only when the guests really leave. | Space comes back when the program closes the file
Breaks: The hotel explains the disk only. For memory, look at "available" and not at "free": Linux uses spare memory for copies of files and gives it back when programs need it.
Remember:
- `df` says full and `du` finds little: look for deleted open files with `lsof +L1`.
- There is space but writing fails: check `df -i`, because the number of files is limited too.
- Exit code 137 is 128 + 9: the program was killed by force, often because memory ran out.
Quiz: 0, 4, 10

@@ 4 | Scenario: the server is slow
Simple: "The server is slow" can have many reasons. Guessing and changing things at random makes it worse. A fixed order of checks helps: computing power, memory, disk, network and errors. Each check removes some reasons, until one is left.
Like: A doctor and a patient who feels weak
- user stethoscope | The patient only says "I feel weak". That can be a hundred things. | The report "the server is slow" names no cause
- thermometer watch > clipboard-list* | The doctor checks temperature and pulse in a fixed order and writes down each number. | CPU, memory, disk, network and errors, one after the other
- pill pill! pill! | Three pills at once would be a mistake. Nobody would know which one helped. | Change one thing at a time
Remember:
- Busy CPU: look at your code. Idle CPU, but high load (many programs run or wait): look at the disk or network storage.
- If everything looks calm, the server waits for somebody else: a database, another service or a lock.
- Ask what changed. If a new version caused it, go back first and search for the cause afterwards.
Quiz: 6

@@ 5 | The filesystem tree, boot, mounts and LVM
Simple: Linux shows all disks as one tree of folders. An extra disk gets no letter of its own. It is attached to a folder, and this is called mounting. When the computer starts, it attaches only the disks on a list. A disk that is missing there is not attached after a restart.
Like: A storeroom behind a door in the shop
- store door-open > warehouse | A door in your shop leads to a rented storeroom next door. It feels like one shop. | A disk is mounted on a folder such as `/data`
- moon > key list-checks* | Each morning the caretaker unlocks only the doors on the list. | At boot, systemd mounts what `/etc/fstab` lists
- door-closed! > boxes | Your door is not on the list. New goods are put down in the small corridor. | The disk is not mounted, so files land on the main disk (root disk)
Remember:
- `mount` works until the next restart. A line in `/etc/fstab` makes it permanent.
- Run `mount -a` after each change of fstab. An error now is cheap, at the next boot the server may not come up.
- LVM joins disks into one pool and cuts volumes from it. When a volume grows, the filesystem on it must grow too.
Quiz: 17, 19

@@ 6 | Users, sudo and the shell environment
Simple: Linux knows each user by a number and checks that number before it opens a file. Normal users have only a few rights. If you need more power for one task, `sudo` gives it to you for that one command. Programs that you start also get a copy of your settings.
Like: The entrance of a theatre
- user=actor > door-closed! door-open~ | The guard sees that you are an actor and reads only the rule for actors. Other rules do not count. | The kernel, the core of Linux, picks one class: owner, group or others
- user badge-check > stamp | For one errand you get a pass for the office. Your name goes into a book. | `sudo` runs one command as root, the user with all rights, and logs it
- notebook-pen > copy=helper | Your helper gets a copy of your notes. Changes in the copy never reach you. | A child process copies the environment variables
Remember:
- Only one class of rights is checked. An owner without the read right cannot read, even if all others can.
- Use `usermod -aG` to add a group. Without `-a`, all other extra groups are removed.
- A command works by hand but not in cron (timed jobs)? Cron did not read your startup files, so `PATH`, its list of folders, is short.
Quiz: 13, 14, 16

@@ 7 | Bash scripting and the exercises that get asked
Simple: A script is a list of commands in a file. Bash reads and runs it, so the computer can repeat your work. It does exactly what the text says, also when a value is missing or a name has a space in it. Most script mistakes come from such values, so a good script checks them first.
Like: An order for a moving company
- truck > package=room_5 | The order says "Empty room 5". The movers empty room 5. | A variable holds the right folder
- file-text!=room_? > house! | Once, the number is missing. The movers read "Empty" and clear the whole house. | With an empty variable, `rm -rf "$DIR/"*` becomes `rm -rf /*`
- hand > phone-call* | A careful team stops at a blank field and asks. | `"${DIR:?not set}"` stops the script
Remember:
- Put double quotes around variables. Without them, a file name with a space becomes two names.
- Use `"$@"` to pass all arguments on, because it keeps each one separate.
- Exit code 0 means success, everything else is a failure. 127 means that the command was not found.
Quiz: 12, 15, 21

@@ 8 | Regular expressions with grep, sed and awk
Simple: Sometimes you do not know the exact text you search for, only its form: "four digits", or "a word at the start". A regular expression describes such a form with signs. Three tools use it: `grep` finds lines, `sed` changes text, and `awk` works with columns.
Like: One question for each tool, on the same log file
- file-text search > rows-3* | `grep -E 'ms=[0-9]{4,}' app.log` shows only lines with a time of four or more digits.
- file-text pencil > file-text* | `sed 's/asha/user1/' app.log` prints the text with a new name in it.
- columns-3 sigma > calculator* | `awk` takes the column with the time and adds it up for each page.
Remember:
- A dot means any character. For a real dot, write `\.` or use `grep -F`.
- In a pattern, `*` repeats the item before it. In the shell, `*` stands for any text.
- `sed` prints every line by default. Use `-n` if you want only the lines that you name.
Quiz: 20, 24

@@ 9 | Packages, archives, logs and scheduled jobs
Simple: A server needs regular care: install updates, pack old files, and start jobs at fixed times. Log files need care too, because they grow until the disk is full. So each night the old log gets a new name, a fresh one begins, and the oldest are deleted.
Like: The guest book of a museum
- book=old > archive | In the evening the full guest book goes to the shelf and gets the label "1". | The tool logrotate renames `app.log` to `app.log.1`
- book*=new user > book!=old | A new book lies on the table. But one visitor still holds the old one and writes on. | The program has the old file open, not the name
- bell > user book*=new | The attendant calls: "Please take the new book." | A signal tells the program to open its log again
Remember:
- Renaming a log does not stop the writer. The program must open it again, or `copytruncate` copies the file and then empties it.
- If a job can run longer than its interval, protect it with `flock`, so that two copies never overlap.
- Let a job report each success. The alarm fires when the report is missing.
Quiz: 11, 22

@@ 10 | What happens when you run a command, and what a container really is
Simple: The shell is the program that reads your commands. To run one, it makes a copy of itself, and the copy turns into the new program. A container starts as a normal program too. Linux only limits what it can see and how much it can use. It is not a small computer of its own.
Like: Workers in one big workshop
- user fence user | Walls are put around one worker, who now sees only one table and one door. | Namespaces decide what the process can see
- gauge > user plug* | A meter limits how much power this worker may use. | cgroups limit CPU and memory
- flame! > user! user! | All share one heating system. If it breaks, every worker is cold. | All containers use the kernel of the host, the computer they run on
Breaks: Over the CPU limit a container only gets slower. Over the memory limit the kernel ends it, with exit code 137.
Remember:
- `fork()` makes the copy, `execve()` loads the new program into it, and `wait()` collects the exit code.
- Namespaces limit what a process sees. cgroups limit what it uses.
- Programs collect output before they write it. After `kill -9`, the last lines of a log can be missing.
Quiz: 18, 23, 46

@@ 11 | Virtual memory, scheduling and how processes talk
Simple: Many programs run at the same time on one computer, and each acts as if the memory belonged to it alone. Linux makes this possible. It translates the addresses of each program into real places in memory, and it lets the programs take turns on the processor.
Like: Two school classes and one cloakroom
- users=class_A users=class_B | Both classes have a hook number 7. Nobody mixes them up. | Two programs use the same address for different data
- id-card > map* > pin | The caretaker's list says which real hook belongs to which class and number. | The page table turns virtual addresses into real ones
- shirt > snail warehouse | Coats that nobody needs go to the cellar. Fetching one back takes long. | Swap: unused pages move to the slow disk
Remember:
- RSS is the memory that a process has in RAM now. VSZ is only what it has reserved.
- A race means that the result depends on timing. A lock, which lets only one in at a time, fixes it.
- A deadlock is a circle of waiting. Take locks in the same order everywhere.
Quiz: none

@@ 12 | SSH keys, your own systemd service and basic hardening
Simple: With SSH you work on a distant server. Strangers try to guess its passwords, so a key pair is safer. The secret half stays on your laptop, and the server knows only the public half. Your app then runs there as a service, and Linux can start it at boot and again after a crash.
Like: A bank that knows your signature
- pen-line > landmark | Once, you give the bank a sample of your signature. | The public key goes into `authorized_keys` on the server
- landmark > file-text user | At each visit you sign a fresh sheet of paper. Your hand never leaves you. | The laptop signs, the private key is never sent
- file-text scan-line > door-open* | The clerk compares it with the sample and lets you in. | The server checks the signature with the public key
Breaks: In the bank only you are checked. With SSH the server must prove first who it is, and your laptop compares that with a list of known servers.
Remember:
- Test a new SSH setting in a second terminal before you close the first one.
- `start` runs a service now, `enable` starts it at every boot. Usually you want both.
- Run an app under its own user and not as root, so that a break-in can do less harm.
Quiz: none

@@ 14 | Incident walk-through: from the alert to the fix
Simple: Something is broken and customers see errors. The best first step is not to search for the cause. First find out who is affected, and lead the customers away from the broken part. Then you can examine it in peace, repair it, and make sure that it does not happen again.
Like: Three ticket counters at a station
- users > ticket ticket ticket! | One of three counters sells nothing. It got new rules this morning. | One of three servers fails after a new version
- users > ticket* ticket* | You send all travellers to the other two counters. | Take the server out of the load balancer, which spreads the visitors
- search > pencil! pencil! | The pens are gone. The new rules forgot to say: put the pen back. | Each failed call leaves one connection open until the limit is reached
Remember:
- Protect the users first. Do not restart the sick server at once, because that deletes the evidence.
- Many connections in CLOSE-WAIT mean that our own program forgets to close them.
- A higher limit does not repair a leak. It only moves the next crash to a later hour.
Quiz: 25, 26

@@ 15 | Deploying a web app on a fresh server: Nginx, TLS and releases
Simple: You want to put your website on a new server. Visitors should not talk to your app directly. A program called Nginx stands in front, handles the secure connection (TLS) and passes each request on. Every new version gets its own folder, so you can go back to the old one quickly.
Like: The reception of a company
- users > user*=reception | All visitors go to the reception. Nobody walks into the back office. | Nginx takes the requests, the app listens only inside the server
- user=reception > door-closed! | The back office is empty. The reception can only say: "Nobody answers." | Error 502: Nginx gets no valid answer from the app
- signpost > folder~=v1 folder*=v2 | New price lists lie beside the old ones. A sign points to the valid ones. | The link `current` points to one release. Going back means moving the link
Remember:
- Run `nginx -t` before a reload. It finds mistakes while the old settings still work.
- A certificate expires soon. Test the renewal now, and watch the end date from outside.
- Going back to the old code does not undo changes in the database. So only add what the old version can ignore.
Quiz: 27, 28

@@ 16 | Git and the shell in daily work
Simple: Git remembers every saved state of your code, so you can go back and see who changed what. A saved state is called a commit. Before you undo something, ask one question: do other people already have this commit? The answer decides which command is safe.
Like: A recipe book that a family shares
- pencil eraser > file-text | A recipe is still on your own desk. You may rub it out and write it again. | A local commit: `git reset` or `--amend` is fine
- users book! > book*=+1_page | It is already in every copy. So you send a page that corrects it. | A pushed commit: `git revert` adds the opposite change
- book-open scissors > search* | Some page spoiled the cake. Test the middle, then the middle of the half that is left. | `git bisect` halves the commits with each test
Remember:
- Undo shared commits with `git revert`. Never rewrite commits that other people use.
- Commits lost by `git reset --hard` are still listed in `git reflog`, the diary of your moves, for a while.
- A password in a pushed commit is known. Change the password first, and clean the history later.
Quiz: 29, 30

@@ 17 | Backups and restore: a plan that works on a bad day
Simple: Disks break, and people delete the wrong things. A backup is a second copy for that day. Two questions shape the plan: how much new data may we lose, and how long may we be closed? And only a copy that you have really restored once deserves trust.
Like: The photo album of a family
- droplet! > book! book! | A flood in the cellar destroys the album, and the copy that lay beside it. | A copy on the same system is lost together with the original
- house > book*=copy house | A third album is safe at the home of your aunt in another town. | One copy must be in another place
- book-open glasses > badge-check | Each year you open it and check that the pictures are there. | The restore drill: test the backup before you need it
Remember:
- RPO says how much data you may lose. RTO says how long the restore may take.
- A replica (a live copy) or RAID (several disks as one) is not a backup, because a wrong delete reaches it at once.
- Practise the restore on an empty machine and measure the time.
Quiz: 31, 32

@@ 18 | Open files inside the kernel: descriptors, inodes and name lookups
Simple: The name of a file and the file itself are two things. A name only leads to the data. When a program opens a file, it gets a number (descriptor) and a reading position, and it does not need the name any more. So a program can go on reading a file that you have deleted.
Like: A book in the reading room
- id-card > book | A card in the catalogue tells you where the book is. | The name in a folder leads to the inode, which knows the data
- users bookmark* book | Two friends read together and share one bookmark. Each continues where the other stopped. | Parent and child share one open file after `fork()`
- id-card! user book | The card is thrown away. You still sit there and read. | `rm` removes the name, the open file stays
- book > recycle | The paper is recycled after the last reader has gone. | Space is free when no name and no open file is left
Remember:
- `rm` removes a name. The data goes when the last name is gone and the last program has closed the file.
- Rights are checked when a file is opened. A later change of the rights (`chmod`) does not stop a program that has it open.
- Write a new file and rename it. Then readers see the old one or the new one, never half of it.
Quiz: 33, 34

@@ 19 | Signals from the inside: pending, blocked, handled
Simple: A signal is a tiny notice from Linux to a program, such as "please stop". It can interrupt the program in the middle of its work, so the reaction must be very small. Linux notes only that the signal is there, not how often it came. So several equal signals can become one.
Like: A tailor with a call lamp
- hand hand hand > lightbulb* | Three people press the button. There is one lamp, and it is on. Nobody can see "three". | A normal signal is one bit, not a counter
- lightbulb > scissors shirt! | The lamp goes on in the middle of a cut. Running off now would ruin the cloth. | A handler can start in the middle of any line, even while a lock is held
- sticky-note > scissors door-open | So the tailor notes "stop", finishes the cut, and then goes home. | The handler sets a flag, and the main loop ends cleanly
Breaks: The lamp is the same for all notices. In Linux each signal has its own bit, and the special real-time signals do have a queue.
Remember:
- Do nearly nothing in a signal handler, the code that reacts. Set a flag, and let the normal code do the work.
- SIGCHLD says that a child has ended. Collect all ended children in a loop, because two can share one signal.
- A signal is a hint. Use a queue or a database for messages that must not get lost.
Quiz: 35, 36

@@ 20 | Rights below chmod: ACLs, setuid, capabilities and hardened services
Simple: The user root may do everything. Some programs need one special right, for example to open port 443, the network door for secure web pages. If they run as root, a thief who breaks in gets everything. So Linux can cut the power of root into small parts and give a program only the part that it needs.
Like: Keys for the cleaner of a big building
- user key!=all_doors > building | The cleaner gets the master key, only to open one storeroom. | A service runs as root because of one port
- ghost key! > door-open! lock-open! | The key is stolen. Now the thief can open every door. | A bug in the service gives the attacker all rights
- user key*=1_door > door-open | Better: a key that fits one door. A thief could open only that room. | One capability, a small part of root's power, such as `CAP_NET_BIND_SERVICE`
Remember:
- Give a service its own user and one capability, and not the whole power of root.
- An ACL gives rights to one more user. But `chmod`, the command for rights, can silently switch this off.
- A setuid program runs with the rights of its owner. If that is root, one mistake in it can make everybody root.
Quiz: 37, 38

@@ 21 | Memory pressure: reclaim, swap, PSI and the OOM report
Simple: Memory does not run out from one second to the next. First Linux throws away copies that it can read again. Then programs must wait while it searches for free space. At the end it kills a program to save the rest. If you measure the waiting, you are warned early.
Like: A kitchen with too little table space
- cooking-pot book-open~ | Tables are full. The cook puts cookbooks away. They can be fetched again. | Linux drops file pages from the cache
- chef-hat timer! | Now the cook must clear a place before each step, and waits. | Direct reclaim: programs wait for memory
- package > warehouse | Things that are rarely used go to the cellar. It helps for a while. | Swap moves idle pages to disk
- trash-2 cooking-pot! | No place is left. The biggest pot is thrown out. | The OOM (out of memory) killer ends the process with the most points
Breaks: A cook would throw out the pot that makes the trouble. Linux looks mainly at size, so an innocent program can be killed. You can change the order yourself.
Remember:
- PSI is a Linux number: the share of time lost by waiting for memory. It is a better alarm than "free".
- `CONSTRAINT_MEMCG` in the report means: one group reached its own limit, and the host may have plenty.
- A killed program writes no last line. Look for the reason in the kernel log.
Quiz: 39, 40

@@ 22 | Reading the tools line by line: vmstat, iostat, ss, strace, perf, bpftrace
Simple: Many tools show numbers about a running server. The danger is to read a number wrongly. "The disk is 100% busy" sounds like "the disk is full of work", but it is not the same. So learn for each tool what it really counts.
Like: The busy lamp above eight supermarket tills
- lightbulb*=busy user=1 | The lamp is on as soon as one customer pays. Seven tills are free. | `%util` in `iostat`, the disk tool: at least one request was running
- lightbulb*=busy users=8 | Eight customers pay at once. The lamp looks the same. | The same 100%, although the disk does far more work
- timer > users users~ | To know if more tills are needed, measure how long people wait. | Look at `await`, the time that one request takes
Remember:
- A disk is at its limit when the waiting time rises and the number of requests does not rise any more.
- In `vmstat`, a low `wa` (CPUs idle while the disk works) proves nothing. With 12 CPUs, one waiting task shows at most about 8%.
- CPU busy: `perf` shows where. Program waits: `strace` shows the open call, `ss` the connections. `bpftrace` answers your own questions.
Quiz: 41, 42

@@ 23 | Limits a server meets: descriptors, queues, ports and maps
Simple: A server can fail although it has enough computing power and memory. The reason is often a fixed number in its settings: so many open files, so many waiting visitors, so many outgoing connections. When this number is reached, new visitors wait or get an error.
Like: A barber shop with five waiting chairs
- scissors armchair armchair > user! | All chairs are taken. The next customer gets no word, leaves, and tries again later. | The accept queue is full, and the kernel drops the packet
- users > armchair* armchair* | More chairs help when many people come in one short rush. | A longer queue helps against short bursts
- user*=barber user*=barber | If it is full all day, chairs only make the wait longer. A second barber helps. | If the program is always too slow, add workers
Remember:
- Check the limit of the running process in `/proc/PID/limits`. A change in your shell does not reach a service.
- Delays of almost exactly one second often mean a full queue. The logs of the app show nothing.
- Keep connections open and reuse them. Otherwise a busy proxy (it passes requests on) runs out of outgoing ports.
Quiz: 43, 44

@@ 24 | Two scenarios: memory that only grows, and a disk that became slow
Simple: Two problems come back again and again: a program needs more memory every hour, or the disk is suddenly slow. In both cases, do not guess. Compare today with a normal day, narrow the problem down step by step, and prove the cause before you repair it.
Like: A water bill that is much too high
- gauge=May gauge!=June | The number alone says little. Compared with last month, it is strange. | Compare with a normal day
- moon gauge! | At night nobody uses water, and the meter still turns. So there is a leak. | Memory that grows without pause, also at night
- search droplet* | You look at one pipe after the other, until one is wet. | Two snapshots show what has grown
- hand gauge* | You close that pipe for a minute. The meter stops. That is the proof. | Pause the suspected job and watch the disk
Remember:
- Memory that grows and then stays flat is a cache. Memory that grows with every request is a leak.
- The same number of writes but longer waits: the disk got slower. Many more writes: find out who writes.
- A pause is a better test than a kill, because you can take it back.
Quiz: 45
