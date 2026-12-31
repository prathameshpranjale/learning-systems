short: The context window is the largest number of tokens that a language model can work with in one request. Rules, history, documents, question and answer all share this space.
lessons: llm-rag/0, llm-rag/7, ai-tools/12, ai-tools/6
---
## In plain words
A consultant without any memory works at a small desk. Before each question you put all papers on the desk: the rules, the letters so far, the new question. He also writes his answer on this desk. When the desk is full, something must go. What is not there does not exist for him.

The **context window** is the size of this desk: the maximum number of [[tokenization|tokens]], pieces of text, that a model can handle in one request. Input and output together must fit.

## Why it exists
People expect a chat to remember. But the model itself keeps nothing between two requests. The application sends the complete history again each time, and the model reads it from the start. So "memory" is only text in the window.

Why not make the window endless? Three costs grow with it:

- **Computing.** In [[attention]], each token looks at all tokens before it. Twice as many tokens mean about four times as many pairs.
- **Memory.** The model stores numbers for each token that it has read, the [[kv-cache]]. This memory grows with every token and every user.
- **Training.** A model learns positions only up to the lengths that it saw.

So each model has a limit, and your application decides what gets a place.

## How it works
Before each request, the application fills the window. This is a window of 8,192 tokens:

```layers
System rules | 600 tokens, always kept
Tool definitions | 900 tokens, sent in every request
Retrieved documents | 2,500 tokens, new for each question
Conversation history | 3,000 tokens, grows with each turn
Current question | 100 tokens
Room for the answer | 1,000 tokens, reserved
Free | 92 tokens
```

Good code follows a fixed order:

1. Reserve room for the answer first. Reasoning models also "think" in tokens, and these count too.
2. Put in what must never be missing: rules, tools, current question.
3. Fill the rest with the newest turns and the best documents, until the budget is used.
4. What does not fit is dropped, shortened or replaced by a summary.

### What happens at the limit
Three behaviours are frequent:

| Behaviour | What you see |
|---|---|
| The server rejects the request | An error, usually status 400 |
| The answer stops in the middle | A stop reason that names the length or the window |
| Old text is cut silently | No error. The model "forgets" |

The third is the dangerous one. Local tools often do it.

## Worked example
A chat has 1,000 tokens of rules. Each question has 150 tokens and each answer 350, so every finished turn adds 500 tokens to the history. The input of request n is 1,000 + 500 × (n − 1) + 150.

| Request | Input tokens | All input so far |
|---|---|---|
| 1 | 1,150 | 1,150 |
| 2 | 1,650 | 2,800 |
| 5 | 3,150 | 10,750 |
| 13 | 7,150 | 53,950 |
| 20 (larger window) | 10,650 | 118,000 |

**When is it full?** The window has 8,192 tokens, and 1,024 are reserved for the answer. That leaves 7,168. Request 13 needs 7,150 and just fits. Request 14 needs 7,650 and does not.

**What does it cost?** In a larger window the chat can reach request 20. The user typed 20 × 150 = 3,000 tokens, but 118,000 were sent. The input grows by the same step each time, so the sum grows with the square of the number of turns. This is why long chats become slow and expensive long before they hit the limit. [[prompt-caching|Prompt caching]] lowers the price of the repeated part, but these tokens still need room.

## In code
The program fits a chat into a window of 90 tokens with 20 reserved for the answer. It tries three strategies. The token counts are given as numbers. A real program gets them from the tokenizer of the model.

