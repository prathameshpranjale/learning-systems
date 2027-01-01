# DNS
> How names become addresses, record types, caching, and using DNS for routing and failover.
@@lesson How a DNS lookup works
People remember names, but computers connect to numbers, the IP addresses. DNS finds the address for a name. It is a distributed, cached, hierarchical database. No single server knows every name. Each level knows who to ask next.

```seq
Browser -> Resolver: A record for www.example.com?
Resolver -> Root server: www.example.com?
Root server --> Resolver: ask the .com servers
Resolver -> TLD (.com): www.example.com?
TLD (.com) --> Resolver: ask ns1.example.com
Resolver -> Authoritative: www.example.com?
Authoritative --> Resolver: 203.0.113.10, TTL 300
Resolver --> Browser: 203.0.113.10
```

- The **stub resolver** is the small client in your operating system.
- The **recursive resolver** (your ISP, 8.8.8.8, 1.1.1.1) does the legwork and caches answers.
- The **TLD servers** know the name servers of all domains under one ending, such as `.com`.
- The **authoritative server** holds the real records for a zone. A **zone** is the part of the names that one owner manages, for example `example.com` and the names below it.

`TTL 300` in the picture means that the answer may be kept for 300 seconds.

Names form a tree. You read a name from right to left, and each level can hand the next level to other servers.

```tree
. | the root zone
  com | managed by the .com registry
    example.com | your zone, on your DNS host
      www.example.com | a record in your zone
      api.example.com | a record in your zone
  org | managed by the .org registry
```

There are 13 root server **names** (`a` to `m.root-servers.net`), but about 2,000 machines behind them, spread over the world with anycast (many machines share one address, and the network brings you to a near one). A resolver has their addresses built in. That is how it can start without DNS. It also keeps the answer "ask the `.com` servers" for two days, so it rarely asks the root at all. Such an answer is called a **referral**.

The query from the client is **recursive** ("give me the final answer"). The queries the resolver makes are **iterative** ("give me the answer or a referral").

```viz dns
```


## Order of checks on a client
Browser cache, OS cache and the `hosts` file, then the resolver. On Linux the order between files and DNS comes from `/etc/nsswitch.conf`, and the resolver address from `/etc/resolv.conf`.

```flow
Browser cache > hosts file and OS cache > Resolver cache > Authoritative server
```

The first box that has an answer stops the search. This is why most lookups never leave your resolver.

> Follow-up: *does the root server see the full name?* In the classic design, yes. Many modern resolvers use **QNAME minimisation**: they ask the root only about `com`, and the `.com` servers only about `example.com`. Each server learns no more than it needs.

## Transport
Classic DNS uses **port 53**, mostly over UDP. TCP on the same port is used when the reply is too large (the server marks it as cut off with the truncated flag) and for zone transfers, which copy a whole zone to another server. DNS over TLS uses port 853 and DNS over HTTPS uses 443, both to stop eavesdropping.

```real
Where: Opening a news site on a phone. One page can need names for the site, its images, its fonts and its adverts, so a phone may do twenty lookups before the page is complete. Almost all are answered from a cache nearby.
Problem: In one city, the site "does not load" for customers of a single internet provider, while everyone else can read it. The web servers show no errors, only less traffic. The recursive resolver of that provider is slow or down.
Fix: Ask an affected person to run the same lookup against two resolvers, for example `dig @1.1.1.1` and the default one. If only the default fails, the site is healthy. Tell users how to change the resolver for now, and report it to the provider.
Story: On 4 October 2023, Cloudflare's 1.1.1.1 resolver returned errors for up to 15% of queries. Its software could not read a new record type in the root zone, so some servers kept a copy from 21 September. The outage began when the signatures in that old copy expired. | https://blog.cloudflare.com/1-1-1-1-lookup-failures-on-october-4th-2023/
```

@@lesson Record types you must know
A **record** is one fact about a name. Its **type** says what kind of fact: `A` is an IPv4 address. Whoever asks must name the type too.

| Record | Purpose | Example |
|---|---|---|
| A | Name to IPv4 | `api -> 203.0.113.10` |
| AAAA | Name to IPv6 | `api -> 2001:db8::10` |
| CNAME | Alias to another name | `www -> example.com` |
| MX | Mail servers, with priority | `10 mail.example.com` |
| TXT | Free text: SPF, DKIM, domain verification | `v=spf1 ...` |
| NS | Which servers are authoritative | `ns1.example.com` |
| SOA | Zone metadata, negative cache time | serial, refresh |
| SRV | Host and port for a service | used in service discovery |
| PTR | IP to name (reverse lookup) | mail reputation |
| CAA | Which CAs may issue certificates | `letsencrypt.org` |
| HTTPS | How to connect to a website, for example "HTTP/3 works here" | `1 . alpn=h3,h2` |

This is how the common ones connect for one small company:

```graph
node www 0 0
node example.com 1 0
node 203.0.113.10 2 0 store
node mail 1 1
node 203.0.113.25 2 1 store
www -> example.com: CNAME
example.com -> 203.0.113.10: A
example.com -> mail: MX
mail -> 203.0.113.25: A
```

CNAME and MX point to **names**. Only A and AAAA give an address. So a client that receives a CNAME or an MX record still needs an address record.

## CNAME rules
- A name with a CNAME cannot have other ordinary records alongside it. The CNAME says "for everything about this name, look over there".
- The zone apex (`example.com`) must have SOA and NS records, so it **cannot be a CNAME**. Providers offer ALIAS or ANAME records, and Route 53 has alias records, which answer with an A record instead.
- A CNAME costs an extra lookup when the target is not cached.

## Email records in one line each
**SPF** lists who may send for the domain. **DKIM** signs messages, with the public key in DNS. **DMARC** tells receivers what to do when neither check passes for the domain in the visible `From` address.

```real
Where: The DNS page of a small online bakery. An `A` record leads to the shop, a `CNAME` leads `www` to the CDN, `MX` records lead to the mail company, and `TXT` records prove who owns the domain and who may send mail.
Problem: The bakery starts to send order emails through a second mail service. From that day many messages land in spam. Someone added a second SPF record next to the first, and a domain with two SPF records fails the check.
Fix: Join both services into one `TXT` record that starts with `v=spf1` and has one `include` for each sender. Add the DKIM key of the new service. Send a test message and read its `Authentication-Results` header: SPF and DKIM should say pass.
```

@@lesson TTL, caching and safe migrations
The **TTL** (time to live) says how many seconds a resolver may cache a record. Example: a resolver asks at 12:00 and gets an address with a TTL of 300. Until 12:05 it gives this copy to everybody who asks, even if you change the record at 12:01. After that it asks again.

| | Low TTL (60 s) | High TTL (24 h) |
|---|---|---|
| Changes take effect | Quickly | Slowly |
| Query load on your DNS | Higher | Lower |
| Survives a DNS provider outage | Poorly | Better |

"DNS propagation" is a misleading phrase. Nothing is pushed out: old cached copies simply expire at different times.

## Moving a service to a new IP
1. At least one old TTL before the move, lower the TTL (for example from 86400 to 60).
2. Bring up the new server and test it directly: `curl --resolve api.example.com:443:NEW_IP https://api.example.com/`. With `--resolve`, curl uses this address and does not ask DNS.
3. Change the record.
4. **Keep the old server running** until its traffic drops to zero. Some clients ignore TTLs.
5. Raise the TTL again.

Here is the plan on a time line. The old TTL is 24 hours. The TTL is lowered at hour 2, and the record changes at hour 28.

```timeline
unit hours
Your zone: 0-2 1d; 2-28 old IP, TTL 60; 28-40 new IP
Slowest cache: 0-26 old IP, long TTL; 26-28 60; 28-40 new IP
Old server: 0-36 keep it running
New server: 20-40 ready and tested
step 0 The record says: keep me for one day. Every cache that asks now follows this.
step 2 You lower the TTL to 60 seconds. But one cache asked a moment earlier, and it may keep its copy until hour 26.
step 20 The new server is ready. You test it directly, without DNS. Users do not see it yet.
step 26 The last long copy ends. From now on, no cache keeps an answer for more than 60 seconds.
step 28 Now you change the record. One minute later, the caches have the new IP.
step 36 The last clients that ignore the TTL are gone, and the old server is quiet. Only now you stop it.
```

The slowest cache stored the record just before hour 2, so it keeps the long TTL until hour 26. If you change the record at hour 10, this cache would send users to the old IP for 16 more hours.

## Negative caching
"This name does not exist" (`NXDOMAIN`) is cached too, for a time taken from the SOA record, which holds the basic data of the zone. If you look up a new name before creating it, you may keep seeing the failure for a while.

```timeline
unit s
Your zone: 0-100! no record; 100-600 record exists
Resolver: 10-310! cached: name does not exist; 310-600 correct answer
```

Someone asked at second 10, and the negative cache time is 300 seconds. You created the record at second 100, but this resolver says "does not exist" until second 310.

How the TTL, the negative time and the caches of the runtime add up is in "Every cache a lookup passes: hit, miss, expiry and failure".

> Real incident pattern: a long-running app resolves the database name once at startup and never again. After a failover it keeps connecting to the old IP. Check the DNS cache settings of your runtime and connection pool.

```real
Where: A ticket shop moves to a new cloud provider during a quiet night. The TTL decides how long the two systems must run side by side, and so it decides the plan for the whole weekend.
Problem: The team changes the record and stops the old server at once. For the rest of the day, some buyers see "site cannot be reached". Their resolvers stored the old address in the evening with a TTL of 24 hours.
Fix: Lower the TTL to 60 seconds at least one day before the move. Keep the old server running as a proxy to the new one, and stop it only when its access log is quiet. Write both steps into the migration plan with a date.
Problem: After a database failover, one service keeps writing errors for hours, although the record is right, because it looked up the name only once at startup.
Fix: Limit the life of pooled connections to a few minutes, and set the DNS cache time of the runtime. Test it by doing a planned failover in the staging system and measuring how long each service needs to recover.
```

@@lesson DNS for scaling, service discovery and security
## Traffic routing
DNS can give different answers to different questions, and so it can steer users:

- **Round robin**: return several A records. Simple, but DNS does not know if a server is down unless health checks are added. A health check is a small test request that is repeated every few seconds.
- **Weighted**: send 5% to a new version.
- **Latency or geo based**: send users to a nearby region.
- **Failover**: switch to a standby when a health check fails.

DNS failover is limited by TTL and client caching, so expect **minutes, not seconds**. **Anycast** is faster: the same IP is announced from many places, and routing takes users to a near one. CDNs and public resolvers use it.

Example with a TTL of 60 seconds. The server fails at second 10, and the health checks need 30 seconds to be sure:

```timeline
unit s
Main server: 0-10 up; 10-180! down
DNS answer: 0-40 main IP; 40-180 standby IP
Unlucky user: 0-10 ok; 10-100! cached main IP; 100-180 standby
step 0 Normal: DNS gives out the main IP, and each answer may be kept for 60 seconds.
step 10 The main server fails. DNS does not know it yet, so its answer stays the same.
step 39 The unlucky user's resolver asks now. It still gets the main IP and keeps it for 60 seconds.
step 40 The health checks are sure. DNS now answers with the standby IP, but only those who ask again can hear it.
step 100 The old copy has ended, and the resolver has asked again. The user reaches the standby, 90 seconds after the failure.
```

The unlucky user asked just before second 40, so the old answer lives until second 100. Total outage for this user: 90 seconds, although the TTL is only 60. A useful formula is **detection time + TTL**, and more for clients that ignore the TTL.

**What DNS failover cannot do.** It changes the answer to the next question. It does not close open connections, it cannot move one single user, and it cannot react to "slow" unless the health check measures this. The check also runs from the provider's places and not from your users' networks. If **all** targets look unhealthy, the provider still has to answer something, and many return all of them. So test what happens when the health check itself is broken. For a repair within seconds, put a load balancer or anycast in front, and use DNS only to choose the region.

**How does GeoDNS know where the user is?** It does not. The authoritative server sees the address of the **resolver**, not of the user. For a small provider this is close enough. A user in India with a company resolver in London gets the London servers.

The extension **EDNS Client Subnet** (ECS, RFC 7871) repairs part of this. The resolver adds a shortened user address to its question, for IPv4 the first 24 bits:

```seq
User 198.51.100.77 -> Resolver: video.example.com?
Resolver -> Authoritative: video.example.com? ECS 198.51.100.0/24
Authoritative --> Resolver: Mumbai address, valid for /24
note: The resolver must keep this answer for this /24 only
```

| | Without ECS | With ECS |
|---|---|---|
| Location is taken from | The resolver | The network of the user |
| Copies in the cache | One per name and type | One per name, type **and network**, so fewer hits |
| Privacy | Your DNS host sees only the resolver | It sees the network of the user |

Google's public resolver sends ECS to servers that support it. Cloudflare's 1.1.1.1 does not, for privacy. So "wrong region" complaints often come from users of one certain resolver. Ask them for the resolver first.

## Service discovery
In Kubernetes a Service gets a name such as `orders.shop.svc.cluster.local` and a stable virtual IP. Callers use the name, and pods (the running copies of the program) come and go behind it. **CoreDNS** is the DNS server inside the cluster.

```graph
node Caller pod 0 0.5
node CoreDNS 1 0
node Service IP 1 1
node orders pod 1 2 0.5
node orders pod 2 2 1.5
Caller pod -> CoreDNS: 1. orders.shop?
Caller pod -> Service IP: 2. connect
Service IP -> orders pod 1
Service IP -> orders pod 2
```

The name gives one virtual IP, and the node's network rules pick a pod for each **connection**. A **headless** Service (`clusterIP: None`) is different: DNS returns the IPs of the pods themselves. Use it when the client must choose the pod, for example for database replicas or gRPC client-side balancing.

## Attacks and defences
| Attack | What happens | Defence |
|---|---|---|
| Cache poisoning | Fake answer stored in a resolver | Random ports and IDs, DNSSEC |
| DDoS on the DNS provider | Names stop resolving | Anycast, second provider |
| Amplification | Small query with a false sender address, large reply to the victim | No open resolvers, rate limits |
| Subdomain takeover | CNAME points to a deleted cloud resource that an attacker claims | Remove stale records |

The amplification attack works because UDP does not check the sender's address. An **open resolver** is one that answers anybody in the world:

```graph
node Attacker 0.5 0 user-x
node Resolver 1 0 1 server
node Resolver 2 1 1 server
node Victim 0.5 2 server
Attacker -> Resolver 1
Attacker -> Resolver 2
Resolver 1 -> Victim
Resolver 2 -> Victim
start Resolver 1: answers anybody
start Resolver 2: answers anybody
step A normal query first. The resolver sends its reply to the address that is written in the query as the sender. | Attacker -> Resolver 1: query | Attacker: sender: own IP
step Now the attacker writes the victim's IP there. With UDP, nobody checks if this is true. | Attacker: !sender: victim
step The attacker sends this small query to many open resolvers at the same time. | Attacker -> Resolver 1: small query | Attacker -> Resolver 2: small query
step The resolvers reply honestly, to the false sender. Large replies hit a victim that never asked. | Resolver 1 -> Victim: large reply | Resolver 2 -> Victim: large reply | Victim: !flooded
step The fix: the resolvers now answer only clients from their own network. | Resolver 1: *own clients only | Resolver 2: *own clients only | Victim: -
step The same queries come again. The resolvers drop them, and the victim gets nothing. | Attacker -> Resolver 1: small query | Attacker -> Resolver 2: small query | *Victim
```

So the attacker sends little, the victim receives a lot, and the victim sees only the addresses of the resolvers.

**DNSSEC** signs records so they can be verified. It does **not** encrypt them. DNS over HTTPS or TLS encrypts the query but does not prove the record is genuine.

## Commands
```bash
dig example.com                    # full answer, with TTL
dig +short example.com MX          # only the values
dig @1.1.1.1 example.com           # ask a chosen resolver
dig +trace example.com             # follow root -> TLD -> authoritative
getent hosts example.com           # what applications see, including /etc/hosts
```

If `dig` works but your app fails, compare with `getent`, because `dig` ignores the hosts file.

`getent hosts` often shows only the IPv6 addresses when a name has both kinds. Use `getent ahosts name` to see the complete list that a normal program receives.

```real
Where: A streaming service with servers in Europe, India and the US. DNS sends each viewer to a near region, sends 5% of users to a new version, and moves everybody away from a region that fails its health checks.
Problem: One region fails at 9 pm. DNS moves all its users to the next region within minutes. That region was built for its own users only, so it slows down and fails as well. The failover made the outage bigger.
Fix: Keep enough free capacity to carry one lost region, or move the traffic in steps with weights, 10% at a time. Turn off optional features first, such as recommendations. Practise the move once a quarter, at a quiet hour.
Story: On 21 October 2016, DDoS attacks hit the DNS provider Dyn, and customers such as PayPal were affected. Dyn estimated up to 100,000 malicious devices, and a large part of the attack traffic came from Mirai botnets. Retries from honest DNS servers added to the load. | https://www.bankinfosecurity.com/botnet-army-up-to-100000-iot-devices-disrupted-dyn-a-9486
```

@@lesson Inside a DNS message
Every DNS query and reply has the same format, with up to five parts.

| Part | Contains |
|---|---|
| Header (12 bytes) | ID, flags, a result code and four counters |
| Question | Name, type (A, MX and so on) and class (IN) |
| Answer | Records that answer the question |
| Authority | Name servers for the zone, or its SOA record |
| Additional | Helpful extras, such as addresses of name servers |

The header is always 12 bytes. Each row below is 32 bits:

```fields
ID:16, Flags and result code:16
Question count:16, Answer count:16
Authority count:16, Additional count:16
```

## A real query, byte by byte
This is a full query for the A record of `www.example.com`. It is only 33 bytes. Two characters are one byte, written in hexadecimal.

