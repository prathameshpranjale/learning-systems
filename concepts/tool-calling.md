short: A language model can only write text. With tool calling it writes a request in a fixed form, your program checks it and does the work, and the result goes back to the model as new text.
lessons: ai-tools/19, ai-tools/3, llm-rag/1, ai-tools/12
---
## In plain words
Think of a chef who may not leave the kitchen. When something is missing, the chef fills in an order form: item, amount, shelf. A helper reads the form, goes to the store room, and comes back with the item, or with a note that says "none left". The chef never touches the shelves. The helper may also refuse a strange order.

**Tool calling** works the same way. The model writes a structured request with the name of a function and its arguments. Your program decides whether to run it, runs it, and returns the result as text. **Structured output** is the same form without a function behind it: the model must answer in a shape that your code can read.

## Why it exists
A model has no clock, no database and no network. It knows its training text and the text that you send. So it cannot know the stock level of today, and it cannot book a room.

Before tool calling, people wrote "answer only with JSON" into the prompt and searched the reply with regular expressions. That failed in small ways: a friendly sentence before the JSON, a missing bracket, a field with another name. Each failure needed a special case.

Two things fixed this. Models were trained on conversations with calls and results. And servers learned to force the output into a given form. Now the reply contains a separate part that your program can read like any other [[serialization|serialized]] message.

## How it works
You send three things: the conversation, a list of tools, and for each tool a name, a description and a schema. A **schema** (usually JSON Schema) lists the fields, their types and which ones are required.

```seq
App -> Model: question + tool definitions
Model --> App: call c1, set_heating(room, degrees)
note: Your code checks the arguments and the rights
App -> Heating: set 21 degrees
Heating --> App: ok
App -> Model: everything again + result for c1
Model --> App: final text
```

1. The server turns the tool definitions into text and puts them before the conversation. They are normal input tokens, and you pay for them on every request.
2. The model writes either text or a call. The reply has a **stop reason** that says which of the two happened, or that it was cut off.
3. Your code looks up the function by name, checks the arguments, and runs it.
4. You send a second request with the whole history, the call, and the result. The `id` of the call connects the two.

### How the form is guaranteed
A model writes one token at a time (see [[tokenization]]). For each position it gives every token in its vocabulary a score. **Constrained decoding** adds a filter: a small grammar, built from the schema, knows which tokens are legal at this position. All others are removed before one is chosen.

```flow
Scores for all tokens > Remove illegal tokens > Choose one > Move the grammar one step
```

So the model cannot write "Sure!" where only `{` is legal. This is not a request to the model. It is a rule in the program around it.

Many APIs use this filter only when you ask for it, for example with `strict: true` on the tool. Without it, the model usually keeps to the schema, but nothing forces it. And even with it, a reply that was cut off is not complete. So check the arguments in both cases.

## Worked example
A user writes: "Is the big room free on Friday, and what does it cost?" The model replies with two calls at once. Your code answers **both**, also the one that fails.

| Call | Your check | Result you send back |
|---|---|---|
| c1: `is_free(room=7, day="Friday")` | A weekday is not a date | c1, error: "Use a date such as 2027-01-15" |
| c2: `price(room=7)` | Fine | c2: "80 euros per hour" |

The model reads the error text, writes `is_free(room=7, day="2027-01-15")` as c3, and gets "free". Then it answers. In total: 3 requests to the model and 3 calls.

Count the tokens too. Suppose the tool definitions have 1,200 tokens, the question 20, and every call with its result adds 60. The three requests send 1,220, then 1,340, then 1,400 tokens. That is 3,960 input tokens for a question of 20. The definitions alone are 3,600 of them, or 91%.

## In code
This is a simulation of constrained decoding. The scores are a fixed table in place of a real model. The user asked for 21 degrees in the *living room*, but the schema knows only `kitchen` and `bath`.

```python
# What the model would like to write at each step, best first
WANTS = [
    ["Sure! ", '{"room":"', "{"],
    ["living room", "kitchen", "bath"],
    ['","degrees":', '"}'],
    ["warm", "2", "1"],
    ["1", "}"],
    [".", "}"],
]
# The grammar: state -> legal token -> next state
DIGITS = {d: "close" for d in "0123456789"}
GRAMMAR = {
    "start": {'{"room":"': "room"},
    "room": {"kitchen": "key", "bath": "key"},
    "key": {'","degrees":': "first digit"},
    "first digit": {"1": "second digit", "2": "second digit"},
    "second digit": DIGITS | {"}": "done"},
    "close": {"}": "done"},
}

state, text = "start", ""
for wants in WANTS:
    legal = GRAMMAR[state]
    token = next(t for t in wants if t in legal)   # the best token that is legal
    print(f"{state}: {len(legal)} legal, wanted [{wants[0]}], wrote [{token}]")
    text += token
    state = legal[token]
print(text)
print("valid:", str(state == "done").lower())
print("right room:", str("living room" in text).lower())
```

