@@ 0 | TCP or UDP?
Simple: Programs on two computers need a way to send each other data. TCP sends lost parts again and hands over everything in order. UDP sends each message once and does not check if it arrives. That suits live talk, where old sound is useless.
Like: A wedding far away: the live call and the film
- camera > smartphone!=gap smartphone | You watch the wedding live. The picture breaks for a second, and the call goes on. | UDP: lost data is not sent again, and new data does not wait
- film=1 film!=2 film=3 > laptop | Later you download the film of the day. Piece 2 is missing. | TCP numbers the data, so a gap is noticed
- film*=2 > laptop | Piece 2 is sent again. Only then do you get the pieces after it. | TCP fills the gap before it hands over the rest
Breaks: UDP does not forbid a second try. A program can notice a loss and send again by itself. QUIC, which carries HTTP/3 web traffic, does this.
Remember:
- Use TCP when every byte must arrive. Use UDP when late data is useless, as in a live call.
- TCP is one long stream of bytes. Your program must mark where each message ends.
- Some company networks drop UDP without any error, so a call app also needs a way over TCP.
Quiz: 9, 23
@@ 1 | Opening and closing a connection
Simple: Before two computers exchange data with TCP, they check that each can hear the other. This costs one trip there and back. At the end, each side says separately that it has finished, so the other can still send what is left.
Like: A phone call to your aunt
- user > phone-call=Hello? | You call and ask: hello, can you hear me? | SYN: the client wants to open a connection
- phone-call=Yes > user | Your aunt says: yes, I hear you. Can you hear me? | SYN-ACK: the server agrees and asks the same
- user=Yes message-circle* | You say yes, and begin with your news at once. | ACK: the connection is open, and data can follow
- hand phone-off | You say: that is all from me. Your aunt finishes too, and says goodbye. | FIN: each side closes its own direction
Breaks: After the goodbye, the side that closed first does not forget the call at once. It waits for a while, so that late packets do not disturb a new connection.
Remember:
- Opening costs one round trip before the client can send data, so reuse open connections.
- A growing number of CLOSE_WAIT means a bug: your program does not close its side.
- TIME_WAIT is normal for the side that closed first. If there are very many, reuse connections.
Quiz: 3, 4, 11
@@ 2 | Reliability, flow control and congestion control
Simple: The internet can lose, repeat or mix up your data. TCP fixes that. It numbers every byte and sends again what got lost. It slows down when the receiver has little room, or when the road between them seems full.
Like: Sending a book by post, page by page
- file-text=1 file-text!=2 file-text=3 > mailbox | Page 3 arrives, but page 2 got lost. Your friend writes back: "I still wait for page 2." | Numbers and ACKs find a loss, and TCP sends that part again
- package package > inbox* | The mailbox is nearly full. Your friend asks you to slow down. | Flow control: the receiver says how much room it has
- car car car! > traffic-cone | The road seems jammed, so you send fewer pages, then slowly more. | Congestion control: the sender finds out what the network can carry
Breaks: A mailbox owner tells you when it is full. A road does not. The sender has to guess a jam from lost or late data.
Remember:
- Every byte has a number, so a missing part is noticed and sent again.
- Flow control protects the receiver. Congestion control protects the network.
- The smaller of the two limits decides how much can be on the way at once.
Quiz: 1, 6, 7