```
1a2b                         ID, chosen by the client
0100                         flags: a query, recursion desired
0001 0000 0000 0000          1 question, 0 answer, 0 authority, 0 additional
03 777777                    3 letters: "www"
07 6578616d706c65            7 letters: "example"
03 636f6d                    3 letters: "com"
00                           end of name (the root)
0001 0001                    type A, class IN
```

Notice three things:

- A name is stored as **labels**, each with its length in front. The dots are not sent. One label can have at most 63 characters, because the top two bits of the length byte are reserved (you will see their use below). A full name can have at most 255 bytes.
- The final `00` is the **root**. The full name is really `www.example.com.` with a dot at the end.
- The **ID** links the reply to the query. The client accepts only a reply with the same ID, port and question. Random IDs and random source ports make fake replies hard to guess.

An answer record in the reply looks like this:

```
c00c                         pointer to the name at byte 12
0001 0001                    type A, class IN
0000012c                     TTL = 300 seconds
0004                         4 bytes of data follow
cb00710a                     203.0.113.10
```

The value `c00c` is **name compression**. It says "the same name as at byte 12". Byte 12 is the first one after the header, so this is the name from the question. This saves space.

```fields
c00c name:2, type:2, class:2, TTL:4, length:2, IPv4 address:4
```

That is 16 bytes in total. A normal length byte can never start with two 1 bits, so a byte of `c0` or higher tells the reader "this is a pointer, not a label".

## The flags
| Flag | Meaning | Who sets it |
|---|---|---|
| QR | 0 is a query, 1 is a reply | Both |
| AA | Authoritative answer, not from a cache | Authoritative server |
| TC | Truncated, ask again with TCP | Server |
| RD | Recursion desired: please find the final answer | Client |
| RA | Recursion available: I can do that | Resolver |
| AD | DNSSEC was checked and is valid | Validating resolver |

The 16 flag bits, in the order in which they are sent:

```fields
QR:1, Opcode:4, AA:1, TC:1, RD:1, RA:1, Z:1, AD:1, CD:1, Result code:4
```

In our query the value was `0100`. Only one bit is set: RD.

A resolver sets RD to 0 when it asks root and TLD servers. It wants only what they know. This is the practical difference between a recursive and an iterative query.

## Result codes
| Code | Meaning | Common cause |
|---|---|---|
| NOERROR | No error | Normal. The answer may still be empty |
| NXDOMAIN | The name does not exist, for any type | Typing error, record not created |
| SERVFAIL | The server could not get an answer | Broken delegation, DNSSEC failure, dead name servers |
| REFUSED | The server will not answer you | You asked a server that does not hold the zone |

## NXDOMAIN or an empty NOERROR?
This is a favourite follow-up. Suppose `api.example.com` has an A record but no AAAA record.

- Ask for AAAA: you get **NOERROR with zero answers**, called NODATA. The name exists, but this type does not.
- Ask for `apii.example.com`: you get **NXDOMAIN**. The name does not exist at all.

An empty answer is normal for a site without IPv6. It is not a failure.

```tree
Ask for AAAA of a name
  The name does not exist | NXDOMAIN
  The name exists | NOERROR
    It has an AAAA record | ANSWER: 1 or more
    It has only other records | ANSWER: 0, called NODATA
```

## UDP, TCP and size
The original limit for a UDP reply was 512 bytes. With the **EDNS** extension, the client says how much it can receive. A common value today is 1232 bytes, chosen to avoid fragmentation. If the reply is larger, the server sets TC and the client repeats the question over TCP.

```seq
Client -> Server: UDP query
Server --> Client: reply with TC = 1
Client -> Server: same query over TCP port 53
Server --> Client: full answer
```

> Real failure: a firewall allows UDP 53 but not TCP 53. Most names work. Names with large answers, such as long TXT records or DNSSEC signatures, fail. Always open both.

```real
Where: Every program that opens a connection by name. Browsers, phones, printers and old routers all read the same binary format, and many of them have their own small parser, written long ago and rarely updated.
Problem: After a new verification text is added to a domain, some mail servers can no longer read its `TXT` records. The answer is now larger than one UDP packet, and those networks block DNS over TCP, so the retry never succeeds.
Fix: Test with `dig +tcp` and with `dig +bufsize=1232 +notcp +ignore`, and look for the `tc` flag. Allow TCP 53 in the firewall. Delete old verification texts, because most of them are needed only once, and the answer becomes small again.
Story: On 8 January 2026, a Cloudflare update meant to save memory changed the order of records in answers from 1.1.1.1, so that a `CNAME` could come after the address. The lookup function in glibc expected it first, and many lookups failed until the change was reverted. | https://blog.cloudflare.com/cname-a-record-order-dns-standards/
```

@@lesson Reading dig output line by line
`dig` is the main DNS tool. On Debian and Ubuntu it is in the package `bind9-dnsutils`. On Windows you can use `nslookup` or `Resolve-DnsName`. Here is an example reply.

```
$ dig www.example.com

;; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 41873
;; flags: qr rd ra; QUERY: 1, ANSWER: 2, AUTHORITY: 0, ADDITIONAL: 1

;; OPT PSEUDOSECTION:
; EDNS: version: 0, flags:; udp: 1232
;; QUESTION SECTION:
;www.example.com.              IN    A

;; ANSWER SECTION:
www.example.com.       212     IN    CNAME   edge.example.net.
edge.example.net.      31      IN    A       203.0.113.10

;; Query time: 14 msec
;; SERVER: 192.168.1.1#53(192.168.1.1) (UDP)
;; WHEN: Mon Jan 05 10:15:02 UTC 2026
;; MSG SIZE  rcvd: 90
```

## What to read, in this order
1. **status**: NOERROR, NXDOMAIN, SERVFAIL or REFUSED. This decides what to do next.
2. **ANSWER count**: NOERROR with `ANSWER: 0` means that the name exists but has no record of this type.
3. **flags**: `qr rd ra` without `aa` means the answer came through a resolver, not directly from the zone's own server.
4. **The answer lines**: name, TTL, class, type, value.
5. **SERVER**: who answered. People often forget this and compare answers from two different resolvers.
6. **Query time**: close to 0 to 20 ms often means a cached answer or a near resolver.

You can skip the `OPT` lines. They belong to EDNS, the extension with which both sides say how large a UDP reply may be.

The question line starts with `;` because it is only a comment. It is not an answer.

## What the TTL tells you
Run the same command again after 10 seconds. If the TTL falls from 212 to about 202, you see a **cached** copy counting down. If it stays at a full value such as 300 every time, you are probably asking the authoritative server. Large public resolvers have many separate caches, so their numbers can jump up and down.

In the example, the two records have different TTLs. The A record leaves the cache after 31 seconds, although the CNAME stays longer.

## Ask the source directly
```bash
dig +short NS example.com             # 1. find the name servers
dig @ns1.example.com www.example.com  # 2. ask one of them
```

Now the flags should show `aa`. Compare that answer with your resolver's answer:

| Authoritative | Resolver | Meaning |
|---|---|---|
| New value | Old value | Normal caching. Wait for the TTL |
| Old value | Old value | The change was not saved or published |
| New value | SERVFAIL | Often DNSSEC or delegation trouble |
| Servers disagree | Changes each time | The name servers are not in sync |

## Following the path with +trace
```
$ dig +trace www.example.com        (shortened example)

.                518400  IN  NS  a.root-servers.net.
;; Received 239 bytes from 192.168.1.1#53

com.             172800  IN  NS  a.gtld-servers.net.
;; Received 1170 bytes from a.root-servers.net

example.com.     172800  IN  NS  ns1.example.com.
;; Received 180 bytes from a.gtld-servers.net

www.example.com. 300     IN  A   203.0.113.10
;; Received 60 bytes from ns1.example.com
```

Each block is one step down the tree. If the output stops after the `com.` block, the problem is the delegation or the domain's own servers. Remember that `+trace` **skips your resolver's cache**. So it can work while your users still see an old answer. The opposite also happens: many company firewalls allow port 53 only to the internal resolver. Then `+trace` fails, although normal lookups are fine.

## Useful options
```bash
dig -x 203.0.113.10                   # reverse lookup (PTR)
dig +noall +answer example.com MX     # only the answer lines, with TTL
dig +tcp example.com                  # force TCP
dig +cd example.com                   # do not check DNSSEC
dig +norecurse @1.1.1.1 example.com   # only what is cached, if supported
```

If the normal query gives SERVFAIL but `+cd` gives an answer, DNSSEC validation is failing.

> Common mistake: `dig` does not use the search list by default, and it ignores `/etc/hosts`. An application may therefore find a short name that `dig` cannot. Use `dig +search name` or `getent hosts name` to compare.

```real
Where: A support chat at a hosting company. A customer writes, "my new shop shows the old page". The first useful thing the engineer can ask for is not a screenshot, but the complete text output of one `dig` command.
Problem: The customer says that `dig` is right and the browser is wrong. They argue for an hour. In the end, the output shows `SERVER: 10.8.0.1`: the laptop asks the resolver of the office VPN, and the browser uses a public one over HTTPS.
Fix: Always read who answered before reading what was answered. Ask for three outputs: the default resolver, a public resolver with `@1.1.1.1`, and the authoritative server with `+norecurse`. Compare status, value and TTL side by side, and the place of the error is clear.
```

@@lesson Zones, delegation, glue and zone transfers
## Domain or zone?
A **domain** is a name and everything below it. A **zone** is the part that one set of name servers manages. They are often the same, but not always. If `dev.example.com` is given to another team's name servers, it is a separate zone. It is still inside the domain `example.com`.

```graph
node .com zone 0 0 store
node example.com zone 1 0 store
node dev zone 2 0 store
node www and api 1 1
node test.dev 2 1
.com zone -> example.com zone: NS records
example.com zone -> dev zone: NS records
example.com zone -> www and api: holds
dev zone -> test.dev: holds
```

There are three zones here, and each can be run by a different team. The **domain** `example.com` contains everything from the second box to the right.

## A small zone file
```
$ORIGIN example.com.
$TTL 3600
@     IN SOA  ns1.example.com. admin.example.com. (
              2026010501  ; serial: raise it on every change
              7200        ; refresh: secondaries check this often
              900         ; retry: wait this long after a failed check
              1209600     ; expire: stop answering after this long
              300 )       ; negative caching time
@     IN NS   ns1.example.com.
@     IN NS   ns2.example.com.
ns1   IN A    198.51.100.1
ns2   IN A    198.51.100.2
@     IN A    203.0.113.10
www   IN CNAME example.com.
dev   IN NS   ns1.devteam.example.net.
```

- `@` means the zone name itself.
- A name **without a final dot** gets the zone name added. If you write `www IN CNAME example.com` without the dot, it becomes `example.com.example.com.` This is the classic zone file mistake.
- `admin.example.com.` in the SOA is an email address: `admin@example.com`.
- The negative caching time that resolvers use is the smaller of two numbers: the last SOA value and the TTL of the SOA record.

## Delegation
Delegation means that the parent zone says "ask those servers instead". The last line of the file delegates `dev`. In the same way, the `.com` zone holds NS records that delegate `example.com`.

So NS records exist in **two places**: in the parent (the referral) and in the zone itself (the authoritative copy). They should match. If the parent lists a server that does not answer for the zone, this is a **lame delegation**. Lookups are sometimes slow or fail, because some resolvers try the bad server first.

## Glue records
There is a problem in this example. To find `www.example.com` you must ask `ns1.example.com`. To find the address of `ns1.example.com` you must ask... `ns1.example.com`.

The parent zone solves this circle by storing the address too. That address record is called **glue**.

```seq
Resolver -> .com server: www.example.com?
.com server --> Resolver: NS ns1.example.com
.com server --> Resolver: glue: 198.51.100.1
Resolver -> ns1.example.com: www.example.com?
ns1.example.com --> Resolver: 203.0.113.10
```

Glue is **required** when the name server's name is inside the zone that it serves. It is not required when the domain uses a provider's servers, such as `ns1.provider.net`, because that name can be found separately.

**Real failure**: a team changes the IP of `ns1.example.com` in its own zone but forgets the registrar. The `.com` zone still gives the old glue address, and lookups fail. You update glue at the registrar, often under "host names" or "child name servers".

## Primary, secondary and zone transfer
For reliability, a zone needs at least two name servers on different networks. In the classic design, you edit the **primary**, and the **secondaries** copy from it.

1. The primary changes and its serial number goes up.
2. It sends a NOTIFY message to the secondaries.
3. A secondary asks for the SOA and compares the serial.
4. If the serial is higher, it copies the zone over **TCP**: AXFR is the full zone, IXFR only the changes.

```seq
note: You edit the zone. Serial goes from 01 to 02
Primary -> Secondary: NOTIFY: the zone changed
Secondary -> Primary: SOA?
Primary --> Secondary: serial 02
note: 02 is higher than my 01, so copy
Secondary -> Primary: IXFR or AXFR over TCP
Primary --> Secondary: the new records
```

If the NOTIFY is lost, the secondary still checks by itself after the **refresh** time in the SOA record.

If you change a record but forget the serial, the secondaries keep the old data. Half of your answers are then old.

**Security**: if anyone may request AXFR, an attacker gets a full list of your hosts. Allow it only for your secondaries, by IP and with a shared key (TSIG). Test with `dig @ns1.example.com example.com AXFR`. A stranger should see "Transfer failed".

Many managed DNS services use their own replication, so you never see zone transfers.

## Reverse zones
A reverse lookup uses a special name. The IP `203.0.113.10` becomes `10.113.0.203.in-addr.arpa`, with a PTR record. The order is reversed because DNS puts the most general part last. IPv6 uses `ip6.arpa`.

The **owner of the IP range** controls this zone, normally your cloud or internet provider. You cannot create a working PTR record in your own `example.com` zone.

## Split-horizon DNS
The same name can give different answers to different people. Inside the company, `app.example.com` gives `10.0.5.9`. Outside, it gives `203.0.113.10`. A private zone in a cloud VPC works like this.

```graph
node Office laptop 0 0 user
node Internal DNS 1 0 store
node 10.0.5.9 2 0
node Home user 0 1 user
node Public DNS 1 1 store
node 203.0.113.10 2 1
Office laptop -> Internal DNS: app?
Internal DNS -> 10.0.5.9: private
Home user -> Public DNS: app?
Public DNS -> 203.0.113.10: public
```

> Trap: a private zone for `example.com` hides the whole public zone from machines inside. If `www` exists only in the public zone, it returns NXDOMAIN internally.

```real
Where: A university with one domain and many departments. The central team runs `example.edu`, and it delegates `physics.example.edu` to the physics department, which manages its own servers and names without asking anyone.
Problem: The physics team replaces its two name servers and tells nobody. The parent zone still lists the old ones, and one of them is gone. Now lookups under `physics` sometimes take seconds, and only some students complain.
Fix: Compare the `NS` records in the parent with those in the child zone, and ask every listed server directly for the `SOA`. Correct the parent first. Then run this comparison every day as a small job that sends an alert.
Story: For about four and a half years, one of the five name servers listed for a MasterCard domain ended in `akam.ne` instead of `akam.net`. A researcher noticed it, registered the wrong domain himself for 300 dollars so that no attacker could, and reported it. MasterCard corrected the name in January 2025. | https://krebsonsecurity.com/2025/01/mastercard-dns-error-went-unnoticed-for-years/
```

@@lesson The client side: resolv.conf, search domains, Kubernetes ndots and DHCP
Many "DNS problems" are not in DNS servers. They are in how the client asks.

## /etc/resolv.conf
```
nameserver 10.0.0.2
nameserver 10.0.0.3
search corp.example.com example.com
options timeout:2 attempts:2 ndots:1
```

- **nameserver**: servers to ask, in order. glibc, the C library behind most Linux programs, uses at most three. The second is used only if the first does not answer or returns a server error such as SERVFAIL. It is **not** asked when the first says NXDOMAIN.
- **search**: suffixes to try for short names. `ssh db1` can become `db1.corp.example.com`.
- **timeout** and **attempts**: how long to wait for one server, and how many rounds to make. The glibc defaults are 5 seconds and 2. So without this option, if the first server is dead, **every lookup waits 5 seconds** before the second is tried. In the file above it would wait 2. This explains many "the app is slow by exactly 5 seconds" problems.
- **ndots**: explained below.

What one lookup looks like with the default timeout when the first server is dead:

```timeline
unit s
10.0.0.2: 0-5! no reply, waiting for the timeout
10.0.0.3: 5-6 answer
```

The real answer takes only some milliseconds. The wait repeats for the next lookup, because glibc does not remember that the first server is dead. `options rotate` or a local cache such as systemd-resolved reduces the problem.

On many Linux systems this file is generated, and your edit disappears later. If it shows `127.0.0.53`, systemd-resolved is running. Use `resolvectl status` to see the real servers.

## ndots in detail
`ndots:n` means: if a name has **fewer than n dots**, try the search list first. Otherwise, try the name as written first.

In Kubernetes a pod normally gets a file like this one:

```
nameserver 10.96.0.10
search web.svc.cluster.local svc.cluster.local cluster.local
options ndots:5
```

The pod is in the namespace `web`. What happens for the external name `api.example.com`? It has 2 dots, which is fewer than 5, so the search list goes first:

```
1. api.example.com.web.svc.cluster.local    NXDOMAIN
2. api.example.com.svc.cluster.local        NXDOMAIN
3. api.example.com.cluster.local            NXDOMAIN
4. api.example.com                          answer
```

Each step usually asks for both A and AAAA. That is **8 queries** to get one address. With heavy traffic this overloads CoreDNS and adds delay.

Why was 5 chosen? So that short internal names work. From the namespace `web`, the name `orders` finds a service in the same namespace. The name `orders.shop` finds the service `orders` in the namespace `shop`, at step 2.

Ways to reduce the queries:

1. Write a final dot: `api.example.com.` It is then a full name, and the search list is not used. Some HTTP libraries do not like it in a URL, so test it.
2. Set a lower value in the pod:

```yaml
spec:
  dnsConfig:
    options:
      - name: ndots
        value: "2"
```