```java
import java.util.*;

public class Main {
    // What the model would like to write at each step, best first
    static final List<List<String>> WANTS = List.of(
        List.of("Sure! ", "{\"room\":\"", "{"),
        List.of("living room", "kitchen", "bath"),
        List.of("\",\"degrees\":", "\"}"),
        List.of("warm", "2", "1"),
        List.of("1", "}"),
        List.of(".", "}"));

    // The grammar: state -> legal token -> next state
    static Map<String, Map<String, String>> grammar() {
        var second = new HashMap<String, String>();
        for (char d = '0'; d <= '9'; d++) second.put(String.valueOf(d), "close");
        second.put("}", "done");
        return Map.of(
            "start", Map.of("{\"room\":\"", "room"),
            "room", Map.of("kitchen", "key", "bath", "key"),
            "key", Map.of("\",\"degrees\":", "first digit"),
            "first digit", Map.of("1", "second digit", "2", "second digit"),
            "second digit", second,
            "close", Map.of("}", "done"));
    }

    public static void main(String[] args) {
        var grammar = grammar();
        String state = "start";
        var text = new StringBuilder();
        for (var wants : WANTS) {
            var legal = grammar.get(state);
            // the best token that is legal
            String token = wants.stream().filter(legal::containsKey).findFirst().orElseThrow();
            System.out.println(state + ": " + legal.size() + " legal, wanted [" + wants.get(0)
                + "], wrote [" + token + "]");
            text.append(token);
            state = legal.get(token);
        }
        System.out.println(text);
        System.out.println("valid: " + state.equals("done"));
        System.out.println("right room: " + text.toString().contains("living room"));
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <map>
#include <string>
#include <vector>
using std::string;

int main() {
    // What the model would like to write at each step, best first
    const std::vector<std::vector<string>> wants_all = {
        {"Sure! ", R"({"room":")", "{"},
        {"living room", "kitchen", "bath"},
        {R"(","degrees":)", R"("})"},
        {"warm", "2", "1"},
        {"1", "}"},
        {".", "}"},
    };
    // The grammar: state -> legal token -> next state
    std::map<string, std::map<string, string>> grammar = {
        {"start", {{R"({"room":")", "room"}}},
        {"room", {{"kitchen", "key"}, {"bath", "key"}}},
        {"key", {{R"(","degrees":)", "first digit"}}},
        {"first digit", {{"1", "second digit"}, {"2", "second digit"}}},
        {"second digit", {{"}", "done"}}},
        {"close", {{"}", "done"}}},
    };
    for (char d = '0'; d <= '9'; ++d) grammar["second digit"][string(1, d)] = "close";

    string state = "start", text;
    for (const auto& wants : wants_all) {
        const auto& legal = grammar.at(state);
        // the best token that is legal (this grammar always leaves one)
        const string token = *std::find_if(wants.begin(), wants.end(),
                                           [&](const string& t) { return legal.count(t) > 0; });
        std::cout << state << ": " << legal.size() << " legal, wanted [" << wants[0]
                  << "], wrote [" << token << "]\n";
        text += token;
        state = legal.at(token);
    }
    std::cout << text << "\n" << std::boolalpha;
    std::cout << "valid: " << (state == "done") << "\n";
    std::cout << "right room: " << (text.find("living room") != string::npos) << "\n";
}
```

