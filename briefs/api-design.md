@@ 0 | Designing REST resources
Simple: An API is a set of addresses where one program can ask another for data. Other programmers must be able to guess these addresses. So each thing, such as an order, gets its own fixed address. A few standard words, such as GET and DELETE, say what to do with it.
Like: The archive with numbered folders
- user user! > folder-open! | Each clerk asks in different words. The archive helper has to learn them all. | Invented addresses such as /getOrders and /deleteUser
- folder=41 folder*=42 folder=43 | Now every folder has a fixed number. Nobody has to ask where it is. | Each thing has one address, such as /orders/42
- eye plus pencil trash-2 | Four requests work for every folder: show, add, change, remove. | GET, POST, PATCH and DELETE
Breaks: Not every wish fits these words. "Cancel this order" is more than a small change, so it gets its own address: POST /orders/42/cancel.
Remember:
- Name things in the address, not actions. The method, such as GET or POST, is the verb.
- Send money as a whole number in the smallest unit, with a currency. Decimal numbers can lead to wrong totals.
- If the work takes long, answer 202 at once and give an address where the client can check it.
Quiz: 5

@@ 1 | Errors, validation and pagination
Simple: A long list is sent in pages. If you count rows to find the next page, a new item moves everything, and you see one item twice. So you say "continue after this item". Errors need the same care: a clear code tells the other program what went wrong.
Like: Reading a notice board, three notes at a time
- sticky-note=9 sticky-note=8 sticky-note=7 eye | You read the three newest notes: 9, 8 and 7. Then you take a break. | Page 1 of a list, newest first
- sticky-note*=10 sticky-note~=9 sticky-note~=8 sticky-note!=7 | Somebody adds note 10 on top. You skip three notes and read number 7 again. | An offset counts rows, so a new row causes a duplicate
- bookmark=7 > sticky-note*=6 sticky-note*=5 | Next time you remember "I stopped at 7" and go on with 6. | A cursor continues after the last item you saw
Breaks: Notes on a board keep their order. If a list is sorted by a value that changes, such as the last update, items can still move while you read.
Remember:
- Never answer 200 with an error inside. Monitoring and other programs then believe that all went well.
- Give each error a fixed code for programs, a message for people, and an ID that finds it in the logs.
- Sort by something unique, such as time plus ID, and always set a maximum page size.
Quiz: 6, 10, 14

@@ 2 | Idempotency, concurrency and versioning
Simple: You press "Pay", and the answer gets lost on the way. If your app asks again, you could pay twice. So the app gives each payment its own number and sends the same number with every try. The server knows the number and does the work only once. So a repeat changes nothing: this is idempotency.
Like: Ordering a cake on a bad phone line
- phone-call > cake phone-off! | You order a cake. The baker notes it, but the line breaks before you hear "yes". | The payment worked, and the reply was lost
- phone-call > cake cake! | You call again. The baker thinks it is a new order and makes two cakes. | A retry without a key can charge twice
- phone-call=no.7 > notebook-pen*=no.7 cake | Now you say "order 7" in both calls. The baker finds 7 in the book and makes only one cake. | The server saves the idempotency key and returns the saved reply
Breaks: The baker knows if the cake is made. After a timeout at a card company, your server does not know. It must ask the company and not guess.
Remember:
- Create the key once for each payment, before the first try. A new key for each try protects nothing.
- When you save a change, send the version you read, in the If-Match header. If it is old, the server refuses with 412.
- Adding an optional field is safe. Removing or renaming a field breaks programs that read it.
Quiz: 0, 1, 7

@@ 3 | Authentication, authorisation and rate limiting
Simple: An API must check every request, because anybody can send one. Who are you? May you do this, with exactly this thing? Do you ask too often? The second question is forgotten most easily. Then a real user can see the data of a stranger.
Like: A guest in a hotel
- id-card > hotel key* | At the desk you show your passport. Then you get a room key. | Authentication: the server finds out who you are
- key > door-open=12 door-closed!=14 | The key opens room 12. It must not open room 14, although you are a real guest. | Authorisation: this order must belong to you
- phone-call phone-call phone-call! > hand | You call the desk fifty times in a minute. They ask you to wait. | Rate limiting: the answer is 429, try again later
Remember:
- Check the owner in every request, best in the database query itself: this order ID and this user ID.
- Limit logged-in traffic by user or key, not by IP address. A whole office can share one address.
- A popular limit is the token bucket: saved permits allow a short rush, and a steady refill keeps the average.
Quiz: 2, 4

