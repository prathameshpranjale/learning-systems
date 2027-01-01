# Computer Networks
> Layers, IP addressing, routing, NAT, load balancers and how to debug a broken connection.
@@lesson The layer model, and why interviewers ask about it
Opening one web page needs many jobs, from writing the request to sending bits through a cable. A network splits them into **layers**. Each layer does one job and uses the layer below it.

Layers exist so each piece of networking can change without breaking the others. Your HTTP code does not care whether the packet travels over Wi-Fi or fibre.

| OSI layer | TCP/IP layer | Unit | Examples | Typical failure |
|---|---|---|---|---|
| 7 Application, 6 Presentation, 5 Session | Application | Message | HTTP, DNS, SSH, gRPC | 500 error, bad JSON |
| 4 Transport | Transport | Segment (TCP) / datagram (UDP) | TCP, UDP | Connection refused, timeout |
| 3 Network | Internet | Packet | IP, ICMP | No route to host |
| 2 Data link | Link | Frame | Ethernet, Wi-Fi, ARP | Wrong VLAN, ARP failure |
| 1 Physical | Link | Bits | Cable, radio | Cable unplugged |

TLS, the encryption in HTTPS, sits between transport and application. People place it at layer 5 or 6, but it does not map cleanly to OSI. Saying that is a better answer than arguing for one number.

## Encapsulation
Each layer wraps the data from the layer above with its own **header**, a few bytes of information that this layer needs. This is **encapsulation**:

```fields
HTTP request:100
TCP header:20, HTTP request:80
IP header:20, TCP header:20, HTTP request:60
Ethernet header:20, IP header:20, TCP header:20, HTTP request:28, FCS:12
```

Read it from top to bottom: each row is one layer lower. The boxes are not to scale. The FCS at the end is a check value for the frame.

Think of a letter in an envelope, and the envelope in a delivery box. Each wrapper has the information for one part of the journey:

| Step | What is added | What it is for |
|---|---|---|
| 1. HTTP request | Nothing yet, this is the message | "Please send me this web page" |
| 2. TCP header | Port numbers, sequence numbers | Reach the right **program**, in order, and resend lost pieces |
| 3. IP header | Source and destination IP address | Reach the right **computer** across the internet |
| 4. Ethernet header and FCS | MAC addresses and an error check | Reach the **next device**, such as your router |

To remember the order: message, program, computer, next device.

A router reads up to the IP header, picks the next hop, and builds a **new Ethernet frame** for that hop. So MAC addresses change at every hop, while IP addresses stay the same end to end (unless NAT rewrites them).

## MTU and fragmentation
Ethernet normally carries up to **1500 bytes** of IP packet. This limit is the **MTU** (maximum transmission unit). Subtract 20 bytes of IPv4 header and 20 of TCP header and you get 1460 bytes. That is the usual **MSS** (maximum segment size), the most data that one TCP segment can carry.

VPNs and overlay networks put each packet inside another packet. The extra headers need space, so less is left for your data. If a full-size packet no longer fits, it may be split into smaller pieces (**fragmentation**) or dropped. A classic symptom: small requests work, large responses hang.

The same 1500 bytes, first without and then with a tunnel (numbers are bytes, widths are not to scale). The example is WireGuard over IPv4, which adds 60 bytes:

```fields
IP 20:20, TCP 20:20, Data up to 1460:110
Tunnel headers 60:40, IP 20:20, TCP 20:20, Data up to 1400:70
```

> Interview tip: when asked "where is the bug?", walk the layers. Name resolves? Host reachable? Port open? TLS valid? Application healthy? This shows a method instead of guessing.

```real
Where: A clothing shop's checkout page. The browser speaks HTTP, TLS protects it, TCP carries it, IP routes it, and Wi-Fi moves the last few metres. When a buyer says "the site is broken", support uses the layers to decide which team should look first.
Problem: At a hotel, the shop's home page loads but the payment page hangs with an empty screen. The network team says "ping is fine" and the developers say "the logs are fine". Nobody owns the problem, because each team tested only its own layer.
Fix: Write down one test per layer and run them in order: `dig` for the name, `nc -vz` for the port, `curl -v` for TLS and HTTP. The first test that fails names the owner. Here TCP connects and only large packets vanish, so it is an MTU problem and not a bug in the page.
```

@@lesson IP addresses, subnets and private networks
An IPv4 address is 32 bits, written as four numbers, for example `10.0.1.5`. The first bits name the network, also called a **subnet**. The rest name one device in it, the **host**. **CIDR notation** says how many leading bits identify the network. In `10.0.1.0/24`, 24 bits are network and 8 are host.

The prefix moves the border between the network part and the host part:

```fields
10.0.0.0/16 network part (16 bits):16, Host part (16 bits):16
10.0.1.0/24 network part (24 bits):24, Host (8 bits):8
10.0.1.16/28 network part (28 bits):28, 4 bits:4
```

| CIDR | Total addresses | Usual use |
|---|---|---|
| /32 | 1 | A single host in a firewall rule |
| /28 | 16 | Tiny subnet |
| /24 | 256 | Common subnet size |
| /16 | 65,536 | A whole VPC, your private network in a cloud |

Formula: total addresses = 2^(32 − prefix). The prefix is the number after the slash. In a traditional subnet two are reserved: the first is the network address, and the last is the **broadcast** address, which reaches every host. So a /24 has 254 usable hosts. AWS reserves **5** per subnet, giving 251.

## Private ranges
These are not routed on the public internet:

- `10.0.0.0/8`
- `172.16.0.0/12` (172.16.x.x to 172.31.x.x)
- `192.168.0.0/16`

Also know `127.0.0.0/8` (loopback) and `169.254.0.0/16` (link local, used by cloud metadata at `169.254.169.254`). `0.0.0.0` as a listen address means "every IPv4 interface".

> Common real bug: a service in a container listens on `127.0.0.1`, so nothing outside the container can reach it. Bind to `0.0.0.0` instead.

## NAT
On the internet, a reply to a private address would not find its way back. With **NAT** (network address translation), many private hosts share one public IP. The NAT device rewrites the source IP and port, and keeps a table to reverse the change for replies.

But what if two laptops use the same port?

```graph
node Laptop A 0 0 laptop
node Laptop B 1 0 laptop
node NAT router 0.5 1 router
node Server 0.5 2 server
Laptop A -> NAT router
Laptop B -> NAT router
NAT router -> Server
start Laptop A: 10.0.1.5
start Laptop B: 10.0.1.6
start NAT router: 203.0.113.9
step Laptop A opens a connection to the server. It uses its local port 51000. | Laptop A -> NAT router: from 10.0.1.5:51000
step The router picks its public port 40001 and notes who owns it. The packet leaves with the router's own address. | NAT router -> Server: from port 40001 | NAT router: 203.0.113.9, *40001 = A:51000 | Server: 203.0.113.9:40001
step Laptop B happens to use port 51000 too. | Laptop B -> NAT router: from 10.0.1.6:51000
step B gets another public port, 40002. The server sees two connections from one address. | NAT router -> Server: from port 40002 | NAT router: 203.0.113.9, 40001 = A:51000, *40002 = B:51000 | Server: 203.0.113.9:40001, 203.0.113.9:40002
step The server answers the second connection. It knows only the public address and port. | Server -> NAT router: to port 40002
step The router looks in its table. Port 40002 belongs to B, so it writes B's address back. A gets nothing. | NAT router -> Laptop B: to 10.0.1.6:51000 | Laptop B: 10.0.1.6, *reply
```

The full table:

| Inside | Outside | Remote |
|---|---|---|
| 10.0.1.5:51000 | 203.0.113.9:40001 | 198.51.100.7:443 |
| 10.0.1.6:51000 | 203.0.113.9:40002 | 198.51.100.7:443 |

An entry is removed after some idle time. A long quiet connection can therefore die without either side noticing. Keepalive messages, small packets that keep the entry in use, prevent it.

Consequences:

- Outsiders cannot start a connection to a private host without port forwarding, a fixed entry in the table.
- Many users can appear as one IP, so rate limiting by IP is crude.
- A busy NAT can **run out of ports**.

## IPv6
An IPv6 address has 128 bits, for example `2001:db8::1`. There are enough addresses that NAT is not needed to conserve them. Hosts still need firewalls.

```real
Where: A hospital booking app on a cloud server. The server has a private address such as `10.0.1.5`, the load balancer has a public one, and hundreds of patients on the hospital's own Wi-Fi share one public address through NAT.
Problem: The app allows 100 requests per minute for each IP address. On Monday morning, patients in the waiting room all get "429 Too Many Requests", while people at home book without trouble. To the server, the whole hospital looks like one busy user.
Fix: Count requests per logged-in user or per device token, and keep only a much higher limit per IP to stop floods. Log the public IP and the source port together, because behind NAT the address alone does not identify a person.
Story: On 25 November 2019, RIPE NCC, the registry for Europe and the Middle East, announced that it had run out of IPv4 addresses. Its announcement points to more use of carrier grade NAT and asks for wide use of IPv6. | https://www.ripe.net/about-us/news/the-ripe-ncc-has-run-out-of-ipv4-addresses/
```

@@lesson Switching, routing and ARP
## Same network or not?
Your laptop `10.0.1.5` sends one packet to a printer in the same room and one to `8.8.8.8`. Each frame needs a **MAC address**, the hardware address of a network card. But whose? The laptop compares the destination with its own address. The **subnet mask** (here `/24`) says how many bits must be equal:

1. **Same subnet**: find the destination's MAC address with **ARP**, a question to all devices in the subnet, and send directly.
2. **Different subnet**: send the frame to the MAC of the **default gateway**, the router to all other networks. The IP destination is still the final host.

```graph
node Laptop 10.0.1.5 0 0.5 user
node Printer 10.0.1.9 1 0
node Gateway 10.0.1.1 1 1
node Server 8.8.8.8 2 1
Laptop 10.0.1.5 -> Printer 10.0.1.9: same subnet
Laptop 10.0.1.5 -> Gateway 10.0.1.1: other subnet
Gateway 10.0.1.1 -> Server 8.8.8.8: routed on
```

ARP is a broadcast: "Who has 10.0.1.1? Tell 10.0.1.5." The answer is cached. What happens when that cache entry gets old, or nobody answers, is in "Joining a network: DHCP, ARP and what IPv6 changes".

## Routing
A route says "addresses that start like this go there". If several match, routers choose the **longest matching prefix**. Given these routes:

```
0.0.0.0/0      -> internet gateway
10.0.0.0/16    -> local
10.0.5.0/24    -> vpn
```

a packet to `10.0.5.9` matches all three lines. It goes to the VPN, because /24 is more specific than /16 and /0.

Between organisations, routes are exchanged with **BGP**. Inside one organisation, protocols such as OSPF are used.

## Public and private subnets in the cloud
- A **public subnet** has a route to an **internet gateway**, the way between your cloud network and the internet.
- A **private subnet** does not. It reaches out through a NAT gateway, traditionally placed in a public subnet. (AWS now also has a "regional" NAT gateway that needs no public subnet.)
- Put load balancers in public subnets, and applications and databases in private ones.

```graph
node Internet 0 0.5 user
node Load balancer 1 0
node NAT gateway 1 1
node App 2 0.5
node Database 3 0.5 store
Internet -> Load balancer: 443
Load balancer -> App: app port
App -> Database: 5432
App -> NAT gateway: updates
NAT gateway -> Internet: outbound only
```

The load balancer and the NAT gateway are in public subnets. The app and the database are in private ones. The arrows show who opens the connection.

AWS has two kinds of firewall for these subnets. **Stateful** means that the firewall remembers an allowed connection. **Stateless** means that it checks each packet alone:

| Security group (AWS) | Network ACL (AWS) |
|---|---|
| Attached to an instance's network interface | Attached to a subnet |
| Stateful: replies are allowed automatically | Stateless: replies need their own rule |
| Allow rules only | Allow and deny rules |

```real
Where: A ticket shop with web servers in public subnets and a database in a private one. Route tables decide where each packet goes, and the default gateway is the way out for everything that is not local.
Problem: A new private subnet is created for report workers. They reach the database at once, but `npm install` hangs until it times out. The subnet uses a route table with only the local route, so packets to the internet have nowhere to go.
Fix: Compare the route table of the broken subnet with one that works. Add `0.0.0.0/0` pointing to the NAT gateway. Then keep route tables in code, so that every new private subnet gets the same routes and nobody has to remember them.
Story: On 2 June 2019, Google Cloud maintenance automation stopped network control jobs in several locations at once. The network ran on for some minutes without them, then BGP routes between the affected locations were withdrawn. The congestion that followed also slowed the engineers' own debugging tools. | https://status.cloud.google.com/incident/cloud-networking/19009
```

@@lesson Load balancers, proxies and CDNs
## Layer 4 vs layer 7
One server can be overloaded or fail. So you run several, and a **load balancer** in front of them shares the work between them. A layer 4 (L4) balancer sees only addresses and ports. A layer 7 (L7) balancer reads the HTTP request itself:

| | L4 load balancer | L7 load balancer |
|---|---|---|
| Sees | IPs, ports, TCP/UDP | URLs, headers, cookies |
| Routing | Per connection | Per request |
| TLS | Usually passes through, still encrypted | Usually terminates (is decrypted here) |
| Good for | Raw speed, any TCP protocol | Path routing, auth, retries |

**A gRPC trap:** gRPC is a way to call functions on another server, and it runs over HTTP/2. HTTP/2 keeps one long connection with many requests. An L4 balancer picks a backend once per connection, so all traffic can land on one server. Use L7 or client-side balancing.

Six requests on one HTTP/2 connection:

```cells
L4, server 1: *r1, *r2, *r3, *r4, *r5, *r6
L4, server 2: idle
L4, server 3: idle
L7, server 1: *r1, *r4
L7, server 2: *r2, *r5
L7, server 3: *r3, *r6
```

## Algorithms
- **Round robin**: each server in turn. Simple, fine when requests cost about the same.
- **Least connections**: better when request durations vary.
- **IP or key hash**: keeps a client on the same server, but load can be uneven.
- **Consistent hashing**: adding or removing a node moves only a small share of keys. Used for caches.

How balancers keep their state and find healthy servers is in the distributed systems topic, "Load balancing and discovery from the inside".

## Health checks
A *liveness* check asks "should this process be restarted?" A *readiness* check asks "should it receive traffic now?" Do not make liveness depend on the database: a database blip (a fault of a few seconds) would restart your whole fleet.

```graph
node Checker 0.5 0 heart
node App 1 0 1 server
node App 2 1 1 server
node Database 0.5 2 store
Checker -> App 1
Checker -> App 2
App 1 -> Database
App 2 -> Database
step The checker asks each app "are you alive?". Here the apps say yes only if they can reach the database. | Checker -> App 1: alive? | Checker -> App 2: alive? | App 1: running | App 2: running
step The database does not answer for some seconds. The apps themselves have no fault. | !Database
step The next checks fail in both apps, because each of them tests the same database. | App 1 -> Checker: no | App 2 -> Checker: no
step A failed liveness check means "restart". So all apps are stopped at the same time. | !App 1 | !App 2 | App 1: !restarting | App 2: !restarting
step The database is back, but no app is ready. A fault of seconds has become a full outage. | +Database | *App 1 | *App 2
step Now the fix: the liveness check tests only the process itself. The database has the same fault again. | +App 1 | +App 2 | App 1: running | App 2: running | !Database
step Both apps say yes, so nothing is restarted. Only requests that need the database fail. | App 1 -> Checker: yes | App 2 -> Checker: yes
step The database is back, and both apps work again at once. | +Database | App 1 -> Database: query | App 2 -> Database: query
```

## Forward and reverse proxy
A proxy passes messages on between two sides. A **forward proxy** acts for clients (a corporate proxy). A **reverse proxy** acts for servers (Nginx, an API gateway). Behind a reverse proxy, the backend sees the proxy's IP, so the client IP is passed in the header `X-Forwarded-For`. Clients can forge that header, so only trust values added by your own proxies.

```graph
node Employees 0 0 user
node Forward proxy 1 0
node Any website 2 0
node Any visitor 0 1 user
node Reverse proxy 1 1
node Your app 2 1
Employees -> Forward proxy
Forward proxy -> Any website: hides the client
Any visitor -> Reverse proxy
Reverse proxy -> Your app: hides the server
```

## CDN
A CDN (content delivery network) has servers in many cities. These **edge** servers cache content near users, cutting distance and the load on the **origin**, which is your own server. Prefer **versioned file names** (`app.3f9c.js`) with long cache times over purging, which means deleting the old copy everywhere.

```seq
User A -> Edge: GET /app.3f9c.js
Edge -> Origin: miss, fetch it
Origin --> Edge: file, cache for 1 year
Edge --> User A: file
User B -> Edge: GET /app.3f9c.js
Edge --> User B: hit, the origin is not asked
```

```real
Where: A food delivery app at 8 pm. DNS brings users to a load balancer, the balancer spreads orders over twenty app servers, and a CDN serves the restaurant photos so that the app servers never see those requests.
Problem: During a deploy at dinner time, customers see 502 errors for a few seconds each time a server restarts. The old process stops while requests are still running, and the balancer keeps sending new ones until its next health check fails.
Fix: On shutdown, first make the readiness check fail, then wait until the balancer has noticed, finish the open requests, and only then exit. Give this draining a time limit, for example 30 seconds. Deploy a few servers at a time.
Problem: After a logo change, some customers still see the old one for days, because CDN edges and browsers may keep `logo.png` for a whole year. Clearing the CDN does not help the browsers.
Fix: Put a hash of the content in the file name, such as `logo.8c1f.png`, and give only the HTML page a short cache time. A new file has a new name, so no purge is needed and a rollback is safe as well.
Story: GitHub published its own layer 4 balancer, GLB Director. It uses rendezvous hashing to choose a proxy, and it sends a packet that arrives at the wrong proxy on to a second one, so open connections survive while servers are added or drained. | https://blog.github.com/engineering/infrastructure/glb-director-open-source-load-balancer/
```

@@lesson Latency numbers and debugging a connection
## Orders of magnitude worth remembering
**Latency** is the time for one item. **Bandwidth** is how much fits per second. A **round trip** is the way to the other machine and back.

| Operation | Rough time |
|---|---|
| Main memory read | 100 ns |
| SSD random read | 100 µs |
| Round trip inside a data centre | 0.5 ms |
| Round trip between nearby zones | 1 to 2 ms |
| Round trip across an ocean | 70 to 230 ms: about 80 ms from the US east coast to London, 220 ms to Singapore (Azure, July 2026) |

More bandwidth does not help a chatty protocol, which needs many small questions and answers: 20 calls of 150 ms, one after the other, take 3 seconds on any line.

Four calls of 150 ms each. The bandwidth is the same in both rows:

```timeline
unit ms
One by one: 0-150 call 1; 150-300 call 2; 300-450 call 3; 450-600 call 4
In parallel: 0-150 calls 1 to 4
```

## Read the error message
| Symptom | Meaning | Look at |
|---|---|---|
| Name not resolved | DNS failed | `dig`, resolver config |
| Connection refused | A quick "no" came back, normally a RST (a TCP reset packet) because nothing listens (a firewall REJECT rule can look the same) | Process, port, bind address, REJECT rules |
| Connection timed out | No reply at all | Firewall, security group, route |
| Connection reset | Peer or middlebox closed abruptly | Crash, idle timeout |
| 502 | Proxy got a bad reply from the app | App crash, wrong port |
| 503 | No capacity or no healthy backend | Health checks, overload |
| 504 | Proxy waited too long for the app | Slow query, dependency |

## Step by step
```bash
dig +short api.example.com         # 1. does the name resolve?
ping -c 3 10.0.1.5                 # 2. reachable? (ICMP may be blocked)
nc -vz 10.0.1.5 443                # 3. is the port open?
curl -v https://api.example.com/   # 4. TLS and HTTP detail
ss -tlnp                           # 5. on the server: who is listening?
sudo tcpdump -ni any port 443      # 6. are packets arriving?
```

> "Refused" is useful news: something answered, so packets do travel in both directions. "Timed out" usually means something is silently dropping packets.

```seq
Client -> Closed port: SYN
Closed port --> Client: RST, "refused" at once
Client -> Firewall DROP: SYN
note: No answer. It waits about 1 s, then tries again
Client -> Firewall DROP: SYN again
note: After many seconds: "timed out"
```

## What happens when you type a URL?
The most common question in this area. A strong order: browser cache, DNS lookup, TCP handshake, TLS handshake, HTTP request, CDN or load balancer, app, cache and database, response, then the browser parses HTML, fetches assets and renders. Offer to go deeper on any step.

Where the time goes on a first visit. The example assumes a round trip of 50 ms, TLS 1.3 and 60 ms of server work:

```timeline
unit ms
DNS: 0-30 lookup
TCP: 30-80 1 round trip
TLS: 80-130 1 round trip
HTTP: 130-240 round trip + server work
Browser: 240-340 parse and paint
step 0 The browser knows only a name. DNS must first tell it the IP address.
step 30 Now the address is known. TCP opens a connection, and that costs one round trip of 50 ms.
step 80 TLS checks the certificate and agrees on keys. This is one more round trip, and no page yet.
step 130 Only now the real request leaves. It needs 50 ms for the trip and 60 ms of work on the server.
step 240 The HTML has arrived. The browser reads it and draws the page.
```

A second request on the same connection skips the first three rows. That is why connection reuse matters so much.

```real
Where: A travel site whose search page asks ten airline APIs for prices. Each call costs a round trip, so the page is fast or slow because of the number of trips one after another, not because of the size of the servers.
Problem: Most searches take 400 ms, but some take three seconds. The average on the dashboard looks fine, so nobody reacts, while support receives complaints every day. The slow part changes from one airline to another.
Fix: Split the time with `curl -w` or tracing into DNS, connect, TLS and first byte, and look at the 99th percentile instead of the average. Call the airlines in parallel, set a timeout for each, and show the results that have arrived.
Story: GitHub saw random delays of 100 ms and more between services on Kubernetes. With `hping3`, `tcpdump` and kernel tracing, engineers found packets waiting in the receive queue of the network card, because a monitoring tool blocked the CPU with a slow system call. | https://blog.github.com/engineering/infrastructure/debugging-network-stalls-on-kubernetes/
```

