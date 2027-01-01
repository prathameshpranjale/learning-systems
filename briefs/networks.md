@@ 0 | The layer model, and why interviewers ask about it
Simple: Sending data to another computer is a big job, so it is split into layers. Each layer does one small job and adds its own note around the data. One layer can change without breaking the others. Your app does not care whether Wi-Fi or a cable carries its data.
Like: A letter, an envelope and a delivery box
- file-text > mail=desk_12 | You write a letter and put it into an envelope with the number of a desk. | The HTTP request gets a TCP header with a port: the right program
- mail > package=street | The envelope goes into a box with the address of the office building. | The IP header names the right computer
- package=next_stop > truck | At each stop, the box gets a new sticker that names only the next stop. | The Ethernet header names the next device (its MAC address)
Breaks: A box can have almost any size. A packet cannot: the normal limit is 1500 bytes (the MTU), so large data is cut into many packets.
Remember:
- The wrappers answer four questions in this order: which message, which program, which computer, which next device?
- MAC addresses change on every step of the way. IP addresses stay the same, unless a router replaces them (NAT).
- To find a fault, test one layer after the other: name, host, port, encryption (TLS), application.
Quiz: 9
@@ 1 | IP addresses, subnets and private networks
Simple: Every device needs an address, as every house does. The first part of an IP address names the network, and the rest names the device. The older kind of address (IPv4) is scarce. So homes and offices use private addresses inside, and share one public address outside.
Like: An office with one public phone number
- phone=ext._5 phone=ext._6 | Each desk has a short number that works only inside. Other offices use the same numbers. | Private addresses, used again in many networks
- phone > user > phone-call | You call a customer. The operator uses the one public number and notes your desk. | NAT replaces your address and port with public ones
- phone-call > clipboard-list > phone* | The customer answers, and the note says which desk gets the call. | The NAT table leads the reply to the right device
Breaks: An operator can ask a stranger, "Whom do you want?" A NAT router cannot. It drops a new connection from outside, unless a port forwarding rule names a device.
Remember:
- The number after the slash says how many bits name the network. A /24 has 256 addresses, a /16 has 65,536.
- The private ranges are 10.0.0.0/8, 172.16.0.0/12 and 192.168.0.0/16. The public internet does not route them.
- Behind NAT, a whole office looks like one address. A request limit per IP can block many innocent users.
Quiz: 1, 5, 6
@@ 2 | Switching, routing and ARP
Simple: A computer can hand data directly only to devices in its own network. Everything else goes to a router, the way out, which is also called the gateway. To hand something over, the computer needs the hardware address (MAC) of the receiver. It asks everybody nearby for it, and this question is called ARP.
Like: A parcel for another hotel guest
- user > door-open=room_9 | The guest lives on your floor. You call out, "Who is in room 9?", and bring the parcel yourself. | Same network: ARP finds the MAC address, then you send directly
- user > user-check=front_desk | The guest lives in another hotel. You give the parcel to the front desk. | Other network: the frame (the data with its MAC label) goes to the default gateway
- user-check > signpost* > hotel | The desk has a list of ways. It follows the entry that describes the address most exactly. | Routing: the longest matching prefix (network part) wins
Remember:
- For a target in another network, the frame has the MAC address of the gateway but the IP address of the target.
- If several routes match, the most specific one wins. A /24 beats a /16, and 0.0.0.0/0 is the last choice.
- Amazon's cloud (AWS) has two firewalls. A security group remembers a request and lets the reply pass. A network ACL forgets it: replies need a rule.
Quiz: 20
@@ 3 | Load balancers, proxies and CDNs
Simple: One server cannot serve everybody, and any server can fail. A load balancer stands in front of several servers and shares the work between them. It regularly checks which of them are healthy. A proxy is a server that passes requests on. A CDN keeps copies of files close to the users, so many requests never reach your servers.
Like: The tills in a supermarket
- users > signpost* > calculator | At the front, a helper sends each customer to the till with the shortest line. | Load balancer with "least connections"
- calculator=till_1 calculator!=till_2 | Till 2 is not ready. The helper sends nobody there until it opens again. | Readiness check: no traffic for a server that is not ready
- shopping-cart shopping-cart shopping-cart > calculator | A family with many full carts stays at the one till that it was sent to. | One long HTTP/2 connection behind a layer 4 balancer
Breaks: A family can walk to a shorter line. Requests behind a layer 4 balancer cannot. A layer 7 balancer shares out each request instead.
Remember:
- Layer 4 sees IP addresses and ports, and balances connections. Layer 7 reads URLs and headers, and balances requests.
- gRPC (calls between services) keeps one long connection. A layer 4 balancer can send it all to one server, so balance at layer 7 or in the client.
- A failed liveness check restarts a server. Do not let it test the database, or one database problem restarts all app servers.
Quiz: 4, 8
@@ 4 | Latency numbers and debugging a connection
Simple: When two programs cannot connect, the way they fail is a clue. A quick "no" means that something answered. A long silence usually means that the data was dropped on the way. If the connection works but is slow, count the trips back and forth. Each one costs time, however much data the line can carry.
Like: Three calls to a shop
- phone-call > phone-off | You call and hear at once: "There is nobody at this number." | "Refused": a quick no, normally because no program listens there
- phone-call > hourglass! | It rings and rings. Nobody ever says anything. | "Timed out": no reply, often a firewall or a missing route
- phone-call phone-call phone-call > clock | They answer, but you call again for each question. The day is soon over. | Latency: many round trips one after another add up
Breaks: A quick "no" does not always come from the shop. A firewall with a REJECT rule can say it too, although the program is running.
Remember:
- "Refused" is useful news: packets travel in both directions. Check the program, the port and the listen address.
- Test in order: name (dig), port (nc), TLS and HTTP (curl). The first test that fails shows where to look.
- A 502 is a bad reply from the app, a 503 no healthy server or too much load, a 504 an app that was too slow.
Quiz: 2, 7
@@ 5 | The seven OSI layers one at a time, and a packet's journey
Simple: The OSI model divides the work of a network into seven layers, from signals on a cable up to the meaning of a message. Each layer solves one problem. If you follow one packet from a laptop to a server, you see which device reads which part, and what it changes.
Like: A suitcase on a trip with three vehicles
- luggage > tag*=final_city | Your suitcase gets a tag with the final city. The tag stays on for the whole trip. | The destination IP address (layer 3)
- bus > train-front > plane | For each part of the trip, it gets a new slip for the next vehicle only. | New MAC addresses on every link (layer 2)
- luggage > door-open=flat_80 | In the apartment house, the porter reads the flat number and brings it to your door. | The port names the right program (layer 4)
Breaks: Nobody rewrites the sender on your suitcase. A home router does: it replaces your private source address with its public one (NAT).
Remember:
- From 7 down to 1: application, presentation, session, transport, network, data link, physical.
- A switch reads MAC addresses. A router reads IP addresses. A layer 7 load balancer reads the HTTP request.
- OSI is a teaching model. The internet runs on TCP/IP, which joins the top three layers into one.
Quiz: 0
@@ 6 | Subnetting by hand: worked problems
Simple: A big network is cut into blocks, so that each team gets its own. Often you have one address and must find out where its block starts and ends. An address has 32 bits, and the number after the slash says how many of them name the network. The rest decides the size of the block.
Like: In which block is 192.168.10.77/26?
- calculator > ruler=64 | With /26, 32 minus 26 = 6 bits are left. Six bits can form 64 different numbers, so a block has 64 addresses.
- box=0 box*=64 box=128 box=192 | Blocks start at 0, 64, 128 and 192. The number 77 falls into the block that starts at 64.
- flag=64 laptop*=65-126 flag=127 | 64 names the network and 127 reaches everybody in it. The 62 addresses between are for devices.
Remember:
- The network address is the largest multiple of the block size that is not above your address.
- Two addresses in each subnet are not for devices. AWS reserves five, so a /28 there gives 11, not 14.
- Two devices in different blocks need a router, even if they are connected to the same switch.
Quiz: 10, 11, 12
@@ 7 | Joining a network: DHCP, ARP and what IPv6 changes
Simple: A laptop that joins a Wi-Fi network knows nothing about it. A server lends it an address for some time and names the way out (the gateway). This service is called DHCP. Then the laptop calls to everybody nearby to find the device that is the gateway. That is ARP.
Like: Arriving at a campsite at night
- tent~ > megaphone | You know nobody, so you call out: "Who can give me a place?" | DHCP discover: a broadcast to everyone
- user-check > ticket*=place_20 | The warden offers place 20 until tomorrow. You accept, and can ask for more days later. | Offer, request, acknowledge: an address on loan (a lease)
- megaphone > user=gate | Then you call: "Who keeps the gate?" Only the gatekeeper answers. | ARP: find the MAC address of the gateway
Breaks: You might recognise a false gatekeeper. ARP checks nothing, so an attacker in the same network can answer, "I am the gateway."
Remember:
- The laptop broadcasts its request, so that other servers see that their offers were not chosen.
- If an office laptop has an address that starts with 169.254, think "no DHCP server answered".
- IPv6, the newer IP, has no ARP and no broadcast. It finds neighbours with ICMPv6 messages, so never block all of them.
Quiz: 13, 14, 21
@@ 8 | ICMP: how ping and traceroute really work
Simple: When data cannot be delivered, somebody should say so. ICMP is the protocol for such short reports. Ping uses it to ask a computer, "Are you there?" Traceroute causes errors on purpose, and the error reports show which routers are on the way.
Like: Exploring a bus line with short tickets
- ticket=1_stop > map-pin | You buy a ticket for one stop. The driver puts you out: "It ends here, at Mill Road." | TTL 1 (it may reach one router): that router drops the packet and reports back
- ticket=2_stops > map-pin* | With a ticket for two stops, you learn the name of the second one. And so on. | TTL 2, 3, 4: each time one router further
- map-pin map-pin~=no_name map-pin | At one stop the driver says nothing. Later stops still get a name, so the bus does run. | Stars at one hop: the router passes data on but does not reply
Breaks: The bus comes back on the same road. Replies on the internet may take another way, and traceroute does not show it.
Remember:
- Ping has no port. A failed ping does not prove that a server is down, because many firewalls block ICMP.
- A slow or silent hop in the middle is no fault if all later hops answer normally.
- Never block all ICMP. Without the "packet too big" message, small pages can load while large ones hang.
Quiz: 16, 17, 19
@@ 9 | Inside a switch: MAC tables, VLANs, loops and topologies
Simple: A switch connects the devices in a building. It learns where each one is by reading who sent the data that comes in. If it does not know the receiver, it sends a copy to everybody. A VLAN splits one switch into separate networks, for example for staff and guests.
Like: A new caretaker without a room list
- mail > door-closed door-closed door-closed | A letter for the accountant arrives. Nobody knows the room, so every room gets a copy. | Unknown address: the switch floods the frame
- mail-open > notebook-pen*=room_2 | The accountant answers. The caretaker sees the sender and the room, and writes both down. | The switch learns from the source address of a frame
- mail > door-open*=room_2 | The next letter for the accountant goes to room 2 only. | Known address: the frame leaves through one port
Breaks: A caretaker stops when the same letter comes round again. A switch does not. Frames have no TTL, so a cable loop can bring the whole network down.
Remember:
- A switch learns from the sender's address. Devices that never send anything are forgotten, so their data is flooded.
- Spanning tree, a protocol between switches, blocks spare links, so that no loop can copy broadcasts for ever.
- Broadcasts stay in their VLAN. Traffic to another VLAN must pass a router or a layer 3 switch.
Quiz: 15, 22
@@ 10 | Ports, sockets, firewalls and VPNs
Simple: One computer runs many programs that use the network. A port is a number that says which program the data is for. The program sends and receives through a socket, its end of a connection. A firewall decides which data may pass. A VPN builds an encrypted path through a network that you do not trust.
Like: A building with numbered doors
- building > door-closed=22 door-closed=443 | One address, many doors. Behind each number you find another service. | The IP address finds the machine, the port finds the program
- user=from_A user=from_B > door-open*=443 | Many visitors use the same door. The clerk tells them apart by where they come from. | One server port, many connections: the client side differs
- shield > door-closed!=22 | The guard says "no" at once, or says nothing and lets you wait. | Firewall: reject gives a quick error, drop gives a timeout
Breaks: A visitor can come as often as they like. A client needs a free port of its own for each connection, and Linux has about 28,000 by default for one destination.
Remember:
- Five values identify a connection: the protocol, both IP addresses and both ports.
- Block everything, then allow what is needed. In many firewalls the first matching rule decides, so order matters.
- A VPN protects data only up to the VPN gateway. Behind it you still need HTTPS.
Quiz: 18, 23
@@ 11 | Packet switching, delay, error checks and Wi-Fi
Simple: Many people share the same cables and radio channels. So data is cut into small packets that travel between the packets of others. This uses the network well, but a packet can wait, get damaged or get lost. Distance also costs time, and a faster line cannot change that.
Like: A whole train for you, or one seat
- train-front armchair~ armchair~ | You rent a whole train. Most seats stay empty, but nobody can take them. | Circuit switching: a path reserved for one call
- users > train-front | Everybody shares the train. No seat is wasted, but at rush hour you wait. | Packet switching: shared links and queues
- users > door-open* > train-front | Wider doors let people get in faster. The ride to the next city takes as long as before. | More bandwidth shortens the sending, not the distance
Breaks: On a full platform, people wait. A network queue has a limit, and when it is full, packets are thrown away.
Remember:
- Delay has four parts: processing, waiting in queues, pushing the bits out, and travelling the distance.
- In fibre, 2,000 km take about 10 ms. "Buy more bandwidth" does not fix a long distance.
- Wi-Fi is shared and repeats lost frames, so its delay changes. Measure the slow cases, not only the average.
Quiz: none
@@ 12 | The IPv4 header, address classes and how routers learn routes
Simple: Between you and a server there are many routers. Each has a table that says which way leads to which addresses, and every packet carries the address to look up. A person can write this table. In large networks the routers fill it themselves, by telling each other what they know.
Like: Signposts in the mountains
- signpost=5_hours > house | Your signpost knows one way to the hut: 5 hours. | Router A knows a direct link with cost 5
- user > message-circle=2_hours | A hiker from the lake, one hour away, tells you: "From the lake it takes 2 hours." | A neighbour shares its distances (distance vector)
- signpost*=3_hours > house | 1 plus 2 is 3, so you change the sign. From now on everybody walks by the lake. | The router now sends this traffic through its neighbour
Breaks: If the hut disappears, people notice. Simple routers can go on telling each other about the old way. Routers that use OSPF avoid this, because each of them has the full map.
Remember:
- Routing builds the table slowly, in the background. Forwarding uses it for every packet, very fast.
- A static route does not react when its link fails. Write down why it exists, and who owns it.
- Each router lowers the TTL by 1. If no route matches and there is no default route, it drops the packet.
Quiz: 3
@@ 14 | Cloud networking hands-on: design a VPC for a three-tier app
Simple: In the cloud you build your own private network (a VPC) and decide who may reach what. People on the internet should reach only one part: the load balancer, which passes their requests on. The app servers and the database stay behind it, where nobody outside can open a connection to them.
Like: The rooms of a clinic
- users > user-check*=desk | Patients come in through one entrance, and only as far as the front desk. | Public subnet: the load balancer, open on port 443
- user-check > stethoscope | The doctors see only people who were sent by the desk. | App servers accept connections only from the load balancer
- stethoscope > archive=records | Only doctors may open the records room. It has no door to the street. | Database: open to the app only, with no internet route
Breaks: Closed rooms keep strangers out. They do not stop a doctor who carries papers out. A hacked app server can still send data out through NAT.
Remember:
- Only the route table makes a subnet public or private. Security groups then say who may talk to whom.
- Peering joins two private networks, and it is not passed on. If A is joined to B and B to C, A still cannot reach C.
- A direct way to S3, the file storage of AWS (gateway endpoint), is free. Through a NAT gateway, each gigabyte costs money.
Quiz: 24, 25, 26
@@ 15 | BGP: how the internet is joined together
Simple: The internet is made of tens of thousands of separate networks. They use BGP to tell each other which addresses they can reach. Each network then chooses one of the ways that it has heard about. BGP was built on trust, so one wrong message can send traffic to the wrong place.
Like: Villages that tell each other the way to the mill
- house=mill > megaphone | The village with the mill tells its neighbours: "The mill is here." | A network announces its own addresses
- house=mill > house > house | Each village passes this on and adds its own name to the list. | The AS path: all networks on the way
- house!=no_mill > megaphone | A far village says, "The mill is here", by mistake. Many carts now go there. | A hijack: false announcement, wrong destination
Breaks: A driver would choose the fastest road. BGP knows nothing about speed. It looks at business rules first, and then at the number of networks on the way.
Remember:
- The more specific prefix always wins. Somebody's wrong /24 takes traffic away from your /22.
- RPKI checks whether a network may announce a prefix. It checks only the origin, not the whole path.
- Your servers are healthy, but one country cannot reach you? Check which network announces your addresses there.
Quiz: 27, 28
@@ 16 | From home Wi-Fi to the server: where the path gets slow
Simple: The server is fast, but at home the app is slow. On the way are the Wi-Fi, the home router, the provider and the distance, and each of them can be the slow part. Two short tests help: measure the time to your router, and the time to a public address.
Like: One funnel for the whole family
- glass-water > funnel | You pour a glass of water into the funnel. It runs through at once. | Quiet line: a reply after 30 ms
- droplet droplet droplet* > funnel | Somebody empties a bucket into the same funnel. Now it is full to the top. | A phone uploads photos and fills the queue of the router
- glass-water~ > hourglass > funnel | Your next glass has to wait until the bucket has run through. | Bufferbloat: each packet of your video call waits
Breaks: You cannot make a funnel smart. A router with smart queue management keeps the waiting short, and limiting the upload helps too.
Remember:
- A slow ping to your own router points to the Wi-Fi. If only the public address is slow, look behind the Wi-Fi.
- A speed test shows how much data fits through. It can look good while a video call is not usable.
- Many providers put homes behind a second, shared NAT. Then port forwarding on your own router does not work.
Quiz: 29
@@ 17 | Troubleshooting lab: read these captures
Simple: Two computers cannot talk, and each team says that its own side is fine. A packet capture records what really passes at one place in the network. If you record at both ends at the same time, you can see in which direction the data gets lost.
Like: A camera at each end of a long tunnel
- camera=entry car car car | The first camera shows three cars that drive in, one after another. None comes back. | Capture on the client: the same SYN (a request to connect) again and again, no reply
- camera=exit car > undo-2 | The camera at the far end shows them too. Each car arrives, turns and drives back. | Capture on the server: SYN arrives, SYN-ACK leaves
- car! > signpost | So the way there is open. The cars get lost on the way back. | The reply is lost: wrong return route, or a firewall
Breaks: A car on the second camera has arrived. A packet in the server's capture may still be dropped by the server's own firewall.
Remember:
- One capture cannot show where a packet is lost. Record both sides during the same attempt.
- Silence after `[S]` (SYN): something got lost. `[R.]` (reset): a quick "no". The same full-size packet again and again: suspect the MTU.
- The times from curl count from the start, so subtract them. A long wait after TLS means a slow application.
Quiz: 30, 31
@@ 18 | From the wire to the socket: queues, offloads and where packets get lost
Simple: Data that arrives at a computer waits in several queues before a program reads it. Each queue has limited room. If one is full, packets are lost, often without any error message. But each place has a counter, so you can find out which one is too slow.
Like: Boxes that arrive at a warehouse
- truck > package > user | A truck brings boxes to a table. A worker takes them from there. | Network card, queues in the kernel, then your program
- package package package! > trash-2 | The worker is slow and the table is full. New boxes are thrown away, and the driver never knows. | The queue in front of a program is full: UDP packets are lost silently
- truck > user* user~ user~ | To keep the order, one worker takes all boxes of one truck. The others have nothing to do. | One flow (connection) always uses one queue and one CPU core
Breaks: This silent loss at the table is typical for UDP, which does not check if data arrives. With TCP, a slow program makes the sender slow down instead.
Remember:
- Read all counters twice, 10 seconds apart. The one that grows shows where packets are lost.
- tcpdump, a tool that records packets, sees incoming packets before the firewall does. A packet in the capture may never reach the program.
- One big tunnel can fill a single core while the others are idle, so the average CPU use looks harmless.
Quiz: 32, 33
@@ 19 | Connection tracking and NAT: the table that everything depends on
Simple: A router with NAT must remember every connection, or it cannot know where a reply belongs. Many firewalls do the same. They keep one row for each in a table. The table has limited room, and each row is deleted after some quiet time. Many strange network faults come from one of these two limits.
Like: The coat room of a theatre
- shirt > clipboard-list*=hook_40 | You hand in your coat. The clerk writes down your name and hook 40. | First packet: a new row with the inner address and public port
- ticket=40 > shirt | Somebody asks for number 40, and the clerk finds the right coat at once. | Each later packet and each reply finds its row
- clock > clipboard-list! | For a long time nobody asks, so the clerk crosses out the line. Nobody tells you. | Idle timeout: both ends still believe that they are connected
Breaks: A clerk tells you when all hooks are taken. A full table says nothing to new guests: old connections go on, and new ones time out.
Remember:
- Send a keepalive (a small sign of life) more often than the shortest idle limit on the path. AWS NAT gateways forget after 350 seconds.
- Needed rows = new connections per second x lifetime of a row. Closed connections still count for a while.
- Reuse connections first. A bigger table only gives you more time.
Quiz: 34, 35
@@ 20 | VXLAN and overlay networks: a frame inside a packet
Simple: In a cloud, many customers share the same physical network, and two of them may use the same private addresses. So the data of each customer travels inside another packet, from host to host. A number on it says to which customer's network it belongs. This is an overlay network, and VXLAN is the best-known format.
Like: Cars on a ferry
- car > ship | A road ends at the sea. The car drives onto a ferry, with everything that is in it. | The customer's frame becomes data in a packet between hosts
- car=42 car=43 > ship | Each car gets the number of its tour. Two cars may look the same, but the number differs. | The VNI: the number of the virtual network
- ship > car=42 | On the other side, the car drives off and goes on with its tour. | The other host unpacks the frame and delivers it
Breaks: A ferry company checks who comes on board. VXLAN checks no sender and encrypts nothing, so open its port only between your hosts.
Remember:
- VXLAN over IPv4 adds 50 bytes. If the real network carries 1,500 bytes, the inner MTU must be 1,450.
- Small requests work between two nodes, but large answers hang? Check the MTU of the overlay first.
- Each host has a table: which virtual address lives behind which host. Large clouds fill it in advance.
Quiz: 36, 37