@@ 4 | REST, GraphQL, gRPC and real-time
Simple: Programs can talk in several ways. With REST they get a fixed answer. With GraphQL they pick the fields they want. With gRPC they send small, fast messages. And when news must come at once, the server can speak without being asked each time. You choose by need.
Like: Four ways in one canteen
- utensils > user | You take the set meal. It is easy, but some of it you did not want. | REST: fixed answers that are easy to store and reuse
- salad egg* apple | At the buffet you take only what you like. Large plates need a limit. | GraphQL: the client picks fields, the server limits the cost
- chef-hat > chef-hat | The cooks use short calls that they all know. Guests do not use them. | gRPC: compact messages between your own services
- bell* > user | Your dessert takes time. A bell rings, so you need not ask again and again. | Server-Sent Events: the server sends news when it happens
Remember:
- A common choice: REST for the public, GraphQL for many different screens, gRPC between your own services.
- Server-Sent Events go one way, from server to browser. WebSocket goes both ways, for chat or games.
- A webhook is a call from server to server. It can arrive twice, so note the event ID and ignore repeats.
Quiz: 8, 9

@@ 5 | REST rules, the maturity model and SOAP
Simple: REST is a set of rules for web APIs. It is not a program that you install. One rule matters most: each request brings everything that is needed to answer it. The server does not remember your last request. So any server can answer the next one.
Like: An office with many desks
- user > user-check=desk_A | At desk A you explain who you are. The clerk only keeps it in mind. | Server A keeps your login in its own memory
- user > circle-help!=desk_B | Next time you come to desk B. Nobody there knows you. | Server B answers 401: I do not know you
- user file-text* > user-check=desk_B | Now you bring a form with your name and your wish. Every desk can help you. | Stateless: the token (proof of your login) travels with each request
Breaks: The office still has an archive. Stateless does not mean "no database". Orders and users are stored. Only the conversation is not remembered.
Remember:
- DELETE sent twice leaves the same result: the order is gone. So it is idempotent, even if the second reply is 404.
- Many real APIs use addresses, methods and status codes, but no links in the replies. In the maturity model this is level 2, links are level 3.
- SOAP is an older protocol with strict XML messages. Hide it behind one adapter, so the rest of your app never sees it.
Quiz: 11, 12, 13

@@ 6 | Worked design: a food ordering API
Simple: "Design the API of a food app" sounds huge in an interview. Six steps make it small. Ask questions, find the things, draw the states of an order, list the calls, write them down exactly, and test them. Say each step aloud.
Like: One food order, in small steps
- circle-help > notebook-pen | Ask first. Who calls the API? Can one order include several restaurants?
- store pizza credit-card | Find the things in the story: restaurant, menu item, order, payment.
- clock cooking-pot bike | Draw the states of an order: waiting for payment, paid, cooking, on the way, delivered.
- file-text > list-checks | Write the calls into an OpenAPI file, which tools can read. Then test the good case and every error.
Remember:
- Never accept a price from the client. The server reads it from its own menu, or somebody pays 1 rupee.
- Copy the name and price into the order. Menus change later, and old bills must not.
- For a stranger's order, answer 404 and not 403. A 403 tells the caller that this order exists.
Quiz: 25

@@ 7 | Lists, bulk work, uploads and caching
Simple: Some requests are very big, such as a video or 40,000 products. Others ask for the same thing again and again. Both make a server busy. So large files take another way, big jobs run in the background, and the client may keep some answers for a while.
Like: The small office and the big sofa
- package sofa! > door-open | A driver brings a sofa through the office. Nobody else can use the door. | A large file goes through your API servers
- ticket* > warehouse=sofa | The clerk gives the driver a pass for the warehouse gate. It is valid for ten minutes. | A pre-signed URL: the file goes straight to storage
- user > sticky-note*=open_9-5 | A visitor asks for the opening hours every day. The clerk gives out a card: "valid this week". | Caching: max-age says how long a copy may be used
Breaks: Everybody may see opening hours. A page with your name and address must never go into a shared cache, or strangers see it.
Remember:
- Ask the database for one row more than the page needs. If it comes, there is another page.
- The header no-cache means "you may keep it, but ask before each use". Only no-store means "never keep it".
- In a large import, give a result for each item, so the client knows which ones failed.
Quiz: 20, 23, 24

