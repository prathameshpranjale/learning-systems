short: REST is a style for web APIs. Every thing has its own URL, and a small fixed set of HTTP methods acts on all of them. Each request carries everything the server needs.
lessons: api-design/0, api-design/5, api-design/4, api-design/6
---
## In plain words
Think of a library where every book has a number on its shelf. You can do only a few things with any book: look at it, add it, replace it, remove it. The rules are the same for a novel and for a map. You learn them once and can use every library that has them.

**REST** (Representational State Transfer) builds an API in this way. Each **resource**, meaning a thing with a name, has a URL. The standard methods of an [[http-request]] act on it. The server sends a **representation**, which is a copy of its current state, often as JSON. The server does not remember the conversation between two requests.

## Why it exists
Without a shared style, each team invents function calls and sends them all to one address:

`POST /api` with `{"action": "removeBook", "id": 7, "soft": false}`

This works, but every action is a private invention. A new developer must read about each of the 200 actions. The tools between client and server understand nothing:

- A cache sees only POST, so it stores nothing, even for reads.
- A proxy does not know if it may send the call again after a broken connection.
- Monitoring sees status 200 for all calls, also when the body says "error".

HTTP already has words for reading, replacing, deleting, "not found" and "you may keep this for 60 seconds". REST means that you use these words with their real meaning. Roy Fielding described the style in his dissertation in 2000, based on what had made the web itself grow.

## How it works
```graph
node Client 0 0 user
node Shared cache 1 0
node API server A 2 0
node API server B 2 1
node Database 3 0 store
Client -> Shared cache: GET /books/7
Shared cache -> API server A: on a miss
Shared cache -> API server B: or here
API server A -> Database
API server B -> Database
```

### 1. Name the things
Find the nouns: `/books`, `/books/7`, `/members/12`. The method is the verb, so `/getBook?id=7` says it twice. An action often hides a noun. "Borrow a book" becomes "create a **loan**": `POST /loans`.

### 2. Use the methods as they are defined
| Method | Meaning | Safe | Idempotent |
|---|---|---|---|
| GET | Read the state | Yes | Yes |
| PUT | Replace the state with this one | No | Yes |
| DELETE | Remove it | No | Yes |
| PATCH | Change a part | No | Not promised |
| POST | Create below this URL, or any other processing | No | Not promised |

**Safe** means that the client asks for no change. **Idempotent** means that two equal requests leave the same state as one. See [[idempotency]].

### 3. Answer with the right status
The [[http-status]] tells every tool what happened, without a look into the body: 201 for created, 404 for missing, 405 for a method that this URL does not support.

### 4. Stay stateless
Each request brings its own identity and parameters. The servers keep shared data in the database, not in their own memory. So any server can answer any request. This is what [[stateless]] means.

## Worked example
A member borrows book 7 and returns it. No URL contains a verb.

| Step | Request | Reply |
|---|---|---|
| Look | `GET /books/7` | 200, `"available": true` |
| Borrow | `POST /loans` with book 7 and member 12 | 201, `Location: /loans/90` |
| A second member tries | `POST /loans` with book 7 and member 15 | 409, already on loan |
| Return | `PATCH /loans/90` with `"returned": true` | 200 |

The loan is now a resource. It has a history, a due date and its own permissions. A `/borrow` action would have none of this.

Now the gain from standard rules. The page of a popular book is read 1,000 times per minute. Its GET reply carries `Cache-Control: public, max-age=60`. A shared cache asks the server about once per minute and answers the rest, so the server gets about 1 request in place of 1,000. With `POST /api` it would get all 1,000. The price is that `available` can be up to 60 seconds old. This does no harm here, because `POST /loans` checks the database again and answers 409. See [[http-cache]].

## In code
This is a simulation without a network. Servers A and B share one store and take turns. Neither keeps anything about the client, so the change between them is invisible.

