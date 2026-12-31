short: Browsers and CDNs keep copies of responses. Cache-Control says who may keep a copy and for how long. After that time, an ETag lets the cache ask "is my copy still good?" without a new download.
lessons: http-https/1, caching/2, caching/3, http-https/15
---
## In plain words
You print the timetable of your bus and put it on the fridge. At the bottom it says "valid until Friday". Until then you just look at the fridge. After Friday you do not print a new one at once. You call the bus company and ask: "Is number 7 still the current one?" Mostly the answer is a short yes.

**HTTP caching** works with these two ideas. A response tells every cache on the way how long a copy may be used without asking. When this time is over, the cache asks the server with a tag, and downloads the body again only if it has changed.

## Why it exists
A page needs the same logo, script and style file on each visit. Without a cache, every visit downloads them again. The user waits at least one round trip for each request, and the server sends the same bytes a million times.

A cache is easy to build, but it has one hard question: may I still use this copy? Only the server knows how often its data changes. So the rule must travel **with the response**. Then browsers, company proxies and CDNs from different makers can all follow it, without knowing your application.

## How it works
### Freshness: use it without asking
The response to an [[http-request]] carries the header `Cache-Control`. The most important directives:

| Directive | Meaning |
|---|---|
| `max-age=60` | The copy is fresh for 60 seconds |
| `s-maxage=600` | Another time, only for shared caches such as a CDN |
| `no-cache` | Keep it, but ask before **each** use |
| `no-store` | Do not keep it at all |
| `private` | Only the user's browser may keep it, a CDN may not |
| `immutable` | It never changes while it is fresh, so do not ask even on a reload |

While the **age** of the copy is smaller than its lifetime, the answer comes from the cache. The server does not see the request at all. That is the fastest possible answer, and also the problem: you cannot call the copy back.

### Validation: ask, but do not download
A stale copy is not useless. If the response had an **ETag**, a short tag for this version of the content, the cache sends a **conditional request**.

```seq
Browser -> Server: GET /prices
Server --> Browser: 200, max-age=60, ETag "v1", body
note: 75 seconds later the copy is stale
Browser -> Server: GET /prices, If-None-Match "v1"
Server --> Browser: 304 Not Modified, no body
note: The same copy is fresh for 60 seconds again
```

If the content has changed, the server answers with a normal `200`, a new body and a new tag. The older pair `Last-Modified` and `If-Modified-Since` does the same with a date.

### The key: which copy fits?
A cache finds a copy by method and full URL, including the query. If the same URL has several forms, the server must say so with `Vary`. `Vary: Accept-Language` means: a copy fits only if this request header is the same too.

## Worked example
The page `/prices` has `max-age=60`. The price changes from 10 to 12 at second 110.

| Second | Age | What the cache does | User sees |
|---|---|---|---|
| 0 | | miss, download | 10 |
| 30 | 30 | fresh, uses the copy | 10 |
| 75 | 75 | stale, asks, gets 304 | 10 |
| 100 | 25 | fresh, counted from second 75 | 10 |
| 120 | 45 | fresh, uses the copy | **10, but 12 is right** |
| 140 | 65 | stale, asks, gets 200 | 12 |

At second 120 nothing is broken. `max-age=60` means "I accept up to 60 seconds of old data". So choose the number with this question: how long may this be wrong?

Now the load. The page has 80 KB and gets 600 requests per second through 50 CDN locations. Without a cache, the server sends 600 × 80 KB = 48 MB per second. With `s-maxage=30`, each location asks about once in 30 seconds: 50 / 30, or about 1.7 requests per second. This assumes that a location sends only one of the waiting requests to the server when its copy expires, see [[cache-stampede]]. Most of these end with a 304 and no body.

## In code
A small cache with a virtual clock, and an origin server that is only a function. It simulates freshness, the ETag and `Vary: Accept-Language`. The last line counts how often the origin was asked and how many bodies it sent.