@@ 8 | OAuth 2.0 with PKCE, step by step
Simple: A printing app wants your photos from another website. With your password it could do everything there. OAuth gives it a limited pass instead: you log in at the photo site, and the app may only read photos. PKCE is an extra check, so that nobody else can collect this pass.
Like: A neighbour collects your parcel
- user key! > user-x | A neighbour offers to help. You do not hand over your house keys for that. | The app never sees your password
- user > building ticket* | You go to the post office and allow one parcel. Your neighbour gets a slip for it. | You log in there, and the app receives a short-lived code
- ghost!=thief ticket > hand | A thief steals the slip. The clerk asks for a secret word that only your neighbour knows. | PKCE: a stolen code is useless without the code_verifier
Breaks: The post office would know the secret word. In PKCE the app first sends only a scrambled form of it, which nobody can turn back.
Remember:
- An app with a user takes the code flow with PKCE. A job without a user logs in with its own ID and secret (client credentials).
- OAuth says what an app may do. To learn who the user is, use the ID token of OpenID Connect.
- Register the exact return address of your app. A wide pattern can send the code to a stranger.
Quiz: 16, 17

@@ 9 | JWT: create it, verify it, attack it
Simple: A token is a small text that your app shows with each request, so you need not log in every time. A JWT holds facts, such as your user ID and an end time, plus a signature. Everybody can read the facts. If somebody changes them, the signature no longer fits.
Like: A festival pass with a stamp
- pen-line > ticket stamp* | The office writes your name and an end date on a pass and stamps it. | The auth server signs the token
- ticket > eye check | Every guard checks the stamp and the date, and does not need to call the office. | Each service checks the signature by itself
- pencil > ticket!=staff shield-x | A visitor writes "staff" on the pass. The guard looks at the stamp and refuses. | A changed payload gives "bad signature"
Breaks: A real stamp does not notice a changed word. A signature is calculated from the whole text, so one new letter is enough to break it.
Remember:
- The server decides which signing method is allowed. An attacker can write "none" into the token.
- With RS256, a method with two keys, only the auth server can create tokens. Other services have the public key, which only checks them.
- A token works until its end time, also after logout. So keep it short, about 15 minutes.
Quiz: 3, 18, 19

@@ 10 | GraphQL, gRPC and compatibility by example
Simple: Old apps stay on phones for years, and you cannot change them. If your server renames a field in its answer, they stop working. So a server may add things, but it must keep its old promises. GraphQL and gRPC write these promises into a schema, a list of fields and types.
Like: Bus 5 gets a new number
- bus=5 > hospital | Everybody in town knows that bus 5 goes to the hospital. | Old apps read the field total
- bus!=50 user user | One night the sign changes to 50. People let it pass and wait for bus 5. | The field is renamed, and old apps break
- bus=5 bus*=50 > users | Better: the bus shows both numbers until nobody looks for the 5 any more. | Return both fields, measure who uses the old one, then remove it
Breaks: In gRPC's binary messages it is the other way round. The name of a field is not sent, only its number. A new name is safe, a new number is not.
Remember:
- Accept more, and keep every promise about what you return. A new required input breaks old apps too.
- 20 items that each load their restaurant cause 20 queries. A DataLoader collects the IDs and sends one.
- A GraphQL reply can have status 200 and still contain errors. Your monitoring must read both.
Quiz: 21, 22

@@ 11 | Inside one endpoint: from request to commit
Simple: A request passes several stations inside the server. Who sends it? Is the input complete? Is it allowed? Then the data is saved. Give each question its own place in the code. Then you can test each part alone, and use the same rules in other places too.
Like: A new address at the town hall
- user > id-card | At the door somebody checks who you are. | Middleware: token, request ID, size limit
- file-text > list-checks | A clerk looks at the form. Is every line filled in? | Controller: reads the input and checks its shape
- scale > badge-check | An officer decides if you may change this entry. | Service: rules and ownership
- book-open* > receipt | The change is written into the register. Only then do you get a receipt. | Repository: save to the database. Reply after the commit (the final save)
Remember:
- Save first, then reply. Otherwise the client may believe in an order that does not exist.
- Never wait for another service inside a database transaction (steps saved together). It holds locks, and others must wait.
- List the fields that a client may set. Then nobody can send "role": "admin" and have it saved.
Quiz: none