@@lesson The seven OSI layers one at a time, and a packet's journey
"Explain the OSI model" is asked in almost every networking interview. Listing seven names is the minimum. A better answer says what problem each layer solves.

| Layer | Problem it solves | Address used | Typical device |
|---|---|---|---|
| 7 Application | What does the message mean? | URL, host name | Proxy, L7 load balancer |
| 6 Presentation | How is data encoded? | none | none |
| 5 Session | How is a conversation managed? | none | none |
| 4 Transport | Which program gets the data? Is it reliable? | Port | L4 load balancer, firewall |
| 3 Network | How do we reach another network? | IP address | Router |
| 2 Data link | How do we reach the next device on this link? | MAC address | Switch, bridge |
| 1 Physical | How do bits become signals? | none | Cable, hub, repeater |

To remember the order from 7 down to 1: "All People Seem To Need Data Processing".

## OSI and TCP/IP
OSI is a teaching model. The internet runs on the TCP/IP protocols, which are described with four layers (some books use five). TCP/IP joins layers 5, 6 and 7 into "application", because in practice the program itself handles encoding and sessions. JSON encoding, for example, is done by your code, not by a separate layer.

## Follow one request
Your laptop `192.168.1.20` requests a page from `203.0.113.10`. The home router is `192.168.1.1`.

1. **Application**: the browser creates `GET / HTTP/1.1`.
2. **Transport**: TCP adds source port 51000 and destination port 80, a sequence number and a checksum.
3. **Network**: IP adds source `192.168.1.20`, destination `203.0.113.10` and a TTL, for example 64.
4. **Data link**: the destination is on another network, so the frame is addressed to the MAC of the router, not of the server. A check value (FCS) goes at the end.
5. **Physical**: the network card sends the bits.

Now follow the frame on its way. What changes, and what stays?

```graph
node Laptop 0 0 laptop
node Switch 1 0 ethernet-port
node Home router 1 1 router
node ISP router 1 2 router
node Server 0 2 server
Laptop -> Switch
Switch -> Home router
Home router -> ISP router
ISP router -> Server
step The server is in another network. So the frame goes to the router's MAC, and the packet inside goes to the server's IP. | Laptop: *frame to router, from 192.168.1.20, to 203.0.113.10, TTL 64
step The switch looks at the MAC address and passes the frame on. It changes nothing. | Laptop -> Switch: frame | Laptop: - | Switch: frame to router, from 192.168.1.20, to 203.0.113.10, TTL 64
step The home router builds a new frame for the next link. It also writes its public address as the source (NAT) and lowers the TTL. | Switch -> Home router: frame | Switch: - | Home router: *frame to ISP, *from public IP, to 203.0.113.10, *TTL 63
step The ISP router builds a new frame too, and lowers the TTL again. It does not touch the IP addresses. | Home router -> ISP router: new frame | Home router: - | ISP router: *frame to server, from public IP, to 203.0.113.10, *TTL 62
step The server sees its own IP as the destination. Of the four addresses, only this one was the same on the whole way. | ISP router -> Server: new frame | ISP router: - | Server: frame to server, from public IP, *to 203.0.113.10, TTL 62
step The server removes the headers one by one and gives the request to the program on port 80. | Server: *GET / on port 80
```

On a real path there are several ISP routers. At each device:

- The **switch** looks only at the MAC addresses. It forwards the frame by the destination MAC and changes nothing.
- The **home router** removes the frame, lowers the TTL by 1, rewrites the source address (NAT), and builds a new frame for the next link.
- Each **ISP router** also lowers the TTL and builds a new frame.
- The **server** removes one header per layer. IP says "protocol 6", so the data goes to TCP. Port 80 says which program gets it. This is **decapsulation**.

The addresses on each link make this concrete:

| Link | Source MAC | Destination MAC | Source IP | Destination IP |
|---|---|---|---|---|
| Laptop to home router | Laptop | Router, inside | 192.168.1.20 | 203.0.113.10 |
| Home router to ISP | Router, outside | ISP router | Public IP (after NAT) | 203.0.113.10 |
| Last router to server | Last router | Server | Public IP | 203.0.113.10 |

The MAC addresses change on every link. The destination IP never does.

## How does each layer know what is inside?
Every header names the next one:

| Header | Field | Example values |
|---|---|---|
| Ethernet | EtherType | `0x0800` IPv4, `0x0806` ARP, `0x86DD` IPv6 |
| IPv4 | Protocol | 1 ICMP, 6 TCP, 17 UDP |
| TCP or UDP | Destination port | 53 DNS, 443 HTTPS |

## Error checks at more than one layer
Ethernet uses a CRC, a check value calculated from all bits, and drops a damaged frame without telling anyone. The IPv4 checksum covers only the IP header. The TCP checksum covers the header and the data from end to end. Ethernet does not resend. TCP notices the missing data and sends it again. (Wi-Fi is different: it does resend lost frames on the radio link.)

## Common mistakes
- Saying a router "works with MAC addresses only". It uses the IP address to decide, and MAC addresses to deliver on each link.
- Putting ARP firmly at layer 3. It joins layers 2 and 3. Most people place it at layer 2, because it travels directly in a frame and is never routed.
- Saying "encryption is always layer 6". TLS does that job, but in real systems it is a library used by the application.

> Likely next question: "Which layer is a load balancer?" Answer: it depends. An L4 balancer decides by IP and port. An L7 balancer reads the HTTP request.

```real
Where: Wireshark, the packet viewer. When you click one packet of a web request, it shows the Ethernet, IP, TCP and TLS parts one below the other. That list is encapsulation, on your own screen, for your own traffic.
Problem: A junior developer captures traffic on the web server and sees that all visitors have the same source MAC address. It looks like an attack from one machine, and a colleague wants to block that MAC at once.
Fix: Explain the layers before touching a rule. The MAC belongs to the last router, because a new frame is built on each link. To tell visitors apart, look at the source IP, or at the forwarded address in the HTTP header if a proxy is in front.
```

@@lesson Subnetting by hand: worked problems
You can solve almost every subnet question with one idea: the **block size**. It is the distance from the start of one subnet to the start of the next. For example, /26 networks start at .0, .64, .128 and .192, so the block size is 64.

## The method
1. Find the octet where the prefix ends. An **octet** is one of the four numbers in the address, and each has 8 bits. /26 ends in the 4th octet, /20 in the 3rd.
2. Block size = 256 minus the mask value in that octet.
3. The network address is the largest multiple of the block size that is not above the address.
4. The broadcast address is the last address before the next block.
5. Usable hosts are everything between them: 2^(32 − prefix) − 2.

| Prefix in last octet | Mask value | Block size | Usable hosts |
|---|---|---|---|
| /25 | 128 | 128 | 126 |
| /26 | 192 | 64 | 62 |
| /27 | 224 | 32 | 30 |
| /28 | 240 | 16 | 14 |
| /29 | 248 | 8 | 6 |
| /30 | 252 | 4 | 2 |

Two special cases: a /32 is one address, and a /31 can be used for a link between two routers, with both addresses usable.

```viz subnet
```


## Problem 1: 192.168.10.77/26
Block size is 256 − 192 = 64. Blocks start at 0, 64, 128 and 192. 77 falls in the block starting at 64.

```fields
.0 to .63:64, .64 to .127 (77 is here):64, .128 to .191:64, .192 to .255:64
```

| Item | Value |
|---|---|
| Mask | 255.255.255.192 |
| Network | 192.168.10.64 |
| First to last host | 192.168.10.65 to 192.168.10.126 |
| Broadcast | 192.168.10.127 |

Why it works: 77 is `01001101`. A /26 keeps the first 2 bits of the last octet: `01000000`, which is 64. Setting the other 6 bits to 1 gives `01111111`, which is 127.

```cells
Address .77: *0, *1, 0, 0, 1, 1, 0, 1
Network .64: *0, *1, 0, 0, 0, 0, 0, 0
Broadcast .127: *0, *1, 1, 1, 1, 1, 1, 1
```

The two highlighted bits belong to the network. They are equal in every address of the block.

## Problem 2: 10.20.37.200/20
The prefix ends in the 3rd octet: 16 bits, then 4 more. Four 1-bits at the front of an octet, `11110000`, are 240. So the mask is 255.255.240.0 and the block size is 256 − 240 = 16. In the 3rd octet, 37 falls between 32 and 48.

- Network: `10.20.32.0`
- Broadcast: `10.20.47.255` (one before `10.20.48.0`)
- Usable: 2^12 − 2 = 4094 hosts

The common mistake is to answer `10.20.37.0`, as if every network were a /24.

## Problem 3: split one /24 into four equal parts
Four parts need 2 more bits, because 2^2 = 4. So /24 becomes /26. For `172.16.8.0/24`:

```
172.16.8.0/26     hosts .1   to .62    broadcast .63
172.16.8.64/26    hosts .65  to .126   broadcast .127
172.16.8.128/26   hosts .129 to .190   broadcast .191
172.16.8.192/26   hosts .193 to .254   broadcast .255
```

## Problem 4: different sizes (VLSM)
You have `172.16.50.0/24` and need subnets for 100, 50 and 25 hosts, plus a link with 2 routers. Always place the **largest first**, so every block starts on a correct boundary.

| Need | Prefix | Range |
|---|---|---|
| 100 hosts | /25 (126 usable) | 172.16.50.0 to .127 |
| 50 hosts | /26 (62 usable) | 172.16.50.128 to .191 |
| 25 hosts | /27 (30 usable) | 172.16.50.192 to .223 |
| 2 hosts | /30 (2 usable) | 172.16.50.224 to .227 |

Addresses .228 to .255 stay free. Using different prefix lengths inside one network is called **VLSM**.

```fields
/25 for 100 hosts:128, /26 for 50 hosts:64, /27 for 25:32, /30 and free:32
```

## Problem 5: can they talk directly?
Host A is `10.1.1.10/25` and host B is `10.1.1.200/25`. The block size is 128. A is in block 0 and B is in block 128. They are in different subnets, so they need a router, even if they use the same switch.

## Problem 6: join networks into one route
`10.4.0.0/24`, `10.4.1.0/24`, `10.4.2.0/24` and `10.4.3.0/24` can be written as one route: `10.4.0.0/22`. Four networks remove 2 bits, and the first one must start on a multiple of 4. This is **route summarisation**. It keeps routing tables small.

## In real work
- Plan VPC ranges so that they **do not overlap**. Two networks with the same range cannot be peered (joined directly), because an address would exist on both sides.
- Kubernetes can use many addresses, because in some network plugins every pod takes one from the subnet.
- AWS reserves 5 addresses in each subnet, so a /28 there gives 11, not 14.

> Check yourself: the network address must be a multiple of the block size, and the broadcast address plus 1 must be the start of the next block.

```real
Where: The address plan of a growing online school. Every VPC, office and Kubernetes cluster gets its own block out of `10.0.0.0/8`, written in one shared table, so that any two networks can be joined later.
Problem: The Kubernetes cluster stops scaling on exam day. Nodes have free CPU, but new pods stay in `ContainerCreating` with an error such as "failed to assign an IP address". Each pod takes an address from the subnet, and the `/24` is used up.
Fix: Plan for pods, not only for servers: 40 nodes with 30 pods each need more than 1,200 addresses, so take a `/20`. For the running cluster, add a second address range to the VPC and new subnets, because AWS cannot resize an existing subnet (Google Cloud can make one larger).
Story: Slack wrote that managing address ranges over hundreds of AWS accounts became a nightmare, and that VPCs with overlapping ranges could not be peered. The new design uses shared VPCs, with ranges that all fall inside `10.0.0.0/8` and do not overlap. | https://slack.engineering/building-the-next-evolution-of-cloud-networks-at-slack/
```

@@lesson Joining a network: DHCP, ARP and what IPv6 changes
When a laptop joins Wi-Fi it has a MAC address and nothing else. It needs four values: an IP address, a subnet mask, a default gateway and a DNS server. **DHCP** supplies them.

## DORA step by step
Four messages are enough: **D**iscover, **O**ffer, **R**equest, **A**CK. The first letters give the name DORA.

```seq
Laptop -> DHCP server: DISCOVER (broadcast)
DHCP server --> Laptop: OFFER 192.168.1.20
Laptop -> DHCP server: REQUEST 192.168.1.20 (broadcast)
DHCP server --> Laptop: ACK, lease time, gateway, DNS
note: Laptop can now use the address
```

DHCP runs over **UDP**: the server uses port 67 and the client uses port 68. The first message goes from `0.0.0.0` to `255.255.255.255`, because the client has no address and does not know the server.

**Why is the REQUEST also a broadcast?** Several servers may have made an offer. The broadcast tells all of them which offer was chosen, so the others can take theirs back.

## Leases
The address is lent for a time. By default the client tries to renew at **50%** of the lease by asking the same server directly. If that fails, at **87.5%** it asks any server by broadcast. If the lease ends, it must stop using the address.

A lease of 24 hours, if the server never answers again:

```timeline
unit h
Client: 0-12 just use it; 12-21 ask my server; 21-24 ask anyone
```

At 24 hours the client must stop using the address. In normal life the renewal at 12 hours succeeds and the clock starts again.

- **DHCP relay**: routers do not forward broadcasts. A relay on the router passes requests to a central server, so you do not need a server in every subnet.
- **Reservation**: the server always gives the same address to one MAC. Useful for printers.
- **No answer**: many systems choose an address in `169.254.0.0/16` for themselves (APIPA). If you see `169.254.x.x` on an office laptop, think "DHCP failed".

## ARP step by step
Now the laptop wants to reach its gateway `192.168.1.1`. It knows the IP but needs the MAC.

1. Look in the ARP cache.
2. If it is missing, broadcast to `ff:ff:ff:ff:ff:ff`: "Who has 192.168.1.1?"
3. Every device in the subnet receives it. Only the owner replies, normally with a **unicast** frame, which goes to one device only.
4. Store the answer for a short time and send the waiting packet.

```seq
Laptop -> All devices: broadcast: who has 192.168.1.1?
note: Every other device ignores it
Gateway --> Laptop: unicast: I do, 3c:52:82:aa:10:01
Laptop -> Gateway: the waiting IP packet
```

```bash
ip neigh          # Linux: show the ARP table
arp -a            # Windows and macOS
```

Example output on Linux:

```
192.168.1.1  dev wlan0 lladdr 3c:52:82:aa:10:01 REACHABLE
192.168.1.50 dev wlan0  FAILED
```

`FAILED` means nobody replied. The host is off, in another VLAN, or the address is wrong. An application often reports this as "No route to host".

**The life of an entry.** Linux does not simply delete an entry after some minutes. It moves through states, and it asks again only when somebody uses it:

| State | Meaning | Next step |
|---|---|---|
| INCOMPLETE | Question sent, no answer yet. Packets for this address wait | 3 questions, one second apart |
| REACHABLE | Confirmed a short time ago (30 seconds, varied between 15 and 45) | Becomes STALE |
| STALE | Probably still right. **It is used at once** when a packet comes | First use changes it to DELAY |
| DELAY | Waits 5 seconds for proof, for example a TCP answer | PROBE if no proof comes |
| PROBE | Asks the known MAC directly, 3 times | REACHABLE or FAILED |

I watched it on Linux 6.6. An entry was REACHABLE for some time after a ping and then STALE. The next ping was answered without a new question, and the entry showed DELAY. Six seconds later it was REACHABLE again.

- **Hit**: the frame leaves at once.
- **Miss**: the first packet waits for the answer, usually less than a millisecond in one building.
- **Nobody answers**: `connect()` to a free address in my own subnet failed after **3.07 seconds** with "No route to host". Compare that with an address behind a router, where you wait until the TCP timeout. So a fast "No route to host" often means "same subnet, but nobody there".
- **The table is full**: Linux keeps at most `gc_thresh3` entries, 1,024 by default. A machine that talks directly to thousands of neighbours, such as a large Kubernetes node or a scanner in a `/16`, reaches this limit. The kernel logs `neighbour: arp_cache: neighbor table overflow!`, and connections to **new** neighbours fail. Raise the three `net.ipv4.neigh.default.gc_thresh` values together.

After a server is replaced and the new one has the same IP, neighbours may use the old MAC until their entry is checked. That is the reason for the gratuitous ARP below.

## ARP problems
- **Duplicate IP**: two devices answer for the same address, and connections work only sometimes.
- **ARP spoofing**: ARP has no authentication. An attacker says "I am the gateway" and receives the traffic. Defences are Dynamic ARP Inspection on switches, and TLS so that the captured data is unreadable.
- **Gratuitous ARP**: a device announces its own address without being asked. Failover systems use this to move a virtual IP to a standby server quickly.

How one false reply redirects the traffic of a laptop:

```graph
node Laptop 0 0 laptop
node Gateway 1 0 router
node Attacker 0.5 1 user-x
Laptop -> Gateway
Laptop -> Attacker
Attacker -> Gateway
start Laptop: gateway = MAC G
start Gateway: MAC G
start Attacker: MAC X
step Normal: the laptop has the right MAC address in its ARP table. Its traffic goes directly to the gateway. | Laptop -> Gateway: my traffic
step The attacker sends an ARP reply that nobody asked for: "The gateway is at MAC X". | Attacker -> Laptop: gateway is MAC X
step ARP asks for no proof. The laptop believes the message and replaces the right entry. | Laptop: !gateway = MAC X
step From now on, frames for the gateway go to the attacker, who can read and change them. | Laptop -> Attacker: my traffic | Attacker: MAC X, !my traffic
step The attacker passes them on. The internet still works, so the laptop notices nothing. | Attacker -> Gateway: my traffic | Attacker: MAC X
step The same again, now with Dynamic ARP Inspection. The switch knows who owns which address and drops the false reply. | Laptop: gateway = MAC G | Attacker -x Laptop: gateway is MAC X
```

This lie catches only what the laptop **sends**. To read the answers too, the attacker tells the gateway a second lie: "The laptop is at MAC X".

## What IPv6 changes
| | IPv4 | IPv6 |
|---|---|---|
| Size | 32 bits | 128 bits |
| Header | 20 to 60 bytes, has a checksum | Fixed 40 bytes, no checksum |
| Broadcast | Yes | No, uses multicast |
| Finding a MAC | ARP | Neighbor Discovery (ICMPv6) |
| Getting an address | DHCP or manual | SLAAC, DHCPv6 or manual |
| Fragmentation | Sender or routers | Sender only |

With **SLAAC** the router announces a prefix, usually a /64, and the host makes the rest of the address itself.

To shorten an address, remove leading zeros in each group, and replace **one** run of zero groups with `::`. So `2001:0db8:0000:0000:0000:0000:0000:0010` becomes `2001:db8::10`. Using `::` twice is not allowed, because nobody could tell how many groups each one stands for.

Addresses starting with `fe80` are **link local**. Every IPv6 interface has one, and it works only on that link.

> Common mistake: blocking all ICMPv6 in a firewall. IPv6 needs it for neighbour discovery and packet size discovery, so connections break.

```real
Where: The guest Wi-Fi of a coffee shop. Each phone gets an address, a gateway and a DNS server from DHCP in the first second, and then uses ARP to find the router before the first web page can load.
Problem: At noon, new guests connect to the Wi-Fi but have no internet, while people who came at ten are fine. The pool has 200 addresses and a lease of 24 hours, so phones that left the shop hours ago still hold their addresses.
Fix: Shorten the lease to about one hour and make the pool larger, for example a `/22`. In a network of your own, watch how full the pool is and raise an alert at 80%, because an empty pool looks like "bad Wi-Fi" to everyone.
```

@@lesson ICMP: how ping and traceroute really work
IP does not report problems by itself. **ICMP** carries error and test messages. It sits directly on IP (protocol number 1), so it has **no port numbers**. "Which port does ping use?" is a trick question. The answer is none.

| Type | Name | Meaning |
|---|---|---|
| 8 and 0 | Echo request and echo reply | Used by ping |
| 3 | Destination unreachable | Code 1 host, code 3 port, code 4 packet too big |
| 11 | Time exceeded | TTL reached 0, used by traceroute |

## Reading ping
```
$ ping -c 3 203.0.113.10
64 bytes from 203.0.113.10: icmp_seq=1 ttl=57 time=11.8 ms
64 bytes from 203.0.113.10: icmp_seq=2 ttl=57 time=12.1 ms
64 bytes from 203.0.113.10: icmp_seq=3 ttl=57 time=48.9 ms

3 packets transmitted, 3 received, 0% packet loss, time 2003ms
rtt min/avg/max/mdev = 11.800/24.266/48.900/17.419 ms
```

This is an example. What it tells you:

- **time** is the round trip, there and back.
- **ttl=57** is what was left when the reply arrived. Systems usually start at 64 (Linux, macOS) or 128 (Windows). 64 − 57 suggests 7 routers on the way back. It is only a guess, because the start value can be changed.
- **mdev** shows how much the times vary. Large variation is called **jitter**, and it hurts calls and games.

A failed ping does not prove that a host is down. Many firewalls block ICMP. A successful ping does not prove that your service works either. Test the port with `nc -vz host 443`.

## How traceroute finds every hop
The **TTL** field (called Hop Limit in IPv6) stops packets from circling forever. Each router lowers it by 1. The router that gets it to 0 drops the packet and sends back "time exceeded". Traceroute uses this on purpose. A packet with TTL 1 ends at the first router, and one with TTL 2 at the second. So each error message shows the address of one more router (one more **hop**).

```seq
You -> Router 1: packet with TTL 1
Router 1 --> You: time exceeded, I am hop 1
You -> Router 2: packet with TTL 2
Router 2 --> You: time exceeded, I am hop 2
You -> Server: packet with TTL 3
Server --> You: port unreachable or echo reply
```

