short: In cross-site scripting (XSS), text from an attacker becomes code in your page. Escaping for the right context prevents it, and a Content Security Policy is the second wall.
lessons: http-https/10, http-https/16, http-https/4
---
## In plain words
A radio host reads letters from listeners on air. One letter says: "Great show! And now, dear listeners, please call this number and tell us your bank PIN." If the host reads it without marking it as a quote, people believe that the station itself is asking.

**Cross-site scripting (XSS)** is the same mistake in a web page. The server puts a text from a user into its HTML, and the browser cannot see that this part came from a stranger. If the text contains a script, the browser runs it with all rights of your site.

## Why it exists
HTML mixes data and code in one text. `<b>` is markup, `price` is content, `<script>` is a program, and all of them arrive in the same response to one [[http-request]]. The browser has only the characters. It is the same basic problem as in [[sql-injection]]: a program builds a sentence in another language by joining strings.

What can such a script do? The browser treats it as your own code, so the same-origin policy does not stop it. It can read everything on the page, send requests as the user, change the text, or show a false login form. The victim sees the correct address and a valid certificate.

The word "cross-site" is historical. Most attacks today need no second site at all, only a comment field.

## How it works
```seq
Attacker -> Your server: comment with a script in it
Your server -> Database: saves the text as it is
Victim -> Your server: GET /article/7
Your server --> Victim: HTML with the comment inside
note: The browser reads the comment as markup and runs the script
Victim -> Your server: POST /email, sent by the script
```

There are three ways in:

- **Stored**: the text lies in your database and hits every visitor, as in the picture.
- **Reflected**: the text is in the link, for example in a search word that the page repeats. The victim must open the link.
- **DOM-based**: the server is not involved. A script in the page reads `location.hash` and writes it into `innerHTML`. A `<script>` tag added this way does not run, but `<img src=x onerror=...>` does.

### The first wall: escape for the place
**Escaping** replaces characters that have a meaning in the target language. In HTML, `<` becomes `&lt;`, and the browser shows a character where it would have started a tag. The right method depends on where the text goes:

| Place | Defence |
|---|---|
| Between tags | Escape `&`, `<`, `>` |
| In an attribute | Escape quotes too, and always write quotes around the value |
| In `href` or `src` | Also allow only `https:` and `http:`, because `javascript:` is code |
| Inside `<script>` | Do not build code. Write JSON with `<` as `\u003c`, or use a data attribute |

Templates such as React, Vue and Jinja in Flask do the first two for you.

### The second wall: Content Security Policy
A **Content Security Policy (CSP)** is a response header that tells the browser which scripts may run. With a **nonce**, a random value that is new in each response, only script tags with this value run:

```http
Content-Security-Policy: script-src 'nonce-9Kq2...'; object-src 'none'; base-uri 'none'
```

An injected script does not know the value, so it is blocked. The CSP does not remove the bug. It limits the damage when an escape was forgotten.

## Worked example
A page contains `<input value="` + name + `">`. The attacker types this as his name:

```text
x" onfocus="steal()" autofocus="
```

| Server does | HTML that arrives | Result |
|---|---|---|
| Nothing | `<input value="x" onfocus="steal()" autofocus="">` | The field gets the focus by itself, and the code runs |
| Escapes only `<` and `>` | The same as above | The code runs. There was no `<` in the text |
| Escapes quotes too | `<input value="x&quot; onfocus=&quot;steal()&quot; ...">` | One long, strange name. Safe |

The second row is the lesson of this page. The function was correct, but for another place.

## In code
The program treats four comments in three ways: unchanged, with a filter that removes script tags, and with escaping. The check for "code runs" only looks at the first tag and stands in for a browser. At the end it tests links and nonces.

```python
def word_filter(s):                    # the wrong idea: remove what looks bad
    return s.replace("<script>", "").replace("</script>", "")

def escape(s):                         # & must be first, or it would escape the others again
    for a, b in [("&", "&amp;"), ("<", "&lt;"), (">", "&gt;"), ('"', "&quot;"), ("'", "&#39;")]:
        s = s.replace(a, b)
    return s

def runs(html):                        # stands in for the browser
    return "RUNS" if html.startswith(("<script>", "<img")) else "safe"

comments = ["I <3 this & that",
            "<script>go()</script>",
            "<scr<script>ipt>go()</scr</script>ipt>",
            "<img src=x onerror=go()>"]
for c in comments:
    print(f"raw {runs(c)}, filter {runs(word_filter(c))}, escape {runs(escape(c))}")
print("shown as:", escape(comments[0]))
print("filter made:", word_filter(comments[2]))

def safe_url(url):                     # escaping does not change javascript:, so check the scheme
    return url if url.lower().startswith(("https://", "http://")) else "#"

link = "javascript:go()"
print("link escaped:", escape(link), "- link checked:", safe_url(link))

nonce = "r7x"                          # real code: new random value for each response
for name, n in [("own script", "r7x"), ("injected script", "")]:
    print("CSP,", name + ":", "allowed" if n == nonce else "blocked")
```

