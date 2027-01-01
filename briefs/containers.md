@@ 0 | Container against virtual machine, and what Docker Desktop really runs
Simple: Two programs on one computer may want different libraries, the same port, or all the memory. A virtual machine gives each one a whole computer of its own. A container is an ordinary Linux process with a private view and a limit. All containers on a computer share its kernel, the core of the operating system.
Like: Houses and flats
- house flame=boiler house flame=boiler | Two families each build a house with its own boiler. Safe, but slow to build and it needs space. | Virtual machines: each one runs its own kernel
- building user user > flame=boiler | In a block of flats, each family has its own door, and all use one boiler. | Containers: private views, one shared kernel
- flame!=boiler > user! user! | The boiler breaks. Now every flat is cold. | A hole in the kernel concerns all containers on the host
Remember:
- An "Ubuntu image" has only Ubuntu's files. The kernel always comes from the host.
- Windows and macOS have no Linux kernel, so Docker Desktop runs one Linux machine and puts every container inside it.
- Use containers for your own services. Put a virtual machine between parties that do not trust each other.
Quiz: 0, 1

@@ 1 | What happens on docker run, from the command to execve
Simple: You type one command, and a second later your program runs in a container. In between, several programs pass the work on. One takes the order, one prepares the files, one sets up the walls and limits. Most important is who stays afterwards, because that tells you what still runs when something stops.
Like: A hall for a party
- user > receipt > clipboard-list | A customer fills in an order. The office checks it and passes it on. | The docker command sends a request to dockerd, a program in the background
- hard-hat wrench > door-closed | A crew sets up the hall before any guest comes in. Then the crew leaves. | runc makes private views and limits, starts your program and is gone
- users door-open user*=caretaker | One caretaker stays until the party is over, and reports how it ended. | The shim: parent of the container, holds its output and exit code
Breaks: The crew and the guests are different people. In Linux, the last process of runc turns into your program and keeps its process number.
Remember:
- All limits exist before your program starts, so it cannot use too much in the first millisecond.
- By default, stopping dockerd stops the containers too. The setting live-restore keeps them running.
- Kubernetes, which runs containers on many machines, can use Docker images (packed programs): their format is a shared standard.
Quiz: 2, 3, 4

@@ 2 | Namespaces 1: private process lists and private mounts
Simple: Two programs may both want to be process number 1 and both have a file with the same name. Linux solves this with namespaces. A namespace gives a group of processes its own private list of something, such as process numbers or folders. The processes inside do not see what is outside.
Like: A school trip with its own numbers
- clipboard-list=school user*=495 | On the long list of the school, a teacher has number 495. | On the host, the process has number (PID) 495
- bus user*=1 user=2 | For a trip, the group counts again from 1. The same teacher is now number 1. | A PID namespace: one process, one more number inside
- user!=1 > user~=2 user~=3 | The teacher has to go home, and the trip ends for everybody. | When PID 1 ends, the kernel kills all others inside
Breaks: Pupils on a trip know that the school exists. A process inside cannot name anything outside, but the host still sees all processes inside.
Remember:
- There is only one process, with a number in each namespace. The line NSpid in /proc/PID/status shows them all.
- A container stops when its first process stops, whatever else is still running in it.
- Private folders work in the same way: the container has its own list of attached folders (mounts), and sees its image as /.
Quiz: 5, 7

@@ 3 | Namespaces 2: users, host name, IPC, cgroup and time, and how exec works
Simple: Some programs want to be root, the user who may do everything. On a shared machine that is dangerous. A user namespace solves it with a table of numbers: inside, the process is user 0, which is root. Outside, the same process is an ordinary user. So its power ends at the border.
Like: The king in a play
- crown user* > users | On the stage, an actor plays the king, and everybody in the play obeys. | Root in a user namespace has all rights over things inside it
- crown user > landmark lock! | In the break, the king orders the real bank to open its safe. Nobody obeys. | Files of the host belong to the outer namespace: permission denied
- user* > door-open crown users | A new actor walks on in the middle and joins the same play. | docker exec: a new process joins the existing namespaces
Breaks: In default Docker, this play does not exist. Root in the container is the real root on the host, only with fewer rights.
Remember:
- A file stores the number of its owner, not a name. Files that root writes in a container can be hard to delete outside.
- docker exec does not talk to your program. It starts a new process, and that counts against the container's memory.
- A container is a set of switches. You can join only its network, or only its files, to look for a fault.
Quiz: 8, 9, 10