```python
class Store:
    def __init__(self):
        self.books, self.next_id = {}, 1

class Server:
    def __init__(self, name, store):
        self.name, self.store = name, store     # no session, only the shared store

    def answer(self, method, path, body):
        books = self.store.books
        if path == "/books":
            if method == "GET":
                return f"200 {len(books)} book(s)"
            if method != "POST":
                return "405 Allow: GET, POST"
            book_id = self.store.next_id
            self.store.next_id += 1
            books[book_id] = body
            return f"201 Location: /books/{book_id}"
        book_id = int(path.removeprefix("/books/"))
        if method not in ("GET", "PUT", "DELETE"):
            return "405 Allow: GET, PUT, DELETE"
        if book_id not in books:
            return "404"
        if method == "DELETE":
            del books[book_id]
            return "204"
        if method == "PUT":
            books[book_id] = body               # replace: a repeat changes nothing more
        return "200 " + books[book_id]

store = Store()
servers = [Server("A", store), Server("B", store)]
requests = [
    ("POST", "/books", "Dune"), ("GET", "/books/1", ""),
    ("PUT", "/books/1", "Dune, 2nd edition"), ("PUT", "/books/1", "Dune, 2nd edition"),
    ("POST", "/books", "Emma"), ("POST", "/books", "Emma"),
    ("PATCH", "/books/1", "x"), ("DELETE", "/books/1", ""),
    ("DELETE", "/books/1", ""), ("GET", "/books", ""),
]
for i, (method, path, body) in enumerate(requests):
    s = servers[i % 2]
    print(s.name, method, path, "->", s.answer(method, path, body))
```

```java
import java.util.*;

public class Main {
    static class Store {
        final Map<Integer, String> books = new HashMap<>();
        int nextId = 1;
    }

    record Request(String method, String path, String body) {}

    record Server(String name, Store store) {       // no session, only the shared store
        String answer(Request r) {
            var books = store.books;
            if (r.path().equals("/books")) {
                switch (r.method()) {
                    case "GET": return "200 " + books.size() + " book(s)";
                    case "POST":
                        int created = store.nextId++;
                        books.put(created, r.body());
                        return "201 Location: /books/" + created;
                    default: return "405 Allow: GET, POST";
                }
            }
            int id = Integer.parseInt(r.path().substring("/books/".length()));
            if (!Set.of("GET", "PUT", "DELETE").contains(r.method()))
                return "405 Allow: GET, PUT, DELETE";
            if (!books.containsKey(id)) return "404";
            if (r.method().equals("DELETE")) { books.remove(id); return "204"; }
            if (r.method().equals("PUT")) books.put(id, r.body()); // a repeat changes nothing more
            return "200 " + books.get(id);
        }
    }

    public static void main(String[] args) {
        var store = new Store();
        var servers = List.of(new Server("A", store), new Server("B", store));
        var requests = List.of(
            new Request("POST", "/books", "Dune"), new Request("GET", "/books/1", ""),
            new Request("PUT", "/books/1", "Dune, 2nd edition"),
            new Request("PUT", "/books/1", "Dune, 2nd edition"),
            new Request("POST", "/books", "Emma"), new Request("POST", "/books", "Emma"),
            new Request("PATCH", "/books/1", "x"), new Request("DELETE", "/books/1", ""),
            new Request("DELETE", "/books/1", ""), new Request("GET", "/books", ""));
        for (int i = 0; i < requests.size(); i++) {
            var s = servers.get(i % 2);
            var r = requests.get(i);
            System.out.println(s.name() + " " + r.method() + " " + r.path() + " -> " + s.answer(r));
        }
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>
#include <vector>
using std::string;

struct Store { std::map<int, string> books; int next_id = 1; };
struct Request { string method, path, body; };

struct Server {
    string name;
    Store& store;                               // no session, only the shared store

    string answer(const Request& r) {
        auto& books = store.books;
        if (r.path == "/books") {
            if (r.method == "GET") return "200 " + std::to_string(books.size()) + " book(s)";
            if (r.method != "POST") return "405 Allow: GET, POST";
            int id = store.next_id++;
            books[id] = r.body;
            return "201 Location: /books/" + std::to_string(id);
        }
        int id = std::stoi(r.path.substr(string("/books/").size()));
        if (r.method != "GET" && r.method != "PUT" && r.method != "DELETE")
            return "405 Allow: GET, PUT, DELETE";
        auto it = books.find(id);
        if (it == books.end()) return "404";
        if (r.method == "DELETE") { books.erase(it); return "204"; }
        if (r.method == "PUT") it->second = r.body;   // a repeat changes nothing more
        return "200 " + it->second;
    }
};

int main() {
    Store store;
    Server servers[] = {{"A", store}, {"B", store}};
    std::vector<Request> requests = {
        {"POST", "/books", "Dune"}, {"GET", "/books/1", ""},
        {"PUT", "/books/1", "Dune, 2nd edition"}, {"PUT", "/books/1", "Dune, 2nd edition"},
        {"POST", "/books", "Emma"}, {"POST", "/books", "Emma"},
        {"PATCH", "/books/1", "x"}, {"DELETE", "/books/1", ""},
        {"DELETE", "/books/1", ""}, {"GET", "/books", ""}};
    for (size_t i = 0; i < requests.size(); i++) {
        auto& s = servers[i % 2];
        auto& r = requests[i];
        std::cout << s.name << " " << r.method << " " << r.path << " -> " << s.answer(r) << "\n";
    }
}
```