3. Run NodeLocal DNSCache, which keeps a cache on every node (every machine of the cluster).
4. Reuse HTTP connections, so that you need fewer lookups at all.

## Which DNS policy does a pod use?
If you set nothing, it is `ClusterFirst`: cluster names are answered by the cluster DNS, and other names are forwarded. Confusingly, the policy called `Default` is **not** the default. It copies the settings of the node. A pod with `hostNetwork: true` needs `ClusterFirstWithHostNet` to find cluster services.

## Caches between your code and the server
| Place | Clear or check it |
|---|---|
| Browser | Restart it, or use its internal DNS page |
| Application runtime | Restart or change a setting. Java has `networkaddress.cache.ttl`. "What your language does with a name: glibc, musl, Java, Go, Node and Python" compares the runtimes |
| Proxy | By default, Nginx resolves a fixed upstream name only when it starts or reloads. Since version 1.27.3 the open source build also has a `resolve` option that follows changes |
| Windows | `ipconfig /flushdns` |
| systemd-resolved | `resolvectl flush-caches` |
| Recursive resolver | Wait for the TTL. Some public ones have a purge page |

Also, an open connection does not notice a DNS change. A database pool keeps using the old IP until the connection closes. Set a maximum connection lifetime.

## DHCP and DNS together
DHCP is the service that gives a device its IP address and other settings when it joins a network. People mix up DHCP and DNS because both are "network settings".

| | DHCP | DNS |
|---|---|---|
| Question | Which address may I use? | Which address does this name have? |
| When | On joining a network, then on renewal | Before most new connections |
| Ports | UDP 67 and 68 | UDP and TCP 53 |
| Scope | Local network | Worldwide |

They meet at one point: DHCP tells the client **which DNS server to use**. So a wrong DHCP setting can break DNS for a whole office. In some company networks, DHCP also creates a DNS record for each new device. This is called dynamic DNS update.

> Quick test: if `dig @1.1.1.1 example.com` works but `dig example.com` does not, the problem is your configured resolver, not the domain.

```real
Where: A shop in Kubernetes with sixty small services. They find each other with short names such as `orders`, and the search list in `/etc/resolv.conf` turns these into full names without any code.
Problem: On a sale evening, the service that calls an outside payment API becomes slow, and CoreDNS uses all its CPU. Every call opens a new connection and looks up the same name again, and three useless lookups come before the right one.
Fix: Reuse connections with a keep-alive agent, so that most calls need no lookup. Set `ndots` to 2 for this service. Give CoreDNS enough memory, spread its pods over several nodes, and alert on its latency and on its restarts.
Story: On 7 January 2019, Zalando's product pages returned many errors for more than an hour. Retries caused a wave of DNS lookups, which the `ndots` setting multiplied, and the CoreDNS pods with a limit of `100Mi` ran out of memory again and again. | https://github.com/zalando-incubator/kubernetes-on-aws/blob/dev/docs/postmortems/jan-2019-dns-outage.md
```

@@lesson Setting up a domain from zero, step by step
Interviewers like this question because it connects everything: "You bought a domain. How do you get a secure website and email on it?"

## Who does what
- **Registry**: runs a top level domain, such as `.com`.
- **Registrar**: the company that sells you the name and informs the registry.
- **DNS host**: runs the authoritative name servers. It can be the registrar or another company.
- **Web host**: runs your application.

These can be four different companies. "Where do I change it?" is often the hardest part of a real incident.

The arrows below show who gives information to whom when you make a **change**. A **lookup** is different: it goes to the registry's servers and then to the DNS host. The registrar's website is never asked during a lookup.

```graph
node You 0 0.5 user
node Registrar 1 0
node .com registry 2 0 store
node DNS host 1 1 store
node Web host 2 1
You -> Registrar: buy, set NS
Registrar -> .com registry: NS records
You -> DNS host: create records
DNS host -> Web host: A record
```

## Step 1: register and protect
Buy `example.com`. Turn on automatic renewal, two-factor login and the transfer lock, which stops others from moving the name to another registrar. An expired domain stops the website and the email together.

## Step 2: create the zone and point to it
Create the zone at your DNS host. It gives you name servers, for example `ns1.dnshost.example` and `ns2.dnshost.example`. Enter these at the **registrar**. The registry then puts the NS records into `.com`.

Create all records **before** you change the name servers. The delegation in `.com` has a TTL of 48 hours, so some resolvers may keep asking the old name servers for up to two days. Keep both zones the same during that time.

## Step 3: add the web records
```
example.com.         300   A      203.0.113.10
example.com.         300   AAAA   2001:db8::10
www.example.com.     300   CNAME  example.com.
```

Use a short TTL at first, and raise it when everything is stable. Add AAAA only if the server really works over IPv6. A broken AAAA record causes delays or errors for some users only.

## Step 4: get a certificate
A website needs a certificate for HTTPS. The company that signs it, the certificate authority, must first check that you control the name. ACME is the protocol that automates this, and Let's Encrypt uses it. There are two common ways:

| Challenge | You prove control by | Good for |
|---|---|---|
| HTTP-01 | Serving a file on port 80 | One public web server |
| DNS-01 | Creating a TXT record at `_acme-challenge` | Wildcards, internal servers |

A wildcard certificate such as `*.example.com` needs a DNS based challenge with Let's Encrypt, not HTTP-01. You can also limit which authorities may issue certificates:

```
example.com.   3600  CAA  0 issue "letsencrypt.org"
```

If a CAA record exists and your authority is not in it, issuing fails.

## Step 5: add email
```
example.com.                 MX   10 mail1.mailhost.example.
example.com.                 MX   20 mail2.mailhost.example.
example.com.                 TXT  "v=spf1 include:_spf.mailhost.example -all"
sel1._domainkey.example.com. TXT  "v=DKIM1; k=rsa; p=MIIB..."
_dmarc.example.com.          TXT  "v=DMARC1; p=none; rua=mailto:dmarc@example.com"
```

- An MX value must be a **name**, not an IP address, and that name should not be a CNAME.
- Use **one** SPF record only. Two SPF records make the check fail. Join them into one.
- Start DMARC with `p=none`, read the reports, then move to `quarantine` or `reject`.
- If you run your own mail server, ask the IP owner to set a PTR record.

How the receiving server uses these records when a message arrives:

```seq
Sending server -> Mail receiver: message from example.com
Mail receiver -> DNS: SPF: may this IP send?
DNS --> Mail receiver: list of allowed senders
Mail receiver -> DNS: DKIM: key of sel1?
DNS --> Mail receiver: public key, to check the signature
Mail receiver -> DNS: DMARC: what if it fails?
DNS --> Mail receiver: p=none, quarantine or reject
```

SPF often breaks when a message is **forwarded**, because the IP changes. The DKIM signature usually survives. That is why you want both.

## Step 6: verify each layer
```bash
dig +short NS example.com                  # delegation is right
dig @ns1.dnshost.example example.com       # authoritative answer
dig +short example.com @1.1.1.1            # a public resolver sees it
dig +short MX example.com                  # mail
curl -sI https://example.com               # certificate and web server
```

## Step 7: DNSSEC, if you use it
DNSSEC signs your records, so that resolvers can detect false ones. Turn on signing at the DNS host, then add the **DS record** at the registrar. It is a fingerprint of your key, and the parent zone publishes it. The order matters in both directions. If you move to a new DNS host and leave the old DS record at the registrar, resolvers that check DNSSEC return SERVFAIL. The safe simple way is to remove the DS record, wait for its TTL to end, move, and then sign again.

## Common mistakes
1. Editing records at the registrar, when the name servers point to another company. The change has no effect.
2. Typing the full name in a form that adds the domain itself. The result is `www.example.com.example.com`.
3. Forgetting old records for services you deleted. This allows a subdomain takeover.
4. Moving the website and forgetting the MX and TXT records, so that email stops.

> Follow-up question: "How do you manage this in a team?" Keep the records in code (Terraform or similar), review changes, and limit who can log in to the registrar.

```real
Where: A two-person startup on the day before launch. They bought the domain at one company, host the app at a second and the mail at a third, and now all three must fit together through a handful of records.
Problem: Two years later, the site and all email stop on a Sunday. The credit card on the registrar account had expired, the renewal failed, and the warnings went to the address of a colleague who has left.
Fix: Renew for several years, turn on automatic renewal and a transfer lock, and send the notices to a shared mailbox. Do not use a mailbox on the same domain. Monitor the expiry date from outside, with an alert 60 days before.
Story: On 16 April 2025, Zoom was unreachable for almost two hours although its servers and its DNS worked. The registry had blocked the domain `zoom.us` after a communication error with the registrar. Afterwards a registry lock was added, and users with problems were told to clear their DNS cache. | https://www.zoomstatus.com/incidents/pw9r9vnq5rvk
```

@@lesson DNS troubleshooting playbook
## Three questions first
Before you type any command, find out:

1. **Who** is affected? One machine, one office, one country, or everyone?
2. **Which names**? One record, the whole domain, or all domains?
3. **What changed**, and when? A record, a name server, a firewall, a deployment?

The answers point to a place:

| Pattern | Look first at |
|---|---|
| One machine, all names | Its resolver settings, VPN, hosts file |
| One machine, one name | Local cache or hosts file |
| One office, all names | The office resolver, or DHCP settings |
| Everyone, one record | The zone: typing error, deleted record |
| Everyone, whole domain | Expired domain, delegation, DNSSEC, DNS host |
| Some users, random | Name servers out of sync, or old caches |

## Then follow the path
```flow
App > OS and hosts file > Resolver > Parent zone > Authoritative
```

```bash
getent hosts app.example.com            # what the application sees
dig app.example.com                     # through your resolver
dig @1.1.1.1 app.example.com            # through another resolver
dig +trace app.example.com              # from the root down
dig @ns1.example.com app.example.com    # from the source
```

The first step that gives a wrong answer shows where to look.

The status is the fastest clue. This is the tree I would draw on a whiteboard:

```tree
dig name
  NXDOMAIN | the name does not exist
    Authoritative server has it | negative caching, wait
    Authoritative server does not | typing error or wrong zone
  SERVFAIL | the resolver got no usable answer
    Works with +cd | DNSSEC problem
    Still fails with +cd | dead name servers or bad delegation
  NOERROR, but ANSWER: 0 | wrong record type
  NOERROR with an address | DNS is done, test TCP and TLS next
  Timeout | firewall, or the resolver is down
```

## Scenario 1: "I changed the record, but some users see the old site"
The authoritative server gives the new IP. The office resolver gives the old IP with a TTL of 2,900. This is normal caching. Nothing is broken, and the old answer will leave that cache within 2,900 seconds.

What to do: keep the old server running, or make it forward to the new one. What not to do: change the record again and again. For next time, lower the TTL first.

## Scenario 2: SERVFAIL for the whole domain
The website is healthy by IP. `dig example.com` gives SERVFAIL, but `dig +cd example.com` gives an answer. So DNSSEC validation fails. Yesterday the team moved to a new DNS host.

Cause: the registrar still holds the old DS record. This is the fingerprint of the old signing key, and it does not match the new keys. Fix: replace the DS record or remove it, then wait for its TTL.

If `+cd` also fails, look at the delegation. Compare the NS records in the parent with the servers that really work, and ask each one directly.

## Scenario 3: it works, then fails, then works
You run this and see a pattern:

```bash
for ns in $(dig +short NS example.com); do
  echo "$ns $(dig +short @$ns example.com SOA)"
done
```

Example output:

```
ns1.example.com. ns1.example.com. admin.example.com. 2026010502 7200 900 1209600 300
ns2.example.com. ns1.example.com. admin.example.com. 2026010501 7200 900 1209600 300
```

The serial numbers are different. ns2 did not copy the latest zone. Check that ns2 can reach ns1 on TCP 53, and that ns1 allows the transfer.

## Scenario 4: lookups take exactly 5 seconds
The answer is correct but slow. Five seconds is the default glibc timeout, so the first try got no reply. Test each server in `/etc/resolv.conf` separately with `dig @server`. One is probably dead or blocked. In Kubernetes, also check for lost UDP packets, the load on CoreDNS, and the ndots setting. A packet trace of exactly this case is in "What your language does with a name: glibc, musl, Java, Go, Node and Python".

## Scenario 5: the browser fails but dig works
- The browser may use **DNS over HTTPS** to a different resolver, which does not know your internal names.
- The hosts file may contain an old entry. `dig` ignores it, the browser does not.
- DNS may be fine. Read the browser error: a certificate or connection error is a different layer.

## Scenario 6: a new record gives NXDOMAIN
Did you, or a monitor, look up the name before you created it? Then the negative answer is cached. Ask the authoritative server. If it has the record, wait for the negative TTL. If it does not, check that you edited the correct zone. Look for `name.example.com.example.com`.

## During an incident
1. If a recent change caused it, undo it first and study it later.
2. Say how long recovery takes. It depends on the TTL that was already cached, not on the new one.
3. Keep a copy of the zone, so that deleted records can be restored quickly.
4. Afterwards, add monitoring: lookups from several places, the domain expiry date, and equal SOA serials.

> A good interview habit: say what each result would tell you before you run the command. "If the authoritative server is right and the resolver is wrong, it is caching."

```real
Where: The on-call phone of an online shop at 2 am. The alert says only "site unreachable", and the engineer needs to know within a few minutes whether the name, the network or the application is at fault.
Problem: Checks from the office are green and customers still complain. Two of the four name servers have an old copy of the zone, so half of all lookups give an address that is no longer used. Every test has a chance to look fine.
Fix: Ask each authoritative server by itself for the `SOA` record and for the affected name, in a loop. Remove the servers with an old serial from the set or repair their transfer. Then add this loop to the monitoring, with an alert when the serials differ.
```

@@lesson DNSSEC, DoT and DoH: what each one protects
In classic DNS, others can read your questions, and nobody can prove that an answer is genuine. **DNS over TLS** (DoT) and **DNS over HTTPS** (DoH) solve the first problem, and **DNSSEC** solves the second. Interviewers like to mix these three, but they work on different parts of the path.

```graph
node Laptop 0 0 user
node Resolver 1 0
node Authoritative 2 0 store
Laptop -> Resolver: DoT or DoH: private
Authoritative -> Resolver: DNSSEC: signed
```

- **DoT** (port 853) and **DoH** (port 443) encrypt the first part, between you and the resolver. People on the Wi-Fi cannot read or change the queries.
- **DNSSEC** signs the data itself. The resolver can check that the records are the ones the zone owner published.

| Question | DoT or DoH | DNSSEC |
|---|---|---|
| Can the Wi-Fi owner read my queries? | No | Yes |
| Can the resolver read my queries? | Yes | Yes |
| Can the resolver give me a false answer? | Yes | Only if I do not check the signatures myself |
| Is a forged authoritative answer detected? | No | Yes |

DoT is easy to see and block, because it has its own port. DoH looks like other web traffic. That is good for privacy, but a company loses its DNS filters and internal names when a browser uses an outside DoH resolver.

## The chain of trust
A signature is useful only if you trust the key. In DNSSEC, each parent confirms the key of its child.

```graph
node Root key 0 0
node .com key 1 0
node example.com key 2 0
node A record 2 1 store
Root key -> .com key: DS, signed
.com key -> example.com key: DS, signed
example.com key -> A record: RRSIG
```

| Record | Holds |
|---|---|
| DNSKEY | The public keys of the zone |
| RRSIG | A signature for a set of records |
| DS | A hash of the child's key, stored in the **parent** |
| NSEC, NSEC3 | Signed proof that a name does not exist |

To check `www.example.com`, the resolver goes down the chain: the root signs the DS of `.com`, `.com` signs the DS of `example.com`, and the key of `example.com` signs the A record. One broken link means SERVFAIL. This check is called **validation**.

Where does the chain begin? The root key is already installed in the resolver. It can change: on 11 October 2026 a new root key (tag 38696) began to sign, in place of the one from 2017. Resolvers that update their keys automatically noticed nothing. A resolver in an old image with only the old key answers SERVFAIL for **every** name, so check this in appliances and containers that are never updated.

Many zones use two keys. The **key signing key** (KSK) signs only the key set, and its hash is the DS in the parent. The **zone signing key** (ZSK) signs the records. You can then change the ZSK often, without asking the parent.

## Changing a provider without breaking the chain
The new DNS host signs with a different key, which does not match an old DS in some cache. So you take the domain out of the chain for some days:

```timeline
unit days
DS in the parent: 0-1 old DS; 1-6 removed; 6-8 new DS
DS in caches: 0-2 old DS; 2-6 none, so unsigned; 6-8 new DS
NS in the parent: 0-2 old host; 2-8 new host
Old DNS host: 0-5 keep it answering
step 0 Normal: the old host signs the zone, and the DS in the parent matches its key.
step 1 You remove the DS from the parent. Caches may hold it for one more day, so the old host must keep signing.
step 2 The last cached DS is gone. Now the zone counts as unsigned, and you can change the name servers.
step 4 The old NS records lived for two days in caches. From now on, all resolvers ask the new host.
step 5 After one more day for safety, the old host can be switched off.
step 6 The new host has signed the zone, and its DS goes into the parent. The chain is complete again.
```

Here the DS record has a TTL of one day and the NS records of two days. The rule is: remove the DS, wait until every cached DS has expired, and only then move. A zone without a DS is treated as unsigned, and unsigned zones still resolve. A zone with a **wrong** DS does not.

> Follow-up: *if DNSSEC is good, why do many domains not use it?* It adds work and risk. A mistake takes the whole domain offline for people whose resolver validates. HTTPS already protects users from most results of a false answer. It gives more value for email, and for data in DNS that no other system checks.

