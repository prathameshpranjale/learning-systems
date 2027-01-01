@@ 0 | How a DNS lookup works
Simple: People remember names, but computers need numbers to find each other. DNS gives you the number (the IP address) for a name. No single computer knows all names. So a helper, called the resolver, asks one server after another until it finds the right one. It keeps the answer for a while.
Like: Asking for a book in a big library
- user > user-check=librarian | You ask where a book is. The librarian does not know, but knows whom to ask. | Your device asks the resolver
- user-check > signpost > signpost* | The main desk says, "Ask floor 3." Floor 3 says, "Ask the history room." | The root and the .com servers name the next server
- book=shelf_12 > notebook-pen* | The history room knows the shelf. The librarian tells you and makes a note for the next reader. | The authoritative server answers, the resolver stores it
Breaks: A note in a library can stay for years. A DNS answer comes with an end time (the TTL), and after that the resolver must ask again.
Remember:
- Your device asks for the final answer (recursive). The resolver goes from server to server (iterative).
- Most lookups end in a cache nearby, so the root servers are rarely asked.
- If a site fails for customers of one provider only, test the same name with another resolver.
Quiz: 0, 3, 22
@@ 1 | Record types you must know
Simple: DNS stores several kinds of facts about a name. Each fact is a record, and each record has a type. One type gives the address, one says where mail should go, and one says that this name is another name for something else. Whoever asks must say which type they want.
Like: The address cards of a small bakery
- id-card > house=A | The main card shows the street address of the shop. | A: from a name to an IPv4 address. AAAA: to an address of the newer kind, IPv6
- id-card > mail > store=MX | For letters, the card names another shop that accepts them. | MX: the name of the mail server, not its address
- id-card=www > id-card*=bakery | A second card says only: "See the card of the bakery." | CNAME: an alias, so the other name must be looked up
Breaks: On paper you could add a phone number to the second card. In DNS, a name with a CNAME may have no other ordinary records.
Remember:
- CNAME and MX point to names. Only A and AAAA records give an address.
- The top name of a domain, such as example.com, cannot be a CNAME. Many providers offer ALIAS records for it.
- SPF is a record that lists who may send your mail. Keep only one: with two, the check fails and mail can land in spam.
Quiz: 1, 7
@@ 2 | TTL, caching and safe migrations
Simple: A resolver, the server that looks up names for you, keeps a copy of each answer. The TTL says for how many seconds a copy may be used. After you change a record, old copies stay in use until their time is over. So you must prepare a move before you make it.
Like: Printed bus timetables
- calendar=1_day > users | Everybody has a printed timetable. It says: "Valid for one day." | A record with a TTL of 24 hours in many caches
- bus!=old_stop > users | You move the stop today. People with an old print still wait at the old place. | The record is new, but old copies are still in use
- bus=old bus*=new > users | Better: print timetables for one hour first. Then move the stop, and serve both for a while. | Lower the TTL early, and keep the old server running
Breaks: Everybody throws an old timetable away one day. Some programs never do: they look up a name once at the start and keep the address.
Remember:
- Lower the TTL at least one full old TTL before the change, not together with it.
- DNS changes are not pushed out to anybody. Old copies end at different times.
- "This name does not exist" is stored too. Create a new record before anyone asks for it.
Quiz: 2, 6
@@ 3 | DNS for scaling, service discovery and security
Simple: DNS can give different answers to different users. So it can share visitors between servers, send them to a region nearby, or lead them away from a broken one. Programs find each other with it too (service discovery). But it reacts slowly, because users keep an old answer until its time is over.
Like: A city line that tells you which clinic to visit
- phone-call > map-pin* map-pin~ | You call the line, and it names a clinic near you. | DNS chooses a server by region, weight or health
- hospital! > phone-call > hospital* | That clinic closes. From now on, callers hear the name of another one. | Failover: a health check fails, and the answer changes
- user > hospital! | You called a minute earlier, so you still go to the closed one. Nobody calls you back. | Old answers stay in use until the TTL ends
Breaks: You can tell the city line where you are. DNS normally sees only your resolver, so a far resolver can lead you to the wrong region.
Remember:
- The outage for a user can last as long as the detection time plus the TTL. Expect minutes, not seconds.
- DNS cannot move open connections. For a repair within seconds, use a load balancer (it shares out requests) or anycast (one IP in many places).
- Remove records that point to deleted cloud resources, or an attacker can take over the subdomain.
Quiz: 8, 9
@@ 4 | Inside a DNS message
Simple: Every DNS question and every answer uses the same short form with fixed parts. So very different devices can talk to the same servers. If you know the parts, you can tell a wrong name from a missing record, and see when an answer was cut off.
Like: A request form at the town archive
- file-text=no._417 > archive | You write a number on the form and one question: "Where is Mill House?" | The query: an ID, a name and a record type
- archive > file-text*=no._417 | The answer has the same number, so you know that it belongs to your question. | The reply must have the same ID, port and question
- file-text! > phone-call* | The answer is too long for the form. A mark tells you: "Cut off, please call." | The TC flag: the client asks again over TCP, which can carry long answers
Breaks: An archive can number its forms one by one. A DNS ID must be random, so that a stranger cannot guess it and send a false answer.
Remember:
- NXDOMAIN: the name does not exist. NOERROR with zero answers: the name exists, but not this record type.
- Open port 53 for UDP (short messages) and for TCP (long ones). If TCP is blocked, names with large answers fail.
- SERVFAIL: the server could not get an answer. REFUSED: this server does not want to answer you.
Quiz: 10, 23
@@ 5 | Reading dig output line by line
Simple: dig is a tool that asks DNS and shows the answer with all details. You need it when a name leads to the wrong place. Three things matter most: the result, the time for which the copy is still valid, and the server that gave the answer.
Like: One dig answer in three looks
- search > badge-check=NOERROR | First the status. NOERROR is good, but check that the number after ANSWER is not 0.
- timer=212_s > timer*=202_s | Then the TTL. Ask again after 10 seconds. If the number went down, you see a stored copy.
- search > server*=192.168.1.1 | Last the SERVER line: who answered? People often argue because they asked two different servers.
Remember:
- Also ask the domain's own name server. If it has the new value and your resolver has the old one, wait for the TTL.
- The `aa` flag says that the domain's own server answered. `dig +trace` shows each step from the root down.
- `dig` ignores the hosts file, a list of names on your computer, and your application does not. Compare with `getent hosts`.
Quiz: 5, 15
@@ 6 | Zones, delegation, glue and zone transfers
Simple: One team cannot manage all names of the world. So the owner of a name can hand over a part below it to the servers of another team. This is called delegation. The part that one set of servers manages is called a zone. At least two servers should hold each zone.
Like: City hall and the harbour office
- landmark > anchor | City hall does not answer questions about the harbour. It says: "Ask the harbour office." | Delegation: NS records in the parent zone
- landmark > map-pin*=address | You would have to ask the harbour office for its own address. So city hall gives you that too. | Glue: the parent also stores the server's IP address
- file-text*=new,_no._1 > file-text!=old,_no._1 | In the office, desk 1 changes a plan but not its number. Desk 2 compares only numbers and keeps the old plan. | The second server (secondary) copies only if the serial number went up
Breaks: If the harbour office moves, city hall will hear of it. In DNS nobody tells the parent. You must change the entry there yourself.
Remember:
- NS records exist in the parent and in the zone itself. If they differ, lookups can be slow or fail.
- Raise the serial number with every change, or the secondaries keep serving the old zone.
- In a zone file, a name without a final dot gets the zone name added. This is the classic mistake.
Quiz: 11, 16, 21
@@ 7 | The client side: resolv.conf, search domains, Kubernetes ndots and DHCP
Simple: Many DNS problems start on the computer that asks. A small file tells it which servers to ask, how long to wait, and which endings to add to short names. A bad setting there can make every lookup slow, although the DNS servers work well.
Like: A courier with a short address
- package > house!=street house!=district | The label says only "Mill House". The courier tries this street, then this district. Nothing. | The search list: endings are added to the name first
- package > house*=other_town | At last the courier takes the name as it is written, and finds the house in another town. | Kubernetes, a system that runs apps on many machines, tries an outside name as written last (ndots:5)
- phone! > hourglass > phone* | To ask the way, the courier calls a number. No reply, so after a wait the next number is called. | Dead first server: 5 seconds, then the second one
Breaks: If the first number says "no such house", a courier may still call the second. The usual Linux resolver (glibc) believes this answer and stops.
Remember:
- A second name server helps if the first is silent or has an error. It does not help after "no such name".
- In Kubernetes, one outside name can cost 8 queries. A lower ndots or a final dot avoids most of them.
- DHCP tells a client which DNS server to use, so a wrong DHCP setting can break DNS for a whole office.
Quiz: 12, 13, 19
@@ 8 | Setting up a domain from zero, step by step
Simple: You bought a name and want a website and mail on it. Up to four companies are involved: one sells the name, one answers DNS questions, one runs the website, and one runs the mail. A few records connect them. The hard part is often to know where to change what.
Like: Opening a shop in a small town
- id-card > landmark | You register the name of your shop at the trade office. | The registrar sells the name and informs the registry
- landmark > book-open* | The office notes which town guide has your entry. | NS records name your DNS host
- book-open > store | In that guide you enter the address of the shop and of your mailbox. | A, AAAA and MX records at the DNS host
- pencil > badge-check* | An inspector asks you to add a secret word to your entry. It is there, so the shop is yours. | You add a DNS record and get a certificate, needed for HTTPS (DNS-01 check)
Breaks: A shop can be in two town guides. In DNS, only the servers that the registrar has passed on count. Changes in another place have no effect.
Remember:
- Create all records at the new DNS host first, then switch the name servers. Keep both zones equal for two days.
- A wildcard certificate (for all subdomains) from Let's Encrypt needs a DNS check. A file on the web server is not enough.
- Turn on automatic renewal. If the domain expires, the website and the mail stop together.
Quiz: 18, 20
@@ 9 | DNS troubleshooting playbook
Simple: A name does not work. The cause can be on your computer, at the resolver, or at the owner of the name. Do not guess. Find out who has the problem and what changed. Then test one station after the other. The first wrong answer shows where to look.
Like: No water in the kitchen
- droplet! > house house house | First question: is it only this kitchen, or the whole street? And did anyone work on the pipes? | Who is affected, which names, and what changed?
- droplet=tap droplet=cellar droplet=street | The plumber tests the tap, then the cellar, then the pipe in the street. | Ask the app, the resolver, then the zone's own server
- droplet!=cellar wrench* droplet=street | The street has water and the cellar does not. So the fault is between these two. | Right at the source, wrong at the resolver: often an old copy
Breaks: After a repair, water comes back for everybody. Old DNS answers stay in caches until their TTL ends, so some users wait longer.
Remember:
- SERVFAIL, but `dig +cd` gives an answer: the signature check (DNSSEC) fails, often after a move to a new DNS host.
- It works, fails, and works again: ask each name server separately and compare the serial numbers.
- If a recent change caused the incident, undo it first and study it later.
Quiz: 14
@@ 10 | DNSSEC, DoT and DoH: what each one protects
Simple: With classic DNS, others on the way can read your question, and a false answer looks like a real one. These are two problems with two solutions. DoT and DoH hide the question on its way to the resolver. DNSSEC adds a signature, so that a resolver that checks it notices a false answer.
Like: A postcard, an envelope and a signature
- file-text > eye! | You send your question on a postcard. Everybody who carries it can read it. | Classic DNS: not encrypted
- mail* > eye-off | In a closed envelope, only the office that opens it can read your question. | DoT and DoH (DNS over TLS or HTTPS): encrypted up to the resolver
- signature* > badge-check | The answer is signed. Everybody can read it, but whoever checks the signature sees any change. | DNSSEC: signed by the owner of the zone
Breaks: You may know a signature by sight. A resolver does not: each level confirms the key of the level below, and it trusts only the root key from the start.
Remember:
- DNSSEC signs but hides nothing. DoT and DoH hide the question but do not prove that a record is genuine.
- The DS record in the parent zone confirms your key. Before you move a signed zone, remove it and wait until all copies expire.
- A wrong DS record takes the whole domain offline for everyone whose resolver checks signatures.
Quiz: 4
@@ 11 | After the answer: IPv4 or IPv6, HTTPS records and uneven load
Simple: DNS can return several addresses for one name: an IPv4 and an IPv6 address, or several servers. The client must choose. A browser soon tries a second address if the first one is silent. Many programs wait, or never try another. So the browser can be fast while your script is slow.
Like: A shop with two doors
- user > door-closed! door-open~ | You pull at the front door. It does not move, and nobody says why. | IPv6 is usually tried first. Here its packets vanish
- timer=250_ms > door-open* | After a short moment you also try the side door, and you are in. | Browsers start IPv4 too (Happy Eyeballs)
- user > door-closed! > hourglass | Another visitor stays at the front door and waits for a very long time. | A simple program waits for the full timeout
Breaks: A visitor would complain about the broken door. Browsers hide the fault, so nobody notices it until a script becomes slow.
Remember:
- Compare `curl -4` with `curl -6`. If only one of them is slow, you have found the broken address family.
- Several A records share the load only roughly, because one stored answer can serve thousands of users.
- A new server in DNS gets little traffic until old answers expire and open connections end.
Quiz: none
@@ 13 | DNS in the cloud and in Kubernetes, end to end
Simple: In a company, names live in several places: in the group of machines that runs the apps (the cluster), in the private cloud network, in the office and on the public internet. Each question goes to the nearest DNS server, which passes it on if the name belongs elsewhere. If you know this path, you can find the broken station.
Like: Looking for a phone number at work
- user > clipboard-list*=team | You ask the team assistant. For people in your team, the number is on the team list. | CoreDNS answers names of the cluster itself
- clipboard-list > building*=company | For anybody else, the assistant asks the company switchboard, which has its own list. | The cloud network's resolver, with its private zones
- building > book-open*=public | If the name is not from the company, the switchboard uses the public phone book. | Public DNS answers the rest
Breaks: People can call several times until they get through. The AWS resolver drops questions above 1,024 packets per second from one network interface.
Remember:
- A rule that blocks all outgoing traffic of pods (the running apps) also blocks DNS. Always allow port 53 to CoreDNS.
- Run the CoreDNS pods on different nodes (machines), so that they do not share one limit to the cloud resolver.
- A normal Service, one name for many pods, is found even if none is ready. "Connection refused" after a good lookup is not a DNS fault.
Quiz: 24, 25, 26
@@ 14 | DNS as code and safe changes
Simple: One wrong DNS record can stop a whole company, and stored copies make "undo" slow. So teams keep their records in files, as they do with program code. A tool shows what would change, and a second person reads it. Then the tool makes the change, and a test checks the result.
Like: New door signs for a big hotel
- pencil > clipboard-list | Before anyone touches a sign, you write a list of all changes. | Records in files, and a plan made by the tool
- clipboard-list!=minus_212 > user | A colleague reads it and asks: "Why do we remove 212 signs?" You stop in time. | Review, and a limit on deletions
- signpost~ signpost!=gap signpost*=new | The old sign is gone and the new one is not up. Guests think that the room does not exist. | The replace trap: delete first, create later
Breaks: In the hotel, the gap ends with the new sign. Resolvers remember "does not exist" for some time, so 20 seconds can become 5 minutes.
Remember:
- Read the deletions first. Let the pipeline stop if a plan removes more than a small share of the records.
- If DNS sends 5% to a new server, that is 5% of the lookups, not of the users. One stored answer can serve all customers of a provider.
- The TTL is the price of your next mistake. Lower it before a risky change, and wait until the old TTL has passed.
Quiz: 28, 29
@@ 15 | When DNS takes everything down: outage patterns and lessons
Simple: Most connections begin with a name. So when DNS fails, everything seems broken at once, even servers that are healthy. The cause is often a change or an automatic tool. It gets worse if the people who repair it need the same DNS for their own tools.
Like: A locksmith in front of a locked workshop
- door-closed! key=inside | The door has shut. All tools and the key are inside the workshop. | Circular dependency: the repair tools need the broken DNS
- house=neighbour > key* > door-open | Luckily the neighbour has a second key, and the locksmith tried it last month. | A way in without DNS: saved IP addresses, own network
- users users users > store! | All waiting customers rush in together, and the shop has to close again. | Everybody tries again at once, and the server falls over
Breaks: A locked door is easy to see. A DNS record that is empty by mistake is a valid answer, so caches accept it and drop the good address.
Remember:
- Ask first, "What changed?" Undo that change, and investigate afterwards.
- Clients should wait longer after each failure, plus a random time. Let traffic come back in steps.
- A resolver that serves expired answers helps if nobody replies. It does not help if the reply is empty.
Quiz: 30, 31
@@ 16 | Every cache a lookup passes: hit, miss, expiry and failure
Simple: On its way, a lookup can pass many stores: in your program, in the computer, in the cluster and at the resolver. Each one keeps answers by its own rules. After a change, one forgotten store can still give out the old address. So it is not always enough to wait for the end time of the record (the TTL).
Like: Milk in several fridges
- milk > refrigerator=shop refrigerator=home | The date on the milk stays the same when it moves from the shop to your fridge. | Caches pass on the time that is left, so TTLs do not add up
- milk > glass-water!=3_more_days | Somebody pours it into a jug and writes "good for 3 more days", without looking at the date. | Java keeps an address for 30 seconds, whatever the TTL says
- glass-water* > user | Somebody else already has a full glass and does not open any fridge. | An open connection never asks DNS again
Breaks: Nobody keeps a note "there is no milk" for hours. DNS does this: a stored "does not exist" can hide a new record for a long time.
Remember:
- Plan a change with three times: the TTL, the cache of the language (such as Java), and the lifetime of open connections.
- Ask each layer the same question, starting at the source. The first one with the old value is the one to wait for.
- NS records also have a TTL in the parent zone, often two days. Keep the old DNS provider running that long.
Quiz: 32, 33
@@ 17 | What your language does with a name: glibc, musl, Java, Go, Node and Python
Simple: Two programs on the same computer look up the same name, and one is fast while the other is slow or wrong. The reason is the code between the program and the network. Some languages store answers, some do not. Some ask servers in order, some ask all at once.
Like: Three assistants, one question
- user > phone=A phone~=B | The first assistant calls office A, and tries office B only if A does not pick up. | glibc (most Linux images): one server after the other
- user > phone*=A phone*=B | The second calls both at once and believes whoever speaks first. | musl (Alpine images): all servers together
- user > notebook-pen*=30_s | The third looks into a notebook first. A note may be up to 30 seconds old. | Java has its own cache. Python, Go and Node have none
Breaks: Two offices of one company should say the same. If your two name servers know different names, the second way gives random results.
Remember:
- glibc sends two questions, for IPv4 and for IPv6. If one gets lost, it waits 5 seconds and asks again.
- In Python, the timeout of a request does not limit the lookup, so a call can take longer than you allowed.
- A lookup returns a list of addresses. Try the next one if the first does not connect.
Quiz: 34, 35