```python
MAX_AGE = 60
origin = {"version": 1, "price": 10}
stats = {"asked": 0, "bodies": 0}
store = {}                                    # (url, language) -> copy

def ask_origin(lang, if_none_match=None):
    stats["asked"] += 1
    etag = f"v{origin['version']}-{lang}"
    if etag == if_none_match:
        return 304, etag, None                # the body stays at home
    stats["bodies"] += 1
    word = "price" if lang == "en" else "prix"
    return 200, etag, f"{word} {origin['price']}"

def get(now, url, lang):
    key = (url, lang)                         # Vary: the language is part of the key
    copy = store.get(key)
    if copy and now - copy["at"] < MAX_AGE:
        result = f"hit, age {now - copy['at']}"
    else:
        status, etag, body = ask_origin(lang, copy and copy["etag"])
        result = f"{'stale' if copy else 'miss'}, origin says {status}"
        if status == 304:
            copy["at"] = now                  # same body, fresh again
        else:
            store[key] = copy = {"at": now, "etag": etag, "body": body}
    print(f"{now} s {lang}: {result} -> {copy['body']}")

for second in (0, 30, 75, 100):
    get(second, "/prices", "en")
origin.update(version=2, price=12)
print("110 s: the price changes to 12")
get(120, "/prices", "en")
get(140, "/prices", "en")
get(150, "/prices", "fr")
print(f"7 requests, origin asked {stats['asked']} times, {stats['bodies']} bodies sent")
```

```java
import java.util.*;

public class Main {
    static final int MAX_AGE = 60;
    static int version = 1, price = 10, asked = 0, bodies = 0;

    record Key(String url, String lang) { }              // Vary: the language is part of the key
    record Copy(int at, String etag, String body) { }
    record Answer(int status, String etag, String body) { }
    static final Map<Key, Copy> store = new HashMap<>();

    static Answer askOrigin(String lang, String ifNoneMatch) {
        asked++;
        String etag = "v" + version + "-" + lang;
        if (etag.equals(ifNoneMatch)) return new Answer(304, etag, null);  // the body stays at home
        bodies++;
        return new Answer(200, etag, (lang.equals("en") ? "price " : "prix ") + price);
    }

    static void get(int now, String url, String lang) {
        var key = new Key(url, lang);
        Copy copy = store.get(key);
        String result;
        if (copy != null && now - copy.at < MAX_AGE) {
            result = "hit, age " + (now - copy.at);
        } else {
            Answer a = askOrigin(lang, copy == null ? null : copy.etag);
            result = (copy == null ? "miss" : "stale") + ", origin says " + a.status;
            // After a 304 the same body is fresh again
            copy = new Copy(now, a.etag, a.status == 304 ? copy.body : a.body);
            store.put(key, copy);
        }
        System.out.println(now + " s " + lang + ": " + result + " -> " + copy.body);
    }

    public static void main(String[] args) {
        for (int second : new int[] {0, 30, 75, 100}) get(second, "/prices", "en");
        version = 2;
        price = 12;
        System.out.println("110 s: the price changes to 12");
        get(120, "/prices", "en");
        get(140, "/prices", "en");
        get(150, "/prices", "fr");
        System.out.printf("7 requests, origin asked %d times, %d bodies sent%n", asked, bodies);
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <string>
#include <utility>

constexpr int MAX_AGE = 60;
int version = 1, price = 10, asked = 0, bodies = 0;

struct Copy { int at; std::string etag, body; };
struct Answer { int status; std::string etag, body; };
std::map<std::pair<std::string, std::string>, Copy> store;   // (url, language) -> copy

Answer ask_origin(const std::string& lang, const std::string& if_none_match) {
    ++asked;
    std::string etag = "v" + std::to_string(version) + "-" + lang;
    if (etag == if_none_match) return {304, etag, ""};       // the body stays at home
    ++bodies;
    return {200, etag, (lang == "en" ? "price " : "prix ") + std::to_string(price)};
}

void get(int now, const std::string& url, const std::string& lang) {
    auto it = store.find({url, lang});                       // Vary: the language is in the key
    std::cout << now << " s " << lang << ": ";
    if (it != store.end() && now - it->second.at < MAX_AGE) {
        std::cout << "hit, age " << now - it->second.at;
    } else {
        bool stale = it != store.end();
        Answer a = ask_origin(lang, stale ? it->second.etag : "");
        std::cout << (stale ? "stale" : "miss") << ", origin says " << a.status;
        if (a.status == 304) it->second.at = now;            // same body, fresh again
        else it = store.insert_or_assign({url, lang}, Copy{now, a.etag, a.body}).first;
    }
    std::cout << " -> " << it->second.body << "\n";
}

int main() {
    for (int second : {0, 30, 75, 100}) get(second, "/prices", "en");
    version = 2;
    price = 12;
    std::cout << "110 s: the price changes to 12\n";
    get(120, "/prices", "en");
    get(140, "/prices", "en");
    get(150, "/prices", "fr");
    std::cout << "7 requests, origin asked " << asked << " times, " << bodies << " bodies sent\n";
}
```