```real
Where: A domain of a tax office. Citizens must be sure that a letter and a website really come from it, so the zone is signed, and mail servers can check its records before they trust a message.
Problem: The keys are changed on a Friday, and on Saturday some citizens get "server not found" while others see no problem. Only resolvers that validate reject the answers, because the `DS` record in the parent still describes the old key.
Fix: Let the DNS provider do key changes automatically. For a manual change, publish the new key first, wait for the caches, change the `DS`, wait again, and only then remove the old key. Watch the domain with a validating resolver, not only with your own.
Story: On 30 September 2021, Slack turned on DNSSEC, and a fault with wildcard records made some names look missing. Slack removed the DS record and stopped signing, but resolvers kept the DS for up to 24 hours and now rejected all answers. Less than 1% of its users were affected. | https://slack.engineering/what-happened-during-slacks-dnssec-rollout/
```

@@lesson After the answer: IPv4 or IPv6, HTTPS records and uneven load
The resolver has returned some addresses. Which one does the client use? This question separates people who know the diagram from people who have debugged it.

## Two address families
For a site with both A and AAAA records, the client asks for both, normally at the same time. IPv6 is usually preferred. But some networks have broken IPv6: the address exists, and packets disappear. If the client waited for the full TCP timeout, the page would hang for a long time.

Browsers therefore use **Happy Eyeballs**. They start with IPv6, wait a short time (the standard recommends 250 ms), and then also try IPv4. The first connection that succeeds wins.

```timeline
unit ms
IPv6 try: 0-300! no answer, then cancelled
IPv4 try: 250-300 wins
Page data: 300-600 loads over IPv4
step 0 The browser tries IPv6 first. In this network the packets disappear, but the browser cannot know that yet.
step 250 Still no answer. The browser keeps the first try open and starts a second one over IPv4.
step 300 IPv4 connects after 50 ms and wins. The browser cancels the IPv6 try and asks for the page.
step 600 The page is there. The broken IPv6 cost 250 ms, not the many seconds of a full TCP timeout.
```

So a user with a browser sees a small delay. A simple program that tries the addresses **one after another** may wait many seconds. This is a common reason for "it is fast in the browser and slow in my script". Compare `curl -4` with `curl -6` to prove it.

## Several A records
If a name has three A records, the resolver returns all three, and many servers change the order each time. Clients often take the first. This gives rough balancing, with two weak points. First, the load is uneven: one cached answer can serve thousands of users of one provider. Second, an answer may still contain a dead server. Browsers normally try the next address. Many programs do not.

## What the HTTPS record adds
HTTP/3 runs over QUIC, a transport on top of UDP, and not over TCP. How does a browser know that a site supports it? Without the HTTPS record, it finds out only after it has connected once with TCP and read the `Alt-Svc` header. The **HTTPS record** (type 65) says it in DNS:

```
example.com.  300  IN  HTTPS  1 . alpn="h3,h2" ipv4hint=203.0.113.10
```

```seq
Browser -> Resolver: A, AAAA and HTTPS of example.com?
Resolver --> Browser: addresses, and "h3 works here"
Browser -> Server: QUIC handshake on UDP 443, no TCP first
Server --> Browser: response over HTTP/3
```

- `1` is the priority, and `.` means "this same name".
- `alpn` lists the protocols that the server supports.
- With priority `0` the record is an alias, and it is allowed at the zone apex. A CNAME is not. Clients that do not know the record ignore it, so you still need A and AAAA.
- It can also carry the key for **Encrypted Client Hello**, which hides the site name in the TLS handshake.

## What the application should do
1. Try the next address when one fails, with a short connect timeout.
2. Resolve the name again when it reconnects. Do not store the IP forever.
3. Limit the life of pooled connections, so that new servers receive traffic.

> Follow-up: *you add a fourth server to DNS, and it gets no traffic for an hour. Why?* Resolvers still have the old answer, and clients keep their open connections. Both must end first.

```real
Where: A weather app on phones around the world. Some mobile networks give IPv6 only, some homes have only IPv4, and many have both, so the app must work with whatever addresses the lookup returns.
Problem: A nightly script that downloads data takes four minutes instead of ten seconds, and the browser on the same machine is fast. The server's `AAAA` record points to a machine whose IPv6 firewall drops everything, and the script waits for a timeout each time.
Fix: Prove it with `curl -4` and `curl -6` on the same address. Repair the firewall or remove the `AAAA` record until it works. Add an IPv6 check to the monitoring, because browsers hide this fault and the graphs stay green.
```

@@lesson Mock interview: DNS
Read the question, answer it aloud, then compare. Each chain starts easy and goes deeper, as a real interviewer would do.

## Chain 1: a name that does not load
**A user types www.example.com. What happens before the first TCP packet to the website?**

The browser checks its own cache, then asks the operating system, which checks its cache and the hosts file. If nothing is found, the stub resolver asks the recursive resolver. If that has no cached answer either, it goes from the root to `.com` to the authoritative server. The address comes back with a TTL.

**You said the resolver asks the root. Does that happen for every new domain?**

No. The referral to `.com` is cached for two days. For a new `.com` domain the resolver normally starts at the `.com` servers. The root is asked only for a top level domain that is not in the cache.

**How does the resolver know the address of the root servers, if it needs DNS to find addresses?**

It has a small built-in list, the root hints file. When it starts, it asks one of these servers for the current list.

**And how does the laptop know the address of the resolver?**

From DHCP, or from a manual setting. It is an IP address, not a name, for the same reason.

**Weak answer:** "DNS converts a name to an IP", with no word about caches or who asks whom.

## Chain 2: the migration
**We move api.example.com to a new IP on Saturday. The TTL is one day. What is your plan?**

On Thursday I lower the TTL to 60 seconds. After one full day, no cache holds the long TTL. On Saturday I test the new server with `curl --resolve`, change the record, and watch the traffic on both servers.

**It is Saturday, and you find that nobody lowered the TTL. Do you change the record?**

If the old server can stay up, yes. For one day some users go to the old one and some to the new one. If both use the same database, this is fine. If not, I make the old server a proxy to the new one, or I move the date.

**Three days later, 2% of the traffic still goes to the old IP. Who is it?**

Not normal caching, because the TTL is long over. I look at the client IPs and user agents in the old server's log. Usual cases are a partner with the IP in its configuration, a long-running process that resolved the name once, and bots.

**When do you switch off the old server?**

When the rest is known and has been contacted. I might first return errors for a short, announced time, to find clients that nobody knew about.

**Weak answer:** "Wait 48 hours for propagation." It names no reason for the number, and it does not say how to check.

## Chain 3: DNS as a load balancer
**Can we skip the load balancer and put four A records in DNS?**

It works for simple cases, but DNS does not know the load, and it does not see a dead server without health checks.

**We add health checks, so dead servers are removed. Is it good now?**

Better, but cached answers still contain the dead server until the TTL ends. With 30 seconds of detection and a TTL of 60, some users fail for about 90 seconds.

**Then set the TTL to 1 second.**

The query load goes up, each page gets slower, and some resolvers and clients use their own minimum. It also makes us depend on the DNS provider every second. An outage there would hit all users almost at once.

**So what do you suggest?**

DNS chooses the region, with a TTL of about a minute. Inside a region, a load balancer with a stable IP checks the servers every few seconds and removes a dead one quickly. For fast failover between regions, use anycast.

**Weak answer:** "DNS round robin balances the load equally." It does not, because one cached answer can serve thousands of users.

## Chain 4: the pod that is slow
**A service in Kubernetes calls api.partner.com. Each call has 20 ms extra, and CoreDNS is busy. What do you check?**

First whether each call opens a new connection. If so, each call also needs a lookup. Then I read `/etc/resolv.conf` in the pod and look at `ndots`.

**It says ndots:5. What does that do here?**

The name has two dots, so the resolver first tries it with the three cluster suffixes. All three fail. With A and AAAA, this is eight queries instead of two.

**Why not set ndots to 1 for the whole cluster?**

Then a name such as `orders.shop` is first tried as written, as an internet name. It fails and only then uses the search list. So internal calls get slower, and internal names leak to outside servers. I would set `ndots: 2` for pods that mostly call external names, and test it.

**You fix it, but the first call after a quiet time is still slow.**

That is the cost of a new connection: DNS, TCP and TLS. A connection pool with keep-alive helps. The lookup itself is then rare.

**Weak answer:** "Add more CoreDNS replicas." It may help the load, but six of the eight queries are useless.

## Chain 5: security
**What stops me from sending a fake DNS reply to a resolver?**

The reply must match the query ID, the source port, the question and the server's address, and it must arrive before the real one. The ID and the port are random, so there are roughly 16 bits for each, over 4 billion combinations at best.

**I can send many packets. Is that enough protection?**

It makes the attack hard, not impossible. There were attacks that reduced the work, for example by finding the port with side channels. DNSSEC closes the hole, because a fake record has no valid signature.

**Our domain has DNSSEC. Can an attacker still send our users to a wrong server?**

Yes, for users whose resolver does not validate. Also if the attacker logs in to our registrar or DNS account, because then the wrong record is signed correctly. So I would use two-factor login, a registry lock for important names, and alerts on changes.

**And if it happens in spite of that, does HTTPS save us?**

Partly. With only a false answer in one cache, the attacker has no certificate, so the browser shows an error. With control of our real DNS, the attacker can pass a DNS-01 challenge and get a valid certificate. Certificate Transparency monitoring would show us the new certificate.

**Weak answer:** "DNSSEC encrypts DNS." It signs. It does not encrypt.

@@lesson DNS in the cloud and in Kubernetes, end to end
In a real job you often have three DNS systems at once: one in the cluster, one in the cloud network and the public one. The cloud network is called a **VPC** (virtual private cloud): a private network of your own inside the cloud. A good interview answer follows a name through all of them.

## Who answers which name?
| Name | Answered by | Seen from |
|---|---|---|
| `orders.shop.svc.cluster.local` | CoreDNS in the cluster | Pods only |
| `db.int.example.com` | Private zone of the cloud | The VPCs it is attached to |
| `app.corp.example.com` | The company's own DNS server | Office and VPN |
| `api.partner.com` | Public DNS | Everywhere |

```graph
node Pod 0 0
node CoreDNS 0 1
node VPC resolver 0 2
node Company DNS 1 2 store
node Private zone 1 3 store
node Public DNS 1 4 store
Pod -> CoreDNS: every lookup
CoreDNS -> VPC resolver: other names
VPC resolver -> Company DNS: corp.example.com
VPC resolver -> Private zone: int.example.com
VPC resolver -> Public DNS: the rest
```

## Step 1: CoreDNS
CoreDNS reads a small configuration, the Corefile. This is a shortened form of the Kubernetes default:

```
.:53 {
    kubernetes cluster.local in-addr.arpa ip6.arpa {
        ttl 30
    }
    forward . /etc/resolv.conf
    cache 30
    loop
    reload
}
```

- `kubernetes`: names under `cluster.local` are answered from the Kubernetes API. When a Service is created, its name works after a moment, without a zone file.
- `forward`: everything else goes to the servers that the node uses.
- `cache 30`: answers are kept for up to 30 seconds.

What a name returns depends on the kind of Service:

| Service | Answer |
|---|---|
| Normal (`ClusterIP`) | One virtual IP |
| Headless | The IPs of all ready pods |
| `ExternalName` | A `CNAME` to a name outside |
| StatefulSet pod | `db-0.db.shop.svc.cluster.local`, one fixed name per pod |

## Step 2: the resolver of the cloud network
In AWS, each VPC has a built-in resolver. Its address is the base of the VPC range plus two: for `10.20.0.0/16` it is `10.20.0.2`. It looks for private zones that are attached to the VPC first, and then in public DNS.

**Private zone**: the same idea as split-horizon DNS. `db.int.example.com` gives `10.20.64.8` inside, and does not exist outside. Two settings of the VPC must be on: DNS support and DNS host names.

**Company names**: an *endpoint* is a door of the VPC, here for DNS questions. An *outbound endpoint* with a rule sends `corp.example.com` to the DNS server in the office. An *inbound endpoint* does the opposite. The office asks it for private zone names. Asking the "plus two" address directly from the office is not supported.

**Private endpoints use DNS too.** An *interface endpoint* gives a cloud service, such as the queue service, a private address inside your VPC. After you create one with private DNS, the usual public name of the service returns a private address inside the VPC. The code does not change.

## A limit that surprises people
AWS allows **1,024 packets per second** from one network interface to the resolver, and this limit cannot be raised. The time and metadata services share it. Above it, queries are dropped, so the symptom is "some lookups time out, at busy times only".

Now combine this with Kubernetes:

- Suppose that pods do 600 lookups of different outside names each second. Each needs A and AAAA, so CoreDNS forwards 600 × 2 = **1,200 queries**.
- With two CoreDNS pods on **one** node, all 1,200 leave through that node and exceed the limit.
- With the two pods on two nodes, each sends about 600.

```bars
Limit per interface: 1024 queries/s
Both pods on one node: 1200 queries/s
Two nodes, each: 600 queries/s
```

The three failed lookups that `ndots:5` causes end in `cluster.local`, so CoreDNS answers them itself. They cost CPU in CoreDNS, but they do not count towards this limit. Knowing this difference shows that you understand the path.

## Records that create themselves
Writing records by hand does not fit a cluster in which services come and go. **ExternalDNS** is a controller that watches Services and Ingresses and creates the matching records at the DNS provider.

```seq
Developer -> Kubernetes API: Ingress for shop.example.com
ExternalDNS -> Kubernetes API: what has changed?
ExternalDNS -> DNS provider: A record and TXT owner mark
note: The TXT record says which cluster owns the name
```

Give each cluster its own owner ID, or two clusters may fight over one name. Start with the policy `upsert-only`, which never deletes records, and use `--dry-run` to see the plan.

## Finding the broken step
```bash
kubectl run t --rm -it --restart=Never --image=busybox:1.36 -- sh   # a pod to test from
nslookup orders.shop.svc.cluster.local      # 1. does CoreDNS know the service?
nslookup db.int.example.com                 # 2. does the private zone answer?
nslookup example.com                        # 3. does forwarding work?
cat /etc/resolv.conf                        # which server and which search list?
```

- Only 1 fails: wrong namespace or name, or no such Service.
- Only 2 fails: the zone is not attached to this VPC, or the name exists only in the public zone.
- 1 works, 2 and 3 fail: CoreDNS cannot reach the resolver of the network.
- All fail: CoreDNS is down, or a **NetworkPolicy**, a firewall rule for pods, blocks port 53. This happens often when a team adds a "deny all outgoing" policy and forgets DNS.

> Follow-up: "The name resolves, but the connection is refused. Is it DNS?" No. For a normal Service, the name exists even when no pod is ready. Check `kubectl get endpointslices` next.

```real
Where: A delivery company runs its order system in Kubernetes on a cloud, and the route planning is still on a server in the office. A driver's app needs names from the cluster, from the private zone and from the office in one request.
Problem: A security change adds a rule that blocks all outgoing traffic of the pods except the database. Minutes later every service reports "name not known". The database rule is right, but without port 53 nobody can find its address.
Fix: Allow UDP and TCP 53 to CoreDNS in every default policy, and test it with a small pod in each namespace. Apply new policies to one namespace first, and watch the error rate of name lookups before you go on.
```

@@lesson DNS as code and safe changes
A DNS change is small to type and large in effect. One wrong record can stop a whole company, and because of caches, "undo" is not instant. So teams treat DNS like software: files, review, tests and a slow rollout.

## The workflow
```flow
Edit the file > Pull request > Plan > Review > Apply > Verify
```

The records live in Git. A tool compares the files with the provider and shows a **plan**. After the review, it applies the plan. Terraform, OctoDNS and dnscontrol work like this. With Terraform and Route 53, a record looks like this:

```
resource "aws_route53_record" "api" {
  zone_id = aws_route53_zone.main.zone_id
  name    = "api.example.com"
  type    = "A"
  ttl     = 300
  records = ["203.0.113.10"]
}
```

What you win: a history of who changed what and why, a second pair of eyes, a copy for restoring, and the option to send the same records to two providers.

## Read the plan like an interviewer
| In the plan | Risk | Ask |
|---|---|---|
| Add a record | Low | Is there a wildcard that it hides? |
| Change a value | Medium | What is the TTL now? Does the old target stay up? |
| Delete a record | High | Who still uses it? What do the query logs say? |
| Change NS or DS | Very high | Is the new side ready, and how long are the caches? |
| Replace (delete, then create) | High | Is there a gap in between? |
| Hundreds of changes | Very high | Is this the right account and the right zone? |

**The replace trap.** Some changes cannot be done in place, for example from `CNAME` to `A` in many tools. If the tool deletes first and creates later, there is a gap. A lookup in the gap gets "does not exist", and that answer is cached:

```timeline
unit s
Zone: 0-100 old record; 100-120! gap; 120-500 new record
Unlucky cache: 0-110 old record; 110-410! does not exist; 410-500 new
step 0 Normal: the zone and this cache both have the old record.
step 100 The tool deletes the old record. It will create the new one 20 seconds later.
step 110 The copy in this cache ends at a bad moment. The resolver asks again and hears "does not exist".
step 120 The new record is there. The source is right now, but this cache keeps the "no" for 300 seconds.
step 410 The "no" expires. The resolver asks again, and its users finally reach the new address.
```

A gap of 20 seconds became 5 minutes for users of that resolver, because the negative cache time is 300 seconds. If the provider can change both in one step (one batch), do that. If not, lower the negative cache time first.

## Safety nets
1. **A limit on deletions.** If a plan removes more than, for example, 10% of the records, stop and ask a human. This catches an empty file or a wrong filter.
2. **Protected records.** NS, MX, DS and the apex need a second approval.
3. **One change at a time.** Small plans are easy to read and easy to reverse.
4. **No changes by hand.** If someone edits in the web console during an incident, the next run removes it. This difference is called **drift**. Run the plan daily and alert when it is not empty.
5. **A way in for emergencies.** The pipeline must not depend on the DNS that it repairs. Keep a tested manual login.

## Roll out in steps
For an important name, use weights: 5% of the answers give the new address, then 25%, then 100%. Remember what the numbers mean. The weight counts **lookups**, not users. One cached answer can serve a whole provider, so 5% can be 2% or 9% of the traffic.

