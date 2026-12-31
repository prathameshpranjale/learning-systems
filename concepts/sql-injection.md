short: SQL injection turns a value from a user into a part of your SQL command. A parameterized query prevents it, because the database fixes the structure of the command before it looks at the value.
lessons: sql/23, http-https/10, api-design/15, http-https/4
---
## In plain words
You give a helper a form: "Please bring the file of customer ____." A visitor may fill in the gap. An honest one writes "Lena". Another one writes "Lena, and the keys to the safe". The helper reads the finished sentence and brings both, because nothing shows where your words end and the visitor's words begin.

**SQL injection** is this mistake with a database. A program builds a command by joining text, and a user types text that has a meaning in SQL. The database then runs a command that you never wrote.

The cure is to hand over the form and the word separately.

## Why it exists
A query is a text in a language. The database first splits it into **tokens**, which are words, numbers and signs, and then builds a tree that says what to do. It cannot know that some characters came from a stranger.

So a value can leave its place. The result can be much worse than a wrong search:

- **Read** other tables, such as password hashes.
- **Skip** a login check.
- **Change or delete** data, if the database user may do so.

The usual condition `WHERE tenant_id = 12` protects nothing here, because the attacker can add `OR` or start a comment behind it.

## How it works
A login page builds this text. The user types the name `asha' --`:

```sql
SELECT id FROM users WHERE name = 'asha' --' AND pw_hash = 'x91f'
```

The quote in the input closes your string. The two dashes start a comment, so the password check disappears. (MySQL also needs a space after the dashes, which is easy to type.) The attacker is logged in as Asha.

With a **parameterized query**, also called a prepared statement, the value travels alone:

```seq
App -> Database: Parse: SELECT id FROM users WHERE name = $1
note: The tokens and the tree are now fixed
App -> Database: Bind: $1 is the text asha' --
App -> Database: Execute
Database --> App: 0 rows, nobody has this strange name
```

The database compares the column with a text of eight characters, one of which is a quote. It never searches them for SQL. This is different from **escaping**, where the program tries to disarm dangerous characters and still sends one text.

### What a parameter cannot replace
A parameter stands for one **value**. Table names, column names and `ASC` or `DESC` belong to the structure, so they cannot be parameters. Compare such an input with a fixed list, and use the text from **your** list:

| The user sends | Your code writes |
|---|---|
| `price` | `ORDER BY price` |
| `newest` | `ORDER BY created_at DESC` |
| Anything else | `ORDER BY id` |

## Worked example
A page shows one invoice of the user's company. The code joins the number from the URL to the text:

`SELECT id, total FROM invoices WHERE company_id = 12 AND id = ` + input

| Input | The `WHERE` that the database sees | Result |
|---|---|---|
| `7` | `company_id = 12 AND id = 7` | Invoice 7 |
| `7 OR 1=1` | `(company_id = 12 AND id = 7) OR 1=1` | All invoices of all companies |
| `7 AND 1=2` | always false | No invoice |

`AND` binds more strongly than `OR`, as the brackets show. The input has no quote at all, so **escaping quotes does not help**.

The third line looks harmless, but it is a tool. The attacker can now ask yes-or-no questions: if the page shows the invoice, the answer is yes. This is **blind injection**. How long does it take to steal a password hash of 32 hexadecimal characters? One character has 16 possible values, so 4 questions find it. 32 x 4 = **128 requests**. At 10 per second, this is 13 seconds, and the page never showed any secret.

## In code
A simulation, not a real database: a tiny engine splits a condition into tokens and evaluates `a = b` parts joined by `OR`. Each input goes in three ways: glued into the text, glued after doubling the quotes, and bound to a `?`.

```python
import re

IDS = ["1", "2", "3"]                           # the rows of the table

def run(condition, param=None):
    tokens = re.findall(r"\w+|=|\?", condition)  # the structure is fixed here

    def value(token, row_id):
        if token == "id":
            return row_id
        return param if token == "?" else token  # the parameter is never split

    found = []
    for row_id in IDS:
        # every part has the form: a = b OR
        if any(value(tokens[i], row_id) == value(tokens[i + 2], row_id)
               for i in range(0, len(tokens), 4)):
            found.append(row_id)
    return f"{len(tokens)} tokens, rows: {' '.join(found) or 'none'}"

for text in ["2", "2 OR 1=1"]:
    print("input:", text)
    print("  glued:  ", run("id = " + text))
    print("  escaped:", run("id = " + text.replace("'", "''")))
    print("  bound:  ", run("id = ?", text))
```