```go
package main

import "fmt"

type Store struct {
	books  map[string]string // path -> title
	lastID int
}

type Request struct{ method, path, body string }

type Server struct {
	name  string
	store *Store // no session, only the shared store
}

func (s Server) answer(r Request) string {
	books := s.store.books
	_, found := books[r.path]
	switch {
	case r.path == "/books" && r.method == "GET":
		return fmt.Sprintf("200 %d book(s)", len(books))
	case r.path == "/books" && r.method == "POST":
		s.store.lastID++
		path := fmt.Sprintf("/books/%d", s.store.lastID)
		books[path] = r.body
		return "201 Location: " + path
	case r.path == "/books":
		return "405 Allow: GET, POST"
	case r.method != "GET" && r.method != "PUT" && r.method != "DELETE":
		return "405 Allow: GET, PUT, DELETE"
	case !found:
		return "404"
	case r.method == "DELETE":
		delete(books, r.path)
		return "204"
	case r.method == "PUT":
		books[r.path] = r.body // a repeat changes nothing more
	}
	return "200 " + books[r.path]
}

func main() {
	store := &Store{books: map[string]string{}}
	servers := []Server{{"A", store}, {"B", store}}
	requests := []Request{
		{"POST", "/books", "Dune"}, {"GET", "/books/1", ""},
		{"PUT", "/books/1", "Dune, 2nd edition"}, {"PUT", "/books/1", "Dune, 2nd edition"},
		{"POST", "/books", "Emma"}, {"POST", "/books", "Emma"},
		{"PATCH", "/books/1", "x"}, {"DELETE", "/books/1", ""},
		{"DELETE", "/books/1", ""}, {"GET", "/books", ""},
	}
	for i, r := range requests {
		fmt.Println(servers[i%2].name, r.method, r.path, "->", servers[i%2].answer(r))
	}
}
```

```js
class Server {
  constructor(name, store) { this.name = name; this.store = store; } // no session, only the store

  answer(method, path, body) {
    const { books } = this.store;
    if (path === '/books') {
      if (method === 'GET') return `200 ${books.size} book(s)`;
      if (method !== 'POST') return '405 Allow: GET, POST';
      const id = this.store.nextId++;
      books.set(id, body);
      return `201 Location: /books/${id}`;
    }
    const id = Number(path.slice('/books/'.length));
    if (!['GET', 'PUT', 'DELETE'].includes(method)) return '405 Allow: GET, PUT, DELETE';
    if (!books.has(id)) return '404';
    if (method === 'DELETE') { books.delete(id); return '204'; }
    if (method === 'PUT') books.set(id, body);  // replace: a repeat changes nothing more
    return `200 ${books.get(id)}`;
  }
}

const store = { books: new Map(), nextId: 1 };
const servers = [new Server('A', store), new Server('B', store)];
const requests = [
  ['POST', '/books', 'Dune'], ['GET', '/books/1', ''],
  ['PUT', '/books/1', 'Dune, 2nd edition'], ['PUT', '/books/1', 'Dune, 2nd edition'],
  ['POST', '/books', 'Emma'], ['POST', '/books', 'Emma'],
  ['PATCH', '/books/1', 'x'], ['DELETE', '/books/1', ''],
  ['DELETE', '/books/1', ''], ['GET', '/books', ''],
];
requests.forEach(([method, path, body], i) => {
  const s = servers[i % 2];
  console.log(s.name, method, path, '->', s.answer(method, path, body));
});
```