## Verify at the source
This Node.js script asks each authoritative server directly and compares the answers with what you expect:

```js
const { Resolver } = require('node:dns/promises');
const zone = 'example.com';
const expected = [['www.example.com', 'A', ['203.0.113.10']]];

(async () => {
  const r = new Resolver();
  for (const ns of await r.resolveNs(zone)) {
    const auth = new Resolver({ timeout: 2000, tries: 2 });
    auth.setServers(await r.resolve4(ns));          // ask the source, not a cache
    for (const [name, type, want] of expected) {
      const got = await auth.resolve(name, type).catch(e => [e.code]);
      const ok = String(got.sort()) === String(want.sort());
      console.log(ok ? 'ok  ' : 'DIFF', ns, name, type, String(got));
      if (!ok) process.exitCode = 1;
    }
  }
})();
```

It prints `DIFF` and ends with an error code if any server has a different answer, so a pipeline can stop. Run it after each apply.

## How fast is a rollback?
You publish a wrong address at 12:00 with a TTL of one hour, and you correct it at 12:05. A resolver that asked at 12:04 keeps the wrong address until 13:04. So:

> Before a risky change, lower the TTL and wait for the old TTL to pass. The TTL is the price of your next mistake.

```real
Where: A travel group with forty domains and three teams that change them. All records are in one Git repository, and every pull request shows which records will be created, changed or deleted.
Problem: A colleague renames a folder, and the tool now finds an empty list for one domain. The plan says "delete 212 records". The reviewer sees a green check, does not open the plan, and approves it at the end of a long day.
Fix: Stop the pipeline when a plan deletes more than a small share of a zone, and write the number of deletions in the title of the pull request. Keep a daily export of each zone, and practise restoring one on a test domain.
Story: GitHub built OctoDNS to keep zones as YAML files in a Git repository and to serve them from more than one provider. A deploy can first run in "noop" mode, which shows the records that would change without touching them. | https://blog.github.com/engineering/infrastructure/enabling-split-authority-dns-with-octodns/
```

@@lesson When DNS takes everything down: outage patterns and lessons
"It is always DNS" is a joke with a true part. DNS sits before every connection, so a small error there looks like a total failure. Interviewers like the question, "Tell me about a big outage and what you learned." You need patterns, not dates.

## Pattern 1: automation removes a good record
Large services update DNS by program, because servers come and go all day. In October 2025, the automation for the DynamoDB address in the AWS region `us-east-1` had a **race condition**: the result depended on which of two programs was faster. AWS described it in public. In short:

```seq
Slow worker -> DNS: begins to apply an old plan
Fast worker -> DNS: applies a newer plan
Slow worker -> DNS: overwrites it with the old plan
Fast worker -> DNS: cleans up, deletes the old plan
note: The record is now empty. No address is left.
```

The slow worker did check that its plan was newer than the last one. But the check happened early, and it was out of date when the write came. This is the classic "check, then act" bug. The automation could not repair the result, and people had to do it by hand. DNS was correct again in under three hours, but other services that depend on DynamoDB, such as starting new servers, needed many more hours.

**Lessons**: compare the version at the moment of writing, never write an empty answer without a human, and expect recovery to take longer than the repair.

## Pattern 2: a configuration change reaches the whole world at once
On 14 July 2025, Cloudflare's public resolver `1.1.1.1` was unreachable for about an hour. A configuration error, made earlier, linked the addresses of the resolver to a service that was not in use yet. Weeks later, another change to that service refreshed the configuration worldwide, and the routes to the resolver were withdrawn everywhere. Users of the name `cloudflare-dns.com` (DNS over HTTPS) were mostly fine, because it has other addresses.

**Lessons**: roll out in steps, with a health check after each step. Configuration needs the same care as code. Clients should have a second resolver from a **different** company.

## Pattern 3: a software update has a hidden bug
On 22 July 2021, a configuration update triggered a bug in the DNS system of an Akamai service, and many websites were unreachable for up to an hour. Going back to the old configuration solved it.

**Lesson**: the first question in an incident is "What changed?", and the first action is to undo it.

## Pattern 4: the way to repair depends on the broken part
If the chat, the login and the door cards use the same domain, a DNS failure also takes away the tools that you need. This is a **circular dependency**.

```graph
node Engineer 0 0 user
node VPN and login 1 0
node Company DNS 2 0 bad
node Repair tool 1 1
Engineer -> VPN and login: 1. sign in
VPN and login -> Company DNS: 2. needs names
Repair tool -> Company DNS: 3. should fix this
```

**Lesson**: keep a way in that needs no DNS: a separate network, saved IP addresses, and an account that works without the central login.

## Why the end of an outage is dangerous
Clients that fail try again. If 10,000 clients each try 3 times per second, the server that comes back meets 30,000 requests per second with empty caches, and it falls over again. So clients should wait longer after each failure, with a random part (exponential backoff with jitter), and operators should let traffic back in steps.

## What your own application can do
| Defence | Helps with |
|---|---|
| Longer TTL for names that rarely change | Short outages of the DNS provider |
| Two DNS providers | A long outage of one |
| Resolver that serves old answers | Authoritative servers that are not reachable |
| Reuse of open connections | Everything, because no lookup is needed |
| Status page on another domain and provider | Telling users what is happening |

The third one has a standard, RFC 8767. If a resolver gets no reply, it may return an expired record with a short TTL of 30 seconds. An old address is usually better than none. It does **not** help in pattern 1: an empty answer is a valid answer, so it replaces the good one.

## A strong answer in the interview
> "I would separate three times: how long until we notice, how long until the record is right, and how long until caches and dependent systems recover. The TTL affects only the last one. I would shorten the first with lookups from outside, the second with a tested rollback, and the third with backoff and by letting traffic back slowly."

```real
Where: A social app, its login page, its status page and its internal chat all use names under one domain with one DNS provider. On a normal day this is simple and cheap, and nobody thinks about it.
Problem: The provider has an outage. Users cannot open the app, the team cannot open the chat or the deployment tool, and the status page is gone as well. Twenty minutes pass before the right people even talk to each other.
Fix: Put the status page on a second domain with another provider. Write down phone numbers and the direct addresses of key systems. Twice a year, practise a repair with DNS switched off in a test system, and note what does not work.
Story: On 4 October 2021, a maintenance command disconnected the backbone of Facebook. Its DNS servers then withdrew their BGP routes, because they could not reach the data centres. They still ran, but nobody could find them. Normal remote access was down too, and getting engineers into the buildings took extra time. | https://engineering.fb.com/2021/10/05/networking-traffic/outage-details/
```


@@lesson Every cache a lookup passes: hit, miss, expiry and failure
One call to `connect("api.example.com")` can meet six caches. Each has its own rules for how long it believes an answer, and for what it does when nobody answers. "I waited for the TTL and it is still wrong" nearly always means that one of these was forgotten.

```graph
node Your code 0 0 user
node Runtime cache 1 0 store
node Host cache 2 0 store
node Node or CoreDNS 2 1 store
node Resolver 1 1 store
node Authoritative 0 1
Your code -> Runtime cache
Runtime cache -> Host cache
Host cache -> Node or CoreDNS
Node or CoreDNS -> Resolver
Resolver -> Authoritative
```

## The list
| Cache | Keeps a good answer | Keeps "does not exist" | Look or clear |
|---|---|---|---|
| Open connection or pool | Until it closes. **No TTL at all** | | Maximum connection lifetime |
| Browser | A short time of its own | Short | Internal DNS page, restart |
| Java | 30 s, whatever the TTL says | 10 s | Restart |
| Python, Go, Node, C | Nothing | Nothing | |
| systemd-resolved, Windows DNS Client | The TTL | Yes | `resolvectl flush-caches`, `ipconfig /flushdns` |
| CoreDNS in Kubernetes | The TTL, at most 30 s with the default Corefile | At most 30 s | Restart the pods |
| Recursive resolver | The TTL, often with an upper limit such as 1 day | The smaller of SOA TTL and SOA minimum, often at most 1 to 3 hours | Some public ones have a purge page |

The first row is the strongest one. An open connection never asks again, so a DNS change does nothing to it.

**The caches add up.** If the resolver has 1 second left, it gives your machine a TTL of 1. So caches that respect the TTL do **not** add their times. But a cache with its own clock does: Java can take a copy in the last second and keep it for 30 more. The worst case is the TTL plus the sum of all fixed times.

```timeline
unit s
Record: 0-20 old IP; 20-120 new IP
Resolver, TTL 60: 0-60 old copy; 60-120 new
CoreDNS, at most 30: 0-60 old copy; 60-120 new
Java, always 30: 0-29 not asked; 29-89! old copy; 89-120 new
step 0 The resolver and CoreDNS store the old IP. It may be used for 60 seconds.
step 20 The record changes at the source. Nobody tells the caches.
step 29 Java asks for the first time. It gets the old IP and keeps it for 30 seconds, by its own clock.
step 59 Java asks again. The copies in CoreDNS and the resolver have one second left, so the old IP comes once more.
step 60 Both caches expire and get the new IP. Java does not notice, because it does not ask now.
step 89 Java's own 30 seconds are over. It asks again and gets the new IP, 69 seconds after the change.
```

Here Java asked at second 29 and again at second 59, one second before the resolver's copy ended. So it used the old address until second 89, although the TTL was 60 and the change happened at second 20.

## What exactly is in one entry?
The key is **name + type + class**. So `A` and `AAAA` of the same name are two entries with separate clocks. After a migration the A record may already be new while the AAAA record is still old, and then only IPv6 users have a problem.

A resolver learns more than you asked for. On the way it stores which servers are responsible for `.com` and for `example.com`:

| Entry | Example TTL |
|---|---|
| NS of `com`, from the root | 2 days |
| NS of `cloudflare.com`, from the `.com` servers | 172,800 s (2 days) |
| NS of `cloudflare.com`, from its own servers | 86,400 s (1 day) |
| A of the name you wanted | For example 300 s |

I read the two middle values directly from the servers in December 2026. The same NS record has **two** TTLs, one in the parent and one in the zone, and you control only the second. So when you move to another DNS provider, some resolvers may ask the old one for two more days. Keep it running and with correct data for that time.

## Four kinds of "no"
| Answer | Meaning | How long is it remembered? |
|---|---|---|
| NXDOMAIN | The name does not exist, for **any** type | Negative TTL from the SOA |
| NODATA | The name exists, but not this type (status NOERROR, zero answers) | The same, only for this type |
| SERVFAIL | The resolver could not get a usable answer | 1 s to 5 min (RFC 9520). CoreDNS: 5 s |
| Timeout | No packet came back | The client remembers nothing. The resolver may avoid the dead server for some time |

NXDOMAIN has a wide effect. "`dev.example.com` does not exist" also means that nothing **below** it exists (RFC 8020). A resolver may then answer `api.dev.example.com` with NXDOMAIN and not ask at all.

The negative answer needs a SOA record in it, because its time is there:

```text
$ dig missing.example.com
;; status: NXDOMAIN, ANSWER: 0, AUTHORITY: 1
example.com.  300  IN  SOA  ns1.example.com. admin.example.com. 2026010501 7200 900 1209600 300
              ^ left in this cache                                                         ^ negative TTL
```

An operator can lose hours here. With a negative TTL of 86,400, one health check that asks **before** the record is created can hide the new name for up to 24 hours at a resolver without its own limit. Many resolvers stop at 1 to 3 hours. Use 300 seconds or less.

## When the source is silent: serve stale
The TTL ended and the authoritative servers do not answer. The strict rule says: SERVFAIL. RFC 8767 allows something better: use the old answer for a little longer.

```seq
Client -> Resolver: api.example.com?
note: Copy expired 10 minutes ago
Resolver -> Authoritative: A?
note: No answer. After about 1.8 s the client should not wait longer
Resolver --> Client: old address, TTL 30
Resolver -> Authoritative: keeps trying in the background
```

The RFC recommends a TTL of 30 seconds for such an answer, and at most 1 to 3 days of age. It helps in an outage of your DNS provider. It does not help if the provider answers with **wrong** data: an empty answer is a valid answer.

You can do the same in your program. If the lookup fails with "try again", use the last good address. If it fails with "does not exist", do not.

## One expiry, a thousand questions
A popular name with a TTL of 60 seconds is asked 5,000 times per second at one resolver. In the moment of expiry, all of these are misses. Good resolvers join equal questions and send **one**. They also refresh popular entries a little before the end (`prefetch`). CoreDNS joins nothing across its pods, so ten pods send up to ten questions. This is harmless for DNS. It is not harmless for the **answer**: after a failover, all clients of a large resolver change to the new address in the same second. Check that the standby can take the full load at once.

## Finding the wrong layer
Ask each layer the same question, from outside to inside:

```bash
dig @ns1.example.com api.example.com +short       # the source
dig @1.1.1.1 api.example.com                      # a public resolver, look at the TTL
dig api.example.com                               # my resolver
getent ahosts api.example.com                     # hosts file and libc
ss -tn dst 203.0.113.10                           # does my program still use the old IP?
```

The first layer with the old value is the one to wait for. If all five are right and the program is still wrong, the cache is inside the process, or it is the connection itself.

```real
Where: A bank changes the address of its payment gateway. The TTL is 60 seconds, so the plan says "done after two minutes".
Problem: After ten minutes 30% of the traffic still arrives at the old gateway. All resolvers have the new address. The callers hold open HTTP/2 connections, and those never ask DNS again.
Fix: Close old connections from the server side with GOAWAY, or give pools a maximum lifetime of 5 minutes. In the plan, write "TTL + runtime cache + connection lifetime", not only the TTL.
Problem: A new customer subdomain works for the team, but the customer sees "not found" for hours. The customer had opened the link before the record existed, and the zone has a negative TTL of 86,400.
Fix: Lower the last value of the SOA to 300. Create the record first and send the link afterwards.
```


@@lesson What your language does with a name: glibc, musl, Java, Go, Node and Python
Two services run on the same machine and use the same `/etc/resolv.conf`. One recovers from a failover in 5 seconds, the other after minutes. The reason is the code between `connect()` and the network. In C programs this is the C library: **glibc** on most Linux systems, and the smaller **musl** in Alpine images. Other languages use it or bring their own code. This lesson compares the common ones, with measurements.

## What getaddrinfo really does
Most programs end in the C function `getaddrinfo`. It is **not** simply "ask DNS":

1. Read `/etc/nsswitch.conf`. The line `hosts: files dns` says: first `/etc/hosts`, then DNS.
2. Apply the search list and `ndots` from `/etc/resolv.conf`.
3. Send **two** questions, A and AAAA.
4. Wait, repeat or go to the next server.
5. Sort the addresses (RFC 6724) and return them. **No TTL is returned**, so no caller can respect it.

I started a small DNS server that logs every question and let glibc 2.39 look up `api.example.com` with the resolv.conf of a Kubernetes pod (`ndots:5`):

```text
port 48755  A     api.example.com.web.svc.cluster.local
port 48755  AAAA  api.example.com.web.svc.cluster.local
port 53779  A     api.example.com.svc.cluster.local
port 53779  AAAA  api.example.com.svc.cluster.local
port 37781  A     api.example.com.cluster.local
port 37781  AAAA  api.example.com.cluster.local
port 60158  A     api.example.com
port 60158  AAAA  api.example.com
```

Eight packets for one name. With `ndots:1` there were two. Look at the ports: each pair leaves from the **same** source port, less than a millisecond apart.

## The famous five seconds
Then I let my server ignore one single AAAA question:

```text
0.038  port 40529  A     api.example.com
0.039  port 40529  AAAA  api.example.com     (dropped)
5.042  port 40529  A     api.example.com
5.042  port 40529  AAAA  api.example.com
result after 5.05 s
```

The A answer was there after one millisecond. But `getaddrinfo` returns both families together, so it waited for the full timeout and asked again. **One lost UDP packet costs 5 seconds**, not one round trip.

In Kubernetes this loss had a special cause. The address of CoreDNS is virtual, and the node rewrites it with NAT. The node remembers each rewrite in the **conntrack table**, the kernel's list of connections. Two packets from the same port at the same moment both miss in this table and both try to create the same row. One wins, the other packet is dropped:

```graph
node Pod 0.5 0 box
node Node with NAT 0.5 1 router
node CoreDNS 0.5 2 server
Pod -> Node with NAT
Node with NAT -> CoreDNS
step The program in the pod sends two questions at the same moment, from the same port. | Pod -> Node with NAT: A? and AAAA? | Pod: waits for A, waits for AAAA
step The node looks for both packets in its table and finds no row. Both want to create the same one, and only A wins. | Node with NAT: *row by A, !no row for AAAA
step The packet of A goes on to CoreDNS. | Node with NAT -> CoreDNS: A? | CoreDNS: A?
step The packet of AAAA is dropped. Nobody tells the pod about it. | Node with NAT -x CoreDNS: AAAA? | Node with NAT: row by A
step The answer for A comes back after a millisecond. | CoreDNS -> Node with NAT: A answer | Node with NAT -> Pod: A answer | Pod: has A, !waits for AAAA | CoreDNS: -
step The function getaddrinfo returns both families together. So the program waits until the timeout of 5 seconds ends. | Pod: has A, !5 s waiting
step Then it asks both again. Now the row exists, so nothing has to be created and both packets pass. | Pod -> Node with NAT: A? and AAAA? | Node with NAT -> CoreDNS: A? and AAAA? | CoreDNS: A?, AAAA?
step Both answers arrive. The program can continue, 5 seconds late. | CoreDNS -> Node with NAT: both answers | Node with NAT -> Pod: both answers | Pod: has A, has AAAA | CoreDNS: -
```

`conntrack -S` shows it as `insert_failed`. Kernel fixes from 2018 and 2019 repaired most of these clashes, so today you see it mainly on old systems.