@@ 4 | cgroups v2 and the memory limit, step by step
Simple: One greedy program can use up the memory of the whole machine. Linux can put processes into a group, called a cgroup, and give the group a limit. At the limit, Linux first frees memory that it can fetch again later. If that is not enough, it kills a process in the group.
Like: A desk of fixed size
- files sticky-note > table | On your desk lie copies from the archive and your own notes. | Memory holds copies of file data and the program's own data
- table! > file-text~ trash-2 | The desk is full. You throw the copies away first, because the archive still has them. | Reclaim: the kernel drops the cached file data
- sticky-note sticky-note > user! door-closed | Only your own notes are left, and you need more room. The guard throws you out. | Out of memory: the process is killed, exit code 137
Breaks: A guard would warn you. The kernel does not: no error message, and no moment to save your work.
Remember:
- Asking for memory costs nothing yet. It counts when the program first writes to it.
- A container at 98% of its limit can be healthy, because much of it may be file cache. Look at the working set, which leaves out old cache.
- Code 137 says only that the process was killed by force. Check the field OOMKilled (out of memory) before you blame the memory.
Quiz: 11, 12, 13

@@ 5 | The CPU limit, throttling, and limits on processes and disk
Simple: A CPU limit does not kill a program. It makes it wait. The group gets a budget of computing time for each short period, normally 100 ms. All its threads, the workers inside the program, use the same budget. When it is empty, all of them stop until the next period. This is called throttling.
Like: One tank of hot water
- users users > droplet!=empty | The boiler fills one tank each hour. Eight people shower at once, and it is soon empty. | The CPU budget of one period, shared by all threads
- users~ users~ hourglass | Now all eight stand there and wait for the next hour. | Throttling: every thread stops until the next period
- user user > droplet*=enough | Another day, only two people shower. The water lasts the whole hour. | As many busy threads as the limit has CPUs: no waiting
Remember:
- A service at 24% of its limit can still be throttled. Compare nr_throttled (periods cut short) with nr_periods (all periods).
- First use fewer threads: as many as the limit has CPUs. More copies with the same threads have the same gaps.
- A CPU weight counts only when others want the CPU too. A quota is a hard limit, even on an idle machine.
Quiz: 15, 16, 17

@@ 6 | From docker flags and Kubernetes YAML to kernel files
Simple: Docker and Kubernetes do not limit anything themselves. They write your numbers into files of the Linux kernel. In Kubernetes you give two numbers. The request says how much you expect to need, and it decides where your program is placed. The limit says how much you may use at most.
Like: Luggage on a small plane
- clipboard-list > plane=full | Everybody announces a weight. The plane is full when the sum is reached, even if the bags are light. | Requests: the scheduler adds them up to choose a machine
- luggage! > scale=too_heavy | At the gate, each bag is weighed. Above the allowed maximum, it does not fly. | Limits: checked by the kernel while the container runs
- plane! > luggage!=said_1_kg | The plane is still too heavy. Who announced little and brought much must leave first. | The machine has no memory: a tiny request makes you an early victim
Breaks: The limit works differently for CPU. Too much memory gets a process killed, but too much CPU only makes it wait.
Remember:
- A machine counts as full when the requests reach its size, even if it is idle.
- An honest memory request protects you. By default it reserves nothing in the kernel, but it sets the order of killing.
- With only -m 512m, a host with swap (disk used as memory) gives 512 MB more. Then the program gets slow before it is killed.
Quiz: 14, 19, 20