Linux `traceroute` sends UDP to high ports by default. Windows `tracert` sends ICMP echo. If those are blocked, `traceroute -T -p 443` uses TCP and usually needs root.

## Reading traceroute
```
 1  192.168.1.1      1.1 ms    0.9 ms    1.0 ms
 2  10.20.0.1        5.2 ms    5.0 ms    5.4 ms
 3  * * *
 4  198.51.100.9    92.0 ms    6.9 ms    7.1 ms
 5  203.0.113.10    12.0 ms   11.8 ms   12.3 ms
```

- Hop 3 shows `* * *`, but hops 4 and 5 answer. Router 3 forwards packets and simply does not reply. This is **not** a fault.
- Hop 4 has one slow reply, but hop 5 is fast. Routers give ICMP replies low priority. A delay matters only if it **continues on all later hops**.
- Stars from one hop to the end mean that packets, or their replies, are dropped from around that point.
- The way back may use a different path, which traceroute does not show.

`mtr` repeats traceroute continuously and shows loss for each hop. It is better for problems that come and go.

## Path MTU discovery
A sender wants the largest packet that fits every link. It sets the "do not fragment" flag. If a router cannot forward the packet, it replies with ICMP type 3 code 4 and the size that fits. The sender then uses smaller packets.

If a firewall blocks that message, the sender never learns. Small packets pass and big ones vanish. This is a **path MTU black hole**:

```seq
Server -> Tunnel router: 1500 bytes, do not fragment
Tunnel router -> Firewall: ICMP: too big, use 1400
note: The firewall drops the ICMP message
Server -> Tunnel router: 1500 bytes again
note: The download hangs. Small packets still pass.
```

Test it on Linux. The option `-M do` forbids fragmentation, and `-s` sets the size:

```bash
ping -M do -s 1472 203.0.113.10   # 1472 data + 8 ICMP + 20 IP = 1500
ping -M do -s 1372 203.0.113.10   # try smaller until it works
```

Fixes: allow ICMP type 3 code 4, lower the MTU on the tunnel, or let the router reduce the TCP MSS.

There is also a method that needs no ICMP. With **packetization layer path MTU discovery** (RFC 4821, and RFC 8899 for UDP) the sender tries larger packets itself and watches whether they are confirmed. On Linux, `net.ipv4.tcp_mtu_probing=1` turns it on for TCP when a black hole is suspected. QUIC implementations use the same idea.

> Interview follow-up: "Should we block all ICMP for security?" No. Limit its rate, and restrict echo if you must, but allow unreachable and time exceeded messages.

```real
Where: The first minutes of almost every outage call. Somebody pings the server, somebody else runs a traceroute to the office of a customer, and the team decides from the result whether the network is part of the story.
Problem: A security review blocks all ICMP. A week later, users of one VPN report that login works but the file download stops at 0%. The server never receives the "packet too big" message, so it keeps sending packets that cannot pass.
Fix: Allow ICMP type 3 for IPv4 and the packet too big message for IPv6, and limit the rate instead of blocking. As a quick repair, lower the TCP MSS on the VPN gateway. Add one large download to the test list for firewall changes.
Story: Cloudflare described how ICMP "too big" messages could reach the wrong server, because its routers spread packets over many machines behind one address. Some users of IPv6 tunnels could not open sites. The solution was a small program that sends these messages to all servers in the group. | https://blog.cloudflare.com/path-mtu-discovery-in-practice/
```

@@lesson Inside a switch: MAC tables, VLANs, loops and topologies
## How a switch learns
A switch joins the devices of one network. Each cable is plugged into a numbered **port**. When a frame arrives, the switch must decide which port it should leave through.

A new switch knows nothing. It fills its **MAC address table** by reading the **source** address of every frame. Suppose PC A is on port 1 and PC B is on port 2:

1. A sends a frame to B. The switch notes "A is on port 1".
2. It does not know B, so it sends the frame out of every port except port 1. This is **flooding**.
3. B replies. The switch notes "B is on port 2" and sends the reply only to port 1.
4. From now on, their frames go only between ports 1 and 2.

```seq
PC A -> Switch: frame for B
note: Learn: A is on port 1. B is unknown.
Switch -> PC B: flooded copy
Switch -> PC C: flooded copy, C ignores it
PC B -> Switch: reply to A
note: Learn: B is on port 2
Switch -> PC A: only to port 1
```

Entries expire if a device is quiet (often after about 5 minutes, depending on the switch). Broadcast frames are always flooded.

**What the table does in each case:**

| Case | Result |
|---|---|
| Known address (hit) | One port gets the frame |
| Unknown address (miss) | All ports of the same VLAN get it |
| Entry expired | The next frame is flooded once, and the answer teaches the switch again |
| Device moved to another port | The next frame **from** the device corrects the entry. Until then frames go to the old port |
| Table full | New addresses cannot be learned, so their traffic is flooded all the time |

One case surprises people: a device that only **receives**. A log server that gets UDP and never answers sends no frames, so its entry expires and all its traffic is flooded to everybody in the VLAN. Any frame that it sends from time to time, such as an ARP answer, stops this. If an address jumps between two ports all the time ("MAC flapping" in the switch log), look for a loop or for two machines with the same MAC.

**MAC flooding attack**: an attacker sends frames with thousands of fake source addresses to fill the table. The switch then floods traffic that the attacker can read. **Port security** limits how many addresses one port may use.

## Collision and broadcast domains
| Device | Collision domains | Broadcast domains |
|---|---|---|
| Hub with 8 ports | 1 | 1 |
| Switch with 8 ports, no VLANs | 8 | 1 |
| Router with 2 ports | 2 | 2 |

A **collision domain** is an area where two devices sending together would clash. With modern full duplex switch links, collisions do not happen. A **broadcast domain** is every device that receives a broadcast. Only a router or a VLAN boundary ends it.

## VLANs
A **VLAN** splits one physical switch into separate networks. Staff, guests and cameras can share the same hardware but not receive each other's broadcasts.

- An **access port** belongs to one VLAN. The PC does not know about it.
- A **trunk port** carries many VLANs between switches. Each frame gets an **802.1Q tag** of 4 bytes, with a 12 bit VLAN number. Usable numbers are 1 to 4094.
- Frames of the **native VLAN** cross a trunk without a tag, by default. If the two ends disagree about which VLAN that is, traffic goes to the wrong place.

The tag sits inside the Ethernet header (sizes in bytes, widths not to scale):

```fields
Destination MAC 6:6, Source MAC 6:6, 802.1Q tag 4:6, Type 2:4, Data:12, FCS 4:4
```

```flow
PC in VLAN 10 > Switch adds tag 10 > Trunk > Switch removes tag > PC in VLAN 10
```

Usually each VLAN has its own IP subnet. To go from VLAN 10 to VLAN 20, traffic must pass a router or a **layer 3 switch**. That is where you apply firewall rules.

**Real failure**: a new server gets no address from DHCP. The cable is good and the link light is on. The port was left in the wrong VLAN, so the DHCP broadcast never reached the correct server.

## Why loops are dangerous
Companies connect switches with spare links in case one fails. But an Ethernet frame has **no TTL**. In a loop, a broadcast is copied again and again until the network stops. This is a **broadcast storm**.

The **Spanning Tree Protocol (STP)** prevents it. The switches elect a **root bridge**, one switch that is the centre (the lowest bridge ID wins). They keep the best path to it, and block the extra links. A blocked link carries no user frames.

Here are three switches in a loop, first without STP and then with it:

```graph
node Root switch 0.5 0 network
node Switch B 0 1 network
node Switch C 1 1 network
Root switch -> Switch B
Root switch -> Switch C
Switch B -> Switch C
step A PC at the root switch sends one broadcast. The switch sends a copy to each neighbour. | Root switch -> Switch B: copy 1 | Root switch -> Switch C: copy 2
step B and C must flood it too, out of all other ports. So they send it to each other. | Switch B -> Switch C: copy 1 | Switch C -> Switch B: copy 2
step Both send it on to the root switch. The copies are back where they started. | Switch C -> Root switch: copy 1 | Switch B -> Root switch: copy 2
step The root switch floods them again. A frame has no TTL, so nothing ends this circle. | Root switch -> Switch B: copy 1 | Root switch -> Switch C: copy 2
step Each new broadcast adds more copies that never stop. Soon the links are full, and useful frames are lost. | !Root switch | !Switch B | !Switch C
step With STP, switch C blocks its port to B. The cable stays there as a reserve. | +Root switch | +Switch B | +Switch C | Switch C: *port to B blocked
step The next broadcast reaches B and C directly from the root switch. | Root switch -> Switch B: copy 1 | Root switch -> Switch C: copy 2
step Nothing passes the blocked port. So no copy can go round, and the broadcast ends here. | Switch B -x Switch C: copy 1
```

If a link fails, a blocked one opens. Classic STP can take 30 to 50 seconds to recover. Rapid STP normally takes a few seconds or less.

## Topologies
| Topology | Layout | Strength | Weakness |
|---|---|---|---|
| Star | All connect to one switch | One bad cable affects one device | The centre is a single point of failure |
| Bus | All share one cable | Cheap | A break stops everyone |
| Ring | Each connects to two neighbours | Predictable order | One break can stop a simple ring |
| Mesh | Many direct links | Survives failures | n(n−1)/2 links for a full mesh |
| Tree | Stars joined in levels | Grows easily | Upper switches are critical |

A full mesh of 6 nodes needs 6 × 5 / 2 = 15 links. Office networks are mostly star or tree. Data centres often use **leaf and spine**, where every leaf switch connects to every spine switch, so there are several equal paths.

## Same idea in the cloud
A VPC works like a virtual network at layer 3. You normally do not configure VLANs or STP there. Overlay networks such as **VXLAN** carry layer 2 frames inside UDP packets. VXLAN has a 24 bit identifier, so about 16 million networks are possible, compared with about 4,000 VLANs. "VXLAN and overlay networks: a frame inside a packet" shows such a packet with all its headers.

> Interview tip: "What happens if the switch does not know the destination MAC?" checks whether you understand flooding. Say it floods inside the same VLAN only, and learns the address from the reply.

```real
Where: A school building with one switch on each floor. VLANs separate the exam computers, the staff and the guest Wi-Fi, although all of them share the same cables and the same hardware between the floors.
Problem: A teacher plugs both ends of one cable into the wall sockets of a room. In seconds, the network of the whole floor is unusable, all switch lights blink together, and even local printers cannot be reached. This is a broadcast storm.
Fix: Turn on spanning tree everywhere, and BPDU guard on ports for users, which shuts a port when it sees another switch behind it. Add storm control to limit broadcasts. During the event, unplug cables one by one until the lights calm down.
Story: On 22 December 2012, a software update on GitHub's switch pairs went wrong, and traffic between access switches was blocked for about a minute and a half. Paired file servers then stopped each other, because each side believed that it should be active. Recovery took more than five hours. | https://blog.github.com/news-insights/the-library/downtime-last-saturday/
```

@@lesson Ports, sockets, firewalls and VPNs
## Port numbers
An IP address finds the machine. A **port** (16 bits, 0 to 65535) finds the program.

| Port | Service | Port | Service |
|---|---|---|---|
| 20, 21 | FTP | 143 | IMAP |
| 22 | SSH, SFTP | 443 | HTTPS |
| 23 | Telnet | 587 | Mail submission |
| 25 | SMTP between servers | 3306 | MySQL |
| 53 | DNS | 3389 | Remote Desktop |
| 67, 68 | DHCP | 5432 | PostgreSQL |
| 80 | HTTP | 6379 | Redis |
| 123 | NTP | 27017 | MongoDB |

Ports 0 to 1023 are **well known**. On Linux, a normal user cannot listen on them by default. The client side uses an **ephemeral port**, a temporary number that the system picks for one connection. IANA suggests 49152 to 65535, and Linux uses 32768 to 60999 by default.

Two groups in this table are often compared:

- **Email**: SMTP **sends** mail, from your app to a server and between servers. IMAP and POP3 **read** it. IMAP (143, or 993 with TLS) keeps mail on the server, so all devices see the same state. POP3 (110, or 995 with TLS) usually downloads it to one device.
- **File transfer and remote login**: FTP and Telnet send passwords in plain text. SFTP and SSH encrypt everything on port 22. FTP also opens a second connection for the data, which causes trouble with NAT and firewalls.

## What is a socket?
A **socket** is the object your program uses to send and receive. A TCP connection is identified by five values: protocol, source IP, source port, destination IP and destination port.

This answers a favourite question: **how can one server port handle thousands of clients?** Every connection has a different client IP or port, so every combination is unique. This Node.js program shows it:

```js
const net = require('net');
const server = net.createServer(s => {
  console.log(`server ${s.localPort} <- client ${s.remotePort}`);
  s.end('hi\n');
});
server.listen(8080, '127.0.0.1', () => {
  net.connect(8080, '127.0.0.1').resume();
  net.connect(8080, '127.0.0.1').resume();
});
```

Example output (your client ports will differ, and Ctrl+C stops it):

```
server 8080 <- client 51283
server 8080 <- client 51284
```

The server port stays 8080. There is one **listening** socket and one **connected** socket per client.

```graph
node Client :51283 0 0 user
node Client :51284 0 1 user
node Socket 1 :8080 1 0
node Socket 2 :8080 1 1
node Listener :8080 2 0.5
Client :51283 -> Socket 1 :8080: data
Client :51284 -> Socket 2 :8080: data
Listener :8080 -> Socket 1 :8080: accept()
Listener :8080 -> Socket 2 :8080: accept()
```

The limit is on the other side. One client IP calling one server IP and port has only about 28,000 ephemeral ports on default Linux. A service that opens a new connection for every request can run out and see "cannot assign requested address". The fix is **connection pooling**.

```bash
ss -tn state established '( dport = :5432 )'   # connections to PostgreSQL
ss -s                                          # totals by state
```

## Kinds of firewall
| Kind | Looks at | Example rule |
|---|---|---|
| Packet filter | IP, port, protocol | Allow TCP 443 from anywhere |
| Stateful | The same, plus known connections (see "Connection tracking and NAT: the table that everything depends on") | Allow replies to our requests |
| Next generation | Application and user | Block file sharing apps |
| WAF (web application firewall) | HTTP content | Block SQL injection patterns |

Three things to say in an interview:

- **Default deny**: block everything, then allow what is needed.
- **Order matters** in many firewalls. In iptables, the first matching ACCEPT or DROP rule decides. A wide allow above a narrow deny makes the deny useless.
- **Drop or reject**: drop gives a timeout. Reject sends an answer, so the client fails at once. Reject is easier to debug inside a company, and drop tells strangers less.

A **DMZ** is a separate network for public servers. The internet can reach the DMZ, but the DMZ can open only a few chosen connections to the internal network.

## VPN
A VPN builds an encrypted **tunnel** over a network you do not trust. The original packet is placed inside a new one.

```fields
Outer IP to VPN gateway:25, VPN header:15, Encrypted: IP to 10.0.5.9 + TCP + data:60
```

- **Remote access**: one laptop joins the company network.
- **Site to site**: two gateways join two offices, or an office and a cloud VPC. The computers inside need no VPN software.
- **Full tunnel** sends all traffic through the VPN. **Split tunnel** sends only company ranges, which is faster but gives the company less control.

A split tunnel:

```graph
node Laptop 0 0.5 user
node VPN gateway 1 0
node Office server 2 0
node Public website 2 1
Laptop -> VPN gateway: encrypted
VPN gateway -> Office server: 10.0.0.0/8
Laptop -> Public website: direct
```

Common choices are IPsec, WireGuard (over UDP) and TLS based products.

**Common problems**: overlapping ranges (home and office both use `192.168.1.0/24`, so traffic stays at home), missing return routes, internal DNS names that do not resolve, and a smaller MTU because of the extra headers.

> A VPN protects traffic between you and the VPN gateway. After the gateway, traffic is only as safe as its own protocol, so you still need HTTPS.

```real
Where: A payment service that listens on port 443 and calls a bank's API. For customers it is the server with one port. Towards the bank it is a client, and it needs a new local port for each new connection.
Problem: On a sale day the service logs "cannot assign requested address", although CPU and memory are low. Each payment opens a new connection to the same bank address, and closed ones stay in `TIME_WAIT`, so all local ports are in use.
Fix: Use one HTTP client with keep-alive for the whole process, and set a maximum pool size. Check the result with `ss -s`: the number in `TIME_WAIT` should fall. More source addresses help only as a second step.
Story: Cloudflare hit this limit with long-lived connections and explained the numbers: the default Linux range gives 28,232 local ports. For outgoing TCP it recommends the socket option `IP_BIND_ADDRESS_NO_PORT`, so that connections to different destinations can share a source port. | https://blog.cloudflare.com/how-to-stop-running-out-of-ephemeral-ports-and-start-to-love-long-lived-connections/
```

@@lesson Packet switching, delay, error checks and Wi-Fi
These are the "computer networks course" questions. They are common in first interviews, and each one has a practical use.

## Circuit switching and packet switching
An old telephone call used **circuit switching**: a path was reserved for the whole call, even when nobody spoke. The internet uses **packet switching**: data is cut into packets, each packet carries its destination, and links are shared.

| | Circuit switching | Packet switching |
|---|---|---|
| Path | Reserved before sending | Chosen per packet by each router |
| Unused capacity | Wasted | Used by others |
| Under heavy load | New calls are refused | Queues grow, packets are delayed or dropped |

Packet switching fits web traffic, because it comes in short bursts with long pauses.

## Four kinds of delay
Total delay on one link is the sum of four parts:

1. **Processing**: the router reads the header and decides. Very small.
2. **Queueing**: waiting behind other packets. It changes all the time and explains most jitter.
3. **Transmission**: pushing all bits onto the link. Packet size divided by bandwidth.
4. **Propagation**: the signal travels. Distance divided by speed, about 200,000 km per second in fibre.

**Worked example**: a 1500 byte packet, a 10 Mbit/s link of 2,000 km.

- Transmission: 1500 × 8 = 12,000 bits. 12,000 / 10,000,000 = **1.2 ms**.
- Propagation: 2,000 / 200,000 = **10 ms**.

```timeline
unit ms
First bit: 0-10 travels
Last bit: 0-1.2 wait; 1.2-11.2 travels
step 0 The first bit leaves. The last one must wait until all bits before it are on the link.
step 1.2 The last bit leaves now. This wait is the transmission delay, and only more bandwidth makes it shorter.
step 10 The first bit arrives after 2,000 km. The packet is not complete yet.
step 11.2 The last bit arrives, and the packet is complete. Most of the time was distance.
```

The packet has arrived completely after 11.2 ms. A link that is 100 times faster cuts the 1.2 ms to 0.012 ms, but the 10 ms stay. This is why "buy more bandwidth" does not fix a long distance.

## Finding damaged data
**Parity** adds one bit so that the number of ones is even. It finds one flipped bit but misses two.

A **CRC** divides the bits by an agreed number, using XOR instead of subtraction, and sends the remainder. XOR compares two bits and gives 1 if they are different. For data `1101` and generator `1011`, add three zeros. Then write `1011` under the first 1, calculate XOR, and repeat with the next 1 that is left:

```cells
1101000: *1, *1, *0, *1, 0, 0, 0
After XOR 1: 0, *1, *1, *0, *0, 0, 0
After XOR 2: 0, 0, *1, *1, *1, *0, 0
After XOR 3: 0, 0, 0, *1, *0, *1, *0
Remainder: 0, 0, 0, 0, *0, *0, *1
```

The highlighted four bits are the ones that meet `1011` next. The remainder is `001`, so the sender transmits `1101001`. The receiver divides again. A remainder of 0 means that no error was found. Ethernet does the same with a 32 bit CRC.

**Detection or correction?** Detection finds the error and the data is sent again. Correction (for example Hamming codes) adds enough extra bits to repair it. Correction is used where sending again is slow or impossible, such as radio links, storage and memory.

## Sharing one medium: CSMA/CD and CSMA/CA
When several devices share a cable or a radio channel, they first listen. This is **CSMA**, carrier sense multiple access.

- **CSMA/CD** (collision detection): old shared Ethernet. Listen, send, and if a collision is seen, stop and wait a random time. The random range doubles after each new collision. Full duplex switch links do not need it.
- **CSMA/CA** (collision avoidance): Wi-Fi. A radio cannot listen well while it sends, so it waits a random time **before** sending, and the receiver confirms every frame.

```seq
Laptop -> Channel: listen: is it free?
note: Free. Wait a short random time.
Laptop -> Access point: data frame
Access point --> Laptop: ACK
note: No ACK? Wait longer, then send again.
```

**Hidden terminal**: two laptops both reach the access point but cannot hear each other, so both think that the channel is free. Two short messages can reserve the channel first: **RTS** (request to send) and **CTS** (clear to send).

```graph
node Laptop A 0 0 laptop
node Laptop B 1 0 laptop
node Access point 0.5 1 wifi
Laptop A -> Access point
Laptop B -> Access point
step Laptop A listens. The channel is quiet, so it begins to send a frame. | Laptop A -> Access point: frame A | Access point: frame A
step Laptop B listens too. It is too far away to hear A, so it also begins to send. | Laptop B -> Access point: frame B | Access point: !frame A, !frame B
step The two signals mix at the access point, and it can read neither. No ACK comes, so both must send again. | Access point: !not readable
step Now with a reservation. A first asks with a short RTS message. | Access point: - | Laptop A -> Access point: RTS
step The access point answers with CTS. B cannot hear A, but it can hear the access point. So it knows that it must wait. | Access point -> Laptop A: CTS | Access point -> Laptop B: CTS | Laptop B: *waits
step A sends its frame while B is silent. The frame arrives without damage. | Laptop A -> Access point: frame A | Access point: frame A
step The access point confirms the frame. Now the channel is free, and B may try. | Access point -> Laptop A: ACK | Access point: - | Laptop B: -
```