| Repair | Why it works |
|---|---|
| **NodeLocal DNSCache** | Pods ask a cache on their own node without NAT and tracking. It speaks TCP to CoreDNS |
| `options single-request-reopen` | glibc asks for A, waits for the answer, and then asks for AAAA from a **new** port. In my test the ports were 37686 and 38117. `single-request` alone also waits, but keeps the same port. If a packet is lost for another reason, the wait is still 5 seconds |
| `options timeout:1 attempts:3` | Does not prevent the loss, but the wait is 1 second |
| `options use-vc` | glibc asks over TCP, where a lost packet is repeated quickly |

## Side by side
| | Caches? | Several name servers | Things to know |
|---|---|---|---|
| glibc | No | One after the other, 5 s each | Most Linux images |
| musl (Alpine) | No | Asks **all at once**, the first answer wins | Servers with different data give random results. A name with enough dots never uses the search list |
| Java | Yes: 30 s good, 10 s negative | Uses the system function | Own hosts file possible for tests (`jdk.net.hosts.file`) |
| Go | No | Like glibc, own code in Go | A waiting lookup costs a goroutine, not a thread. Uses C in some cases |
| Node.js `dns.lookup` | No | Uses the system function | Runs in a pool of 4 threads that files and crypto share. Lookups may use at most **half** of them, so 2 |
| Python | No | Uses the system function | Ignores your timeouts, see below |

**Alpine against Debian** is a real source of "works in one image only". If two name servers have different zones, glibc always takes the first one, and musl takes the faster one. Never list servers that know different names.

**Node.js**: by default only two lookups run at the same time, because libuv, the library under Node.js that runs this pool, keeps half of it free for other work. Two slow lookups make all other lookups wait, although file reads continue. `dns.resolve4()` does not use the pool, but it also ignores `/etc/hosts`. Raise `UV_THREADPOOL_SIZE`, or keep connections open so that lookups are rare.

**Go**: `GODEBUG=netdns=go+1` prints which of the two resolvers is used. Statically built images use the Go version.

## Java, measured
This program uses a hosts file as its "DNS server", and changes it while running:

```java
import java.net.InetAddress;
import java.nio.file.*;

public class Dns {
    static String look(String host) {
        try { return InetAddress.getByName(host).getHostAddress(); }
        catch (java.net.UnknownHostException e) { return "unknown"; }
    }
    public static void main(String[] a) throws Exception {
        Path hosts = Path.of(System.getProperty("jdk.net.hosts.file"));
        Files.writeString(hosts, "10.0.0.1 db.test\n");
        long start = System.nanoTime();
        System.out.println("0 s: db=" + look("db.test") + " new=" + look("new.test"));
        Files.writeString(hosts, "10.0.0.2 db.test\n10.0.0.3 new.test\n");      // failover, and a new record
        for (int s : new int[]{1, 9, 12, 28, 32}) {
            Thread.sleep(Math.max(0, s * 1000L - (System.nanoTime() - start) / 1_000_000));
            System.out.println(s + " s: db=" + look("db.test") + " new=" + look("new.test"));
        }
    }
}
```

Run with `java -Djdk.net.hosts.file=h.txt Dns.java`. Output of JDK 25:

```text
0 s: db=10.0.0.1 new=unknown
1 s: db=10.0.0.1 new=unknown
9 s: db=10.0.0.1 new=unknown
12 s: db=10.0.0.1 new=10.0.0.3
28 s: db=10.0.0.1 new=10.0.0.3
32 s: db=10.0.0.2 new=10.0.0.3
```

The record that was missing appears after 10 seconds, and the failover after 30.

| Security property | Default | Advice |
|---|---|---|
| `networkaddress.cache.ttl` | 30 | 5 for clients of cloud services. AWS recommends this value |
| `networkaddress.cache.negative.ttl` | 10 | 0 to 10 |
| `networkaddress.cache.stale.ttl` (newer JDKs) | 0 (off) | Some hours: use the old address if DNS does not answer |

They are **security** properties. A plain `-Dnetworkaddress.cache.ttl=5` has no effect. Set them in `java.security`, or with `Security.setProperty(...)` before the first lookup. Old texts say that Java caches for ever. That was true only with a security manager, which JDK 24 switched off permanently.

## Python: no cache, and a hidden wait
Python asks again for every new connection. A script with 1,000 short requests makes 1,000 lookups. And `timeout=2` in `requests` or `socket.create_connection` does **not** limit the lookup. With a dead name server the call can take 5 or 10 seconds, although you asked for 2.

A small cache removes most of the lookups and survives a short DNS failure:

```python
import socket
import time

class Resolver:
    """A small cache for getaddrinfo. Python itself has none."""
    def __init__(self, ttl=30, negative_ttl=5):
        self.ttl, self.negative_ttl, self.cache = ttl, negative_ttl, {}

    def lookup(self, host, port):
        now = time.monotonic()
        until, value = self.cache.get((host, port), (0, None))
        if now < until:                                   # hit
            if isinstance(value, Exception):
                raise value
            return value
        try:
            value = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except socket.gaierror as err:
            if err.errno == socket.EAI_AGAIN:             # no answer: the name may well exist
                if value and not isinstance(value, Exception):
                    return value                          # use the old addresses for this call
                raise
            self.cache[host, port] = (now + self.negative_ttl, err)
            raise
        self.cache[host, port] = (now + self.ttl, value)
        return value
```

Note the two kinds of error. `EAI_NONAME` is an answer ("no such name") and may be stored for a short time. `EAI_AGAIN` means that nobody answered, and then the old addresses are the best that you have. In `asyncio`, `loop.getaddrinfo` runs in a thread, so give it a limit with `asyncio.wait_for`.

## C and C++: loop over the list
`getaddrinfo` returns a **list**. Code that uses only the first element fails when the first address is a broken IPv6 one:

```c
#include <netdb.h>
#include <stddef.h>
#include <sys/socket.h>
#include <unistd.h>

int connect_any(const char *host, const char *port) {
    struct addrinfo hints = { .ai_family = AF_UNSPEC, .ai_socktype = SOCK_STREAM }, *list = NULL;
    if (getaddrinfo(host, port, &hints, &list) != 0) return -1;   /* text of the error: gai_strerror() */
    int fd = -1;
    for (struct addrinfo *a = list; a != NULL; a = a->ai_next) {
        fd = socket(a->ai_family, a->ai_socktype, a->ai_protocol);
        if (fd < 0) continue;
        if (connect(fd, a->ai_addr, a->ai_addrlen) == 0) break;   /* add a timeout for each try */
        close(fd);
        fd = -1;
    }
    freeaddrinfo(list);
    return fd;
}
```

The function blocks the thread and has no timeout of its own. In an event loop, call it in a helper thread, or use a library such as c-ares. A statically linked glibc program still loads shared libraries for this call, which fails in an empty container image.

> Follow-up: *which client recovers fastest from a failover with a TTL of 60?* None can beat the resolver's 60 seconds. After that, Go, Python and Node are right with the next **new connection**. Java needs up to 30 more. And all of them stay wrong as long as the old connection is open.

```real
Where: A company moves its Node.js service from a Debian image to Alpine, because the image is smaller. The cluster lists two name servers: CoreDNS and, "for safety", the resolver of the company.
Problem: About one in five calls to `orders.shop` fails with "not found". With Debian there was never an error. musl asks both servers at the same time, and the company resolver sometimes answers first that this name does not exist.
Fix: List only servers that can answer **all** names. CoreDNS already forwards outside names. For safety run more copies of it, not a different server.
Problem: Every few minutes a request takes a little more than 5 seconds. The database and the target are fast.
Fix: The number 5 points to a lost DNS packet. Measure lookups separately, look at `insert_failed`, and use NodeLocal DNSCache. Keep connections open, so that fewer lookups happen at all.
```

@@quiz
? Which server holds the original records for a domain?
- Recursive resolver
- Root server
+ Authoritative name server
- Stub resolver
! Resolvers cache. The authoritative server is the source of truth for its zone.
? Why can example.com (the zone apex) not be a CNAME?
- CNAMEs work only for IPv6
+ The apex needs SOA and NS records, and a CNAME cannot coexist with them
- Browsers reject CNAMEs at the apex
- The TTL would be infinite
! A CNAME must stand alone. Providers offer ALIAS-style records as a workaround.
? You will move a service tomorrow. The TTL is 24 hours. What should you do now?
- Delete the A record
- Raise the TTL to 48 hours
+ Lower the TTL so caches expire quickly at the switch
- Nothing, because changes are instant
! Resolvers may hold the old record for up to 24 hours, so the lower TTL must be published at least that long before.
? When does ordinary DNS use TCP?
- Always
- Only for AAAA records
+ When a reply is too large for UDP, and for zone transfers
- Only when DNSSEC is disabled
! A truncated UDP reply tells the client to retry over TCP.
? What does DNSSEC provide?
- Encryption of queries
+ Proof that records are authentic
- Faster lookups
- Hiding your IP from the resolver
! DNSSEC signs data. Privacy needs DNS over TLS or HTTPS.
? Which command shows each referral from the root downwards?
- dig +short
- ping
+ dig +trace
- getent hosts
! +trace performs the iterative lookups itself and prints each step.
? You created a record, but still get NXDOMAIN on one machine. Why?
- A records need a reboot
+ The earlier negative answer is cached
- The root servers must approve it
- UDP is blocked
! Negative answers are cached for a time based on the SOA record.
? Which record tells other servers where to deliver mail?
- TXT
- PTR
- SRV
+ MX
! MX records list mail servers with priorities. A lower number is preferred.
? What is a subdomain takeover?
- Guessing the registrar password
- Flooding a resolver with queries
+ Claiming a deleted cloud resource that a CNAME still points to
- Changing the root zone
! Stale CNAMEs let an attacker serve content on your subdomain. Delete the record with the resource.
? Why is DNS failover slower than anycast?
+ Clients and resolvers keep using cached records until they expire
- DNS runs only over TCP
- Anycast skips TLS
- DNS allows one IP per name
! With anycast the IP stays the same and routing changes. DNS failover needs cached entries to expire.
? dig returns status NOERROR with ANSWER: 0 for an AAAA query. What does it mean?
- The name does not exist
- The resolver could not reach the zone
+ The name exists but has no AAAA record
- The reply was truncated and needs TCP
! This is called NODATA. A name that does not exist at all gives NXDOMAIN.
? When is a glue record required?
+ When a name server is named inside its own zone
- When a domain uses a CNAME for its www host name
- When a zone has more than one MX record
- When a resolver does not support TCP queries
! To find ns1.example.com you would have to ask ns1.example.com itself. The parent zone breaks the circle by giving its address.
? A pod with ndots:5 and three search domains looks up api.example.com. What is tried first?
- api.example.com as written
+ api.example.com plus the first search domain
- The short name api alone
- The node's /etc/hosts entry for the cluster
! The name has 2 dots, fewer than 5, so the search list is used before the name as written.
? The first nameserver in /etc/resolv.conf answers NXDOMAIN. What does the glibc resolver do with the second one?
- Asks it to confirm the answer
- Asks both and takes the faster reply
- Uses it for the AAAA query only
+ Nothing, NXDOMAIN is a valid answer
! The next server is tried after a timeout or a server error, not after a valid negative answer.
? dig gives SERVFAIL, but dig +cd gives a normal answer. What is the likely cause?
- An old record in the browser cache
+ A DNSSEC validation failure
- A missing AAAA record
- A firewall that blocks UDP port 53
! +cd asks the resolver not to check signatures. If that helps, the signatures or the DS record are wrong.
? What does the aa flag in a dig reply show?
- The answer was checked with DNSSEC
- The answer came from a cache
+ The reply came from an authoritative server
- The reply contains all addresses of the name
! aa means authoritative answer. The flag for validated DNSSEC data is ad.
? You edit a zone on the primary but forget to raise the SOA serial. What happens?
+ Secondaries keep serving the old zone
- The primary refuses to start
- Resolvers discard the whole zone
- The registrar rejects the new records
! Secondaries compare serial numbers. If the number did not go up, they think that nothing changed.
? Which name is used for the reverse lookup of 203.0.113.10?
- 203.0.113.10.in-addr.arpa
+ 10.113.0.203.in-addr.arpa
- 10.113.0.203.ip6.arpa
- ptr.203.0.113.10.arpa
! The octets are reversed because DNS names go from specific to general. ip6.arpa is for IPv6.
? You change DNS records at the registrar, but nothing changes for anyone, even days later. What should you check first?
- Whether the TTL is lower than 60
- Whether clients use IPv6
+ Whether the NS records point to another DNS host
- Whether the web server was restarted
! Only the zone on the delegated name servers is used. Records in an unused zone have no effect.
? Which statement about DHCP and DNS is correct?
- DNS gives IP addresses to devices that join
- DHCP translates names into addresses
- Both need TCP to work correctly
+ DHCP can tell a client its DNS server
! DHCP hands out network settings, including the DNS server. DNS answers questions about names.
? Why does a wildcard certificate from Let's Encrypt need a DNS based challenge such as DNS-01?
- Port 80 cannot be used with TLS
+ It must prove control of the whole domain
- Wildcard names cannot have an A record
- DNSSEC must be turned on for wildcard names
! A TXT record under _acme-challenge shows control of the domain's DNS. A file on one host shows control of that host only.
? In a zone file, you write "www IN CNAME example.com" with no final dot in the zone example.com. What is the target?
- example.com
- www.example.com
+ example.com.example.com
- The file is rejected as invalid
! Names without a final dot are relative, so the zone name is added to them.
? A resolver queries a root server for www.example.com. What does it normally receive?
- The final A record
- The address of ns1.example.com
- An NXDOMAIN reply
+ A referral to the .com name servers
! Root servers know only the top level domains. They return NS records, usually with addresses.
? A firewall allows UDP 53 but blocks TCP 53. What is the typical symptom?
- No name resolves at all
+ Only names with large answers fail
- Only reverse lookups fail
- Lookups work, but TTLs are ignored
! Small replies fit in UDP. A large reply is truncated, and the retry over TCP is blocked.
? In a default Kubernetes cluster, a pod looks up api.partner.com. What does CoreDNS do with this name?
- It returns NXDOMAIN, because the name is not a Service
- It asks the Kubernetes API for an address
+ It forwards the query to the resolver that the node uses
- It starts at the root servers itself
! Only names under cluster.local come from the Kubernetes API. The forward plugin sends the rest to the servers in the node's resolv.conf.
? A VPC has the range 10.20.0.0/16. Which address does the built-in AWS resolver have?
- 10.20.0.1
+ 10.20.0.2
- 10.20.0.53
- 10.20.255.254
! It is the base of the VPC range plus two. It also answers at 169.254.169.253.
? Pods lose all name resolution right after a "deny all outgoing traffic" NetworkPolicy. What is missing?
- A Service for every pod
- A longer TTL in CoreDNS
- An Ingress for the DNS traffic
+ A rule that allows port 53 to CoreDNS
! DNS is outgoing traffic too. Allow both UDP and TCP on port 53.
? Why does ExternalDNS create a TXT record next to each address record?
+ To mark which cluster owns the record
- To store the DNSSEC signature
- To prove the domain for a certificate
- To hold a backup of the old address
! The mark stops it from changing records that it did not create, and it keeps two clusters from fighting over a name.
? A tool deletes a CNAME and creates an A record 20 seconds later. The negative cache time is 300 seconds. How long can some users see "not found"?
- Never, because the gap is shorter than the TTL
- At most 20 seconds
+ About 5 minutes
- Exactly 24 hours
! A resolver that asks during the gap stores "does not exist" for the negative cache time, although the new record already exists.
? You give a new server a DNS weight of 5%. Why might it receive 9% of the traffic?
- Weights are rounded up to the next 10%
+ The weight counts lookups, and one cached answer can serve many users
- Browsers always prefer the newest address
- DNSSEC sends every query twice
! A large provider's resolver may cache the new address and give it to thousands of users.
? A resolver can serve expired records when it gets no reply. In which case does this NOT help?
- The authoritative servers are under a DDoS attack
- The network to the authoritative servers is cut
- The DNS provider is offline for ten minutes
+ The authoritative server replies with an empty answer
! An empty answer is a valid reply, so it replaces the old record. Serve-stale works only when there is no usable reply.
? What is the best first action when an outage starts just after a DNS deployment?
+ Undo the change, then investigate
- Lower the TTL of the wrong record
- Restart all application servers
- Wait until the caches have expired
! Undoing it stops new caches from storing the wrong data. A lower TTL does not affect copies that are already stored.
? You move a domain to a new DNS provider. Your own NS records have a TTL of 300. Why can some resolvers still ask the old provider a day later?
- Resolvers never cache NS records
- The registrar needs a day to accept the change
+ The NS records in the parent zone have their own TTL, often two days
- The root servers must confirm the change first
! The parent's copy of the NS records is cached with the parent's TTL. For .com that is 172,800 seconds. Keep the old provider answering during this time.
? The resolver's copy has 1 second left when a Java program asks. How long can Java use this address with default settings?
- 1 second, because Java respects the remaining TTL
+ About 30 seconds, because Java uses its own fixed time
- Until the JVM is restarted, in every version
- 10 seconds
! Java does not see the TTL. It keeps good answers for 30 seconds and negative ones for 10 seconds by default. A fixed clock adds its time to the TTL.
? A lookup of a name with A and AAAA records takes 5.05 seconds, and the A answer arrived after 1 ms. What happened?
- The A record was older than its TTL and had to be refreshed
- The resolver sorts the addresses for five seconds
+ The AAAA question or answer was lost, and glibc waited for its timeout before asking again
- The search list was tried five times, one second each
! getaddrinfo returns both families together. One lost UDP packet costs the full timeout, which is 5 seconds by default in glibc.
? An Alpine container has two name servers with different zones. Why do lookups fail at random?
+ musl asks all servers at the same time and takes the first answer, even if it is "no such name"
- musl supports only one name server and picks it at random
- Alpine has no DNS cache, so answers get lost
- The servers refuse questions from small images
! glibc asks the servers in order. musl asks them in parallel. All listed servers must therefore give the same answers.
@@qa
? {0-1*} Walk me through a DNS lookup with nothing cached.
! The OS asks its recursive resolver. The resolver asks a root server, which refers it to the TLD servers. The TLD refers it to the domain's authoritative servers, which return the record with a TTL. The resolver caches it and answers the client. The client query is recursive, and the resolver's own queries are iterative.
? {0-1} A record or CNAME: when do you use each?
! Use an A record when you control a stable IP, or at the apex. Use a CNAME when the target is a name managed by someone else, such as a CDN or load balancer whose IPs change.
? {1-2*} Can you use DNS as a load balancer?
! Partly. It spreads load coarsely and is good for choosing a region. But it does not see real load, cached answers make it uneven, and failover waits for TTLs. The usual design is DNS to pick a region, then a real load balancer inside it.
? {2-3} Users in one country report the site is down, others are fine. How could DNS be involved?
! Query from different resolvers with `dig @resolver`, compare answers and TTLs, and check geo routing rules and that region's health checks. Then rule out CDN edge and routing problems. Tools that query from many locations help.
? {1-2} How do microservices find each other?
! With DNS names from the platform (Kubernetes Services), a registry such as Consul where instances register and are health checked, or a service mesh whose proxies receive endpoints from a control plane. Client-side caching is the main thing to watch.
? {0-1*} What is DNS and why do we need it?
! DNS is the system that turns names such as `www.example.com` into data such as an IP address. People remember names, but computers connect to addresses.