@@ 7 | What Java, Python, Go, Node and C++ see inside a limit
Simple: Many programs look at the computer to decide how many threads and how much memory to use. In a container, they often still see the whole machine and not their limit. Then they plan far too big, and get slow or are killed. Some languages read the limit themselves, others do not.
Like: One rented room in a castle
- castle > key=1_room user | A tenant rents one room in a huge castle. | A container with a small limit on a big machine
- castle=60_rooms > sofa! sofa! | The tenant counts all rooms of the castle and buys furniture for all of them. | The program counts the CPUs of the host and starts too many threads
- file-text* > sofa check | The next tenant reads the contract first and buys for one room. | Java, and Go since 1.25, read the CPU limit from the kernel's files
Breaks: Reading the contract is not enough. Java needs memory outside its heap, the area for its objects, so a heap as large as the limit still gets it killed.
Remember:
- Python and C++ do not see a CPU limit. Write the number of workers into the deployment, next to the limit.
- Java uses only 25% of the container's memory for its heap by default. Start at 60 to 75%, and measure the rest.
- A full heap gives a Java error. A full container gives code 137 and silence, because the kernel ended it.
Quiz: 21, 22

@@ 8 | Images from the inside: digests, manifests and a pull by hand
Simple: An image holds all files that a program needs, so that it runs the same everywhere. It is not one big file. It is a list that points to several packed parts, called layers. Each part is named by a fingerprint of its content. So a server loads only new parts and can check every one.
Like: Furniture in several boxes
- file-text=list box box | The kit comes with a list. It names each box by the fingerprint of what is inside. | The manifest lists the digest (hash) of each layer
- box~=at_home box*=new | One box is still at home from the last order. The shop sends only the new one. | Layers that the host already has are not sent
- box > fingerprint* | You compare the fingerprints. One other screw would give another print. | The client hashes what it received and compares
- tag > package~ | The sign "newest model" can stand at another kit tomorrow. | A tag such as 3.22 can move. A digest cannot
Remember:
- Deploy by digest. Then "what runs in production?" has one exact answer.
- Never move a released tag. Some servers would keep the old image, and nobody can say which.
- Put code and libraries into separate layers, so that a release sends a few megabytes and not hundreds.
Quiz: 23, 24

@@ 9 | overlayfs: read, copy-up and whiteout
Simple: Many containers start from the same image, and each one wants to change files. A full copy for each would waste space. So Linux keeps the image unchanged and puts an empty, writable layer on top for each container. The container sees both as one folder. Only changed files go into the top layer.
Like: A clear sheet over a map
- map layers-2=sheet > eye | A group shares one map. Each walker lays a clear sheet over it and looks through. | One image, and a thin writable layer for each container
- map > copy=whole_page pencil | To change one street, the walker must first copy the whole page to the sheet. | Copy-up: one changed byte copies the whole file
- sticky-note*=hidden map~ | To remove a house, the walker covers it with a sticker. It is still on the map below. | Whiteout: a marker hides the file, and it still takes space
Remember:
- The writable layer is deleted with the container. Nothing that matters may live only there.
- The first write to a big file from the image is slow. Keep databases and logs in a volume.
- Deleting files in a later build step does not make an image smaller. The layer below still has them.
Quiz: 25, 26

@@ 10 | Building images: the cache, secrets, small bases and good Dockerfiles
Simple: A Dockerfile is a list of steps that builds an image. Docker keeps the result of each step and uses it again if nothing has changed. But after the first changed step, all later steps run again. So the order of the steps decides if a build takes seconds or minutes.
Like: Birthday cakes with names
- cake > pencil*=name | A baker bakes first and writes the name last. For another name, the cake stays as it is. | Libraries first, code last: the slow install is reused
- pencil!=name > cake! | Another baker mixes the name into the dough. Each new name means baking again. | Code copied before the install: everything after it runs again
- cake* > gift cooking-pot~ | The customer gets the cake. The pots and bowls stay in the bakery. | Multi-stage build: compilers do not go into the final image
Breaks: A baker notices that the milk is old. Docker looks only at the text of a RUN step, and does not see new packages on the internet.
Remember:
- Order the steps by how often they change: base, system packages, list of libraries, install, code.
- A secret that you copy in and delete later is still in the image. Use a secret mount.
- Alpine, a small base image, uses another C library. A program built for Ubuntu can fail there with "not found", although it exists.
Quiz: 27, 28