@@ 3 | TCP problems in production
Simple: An open connection is not always a working one. One side may close it while a new request is already on the way. A firewall may forget a quiet connection and tell nobody. Your program then waits for an answer that never comes, unless you set time limits.
Like: The side door of the archive
- user > door-open archive | A worker brings files to an archive. The side door stays open for the next visit. | A load balancer, which shares out requests, keeps its connection to an app server (the backend) open
- user file-text! > door-closed! | After five quiet minutes the archive locks the door, while the worker is on the way. | The backend closes first, and a request is lost: error 502
- user* > door-closed clock | New rule: only the visitor closes the door. The archive waits longer. | The balancer's idle limit is shorter than the backend's
Breaks: The worker sees that the door is locked. When a firewall forgets a connection, neither side gets a sign.
Remember:
- The side that sends the requests should be the first to close a quiet connection.
- Set a connect timeout and a read timeout. Without them, one slow service can hold all your threads (workers).
- Reuse connections. Opening a new one for every call can use up all local ports, the numbers that tell your connections apart.
Quiz: 8
@@ 4 | Inside a segment and a datagram
Simple: Data travels in small packets (TCP: segments, UDP: datagrams), each with a label in front. The label names the program and, with TCP, also the place where the data belongs. Each part of the way has a largest packet size. A packet that is too big for one part can disappear without a message.
Like: Moving house through a low tunnel
- package pencil | You write on each box for which room it is, and its number. | TCP header: port and sequence number
- truck > house | On normal roads, boxes of the usual size pass. | MTU: 1500 bytes is the usual largest packet
- package! traffic-cone | One tunnel is lower. Big boxes stop there, and nobody tells you. | A VPN (an encrypted path) allows less, and a firewall blocks the error message (ICMP)
- package* > house | You pack smaller boxes, and all of them arrive. | A lower MSS: less data in each segment
Remember:
- Small requests work, but large answers hang: think of the packet size, above all behind a VPN.
- The UDP header has 8 bytes and no sequence number, so UDP cannot notice a loss for you.
- The checksum finds accidental damage only. Protection against attackers comes from encryption (TLS).
Quiz: 16, 18
@@ 5 | Socket programming and message framing
Simple: Your program reads TCP data from a socket. It gets a row of bytes with no marks between the messages. One read can bring half a message, or two at once. So the sender writes the length in front of each message, and the reader collects bytes until one message is complete.
Like: Two notes on one strip of paper
- receipt > scissors! circle-help | A printer puts two notes on one strip without a gap. Where do you cut? | TCP is a stream and has no message borders
- receipt=3_one receipt=3_two | Now a number stands before each note: three letters, then three letters. | Length prefix in front of each message
- receipt~=3_o hourglass | The paper stops after one letter. You keep the strip and wait for the other two. | Buffer: hold the bytes until the message is complete
Remember:
- One read is not one message. Test your reader with one byte at a time, and with all bytes at once.
- Refuse a length above a fixed maximum, or one bad client can fill your memory.
- When send() succeeds, you know only that your own system has the bytes. Only a reply proves more.
Quiz: 2, 12, 14
@@ 6 | Tracing sequence numbers and the sliding window
Simple: A sender could wait for an answer after each packet, but then the line is empty most of the time. So it may send several packets at once. The receiver keeps telling it what has arrived and how much free room is left. This free room is the window.
Like: Packets 1 to 9, and room for four
- package*=1 package*=2 package*=3 package*=4 | The receiver has room for four. The sender sends 1 to 4, and then it must stop.
- check=1 check=2 package*=5 package*=6 | 1 and 2 have arrived and are read. The receiver confirms them, so 5 and 6 may go.
- hourglass package~=7 package~=8 package~=9 | The program reads no more, and the room is full. The sender stops and asks now and then.
Remember:
- An ACK names the next byte that is expected. After byte 3000 has arrived, it says 3001.
- Speed is at most the window divided by the round trip. A small window is slow over a long distance.
- To fill a line, bandwidth times round trip must be on the way. 1 Gbit/s and 80 ms need 10 MB.
Quiz: 10, 17, 21
@@ 7 | The full TCP state machine
Simple: For each connection, your computer remembers which step it is in: opening, open, or closing. Each step has a name, and the name tells you who must act next. So a list of these names shows where connections are stuck, and which side forgot to close.
Like: Moving out of a rented flat
- user > clipboard house | The tenant says: I am leaving. The landlord says: noted. | FIN and ACK. One side has closed, the other has not
- clipboard! hourglass user~ | The landlord forgets the papers. The flat is empty, but the contract stays open. | CLOSE_WAIT: the program still has to call close()
- signature user* clock | The landlord signs. The tenant stays a while, in case the last letter was lost. | TIME_WAIT: the last ACK can be sent again
Breaks: A landlord may remember one day. The system has no timer that ends CLOSE_WAIT, so a forgotten connection can stay until the program stops.
Remember:
- Many CLOSE_WAIT: our program forgets to close. Many FIN_WAIT_2: the other side does not close.
- TIME_WAIT protects you. It can repeat the last ACK, and it keeps old packets out of a new connection.
- Refused means that something answered no. Timed out means no answer. Reset means an open connection was cut.
Quiz: 0, 13, 22
@@ 8 | SYN floods and reading live traffic
Simple: A server keeps a small note for every connection that is only half open. An attacker starts very many connections and never finishes them, until real users find no room. The defence: the server still answers, but keeps no note. It hides the facts in its answer.
Like: False table reservations
- phone! phone! > notebook-pen! | Strangers reserve all tables with false phone numbers. Real guests find no place. | SYN flood: half-open connections fill the SYN queue
- ticket* > phone | Now the restaurant writes nothing down. It sends a secret code to the number of the caller. | SYN cookie: the facts are inside the sequence number
- user ticket-check > utensils | A real guest shows the code and gets a table. A false number never received one. | Only a correct final ACK creates a connection
Breaks: The code has little space, so some options of the connection can get lost. That is why Linux normally uses it only when the queue is full.
Remember:
- Many SYN-RECV entries point to a flood. A full accept queue (open connections that wait for the program) points to a slow program.
- SYN cookies save memory, not bandwidth. Very large attacks must be stopped before they reach you.
- In a capture (a record of the packets), a fast ACK and a late answer mean that the program is slow, not the network.
Quiz: 15, 19
@@ 9 | QUIC and HTTP/3 under the surface
Simple: With TCP, one lost packet holds back all data behind it, even data of other files. And when a phone changes its network, the connection dies. QUIC solves both. It travels in UDP packets, and adds resending, order and encryption itself. HTTP/3 is web traffic over QUIC.
Like: Three trucks on one road
- truck!=A truck~=B truck~=C | The road has one lane. Truck A stops, and B and C must wait behind it. | HTTP/2 over TCP: a loss in file A stops all files
- truck!=A truck*=B truck*=C | Now each truck has its own lane. Only A is late. | QUIC: independent streams, only file A waits
- house > hotel id-card* | You move to a hotel. You give your order number, and the delivery goes on there. | Connection ID: it survives a new network address
Breaks: One packet can carry data of several files. If it is lost, all of these files wait.
Remember:
- HTTP/3 does not lose data, although it runs on UDP. QUIC sends lost parts again.
- Some networks block UDP, so keep HTTP/2 over TCP working.
- A new QUIC connection needs one round trip before the request. TCP with TLS 1.3 needs two.
Quiz: 5, 20
@@ 10 | Connection pools, timeouts and dead peers
Simple: Opening a new connection for each request is slow. A pool keeps some connections open. A request borrows one and gives it back. If all are in use, the next request waits. This looks like a slow database, but the database has not even seen the request.
Like: Bikes to borrow at the station
- bike bike bike > user | Three bikes stand ready. You take one, ride, and bring it back. | Pool: open connections that requests borrow
- bike~ bike~ bike~ user! | Some riders keep a bike all day. Others must wait, although the roads are empty. | Slow queries hold connections, and requests wait
- bike! wrench bike* | A bike that stood outside too long is broken. The station replaces old bikes in time. | Idle time and lifetime limits remove dead connections
Breaks: You see that a bike is broken. A dead connection looks open, because a machine without power cannot say goodbye.
Remember:
- Connections in use = requests per second x seconds that each one is held. 200 x 0.05 = 10.
- Measure the wait for a free connection apart from the time of the query.
- Set your own timeouts. The defaults of the system can wait for minutes or hours.
Quiz: none
@@ 12 | Tuning and measuring a real service
Simple: A service becomes slow before it is fully busy. Requests do not come evenly, so some arrive together and wait in line. Test with a fixed number of requests per second, as real users send them. Find the point where the waiting grows fast, and stay below it.
Like: One person makes the coffee
- coffee > user | Each coffee takes one minute. Few guests come, and the wait is short. | Low load: the time is mostly work
- coffee users! clock! | Many guests come, sometimes three together. A coffee still takes one minute, but the line grows. | Near the limit: the time is mostly waiting
- user~ user~ > check! | In a test, two friends order only after they get their cup. So the line never grows. | A closed load test slows down and hides the problem
Remember:
- Send test requests at a fixed rate. Users who wait for each answer hide the overload.
- Reuse connections first. No setting of the system brings a similar gain.
- Measure, change one thing, and run the same test again.
Quiz: 24, 25
@@ 13 | Build it: a small HTTP server on raw sockets
Simple: A web server reads text from a connection and must find out where each request ends. An empty line ends the first part. A number in that part gives the length of the rest. The server must also survive clients that are slow, broken or hostile.
Like: One request, seen from inside the server
- file-text~ hourglass | Half a request arrives. The empty line is missing, so the server keeps it and waits.
- file-text* ruler | Now the empty line is there. The server reads the length and waits for the rest.
- file-text > send | The request is complete. The server answers and removes it from its memory.
- file-text* repeat | Some bytes are left. They belong to the next request, so it starts again.
Remember:
- Count the length in bytes, not in characters. The letter é is one character, but two bytes.
- Limit the time for the whole request. A limit for silence does not stop a client that sends very slowly.
- If it is unclear where the body (the second part) ends, refuse the request. A wrong guess helps attackers.
Quiz: 27, 28
@@ 14 | UDP in practice: voice, games and NAT
Simple: With UDP, an app must solve some problems itself. Sound arrives unevenly, so a call app waits a short moment before it plays it. And home routers block packets from strangers. Two phones can still talk directly if both send first, because that opens the way back.
Like: Two friends and two strict porters
- house shield-x! house | Two friends live in houses with a porter. Each porter sends strangers away. | A home router (NAT: one public address for the whole home) blocks packets that nobody asked for
- house phone-call* house | Someone whom both know tells each of them the address of the other. | A STUN server shows each side its own address, and a server passes it to the other
- house mail* mail* house | Both write at the same time. Now each porter expects mail from the other, and lets it in. | Hole punching: a packet out opens the way back in
Breaks: Some routers use a new public port for each partner. Then the known address is wrong, and a relay server must forward all packets.
Remember:
- A longer wait before playing saves late sound, but people hear each other later.
- In games, send the full position with a number. Then the next packet repairs a lost one.
- Plan a relay (TURN) for calls, because a direct way does not always work.
Quiz: 29, 30, 31
@@ 15 | Loss recovery by hand: RTO, SACK, RACK and the tail probe
Simple: A lost packet sends no message, so the sender must work it out. If later packets arrive, the gap is found quickly. If the lost packet was the last one, nothing comes after it. Then only a timer helps, and a small request can wait about 200 ms longer.
Like: Counting runners at the finish
- person-standing!=4 person-standing=5 person-standing=6 person-standing=7 | Runners start one after the other. 5, 6 and 7 are here, so something happened to 4. | The receiver reports the later data (SACK), so the gap is filled quickly
- person-standing!=8 clock | Number 8 is the last one. Nobody comes after it, so only the clock can warn you. | Loss at the end: a probe or the timeout must find it
- clock clock* clock* | You send a new number 8. If it is lost too, you wait twice as long before the next try. | Backoff: each timeout in a row doubles the timer
Breaks: Runners can overtake each other, and packets can too. So the sender often allows a short extra time before it calls a packet lost.
Remember:
- Some requests need about 200 ms more than normal: suspect lost packets and the timer of Linux.
- The receiver's answer (ACK) names the first byte that is missing. SACK adds what has arrived after the gap.
- After a network fault, old connections can stay silent for seconds, because their timer has doubled.
Quiz: 32, 33
@@ 16 | CUBIC and BBR from the inside
Simple: Nobody tells a sender how much the network can carry. Two methods try to find it out. CUBIC sends more and more until something gets lost, and then slows down. BBR measures the speed and the delay, and tries to send only what fits. CUBIC fills the queue on the way, so other traffic gets slow.
Like: Two cooks and a funnel
- droplet droplet > funnel | Water leaves a funnel at a fixed speed. If you pour faster, it only gets fuller. | The slowest link, and the queue in front of it
- droplet droplet droplet funnel! | One cook pours more until water spills, then less, then more again. | CUBIC: a loss shows that the queue is full
- ruler funnel* glass-water | The other cook measures how fast the water comes out, and pours at that speed. | BBR: measures bandwidth and the smallest round trip
Breaks: A funnel spills only when it is full. A radio network also loses packets by chance. CUBIC slows down then too, without need.
Remember:
- After a loss, CUBIC keeps 70% of its window, comes back quickly, and is careful near the old limit.
- With random loss over a long distance, a faster line does not make one CUBIC connection faster.
- The sending side decides. To improve downloads, test BBR on your server with half of the users.
Quiz: 34, 35
@@ 17 | The SYN queue and the accept queue, packet by packet
Simple: New connections wait inside the system until your program takes them. If the program is too slow, this line is full. The server then sends no error and stays silent. The client tries again later, or believes that it is connected and waits for an answer that never comes.
Like: A waiting room with three chairs
- user > armchair stethoscope | You register at the door, and then sit down until the doctor calls you. | SYN queue, then accept queue, then accept()
- armchair armchair armchair user! | All chairs are taken. New patients get no answer at the door, and try again later. | Accept queue full: the first packet (SYN) is dropped
- user ticket stethoscope~ | One patient registered before the room was full, and waits outside. The doctor does not know. | The last ACK is ignored: only the client feels connected
Remember:
- Connect times of 1 or 3 seconds are a sign of dropped first packets, often because of a full queue.
- A longer queue helps in a short rush. If the program is always too slow, clients only wait longer.
- The limit is the smaller of two numbers: the one in your program and the one in the system.
Quiz: 26, 36, 37
@@ 18 | Socket options, and one careful client in Python, Java and C
Simple: A program uses the network through a socket, an object that the system gives it. Without your own settings, a read on a socket can wait without end. A careful client sets limits: for connecting, for the whole call, and for the size of the answer.
Like: The friend who is nearly there
- user clock smartphone | You wait for a friend. Your rule: after two minutes without a message, I leave. | Read timeout: a limit for the next bytes only
- message-circle message-circle message-circle clock! | Every minute a message comes: nearly there. Each time, your two minutes start again. | One byte each second restarts the timeout
- alarm-clock* log-out | New rule: at eight I leave, even if messages still come. | Total deadline: one limit for the whole call
Remember:
- A read timeout limits one read. Only a total deadline limits the whole call.
- A blocked write in plain Java has no time limit, so a silent partner can stop all your threads.
- On Linux, set SO_REUSEADDR, so that a server can restart at once. On Windows it lets another program take the port.
Quiz: 38, 39