```python
WINDOW, RESERVED = 90, 20
CHAT = [("rules", 12), ("Q1 use Hindi", 6), ("A1", 14), ("Q2", 10), ("A2", 25),
        ("Q3", 8), ("A3", 22), ("Q4", 9)]

def cut_front(chat, budget):
    """Blind cut: keeps the last tokens, whatever they are."""
    kept, left = [], budget
    for name, tokens in reversed(chat):
        if left > 0:
            part = "" if tokens <= left else " (part)"
            kept.append((name + part, min(tokens, left)))
            left -= tokens
    return kept[::-1]

def keep_newest(chat, budget, pinned):
    """The pinned messages always stay. The rest is filled from the newest backwards."""
    keep = set(pinned)
    left = budget - sum(chat[i][1] for i in keep)
    for i in reversed(range(len(chat))):
        if i in keep:
            continue
        if chat[i][1] > left:
            break                     # stop here: a gap in the middle would confuse the model
        keep.add(i)
        left -= chat[i][1]
    return [chat[i] for i in sorted(keep)]

def show(title, kept):
    print(f"{title}: {', '.join(name for name, _ in kept)} = {sum(t for _, t in kept)} tokens")

budget = WINDOW - RESERVED
print(f"chat {sum(t for _, t in CHAT)} tokens, budget {budget}")
show("blind cut", cut_front(CHAT, budget))
show("keep rules", keep_newest(CHAT, budget, [0]))
show("keep rules and fact", keep_newest(CHAT, budget, [0, 1]))
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    record Message(String name, int tokens) {}

    static final int WINDOW = 90, RESERVED = 20;
    static final List<Message> CHAT = List.of(new Message("rules", 12),
        new Message("Q1 use Hindi", 6), new Message("A1", 14), new Message("Q2", 10),
        new Message("A2", 25), new Message("Q3", 8), new Message("A3", 22), new Message("Q4", 9));

    // Blind cut: keeps the last tokens, whatever they are.
    static List<Message> cutFront(int left) {
        var kept = new ArrayDeque<Message>();
        for (Message m : CHAT.reversed()) {
            if (left <= 0) break;
            kept.addFirst(m.tokens() <= left ? m : new Message(m.name() + " (part)", left));
            left -= m.tokens();
        }
        return List.copyOf(kept);
    }

    // The pinned messages always stay. The rest is filled from the newest backwards.
    static List<Message> keepNewest(int left, Integer... pinned) {
        var keep = new TreeSet<>(List.of(pinned));
        for (int i : pinned) left -= CHAT.get(i).tokens();
        for (int i = CHAT.size() - 1; i >= 0; i--) {
            if (keep.contains(i)) continue;
            if (CHAT.get(i).tokens() > left) break;   // a gap in the middle would confuse the model
            keep.add(i);
            left -= CHAT.get(i).tokens();
        }
        return keep.stream().map(CHAT::get).toList();
    }

    static int sum(List<Message> list) { return list.stream().mapToInt(Message::tokens).sum(); }

    static void show(String title, List<Message> kept) {
        String names = kept.stream().map(Message::name).collect(Collectors.joining(", "));
        System.out.println(title + ": " + names + " = " + sum(kept) + " tokens");
    }

    public static void main(String[] args) {
        int budget = WINDOW - RESERVED;
        System.out.println("chat " + sum(CHAT) + " tokens, budget " + budget);
        show("blind cut", cutFront(budget));
        show("keep rules", keepNewest(budget, 0));
        show("keep rules and fact", keepNewest(budget, 0, 1));
    }
}
```

```cpp
#include <iostream>
#include <set>
#include <string>
#include <vector>

struct Message { std::string name; int tokens; };
using Chat = std::vector<Message>;

const int WINDOW = 90, RESERVED = 20;
const Chat CHAT = {{"rules", 12}, {"Q1 use Hindi", 6}, {"A1", 14}, {"Q2", 10}, {"A2", 25},
                   {"Q3", 8}, {"A3", 22}, {"Q4", 9}};

// Blind cut: keeps the last tokens, whatever they are.
Chat cut_front(int left) {
    Chat kept;
    for (size_t i = CHAT.size(); i-- > 0 && left > 0; left -= CHAT[i].tokens) {
        Message m = CHAT[i];
        if (m.tokens > left) m = {m.name + " (part)", left};
        kept.insert(kept.begin(), m);
    }
    return kept;
}

// The pinned messages always stay. The rest is filled from the newest backwards.
Chat keep_newest(int left, std::set<size_t> keep) {
    for (size_t i : keep) left -= CHAT[i].tokens;
    for (size_t i = CHAT.size(); i-- > 0;) {
        if (keep.contains(i)) continue;
        if (CHAT[i].tokens > left) break;    // a gap in the middle would confuse the model
        keep.insert(i);
        left -= CHAT[i].tokens;
    }
    Chat kept;
    for (size_t i : keep) kept.push_back(CHAT[i]);
    return kept;
}

int sum(const Chat& chat) {
    int total = 0;
    for (auto& m : chat) total += m.tokens;
    return total;
}
void show(const std::string& title, const Chat& kept) {
    std::cout << title << ": ";
    for (size_t i = 0; i < kept.size(); i++) std::cout << (i ? ", " : "") << kept[i].name;
    std::cout << " = " << sum(kept) << " tokens\n";
}
int main() {
    int budget = WINDOW - RESERVED;
    std::cout << "chat " << sum(CHAT) << " tokens, budget " << budget << "\n";
    show("blind cut", cut_front(budget));
    show("keep rules", keep_newest(budget, {0}));
    show("keep rules and fact", keep_newest(budget, {0, 1}));
}
```