```output
A POST /books -> 201 Location: /books/1
B GET /books/1 -> 200 Dune
A PUT /books/1 -> 200 Dune, 2nd edition
B PUT /books/1 -> 200 Dune, 2nd edition
A POST /books -> 201 Location: /books/2
B POST /books -> 201 Location: /books/3
A PATCH /books/1 -> 405 Allow: GET, PUT, DELETE
B DELETE /books/1 -> 204
A DELETE /books/1 -> 404
B GET /books -> 200 2 book(s)
```

The repeated PUT changed nothing. The repeated POST created a second "Emma".

**What differs between the languages.** The logic is the same, but the usual tools differ. Since version 1.22, the standard router of Go understands patterns such as `GET /books/{id}` and answers 405 by itself. Python, Java and JavaScript developers normally take a framework: FastAPI, Spring or Express. The Go version uses the whole path as the key, so `/books/abc` gives 404. The others parse a number there and would stop with an error, so a real handler must check the ID first. Real servers handle requests in parallel, so a real store needs a lock or a database. A plain `HashMap` would break.

## What goes wrong
- **A GET that changes data.** `GET /loans/90/cancel` is a link. Crawlers, mail scanners and browser prefetch open links. Fix: GET only reads, a change needs another method.
- **Errors with status 200.** The body says "failed", but monitoring sees success, and a cache may keep the error. Fix: use the 4xx and 5xx codes.
- **State in server memory.** The login works on server A and fails on B. Users see random 401 replies as soon as a second server starts. Fix: send a token, or keep the session in a shared store.
- **Tables as API.** The JSON copies the database columns. Every schema change breaks clients, and private columns leak. Fix: design the representation on its own.
- **Too many small calls.** A phone screen needs a member, 10 loans and 10 books: 1 + 1 + 10 = 12 requests. Fix: offer `?include=book`, or one resource made for this screen.

| Choose | When |
|---|---|
| REST | Public APIs, many different clients, reads that can be cached |
| [[graphql]] | Many screens that each need other fields |
| [[grpc]] | Calls between your own services, streams, small messages |

## One level deeper
**REST is a set of constraints, not a format.** Fielding names six: client and server are separate, requests are stateless, replies say if they may be cached, all resources share a uniform interface, layers such as proxies may stand in between, and the server may send code to the client (optional). JSON is not on the list. The cache in the diagram works only because three of them hold together: stateless requests, cache rules and layers.

**The uniform interface is a contract with programs you have never met.** Nginx may send a failed request to the next server (`proxy_next_upstream`). Since version 1.9.13 it does not do so by default for POST, LOCK and PATCH that were already sent. The HTTP client of Go may repeat a request when a reused connection breaks, but only for GET, HEAD, OPTIONS and TRACE, or if the request has an `Idempotency-Key` header. If your GET charges money, these tools will do damage, and they are right.

**Most "REST" APIs are not fully REST.** The Richardson maturity model has four levels: 0 is one URL, 1 has resources, 2 adds methods and status codes, 3 adds links that say what is possible next (**HATEOAS**). A loan would carry a `return` link only while it is open. Fielding says that an API without such links should not be called REST. Most public APIs stop at level 2, because their clients are written against fixed paths. In an interview, say this openly.

**Stateless has a price.** Each request carries its token and context again, and the server must check them again. You pay some bytes and some work, and you gain servers that can be added, restarted or removed at any time.

## Check yourself
? What is the difference between a resource and a representation?
! The resource is the thing itself, for example book 7. A representation is one form of its state at one moment, such as JSON or HTML. The client never touches the resource, it only exchanges representations.

? The second DELETE returned 404, the first 204. Is DELETE still idempotent?
! Yes. Idempotent is about the state on the server. After one or two calls, the book is gone. The replies may differ.

? How do you model "send a reminder to the member" without a verb in the path?
! Look for the noun that is created: `POST /members/12/reminders`. You can then list the reminders and see when each was sent. If no useful noun exists, a POST to an action URL is acceptable.

? An API works with one server. After a second server is added, about half of all requests of a logged-in user fail with 401. What is wrong?
! The session lives in the memory of the server that handled the login. The load balancer sends about half of the requests to the other one. Put the session into a shared store or use a signed token.