@@ 12 | Calling someone else's API safely
Simple: Your shop asks a courier company to send a parcel. Their server may be slow or never answer. Then you do not know if it worked. So limit how long you wait, pause before you ask again, and use your own order number, so that two requests do not create two parcels.
Like: Helpers at the courier's window
- users > hourglass! | All your helpers wait at a slow window. Nobody is left in your shop. | No time limit: every thread waits for the other API
- timer* > undo-2 | New rule: after five minutes, leave the window. | A timeout for each call
- dice-5 > clock | They come back at different times, not all in the same minute. | Longer pauses with a random part, called jitter
- hash*=77 > package | Everyone says the same order number. The courier makes one parcel for it. | The same idempotency key with each try
Remember:
- A timeout tells you nothing. The work may be done. So check, or repeat with the same key.
- If the call is safe to repeat, retry after 429, 502, 503 or 504. Other 4xx answers mean: fix your request.
- Keep all calls to the other company in one small class. If you change the company, only this class changes.
Quiz: none

@@ 14 | Webhooks from the sending side
Simple: Your customers want to know at once when an order is paid. So your server calls their server. This call is a webhook. But their servers can be slow or switched off, and other people could send false messages. So you sign each call, repeat failed calls for days, and keep customers apart.
Like: The messenger with the sealed letters
- mail stamp* > store | A messenger brings news to many shops. A seal shows who sent the letter. | Each request carries a signature made with a shared secret
- mail > door-closed! clock | One shop is closed. The messenger comes again later, each time after a longer break. | Retries with growing waits, for example over almost two days
- door-closed~ mail > store* | In the meantime, the other shops still get their letters on time. | A limit per endpoint: a dead server delays only itself
Breaks: A seal has no clock. The signature also covers the time, so nobody can send an old message again with a new time. A true message can still come twice.
Remember:
- Save the event in the same transaction as the order. Then it exists exactly when the order does.
- A customer's URL is untrusted input. Refuse private addresses, or your sender calls into your own network.
- Tell customers that events can come twice and in the wrong order. Give each event a unique ID.
Quiz: 26, 27, 28

@@ 15 | Break it, then fix it: API security
Simple: An attack on an API can be very easy. A normal user logs in, changes a number in the address, and sees a stranger's order, because the server forgot to check. You find such holes when you attack your own API first. A known list of ten typical faults helps you.
Like: A curious pupil at school
- user > door-open!=staff | The staff room has no sign, but also no lock. The pupil walks in. | Wrong action: a hidden admin address without a role check
- user > folder=own folder!=other | At the office the pupil asks for another child's file, and gets it. | Wrong object: an order that belongs to somebody else
- phone=ok pencil!=marks | In their own file, pupils may change the phone number. This one also changes the marks. | Wrong field: a user sets "role": "admin"
Remember:
- Ask three questions. May this user do this action? Is this object theirs? May they set this field?
- The gateway at the entrance checks tokens and limits. It does not know who owns order 43. The service must check that.
- Test every address with an ID: user A asks for an object of user B and must get 404.
Quiz: 15, 29, 30

@@ 16 | Testing an API: contracts, mocks and useful cases
Simple: In tests you often replace another company's service by a small stand-in, called a mock. It answers as you told it on the day you wrote it. If the real service changes later, your tests stay green, but your users get errors. A contract test finds such a change before the release.
Like: Learning a scene with a stand-in
- user file-text > check | You practise a scene. The stand-in reads from your old script, and all goes well. | The mock gives the answer that you expect
- user file-text! > user-x | On the evening the real partner has a new text. Your lines no longer fit. | The provider renamed a field, and production breaks
- file-text* > user user | Better: both use one script. Whoever wants to change a line must check it there first. | The contract runs in the provider's build, and that build fails
Remember:
- Write many unit and API tests, one contract for each partner, and only a few tests of the whole system.
- A stub gives a fixed answer. A mock also checks how it was called, for example exactly once.
- Test bad partners too: a very late answer, a closed connection, a web page where you expected JSON.
Quiz: 31, 32