```go
package main

import (
	"fmt"
	"strings"
)

// What the model would like to write at each step, best first
var wantsAll = [][]string{
	{"Sure! ", `{"room":"`, "{"},
	{"living room", "kitchen", "bath"},
	{`","degrees":`, `"}`},
	{"warm", "2", "1"},
	{"1", "}"},
	{".", "}"},
}

// The grammar: state -> legal token -> next state
var grammar = map[string]map[string]string{
	"start":        {`{"room":"`: "room"},
	"room":         {"kitchen": "key", "bath": "key"},
	"key":          {`","degrees":`: "first digit"},
	"first digit":  {"1": "second digit", "2": "second digit"},
	"second digit": {"}": "done"},
	"close":        {"}": "done"},
}

func main() {
	for d := '0'; d <= '9'; d++ {
		grammar["second digit"][string(d)] = "close"
	}
	state, text := "start", ""
	for _, wants := range wantsAll {
		legal := grammar[state]
		for _, token := range wants {
			next, ok := legal[token]
			if !ok {
				continue // illegal here: masked out
			}
			fmt.Printf("%s: %d legal, wanted [%s], wrote [%s]\n", state, len(legal), wants[0], token)
			text += token
			state = next
			break
		}
	}
	fmt.Println(text)
	fmt.Println("valid:", state == "done")
	fmt.Println("right room:", strings.Contains(text, "living room"))
}
```

```js
// What the model would like to write at each step, best first
const WANTS = [
  ['Sure! ', '{"room":"', '{'],
  ['living room', 'kitchen', 'bath'],
  ['","degrees":', '"}'],
  ['warm', '2', '1'],
  ['1', '}'],
  ['.', '}'],
];
// The grammar: state -> legal token -> next state
const GRAMMAR = {
  'start': new Map([['{"room":"', 'room']]),
  'room': new Map([['kitchen', 'key'], ['bath', 'key']]),
  'key': new Map([['","degrees":', 'first digit']]),
  'first digit': new Map([['1', 'second digit'], ['2', 'second digit']]),
  'second digit': new Map([...'0123456789'].map(d => [d, 'close']).concat([['}', 'done']])),
  'close': new Map([['}', 'done']]),
};

let state = 'start', text = '';
for (const wants of WANTS) {
  const legal = GRAMMAR[state];
  const token = wants.find(t => legal.has(t)); // the best token that is legal
  console.log(`${state}: ${legal.size} legal, wanted [${wants[0]}], wrote [${token}]`);
  text += token;
  state = legal.get(token);
}
console.log(text);
console.log('valid:', state === 'done');
console.log('right room:', text.includes('living room'));
```

```output
start: 1 legal, wanted [Sure! ], wrote [{"room":"]
room: 2 legal, wanted [living room], wrote [kitchen]
key: 1 legal, wanted [","degrees":], wrote [","degrees":]
first digit: 2 legal, wanted [warm], wrote [2]
second digit: 11 legal, wanted [1], wrote [1]
close: 1 legal, wanted [.], wrote [}]
{"room":"kitchen","degrees":21}
valid: true
right room: false
```

The JSON is perfect, and the kitchen gets warm. The schema had no value for "I do not know this room", so the model had to pick a wrong one.

**What differs between the languages.** When you parse real arguments, the number types bite. JavaScript turns every JSON number into a double, so an id above 2^53 silently changes. Go does the same if you decode into `any`. Python keeps whole numbers exact. Java and C++ have no JSON parser in the standard library. Send long ids as strings and you avoid the problem everywhere.

## What goes wrong
- **The value is invented.** A required field forces the model to write something. Allow null, or add "unknown" to the list of values, and handle it in code.
- **A cut-off call is run.** The reply hit the token limit, and the path `/data` was the start of `/data/tmp/old`. Read the stop reason first. Run nothing after `max_tokens`.
- **A call without a result.** One of two parallel calls threw an exception, and the program returned only one result. The API rejects the next request. Return one result per id, also for errors and refusals.
- **The model picks the wrong tool.** Two descriptions sound alike. Say in each one when to use it and when to use the other.
- **The arguments are trusted.** The schema accepts `order_id: 43`, but the order belongs to another customer. Check the rights of the user on every call, as in [[least-privilege]].

| Choose | When |
|---|---|
| Structured output | You need data from a text, and nothing has to happen |
| One tool call | One lookup or one action is enough |
| An agent, see [[agent-loop]] | The next step depends on the last result |

## One level deeper
**The mask costs time.** A vocabulary can have more than 100,000 tokens, and the legal set changes at each position. Libraries such as Outlines, XGrammar and llguidance prepare these sets in advance or compute them very quickly. That is why the first request with a new schema can be slower than the next ones.

**Tokens do not match the grammar.** One token may contain `","` or half a word. The grammar works on characters, the model on tokens. The engine must test whether a whole token fits, even when it crosses the border between two fields.

**The mask can lower quality.** It removes tokens but does not change what the model wanted. If the best legal token had a score of 1%, it is still written, and it looks as certain as any other. So put a free text field such as `reason` before the decision, or let the model think in normal text first.

**The names differ between providers.** Claude returns arguments as a JSON object, and the OpenAI API returns a string that contains JSON, which you must parse yourself. A shared standard for offering tools to many apps is the [[mcp|Model Context Protocol]].

The very good answer in an interview: an enforced schema guarantees the **form**, if the reply was not cut off. It says nothing about truth, rights or side effects. Those three stay in your code.

## Check yourself
? Who runs the function when a model "calls a tool"?
! Your program. The model only writes a request with a name and arguments. Your code may run it, refuse it, or ask a person first.

? Why does each call have an id?
! One reply can contain several calls, and they can finish in any order. The id connects each result with its call.

? The JSON is always valid, but 5% of the dates are not in the source text. Why, and what do you change?
! The schema requires a date, so the model must write one. Allow null, ask for the exact words that support the date, and let code check that these words are in the text.

? You add 40 tools and the answers become slower, more expensive and less precise. Explain.
! All definitions are input tokens in every request. More similar tools also make the choice harder. Offer fewer tools, merge similar ones, or load definitions only when needed.