> Why a developer should care: Wi-Fi is shared, and it resends frames on the radio link. So a mobile user sees changing latency even when your server is perfect. Measure slow percentiles, not only the average.

```real
Where: A video call from a train. Voice is cut into small packets that share the radio channel and the links with everyone else's downloads, and they arrive with small and changing delays.
Problem: The call sounds broken although the speed test shows 50 Mbit/s. Packets wait in a full queue and come late or in bursts. For live sound, a packet that comes 300 ms late is as useless as a lost one.
Fix: The app keeps a small jitter buffer, lowers its video quality when delay grows, and hides lost pieces of sound instead of asking for them again. As a developer, measure jitter and loss for each call, and not only the bandwidth.
Story: In July 2008, Amazon S3 had an outage after a few internal messages arrived with a single wrong bit but were still readable. Customer data was protected by MD5 checksums and these messages were not. Amazon then added checksums to them. | https://www.datacenterknowledge.com/outages/s3-downtime-more-missing-bites
```

@@lesson The IPv4 header, address classes and how routers learn routes
## The IPv4 header
Each row is 32 bits. Without options there are five rows, so 20 bytes.

```fields
Ver.:4, IHL:4, DSCP and ECN:8, Total length:16
Identification:16, Flags:3, Fragment offset:13
TTL:8, Protocol:8, Header checksum:16
Source address:32
Destination address:32
```

IHL is the length of the header. DSCP and ECN carry a priority and a sign for congestion. You do not need every bit. Be ready to explain these:

- **Total length** has 16 bits, so a packet can be at most 65,535 bytes.
- **TTL** goes down by 1 at each router. The header changes, so the router must also update the **checksum**. IPv6 removed that checksum.
- **Protocol** says what is inside: 6 is TCP, 17 is UDP, 1 is ICMP.
- **Identification, flags and offset** are for fragmentation.

## Fragmentation, calculated
A 4,000 byte packet (20 header, 3,980 data) must cross a link with MTU 1500. Each fragment needs its own 20 byte header, so it can carry 1,480 bytes. The offset is counted in units of 8 bytes.

| Fragment | Data | Total length | Offset field | More fragments? |
|---|---|---|---|---|
| 1 | 1,480 | 1,500 | 0 | Yes |
| 2 | 1,480 | 1,500 | 185 | Yes |
| 3 | 1,020 | 1,040 | 370 | No |

Check: 1,480 + 1,480 + 1,020 = 3,980, and 1,480 / 8 = 185. Only the **destination** puts the fragments together. If one is lost, the whole packet is lost. Modern systems avoid this with path MTU discovery.

## Address classes
Before CIDR, the first number decided the network size.

| Class | First number | Default prefix | Use |
|---|---|---|---|
| A | 1 to 126 | /8 | Very large networks |
| B | 128 to 191 | /16 | Large networks |
| C | 192 to 223 | /24 | Small networks |
| D | 224 to 239 | none | Multicast |
| E | 240 to 255 | none | Reserved |

127 is loopback. **Why were classes dropped?** A company with 2,000 hosts was too big for class C (254) and wasted most of a class B (65,534). With CIDR it gets a /21 with 2,046 usable addresses. Say that classes are history, but know the table.

## Static and dynamic routes
A **static** route is written by a person. It is simple and predictable, but it does not react when a link fails. With **dynamic** routing, routers tell each other what they know.

| | Distance vector (RIP) | Link state (OSPF) |
|---|---|---|
| A router tells | Its neighbours | All routers in the area |
| It sends | Its whole table of distances | The state of its own links |
| It knows | Direction and distance | The complete map |
| Algorithm | Bellman-Ford | Dijkstra |
| After a failure | Slow, loops are possible | Fast, needs more CPU and memory |

## Distance vector by hand
```graph
node Router A 0 0
node Router B 1 1
node Router C 2 0
Router A -> Router B: cost 1
Router B -> Router C: cost 2
Router A -> Router C: cost 5
```

1. At first, A knows only its own links: B costs 1 and C costs 5.
2. B tells A: "I reach C with cost 2."
3. A calculates 1 + 2 = 3. That is less than 5, so A now sends traffic for C through B.

**Count to infinity**: suppose C disappears, and B then hears A's old message "I reach C with cost 3". B believes that A has another path. The two raise the cost step by step while packets circle between them:

```graph
node Router A 0 0 router
node Router B 1 0 router
node Router C 0.5 1 router
Router A -> Router B
Router B -> Router C
Router A -> Router C
start Router A: to C: 3 via B
start Router B: to C: 2 direct
step Normal: A sends packets for C to B, because 1 + 2 is less than 5. | Router A -> Router B: packet for C
step Router C breaks. B sees that its link is dead and removes the route. A's own link to C is dead too. | !Router C | Router B: !to C: no route
step A has not heard this yet. It still tells B its old distance. | Router A -> Router B: C costs me 3
step B calculates 1 + 3 = 4. It does not know that A's path goes through B itself. | Router B: !to C: 4 via A
step B tells A its new cost. A goes through B, so it calculates 1 + 4 = 5. | Router B -> Router A: C costs me 4 | Router A: !to C: 5 via B
step A tells B, and B goes to 6. Meanwhile, each packet for C travels back and forth between the two. | Router A -> Router B: C costs me 5 | Router B: !to C: 6 via A
step So it continues, one by one, up to 16. RIP reads 16 as "unreachable", and only then the false route is gone. | Router A: to C: unreachable | Router B: to C: unreachable
step Now with split horizon, at the moment after the failure. A learned the route from B, so it does not offer it to B. | Router A: to C: 3 via B | Router B: to C: no route
step B hears no false offer. It tells A that C is gone, and both know the truth at once. | Router B -> Router A: C is gone | Router A: to C: unreachable
```

RIP limits the damage by treating 16 as unreachable. **Split horizon** helps too: do not advertise a route back to the neighbour you learned it from.

Link state avoids this problem, because every router calculates paths from the same map.

## How one packet is forwarded
```flow
Read destination IP > Longest prefix match > TTL minus 1 > New checksum > New frame > Send
```

If no route matches and there is no default route, the router drops the packet and normally returns ICMP "destination unreachable".

**How can the longest match be fast?** A router on the internet has about a million routes, and comparing them one by one would be far too slow. Linux stores routes in a **trie**: a tree in which each step looks at the next bits of the address. The table with `0.0.0.0/0`, `10.0.0.0/16` and `10.0.5.0/24` looks like this:

```tree
start | remember 0.0.0.0/0
  first 16 bits = 10.0 | remember 10.0.0.0/16
    next 8 bits = 5 | remember 10.0.5.0/24
```

For `10.0.7.9` the walk goes to `10.0`, finds no branch for 7, and uses the last remembered route: `10.0.0.0/16`. The number of steps depends on the length of the address and not on the number of routes. Large routers have special memory (TCAM) that compares all entries at the same time. That memory has a fixed size. If the table grows beyond it, the router refuses routes or forwards slowly.

**Several equal routes.** If two routes have the same prefix and the same cost, the router uses both. This is **ECMP**, equal-cost multipath. It must not send packets of one connection over both, because they would arrive in the wrong order. So it calculates a hash of addresses and ports and chooses one path for each flow:

```bash
ip route add 10.9.0.0/16 nexthop via 10.0.0.1 nexthop via 10.0.0.2
sysctl net.ipv4.fib_multipath_hash_policy      # 0 = addresses only, 1 = also ports
```

Three consequences follow:

1. One big connection never gets more than one path.
2. If one of four paths is broken but still announced, the symptom depends on the hash. With addresses only, about a quarter of the client and server **pairs** fail, and they fail every time. With ports in the hash, every new connection has a new source port, so each user sees about one of four connections fail at random.
3. When a path is added, many flows move to another one. A stateless router does not care, but a layer 4 balancer behind it must be able to handle connections that it has not seen before.

```bash
ip route                      # the whole table on Linux
ip route get 10.0.5.9         # which route would be used for this address?
```

> Interview tip: keep two words apart. **Routing** builds the table, slowly and in the background. **Forwarding** uses the table for every packet, very fast.

```real
Where: The two routers of an online shop, each connected to a different internet provider. Inside, OSPF finds the way between buildings. Outside, BGP tells both providers which addresses belong to the shop.
Problem: Someone adds a static route during a night repair and forgets it. Months later the link behind it is replaced, and traffic for one branch office disappears without an error. The static route still wins, because routers trust it more than a learned one.
Fix: Run `ip route get` on Linux, or the same check on the router, to see which route is really used. Remove the forgotten entry, keep static routes in version control with a reason and an owner, and let the dynamic protocol handle failures.
Story: On 17 July 2020, Cloudflare changed a router in Atlanta to reduce congestion. An error in the configuration pulled traffic of the whole backbone to Atlanta, and traffic across the network fell by about 50% for 27 minutes. One planned protection was a limit on the number of prefixes. | https://blog.cloudflare.com/cloudflare-outage-on-july-17-2020/
```

@@lesson Mock interview: Computer Networks
Read only the bold question first. Answer aloud, then compare. The follow-ups show how an interviewer moves from a definition to real understanding.

## Chain 1: the first packet on the wire
**Interviewer: Your laptop has just started and has an address. You run `ping 10.0.9.9`. Your own address is 10.0.1.5/24. What is the very first frame that leaves the laptop?**
Probably an ARP request for my default gateway, not a ping. 10.0.9.9 is outside 10.0.1.0/24, so the frame must go to the gateway, and after a fresh start I do not know its MAC address yet.

**Why not ARP for 10.0.9.9 itself?**
ARP is a broadcast and stays in my subnet. The other host would never hear it.

**The ARP reply arrives. What addresses does the ping packet carry now?**
Destination MAC is the gateway. Destination IP is 10.0.9.9. The two layers point at different machines, and that is normal.

**And if my mask was set to /16 by mistake?**
Then the laptop thinks that 10.0.9.9 is local. It asks for it with ARP, nobody answers, and I see "Destination Host Unreachable". Internet addresses still work, so the fault looks strange. (Some routers answer for the other host with proxy ARP, which hides the mistake.)

*A weak answer* starts with "it sends an ICMP packet to the server" and never mentions the gateway.

## Chain 2: behind one public address
**Interviewer: Two laptops at home open the same website. The server sees one IP. How does each laptop get its own reply?**
The router keeps a NAT table. Each connection gets a different public port, and the reply is matched by that port.

**Both laptops chose the same source port. Is that a problem?**
No. The router can rewrite the source port, so on the outside they are different.

**A chat connection is quiet for ten minutes and then stops working. Why?**
The NAT entry probably expired. AWS NAT gateways, for example, drop a connection after 350 seconds without traffic. I would send TCP keepalives or application heartbeats more often than the shortest idle timeout on the path.

**With IPv6 there is no NAT. Is my laptop open to the world?**
It has a public address, but a stateful firewall still blocks connections from outside. NAT was hiding hosts as a side effect. The firewall is the real protection.

*A weak answer* says "NAT is a firewall" and stops.

## Chain 3: choose a subnet
**Interviewer: I need a subnet for 60 servers. Which prefix?**
A /26: 64 addresses, 62 usable.

**It is in AWS. Same answer?**
No. AWS reserves 5, so a /26 leaves 59. I need a /25 with 123.

**Next year there will be 100 servers, in two zones.**
Subnets in AWS belong to one availability zone. I would create one per zone and give each a /25 or larger, so that one zone can carry all 100 if the other fails. I would also keep the block next to them free.

**Another team has the same range, and now we must connect the two VPCs.**
Normal peering does not work, because a router cannot know which side is meant. The clean solution is to renumber one side. Otherwise I expose only the needed service, through a private endpoint or address translation.

*A weak answer* knows the formula but does not ask where the subnet lives or how it will grow.

## Chain 4: one balancer, three servers
**Interviewer: Round robin sends equal traffic to three servers, but one is much slower. What do you see, and what do you change?**
Requests pile up on the slow server, and roughly a third of the users are slow. Least connections helps, because the slow server keeps more connections open and gets fewer new ones.

**That server now returns errors very fast. Does least connections still help?**
No, it makes things worse. Fast errors finish quickly, so the broken server looks free and attracts more traffic. Health checks must look at real responses and remove it.

**How do you deploy a new version without failed requests?**
Take one server out of rotation, let its current requests finish (connection draining), update it, wait until its readiness check passes, and put it back.

**Is the balancer itself a single point of failure?**
One machine would be. I run at least two. A shared virtual IP moves to the standby when the active one fails, or DNS returns several addresses. Managed cloud balancers do this for me.

*A weak answer* lists algorithm names without saying when each one fails.

## Chain 5: far away users
**Interviewer: The server is on the US east coast. Users in Sydney say that the API is slow. Where does the time go?**
In round trips. The distance is about 16,000 km. At 200,000 km per second that is 80 ms one way, so 160 ms is the best possible round trip. Real paths are longer, so 200 ms is a fair estimate.

**How long does the first HTTPS request take?**
TCP needs one round trip, TLS 1.3 one, and the request one. That is 600 ms plus server time, even if DNS is already cached.

```timeline
unit ms
First request: 0-200 TCP; 200-400 TLS; 400-600 HTTP
Next request: 0-200 HTTP
```

**Would a faster server or more bandwidth help?**
Hardly. The time is distance, not work. I would cut the number of round trips: reuse connections, combine calls and cache.

**What if the answer is different for each user and cannot be cached?**
A CDN can still help. The user does the TCP and TLS handshakes with a nearby edge, and the edge keeps warm connections to the origin. If that is not enough, I put servers in the region, and then I must think about where the data lives.

*A weak answer* says "use a CDN" without one number.

## Chain 6: works for me
**Interviewer: One customer cannot open our site. It works for everyone else. Go.**
I ask for the exact error text, the time, and whether it works from a phone without Wi-Fi. That separates the customer's network from everything else.

**On the phone it works. On the office network it says "timed out".**
Then I compare what their office sees: the resolved IP, `curl -v`, and a TCP traceroute to port 443. Causes are an old DNS record, their proxy or firewall, or our own block list hitting the office's shared public IP.

**DNS is correct and TCP connects, but the page never finishes.**
Small packets work and large ones do not. I suspect MTU, especially if the office uses a VPN. I test with a smaller packet size.

**How would you prove that it is not our server?**
With a packet capture on our side during one attempt. If the same segment is sent again and again without an ACK, our server is sending and the loss is on the path.

*A weak answer* is "clear the cache and restart", with no plan to narrow the problem down.

@@lesson Cloud networking hands-on: design a VPC for a three-tier app
"Draw the network for a web application in the cloud" is a common practical question. The examples use AWS names, but Azure and Google Cloud have the same ideas. The task: a web shop with three tiers (a load balancer, app servers and a PostgreSQL database), in two **availability zones**. A zone is one or more data centres with their own power, so a fault in one zone should not stop the other. The whole network is a **VPC**, your private network in the cloud.

## Step 1: the address plan
Take a range that no other network of the company uses: `10.20.0.0/16`. Then give the biggest blocks to the tier that grows.

```tree
VPC 10.20.0.0/16 | 65,536 addresses
  Zone A
    public-a 10.20.0.0/24 | load balancer, NAT gateway
    app-a 10.20.16.0/20 | app servers, 4,091 usable
    data-a 10.20.64.0/24 | database, primary
  Zone B
    public-b 10.20.1.0/24 | load balancer, NAT gateway
    app-b 10.20.32.0/20 | app servers
    data-b 10.20.65.0/24 | database, standby
```

Why is there a hole between `10.20.1.0` and `10.20.16.0`? A `/20` must start at a multiple of 16 in the third octet. The hole is also useful for later subnets.

## Step 2: the route tables
What makes a subnet public or private is **only its route table**.

| Subnet | Destination | Target |
|---|---|---|
| public | 10.20.0.0/16 | local |
| public | 0.0.0.0/0 | internet gateway |
| app-a | 10.20.0.0/16 | local |
| app-a | 0.0.0.0/0 | NAT gateway in zone A |
| app-a | S3 prefix list | gateway endpoint |
| data | 10.20.0.0/16 | local |

The **S3 prefix list** is a list of the address ranges of S3, kept by AWS. The data subnets have no way to the internet at all. The app subnets of zone B use the NAT gateway in zone B. If both zones shared one NAT gateway, a failure of its zone would cut both, and traffic between zones would cost extra.

## Step 3: who may talk to whom
| Security group | Inbound rule |
|---|---|
| lb-sg | 443 from 0.0.0.0/0 |
| app-sg | 8080 from **lb-sg** |
| db-sg | 5432 from **app-sg** |

The source is another group, not an address. When auto scaling adds ten servers, no rule changes.

## Private endpoints and the bill
App servers in private subnets often read files from S3. Without an endpoint, this traffic goes through the NAT gateway, which has a price per hour **and per gigabyte**.

```graph
node App server 0 0.5
node NAT gateway 1 0
node S3 endpoint 1 1
node Partner API 2 0
node S3 bucket 2 1 store
App server -> NAT gateway: 0.0.0.0/0
App server -> S3 endpoint: S3 prefix list
NAT gateway -> Partner API: price per GB
S3 endpoint -> S3 bucket: no extra charge
```

**Worked example.** AWS's own price example for Ohio uses $0.045 per hour and $0.045 per GB. (Prices change and differ by region, so check them.) The shop reads 10,000 GB from S3 each month:

```bars
Through NAT, data: 450 dollars
Through NAT, hours: 33 dollars
Gateway endpoint: 0 dollars
```

10,000 × 0.045 = 450, and about 730 hours × 0.045 = 33. A **gateway endpoint** for S3 or DynamoDB in the same region is one route and has no charge. For most other services you use an **interface endpoint**: a private address inside your subnet, with its own hourly and data price. It is also safer, because the traffic needs no internet route.

Three places to look when a cloud network bill grows: NAT gateway data, traffic between zones, and traffic out to the internet (a CDN reduces the last one).

## Joining networks
| Option | Good for | Limit |
|---|---|---|
| Peering | Two or three VPCs | No overlap, and **not transitive** |
| Transit gateway | Many VPCs and offices | Costs money, a shared part to watch |
| PrivateLink | Offering one service | One direction, one service |
| VPN | An office or another cloud | Goes over the internet |

```graph
node Shared VPC 1 0
node Shop VPC 0 1
node Reports VPC 2 1
Shop VPC -> Shared VPC: peered
Shared VPC -> Reports VPC: peered
Shop VPC --> Reports VPC: no path
```

Shop and Reports are both peered with Shared, but they cannot reach each other through it. They need their own peering or a transit gateway. A full mesh of 10 VPCs would need 10 × 9 / 2 = 45 peerings, and that is when a hub is better. Also, one VPC cannot use the NAT gateway or the S3 gateway endpoint of its peer.

## The app cannot reach the database
1. **Name**: does the endpoint resolve to a private address?
2. **Route**: is there a route in **both** directions? A peering needs a route on each side.
3. **Security group**: does db-sg allow 5432 from app-sg?
4. **Network ACL**: it has no memory of connections, so replies to ports 1024 to 65535 need a rule.
5. **Flow logs**, the cloud's list of accepted and refused connections: `REJECT` means a security group or an ACL blocked it. No entry at all means that the packet never arrived.

> Follow-up: "Is a private subnet safe?" It blocks new connections from outside. It does not stop a hacked app server from sending data out through NAT. For that you need rules for outbound traffic and logs.

```real
Where: A clinic's appointment system in one VPC. Patients reach only the load balancer. App servers and the database have private addresses, and the scanned documents go to object storage through a private endpoint.
Problem: The monthly bill suddenly doubles, although the number of patients is the same. The new item is NAT gateway data processing. A nightly job copies all scans to object storage, and every gigabyte passes through the NAT gateway.
Fix: Find the source with flow logs, grouped by source and destination address. Add the gateway endpoint to the route tables of the app subnets, and check the NAT traffic graph the next night. Set a budget alert, so that the next surprise is seen in a day.
Story: On 4 January 2021, many people returned to Slack after the holidays. An AWS transit gateway that joined Slack's VPCs did not grow fast enough and dropped packets. Even the dashboards that engineers needed could not reach their database, because it was in a different VPC. Slack planned to put both into one VPC. | https://slack.engineering/slacks-outage-on-january-4th-2021/
```

@@lesson BGP: how the internet is joined together
The internet is not one network. It is tens of thousands of networks that agree to carry each other's packets. Each one is an **autonomous system** (AS) with a number: an internet provider, a cloud company, a university. **BGP** is the protocol they use to tell each other which addresses they can reach.

## An announcement
A **prefix** is a block of addresses, such as `203.0.113.0/24`. A router says: "I can reach this prefix, and this is the list of networks on the way." The list is the **AS path**. Each network adds its own number at the front.

```graph
node Shop AS64500 0 0.5
node AS64501 1 0
node AS64502 0 2
node AS64504 1 2
node ISP AS64503 2 1 user
Shop AS64500 -> AS64501: 203.0.113.0/24
Shop AS64500 -> AS64502: 203.0.113.0/24
AS64501 -> ISP AS64503: path 64501 64500
AS64502 -> AS64504
AS64504 -> ISP AS64503: 64504 64502 64500
```

The arrows show **announcements**. Packets travel the other way, from the ISP to the shop. The ISP hears two paths to the same prefix. The upper one has two networks, the lower one has three.

## Which path wins?
Simplified, a router compares in this order:

1. **Longest prefix.** This is not even part of the BGP comparison. The most specific route always wins when a packet is forwarded.
2. **Local preference.** The network's own policy, usually about money: a customer's route before a free peer, and a peer before a paid provider.
3. **Shortest AS path.**
4. Smaller rules, such as the nearest exit.

So BGP does not look for the fastest path. It has no idea of delay or load. This explains why a packet between two cities may take a long way round.

## Who pays whom?
| Relation | Meaning |
|---|---|
| Transit | You pay a bigger network to reach the whole internet |
| Peering | Two networks exchange traffic for their own customers, often for free |
| Internet exchange | A building or switch where many networks peer |