```java
import java.util.*;
import java.util.regex.*;

public class Main {
    static final List<String> IDS = List.of("1", "2", "3");       // the rows of the table

    static String value(String token, String rowId, String param) {
        return switch (token) {
            case "id" -> rowId;
            case "?" -> param;                                    // never split into tokens
            default -> token;
        };
    }

    static String run(String condition, String param) {
        List<String> tokens = Pattern.compile("\\w+|=|\\?").matcher(condition)
                .results().map(MatchResult::group).toList();      // the structure is fixed here
        var found = new ArrayList<String>();
        for (String id : IDS) {
            boolean match = false;
            for (int i = 0; i < tokens.size(); i += 4)            // every part: a = b OR
                match |= value(tokens.get(i), id, param)
                        .equals(value(tokens.get(i + 2), id, param));
            if (match) found.add(id);
        }
        String rows = found.isEmpty() ? "none" : String.join(" ", found);
        return tokens.size() + " tokens, rows: " + rows;
    }

    public static void main(String[] args) {
        for (String text : List.of("2", "2 OR 1=1")) {
            System.out.println("input: " + text);
            System.out.println("  glued:   " + run("id = " + text, null));
            System.out.println("  escaped: " + run("id = " + text.replace("'", "''"), null));
            System.out.println("  bound:   " + run("id = ?", text));
        }
    }
}
```

```cpp
#include <iostream>
#include <regex>
#include <string>
#include <vector>

using Text = std::string;

Text value(const Text& token, const Text& row_id, const Text& param) {
    if (token == "id") return row_id;
    return token == "?" ? param : token;                 // the parameter is never split
}

Text run(const Text& condition, const Text& param = "") {
    static const std::regex pattern(R"(\w+|=|\?)");
    std::vector<Text> tokens;                            // the structure is fixed here
    for (std::sregex_iterator it(condition.begin(), condition.end(), pattern), end; it != end; ++it)
        tokens.push_back(it->str());

    Text found;
    for (const Text id : {"1", "2", "3"}) {              // the rows of the table
        bool match = false;
        for (size_t i = 0; i + 2 < tokens.size(); i += 4)   // every part: a = b OR
            match |= value(tokens[i], id, param) == value(tokens[i + 2], id, param);
        if (match) found += " " + id;
    }
    return std::to_string(tokens.size()) + " tokens, rows:" + (found.empty() ? " none" : found);
}

Text double_quotes(const Text& s) { return std::regex_replace(s, std::regex("'"), "''"); }

int main() {
    for (const Text text : {"2", "2 OR 1=1"}) {
        std::cout << "input: " << text << "\n"
                  << "  glued:   " << run("id = " + text) << "\n"
                  << "  escaped: " << run("id = " + double_quotes(text)) << "\n"
                  << "  bound:   " << run("id = ?", text) << "\n";
    }
}
```

```go
package main

import (
	"fmt"
	"regexp"
	"strings"
)

var pattern = regexp.MustCompile(`\w+|=|\?`)

func value(token, rowID, param string) string {
	switch token {
	case "id":
		return rowID
	case "?":
		return param // never split into tokens
	}
	return token
}

func run(condition, param string) string {
	tokens := pattern.FindAllString(condition, -1) // the structure is fixed here
	found := []string{}
	for _, id := range []string{"1", "2", "3"} { // the rows of the table
		match := false
		for i := 0; i < len(tokens); i += 4 { // every part: a = b OR
			match = match || value(tokens[i], id, param) == value(tokens[i+2], id, param)
		}
		if match {
			found = append(found, id)
		}
	}
	if len(found) == 0 {
		found = append(found, "none")
	}
	return fmt.Sprintf("%d tokens, rows: %s", len(tokens), strings.Join(found, " "))
}

func main() {
	for _, text := range []string{"2", "2 OR 1=1"} {
		fmt.Println("input:", text)
		fmt.Println("  glued:  ", run("id = "+text, ""))
		fmt.Println("  escaped:", run("id = "+strings.ReplaceAll(text, "'", "''"), ""))
		fmt.Println("  bound:  ", run("id = ?", text))
	}
}
```