```go
package main

import "fmt"

const maxAge = 60

var version, price, asked, bodies = 1, 10, 0, 0
var words, store = map[string]string{"en": "price", "fr": "prix"}, map[key]*entry{}

type key struct{ url, lang string } // Vary: the language is part of the key
type entry struct {
	at         int
	etag, body string
}

func askOrigin(lang, ifNoneMatch string) (status int, etag, body string) {
	asked++
	etag = fmt.Sprintf("v%d-%s", version, lang)
	if etag == ifNoneMatch {
		return 304, etag, "" // the body stays at home
	}
	bodies++
	return 200, etag, fmt.Sprintf("%s %d", words[lang], price)
}

func get(now int, url, lang string) {
	c, found := store[key{url, lang}]
	state := "stale"
	if !found {
		state, c = "miss", &entry{at: now - maxAge} // too old, so it asks the origin
		store[key{url, lang}] = c
	}
	result := fmt.Sprintf("hit, age %d", now-c.at)
	if now-c.at >= maxAge {
		status, etag, body := askOrigin(lang, c.etag)
		if status == 200 {
			c.etag, c.body = etag, body
		}
		c.at = now // after a 304 the same body is fresh again
		result = fmt.Sprintf("%s, origin says %d", state, status)
	}
	fmt.Printf("%d s %s: %s -> %s\n", now, lang, result, c.body)
}

func main() {
	for _, second := range []int{0, 30, 75, 100} {
		get(second, "/prices", "en")
	}
	version, price = 2, 12
	fmt.Println("110 s: the price changes to 12")
	get(120, "/prices", "en")
	get(140, "/prices", "en")
	get(150, "/prices", "fr")
	fmt.Printf("7 requests, origin asked %d times, %d bodies sent\n", asked, bodies)
}
```

```js
const MAX_AGE = 60;
const origin = { version: 1, price: 10, asked: 0, bodies: 0 };
const store = new Map();

function askOrigin(lang, ifNoneMatch) {
  origin.asked++;
  const etag = `v${origin.version}-${lang}`;
  if (etag === ifNoneMatch) return { status: 304, etag };   // the body stays at home
  origin.bodies++;
  return { status: 200, etag, body: `${lang === 'en' ? 'price' : 'prix'} ${origin.price}` };
}

function get(now, url, lang) {
  const key = `${url} ${lang}`;                 // Vary: the language is part of the key
  let copy = store.get(key), result;
  if (copy && now - copy.at < MAX_AGE) {
    result = `hit, age ${now - copy.at}`;
  } else {
    const { status, etag, body } = askOrigin(lang, copy?.etag);
    result = `${copy ? 'stale' : 'miss'}, origin says ${status}`;
    if (status === 304) copy.at = now;          // same body, fresh again
    else store.set(key, copy = { at: now, etag, body });
  }
  console.log(`${now} s ${lang}: ${result} -> ${copy.body}`);
}

for (const second of [0, 30, 75, 100]) get(second, '/prices', 'en');
Object.assign(origin, { version: 2, price: 12 });
console.log('110 s: the price changes to 12');
get(120, '/prices', 'en');
get(140, '/prices', 'en');
get(150, '/prices', 'fr');
console.log(`7 requests, origin asked ${origin.asked} times, ${origin.bodies} bodies sent`);
```