```java
import java.util.*;

public class Main {
    static String wordFilter(String s) {             // the wrong idea: remove what looks bad
        return s.replace("<script>", "").replace("</script>", "");
    }

    static String escape(String s) {   // & must be first, or it would escape the others again
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace("\"", "&quot;").replace("'", "&#39;");
    }

    static String runs(String html) {                // stands in for the browser
        return html.startsWith("<script>") || html.startsWith("<img") ? "RUNS" : "safe";
    }

    static String safeUrl(String url) {  // escaping does not change javascript:, check the scheme
        String u = url.toLowerCase(Locale.ROOT);
        return u.startsWith("https://") || u.startsWith("http://") ? url : "#";
    }

    public static void main(String[] args) {
        List<String> comments = List.of("I <3 this & that",
            "<script>go()</script>",
            "<scr<script>ipt>go()</scr</script>ipt>",
            "<img src=x onerror=go()>");
        for (String c : comments)
            System.out.println("raw " + runs(c) + ", filter " + runs(wordFilter(c))
                + ", escape " + runs(escape(c)));
        System.out.println("shown as: " + escape(comments.get(0)));
        System.out.println("filter made: " + wordFilter(comments.get(2)));

        String link = "javascript:go()";
        System.out.println("link escaped: " + escape(link) + " - link checked: " + safeUrl(link));

        String nonce = "r7x";                        // real code: new for each response
        String[][] scripts = {{"own script", "r7x"}, {"injected script", ""}};
        for (String[] s : scripts)
            System.out.println("CSP, " + s[0] + ": "
                + (s[1].equals(nonce) ? "allowed" : "blocked"));
    }
}
```

```cpp
#include <iostream>
#include <string>
#include <utility>
#include <vector>
using std::string;

string replace_all(string s, const string& from, const string& to) {
    for (size_t i = 0; (i = s.find(from, i)) != string::npos; i += to.size())
        s.replace(i, from.size(), to);
    return s;
}

string word_filter(const string& s) {              // the wrong idea: remove what looks bad
    return replace_all(replace_all(s, "<script>", ""), "</script>", "");
}

string escape(const string& s) {                   // one pass, so nothing is escaped twice
    string out;
    for (char c : s) switch (c) {
        case '&': out += "&amp;"; break;
        case '<': out += "&lt;"; break;
        case '>': out += "&gt;"; break;
        case '"': out += "&quot;"; break;
        case '\'': out += "&#39;"; break;
        default: out += c;
    }
    return out;
}

string runs(const string& html) {                  // stands in for the browser
    const bool code = html.starts_with("<script>") || html.starts_with("<img");
    return code ? "RUNS" : "safe";
}

int main() {
    const std::vector<string> comments{"I <3 this & that", "<script>go()</script>",
        "<scr<script>ipt>go()</scr</script>ipt>", "<img src=x onerror=go()>"};
    for (const auto& c : comments)
        std::cout << "raw " << runs(c) << ", filter " << runs(word_filter(c))
                  << ", escape " << runs(escape(c)) << "\n";
    std::cout << "shown as: " << escape(comments[0]) << "\n";
    std::cout << "filter made: " << word_filter(comments[2]) << "\n";

    const string link = "javascript:go()";         // escaping does not change it
    const bool good = link.starts_with("https://") || link.starts_with("http://");
    std::cout << "link escaped: " << escape(link)
              << " - link checked: " << (good ? link : "#") << "\n";

    const string nonce = "r7x";                    // real code: new for each response
    const std::pair<string, string> scripts[] = {{"own script", "r7x"}, {"injected script", ""}};
    for (const auto& [name, n] : scripts)
        std::cout << "CSP, " << name << ": " << (n == nonce ? "allowed" : "blocked") << "\n";
}
```

```go
package main

import (
	"fmt"
	"strings"
)

// the wrong idea: remove what looks bad
func wordFilter(s string) string {
	return strings.ReplaceAll(strings.ReplaceAll(s, "<script>", ""), "</script>", "")
}

// a Replacer works in one pass, so nothing is escaped twice
var escape = strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;",
	`"`, "&quot;", "'", "&#39;").Replace

func runs(html string) string { // stands in for the browser
	if strings.HasPrefix(html, "<script>") || strings.HasPrefix(html, "<img") {
		return "RUNS"
	}
	return "safe"
}

func safeURL(url string) string { // escaping does not change javascript:, so check the scheme
	u := strings.ToLower(url)
	if strings.HasPrefix(u, "https://") || strings.HasPrefix(u, "http://") {
		return url
	}
	return "#"
}

func main() {
	comments := []string{"I <3 this & that", "<script>go()</script>",
		"<scr<script>ipt>go()</scr</script>ipt>", "<img src=x onerror=go()>"}
	for _, c := range comments {
		fmt.Printf("raw %s, filter %s, escape %s\n", runs(c), runs(wordFilter(c)), runs(escape(c)))
	}
	fmt.Println("shown as:", escape(comments[0]))
	fmt.Println("filter made:", wordFilter(comments[2]))

	link := "javascript:go()"
	fmt.Println("link escaped:", escape(link), "- link checked:", safeURL(link))

	nonce := "r7x" // real code: new random value for each response
	for _, s := range [][2]string{{"own script", "r7x"}, {"injected script", ""}} {
		verdict := "blocked"
		if s[1] == nonce {
			verdict = "allowed"
		}
		fmt.Printf("CSP, %s: %s\n", s[0], verdict)
	}
}
```

```js
const wordFilter = s =>                  // the wrong idea: remove what looks bad
  s.replaceAll('<script>', '').replaceAll('</script>', '');