A company that wants to survive the failure of one provider connects to two of them and announces its own prefix through both. This is **multihoming**.

## What can go wrong
BGP was built on trust. In the basic protocol, a router believes what its neighbour says.

- **Hijack**: a network announces addresses that belong to someone else, by mistake or on purpose.
- **Route leak**: a network passes on routes that it should have kept to itself. Suddenly a small company stands in the path of large traffic.
- **Withdrawal**: a network stops announcing its own prefix. Its servers run, but nobody can find them.

Why is a hijack with a **more specific** prefix so strong? Suppose that you announce `198.18.0.0/22`, and someone else announces `198.18.1.0/24`:

```graph
node Provider 0.5 0 router
node You 0 1 server
node Network X 1 1 network
You -> Provider
Network X -> Provider
step You announce your block. The provider notes: these addresses are at your network. | You -> Provider: 198.18.0.0/22 | Provider: 198.18.0.0/22: you
step A customer of the provider opens your site at 198.18.1.10. The address is in your block, so the packet reaches you. | Provider -> You: to 198.18.1.10
step Network X announces a smaller piece of your block, by mistake or on purpose. | Network X -> Provider: 198.18.1.0/24
step The provider does not check it. Now it has two routes that fit 198.18.1.10. | Provider: 198.18.0.0/22: you, !198.18.1.0/24: X
step The longer prefix wins. The next packet for your site goes to network X, and your healthy server sees nothing. | Provider -> Network X: to 198.18.1.10
step Packets for 198.18.0.10 still reach you, because only the /22 fits. So a part of your addresses fails, not all. | Provider -> You: to 198.18.0.10
step Now with RPKI: you have signed which network may announce your block. The provider checks this and refuses the route of X. | Network X -x Provider: 198.18.1.0/24 | Provider: 198.18.0.0/22: you
step Only your route is left, and the packets reach you again. | Provider -> You: to 198.18.1.10
```

The two cases side by side:

| Destination | Matches | Who receives it? |
|---|---|---|
| 198.18.0.10 | /22 only | You |
| 198.18.1.10 | /22 and /24 | The other network |

The length of the path does not matter here. The `/24` wins everywhere it is accepted. Most networks refuse IPv4 prefixes longer than `/24`, so owners of a `/24` cannot answer with an even smaller piece.

**Defences:**

- **RPKI**: the owner signs a statement, "AS64500 may announce this prefix, up to this length". Routers drop announcements that do not fit. It checks the origin, not the whole path.
- **Prefix filters**: accept from a customer only the prefixes that belong to that customer.
- **Maximum prefix limit**: if a small neighbour suddenly sends thousands of routes, close the session.

## Where a developer meets BGP
**Anycast**: many places announce the same address, and routing chooses one. No packet says "anycast". Every router forwards to its own best path, so users of different networks reach different places. If a place withdraws its announcement, traffic moves to the next one without any DNS change. "Nearest" means nearest in BGP terms, not in milliseconds.

The risk of anycast is a long TCP connection. When routes change, the next packet arrives at another place, which does not know the connection and answers with RST. For one DNS query over UDP this does not matter. For TCP it works well in practice, because most connections are much shorter than the time between two route changes. Large providers also add a layer inside each place that finds the right server again.

Two more places:

- **Cloud**: a dedicated line or a VPN between an office and a VPC usually exchanges routes with BGP.
- **Incidents**: the site works from one provider and not from another. Tools such as RIPEstat or a public "looking glass" show how other networks see your prefix.

After a change, routers need time to agree on new paths. This **convergence** takes from seconds to some minutes on the internet. Some users can lose packets during that time.

```seq
Shop -> Provider A: withdraw 203.0.113.0/24
Provider A -> Other networks: this path is gone
note: Routers look for another path
Provider B -> Other networks: I still have a path
note: Traffic moves to provider B
```

> Follow-up: "Does HTTPS protect users in a hijack?" Mostly. The false server has no valid certificate, so the browser stops. But the service is still down for those users. And someone who receives all traffic for a domain's server may pass a certificate check that uses HTTP. That is one reason why certificate authorities now check from several places in the world.

```real
Where: A video service with its own address block and two internet providers. BGP announces the block to both. If a digger cuts the cable of one provider, traffic moves to the other without a DNS change.
Problem: Users in one country cannot open the service, while all servers are healthy and other countries are fine. A traceroute from there ends in a network that has nothing to do with the company. Another network is announcing its addresses.
Fix: Compare the origin AS of your prefix from several looking glasses. Call the providers and ask them to filter the wrong announcement. If your block is larger than a `/24`, announce more specific pieces yourself. Before the next time, publish RPKI records and set an alert for changes of origin.
Story: On 24 February 2008, Pakistan Telecom announced `208.65.153.0/24`, a part of YouTube's `/22`, and its provider passed the route on to the world. YouTube answered with two `/25` routes to win traffic back, and about two hours after the start the provider withdrew the false routes. | https://www.ripe.net/about-us/news/youtube-hijacking-a-ripe-ncc-ris-case-study/
```

@@lesson From home Wi-Fi to the server: where the path gets slow
"It is slow at my home, but the server is fine." Many support tickets start like this. To answer well, you must know what is between a sofa and a data centre.

```flow
Phone > Wi-Fi router > Access line > Provider network > Exchange > CDN or cloud
```

## Part 1: the Wi-Fi
Radio is shared, and walls make it weaker.

| Band | Strength | Weakness |
|---|---|---|
| 2.4 GHz | Longer range, better through walls | Slow, crowded, only 3 channels without overlap (1, 6, 11) |
| 5 GHz | Faster, many channels | Shorter range |
| 6 GHz | Fastest, little other traffic | Shortest range, needs newer devices |

A weak signal does not only make data slower. The device uses a lower speed, repeats frames, and takes more radio time, so **other devices** in the home become slower too.

## Part 2: the home router
The small box has several jobs: Wi-Fi access point, switch, DHCP server, DNS forwarder, NAT and firewall. That is why "restart the router" helps so often. It resets all of them.

Its queue is a hidden cause of trouble. Suppose that the router can hold 1 MB of waiting packets, and the upload speed is 10 Mbit/s. A phone starts to upload its photos and fills the queue:

- 1 MB is 8,000,000 bits.
- 8,000,000 / 10,000,000 = **0.8 seconds** of waiting for every new packet.

Time for one reply, if the line itself needs 30 ms:

```bars
Quiet line: 30 ms
During the upload: 830 ms
```

Why does a small voice packet suffer from a photo upload?

```graph
node Phone 0 0 smartphone
node Laptop 1 0 laptop
node Router queue 0.5 1 queue
node Internet 0.5 2 globe
Phone -> Router queue
Laptop -> Router queue
Router queue -> Internet
step The line is quiet. A voice packet from the laptop finds an empty queue and leaves at once. | Laptop -> Router queue: voice 1
step The phone starts its upload. Wi-Fi brings the photos faster than the upload line can take them away. | Phone -> Router queue: photos | Router queue: photo 1, photo 2, photo 3, photo 4
step The next voice packet must go to the end of the queue. | Laptop -> Router queue: voice 2 | Router queue: photo 1, photo 2, photo 3, photo 4, *voice 2
step The line sends one packet after the other. With 1 MB in front of it, the voice packet waits 0.8 seconds. | Router queue -> Internet: photo 1 | Router queue: photo 2, photo 3, photo 4, !voice 2
step Now with smart queue management: the router keeps a separate line for each connection, and they take turns. | Router queue: *voice 2, photo 2, photo 3, photo 4
step The voice packet leaves almost at once. The photos need a little longer, and nobody notices. | Router queue -> Internet: voice 2 | Router queue: photo 2, photo 3, photo 4
```

A long wait in a queue that is too large is called **bufferbloat**. The speed test still shows 10 Mbit/s, but a video call is not usable. The fix is a router with smart queue management (names such as SQM, FQ-CoDel or CAKE), or a limit for the upload.

## Part 3: the provider
The access line can be fibre, cable, a phone line or mobile. Its own delay is often a few milliseconds on fibre, and tens of milliseconds on mobile.

Many providers do not have enough IPv4 addresses, so they place customers behind a second NAT. This is **carrier grade NAT** (CGNAT):

```graph
node Phone 0 0 user
node Home router 1 0
node Provider NAT 1 1
node Server 0 1
Phone -> Home router: 192.168.1.20
Home router -> Provider NAT: 100.64.7.9
Provider NAT -> Server: 203.0.113.50
```

The labels show the source address on each link. How do you notice it? The router's internet address is between `100.64.0.0` and `100.127.255.255`, or it differs from what a "what is my IP" page shows. The results: port forwarding at home does not work, and hundreds of families can share one public address.

## Part 4: to the server
The provider hands the traffic to a CDN or cloud network, often at an **exchange**, a place where many networks meet, in the next big city. Large sites answer from there. Your own server may be on another continent, and then distance decides.

## Find the slow part
Compare two pings at the same moment, and repeat them with a cable:

| Ping to the router | Ping to `1.1.1.1` | Look at |
|---|---|---|
| 2 ms | 12 ms | Home and line are fine, check the site |
| 80 ms, changing | 95 ms | Wi-Fi |
| 2 ms | 400 ms during an upload | Queue in the router |
| 2 ms | 150 ms at any time | Provider, or a VPN |

The router is the first hop, so its ping shows only the Wi-Fi. This is one short test with a clear answer.

## Two special cases
- **Captive portal**: hotel Wi-Fi shows a login page. Your phone asks a known HTTP address and expects a fixed answer. If it gets something else, it opens the login page. An HTTPS request would only show an error, because the portal has no certificate for that site.
- **From Wi-Fi to mobile**: when you leave the house, your address changes. TCP connections are tied to the old address, so they break. QUIC (HTTP/3) names a connection with an ID, so it can continue. Your app should still be able to reconnect and to repeat a request safely.

> What can a developer do? Send less, need fewer round trips, use a CDN, support resuming an upload, and show a clear state when the network is gone. You cannot repair a user's Wi-Fi, but you can design for it.

```real
Where: A teacher gives online lessons from a small flat. The laptop is on Wi-Fi, a child streams cartoons, and a phone saves its photos to the cloud. All of them share one radio channel and one router.
Problem: Each day at five, the students say "you are frozen", but a speed test shows a good result. The phone comes home at that time and starts its photo upload. The upload fills the queue of the router, and the packets of the call wait behind it.
Fix: Ping the router and a public address during the lesson. The router answers fast and the public address slowly, so the queue is the cause. Limit or move the upload, turn on smart queue management, and use a cable for the laptop.
Problem: A user cannot reach the camera at home from outside, although port forwarding is set up exactly as the manual says. The connection always times out, and the router shows no attempt in its log.
Fix: Compare the router's internet address with the address that a website sees. If they differ, the provider uses CGNAT. Ask for a public address, use IPv6, or use a product that opens an outgoing connection to a relay server.
```

@@lesson Troubleshooting lab: read these captures
Interviewers sometimes show a few lines of `tcpdump` and ask, "What do you see?" You need only six flags:

| In tcpdump | Meaning |
|---|---|
| `[S]` | SYN: I want to connect |
| `[S.]` | SYN and ACK: accepted |
| `[.]` | Only an ACK |
| `[P.]` | Data |
| `[F.]` | I have finished |
| `[R]` or `[R.]` | Reset: go away |

The dot always means ACK. All captures below are shortened examples. The client is `10.0.1.5`, the server is `10.0.2.9`.

One line has these parts, from left to right: the time, the sender (address and port), `>`, the receiver, the flags, and then the numbers. `seq` counts the bytes that are sent, `ack` is the next byte that is expected, and `length` is the amount of data.

## Capture 1
```
10:00:00.000 10.0.1.5.51000 > 10.0.2.9.5432: Flags [S], seq 700
10:00:00.001 10.0.2.9.5432 > 10.0.1.5.51000: Flags [S.], seq 900, ack 701
10:00:00.001 10.0.1.5.51000 > 10.0.2.9.5432: Flags [.], ack 1
10:00:00.002 10.0.1.5.51000 > 10.0.2.9.5432: Flags [P.], seq 1:9, length 8
10:00:00.003 10.0.2.9.5432 > 10.0.1.5.51000: Flags [P.], seq 1:2, length 1
```

Healthy. The handshake takes 1 ms, then data flows both ways. After the handshake, tcpdump counts from the start of each direction, so `ack 1` in the third line means 901. If the application still reports an error, look at the login, the database name or TLS. The network has done its job.

## Capture 2
```
10:00:00.000 10.0.1.5.51002 > 10.0.2.9.5433: Flags [S], seq 100
10:00:00.001 10.0.2.9.5433 > 10.0.1.5.51002: Flags [R.], seq 0, ack 101
```

A reset after 1 ms: "connection refused". The host is alive. Nothing listens on **5433**. The service uses 5432, so this is a typing error in the configuration.

## Capture 3, taken on the client
```
10:00:00.000 10.0.1.5.51004 > 10.0.2.9.5432: Flags [S], seq 300
10:00:01.010 10.0.1.5.51004 > 10.0.2.9.5432: Flags [S], seq 300
10:00:02.030 10.0.1.5.51004 > 10.0.2.9.5432: Flags [S], seq 300
```

The same SYN with the same `seq`, again and again. No answer comes back. The exact pauses depend on the system: Linux since version 6.5 first repeats about every second, and older versions double the pause each time.

**One capture cannot tell you where the packet is lost.** Take a second one on the server:

| On the server you see | Conclusion |
|---|---|
| Nothing | Lost on the way there: route, firewall, wrong address |
| `[S]` arrives, no reply | Dropped by the server's own firewall, or a full accept queue |
| `[S]` arrives, `[S.]` leaves | The **reply** is lost: return route or a stateful firewall |

`tcpdump` sees an incoming packet **before** the local firewall does. So a packet in the capture is not yet a packet that the application received.

## Capture 4, taken on the server
```
10:00:00.100 10.0.2.9.443 > 10.0.1.5.51006: Flags [.], seq 1:1461, length 1460
10:00:00.350 10.0.2.9.443 > 10.0.1.5.51006: Flags [.], seq 1:1461, length 1460
10:00:00.850 10.0.2.9.443 > 10.0.1.5.51006: Flags [.], seq 1:1461, length 1460
10:00:01.850 10.0.2.9.443 > 10.0.1.5.51006: Flags [.], seq 1:1461, length 1460
```

The handshake was fine, but the first **full size** segment is sent four times without an ACK. 1460 bytes of data plus 40 of headers are exactly 1500. Think of an MTU problem, for example a tunnel on the path.

## No capture: use curl
```bash
curl -s -o /dev/null https://api.example.com/orders -w \
'dns %{time_namelookup}  tcp %{time_connect}  tls %{time_appconnect}  first %{time_starttransfer}\n'
```

```
dns 0.004  tcp 0.024  tls 0.046  first 1.350
```

The numbers count from the start, so subtract them:

```bars
DNS: 4 ms
TCP connect: 20 ms
TLS: 22 ms
Waiting for the server: 1304 ms
```

One round trip is about 20 ms, so the network explains only a small part of the 1.3 seconds. The application is slow. Go to its logs and database, not to the network team.

## Decide from what you see
```tree
SYN is sent
  RST comes back | port closed, or a REJECT rule
  Nothing comes back | capture on the other side too
  SYN-ACK comes back
    Large segments are repeated | MTU
    Some segments are repeated | packet loss
    ACK at once, data late | slow application
    RST in the middle | crash, or an idle timeout
```

## Try it yourself
Use a Linux VM or WSL2, not a shared server. Open three terminals:

```bash
sudo tcpdump -ni lo port 8080                    # terminal 1: watch
nc -l 8080                                       # terminal 2: a tiny server (some versions: nc -l -p 8080)
nc -vz 127.0.0.1 8080                            # terminal 3: connect
```

1. Connect once with the server running, and once without it. Compare `[S.]` with `[R.]`.
2. Block the port: `sudo iptables -I INPUT -p tcp --dport 8080 -j DROP`. Connect again and count the repeated SYNs.
3. Remove the rule: `sudo iptables -D INPUT -p tcp --dport 8080 -j DROP`.

> In an interview, say three things about a capture: where it was taken, which direction is missing, and what you would capture next. That is more useful than knowing every flag.

```real
Where: A bank's back office app that talks to a partner over a site-to-site VPN. Two companies, two firewalls and two teams are involved, and each team says that its own side is correct.
Problem: The file transfer stops with "timed out" every night. The first company sees its SYN leave. The partner says that nothing is wrong, because its server is up and answers local tests. Emails go back and forth for a week.
Fix: Agree on a time and capture on both sides during one attempt, with a filter on the two addresses. The partner's file shows the SYN arriving and the SYN-ACK leaving through the wrong gateway. One return route solves it, and the two files prove it.
```


@@lesson From the wire to the socket: queues, offloads and where packets get lost
The network rarely says "I lost your packet". Somewhere a queue was full, and a counter went up by one. If you know the queues in their order, you can find the guilty one in a few minutes. How the last step wakes your thread is in the concurrency topic, "I/O models: from the network card to your code, and epoll inside". Here we look at what can be lost, and at the tricks of the network card.

## All stations of an incoming packet
Some names in this list are new. A **softirq** is kernel work that is done soon after an interrupt, the signal of the card. **NAPI** is the method of taking many packets for one interrupt, and **GRO** joins packets of the same connection. **Netfilter** is the part of the kernel that runs the firewall rules and NAT. Its memory of connections is **conntrack**.

```layers
1. Network card (NIC) | checks the frame, chooses one of its receive queues
2. Ring buffer | list of free memory slots, often 256 to 4,096 for each queue
3. Softirq, NAPI and GRO | takes packets in groups and joins neighbours
4. Traffic taps | tcpdump gets its copy here
5. Netfilter: PREROUTING | conntrack, port mapping
6. Routing decision | for me, or forward?
7. Netfilter: INPUT | firewall rules
8. TCP or UDP | find the socket
9. Socket receive buffer | waits for read()
```

And the counter for each place:

| Lost at | Why | Where you see it |
|---|---|---|
| 1 | Bad cable or optics, checksum wrong | `ip -s link` (errors), `ethtool -S eth0` |
| 2 | The CPU did not empty the ring in time | `ethtool -S eth0`, names with `drop` or `no_buf` |
| 3 | One core has too much network work | `/proc/net/softnet_stat`, columns 2 (dropped) and 3 (time was up) |
| 5 | Connection table is full | Kernel log: `nf_conntrack: table full, dropping packet` |
| 6 | No route, or wrong direction (`rp_filter`) | `nstat -az IpExtInNoRoutes TcpExtIPReversePathFilter` |
| 7 | A rule drops it | Rule counters: `iptables -nvL`, `nft list ruleset` |
| 8 | No socket on this port | RST or ICMP goes back, `nstat -az UdpNoPorts` |
| 9 | The program reads too slowly | UDP: `UdpRcvbufErrors`. TCP: no loss, the window goes to zero |

On an outgoing packet the main queue is the **qdisc**, which waits in front of the card. Look at `dropped` and `backlog` in `tc -s qdisc show dev eth0`.

> Where tcpdump listens explains two riddles. It sees an incoming packet **before** your firewall drops it. So "the SYN is in the capture" does not mean that the program got it. And an outgoing packet that your own firewall drops never appears in the capture.

## Losing packets on purpose
UDP shows station 9 best, because nothing slows the sender. I sent 1,000 datagrams of 100 bytes to a socket on my machine that did not read:

```text
UdpRcvbufErrors   762
State   Recv-Q  Send-Q  Local Address:Port
UNCONN  213248  0       127.0.0.1:9000        skmem:(r213248,rb212992,...,d762)
```

Only 238 stayed. The buffer has 212,992 bytes, so 2,129 datagrams of 100 bytes should fit. But the kernel counts the memory that a packet **really** uses, about 900 bytes here with its management data. Small packets fill a buffer about nine times faster than you expect.

`d762` in the `ss -uamn` output is the drop counter of this one socket. The sender got no error at all. For logs and metrics over UDP, this number is the difference between "we sent it" and "it arrived".

## One queue is one core
A single core handles a limited number of packets per second. A modern card therefore has several queues, and each one interrupts another core. **RSS** (receive side scaling) calculates a hash from addresses and ports and uses it to choose the queue.

```graph
node Network card 1 0 ethernet-port
node Queue 0 core 0 0 1 cpu
node Queue 1 core 1 1 1 cpu
node Queue 2 core 2 2 1 cpu
Network card -> Queue 0 core 0
Network card -> Queue 1 core 1
Network card -> Queue 2 core 2
step Four connections arrive. The hash of addresses and ports gives each one a queue, so three cores share the work. | Network card -> Queue 0 core 0: A, D | Network card -> Queue 1 core 1: B | Network card -> Queue 2 core 2: C | Queue 0 core 0: flow A, flow D | Queue 1 core 1: flow B | Queue 2 core 2: flow C
step The next packet of B has the same addresses and ports, so the same hash. It goes to the same core and stays in order. | Network card -> Queue 1 core 1: B
step Now the four flows come through one VPN tunnel. The card sees only the outer addresses, and they are all the same. | Network card: !one tunnel | Queue 0 core 0: - | Queue 1 core 1: - | Queue 2 core 2: -
step One hash means one queue. All packets go to core 0, and the other cores have nothing to do. | Network card -> Queue 0 core 0: A, B, C, D | Queue 0 core 0: !flow A, !flow B, !flow C, !flow D
step More packets come than core 0 can take. Its queue overflows and packets are lost, although the average CPU load is low. | !Queue 0 core 0 | Network card -x Queue 0 core 0: extra packets | Queue 1 core 1: ~idle | Queue 2 core 2: ~idle
```

The hash keeps all packets of **one connection** in one queue, so their order is not mixed. This has a price: one very big flow uses one core only. A tunnel (VPN, VXLAN without port variation) can look like one single flow to the card. Then core 0 is at 100% in `%soft` of `mpstat -P ALL 1`, the others are idle, and packets are lost although "the CPU is at 12%".