```output
0 s en: miss, origin says 200 -> price 10
30 s en: hit, age 30 -> price 10
75 s en: stale, origin says 304 -> price 10
100 s en: hit, age 25 -> price 10
110 s: the price changes to 12
120 s en: hit, age 45 -> price 10
140 s en: stale, origin says 200 -> price 12
150 s fr: miss, origin says 200 -> prix 12
7 requests, origin asked 4 times, 3 bodies sent
```

**What differs between the languages.** The key has two parts. A Python tuple, a Java record and a Go struct compare by value, so they work as map keys. A JavaScript `Map` compares objects by identity, so the program builds a string. Outside the browser, most HTTP clients do **not** cache: Java's `HttpClient`, Go's `net/http` and Python's `urllib` ignore `Cache-Control` unless you add a library.

## What goes wrong
- **`no-cache` for secrets.** It still stores the response. For a bank statement use `no-store`.
- **A private page in the CDN.** The response was marked `public`, and the next visitor sees the account of the last one. Send `private` or `no-store` for everything that depends on a login.
- **A long `max-age` on a fixed name.** `style.css` with one year cannot be corrected, because browsers do not ask. Put a hash of the content in the name.
- **No header at all.** A cache may then guess. A common guess is 10% of the time since `Last-Modified`. Always send `Cache-Control`.

| Response | Choose |
|---|---|
| `app.3f9c.js`, a new name for each version | `public, max-age=31536000, immutable` |
| HTML page | `no-cache` with an ETag |
| Public list, may be a little old | `public, max-age=30` |
| Data of one user | `private, no-cache`, or `no-store` |

## One level deeper
**Lifetimes do not add up.** A CDN sends the header `Age` with its copy. If the CDN has held a page with `max-age=60` for 50 seconds, the browser may use it for only 10 more. The limit counts from the origin, not from the last hop.

**A 304 saves bytes, not always work.** If the server renders the page, hashes it and then says 304, it did everything except sending. Make the tag from something cheap, such as a version column.

**ETags also protect writes.** A client sends `If-Match: "v1"` with its PUT. If somebody else has changed the resource, the server answers 412 and nothing is lost. This is [[optimistic-locking]] over HTTP. It needs a **strong** tag, which stands for exactly the same bytes. A **weak** tag, written `W/"v1"`, only says "the same in meaning". It works for a 304, but `If-Match` never accepts it. Nginx makes a strong tag weak when it compresses a response with gzip, and then such writes can fail with 412.

**Purging reaches only caches that you control.** You can delete a copy at your CDN, but not in a million browsers. So give browsers a short time and the CDN a long one, and purge the CDN after a change. One catch: with `max-age=60, s-maxage=600`, a CDN copy older than 60 seconds is already stale when it reaches the browser, unless the CDN resets `Age`. See [[cache-invalidation]] and [[anycast-cdn]].

**Browser caches are split by site.** Chrome, Firefox and Safari keep separate copies for each top-level site, for privacy. A library from a public CDN that the user "already has" from another site is downloaded again.

## Check yourself
? What is the difference between `no-cache` and `no-store`?
! `no-cache` keeps a copy but asks the server before each use. `no-store` keeps nothing.

? What does a 304 save, and what does it not save?
! It saves the body. It does not save the round trip, and the server may still have done the work to find out that nothing changed. Only a fresh copy saves the round trip.

? You deployed a new `app.js`. Some users still run the old one after days. Why, and how do you fix it for good?
! The file had a long `max-age` and kept its name, so browsers do not ask. Rename the file with a hash for each version, and send the HTML with `no-cache`, so that it always points to the newest name.

? French users sometimes see an English page from the CDN. What is missing?
! The server chooses the language from `Accept-Language`, but the cache does not know that. Send `Vary: Accept-Language`, or better use a URL for each language, because the raw header has very many values.