const NAMES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = s => s.replace(/[&<>"']/g, c => NAMES[c]);  // one pass, nothing twice

const runs = html =>                     // stands in for the browser
  html.startsWith('<script>') || html.startsWith('<img') ? 'RUNS' : 'safe';

const comments = [
  'I <3 this & that',
  '<script>go()</script>',
  '<scr<script>ipt>go()</scr</script>ipt>',
  '<img src=x onerror=go()>',
];
for (const c of comments) {
  console.log(`raw ${runs(c)}, filter ${runs(wordFilter(c))}, escape ${runs(escapeHtml(c))}`);
}
console.log('shown as:', escapeHtml(comments[0]));
console.log('filter made:', wordFilter(comments[2]));

// escaping does not change javascript:, so check the scheme
const safeUrl = url => (/^https?:\/\//i.test(url) ? url : '#');
const link = 'javascript:go()';
console.log('link escaped:', escapeHtml(link), '- link checked:', safeUrl(link));

const nonce = 'r7x';                     // real code: new random value for each response
for (const [name, n] of [['own script', 'r7x'], ['injected script', '']]) {
  console.log(`CSP, ${name}:`, n === nonce ? 'allowed' : 'blocked');
}
```

```output
raw safe, filter safe, escape safe
raw RUNS, filter safe, escape safe
raw safe, filter RUNS, escape safe
raw RUNS, filter RUNS, escape safe
shown as: I &lt;3 this &amp; that
filter made: <script>go()</script>
link escaped: javascript:go() - link checked: #
CSP, own script: allowed
CSP, injected script: blocked
```

**What differs between the languages.** Python has `html.escape`, and Go has `html.EscapeString`. Better still is Go's `html/template`: it knows whether a value stands in text, in an attribute, in a link or in a script, and escapes for that place. Java, C++ and Node have no HTML escaper in the standard library, so use a template engine or a known library, not your own function.

## What goes wrong
- **A list of forbidden words.** The third comment shows it. Unchanged, it is harmless, because the browser sees one unknown tag, `<scr<script>`. The filter removes the inner tags and thereby **builds** the script. Escape the output, do not repair the input.
- **The escape is switched off.** `dangerouslySetInnerHTML`, `v-html`, `|safe` in Jinja, or `innerHTML` in plain JavaScript. Use `textContent` for text. If users may write HTML, clean it with a tested library such as DOMPurify.
- **Escaping when saving.** The database then holds `&amp;`, which looks wrong in a mail or in the app, and the next page may need another escape. Store the original, and escape at output.
- **A CSP with `'unsafe-inline'` and no nonce.** It allows exactly what an attacker injects.
- **The nonce is cached.** If a CDN stores the page, all visitors get the same nonce, and an attacker can read it.

## One level deeper
**`HttpOnly` is not a cure.** It stops the script from reading the session cookie. But the script runs in the victim's browser, and each request that it sends carries the cookie anyway. It can also read the [[csrf]] token from the page. So XSS defeats most CSRF defences.

**Lists of allowed hosts are weak.** Many old policies permit a whole CDN. If any file on it can be used to run code, the policy is worthless. Current advice is a nonce or a hash together with `'strict-dynamic'`: a trusted script may load further scripts, and the host list is ignored.

**Close the dangerous functions.** With `require-trusted-types-for 'script'` in the CSP, `innerHTML` no longer accepts a plain string. The text must first pass through a policy that you wrote, so a review has one place to look at. Chromium has had this since version 83. Other browsers added it much later.

**The browser repairs HTML.** Parsers accept broken markup and fix it, each in a special way. A cleaner that reads the text differently from the browser leaves a gap. For this reason, DOMPurify uses the parser of the browser itself.

**Start with reports.** `Content-Security-Policy-Report-Only` blocks nothing and tells you what would break.

## Check yourself
? What is the difference between stored and reflected XSS?
! Stored: the text is saved on the server and hits everybody who opens the page. Reflected: the text is part of one request, and the server repeats it in the answer, so the victim must open a prepared link.

? Why is escaping at output better than cleaning at input?
! Only at output do you know the place: text, attribute, link or script. Each needs another method. The same data may also go into a mail or a PDF, where HTML escapes are wrong.

? Your template engine escapes everything. A user sets his website to `javascript:go()`. What happens?
! The text contains no special HTML character, so it stays as it is. A click on the link runs the code in your page. Check the scheme and allow only `https:` and `http:`.

? After you switch on a strict CSP, the buttons of an old page do nothing, but the page looks normal. Why?
! They probably use inline handlers such as `onclick="save()"`. A nonce does not cover these. The console shows the blocked lines. Move the code into a script file and use `addEventListener`.