@@ 11 | PID 1: signals, zombies and a clean stop
Simple: Every release stops containers. Docker sends a polite signal to the first process in the container, called PID 1, and waits 10 seconds. Then it kills by force. Many programs never react to the polite signal, because Linux treats PID 1 in a special way. Then open requests are lost.
Like: Closing time in a restaurant
- bell > chef-hat* check | A bell rings. The cook takes no new orders, finishes the last meals and goes home. | SIGTERM arrives, and the program ends cleanly with code 0
- bell > user! chef-hat~ | Next door, the waiter hears the bell and tells nobody. The cook goes on. | A shell, a program that starts commands, is PID 1 and does not pass the signal on
- hourglass > lightbulb! cooking-pot! | After a while, somebody cuts the power. The meals on the stove are lost. | When the waiting time is over: SIGKILL
Breaks: A cook understands the bell by nature. PID 1 reacts to SIGTERM only if the program contains code for it.
Remember:
- Write CMD as a list, ["node", "server.js"]. Then your program is PID 1, and not a shell.
- The option --init passes signals on and collects dead child processes. Your app must still finish its own requests.
- What the app needs to stop must be shorter than the waiting time: 10 seconds in Docker, 30 in Kubernetes.
Quiz: 29, 30

@@ 12 | Container networking: veth, bridge, NAT and overlay, built by hand
Simple: A new container has no connection to anything. Docker lays a virtual cable from it to a virtual switch on the host. So containers on one host can reach each other. For the world outside, the container's private address means nothing. The host puts its own address on the packets and remembers who sent them.
Like: An office with one phone number
- phone > cable > phone | Two desks call each other through the switchboard in the house. | Virtual cables (veth) and a virtual switch (bridge)
- phone > building* > globe | On a call to the outside, people see only the office number. | NAT: the host replaces the container's address with its own
- globe > building > phone* | A customer calls the office. A note says which desk gets such calls. | Published port: -p 8080:80 sends traffic to the container
Breaks: A person at the switchboard could refuse a call. The firewall ufw cannot: traffic to a published port is passed on and never meets its usual rules.
Remember:
- Inside a container, localhost is the container itself. Reach another container by its name on a network you created.
- A server must listen on 0.0.0.0 (all addresses). If it listens on 127.0.0.1 in the container, a published port does not help.
- If small answers work and large ones hang, suspect the packet size (MTU). VXLAN, a network over several hosts, adds 50 bytes.
Quiz: 31, 32, 33

@@ 13 | Storage and logs: volumes, bind mounts, tmpfs and a full disk
Simple: Files that a container writes inside itself are deleted together with it. Data that must live longer belongs in a volume, a folder that Docker keeps outside. Secrets and scratch files fit in a tmpfs, a folder in memory. The opposite danger is log files that nobody deletes: they fill the disk, and everything on the server fails.
Like: A hotel room and a locker
- bed sticky-note > trash-2! | Notes that you leave in the hotel room are thrown away after you check out. | The container's own layer is deleted with the container
- luggage > lock* | Things in the locker at the station are still there on your next trip. | A volume lives until you delete it
- newspaper newspaper > door-closed! | Meanwhile, nobody takes in the daily newspaper at your home. Now the pile blocks the door. | Logs fill the disk of the host, unless rotation is set (it deletes old parts)
Breaks: Checking out means removing the container. If you only stop it and start it again, its files are still there.
Remember:
- Test it once: remove the container, create it again, and look if the data is still there.
- By default, Docker's log files are never cut or deleted. Set a maximum size before the first real load.
- A deleted log file still uses space while a program has it open. Empty the file instead of deleting it.
Quiz: 34, 38

