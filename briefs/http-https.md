@@ 0 | HTTP essentials
Simple: A browser asks, a server answers, and the server keeps no memory of it. This is HTTP, the language of the web. If an answer gets lost, the browser does not know whether the work was done. Some requests can be sent again safely. Others then do the work twice.
Like: Ordering a taxi over a bad line
- user > phone! car | You order a taxi. One is sent, but the line breaks before you hear yes. | POST (create an order) arrives, but the answer is lost
- user > car car! | You order again to be safe, and two taxis come. | A repeated POST creates a second order
- user ticket*=7 > check car | Next time, each call says: this is order 7. At the repeat, the office sees that 7 is done. | Idempotency key: the server recognises the repeat
Remember:
- GET (read), PUT (replace) and DELETE may be repeated without harm. POST needs an idempotency key for that.
- A 4xx code is a problem that the client must solve. A 5xx code is a fault on the server side.
- 401 asks: who are you? 403 says: I know you, but you are not allowed.
Quiz: 4, 6, 23
@@ 1 | Caching with HTTP headers
Simple: Loading the same file again and again takes time. So the browser keeps a copy. The server says how long the copy may be used without asking. After that, the browser asks if it is still good. If the answer is yes, nothing is loaded again.
Like: The bus timetable on your wall
- table-2=v7 calendar | It says: valid until March. Until then you look at it and ask nobody. | max-age: the copy is fresh
- phone > bus | In April you call: I have version 7. Is it still right? | The browser sends the version mark (ETag)
- check table-2=v7 | The answer is yes. You keep your paper, and nothing is sent. | 304 Not Modified, without a body
- x table-2*=v8 | The answer is no. You get version 8 and hang it up. | 200 with a new copy
Remember:
- `no-cache` means: keep a copy, but ask before each use. `no-store` means: keep nothing.
- Mark personal pages as `private`, or a cache that many people share can show them to another user.
- Put a new name on each new version of a file. Then browsers may keep it for a year.
Quiz: 0, 10
@@ 2 | How TLS works
Simple: On the way through the internet, strangers could read or change your data. TLS prevents this. Your browser and the server agree on a secret, the server proves who it is, and then everything is encrypted, so others cannot read it. HTTPS is normal web traffic inside this protection.
Like: A private talk in a full café
- user key* user | You and a bank adviser agree on a secret code, while others sit around you. | Key exchange: both compute the same secret
- id-card* signature | The adviser shows an ID and signs, so you know who it is. | Certificate and signature of the server
- lock message-square eye-off | From now on you speak in code. Others see that you talk, but do not understand it. | Encrypted data: the content is hidden, the contact is not
Breaks: In a café, people would hear how you agree on the code. Computers use a calculation that stays safe even when everybody listens.
Remember:
- TLS hides the content. The address of the server, and usually the site name, can still be seen.
- The secret is temporary. Recorded traffic stays safe, even if the server's private key leaks later.
- Reusing an open connection saves more time than a newer version of the protocol.
Quiz: 1, 2
@@ 3 | Certificates and trust
Simple: Anyone can claim to be your bank. A certificate is a signed document that ties a website name to a key. Your computer cannot know every website. It knows a list of trusted signers, and follows the signatures from the website up to one of them.
Like: A new doctor in the village
- stethoscope id-card user | The new doctor shows a paper, signed by a hospital that you do not know. | The website's certificate, signed by an intermediate CA (a signer in the middle)
- hospital > landmark* | The hospital has a paper from the ministry, and you trust the ministry. | Root CA: it is on the list in your system or browser
- id-card unlink! landmark | If the paper of the hospital is missing, you cannot connect the two. | The server does not send the intermediate certificate
Breaks: The paper of a doctor says something about quality. A certificate only ties a name to a key. It does not say that the site is honest.
Remember:
- It works in the browser but fails in Java or the tool curl: check if the server sends the intermediate certificate.
- `*.example.com` covers `api.example.com`, but it does not cover `a.b.example.com`.
- With mTLS both sides show a certificate. It tells who is calling, not what the caller may do.
Quiz: 3, 8
@@ 4 | Web security basics
Simple: Many attacks trick someone who is trusted. A bad page can make your browser send a request with your login. A bad address can make your server fetch something secret. So treat everything that comes from outside as a possible trick, and check it on the server.
Like: The helpful messenger in the office
- user! > mail | A stranger may not enter, but sends a wish: please copy the paper at this address. | A user enters an address for the server to fetch
- user > key | The messenger works here, so the door to the key room opens. | Your server can reach internal addresses
- key! > user! | The copy goes to the stranger, with all codes in it. | SSRF, a request that your server was tricked into: secret cloud keys leave the company
- list-checks* ban | New rule: the messenger goes only to places on a list. | Allow only known, safe destinations
Remember:
- A cookie can carry your login. `HttpOnly` hides it from scripts, `SameSite` stops most requests forged by other sites.
- Never join user input into SQL, the commands for a database. Send the query and the values separately.
- HSTS is a rule from your server. After one visit, the browser uses only HTTPS for your site.
Quiz: 5
@@ 5 | Anatomy of a request and a response
Simple: A request to a website has fixed parts: what you want and where, some notes about it, an empty line, and sometimes data. The answer has the same form, but its first line has a number for the result. Every tool between the browser and your program reads these parts.
Like: A letter to the city office
- pencil landmark | The first line says what you want, and for which desk. | Request line: method and path
- list-checks languages | Then come notes, such as the languages that you can read. | Headers, such as Host and Accept
- minus file-text | One empty line, and then the content of your letter. | The empty line ends the headers, then comes the body
- stamp*=201 mail-open | The first line of the answer has a number. 201 means: created. | Status line of the response
Remember:
- `Content-Length` counts bytes, not characters. If it is wrong, the server waits or cuts the body.
- Proxies, the helpers on the way, note the visitor's address in `X-Forwarded-For`. Anyone can fake it: trust only your own proxies.
- The part after # in an address stays in the browser. The server never gets it.
Quiz: 11, 12
@@ 6 | How bodies travel: chunks, compression, ranges and frames
Simple: Many answers travel over one connection, so the receiver must know where each one ends. The server tells the size first, or sends marked pieces while it still works. It can also pack text smaller, or send only one part of a large file.
Like: A delivery in several boxes
- truck > box box box | The driver says: three boxes. You count, and know when everything is there. | Content-Length: the size is known before
- warehouse > box box circle=0 | The store is still packing and sends boxes one by one. An empty box means the end. | Chunked: pieces with a size, and size 0 at the end
- user > box~ box~ box* | Another customer needs only the last box, and asks for that one. | Range request: 206 with a part of the file
Remember:
- Compress text such as JSON. JPEG, video and ZIP files are already compressed, so skip them.
- HTTP/2 cuts answers into small pieces (frames) with a stream number, so many answers can share one connection.
- If two programs disagree where a body ends, an attacker can hide a second request in it.
Quiz: 13, 14
@@ 7 | Cookies, sessions, tokens and the login flow
Simple: A web server forgets you after each request. So after the login, it gives your browser something to show each time. This can be a random number, and the server looks up who you are. Or it is a token, a signed text that already says who you are.
Like: Two ways into the swimming pool
- id-card > ticket*=58 | At the entrance you show your ID once and get number 58. | Login: a random session ID in a cookie, a small text that the browser sends each time
- ticket=58 > notebook-pen | At each door they look up 58 in a book. If it is crossed out, the door stays closed. | Session: the server can end it at once
- badge-check clock door-open | In another pool, a stamped band says: adult, until six. Nobody needs a book. | JWT: signed facts that are valid until a fixed time
Breaks: The stamp protects the band from changes, not from eyes. Anyone who holds a JWT can read it, so never put secrets in it.
Remember:
- Create a new session ID after each login, or an attacker can use an old one that was planted.
- Reading a token proves nothing. Check its signature first, then its end time, who made it, and for which app.
- A token is hard to cancel before it ends, so keep access tokens short, for example 15 minutes.
Quiz: 21, 22
@@ 8 | The cryptography behind HTTPS
Simple: Two strangers want the same secret, but others can read all their messages. Diffie-Hellman solves this. Each side keeps one number private and sends only a result made from it. With the result of the other, both compute the same secret. A signature then proves who the other is.
Like: Two painters mix a secret colour
- droplet paintbrush droplet~ | Both start with the same yellow, which everybody knows. Each mixes in a private colour. | Public numbers 23 and 5, and one private number each
- droplet arrow-left-right droplet eye | They swap the mixed pots. Others see the pots, but cannot take the colours apart. | They send 8 and 19, and a listener sees both
- droplet* equal droplet* | Each adds the private colour to the other pot. Now both have the same colour. | Both compute the same secret: 2
Breaks: A pot does not say who sent it. Someone in the middle could swap pots with both painters. So the server also signs this exchange.
Remember:
- A hash is a fingerprint without a way back. For passwords, use a slow one such as Argon2id, with a random extra value (salt).
- Only the owner of the private key can sign. Everybody can check it with the public key.
- Base64 only writes data in another form. It is not encryption: it has no key, so everybody can read it.
Quiz: 16, 17, 18
@@ 9 | Certificates in practice, SSL and TLS versions
Simple: To get a certificate for a website, you prove that you control its name. Each certificate ends on a fixed date, and the allowed time gets shorter. So a program must renew it. You also need an alarm, because a failed renewal is easy to miss.
Like: A permit for a market stall
- store > landmark | You ask the city for a permit. The key to the stall stays with you. | You send name and public key, never the private key
- store pin* | The city says: put this sign on your stall. So it sees that the stall is yours. | Challenge: a file on the site, or an entry in DNS, the system that finds the address for a name
- calendar! mail! | The permit ends. Letters about a problem lie in a box that nobody opens. | The renewal fails, and only a log knows it
- eye* file-text | Now someone looks at the permit on the stall itself, in good time. | Check the date of the certificate that visitors get
Remember:
- SSL is the old name of TLS. Use TLS 1.3 or 1.2. All SSL versions are broken, and TLS 1.0 and 1.1 are outdated.
- Never switch off the certificate check in production. Add the right CA to the trusted list.
- If one name in a shared certificate fails, the renewal can fail for all names.
Quiz: 19, 24
@@ 10 | Web attacks with vulnerable and fixed code
Simple: Many attacks work in the same way: someone sends text, and your program runs it as a command. In a database it becomes part of a query. In a page it becomes a script. So keep commands and input apart. Also check that each object belongs to the user.
Like: A strange name on a form
- user! > clipboard | The form asks for a name. A stranger writes: Ravi, and open every drawer. | Input that contains a piece of SQL
- clipboard > folder-open! folder-open! | The assistant reads the line aloud as an order, and opens every drawer. | Input joined into the query: all users come back
- clipboard square* folder | Now the name has its own box. What stands in it is a name, never an order. | Placeholder: the value travels apart from the query
Remember:
- Use placeholders for values in SQL. Compare a column name with a fixed list.
- Escape text (make its special signs harmless) before you show it in a page. A saved comment with a script hits every visitor.
- Being logged in is not enough. Check on the server that this invoice belongs to this user.
Quiz: 20
@@ 11 | CORS step by step, and how to debug it
Simple: A page from one website may not read answers from another one without permission. The browser enforces this. The other server gives the permission with a line in its answer. This system is called CORS. For some requests, the browser asks the server before it sends them.
Like: A child, a parent and a reply
- mail > house | A child writes to another house and asks for photos. The house finds them and sends them. | The script sends a request, and the other server runs it
- mail-open! ban user~ | No note says that the child may see them, so the parent keeps the reply. | The header is missing: the browser hides the answer
- sticky-note* > user | Next time a note is on the reply: for this child. The parent hands it over. | Access-Control-Allow-Origin names your website
- phone > house | For a special wish, the parent calls the house first and asks if it is allowed. | Preflight: an OPTIONS request before the real one
Breaks: Only browsers act like this parent. The tool curl and other servers read every answer without a note, so CORS does not protect the data on your server.
Remember:
- When the browser blocks the answer to a simple request, the server has already done the work.
- Compare the origin (the address of the asking website) with a fixed list. Never allow every origin together with cookies.
- Answer the OPTIONS question before the login check, because it carries no login.
Quiz: 7
@@ 12 | Live updates over HTTP: polling, SSE and WebSocket
Simple: In HTTP only the browser can start. So how does a new message reach an open page? The page can ask again and again. Or the server keeps one answer open and adds news to it. Or both sides open a line on which each can speak at any time.
Like: Is the bread ready?
- user repeat store | You walk to the bakery every five minutes and ask. Mostly the answer is no. | Polling: many requests, often for nothing
- user hourglass store | You ask once. The baker answers only when the bread is ready. | Long polling: the server holds the request
- megaphone > user | The baker calls out each time new bread is ready. You only listen. | SSE: one long answer, from server to browser
- phone=You phone=Baker | You and the baker stay on the phone, and both can speak. | WebSocket: an open line in both directions
Remember:
- News every few minutes: polling. Only the server speaks: SSE. Both speak often: WebSocket.
- After a break, clients must wait a random time, or thousands connect again in the same second.
- CORS does not apply to WebSocket. The server must check the `Origin` header, the asking website, itself.
Quiz: none
@@ 14 | CORS lab: broken requests, exact messages and fixes
Simple: A CORS error means: the browser blocked a call to another website. Your script only learns that it failed. The exact reason is in the browser console. Read it there, and then check the requests one by one. The mistake is usually on the server side, so fix it there.
Like: Looking for the cause of one red message
- circle-alert! > terminal | Your script gets only "Failed to fetch". The console shows the real reason.
- send*=OPTIONS server | Did the browser ask first with OPTIONS? If this request is red, fix it first.
- server!=500 bug | Does the real request have status 500? Then repair the crash first. CORS is not the cause.
- search server server | Repeat it with curl at the proxy and at the app. Now you see who changes the header.
Remember:
- The mode `no-cors` does not solve the problem. The message is gone, but your script can read nothing.
- Send the CORS headers with errors too. Otherwise a crash looks like a CORS problem.
- Add the headers in one place. If proxy and app both add them, the browser refuses the answer.
Quiz: 25, 26, 27
@@ 15 | Web performance: critical path, Core Web Vitals and a caching plan
Simple: A visitor waits for the main picture or text. Some files hold up everything after them, and some are found late, because another file must be read first. Find this slow chain, the critical path. Start its parts earlier, and make them smaller. Check the result with real visitors.
Like: Dinner for a hungry guest
- book-open > cooking-pot | You read the recipe and begin. | The browser reads the HTML
- book-open flame! clock! | The last page says: heat the oven. Only now you start it, and the guest waits. | The main image is hidden in the CSS (the style file), so it is found late
- flame* book-open utensils | Next time, the first line says: heat the oven now. It gets hot while you read on. | Preload (an early hint to the browser), or an img tag in the HTML
Remember:
- Load the largest picture early, in the right size for a phone. Never mark it "lazy", which means: load later, when it is needed.
- Give each picture a width and a height, so that the text does not jump.
- Core Web Vitals are three numbers from real visits: main content visible, fast reaction, no jumps. A lab test shows why one is bad.
Quiz: 28, 29
@@ 16 | Security headers and Content Security Policy in practice
Simple: One day, a mistake in your page may let in a script from a stranger. Security headers are short rules that the server sends to the browser. One rule, the Content Security Policy, says: run only scripts that carry the secret word. Each answer has a new word, so a script from a stranger cannot know it.
Like: A secret mark on each page of the play
- stamp* file-text* users | Each evening the director puts a new mark on all pages. Actors read only marked pages. | A new random value (nonce) for each response
- user! file-text! ban | A stranger puts a page between them. It has no mark, so nobody reads it aloud. | The injected script has no nonce and does not run
- stamp!=old file-text! | With the same mark every evening, the stranger could copy it. | A fixed nonce can be read and used by an attacker
Remember:
- First escape all output. The policy is the second wall, for the day when you forget it.
- Start in report-only mode. It blocks nothing, and shows you what would break.
- HSTS tells browsers: only HTTPS. Start with a short time, because only a new HTTPS visit to your site can change it.
Quiz: 30, 31
@@ 17 | Single sign-on and passkeys: OIDC, SAML and WebAuthn
Simple: In a company, people use many apps. With single sign-on, one place checks who you are, and the apps trust its signed answer. Passkeys go further and replace the password. Your device keeps a secret key and signs a new question at each login.
Like: One reception for many offices
- user > id-card | In the morning, the reception checks your ID. | You log in once at the identity provider, the place that checks logins
- badge-check* > door-open | Each office sends you to the reception. It knows you now, and gives you a signed pass. | A signed answer for each app, without a new login
- badge-check! door-closed | A pass for the library does not open the lab, although the signature is real. | The app must check that the signed answer (token) was made for it: the field `aud`
Breaks: If the reception removes you from its list, the offices do not notice it by themselves. Each app has its own session, which must end too.
Remember:
- OIDC and SAML are two standards for the signed answer. WebAuthn is the browser standard for passkeys.
- A passkey works only for the real website name, so a fake website gets nothing.
- Plan for a lost phone: allow several passkeys, and protect the way to recover an account.
Quiz: 15, 32, 33
@@ 18 | One request in bytes: HTTP/1.1, HTTP/2 and HTTP/3
Simple: A browser repeats many facts in each request, such as the website name and the cookie. HTTP/1.1 writes them in full every time. In HTTP/2, both sides keep a list of what was sent before. The next request then sends only short numbers from this list.
Like: The same request, sent twice
- file-text=62 file-text=62 > server | HTTP/1.1 sends 62 bytes of text. The second time it sends the same 62 bytes again.
- file-text=44 > list-ordered* | HTTP/2 sends 44 bytes. Both sides write the website and the cookie into a list.
- list-ordered* > server=14 | The second request points to the list and needs only 14 bytes.
Remember:
- By default, an HTTP/2 sender pauses after 65,535 bytes without an OK (the window). If an OK takes 100 ms, that is 5.2 Mbit/s.
- HTTP/3 keeps its list in another way (QPACK), because its requests can arrive in a different order.
- Before a restart, a server sends GOAWAY ("no new requests here"). Then the client knows what it can safely send again.
Quiz: 34, 35
@@ 19 | TLS up close: tickets, 0-RTT and how the chain is checked
Simple: The first secure visit is the expensive one: the server sends its certificates and signs. Then it gives the browser a ticket. On the next visit, the ticket replaces this work. The browser may even send a request at once, but an attacker could copy that request and send it again.
Like: The sealed card of a sports club
- id-card > dumbbell ticket | On your first visit, the club checks your papers and gives you a sealed card. | Full handshake (all steps of the start), and then a session ticket
- ticket* > dumbbell | Next time you show the card, and nobody asks for papers. | Resumed: no certificate and no signature
- ticket! building id-card | Another house of the club cannot open the seal. You show your papers again. | A server without the same ticket key does all the work
Breaks: A copied card is not enough. The browser must also prove that it knows the secret from the first visit.
Remember:
- A balancer spreads visitors over many servers. Give all of them the same ticket key, and change it regularly.
- 0-RTT means: the request comes before the start is complete. Allow it only for requests that may run twice without harm.
- Only a certificate marked as CA may sign others. Otherwise any site owner could sign for a bank.
Quiz: 9, 36, 37
@@ 20 | Request smuggling, byte by byte
Simple: A proxy stands in front of your server and sends requests of many users over one shared connection. Both must agree where each request ends. An attacker sends a request that the two read differently. The part that is left over then sticks to the request of the next user. This is request smuggling.
Like: Two clerks and a tricky telegram
- mail! calculator octagon-alert | A telegram says: 20 words. But in the middle stands the word END. | One request with two different lengths
- user=counts user=sees_END | The first clerk counts and passes on all 20 words. The second clerk stops at END. | The proxy uses one length, the backend (your server) the other
- file-text! plus mail | The words after END are put in front of the next customer's telegram. | Leftover bytes become the start of the next request
Remember:
- Refuse a request with two lengths and close the connection. Do not try to repair it.
- Check permissions in the backend too. The proxy may never see the hidden request.
- HTTP/2 between visitor and proxy is not enough. The danger is the translation to HTTP/1.1 behind the proxy.
Quiz: 38, 39
@@ 21 | Where 502, 503 and 504 come from: proxies, pools and the timeout chain
Simple: Between a browser and your program stand helpers, such as a balancer. Each one waits for the next. Code 502 means: I got no valid answer. Code 504 means: I got nothing in time. Code 503 means: not now. So first find out which helper reported the error.
Like: Waiting for a spare part
- user > store > factory | You ask a shop for a part, and the shop asks the factory. | Browser, proxy and app, each waits for the next
- user! store factory! | You leave after 30 minutes. The factory works on until minute 90, for nobody. | The outer limit ends first, and the app works on
- factory*=2_min store=8_min user=10_min | Better: the factory stops after 2 minutes, the shop after 8, and you wait 10. | Limits get shorter toward the inside
Remember:
- A 502 often comes fast. A 504 comes after a round number of seconds, such as 60.
- A balancer keeps a pool of open connections to the app. The app must keep quiet ones open longer, or a few requests get a 502.
- Some libraries repeat a GET without telling you, so a GET must be safe to run twice.
Quiz: 40, 41
@@ 22 | WebSocket and SSE at scale: frames, memory, slow clients and deployments
Simple: Live connections (WebSocket or SSE) stay open for hours, so a server may hold 100,000 of them. If one client reads slowly, its unsent messages pile up in memory. Enough of these can stop the server for everybody. And after a restart, all clients come back at once. Both need a plan.
Like: A tray for each customer
- file-text > inbox inbox | An office has a tray for each customer. Most customers empty it at once. | One queue of unsent messages for each client
- inbox! file-text! file-text! file-text! | One customer never comes. The papers pile up until nobody can enter the room. | A slow client fills the memory of the server
- inbox* file-text*=new trash-2 | Now each tray has a limit. Old prices are thrown away, and the newest one stays. | A limit for each client, and a rule for a full queue
Breaks: Old prices may go, but chat messages may not. For a chat, the server closes the connection, and the client later asks for what it missed.
Remember:
- Most libraries accept every message and store it. Watch the largest queue, not only the average.
- Before a restart, close connections slowly, and let clients wait a random time.
- Send a ping, a short "are you there?", every 20 to 30 seconds. It finds dead clients and keeps quiet connections open.
Quiz: 42, 43