If the card has only one queue, Linux can do the same in software (**RPS**). It is configured per queue in `/sys/class/net/eth0/queues/`.

## Offloads: fewer, larger packets
A 10 Gbit/s link with 1,500-byte packets carries more than 800,000 packets per second. The cost for the kernel is mostly **per packet**, not per byte. So both sides cheat a little:

| Name | Direction | What it does |
|---|---|---|
| TSO, GSO | Out | TCP hands over up to 64 KB as one packet. The card (TSO) or the last kernel step (GSO) cuts it |
| GRO | In | Joins neighbouring packets of one flow before TCP sees them |
| Checksum offload | Both | The card calculates or checks the checksum |

```cells
Kernel, one step: 64 KB block
On the wire: p1, p2, p3, p4, p5, p6, p7, ..., p45
Kernel at the receiver, one or two steps: 64 KB block
```

That explains two strange things in captures. A capture on the sender shows packets of 20,000 bytes, although the MTU is 1,500. And outgoing packets have `cksum incorrect`, because the card fills in the checksum after tcpdump has seen the packet. Both are normal. To see the real packets, capture on another machine.

The trade-off: joining needs packets that arrive close together. For many small messages offloads help little, and the limit is packets per second.

## Interrupts: speed against delay
A card can wait some microseconds before it interrupts, so that several packets share one interrupt (`ethtool -c eth0`, interrupt coalescing). Longer waiting saves CPU and adds delay. Databases and trading systems choose short values. File servers choose long ones.

## In the cloud there is a limit above all of this
The instance type has a maximum for bandwidth, packets per second and tracked connections. The hypervisor drops or delays what goes above it, and your kernel does not notice. On AWS you see it here:

```bash
ethtool -S eth0 | grep allowance
```

```text
bw_in_allowance_exceeded: 0
bw_out_allowance_exceeded: 0
pps_allowance_exceeded: 0
conntrack_allowance_exceeded: 0
linklocal_allowance_exceeded: 0
```

If one of them grows, the machine is too small for this traffic, although CPU and memory look fine. `linklocal` counts traffic to services such as the DNS resolver of the VPC and the metadata service.

## A method for "packets are missing"
1. Choose one counter for each station and write them down.
2. Wait 10 seconds during the problem, and read them again. Only **changes** matter.
3. Start at the station that grew. No station grew? Then the loss is outside this machine.
4. Capture on both ends at the same time, and compare one flow.

```bash
nstat -n; sleep 10; nstat          # everything in TCP, UDP and IP that changed
ip -s link show eth0
tc -s qdisc show dev eth0
```

```real
Where: A company collects metrics from 2,000 servers. Each sends small UDP packets to one collector, always at the start of the minute.
Problem: Graphs have holes, always at second 0. CPU of the collector is at 15% on average, the network team sees no errors, and the senders report success.
Fix: `UdpRcvbufErrors` jumps each minute. Raise `net.core.rmem_max` and ask for a larger `SO_RCVBUF`, so that a burst fits. Better, let the senders add a random delay of some seconds.
Problem: After growth to 6,000 servers the holes come back, and the socket counter stays at zero. In `softnet_stat` the second column grows for one core. All traffic comes through one VPN tunnel, so the card puts it into one queue.
Fix: Turn on RPS, so that inner work is spread, or end the tunnel on another machine. Then send over TCP in batches, where a slow collector slows the senders in place of losing data.
Story: Cloudflare tried to receive one million small UDP packets per second. The simple program reached only 197,000 to 350,000, because one queue and one core did all the work. With several receive queues and `SO_REUSEPORT` sockets it passed one million. | https://blog.cloudflare.com/how-to-receive-a-million-packets/
```


@@lesson Connection tracking and NAT: the table that everything depends on
NAT and stateful firewalls need a memory. For each connection they keep one row in a table. In Linux this is **conntrack**. Home routers, Kubernetes nodes, cloud NAT gateways and security groups all work with such a table. It has a size, each row has a timer, and most "mysterious" network faults come from one of these two.

## One row
A laptop `10.0.1.5` opens `203.0.113.10:443` through a router with the public address `198.51.100.7`:

```text
tcp  6  431999 ESTABLISHED
     src=10.0.1.5     dst=203.0.113.10  sport=51612 dport=443
     src=203.0.113.10 dst=198.51.100.7  sport=443   dport=51612   [ASSURED]
```

| Part | Meaning |
|---|---|
| `431999` | Seconds until this row is deleted, if no packet comes |
| `ESTABLISHED` | The state that the tracker has seen |
| First line of addresses | Packets in the original direction |
| Second line | How replies will look. Here the NAT is visible: replies go to `198.51.100.7` |
| `[ASSURED]` | Traffic was seen in both directions. Such rows are not thrown away early |

The row is stored under **two** keys, one for each direction, so that a packet from either side finds it with one lookup in a hash table.

## Hit, miss and expiry
```seq
Laptop -> Router: SYN 10.0.1.5:51612 to 203.0.113.10:443
note: Miss. Check the rules, choose a public port, create the row
Router -> Server: SYN from 198.51.100.7:51612
Server --> Router: SYN-ACK to 198.51.100.7:51612
note: Hit by the second key. Write the old address back
Router --> Laptop: SYN-ACK to 10.0.1.5:51612
```

- **Hit**: the rules are not checked again. The addresses are rewritten as the row says. This is why "stateful" is fast, and why a rule change does not end existing connections.
- **Miss with a SYN** (or a first UDP packet): the rules decide. If allowed, a new row is created.
- **Miss with another packet**: the tracker sees the middle of an unknown connection. Linux accepts it by default and creates a row (`nf_conntrack_tcp_loose`). Many firewalls and cloud NAT gateways drop it, or answer with a RST.
- **Expiry**: no packet for the time of this state, and the row is gone.

**The port choice.** Two laptops can use the same source port to the same server. Then the replies would look the same, so the router gives the second one another public port. The row remembers the difference.

## How long does a row live?
Linux defaults from the kernel documentation:

```bars
log
TCP established: 432,000 s
TCP time wait: 120 s
TCP SYN sent: 120 s
UDP, both directions seen often: 120 s
UDP, one question and answer: 30 s
ICMP: 30 s
```

An idle TCP connection stays for **5 days** in Linux. Other devices are much less patient:

| Device | Idle TCP limit |
|---|---|
| Linux conntrack | 5 days |
| AWS NAT gateway | 350 s, then a RST for a late packet |
| AWS security group tracking | 5 days on most instances, **350 s** on Nitro v6 |
| Home routers | Often some minutes to some hours |

The shortest one on the path decides. Neither end is told when a row disappears. The next packet meets a miss, and the connection hangs or is reset. TCP keepalive after less than 350 seconds keeps the row alive. The kernel default of 2 hours is far too late.

A program behind an AWS NAT gateway reads some data, calculates for 10 minutes, and then wants to write:

```graph
node Program 0 0 server
node Database 1 0 store
node NAT gateway 0.5 1 router
Program -> NAT gateway
NAT gateway -> Database
start Program: connected
start Database: connected
start NAT gateway: row: 350 s left
step The program sends a query. Each packet that passes sets the timer of the row back to 350 seconds. | Program -> NAT gateway: query 1
step The gateway finds the row and passes the query on. | NAT gateway -> Database: query 1
step Now the program calculates for 10 minutes. No packet passes, so the timer runs down. | NAT gateway: !row: 0 s left
step The gateway deletes the row and tells nobody. Both ends still believe that they are connected. | NAT gateway: -
step The program sends its next query, but the gateway has no row for it. | Program -> NAT gateway: query 2 | NAT gateway: !no row
step The gateway answers with a RST. The program reports "connection reset", although the database is healthy. | NAT gateway -> Program: RST | Program: !connection reset
step The fix: a new connection with keepalive. A small probe passes every 60 seconds and sets the timer back each time. | Program: connected | NAT gateway: *row: 350 s left | Program -> NAT gateway: keepalive
step After 10 minutes the row is still there, so the query reaches the database. | NAT gateway -> Database: query 2
```

## When the table is full
The maximum is `nf_conntrack_max`. By default Linux makes it as large as the number of hash buckets, at most 262,144 on a big machine. Then:

```text
nf_conntrack: nf_conntrack: table full, dropping packet
```

Existing connections continue. **New** ones lose their first packet, so clients see connect timeouts. CPU is low and the program looks healthy. A health check over a warm connection stays green.

How fast does it fill? Every short connection leaves a row for 120 seconds in TIME_WAIT:

**rows = new connections per second x lifetime**

With 2,000 new connections per second, 2,000 x 120 = 240,000 rows. The default table is almost full, although only a few hundred connections are open at any moment. A DNS query over UDP costs a row for 30 seconds too: 5,000 queries per second are 150,000 rows.

```bash
sysctl net.netfilter.nf_conntrack_count net.netfilter.nf_conntrack_max
conntrack -S                          # insert_failed, drop, early_drop for each CPU
conntrack -L | awk '{print $4}' | sort | uniq -c     # which TCP states?
```

Raise an alert at 80%. Then repair in this order: reuse connections, shorten the time for TIME_WAIT rows, raise the maximum (a row needs some hundred bytes, so a million rows need a few hundred MB), and exclude traffic that needs no tracking (`NOTRACK`), for example on a pure load balancer.

## The other limit: ports to one destination
NAT also runs out of **ports**. A public address has about 64,000. One port can serve many destinations at the same time, but for the **same** destination address and port, each connection needs its own.

| Gateway | Limit for one public address |
|---|---|
| AWS NAT gateway | 55,000 connections to each unique destination |
| Google Cloud NAT | 64,512 ports for each protocol, shared by the VMs. With static allocation a VM gets only **64** by default |
| Azure load balancer, outbound | 64,000 ports, shared by the backends in advance. In a pool of up to 50 machines each gets 1,024 |

Look at the last two. The gateway as a whole is almost empty, but **one** machine has used its share, and only this machine sees timeouts. Many services behind the same gateway that call one payment API meet the first limit in the same way.

On AWS the metric is `ErrorPortAllocation`. The best repair is a connection pool with keep-alive. More public addresses multiply the limit. A private endpoint avoids NAT completely.

## NAT types, and why calls fail
For peer-to-peer connections it matters how the router chooses the public port:

- **Endpoint-independent mapping**: one inner port gets one outer port for **all** destinations. A second user can send to it. Video calls work directly.
- **Endpoint-dependent** ("symmetric") mapping: each destination gets a new outer port. The port that a STUN server saw is useless for the other user, so the call needs a relay (TURN).

RFC 4787 asks for the first kind. Many company firewalls and cloud NAT gateways use the second.

## Stateful rules in the cloud
A security group tracks connections, and the number of tracked connections has a limit for each instance size. AWS counts drops in `conntrack_allowance_exceeded`. Not every flow needs a row: if a rule allows a port from everywhere (`0.0.0.0/0`) and the answers are also allowed to everywhere, the flow is not tracked, and it does not count. That is one reason why public web servers rarely reach this limit and internal proxies do.

> Follow-up: *I removed a rule from the security group, but the user is still connected. Why?* The tracked connection has its row and continues until it ends or is idle too long. For an untracked flow the change works at once.

```real
Where: A Kubernetes node runs a small service that calls a tax API for each order, with a new HTTPS connection each time.
Problem: On the day of a sale, connects to **everything** time out on this node, also for other pods. Restarting the service helps for one minute.
Fix: `nf_conntrack_count` equals `nf_conntrack_max`. The rows are nearly all in TIME_WAIT and have the tax API as destination. Use one client with keep-alive. Then raise the maximum as a reserve, and add the ratio of both values to the dashboard.
Problem: A nightly import holds a database connection open while it calculates for 10 minutes. After a move behind a NAT gateway it fails every night with "connection reset".
Fix: The gateway forgets an idle connection after 350 seconds. Turn on TCP keepalive with 60 to 240 seconds in the database driver.
Story: Cloudflare showed the effect in a small test in 2020. With a table that was too small, three of ten valid SYN packets disappeared, and no firewall rule had dropped them. The normal limit on the test machine was 262,144 entries. | https://blog.cloudflare.com/conntrack-tales-one-thousand-and-one-flows/
```


@@lesson VXLAN and overlay networks: a frame inside a packet
A cloud gives every customer a private network, and two customers may both use `10.0.0.5`. The machines are connected by one shared physical network that knows nothing about these addresses. The solution is an **overlay**: the customer's frame travels as **data** inside a packet between two hosts. VXLAN is the best-known format. Kubernetes networks such as Flannel and Calico can use it too. How containers connect to the host before that step is in "Container networking: veth, bridge, NAT and overlay, built by hand".

I built the example below on Linux 6.6 and recorded the real packets. Two network namespaces played the hosts. A namespace is a separate network inside one kernel, with its own addresses and routes.

| Word | Meaning |
|---|---|
| Underlay | The physical network. It sees only the hosts |
| Overlay | The virtual network of the customer |
| VTEP | The endpoint that packs and unpacks, usually the host's kernel |
| VNI | Network number with 24 bits, so about 16 million networks |

## The packet, header by header
A ping from `10.1.0.1` to `10.1.0.2` in network 42. The hosts are `192.168.50.1` and `192.168.50.2`:

```fields
Outer Ethernet 14:14, Outer IP 20:20, UDP 8:9, VXLAN 8:9, Inner Ethernet 14:14, Inner IP 20:20, Data:20
```

```text
outer IP   192.168.50.1 -> 192.168.50.2
UDP        source port 37183, destination port 4789
VXLAN      08 00 00 00   00 00 2a 00       08 = "VNI is valid", 00002a = 42
inner      MAC 02:00:00:00:00:01 -> 02:00:00:00:00:02
inner IP   10.1.0.1 -> 10.1.0.2
```

The receiver looks at the VNI first. It says to which virtual network the frame belongs. The same inner addresses in network 43 are a different world. Port 4789 is the official port. If you give no port, Linux uses the older 8472, and so does Flannel on Linux. So check which one your cluster uses before you write a firewall rule.

**Why UDP, and why a strange source port?** Routers in a data centre have several equal paths and choose one by a hash of addresses and ports. If all traffic between two hosts had the same ports, it would use one path and one receive queue. So the VTEP calculates the source port from a hash of the **inner** addresses and ports. Each inner connection gets its own path, and its packets stay in order.

## The forwarding table: hit and miss
The switch in "Inside a switch: MAC tables, VLANs, loops and topologies" had a table "MAC to port". A VTEP has a table "MAC to **host**":

```text
$ bridge fdb show dev vx42
00:00:00:00:00:00 dst 192.168.50.2 self permanent
02:00:00:00:00:02 dst 192.168.50.2 self
```

```seq
VM 1 -> Host A: frame for 02:..:02
note: Miss: unknown MAC. Use the 00:00.. entries: send to all listed hosts
Host A -> Host B: VXLAN, VNI 42
note: Host B learns: 02:..:01 is behind host A
Host B -> VM 2: inner frame
VM 2 -> Host B: answer
Host B -> Host A: VXLAN, only to host A (hit)
note: Host A learns: 02:..:02 is behind host B
```

| Case | What happens |
|---|---|
| Hit | One packet to one host |
| Miss, default entries exist | One copy to **every** host in the list. With 500 hosts one frame becomes 499 packets |
| Miss, no default entry | The frame is dropped silently. In my test: 100% loss, and no error message |
| Entry is old, because the VM moved | Traffic goes to the wrong host until the entry is learned again or expires |