@@ 14 | Security: what stands between a container and the host
Simple: All containers use the kernel of the host, the core of its system. An attacker who finds a hole in it, or has a right too many, controls the host. So you put several independent protections around a container. Each one takes away some power, and each should hold when another one fails.
Like: A builder in your house
- hard-hat > key=bathroom | The builder repairs the bathroom and gets only the key for it. | Take away all special rights, and give back single ones
- door-open! > door-closed lock* | The bathroom door does not close. The door to your office is still locked. | Several layers: no root, few rights, blocked system calls (requests to the kernel)
- key!=master > house! | To save time, somebody hands over the master key. Now no lock helps. | --privileged, or the Docker socket inside a container
Remember:
- Docker takes its orders through the Docker socket. Whoever can use it is root on the host. Never give it to a container you do not fully trust.
- Do not run as root, and never use --privileged to fix "permission denied". Find the one right that is missing.
- Two famous escapes came from mistakes in runc, the program that starts containers. Keep it and the kernel up to date.
Quiz: 35, 36

@@ 15 | Build your own container in about 100 lines
Simple: The best proof that containers are not magic is to build one. A small program does it without Docker, as an ordinary user. It starts a process that sees only its own world, sets limits, swaps the folder / for another one and runs your command. The order matters: first the walls, then the program.
Like: The real steps of the small program
- folder gauge*=limits | The parent process makes a group and writes the limits for memory, CPU and processes into files.
- user > user~=waits | It creates a child process that sees only its own world. The child must wait before it runs your command.
- user > bell*=go_on | The parent puts the child under the limits. Then it sends one byte: go on.
- folder > terminal* | The child takes the image folder as its root, gives up its rights and becomes your command.
Remember:
- If the child did not wait, your command could run for a moment without limits.
- Close all open files before the start. An open file of the host stays a way out, whatever the walls are.
- From outside, the result is one ordinary process of an ordinary user, with its limits in a few files.
Quiz: 6

@@ 16 | Debugging containers, and ten production cases
Simple: A container has failed, and its log says nothing. Do not guess. A container is an ordinary process, so Linux has counted what happened to it. The exit code tells you how it ended. The counters of the kernel show which limit it hit. Then you change one thing and look again.
Like: A car that stops on the road
- car! > siren=light | The mechanic first reads the warning light. It narrows down the search. | The exit code: 137 killed, 127 command not found, 139 crash
- gauge gauge!=red gauge | Then the gauges. One of them is in the red. | Counters of the kernel, such as oom_kill and nr_throttled
- wrench > gauge* | The mechanic changes one part and reads the same gauge again. | Change one thing, then compare the counter
Remember:
- In an interview, name the counter: "I compare nr_throttled with nr_periods" is stronger than "I check the CPU".
- "Can't start new thread" is often the limit on processes, and not a lack of memory.
- No shell in the image? Do not add tools to it. Start a second container that joins its network and process list.
Quiz: 18, 37

@@ 17 | System design with containers: sizing, density, sidecars and when not to use them
Simple: In a design interview, "I run it in containers" is not an answer. You must say how many copies you need, how big each one is, and what happens when one dies. You measure one copy and then calculate. Count the sidecars too: small helper containers that run next to each copy.
Like: Food stands at a festival
- store > timer users | You try one stand for an hour and count the guests. Then you know how many stands you need. | Measure one copy, then divide the peak load
- store store store! | Rain can close one of the three fields. So the other two need enough stands for all guests. | Three zones: two of them must carry the whole load
- phone truck~ > store | You order one more stand at noon. Opening it takes a minute, but the truck needs hours to arrive. | The container starts fast. Machine, image and app take longer
Remember:
- Size the memory for the bad day, and limit the requests in progress, so that the bad day has a maximum.
- CPU can be promised several times over, because work only gets slower. With memory, somebody gets killed.
- Keep nothing important only in one copy. Then any copy may die at any time.
Quiz: 39