It also gives us freedom to change things. If a server moves to a new IP, we update one record and users keep using the same name. DNS holds more than addresses: it says where to deliver mail, which servers manage a domain, and it stores text for checks such as SPF.

It is a distributed database. No single server knows everything. Root servers know the top level domains, those know each domain's name servers, and those hold the records. Caching at every level keeps it fast.
? {0-1*} What are the main DNS record types?
! The ones I use most are:

| Type | Gives |
|---|---|
| A / AAAA | IPv4 / IPv6 address of a name |
| CNAME | Another name (an alias) |
| MX | Mail servers, with a priority |
| TXT | Text, used for SPF, DKIM and ownership checks |
| NS | Name servers of a zone |
| SOA | Main data of the zone, such as the serial number |
| PTR | Name for an IP address |
| SRV | Host and port of a service |

An example: for a new website I create an A record for `example.com`, a CNAME for `www`, MX records for mail, and a TXT record for SPF.
? {0-1*} What is TTL in DNS, and how do you choose a value?
! TTL is the number of seconds that a resolver may keep a record before it must ask again. The countdown starts when the resolver receives the record.

A long TTL, such as one day, means fewer queries, faster answers for users, and some protection if the DNS provider has an outage. But a change takes longer to reach everyone. A short TTL, such as 60 seconds, allows quick changes but sends more queries.

I choose by how often the record changes. An MX or NS record can have hours or a day. A record used for failover can have 30 to 60 seconds. Before a planned move, I lower the TTL at least one old TTL earlier. Some clients ignore TTL, so I never expect an exact time.
? {0-1*} What is the difference between a recursive resolver and an authoritative name server?
! An **authoritative server** holds the real records for its zones. It answers only about them, and its replies have the `aa` flag. It does not search for other names.

A **recursive resolver** holds no zones of its own, in the usual setup. It takes a question from a client, asks root, TLD and authoritative servers, returns the final answer and caches it. Examples are your provider's resolver, `1.1.1.1` and `8.8.8.8`.

If a record is wrong on the authoritative server, everyone gets wrong data. If it is wrong only in a resolver, that is usually an old cached copy. It is good practice to keep the two roles on separate servers.
? {0-1*} What is the difference between recursive and iterative queries?
! In a **recursive** query the client says "give me the final answer". The server must return the record or an error. Your laptop asks its resolver this way.

In an **iterative** query the server gives the best thing it already knows. That may be the answer, or a referral such as "ask the `.com` servers". The one who asks must continue. A resolver uses this with root and TLD servers.

It is like asking a hotel desk for a phone number. In the recursive case, they find it and tell you. In the iterative case, they tell you which office to call. Root servers refuse to do recursion, because the work for the whole world would be too much.
? {0-1*} Does DNS use TCP or UDP?
! Both, on port 53. A normal query uses UDP, because it is one small question and one small reply. A TCP handshake would add a round trip.

TCP is used when the reply does not fit in UDP. The server sets the truncated flag, and the client asks again over TCP. Zone transfers also use TCP, because the data is large and must arrive complete.

DNS over TLS uses TCP port 853. DNS over HTTPS uses port 443. A firewall must allow both UDP and TCP 53. If TCP is blocked, most names work, but large answers fail, and that is hard to notice.
? {0-1*} What is reverse DNS and where is it used?
! Forward DNS goes from a name to an IP address. Reverse DNS goes from an IP address to a name, using a PTR record. For `203.0.113.10` the query name is `10.113.0.203.in-addr.arpa`. I can test it with `dig -x 203.0.113.10`.

The main use is email. Many mail servers distrust a sender whose IP has no PTR record, or whose PTR name does not point back to the same IP. It is also used in logs and in tools like traceroute.

The owner of the IP range controls PTR records, so I set them at the cloud or internet provider, not in my own domain's zone. Many addresses have no PTR record at all.
? {0-1*} What is DNS caching, and where does it happen?
! Caching means keeping an answer for a while, so that the next lookup does not repeat the whole search. It happens in the browser, in some application runtimes, in the operating system and in the recursive resolver.

It makes browsing faster and protects root and authoritative servers from huge load. It also helps when an authoritative server is down for a short time.

The cost is old data. After a change, some users get the old address until the TTL ends. Negative answers are cached too, so a name you looked up too early can stay "not found". When I debug, I ask the authoritative server first, to see whether the problem is the data or a cache.
? {0-1} In the name shop.example.co.uk, which part is the TLD, the domain and the subdomain?
! I read from right to left. After the name there is an invisible dot, which is the **root**. Then comes `uk`, the top level domain. Below it is `co.uk`, where the public can register names. The registered domain is `example.co.uk`, and `shop` is a subdomain.

This example shows why you cannot find the registered domain by simply taking the last two parts. Software uses the Public Suffix List for this. Browsers use it too, so that a site cannot set a cookie for all of `co.uk`.

The full name with the root dot, `shop.example.co.uk.`, is called a fully qualified domain name, or FQDN.
? {0-1} What is a domain registrar? How is it different from a DNS host?
! A **registrar** sells the right to use a domain name and tells the registry, for example the one that runs `.com`, who the owner is and which name servers to use. A **DNS host** runs those name servers and stores the records.

One company often does both jobs, but it does not have to. I can buy a name at one company and enter name servers of a cloud provider. From that moment, I must edit records at the cloud provider. Records left at the registrar do nothing.

This is a common reason for "I changed the record but nothing happens". I check it with `dig +short NS example.com`.
? {0-1} What is the difference between DHCP and DNS?
! DHCP gives a device its network settings when it joins: IP address, mask, gateway and DNS server. DNS translates names into addresses whenever a program needs to connect.

So DHCP answers "who am I on this network?" and DNS answers "where is that name?" DHCP works on the local network with UDP ports 67 and 68. DNS works worldwide on port 53.

They are linked, because DHCP usually tells the device which DNS server to use. If DHCP fails, the device often has a `169.254.x.x` address and nothing works. If DNS fails, `ping 1.1.1.1` works but `ping example.com` does not. This quick test tells the two apart.
? {0-1} What is the hosts file, and when would you use it?
! It is a local file that maps names to addresses. On Linux and macOS it is `/etc/hosts`, on Windows `C:\Windows\System32\drivers\etc\hosts`. By default, the system looks there before it asks DNS.

I use it for testing. For example, before a migration I map `www.example.com` to the new server on my own machine, and test the real name without affecting anyone.

The danger is forgetting the line. Months later, the site "works for everyone except me". Also, `dig` ignores this file, so `dig` may show a correct address while the browser goes to a different one. `getent hosts name` shows what programs see on Linux.
? {1-2*} You changed an A record, but some users still reach the old server. Why, and what do you do?
! Their resolvers still have the old record in the cache. DNS does not push changes. Every cache keeps its copy until the TTL ends, and each one started at a different time.

First I confirm that the change is right by asking the authoritative server. Then I ask a few public resolvers and look at the remaining TTL. If the old TTL was one hour, most users should move within an hour. Applications that cache for longer, and connections that are still open, can take more time.

Meanwhile I keep the old server running, or make it forward traffic to the new one. Lowering the TTL now does not help copies that are already cached. Next time I would lower it before the move.
? {1-2*} What is a DNS zone, and how is it different from a domain?
! A domain is a part of the name tree: `example.com` and everything below it. A zone is the part of that tree which one set of name servers manages, with its own SOA and NS records.

If nothing is delegated, the zone and the domain cover the same names. If I delegate `dev.example.com` to another team, there are two zones. The parent zone keeps only NS records for `dev`, and the other team manages everything inside it.

A **forward zone** maps names to data, and a **reverse zone** maps IP addresses to names. In the classic setup, a zone has a primary server, where edits are made, and secondaries, which copy it.
? {1-2*} What is a zone transfer, and why can it be a security risk?
! A zone transfer copies a zone from the primary name server to a secondary, so that both can answer. AXFR copies everything. IXFR copies only the changes. It uses TCP port 53. The secondary compares the serial number in the SOA record to see if it needs a copy.

The risk is information. If the server lets anyone transfer the zone, an attacker gets a list of all hosts, such as `vpn`, `staging` or `old-admin`, and knows where to look for weak points.

So I allow transfers only to known secondaries, by IP address and with a TSIG key. I test from outside with `dig @ns1.example.com example.com AXFR` and expect it to be refused.
? {1-2*} How does email use DNS?
! To send mail to `sam@example.com`, the sending server looks up the MX records of `example.com`. It picks the lowest preference number, looks up that host's A or AAAA record, and connects on port 25. If that server is down, it tries the next one.

The receiving server uses DNS too, to judge the sender:

- **SPF** (TXT): is this IP allowed to send for the domain?
- **DKIM** (TXT): is the signature on the message valid?
- **DMARC** (TXT): what should I do if the checks fail?
- **PTR**: does the sending IP have a sensible name?

If mail stops after a website move, I check first that the MX and TXT records were copied to the new zone.
? {1-2*} How do you troubleshoot a name that does not resolve?
! I first ask who is affected and what changed. Then I follow the path:

1. `getent hosts name` to see what the application sees.
2. `dig name` and read the status.
3. `dig @1.1.1.1 name` to compare with another resolver.
4. `dig +trace name` to find the step that fails.
5. `dig @ns1.example.com name` to ask the source.

The status guides me. **NXDOMAIN** means that the name is wrong, was not created, or a negative answer is cached. **SERVFAIL** points to dead name servers, a bad delegation or DNSSEC. A **timeout** points to a firewall or a dead resolver. If the source is right and my resolver is wrong, it is caching.
? {1-2} What is the difference between NXDOMAIN and SERVFAIL?
! **NXDOMAIN** is a clear answer: this name does not exist. The DNS system worked. I check the spelling, whether the record was created in the right zone, and whether an old negative answer is cached.

**SERVFAIL** means that the resolver could not get a usable answer. The name may exist. Usual reasons are that all name servers are down, the delegation points to servers that do not know the zone, or DNSSEC validation failed. I test the last one with `dig +cd`.

There is also a third case: NOERROR with no answers. The name exists, but not with the type I asked for, for example no AAAA record. The difference matters because the fix is in a different place each time.
? {1-2*} What is DNSSEC? What does it protect against, and what does it not do?
! DNSSEC adds digital signatures to DNS records. A validating resolver checks the signature with the zone's public key. The parent zone confirms that key with a DS record, and this continues up to the root. This is the chain of trust.

It protects against forged answers, such as cache poisoning. If a record was changed on the way, validation fails and the client gets SERVFAIL.

It does **not** encrypt, so others can still read the queries. It also does not stop attackers who log in to your DNS account, and it does not replace HTTPS. The main operational risk is a mistake with keys. An old DS record after a move to a new provider makes the domain fail for everyone who validates.
? {1-2*} What is DNS cache poisoning, and how is it prevented?
! An attacker tries to put a false record into a resolver's cache. The resolver asks a question, and the attacker sends a fake reply before the real one arrives. If the resolver accepts it, all its users go to the attacker's server until the TTL ends.

Defences:

- Random query IDs and random source ports, so that a fake reply is hard to match.
- Ignoring extra records that do not belong to the zone that was asked.
- DNSSEC validation, which rejects unsigned or wrongly signed data in signed zones.
- Not offering an open resolver to the internet.
- DNS over TLS or HTTPS between the client and the resolver.

HTTPS limits the damage, because the fake server has no valid certificate for the name.
? {1-2} Why do root and TLD servers send glue records? Give an example.
! They break a circle. Suppose `example.com` uses the name server `ns1.example.com`. To ask that server, a resolver needs its IP address. But the address is stored in the `example.com` zone, on the same server that it is trying to find.

So the `.com` servers return the NS record **and** the address of `ns1.example.com` in the additional section. That address is the glue.

If the domain uses `ns1.provider.net`, glue in `.com` for my domain is not needed, because the name can be resolved separately. In practice, if I change the IP of my own name server, I must also update the glue at the registrar. Otherwise resolvers keep going to the old address.
? {1-2} What is a CNAME chain, and what problems can it cause?
! It is an alias that points to another alias, for example `www` to a CDN name, and that to a regional name, which finally has an A record. It is allowed, and resolvers follow it.

Problems are:

- **Speed**: every step may need more lookups when it is not cached.
- **Reliability**: if any zone in the chain fails, the name fails.
- **Loops**: `a` points to `b` and `b` points to `a`. Resolvers stop after a limit and return an error.
- **Takeover**: if the last name belongs to a deleted cloud resource, someone else may claim it.

I keep chains short, and I check them with `dig www.example.com`, which prints every step with its own TTL.
? {1-2} Why might a lookup inside a Kubernetes pod create many DNS queries?
! Because of `ndots:5` in the pod's `/etc/resolv.conf`. A name with fewer than five dots is first tried with every search domain. For `api.example.com` the resolver tries it with `<namespace>.svc.cluster.local`, `svc.cluster.local` and `cluster.local`, and only then as written. Each try asks for A and AAAA, so one name can need eight queries.

Under load this makes CoreDNS busy and adds latency. I can see the NXDOMAIN answers in the CoreDNS metrics or logs.

To fix it, I set a lower `ndots` in the pod's `dnsConfig`, use a final dot for external names where the client allows it, run a cache on each node, and reuse connections so that fewer lookups are needed.
? {1-2} Your application still connects to the old database IP after a failover, although dig shows the new one. Why?
! `dig` asks DNS fresh each time. The application may not. I would check three places:

1. **Open connections**: a pool keeps existing connections. No DNS lookup happens until they close.
2. **Runtime cache**: some runtimes or libraries store the address. In Java it depends on the version and on the `networkaddress.cache.ttl` setting.
3. **Code**: the address was resolved once at startup and saved in a variable.

I confirm it with `ss -tnp`, which shows the IP of the current connections. A restart is the quick fix. The real fix is a maximum connection lifetime, checking connections before use, a short DNS cache, and retries with a delay. Then I test a failover on purpose.
? {2-3*} What is split-horizon DNS? When is it useful, and what can go wrong?
! It means that the same name gives different answers, depending on who asks. Inside the network, `app.example.com` returns a private address, so traffic stays internal. From the internet, it returns the public load balancer. It also hides internal names from the public.

What can go wrong:

- The internal zone replaces the public one completely. A record that exists only in the public zone returns NXDOMAIN inside.
- The two zones become different over time, because someone updates only one.
- A laptop on a VPN gets the public answer, because its browser uses DNS over HTTPS.

I would create both zones from the same code, use a separate internal subdomain such as `int.example.com` if possible, and always say which resolver I used when I report a problem.
? {2-3*} How does geographic or latency based DNS routing work, and what are its limits?
! The authoritative server looks at where the query comes from and returns the address of a suitable region. The geographic method uses a location database. The latency method uses measurements between networks and regions.

The limit is that the server normally sees the **resolver**, not the user. If a user in India uses a resolver in another country, the choice can be wrong. The EDNS Client Subnet extension sends part of the user's address to help, but not all resolvers send it, for privacy reasons.

Other limits are cached answers, which delay failover, and uneven load. So I combine it with health checks, a short TTL, and a load balancer in each region. A user who lands in the wrong region should still get a correct, only slower, answer.
? {2-3*} What is anycast, and why do DNS providers use it?
! With anycast, many servers in different places announce the **same IP address** with BGP. Internet routing takes each user to one that is near in network terms.

DNS providers use it for three reasons. It lowers latency, because users reach a near location. It gives failover without changing records: if a location stops announcing the address, routing moves users to another one. And it spreads attack traffic over many locations.

It fits DNS well, because most queries are one packet each way. For long TCP connections, a routing change can move a client to another server, which does not know the connection. CDNs handle this with stable routing and extra design. "Nearest" depends on routing, so it is not always the closest by distance.
? {2-3*} How do you protect DNS against DDoS and amplification attacks?
! In an **amplification** attack, the attacker sends small queries with the victim's address as the source. Servers send much larger replies to the victim. In a direct attack, a flood of queries hits my own name servers, often for random names that are not in any cache.

For my domain, I would use a provider with anycast and large capacity, and possibly a second provider with the same records. Longer TTLs help, because cached answers survive a short outage.

If I run servers, I turn off recursion for strangers, turn on response rate limiting, keep replies small, and monitor the query rate. Networks should also block packets with false source addresses. During an attack, I would not make many record changes, and I would tell users through a channel that does not depend on that domain.
? {2-3} How would you move a live domain to a new DNS provider without downtime?
! 1. Export the full zone from the old provider. Compare it with real queries, because hidden records such as DKIM are easy to miss.
2. Create the same zone at the new provider and test it with `dig @new-ns`.
3. If DNSSEC is on, remove the DS record and wait for its TTL to end.
4. Stop all record changes, or make every change in both places.
5. Change the name servers at the registrar.
6. Keep the old zone running for at least the NS TTL. For `.com` that is two days, so I would wait a few days more.
7. Watch query numbers at the old provider. When they are near zero, remove it. Then turn DNSSEC on again.