```go
package main

import "fmt"

type message struct {
	name   string
	tokens int
}

var chat = []message{{"rules", 12}, {"Q1 use Hindi", 6}, {"A1", 14}, {"Q2", 10}, {"A2", 25},
	{"Q3", 8}, {"A3", 22}, {"Q4", 9}}

// cutFront is a blind cut: it keeps the last tokens, whatever they are.
func cutFront(left int) (kept []message) {
	for i := len(chat) - 1; i >= 0 && left > 0; i-- {
		m := chat[i]
		if m.tokens > left {
			m = message{m.name + " (part)", left}
		}
		kept = append([]message{m}, kept...)
		left -= m.tokens
	}
	return kept
}

// keepNewest always keeps the first messages. The rest is filled from the newest backwards.
func keepNewest(left, pinned int) []message {
	left -= sum(chat[:pinned])
	start := len(chat) // stop at the first misfit: a gap in the middle would confuse the model
	for start > pinned && chat[start-1].tokens <= left {
		start--
		left -= chat[start].tokens
	}
	return append(chat[:pinned:pinned], chat[start:]...)
}

func sum(list []message) (total int) {
	for _, m := range list {
		total += m.tokens
	}
	return total
}

func show(title string, kept []message) {
	names := ""
	for _, m := range kept {
		names += ", " + m.name
	}
	fmt.Printf("%s: %s = %d tokens\n", title, names[2:], sum(kept))
}

func main() {
	budget := 90 - 20 // the window minus the room for the answer
	fmt.Printf("chat %d tokens, budget %d\n", sum(chat), budget)
	show("blind cut", cutFront(budget))
	show("keep rules", keepNewest(budget, 1))
	show("keep rules and fact", keepNewest(budget, 2))
}
```

```js
const WINDOW = 90, RESERVED = 20;
const CHAT = [['rules', 12], ['Q1 use Hindi', 6], ['A1', 14], ['Q2', 10], ['A2', 25],
  ['Q3', 8], ['A3', 22], ['Q4', 9]];

// Blind cut: keeps the last tokens, whatever they are.
function cutFront(chat, left) {
  const kept = [];
  for (const [name, tokens] of chat.toReversed()) {
    if (left <= 0) break;
    kept.unshift(tokens <= left ? [name, tokens] : [name + ' (part)', left]);
    left -= tokens;
  }
  return kept;
}

const sum = chat => chat.reduce((total, [, tokens]) => total + tokens, 0);

// The pinned messages always stay. The rest is filled from the newest backwards.
function keepNewest(chat, budget, pinned) {
  const keep = new Set(pinned);
  let left = budget - sum(pinned.map(i => chat[i]));
  for (let i = chat.length - 1; i >= 0; i--) {
    if (keep.has(i)) continue;
    if (chat[i][1] > left) break; // a gap in the middle would confuse the model
    keep.add(i);
    left -= chat[i][1];
  }
  return chat.filter((_, i) => keep.has(i));
}

const show = (title, kept) =>
  console.log(`${title}: ${kept.map(m => m[0]).join(', ')} = ${sum(kept)} tokens`);

const budget = WINDOW - RESERVED;
console.log(`chat ${sum(CHAT)} tokens, budget ${budget}`);
show('blind cut', cutFront(CHAT, budget));
show('keep rules', keepNewest(CHAT, budget, [0]));
show('keep rules and fact', keepNewest(CHAT, budget, [0, 1]));
```