Learning by flooding is fine for a laboratory. Large systems do not learn, they **know**. A control plane (the cloud's controller, or BGP with EVPN, or an agent on each Kubernetes node) writes the entries before the first packet. Then a miss is an error and not a normal case.

The same is true for a cloud VPC. When your VM asks by ARP for a neighbour, no broadcast reaches the other machines. The host answers from its mapping table "private address to host". For this reason tricks based on gratuitous ARP, such as moving a virtual IP between two machines, do **not** work in most clouds. You move the address with an API call or use a load balancer.

## The MTU trap, with numbers
The extra headers need space: 20 (IP) + 8 (UDP) + 8 (VXLAN) + 14 (inner Ethernet) = **50 bytes**. So with an underlay of 1,500 bytes the inner MTU must be 1,450. Linux sets this by itself:

```text
$ ip link show vx42
vx42: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1450 ...

$ ping -M do -s 1422 10.1.0.2      1422 + 8 + 20 = 1450   works
$ ping -M do -s 1423 10.1.0.2      ping: local error: message too long, mtu=1450
```

| Overlay | Extra bytes | Inner MTU on 1,500 |
|---|---|---|
| VXLAN over IPv4 | 50 | 1,450 |
| VXLAN over IPv6 | 70 | 1,430 |
| WireGuard | 60 on IPv4, 80 on IPv6 | 1,420 (the usual default, fits both) |
| VXLAN inside a VPN | Both | Calculate it. Defaults do not know about each other |

The last row causes the typical incident. A cluster works in the data centre. Then one node is connected by a VPN. Small requests work, and large answers hang. RFC 7348 says that a VTEP must not fragment, and the receiver may throw fragments away. So the packet that is too large just disappears.

Test for it with the largest inner packet between two pods on **different** nodes, and also on the same node. If only the first fails, suspect the overlay. Clouds with a larger underlay MTU (up to 9,001 bytes on AWS, up to 8,896 on Google Cloud) avoid the problem.

## What an overlay costs
- **Bytes**: 50 of each 1,500 are 3.3%. For small packets it is much more: 50 bytes on top of a 100-byte packet are 50%.
- **CPU**: one more lookup and one more header for each packet. Modern cards can do the offloads for the inner packet too.
- **Debugging**: `tcpdump -i eth0` shows only UDP between hosts. Capture inside the overlay with `tcpdump -i vx42`, or read the outer packets with `tcpdump -i eth0 -n udp port 4789`.
- **Security**: VXLAN has **no** encryption and no check of the sender. Whoever can send UDP to port 4789 of a host can put frames into the virtual network. Allow this port only between the hosts.

Without an overlay, the network itself can learn where each pod range is, by routes or by addresses from the VPC. This gives a full MTU and simple captures, but it needs a network that you control and enough addresses.

```real
Where: A team moves half of its Kubernetes nodes to a second building. Both buildings are connected by an IPsec tunnel. The cluster uses VXLAN with its standard MTU of 1,450.
Problem: Health checks are green, but pages with more than about 1,300 bytes hang when web pod and API pod are in different buildings. Restarting pods "helps", because sometimes both land in the same building.
Fix: Send pings with `-M do` and growing size between pods. The largest working size shows the real path. Set the MTU of the cluster network to a value that fits VXLAN **and** the tunnel, for example 1,350, and create the pods again, since they keep the MTU from their start.
Problem: After a change of the firewall, new nodes join the cluster and look ready, but no pod on them can reach other nodes.
Fix: The API port is open and UDP 4789 is not. Check with a capture on both hosts: packets leave one and do not arrive at the other. Add a test between pods on every pair of nodes to the monitoring.
```

@@quiz
? A packet crosses three routers with no NAT. What changes at each hop?
- The destination IP address
+ The source and destination MAC addresses
- The TCP port numbers
- The TCP sequence number
! Each hop uses a new link-layer frame with new MAC addresses. The IP addresses stay the same end to end without NAT.
? How many total addresses are in a /26 network?
- 26
- 128
+ 64
- 32
! 2^(32-26) = 2^6 = 64.
? curl reports "connection refused" immediately. What is the most likely cause?
- A firewall is silently dropping packets
- DNS returned no records
+ Nothing is listening on that port
- The TLS certificate has expired
! Refused means a RST came back, so the host was reachable but the port is closed. Silent drops cause timeouts.
? Which route is used for 10.0.5.9 if the table has 0.0.0.0/0, 10.0.0.0/16 and 10.0.5.0/24?
- 0.0.0.0/0
- 10.0.0.0/16
+ 10.0.5.0/24
- Traffic is split across all three
! Routers use the longest matching prefix, and /24 is the most specific match.
? Your gRPC traffic all lands on one backend behind an L4 load balancer. Why?
- gRPC uses UDP, which cannot be balanced
+ HTTP/2 reuses one long connection, and L4 balances per connection
- L4 balancers support only one backend
- gRPC disables health checks
! L4 chooses a backend once per connection. Use an L7 or client-side balancer to spread individual requests.
? Which address range is private?
- 172.32.0.0/16
- 11.0.0.0/8
+ 172.20.0.0/16
- 192.169.0.0/16
! 172.16.0.0/12 covers 172.16.x.x to 172.31.x.x, so 172.20.0.0/16 is inside it.
? A container app works with curl inside the container but not from outside. What should you check first?
+ Whether it binds to 127.0.0.1 instead of 0.0.0.0
- Whether BGP has converged
- Whether the MTU is 1500
- Whether the CDN cache is stale
! Listening on loopback accepts only connections from inside the same network namespace.
? Which status code means a proxy waited too long for the upstream?
- 500
- 502
- 503
+ 504
! 504 is Gateway Timeout. 502 means an invalid response from upstream, and 503 means unavailable.
? Why should a liveness probe not check the database?
- Databases cannot answer HTTP
+ A database problem would restart healthy app instances
- It would make DNS slower
- Liveness probes can only run once
! Restarting the app cannot fix the database, and mass restarts make the outage worse. Use readiness for that signal.
? Small responses work over a VPN but large ones hang. What is a likely cause?
- An expired DNS TTL
- Too many file descriptors
+ An MTU mismatch dropping full-size packets
- Round robin balancing
! The tunnel adds headers, so full-size packets no longer fit. If path MTU discovery is blocked, they vanish.
? What is the network address of 192.168.5.100/28?
- 192.168.5.0
- 192.168.5.64
+ 192.168.5.96
- 192.168.5.100
! The block size for /28 is 16. The largest multiple of 16 not above 100 is 96. The broadcast address is 192.168.5.111.
? A subnet must hold 500 hosts. What is the smallest suitable prefix?
- /22
+ /23
- /24
- /25
! A /23 has 2^9 - 2 = 510 usable addresses. A /24 has only 254, and a /22 wastes space.
? What is the broadcast address of 172.16.45.9/21?
- 172.16.45.255
+ 172.16.47.255
- 172.16.48.255
- 172.16.255.255
! A /21 has a block size of 8 in the third octet. 45 falls in the block 40 to 47, so the last address is 172.16.47.255.
? Why does a DHCP client broadcast its REQUEST even after it has received an offer?
- The server cannot read unicast packets
- UDP supports only broadcast messages
+ Other servers must learn that their offers were not chosen
- The router needs it to update its routing table
! Several servers may have offered an address. The broadcast tells all of them which offer was accepted.
? An office laptop shows the address 169.254.12.7. What most likely happened?
- It joined a VPN with split tunnelling
- The DNS server returned the wrong record
- NAT ran out of free ports
+ It got no answer from a DHCP server
! 169.254.0.0/16 is the link-local range that many systems choose for themselves when DHCP does not answer.
? A switch receives a unicast frame for a MAC address it does not know. What does it do?
+ Sends it out of all other ports in the VLAN
- Drops it and reports an ICMP error to the sender
- Sends an ARP request to find the right port
- Forwards it to the default gateway only
! This is unknown unicast flooding. The switch learns the location when the destination device replies.
? In a traceroute, hop 4 shows * * * but hops 5 to 8 answer normally. What does this suggest?
- The link after hop 4 is broken
- The destination server is down
+ Router 4 forwards traffic but does not send ICMP replies
- DNS cannot resolve the name of the destination
! Later hops could not answer if hop 4 were dropping the traffic. It simply does not reply to the probes.
? Which port does ping use?
- 7
- 53
- 80
+ None, ICMP has no ports
! ICMP sits directly on IP. Ports belong to transport protocols such as TCP and UDP.
? One web server listens on port 443 only. How can it keep 10,000 clients connected?
- It moves each client to a new server port
+ Each connection has a different client IP or port
- It closes idle clients to free the port
- TCP lets 65,535 clients share a port, by design
! A connection is identified by protocol, both IP addresses and both ports. The server side can be the same for all of them.
? What stops an IP packet from circling forever in a routing loop?
- The TCP sequence number
- The header checksum
+ The TTL field
- The subnet mask
! Each router lowers the TTL by 1 and drops the packet when it reaches 0. Ethernet frames have no such field, so layer 2 loops need STP.
? Hosts 10.1.1.10/25 and 10.1.1.200/25 are on the same switch. How do they communicate?
- Directly, using ARP
+ Through a router
- Through DHCP relay
- They need a crossover cable
! With /25 the subnets are 10.1.1.0 to .127 and 10.1.1.128 to .255. Different subnets need a router.
? How does an IPv6 host find the MAC address of a neighbour?
- With an ARP broadcast
- With a DHCPv6 lease request
+ With Neighbor Discovery over ICMPv6
- With a reverse DNS lookup
! IPv6 has no broadcast and no ARP. It uses ICMPv6 neighbour solicitation and advertisement messages, sent by multicast.
? What is the job of a trunk port on a switch?
- To connect one PC to one VLAN
- To join several cables into one faster link
- To block traffic from unknown MAC addresses
+ To carry traffic of several VLANs with tags
! Trunk ports tag frames with 802.1Q. An access port belongs to one VLAN. Joining cables is link aggregation.
? A firewall DROPs packets to port 5432. What does the client see?
- An immediate "connection refused"
+ A long wait and then a timeout
- An HTTP 403 response
- A TLS certificate warning
! Drop sends nothing back, so the client waits. A reject rule or a closed port would fail quickly.
? In a cloud VPC, what makes a subnet public?
- The servers in it have security groups that allow port 443
+ Its route table sends internet traffic to an internet gateway
- It uses addresses outside the private ranges
- It is placed in the first availability zone
! The route decides. A server also needs a public address and an allow rule before the internet can reach it.
? VPC A is peered with B and with C. Can a server in B reach a server in C through A?
- Yes, peering passes routes on
- Yes, if the security groups allow it
+ No, peering is not transitive
- Only if both use the same address range
! B and C need their own peering, or all three connect to a transit gateway. Overlapping ranges would make peering impossible.
? Private app servers read 10 TB a month from S3 in the same region, and the NAT gateway cost is high. What is the best first change?
- Move the app servers into public subnets
- Replace the NAT gateway with a VPN
- Create one more NAT gateway to share the load
+ Add a gateway endpoint for S3 to their route tables
! The endpoint keeps the servers private and has no data charge. A second NAT gateway would still charge for each gigabyte.
? You announce 198.18.0.0/22. Another network wrongly announces 198.18.1.0/24. Where does traffic for 198.18.1.10 go?
+ To the other network, because its prefix is more specific
- To you, because you announced first
- To you, because a /22 covers more addresses
- To both, in equal parts
! Longest prefix match comes before every BGP rule. This is why hijacks and leaks with small prefixes do so much damage.
? What does RPKI origin validation check?
- That the path has the lowest delay
- That packets are encrypted between networks
+ That this AS may announce this prefix
- That every network on the path is honest
! The owner signs which AS may announce the prefix, and up to which length. The rest of the path is not checked.
? Ping to the home router is 2 ms, but ping to a public address jumps to 400 ms while a phone uploads photos. What is the likely cause?
- A weak Wi-Fi signal
+ A full send queue in the router
- A wrong DNS server
- An expired DHCP lease
! The Wi-Fi is fine, because the first hop is fast. The upload fills the queue, and other packets wait behind it. This is bufferbloat.
? On the client you see the same SYN three times and no reply. What do you do next?
- Restart the client application
- Increase the client's connect timeout
- Conclude that the server is down
+ Capture on the server at the same time
! The client side cannot show whether the SYN or the SYN-ACK is lost. The capture on the server shows which direction is broken.
? curl prints dns 0.005, tcp 0.030, tls 0.060, first byte 2.060. Where is the time spent?
- In the DNS lookup
- In the TLS handshake
+ In the server's work
- In the download of the body
! The values count from the start. 2.060 minus 0.060 is 2 seconds of waiting for the first byte, and one round trip is only about 25 ms.
? tcpdump on the server shows an incoming SYN, but the program never gets the connection. What is still possible?
+ The local firewall dropped it, because tcpdump sees packets before the firewall rules
- Nothing, because a packet in the capture has reached the program
- The network card dropped it because of a wrong checksum
- The switch sent the frame to the wrong port
! The tap comes before Netfilter for incoming packets. A drop rule, a full connection table or a full accept queue can still stop the packet.
? A server receives one very large flow through a tunnel. One core is at 100%, seven are idle, and packets are lost. Why?
- The kernel can use only one core for all network traffic
- The other cores wait for a lock in the program
- The ring buffer belongs to the first core for ever
+ The card chooses the queue by a hash of the flow, and one flow always goes to one queue
! RSS keeps the packets of one flow together, so that their order stays correct. One flow therefore cannot use more than one core in this step.
? A node opens 1,000 short connections per second to one API. Conntrack keeps closed ones for 120 seconds. About how many rows does this need?
- 1,000, because closed connections need no row
- 12,000
+ 120,000
- 432,000
! Rows are arrivals multiplied by lifetime: 1,000 x 120 = 120,000. Most of them belong to connections that are already closed.
? An idle database connection passes a NAT gateway that forgets it after 350 seconds. What do the two ends know?
+ Nothing. Both still show ESTABLISHED until one of them sends data
- The client gets a FIN from the gateway at second 350
- The server closes the connection, because its port was reused
- Both see TIME_WAIT for two minutes
! Deleting the row sends no packet. The next data finds no row, and then the connection is reset or hangs. Keepalive before the limit prevents it.
? Why does a VXLAN endpoint calculate the outer UDP source port from the inner packet?
- To tell the receiver which customer the packet belongs to
- To encrypt the inner addresses
- To avoid a conflict with the DNS port
+ To let routers and network cards spread different inner connections over several paths and queues
! The network chooses a path by a hash of addresses and ports. A different source port for each inner connection spreads the load and still keeps the order inside one connection. The customer network is in the VNI field.
? The physical network has an MTU of 1500 and the pods use VXLAN over IPv4. What is the largest MTU for a pod?
- 1500
+ 1450
- 1492
- 1428
! VXLAN adds 50 bytes: 20 for IP, 8 for UDP, 8 for VXLAN and 14 for the inner Ethernet header.
@@qa
? {0-1*} What happens when you type a URL and press Enter?
! The browser checks its caches, then resolves the name through DNS. It opens a TCP connection (one round trip) and does a TLS 1.3 handshake (one more), or uses QUIC over UDP, which combines them. It sends the HTTP request, which may be served by a CDN or pass through a load balancer to the app, then cache and database. The browser parses the HTML, builds the DOM and CSSOM, fetches assets, lays out and paints. Then ask which part they want in detail.
? {0-1*} What is the difference between a hub, a switch and a router?
! A hub repeats bits to every port. A switch learns MAC addresses and forwards frames within one network. A router connects different networks and forwards packets by IP address.
? {0-1*} Explain NAT and one problem it causes.
! NAT rewrites private source addresses to a shared public one and tracks the mapping by port. Problems: inbound connections need forwarding, per-IP rate limits punish shared users, and port exhaustion under many outbound connections to the same destination.
? {1-2} A service cannot reach a database. How do you debug it?
! Work up the layers. Resolve the name with `dig`. Test the port with `nc -vz`. Refused means check the process and bind address. A timeout means check security groups, routes and firewalls. If the port opens, check TLS, credentials and the connection limit. Also ask what changed recently and whether it affects one instance or all.
? {1-2} When would you choose L4 over L7 load balancing?
! L4 for non-HTTP protocols, very high throughput, or end-to-end TLS. L7 when you need routing by path or host, header changes, retries, or per-request balancing for HTTP/2.
? {1-2} What does stateful mean for a firewall?
! It remembers connections. If the outbound request was allowed, the reply is allowed automatically. A stateless filter needs an explicit rule for replies, usually covering the ephemeral ports.
? {0-1*} Explain the OSI model and what each layer does.
! It splits network communication into seven layers, and each layer has one job.

- **7 Application**: the protocol the program speaks, such as HTTP or DNS.
- **6 Presentation**: encoding, compression, encryption.
- **5 Session**: opening and managing a conversation.
- **4 Transport**: delivery to the right program using ports. TCP or UDP.
- **3 Network**: moving packets between networks with IP addresses and routers.
- **2 Data link**: delivery on one link with MAC addresses and switches.
- **1 Physical**: signals on a cable or radio.

It is useful because it gives a shared language and a method for finding faults. For example, if ping works but the port is closed, I look at layer 4 and above. Real networks use the simpler TCP/IP model, where layers 5 to 7 are one application layer.
? {0-1*} How does the TCP/IP model differ from the OSI model?
! OSI has seven layers and is mainly a reference for teaching and discussion. TCP/IP has four: link, internet, transport and application. It describes the protocols that the internet really uses.

The main difference is at the top. TCP/IP has no separate session and presentation layers, because applications and libraries handle those jobs. At the bottom, it joins physical and data link into one link layer. Some books draw TCP/IP with five layers by keeping those two separate, so I would mention that both versions exist.
? {0-1*} What is encapsulation? Describe what happens to data as it moves down and up the layers.
! Encapsulation means that each layer adds its own header around the data from the layer above. HTTP data gets a TCP header and becomes a segment. IP adds source and destination addresses, and it becomes a packet. Ethernet adds MAC addresses and a check value, and it becomes a frame. Then it is sent as bits.

The receiver does the opposite. It checks and removes one header at a time. Each header says what is inside: the EtherType says IPv4, the IP protocol number says TCP, and the port says which program. A router on the way opens the packet only up to layer 3, then builds a new frame for the next link.
? {0-1*} What is the difference between a MAC address and an IP address? Why do we need both?
! A MAC address is 48 bits, belongs to a network interface, and is used only on the local link. An IP address is given by the network, can change when you move, and is used to find a host across networks.

We need both because they solve different problems. IP addresses are grouped by network, so routers can store one route for millions of hosts. MAC addresses have no location in them, so they cannot be routed worldwide. IP answers "which network and host is the final target?" and MAC answers "which device on this link gets the frame now?" ARP connects the two in IPv4.

A MAC address is not always fixed. Phones often use random ones for privacy.
? {0-1*} What is ARP and how does it work?
! ARP finds the MAC address for a known IPv4 address on the local network. The host first checks its ARP cache. If there is no entry, it broadcasts "Who has 192.168.1.1?" to the whole subnet. The owner replies with its MAC address, and the host caches the answer and sends the frame.

If the destination is on another network, the host does not ARP for the destination. It uses ARP to find the **default gateway**. ARP requests do not cross routers.

A weakness is that ARP has no authentication, so an attacker on the same network can send false replies. This is ARP spoofing.
? {0-1*} What is DHCP? Explain the DORA process.
! DHCP gives a device its network settings automatically: IP address, subnet mask, default gateway and DNS server.

1. **Discover**: the client broadcasts, "Is there a DHCP server?"
2. **Offer**: a server suggests an address.
3. **Request**: the client broadcasts which offer it accepts.
4. **Acknowledge**: the server confirms, with a lease time.

It uses UDP ports 67 and 68. The address is a lease, so the client normally renews halfway through. Without DHCP you would set every device by hand and risk duplicate addresses. If the server is on another subnet, the router needs a DHCP relay, because broadcasts do not cross routers.
? {0-1*} What is a default gateway? What happens if it is configured wrongly?
! It is the router that a host uses for any destination outside its own subnet. The host compares the destination with its own network. If it is local, it sends directly. If not, it sends the frame to the gateway's MAC address.

With a wrong gateway, local things still work. You can ping the printer or another PC in the same subnet, but nothing on the internet answers. That pattern is a strong hint. I would check with `ip route` on Linux or `ipconfig` on Windows, then ping the gateway itself. The gateway must be inside the same subnet as the host.
? {0-1*} What are public and private IP addresses?
! A public address is unique on the internet and can be reached from anywhere, if firewalls allow it. A private address is used inside a home, office or VPC, and many networks reuse the same ones. The private ranges are `10.0.0.0/8`, `172.16.0.0/12` and `192.168.0.0/16`.

Internet providers do not route private addresses, because millions of networks use the same ones and a router could not know which is meant. To reach the internet, a private host goes through NAT, which replaces the source address with a public one. Private addresses are not a security control by themselves. You still need firewall rules.
? {0-1*} What is subnetting and why do we use it?
! Subnetting divides one large network into smaller ones by using more bits for the network part. For example, `10.0.0.0/16` can be divided into 256 networks of size /24.

Reasons to do it:

- **Less broadcast traffic**: a broadcast stays in its own subnet.
- **Security**: put databases and web servers in different subnets and control the traffic between them.
- **Organisation**: one subnet per office, team or availability zone.
- **Less waste**: give a small network a small range.

The subnet mask, or the number after the slash, tells a host which part of the address is the network.
? {0-1} For 192.168.1.150/29, give the network address, the broadcast address and the usable hosts.
! A /29 leaves 3 host bits, so each block has 2^3 = 8 addresses. Blocks in the last octet start at 0, 8, 16 and so on. 150 divided by 8 is 18.75, and 18 × 8 = 144, so the block is 144 to 151.

- Network: `192.168.1.144`
- Broadcast: `192.168.1.151`
- Usable: `192.168.1.145` to `192.168.1.150`, which is 6 hosts
- Mask: `255.255.255.248`

So .150 is the last usable address in its subnet. I check the answer by confirming that 144 is a multiple of 8 and that the next block starts at 152.
? {0-1*} What are the main differences between IPv4 and IPv6?
! IPv4 has 32 bits, about 4.3 billion addresses. IPv6 has 128 bits, so there are enough addresses to avoid NAT.

Other differences:

- IPv6 has a simple fixed 40 byte header and no header checksum.
- IPv6 has no broadcast. It uses multicast, and Neighbor Discovery replaces ARP.
- Hosts can create their own address from the router's prefix (SLAAC).
- Routers do not fragment IPv6 packets. Only the sender can.

They cannot talk to each other directly. Most networks run **dual stack**, meaning both at once, or use translation such as NAT64. IPv6 is not automatically more secure, so firewall rules must cover it too.
? {0-1*} What is the difference between unicast, broadcast, multicast and anycast?
! They describe who receives a packet.

| Type | Receiver | Example |
|---|---|---|
| Unicast | One host | A web request |
| Broadcast | Everyone in the subnet | ARP request, DHCP Discover |
| Multicast | Hosts that joined a group | IPTV, OSPF messages |
| Anycast | The nearest of several hosts with the same address | Public DNS resolvers, CDNs |

Broadcast exists in IPv4 but not in IPv6. Broadcasts do not cross routers. "Nearest" in anycast means nearest by routing, not always by distance.
? {0-1*} Explain LAN, MAN and WAN.
! They differ mainly in area and in who owns them.

- A **LAN** covers a home, office or building. One organisation owns it. It is fast and has low latency, using Ethernet and Wi-Fi.
- A **MAN** covers a city, for example the linked campuses of a university.
- A **WAN** covers countries or the world. It joins LANs using links rented from telecom companies. Latency is higher. The internet is the largest WAN.

A useful point for a developer: code that makes 50 small database calls feels fast on a LAN at 0.5 ms each, but takes seconds over a WAN at 100 ms each.
? {0-1*} Compare the common network topologies. Which would you use for an office?
! In a **bus**, all devices share one cable, so a break affects everyone. In a **ring**, each device connects to two others. In a **star**, all connect to a central switch. In a **mesh**, devices have many direct links, which is reliable but expensive. A full mesh of n devices needs n(n−1)/2 links. A **tree** joins several stars.

For an office I would use a star on each floor, joined in a tree. One bad cable affects only one desk, and faults are easy to find. The weak point is the central switch, so I would use two core switches with redundant links and run spanning tree to prevent loops.
? {0-1*} What is the difference between bandwidth, throughput and latency?
! **Bandwidth** is the maximum amount a link can carry per second. **Throughput** is what you really get, after packet loss, protocol overhead and other users. **Latency** is the time for data to travel, often measured as the round trip.

A motorway is a good picture. Bandwidth is the number of lanes, and latency is the length of the road. More lanes do not make one car arrive earlier.

So a large download needs bandwidth, but an API that makes many small calls one after another needs low latency. To improve the second case I would reduce round trips: reuse connections, batch calls, or move the server or a cache closer.
? {0-1*} What is a firewall and what types exist?
! A firewall allows or blocks traffic according to rules. A **packet filter** checks each packet alone: IP address, port and protocol. A **stateful** firewall also remembers connections, so replies are allowed automatically. A **next generation** firewall understands applications and can look for attacks. A **web application firewall** reads HTTP and blocks things like SQL injection.

A firewall can run on a network device, on the host itself (iptables, nftables, Windows Firewall), or as a cloud security group. My basic rule is to deny by default and open only what is needed, for example 443 from everywhere, but the database port only from the application servers.
? {0-1*} What is a VPN and how does it work?
! A VPN creates an encrypted tunnel over an untrusted network. My device and the VPN gateway first authenticate each other and agree on keys. After that, my original packet is encrypted and placed inside a new packet addressed to the gateway. The gateway decrypts it and forwards it to the private network.

There are two main types. **Remote access** connects one user to a company. **Site to site** connects two whole networks, such as an office and a cloud VPC. IPsec and WireGuard are common technologies.

A VPN does not make you anonymous. The VPN operator can see where your traffic goes, and data after the gateway needs its own protection, such as HTTPS.
? {0-1*} What is the difference between a port and a socket?
! A port is a number from 0 to 65535 that identifies a program or service on a host. A socket is the endpoint that a program opens to communicate. It is tied to an IP address, a port and a protocol.

A TCP server has one listening socket, for example on `0.0.0.0:443`. Each time a client connects, `accept` returns a **new** socket for that client. All of them use server port 443. The system separates them by the client's IP and port.

If you start a second server on the same port, you normally get "address already in use". I would find the owner with `ss -tlnp` on Linux.
? {0-1*} What do ping and traceroute do, and when do you use each?
! `ping` sends ICMP echo requests and shows whether a host replies, the round trip time and packet loss. I use it first, to see if a host is reachable at all.

`traceroute` shows the routers on the path. It sends packets with TTL 1, 2, 3 and so on. Each router that lowers the TTL to 0 sends back an error, and that reveals its address. I use it when ping fails or is slow, to see where the problem starts.

Two warnings. A host that blocks ICMP looks dead in ping, although its website works. And stars at one hop in the middle are normal if the later hops still answer.
? {1-2*} What is a VLAN and why would you use one? How does tagging work?
! A VLAN is a separate layer 2 network made by configuration, not by separate hardware. Devices in different VLANs do not receive each other's broadcasts, even on the same switch. We use it to separate guests from staff, or phones and cameras from servers.

Between switches, one trunk link carries many VLANs. The sending switch adds an 802.1Q tag with the VLAN number, and the receiving switch reads it to know where the frame belongs. The tag is removed before the frame goes to a normal PC.

Traffic between VLANs must go through a router or a layer 3 switch. A VLAN separates, but rules at that router decide what is allowed.
? {1-2*} Explain collision domains and broadcast domains.
! A collision domain is the area where two devices that send at the same moment would damage each other's signal. A broadcast domain is the set of devices that receive a broadcast frame.

A hub is one collision domain and one broadcast domain. A switch gives each port its own collision domain, but all ports in a VLAN share one broadcast domain. A router separates broadcast domains, and so do VLANs.

Example: a 24 port switch with two VLANs has 24 collision domains and 2 broadcast domains. Today, full duplex links have no collisions, so broadcast domains matter more. If one is too large, ARP and other broadcasts load every device.
? {1-2*} What are ephemeral ports, and what happens if a server runs out of them?
! They are temporary ports that the operating system gives to the client side of a connection. Linux uses 32768 to 60999 by default, so about 28,000.

The limit applies to each combination of source IP, destination IP and destination port. A service that opens a new connection to the same database or API for each request can use all of them, because closed connections stay in TIME_WAIT for a while. New connections then fail with "cannot assign requested address".

I would confirm with `ss -s`. The real fix is to reuse connections with a pool or keep-alive. A wider port range or more source IPs only gives extra room. A NAT gateway can have the same problem.
? {1-2*} What is port forwarding, and when do you need it?
! With NAT, outside computers cannot start a connection to a private host, because the router does not know which host should get it. Port forwarding adds a fixed rule, for example "public port 8443 goes to `192.168.1.20:443`". You need it to host a game or a server at home.

The risk is that the service is now open to the whole internet, so it must be updated and need a login. A VPN is often safer. If the provider uses carrier grade NAT, port forwarding on your own router is not enough.

Developers also use the term for `ssh -L 5433:db.internal:5432 bastion`, `docker run -p 8080:80` and `kubectl port-forward`. The idea is similar: traffic to one address and port is sent on to another.
? {1-2*} What is MTU, and what is Path MTU Discovery?
! MTU is the largest IP packet that a link can carry, normally 1500 bytes on Ethernet. The smallest MTU on the path sets the limit for the whole trip.

With Path MTU Discovery, the sender marks IPv4 packets "do not fragment". A router that cannot forward one drops it and returns an ICMP message with the size that fits. The sender then uses smaller packets. IPv6 always works this way, because its routers never fragment.

If a firewall blocks that ICMP message, large packets disappear silently. The usual sign is that SSH login or a small request works, but a large download hangs. I would test with `ping -M do -s 1472` and smaller values, then allow the ICMP type or lower the MTU or MSS.
? {1-2*} What problem does the Spanning Tree Protocol solve?
! It prevents layer 2 loops. Networks often have extra links between switches for safety. Ethernet frames have no TTL, so in a loop a broadcast would be copied forever. The links fill up, and MAC tables keep changing, because the same address appears on different ports.

With STP, the switches elect a root bridge, the one with the lowest bridge ID. Each switch keeps its best path to the root, and redundant links are blocked. If an active link fails, a blocked one takes over.

Rapid STP recovers much faster than the original version. Administrators usually set the priority by hand, so that a strong core switch becomes the root and not a random old one.
? {1-2*} How is a layer 3 switch different from a layer 2 switch and from a router?
! A layer 2 switch forwards frames by MAC address inside a VLAN. A layer 3 switch does this too, and can also route IP packets between VLANs in hardware, so it is very fast.

A router also forwards by IP, but it usually has more WAN features, such as NAT, VPN, many link types and large routing tables. The border is not sharp, and some devices do both.

I would use a layer 3 switch to route between VLANs inside a building or data centre, and a router or firewall at the edge, where the network meets the internet provider.
? {1-2} A user says "the internet is not working". What do you check, in order?
! I first ask whether it is one person or everyone, and whether anything changed. Then I work outwards from the device:

1. **Link**: is Wi-Fi or the cable connected?
2. **Address**: `ipconfig` or `ip addr`. An address of `169.254.x.x` means DHCP failed.
3. **Gateway**: ping the default gateway. A failure means a local problem.
4. **Internet by IP**: ping `1.1.1.1`. A failure points to the router, the provider or a firewall.
5. **DNS**: `nslookup example.com`. If step 4 works and this fails, DNS is the problem.
6. **Application**: open another site. Check the proxy, VPN and system clock. A wrong clock breaks TLS certificates.

Each step removes one part of the path, so I do not have to guess.
? {1-2} What happens if two devices on the same network have the same IP address?
! Both answer ARP requests for that address, so each host stores one of the two MAC addresses, depending on which answer it accepted. Traffic goes sometimes to one device and sometimes to the other. Users see connections that drop or work only from some machines. Many systems check for this when they take an address, and show an "IP conflict" warning.

To find it, I run `arping` for the address and see if two MACs reply, or look at the ARP table on the router over time. The switch's MAC table then shows which port each device uses.

The usual cause is a static address chosen inside the DHCP range. I would move static addresses outside the pool or use DHCP reservations.
? {2-3*} How do interior and exterior routing protocols differ? Where does BGP fit?
! An interior protocol works inside one organisation, called an autonomous system. RIP counts hops and allows at most 15. OSPF knows the whole map of links in its area and calculates the lowest cost path, so it scales and recovers better.

An exterior protocol exchanges routes **between** organisations. On the internet this is BGP. It is a path vector protocol: each route carries the list of autonomous systems it has passed. A router that sees its own number in the list rejects the route, and this prevents loops. BGP choices depend on business policy, not only on speed.

A developer meets BGP in cloud VPNs, dedicated connections to a data centre, and anycast services. A wrong BGP announcement can make a healthy service unreachable.
? {2-3} Requests between two services are fast, but about 1 in 100 takes a few extra seconds. How do you investigate the network side?
! First I measure where the time goes. `curl -w` can show separate times for DNS, connect, TLS and first byte. I repeat it many times and look at the slow ones only.

- **Slow DNS**: a resolver timeout, often 5 seconds. Check the resolver and packet loss on port 53.
- **Slow connect**: about 1, 2 or 3 seconds suggests a lost SYN and a retry. Check loss, a full accept queue, or a full NAT or connection tracking table.
- **Slow first byte**: the network is probably fine. Look at the application, garbage collection, locks or the connection pool.

Then I look for a pattern: one pod, one node, one zone, or one backend behind the load balancer. A `tcpdump` on both sides shows whether a packet was lost or answered late. I would also compare with `ss -ti`, which shows retransmits.
? {2-3} How would you lay out the network for a three-tier web application in a cloud VPC?
! I would start with a range that does not overlap with other networks, for example `10.20.0.0/16`, and use at least two availability zones.

| Subnet | Contains | Allowed inbound |
|---|---|---|
| Public, one per zone | Load balancer, NAT gateway | 443 from the internet |
| Private app | Application servers | App port from the load balancer only |
| Private data | Database, cache | Database port from the app only |

The security groups refer to each other instead of to IP addresses, so scaling does not need rule changes. Application servers go out through the NAT gateway for updates. Private endpoints can reach cloud storage without using the internet. Administrators connect through a VPN or a managed session service, not through an open SSH port. I would keep free address space for growth.
? {2-3} An office is connected to your VPC by VPN. Ping works, but the application page loads forever. What do you suspect?
! Ping uses small packets, so this looks like an **MTU problem**. The VPN adds headers, so a 1500 byte packet no longer fits. If the ICMP "too big" message is blocked, the TCP handshake works, but the first large response disappears.

I would test with `ping -M do -s 1472` through the tunnel and reduce the size until it passes. If 1372 works and 1472 does not, that supports the idea. In `tcpdump` I would see the same large segment sent again and again.

The fix is to lower the tunnel MTU or limit the TCP MSS on the gateway, and to allow the ICMP message. If size makes no difference, I would check next whether the firewall allows the application port and whether the return route is the same.
? {0-1} What is the difference between CSMA/CD and CSMA/CA?
! Both mean "listen before you send". **CSMA/CD** was used in old shared Ethernet. A device sends, and if it detects a collision it stops, waits a random time and tries again. **CSMA/CA** is used in Wi-Fi. A radio cannot reliably hear others while it sends, so it tries to avoid the collision: it waits a random time first, and the receiver confirms each frame.

Modern wired Ethernet uses switches with full duplex links. Each cable has only two ends and both can send at once, so CSMA/CD is no longer needed there.
? {0-1} What is the difference between circuit switching and packet switching?
! Circuit switching reserves a path for the whole conversation, like an old telephone call. The capacity is guaranteed but wasted during silence. Packet switching cuts data into packets that share the links. It uses capacity well, but packets can wait in queues, arrive in another order, or be lost.

The internet uses packet switching. That is why TCP is needed on top: it puts data in order and sends lost parts again.
? {0-1} What is the difference between SMTP, IMAP and POP3?
! SMTP **sends** mail. IMAP and POP3 **read** it. IMAP keeps the mail on the server and synchronises folders and read status, so a phone and a laptop show the same mailbox. POP3 usually downloads the mail to one device, and often deletes it from the server.

As a developer I mostly meet SMTP: my application submits mail on port 587 with a login. Port 25 is for server to server delivery, and many cloud providers block it to reduce spam.
? {0-1} Your app connects to localhost inside a container, but cannot reach the database on the host. Why?
! Each container has its own network namespace, so `localhost` means the container itself, not the host. The database is not there, so I get "connection refused".

- If the database runs in another container, I put both on one Docker network and use its service name, for example `db:5432`.
- If it runs on the host, I use `host.docker.internal`. On Linux this needs `--add-host=host.docker.internal:host-gateway`. The database must also listen on an address that the container can reach.
? {1-2} Curl to 127.0.0.1:3000 works, but curl to localhost:3000 is refused. How is that possible?
! `localhost` is a name, and it can mean two addresses: `127.0.0.1` in IPv4 and `::1` in IPv6. If the client tries `::1` and the server listens only on IPv4, that attempt is refused. Many clients then try the other address, but not all do.

I check with `ss -tln` which address the server uses, and with `curl -v` which address the client tries. The fix is to listen on both, or to use the explicit address in the configuration.
? {1-2} Why does a connection hang after it was idle for several minutes, although both servers are healthy?
! Something in the middle has forgotten it. NAT devices, stateful firewalls and load balancers keep a table of connections and remove idle entries. The two ends do not know, because closing the entry may send them nothing. The next packet is dropped or answered with a reset.

I look for a fixed time: if it always fails after about the same number of idle minutes, that is an idle timeout. The solution is TCP keepalive or a heartbeat with a shorter interval. Linux waits 2 hours by default before the first keepalive, which is usually too long. For a connection pool I set a maximum idle time below the timeout.
? {1-2} What are sticky sessions, and why do many teams avoid them?
! With sticky sessions the load balancer sends the same user to the same server, using a cookie or the client IP. It is needed when the server keeps the session in its own memory.

The problems: load becomes uneven, a deploy or crash logs those users out, and new servers get little traffic at first. IP based stickiness is worse, because a whole office can share one IP. I prefer stateless servers, with the session in a shared store such as Redis or in a signed token. A valid use is a WebSocket fallback, or a local cache that only improves speed.
? {1-2} A stateful firewall drops replies although the rules look correct. What could be wrong?
! The path may be **asymmetric**: the request leaves through firewall A, but the reply returns through firewall B. B never saw the start of the connection, so the reply is unknown and is dropped.

A capture on both firewalls shows it: A sees only one direction, and B sees only the other. I fix the routes so that both directions use the same device, or let the firewalls share their connection tables. Another possible cause is a full connection table, which Linux reports as "nf_conntrack: table full, dropping packet".
? {1-2} Why does the internet use both MAC learning and IP routing? Why not one huge switched network?
! A switch must know every single MAC address, because MAC addresses have no structure. A world wide table would have billions of entries. Unknown addresses and broadcasts would be flooded to everyone, and one loop would harm the whole network.

IP addresses are grouped by prefix, so one route can cover millions of hosts. Routers stop broadcasts, and the TTL ends loops. So we use switching inside small networks and routing between them.
? {2-3} How can two people behind different home routers make a direct video call?
! Neither router accepts a connection from outside. First, each client asks a **STUN** server, "which public IP and port do you see for me?" They exchange these addresses through a signalling server. Then both send UDP packets to each other at about the same time. Each outgoing packet opens an entry in its own NAT, so the packets from the other side are accepted. This is **hole punching**.

It fails with some NAT types that use a new port for each destination, and in networks that block UDP. Then a **TURN** server relays the traffic, which costs bandwidth and adds latency. WebRTC tries the possible paths with a procedure called ICE and chooses one that works.
? {2-3} A traceroute to your server looks fine, but users report packet loss. What do you do?
! One traceroute is a short sample of one direction. I do more:

1. Run `mtr` for several minutes, from the user's side and from the server's side, because the return path can be different.
2. Look for loss that **continues to the last hop**. Loss at one middle hop only means that this router limits its ICMP replies.
3. Test with TCP to port 443, because ICMP may be treated differently.
4. On the server, check retransmits with `ss -ti` and `nstat`, and dropped packets with `ip -s link`.

If the loss starts inside a provider's network, I send them both mtr reports with times. Meanwhile I can move traffic to another region or provider.
? {0-1} What is a VPC, and what are its main parts?
! A VPC is a private network of your own inside a cloud provider. You choose its address range, for example `10.20.0.0/16`.

The main parts are:

- **Subnets**: pieces of the range. In AWS each one belongs to one availability zone.
- **Route tables**: they say where packets go, and so they make a subnet public or private.
- **Internet gateway**: the connection to the internet.
- **NAT gateway**: lets private servers open connections to the outside, but not the reverse.
- **Security groups**: a stateful firewall around each server.

I put the load balancer in public subnets and everything else in private ones.
? {0-1} Your home internet is fast in a speed test, but video calls are bad. What could explain it?
! A speed test measures bandwidth. A call needs little bandwidth, but it needs low and steady delay.

I check two things during a call. First, ping to the router: if it is high or jumps, the Wi-Fi is the problem, because of distance, walls or a crowded channel. Second, ping to a public address: if it becomes slow only while somebody uploads, packets wait in the queue of the router. This is called bufferbloat.

A cable is the quickest test for the first. For the second, I pause the upload or turn on smart queue management. If both pings are good, I look at the VPN and at the call service itself.
? {0-1} What is BGP, in simple words?
! The internet is made of many independent networks, and each has a number, the AS number. BGP is how they tell each other, "I can reach these addresses, and this is the path."

A router can hear several paths to the same addresses. It prefers the one that fits its own business rules, and then the shorter list of networks. It does not measure speed.

It matters to developers because a BGP mistake can make a healthy service disappear. The servers run and the logs are quiet, but no other network knows the way.
? {1-2} When do you use VPC peering, a transit gateway or a private endpoint?
! I ask what should be shared.

- **One service only**: a private endpoint (PrivateLink). The consumer gets a private address for that service and sees nothing else. Overlapping ranges are not a problem.
- **Two or three whole networks**: peering. It is simple, but the ranges must not overlap, and it is not transitive.
- **Many networks and offices**: a transit gateway as a hub. With 10 VPCs, full peering would need 45 connections.

The hub has a price, and it is a shared part, so I monitor its traffic and dropped packets. In all cases I open only the ports that are needed.
? {1-2} The security group allows the traffic, but a server in one subnet still cannot reach another. What else do you check?
! 1. The **route tables on both sides**. With peering or a VPN, a missing return route is common.
2. The **network ACL**. It is stateless, so the reply to a high port needs its own rule.
3. The **firewall on the server** itself, and the address on which the service listens.
4. The **name**: it may resolve to a public address or to an old one.
5. The **security group of the source**: outbound rules may be limited too.

VPC flow logs save time. `REJECT` shows that a rule blocked the packet. `ACCEPT` on the way there and nothing on the way back points to the server or to the return path.
? {1-2} How can a mistake in another company's network take your service offline?
! Through BGP. If that company announces your addresses, or a more specific part of them, other networks may send your traffic there. If it leaks routes, your traffic may pass through a small network that cannot carry it.

I would see healthy servers, less traffic, and complaints from some regions only. I compare how several public looking glasses see my prefix: the origin AS or the path has changed.

I cannot repair the other network, so I contact my providers. Protection must be ready before: signed RPKI records, an alert when the origin changes, and good contacts at the providers.
? {1-2} What is carrier grade NAT, and how can it affect your application?
! The internet provider puts many customers behind shared public IPv4 addresses. So there are two NATs: one in the home router and one at the provider.

Effects on an application:

- Limits and blocks per IP address hit many innocent users.
- Users cannot host a service at home, and direct connections between users fail more often, so a relay is needed.
- Idle connections can be dropped early, because the shared table is large and busy.
- An IP address in a log does not identify one customer. The port and the exact time are needed too.

IPv6 avoids most of this, so offering the service over IPv6 is a real improvement for mobile users.
? {2-3} You have ten minutes and two servers that cannot talk to each other. How do you use packet captures?
! I start one capture on each side, with the same filter, for example `tcpdump -ni any host 10.0.1.5 and port 5432`. Then I make one attempt.

- SYN on the client only: it is lost on the way. I check route, security group and firewall.
- SYN on both, no SYN-ACK: the server drops it. I check its firewall, and with `ss -ltn` whether the accept queue is full.
- SYN-ACK leaves the server but does not arrive: the return path is wrong.
- The handshake works, and then a large segment repeats: MTU.
- All of this is clean: I stop looking at the network, and I read the application logs.

I save the files with `-w`, because they are proof for the other team, and I take care that they contain no secrets.
? {2-3} A UDP service loses packets. How do you find the place?
! I go through the queues in order and look at what grows during ten seconds. `ethtool -S` shows drops at the card and its ring. `/proc/net/softnet_stat` shows a core that cannot keep up. `UdpRcvbufErrors` and `ss -uamn` show a full socket buffer, which means that my program reads too slowly. On a cloud instance I also check the allowance counters.

If nothing grows, the loss is outside the machine, and I compare captures of both ends. The usual cause is the socket buffer. A larger buffer helps with bursts, and faster reading or several sockets help with constant load.
? {2-3} A capture on the sender shows TCP packets of 30 KB on a link with an MTU of 1500. Is something wrong?
! No. The kernel gives large blocks to the network card, and the card cuts them into real packets. This is segmentation offload. tcpdump sees the block before the cut. For the same reason, outgoing packets can show a wrong checksum.

It saves much CPU time, because the kernel works per packet. If I need to see the real packets, I capture on another machine or switch the offload off for a test with `ethtool -K eth0 tso off gso off`.
? {2-3} New connections from one machine time out, but existing ones work. CPU is low. What do you check?
! This pattern fits a full connection tracking table. Existing connections have a row, and new ones cannot get one. I compare `nf_conntrack_count` with `nf_conntrack_max` and search the kernel log for "table full". On AWS I also check `conntrack_allowance_exceeded`.

If the table is fine, I look at ports: many connections in TIME_WAIT to one destination on this machine, or the port share of this machine at the NAT gateway. In both cases the cause is usually a client that opens a new connection for each request, so connection reuse is the repair and a larger table only gives time.
? {1-2} How does a NAT router know which laptop a reply belongs to?
! When the first packet goes out, the router writes a row: inner address and port, destination, and the public port that it chose. A reply arrives at this public port. The router finds the row and writes the inner address back.

If there is no row, for example because it expired or somebody outside starts the connection, the router does not know a receiver and drops the packet. This is why devices behind NAT cannot be reached from outside without port forwarding.
? {2-3} What is an overlay network, and what are its costs?
! An overlay carries the packets of a virtual network as data inside packets of the real network. Each host has a table that says behind which host a virtual address lives. With VXLAN the inner frame gets a VXLAN header with a network number, then UDP and IP headers with the addresses of the hosts.

It lets many customers use the same private addresses, and it works on any IP network. The costs are 50 bytes in each packet, some CPU time, a smaller MTU that people forget, and more work when debugging. It also has no encryption.
? {2-3} Pods on the same node can talk to each other, but large answers between nodes hang. What do you suspect?
! The MTU of the overlay. Small packets fit, large ones do not after the extra headers are added. On the same node there is no encapsulation, so everything works.

I test with `ping -M do -s` and different sizes between pods on two nodes. Then I compare the MTU of the pod interface with the MTU of the node, minus 50 bytes for VXLAN and minus the size of any VPN on the way. The repair is a correct MTU in the network plugin, and new pods.
@@sources
- Networking interview questions, GeeksforGeeks | https://www.geeksforgeeks.org/computer-networks/networking-interview-questions/
- Networking interview questions, Unstop | https://unstop.com/blog/networking-interview-questions
- Networking interview questions by level, Adaface | https://www.adaface.com/blog/networking-interview-questions
- Computer networks interview questions for freshers, Masai School | https://www.masaischool.com/resources/computer-networks-interview-questions
- VPC pricing, AWS | https://aws.amazon.com/vpc/pricing/
- Gateway endpoints, AWS documentation | https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html
- How VPC peering connections work, AWS documentation | https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html
- Shared address space for carrier grade NAT, RFC 6598 | https://datatracker.ietf.org/doc/html/rfc6598
- A BGP route leak in June 2019, Cloudflare | https://blog.cloudflare.com/how-verizon-and-a-bgp-optimizer-knocked-large-parts-of-the-internet-offline-today/
- Scaling in the Linux Networking Stack, Linux kernel documentation | https://docs.kernel.org/networking/scaling.html
- Segmentation Offloads, Linux kernel documentation | https://docs.kernel.org/networking/segmentation-offloads.html
- Monitor network performance for ENA settings, AWS | https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/monitoring-network-performance-ena.html
- Netfilter conntrack sysctl, Linux kernel documentation | https://docs.kernel.org/networking/nf_conntrack-sysctl.html
- RFC 4787, NAT Behavioral Requirements for Unicast UDP, RFC Editor | https://www.rfc-editor.org/rfc/rfc4787.txt
- NAT gateway basics, AWS | https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html
- Security group connection tracking, AWS | https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/security-group-connection-tracking.html
- IP addresses and ports, Google Cloud NAT | https://cloud.google.com/nat/docs/ports-and-addresses
- Outbound connections with Azure Load Balancer, Microsoft Learn | https://learn.microsoft.com/en-us/azure/load-balancer/load-balancer-outbound-connections
- RFC 7348, Virtual eXtensible Local Area Network, RFC Editor | https://www.rfc-editor.org/rfc/rfc7348.txt
- VXLAN, Linux kernel documentation | https://docs.kernel.org/networking/vxlan.html
- Azure network round-trip latency statistics, Microsoft Learn | https://learn.microsoft.com/en-us/azure/networking/azure-network-latency
- arp(7), neighbour states and limits, Linux manual pages | https://man7.org/linux/man-pages/man7/arp.7.html
- RFC 8899, Packetization Layer Path MTU Discovery for Datagram Transports, RFC Editor | https://www.rfc-editor.org/rfc/rfc8899.txt