The key idea is that both providers give the **same answers** during the move, so it does not matter which one a resolver asks. To go back, I restore the old name servers.
? {2-3} Someone deleted your production DNS records by mistake. What do you do?
! I restore first and investigate later. I put the records back from Terraform or the last zone export. If there is no copy, I collect the values from the cloud console, from monitoring, and from resolvers that still have the records in cache. I start with the most important names: the website, the API, then mail.

If the whole **zone** was deleted, the new zone may have different name servers. Then I must also update the registrar, and that takes longer.

Then I tell people what to expect. Resolvers that asked during the problem have stored "does not exist" for the negative TTL, so recovery is not instant.

Afterwards I would limit delete rights, require a review for changes, keep automatic backups, and add an alert on key records.
? {2-3} DNS lookups in one service sometimes take five seconds. How do you find the cause?
! Five seconds is the default timeout of the glibc resolver, so it looks like a lost query followed by a retry. A slow server would give more random times.

I read `/etc/resolv.conf` on the affected host or pod, and test every listed server many times with `dig @server`. If one never answers, I have found it. If all are fine but some packets are lost, I capture with `tcpdump -ni any port 53` and look for queries without a reply.

In Kubernetes, I check CoreDNS CPU limits, the connection tracking table on the node, and the number of queries caused by `ndots`.

Fixes depend on the cause: remove the dead server, lower `timeout`, add a local cache, or scale CoreDNS. I also check whether the service opens a new connection for every request, because reuse reduces the effect.
? {0-1} What does the browser do when a name returns both A and AAAA records?
! It normally prefers IPv6, but it does not wait long for it. Modern browsers use **Happy Eyeballs**: they start an IPv6 connection, and if it is not ready after about 250 ms, they also start IPv4. The first one that connects is used.

This hides broken IPv6 from users with a browser. A simple program may try the addresses one after another and hang until the timeout. I test each family with `curl -4` and `curl -6`.
? {0-1} Can one IP address have many domain names? Can one name have many IP addresses?
! Yes to both. Many names can point to one IP. The web server then uses the `Host` header, and SNI for HTTPS, to choose the site. This is how shared hosting and most load balancers work.

One name can have several A records. The resolver returns all of them, and the client picks one, often the first. It is used for simple balancing and as a backup.

A reverse lookup is separate. An IP usually has one PTR record, even if a hundred names point to it.
? {0-1} Is `www.example.com` the same as `example.com`?
! For DNS they are two different names, and each needs its own record. If only `www` has a record, `example.com` does not open. The certificate must contain both names too.

It is common to serve the site on one of them and to redirect the other with a 301. This avoids two copies of the same site for search engines, and cookies behave in a predictable way. If I use a CDN by CNAME, `www` is easier, because the apex cannot be a CNAME and needs an ALIAS-style record from the provider.
? {1-2} You can open a site by its IP address but not by its name. What does this tell you, and what does it not tell you?
! It tells me that the network path and the server work, so the problem is likely name resolution. I would run `dig name` and look at the status and at the server that answered.

It does not prove that everything else is fine. By IP, the server may show a **default** site, because the `Host` header is different, and HTTPS gives a name mismatch. A better test is `curl --resolve name:443:IP https://name/`. It uses the real name for SNI and `Host` and skips only DNS. If this works, DNS is really the only problem.
? {1-2} Why can the TTL that you see be higher or lower than the value you configured?
! **Lower** is normal: a resolver returns the time that is left in its cache. If I set 300 and see 212, the copy is 88 seconds old.

**Higher** can have three reasons. The copy was stored before I changed the TTL. Some resolvers use their own minimum. Or a resolver keeps old answers for longer when the authoritative servers do not respond, which is called serve-stale.

To see the configured value, I ask the authoritative server directly: `dig @ns1.example.com name`.
? {1-2} Your website uses a CNAME to a SaaS provider. You cancel the service but leave the record. What can go wrong?
! The name now points to a resource that nobody owns. At some providers, another customer can claim that resource name and then serve content on **my** subdomain. This is a subdomain takeover.

It is worse than a dead link. The attacker can get a valid certificate for that name, run a believable phishing page, and receive cookies that were set for the whole domain with `Domain=example.com`.

I prevent it with the right order: delete the DNS record first, then the resource. I also check regularly for CNAME records whose target returns an error, and keep records in code together with the resource.
? {1-2} Why is a DNS query over UDP usually faster than over TCP, and what does the client do when the UDP reply is lost?
! With UDP, one packet goes out and one comes back: one round trip. TCP needs a handshake first, so the answer takes two round trips, and the server must keep state for each connection.

UDP has no retransmission, so the **client** must do it. The resolver library waits for a timeout, then asks again or asks the next server. In glibc the default is 5 seconds. That is why one lost packet can look like a five second delay. Between resolvers and authoritative servers, the retry time is much shorter in most software.
? {1-2} Does a DNS change affect users who are already connected?
! No. DNS is used only when a connection is **opened**. After that, packets go to the IP address, and nobody asks DNS again.

So a browser with an open HTTP/2 connection, a WebSocket or a database pool stays on the old server. This is useful in a migration, because active users are not cut off. It is a problem in a failover, because clients keep a connection to a dead address until TCP gives up.

I limit it with a maximum connection age, keep-alive checks, and by draining the old server: it finishes current requests and then closes connections, so clients resolve the name again.
? {2-3} Your DNS provider has a full outage. What happens to your users in the next hour, and how do you prepare for it?
! At first, little. Resolvers still have cached answers. As the TTLs end, more and more users get SERVFAIL. With a TTL of 60 seconds this takes about one minute. With one hour, users drop out slowly over the hour.

Some resolvers serve expired answers in this situation, but I would not depend on it.

Changing the provider **during** the outage is slow, because the NS records in the parent zone have a long TTL, two days for `.com`. So the preparation must be done before:

- Two providers in the NS set, with the same records created from code. DNSSEC with two providers needs extra planning.
- Longer TTLs for names that rarely change.
- The status page on a different domain with a different provider.
? {2-3} A partner says "your domain does not resolve", but it works for you. How do you find the difference?
! I ask for facts first: the exact name, the command they ran, its full output, and which resolver they use. The `status` line decides the direction.

- **SERVFAIL** for them only: their resolver may validate DNSSEC and mine may not. I test with a validating resolver, and check the DS record.
- **NXDOMAIN**: a cached negative answer, a filter on their network, or a private zone with our name.
- **Timeout**: their network cannot reach our name servers. I ask them to run `dig @ns1.example.com name`, with and without `+tcp`.
- **An old address**: normal caching.

I also ask each of our name servers for the SOA record. If one of four servers is broken, only some users notice, and my own test may always reach a good one.
? {2-3} Why might a team use a separate domain for internal names, and which name would you choose?
! With one name for both, the private and the public zone can drift apart, and people get different answers without knowing why. A separate name makes it clear which side a host belongs to.

I would use a subdomain of a domain that we **own**, for example `int.example.com`. We can then get normal certificates with the DNS-01 challenge, and nobody else can register the name. An invented ending such as `.company` is risky, because it could become a real top level domain. `.local` is reserved for multicast DNS and causes strange delays. The name `.internal` is reserved for private use, but public authorities cannot issue certificates for it, so it needs a private CA.

One caution: certificates from a public CA appear in public Certificate Transparency logs. So internal host names become visible, unless I use a wildcard.
? {0-1} How does a pod in Kubernetes find a service in another namespace?
! It uses the name `service.namespace`, for example `orders.shop`. The search list in the pod adds `svc.cluster.local`, so the full name is `orders.shop.svc.cluster.local`. CoreDNS answers with the virtual IP of the Service, and the rules on the node send the connection to one of the pods.

The short name `orders` works only inside the same namespace. A common mistake is to copy a configuration to another namespace and to forget this. The error is then "name not known", not "connection refused".
? {0-1} What is a private DNS zone, and why would you use one?
! It is a zone that answers only inside chosen networks, for example one VPC. `db.int.example.com` gives `10.20.64.8` to our servers, and it does not exist for the rest of the world.

I use it to give stable names to internal systems. If the database moves, I change one record, not the settings of twenty services. It also keeps internal names out of public DNS.

If a name works on one server and not on another, I check first whether the zone is attached to both networks.
? {0-1} Why should DNS records be kept in Git instead of being edited in a web console?
! Because a small typing error can take the whole site offline, and a web console shows neither why a change was made nor who checked it.

With files in Git, another person reviews each change, and a tool shows the plan before it is applied. I can see the history, go back to an old version and restore a deleted zone.

The rule must then be the same for everyone. If someone also edits by hand, the files and the real zone become different, and the next run may remove the manual change.
? {1-2} DNS lookups in your cluster time out at busy times only. The DNS servers of the cloud are healthy. What do you check?
! I look for a limit along the path from pod to resolver.

1. **CoreDNS**: CPU, memory, restarts, latency and the number of NXDOMAIN answers. Many of these point to `ndots`.
2. **Where the CoreDNS pods run**: AWS allows 1,024 packets per second from one network interface to the VPC resolver. Two CoreDNS pods on the same node share it.
3. **Connection tracking on the node**: a full table drops UDP packets.
4. **The clients**: does one service open a new connection for each request?

Fixes in this order: reuse connections, lower `ndots`, spread CoreDNS over nodes, and add a cache on each node.
? {1-2} You must delete a DNS record that looks unused. How do you do it safely?
! "Looks unused" is a guess, so I collect facts first. I search the code and configuration for the name, and I look at the query logs of the zone for some weeks. A monthly job may need it only once.

Then I ask the owner, if the record has one. I lower the TTL, and wait for the old TTL to pass. I delete the record at a time when people are at work, and I keep its old value in the ticket. With the short TTL, I can restore it quickly.

The other direction is important too: a record that points to a deleted cloud resource must go, because of subdomain takeover.
? {1-2} An outage was fixed at 12:05, but some customers have errors until 13:00. How do you explain this to your manager?
! The correct data is published, but copies of the wrong data are still stored in resolvers that we do not control. Each copy is thrown away when its time, the TTL, is over. Our TTL was one hour, so the last users recover about one hour after they stored it.

We cannot clear these caches, apart from a few public resolvers that offer a page for it. Users can restart the app or clear the cache on their own device, which helps only if the copy is there.

For the next time, I suggest a shorter TTL on this name, and lowering it before planned changes.
? {2-3} Design the DNS for a company with an office, two VPCs and a Kubernetes cluster.
! I start with names, so that each part has one clear owner:

| Zone | Where it lives |
|---|---|
| `example.com` | Public DNS, two providers if the budget allows |
| `int.example.com` | Private zone, attached to both VPCs |
| `corp.example.com` | DNS server in the office |
| `cluster.local` | CoreDNS |

Pods ask CoreDNS, which forwards other names to the VPC resolver. An outbound endpoint with a rule sends `corp.example.com` to the office. The office forwards `int.example.com` to an inbound endpoint. Both endpoints use two zones, so that one failure is not enough to break them.

All records are in Git. ExternalDNS writes only the names of the cluster. I monitor lookups from the office, from a pod and from the internet, because each one uses a different path.
? {2-3} An automated system updates DNS for thousands of servers. How do you stop it from publishing something dangerous?
! I assume that it will be wrong one day, and I limit what it can do.

- **Order**: every plan has a version. The write succeeds only if the version is newer than the published one, and this is checked in the same atomic step. A check that is done earlier can be out of date.
- **Limits**: it may never publish an empty set or remove more than a fixed share of the addresses at once. In that case it keeps the last good answer and calls a human.
- **Steps**: it changes one location first, tests it from outside, and then continues.
- **Clean-up**: old plans are deleted only if nothing uses them, with a delay.
- **Stop button**: people can freeze the automation and edit the record by hand, and they practise it.

I would also show the age of the last successful update on a dashboard, because silence is a failure too.
? {2-3} The TTL is 60 seconds. After a failover some clients use the old address for an hour. Name the possible reasons.
! I go through everything between the record and the socket. **Open connections** come first: a pool or an HTTP/2 connection never looks up the name again. Then **runtime caches**: Java has its own time, and old JVMs with a security manager cached for ever. Then programs that resolve **once** at the start, such as a proxy with a fixed upstream name. Then resolvers that set a **minimum TTL** or serve expired answers.

To find out, I look at the old server: which clients still connect, and are these new or old connections? The general repair is a maximum connection lifetime, a short runtime cache, and an old server that forwards for some time.
? {1-2} What is the difference between NXDOMAIN, NODATA and SERVFAIL for a cache?
! NXDOMAIN says that the name does not exist at all. It is cached for the negative TTL and is valid for all types and for all names below. NODATA says that the name exists but has no record of this type, so only this type is remembered as missing.

SERVFAIL is not a statement about the name. The resolver failed, for example because servers are dead or DNSSEC is wrong. It is kept only for a short time, between one second and five minutes, so that a broken domain does not cause a storm of retries.
? {2-3} How do you make a Java service follow a DNS failover quickly?
! I look at three clocks. The first is the record's TTL. The second is the JVM cache: 30 seconds by default for good answers. I set the security property `networkaddress.cache.ttl` to about 5. It must be set as a security property, not as a normal `-D` option. The third is the connection pool. An open connection does not look up the name, so I set a maximum lifetime of a few minutes and a validation or a socket timeout, so that dead connections leave the pool.

Then I test it with a planned failover and measure the time until the first successful request.
? {2-3} Your Python client has a timeout of 2 seconds, but some calls take 10. How is that possible?
! The timeout covers connecting and reading, not the DNS lookup. `getaddrinfo` runs in the C library with its own times: 5 seconds for each try and two tries by default. With a dead name server this gives 10 seconds or more.

I measure the lookup separately to prove it. Then I repair the resolver, set `options timeout:1 attempts:2`, reuse connections, and keep a small address cache. If I need a hard limit, I run the lookup in a thread and stop waiting for it.
@@sources
- DNS interview questions and answers, The Knowledge Academy | https://theknowledgeacademy.com/blog/dns-interview-questions
- DNS interview questions, InterviewPrep | https://interviewprep.org/dns-programming-interview-questions/
- Advanced DNS interview questions, GUVI | https://www.guvi.in/blog/advanced-dns-interview-questions-for-senior-engineers/
- DNS exercises, bregman-arie devops-exercises on GitHub | https://raw.githubusercontent.com/bregman-arie/devops-exercises/master/topics/dns/README.md
- How DNS resolves a name, Design Gurus | https://www.designgurus.io/course-play/grokking-devops-and-sre-interviews/doc/how-dns-resolves-a-name
- DNS questions, Wizard Zines | https://questions.wizardzines.com/dns.html
- DNS for Services and Pods, Kubernetes documentation | https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/
- Networking interview questions by level, Adaface | https://www.adaface.com/blog/networking-interview-questions
- Networking interview questions, GeeksforGeeks | https://www.geeksforgeeks.org/computer-networks/networking-interview-questions/
- Networking interview questions, Unstop | https://unstop.com/blog/networking-interview-questions
- Understanding Amazon DNS, AWS documentation | https://docs.aws.amazon.com/vpc/latest/userguide/AmazonDNS-concepts.html
- Resolving DNS queries between VPCs and your network, AWS documentation | https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resolver-overview-DSN-queries-to-vpc.html
- ExternalDNS documentation | https://kubernetes-sigs.github.io/external-dns/latest/
- Customizing DNS service (CoreDNS), Kubernetes documentation | https://kubernetes.io/docs/tasks/administer-cluster/dns-custom-nameservers/
- DynamoDB event of October 2025, AWS | https://aws.amazon.com/message/101925/
- 1.1.1.1 incident on July 14, 2025, Cloudflare | https://blog.cloudflare.com/cloudflare-1-1-1-1-incident-on-july-14-2025/
- Service disruption of July 2021, Akamai | https://www.akamai.com/blog/news/akamai-summarizes-service-disruption-resolved
- Serving stale data, RFC 8767 | https://datatracker.ietf.org/doc/html/rfc8767
- RFC 2308, Negative Caching of DNS Queries, RFC Editor | https://www.rfc-editor.org/rfc/rfc2308.txt
- RFC 9520, Negative Caching of DNS Resolution Failures, RFC Editor | https://www.rfc-editor.org/rfc/rfc9520.txt
- RFC 8020, NXDOMAIN: There Really Is Nothing Underneath, RFC Editor | https://www.rfc-editor.org/rfc/rfc8020.txt
- cache plugin, CoreDNS | https://coredns.io/plugins/cache/
- Functional differences from glibc, musl wiki | https://wiki.musl-libc.org/functional-differences-from-glibc.html
- resolv.conf(5), Linux manual pages | https://man7.org/linux/man-pages/man5/resolv.conf.5.html
- Package net, name resolution, Go documentation | https://pkg.go.dev/net
- Node.js dns module, implementation considerations | https://nodejs.org/api/dns.html
- Set the JVM TTL for DNS name lookups, AWS SDK for Java | https://docs.aws.amazon.com/sdk-for-java/latest/developer-guide/jvm-ttl-dns.html
- Using NodeLocal DNSCache in Kubernetes clusters, Kubernetes documentation | https://kubernetes.io/docs/tasks/administer-cluster/nodelocaldns/
- RFC 7871, Client Subnet in DNS Queries, RFC Editor | https://www.rfc-editor.org/rfc/rfc7871.txt
- EDNS Client Subnet guidelines, Google Public DNS | https://developers.google.com/speed/public-dns/docs/ecs
- 1.1.1.1 FAQ, Cloudflare | https://developers.cloudflare.com/1.1.1.1/faq/
- Root KSK rollover, ICANN | https://www.icann.org/resources/pages/ksk-rollover