@@ 17 | Multi-tenant APIs, keys, quotas and developer experience
Simple: Many companies use your product, and all share the same servers. Each company is called a tenant. None may see the data of another, and none may slow down the others. So for every request the server must know which company is asking. It learns this from the login or the key, never from a name in the request.
Like: One storeroom for many sports clubs
- box*=red box=blue box=green | Many clubs share one storeroom. A coloured tag shows who owns each box. | Shared tables with a tenant_id in every row
- message-circle! id-card* > box=blue | A visitor says "I am from the red club". The keeper looks only at the card: blue. | The tenant comes from the key or token, never from the body
- boxes boxes~ > hourglass | One club brings 500 boxes at once. It has to wait, so that others are served too. | Limits for each tenant
Breaks: A keeper sees a box without a tag. A database query without the tenant filter shows all rows and no warning, so add a second wall such as row-level security, a filter inside the database.
Remember:
- The tenant also belongs in cache keys, file paths and queue messages. Filters in SQL are not enough.
- Store an API key only as a hash, a kind of one-way fingerprint. Passwords need a slow hash, because people choose weak ones.
- Measure the database time of each tenant, not only the number of requests. Many cheap calls add up.
Quiz: 33, 34

@@ 18 | Long-running operations: start, watch, cancel, repeat
Simple: Some work takes minutes, such as a yearly report. No web request should stay open that long, because the connection can break. So the server answers at once: "accepted, this is your job number". With this number the client can ask how far the work is, or cancel it.
Like: A car in the garage
- car > ticket*=81 | You leave the car, get a slip with number 81, and go home. | The reply is 202 with the address of the job
- phone-call > wrench | You call: "How is number 81?" "4 of 10 parts are done." | GET on the job shows state and progress
- car ticket=81 ban | You call again and ask for the same repair. The garage points to job 81. | One active job for the same user and input
- hand > clock | You want to stop. The mechanic first ends the current step. | Cancel is a wish, read between two steps
Remember:
- If a job failed, the question about it still gets 200. The state FAILED and the error are in the body.
- A cancelled job may still finish, if it was faster. So always read the final state.
- A worker can die while the job says RUNNING. It must give signs of life, so that another can take over.
Quiz: 35, 36

@@ 19 | Keeping a copy in step: change feeds, sync tokens and deletions
Simple: A phone keeps a copy of a list, so that it works without a network. Later it asks the server: "What has changed since last time?" The simple answer has holes. Deleted items are in no list, and some changes become visible late. So the server sends a feed of changes, with a bookmark.
Like: Two copies of one guest list
- clipboard-list > clipboard-list* bookmark | You and a friend plan a party. Each day your friend asks: "What is new since yesterday?" | A change feed, with a sync token as the bookmark
- user user-x! > utensils | One guest cancels. If you send only the names that are left, your friend still cooks for that guest. | A deletion must be sent as a change, called a tombstone
- mail=Monday > calendar!=Tuesday | A letter from Monday arrives on Wednesday. Your friend has already read up to Tuesday and misses it. | A slow transaction commits late, with an older number
Remember:
- Send changes only up to the oldest transaction that is still open, or look back further than the longest one runs.
- If a bookmark is too old, answer 410 and let the client load everything. A quiet gap is much worse.
- The client saves the changes and the new token together. Otherwise a crash can lose changes.
Quiz: 37, 38

@@ 20 | gRPC and GraphQL in production: deadlines, retries, cost limits
Simple: Two dangers appear with real traffic. First, a user gives up, but the services behind go on working for nobody. A deadline, one end time for all, stops this. Second, a short GraphQL query can ask for half a million objects. So calculate its cost before you run it.
Like: Flowers for a wedding at three o'clock
- clock*=3_pm > store truck | The planner tells everybody "ready at three", and not "you have one hour". | A deadline is one point in time for the whole chain
- hourglass=30_min > flower | At half past two the shop calls the grower. The grower gets only the 30 minutes that are left. | Pass on at most the remaining time
- calculator* > flower flower! | A guest wants 100 tables, 50 vases on each, 100 flowers in each. The planner counts first and says no. | Lists inside lists multiply, so check the cost first
Breaks: If the flowers are late, the planner sees it. A client whose deadline has passed does not know if the work was done. Repeat it only with an ID.
Remember:
- gRPC sets no deadline by itself. Without one, a client may wait for ever. Set it on every call.
- A limit on the depth of a GraphQL query is not enough. Four levels can already be far too much.
- Not every error is worth a retry. UNAVAILABLE often is. INVALID_ARGUMENT never gets better.
Quiz: 39, 40