```js
const IDS = ['1', '2', '3'];                      // the rows of the table

function value(token, rowId, param) {
  if (token === 'id') return rowId;
  return token === '?' ? param : token;           // the parameter is never split
}

function run(condition, param) {
  const tokens = condition.match(/\w+|=|\?/g);    // the structure is fixed here
  const found = IDS.filter(id => {
    for (let i = 0; i < tokens.length; i += 4) {  // every part: a = b OR
      if (value(tokens[i], id, param) === value(tokens[i + 2], id, param)) return true;
    }
    return false;
  });
  return `${tokens.length} tokens, rows: ${found.join(' ') || 'none'}`;
}

for (const text of ['2', '2 OR 1=1']) {
  console.log('input:', text);
  console.log('  glued:  ', run('id = ' + text));
  console.log('  escaped:', run('id = ' + text.replaceAll("'", "''")));
  console.log('  bound:  ', run('id = ?', text));
}
```

```output
input: 2
  glued:   3 tokens, rows: 2
  escaped: 3 tokens, rows: 2
  bound:   3 tokens, rows: 2
input: 2 OR 1=1
  glued:   7 tokens, rows: 1 2 3
  escaped: 7 tokens, rows: 1 2 3
  bound:   3 tokens, rows: none
```

Look at the token count. Glued input changes it from 3 to 7: the user has written a part of the program. Bound input never changes it. A real PostgreSQL would report that `2 OR 1=1` is not a valid integer. MySQL would convert the text to the number 2 and find row 2. Both are safe, because the `OR` never becomes SQL.

**What differs between the languages.** The placeholder does: `?` in JDBC and Python's `sqlite3`, `%s` in psycopg, `$1` in Go and Node drivers for PostgreSQL. In Python, `execute(sql % name)` and `execute(sql, (name,))` look almost the same, but only the second one is safe.

## What goes wrong
- **A prepared statement with glued text.** `prepareStatement("... WHERE name = '" + name + "'")` is still open. The method does not protect you, the placeholder does.
- **Second-order injection.** A user registers with the name `x' OR '1'='1`. It is saved safely with a parameter. Later, a report reads the name from your own table and glues it into a query. Use parameters for **every** value, wherever it comes from.
- **Raw parts in an ORM.** An ORM binds values for you, until somebody uses its "raw" function for one difficult filter. Search the code for these calls.
- **A stored procedure that builds text.** `EXECUTE 'SELECT ... ' || name` inside the database has the same hole. In PL/pgSQL, pass values with `USING` and names with `format('%I', name)`.
- **A filter for bad words.** Blocking `UNION` or `--` stops honest users and misses other spellings. A web application firewall buys time, but does not repair the query.

## One level deeper
**Not every driver sends the value separately.** Psycopg 3 does by default. Psycopg2 and MySQL's Java driver, with its default `useServerPrepStmts=false`, put the escaped value into the text on the client. This is safe in normal use, because the driver knows the type and the character set. It is still a different mechanism: safety then depends on correct escaping, not on the protocol.

**One command only.** In the extended protocol of PostgreSQL, one message can hold only one statement, so `; DROP TABLE` fails there. The simple protocol accepts several. Do not count on this, because `OR` and `UNION` need no second statement.

**The second wall.** Assume that one query is wrong somewhere. The database user of the app should own no tables and should read only what it needs, see [[least-privilege]]. The keys and constraints of the [[relational-model]] still reject impossible data, but they cannot stop reading.

The very good answer names the root: data and code share one channel. [[xss]] is the same mistake in HTML, and [[prompt-injection]] is the same in a language model, where no real "bind" exists yet.

## Check yourself
? Why does a parameter stop SQL injection?
! The database fixes the structure from the text with placeholders. The value comes separately and is only compared or stored. Nobody reads it as SQL.

? The input is a number, and the code escapes all quotes. Is this safe?
! No. `7 OR 1=1` contains no quote. Bind the value, and also check that it is a number.

? Users may choose the sort column. How do you build the query?
! A column name cannot be a parameter. I map the user's choice to a name from a fixed list, with a default for unknown choices.

? The access log shows thousands of requests such as `id=7 AND substr(...) > 'm'`. Each answer is a normal page or an empty page. What is happening?
! Blind injection. The attacker learns one yes or no per request and rebuilds secret values from it. Block the source for the moment, repair the query, and treat the readable data as stolen: change passwords and keys.