```output
chat 106 tokens, budget 70
blind cut: Q2 (part), A2, Q3, A3, Q4 = 70 tokens
keep rules: rules, Q3, A3, Q4 = 51 tokens
keep rules and fact: rules, Q1 use Hindi, Q3, A3, Q4 = 57 tokens
```

The blind cut uses the budget completely and still gives the worst result: the rules are gone. The second strategy keeps the rules but forgets the wish for Hindi. The third treats this wish as a fact and not as history. In a real system you store such facts in a database and add them to the rules.

**What differs between the languages.** Never use the length of the string as the number of tokens. Go and C++ count bytes, Java and JavaScript count UTF-16 units, and Python counts code points. The Hindi word नमस्ते has length 18 in Go and 6 in Python, and neither is the number of tokens.

## What goes wrong
- **No room for the answer.** The input fills the window almost completely, and the answer ends in the middle of a sentence or of a JSON object. Reserve the output first, and check the stop reason of each response.
- **The rules disappear.** A tool cuts from the front, and the front is where the rules stand. Do the trimming in your own code and test it with a very long chat. Drop a tool call together with its result, because some APIs reject half a pair.
- **A small default.** Ollama starts with 4,096 tokens on a graphics card with less than 24 GiB, even if the model could do 128,000. Set `num_ctx` or `OLLAMA_CONTEXT_LENGTH` on purpose.
- **Tool results fill the window.** An agent reads a log file of 60,000 tokens, and it stays in the history for all later steps. Return only the needed lines, and remove old results.
- **"Our window is large, so we send everything."** You pay for every token in every request, wait longer for the first word, and often get worse answers.

| Choose | When |
|---|---|
| Drop old turns | Short, independent questions |
| Summarise old turns | Long chats. Details can get lost |
| Store facts outside | Language, names, decisions that must not get lost |
| Search and send parts, see [[rag]] | More documents than fit, or many requests |

## One level deeper
**Fits is not the same as is used.** The study "Lost in the Middle" (2023) moved the needed document to different places in a long input. Models often did best when it stood at the start or at the end, and worse in the middle. Newer models do better, but quality can still fall with length. Test your own task at the real length, and put the most important text near the start or the end.

**The limit in the model card is a choice.** Many models describe a position by rotating vectors (see [[positional-encoding]]). By stretching these rotations and training a little more on long texts, makers extend a model from, for example, 8,000 to 128,000 tokens. That it *accepts* the length does not mean that it is equally good there.

**Memory often limits first.** Take a model with 32 layers, 8 key and value heads of size 128, and 16-bit numbers. One token needs 2 × 32 × 8 × 128 × 2 bytes = 128 KiB. A chat with 8,192 tokens needs 1 GiB, and one with 131,072 tokens needs 16 GiB. So servers often allow less than the model could do.

**Providers differ, also by version.** The Claude API returns status 400 if the input alone is too long. If only input plus `max_tokens` is too large, models from generation 4.5 on accept the request and may stop with `model_context_window_exceeded`. Older ones reject it. Handle both cases.

The very good answer treats the window as a budget: each part has an owner, a limit, and a rule for what happens when it grows.

## Check yourself
? What counts towards the context window?
! Everything in the request: rules, tool definitions, history, documents, images, the question. The output of the model counts too, including its thinking tokens.

? Why does a chat become more expensive with each message, even if the messages stay short?
! The model keeps nothing between requests. The application sends the complete history each time, so the input grows with each turn, and the sum over all turns grows with the square.

? After an hour, a chatbot suddenly answers in English, although the user asked for Hindi at the start. No error is logged. What happened?
! The history passed the limit, and the oldest messages were cut silently, with the wish for Hindi among them. Store such choices outside the history, add them to every request, and log how many tokens were removed.

? A model has a window of 1,000,000 tokens. Do you still need a search step?
! Often yes. Sending everything costs money and time in every request, the quality can fall with the length, and the collection may be larger than the window. For a few documents, sending all of them is simpler and can be right.

? The JSON answers of your service are sometimes cut off. Only long inputs are affected. What do you check?
! The stop reason, and the sum of input and maximum output. The input probably leaves too little room. Reserve the output before you add documents, and treat a cut answer as a failure instead of parsing it.
