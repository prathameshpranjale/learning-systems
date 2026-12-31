short: An agent is a language model that uses tools in a loop: it chooses a step, your program runs it, and the result goes back, until the task is done or a limit stops it.
lessons: ai-tools/3, ai-tools/12, ai-tools/21, ai-tools/17
---
## In plain words
You call a friend who repairs cars and describe a noise. The friend says: "Open the hood and tell me what you see." You look and report. The friend thinks and says: "Now touch the belt." This goes on until the friend knows the cause, or until you say that it is enough for today.

The friend is the model, and you are the program. An **agent** is a model that chooses the next step itself, in a loop, based on the results of the steps before. The program runs each step, adds the result to the conversation, and decides when to stop.

## Why it exists
One [[tool-calling|tool call]] answers one question: what is the weather in Pune? Many tasks do not have a known number of steps. "Find out why the build failed" may need one file or fifteen, and which file comes next depends on what the last one said.

Before agents, a developer wrote all paths in code: if the log contains X, open Y. That is a **workflow**. It is still the better choice when you know the steps. It is cheaper, faster and easier to test. It breaks when the number of possible paths is too large to write down.

An agent moves the decision "what next?" from your code into the model. That buys flexibility. The price is that cost, time and path are no longer known in advance.

## How it works
```graph
node Task 0 0 user
node Model 1 0
node Program 2 0
node Tools 3 0 store
node Answer 1 1 user
Task -> Model
Model -> Program: call
Program -> Tools: run
Tools -> Program: result
Program -> Model: history
Model -> Answer: no call
```

1. The program sends the task and the tool definitions to the model.
2. If the reply contains a call, the program checks it and runs the tool.
3. It adds the call **and** the result to the history.
4. It sends the whole history again. The model has no memory of its own between requests.
5. If the reply contains no call, this is the answer, and the loop ends.
6. Before each round, the program checks its limits.

The pattern that made this popular is called **ReAct**, from "reason" and "act" (a paper from 2022). The model writes a short thought, then an action, then reads the observation. Models today are trained for this, but the loop is the same.

### Who decides what
| Decision | Who |
|---|---|
| Which tool, which arguments | The model |
| Is this call allowed? | The program |
| Is it finished? | The model proposes, the program can check |
| Is it too long or too expensive? | The program |

A common mistake in agent code is to leave a decision from the lower rows to the model.

## Worked example
Each request repeats everything before it. The first request has 3,000 tokens: rules, tools and the task. Each step adds 1,500 tokens.

| Request | Tokens sent | Sum so far |
|---|---|---|
| 1 | 3,000 | 3,000 |
| 2 | 4,500 | 7,500 |
| 4 | 7,500 | 21,000 |
| 8 | 13,500 | 66,000 |
| 16 | 25,500 | 228,000 |

From 8 to 16 requests, the work doubles, and the input grows 3.5 times. The sum grows with the **square** of the number of steps. This is why long runs need [[prompt-caching]] and a short history.

Errors grow too. If each step is right 97% of the time and nothing corrects a mistake, 12 steps in a row are right 0.97^12 = 69% of the time. An agent can do better than this number, because it sees error messages and can try another way. It does so only if the errors are readable.

## In code
A simulation with three fake models, so that the loop itself is easy to see. One solves the task, one repeats a failing call, and one never finishes. The program allows four requests to the model.

```python
def run_tool(tool, arg):
    if tool == "read_log":
        return "config.yml not found" if arg == "812" else "build ok"
    if tool == "list_files":
        return "main.py config.yaml"
    return "error: no such file"

def careful(history):
    last = history[-1]
    if last == "task": return "read_log", "812"
    if "not found" in last: return "list_files", "app"
    return "answer", "rename config.yaml to config.yml"

def stubborn(history):
    return ("read_log", "812") if history[-1] == "task" else ("read_file", "config.yml")

def wanderer(history):                       # looks at older and older builds
    return "read_log", str(811 - len(history) // 2)

def agent(name, model, max_steps=4):
    history, failed, sent = ["task"], set(), 0
    for step in range(1, max_steps + 1):
        sent += len(history)                 # the whole history goes out each time
        tool, arg = model(history)
        call = f"{tool}({arg})"
        if tool == "answer":
            return print(f"{name}: done after {step} requests, {sent} messages sent: {arg}")
        if call in failed:                   # same call, same error: no progress
            return print(f"{name}: stopped, {call} failed before, {sent} messages sent")
        result = run_tool(tool, arg)
        if result.startswith("error"):
            failed.add(call)
        print(f"  {call} -> {result}")
        history += [call, result]
    print(f"{name}: stopped, step limit, {sent} messages sent")

agent("careful", careful)
agent("stubborn", stubborn)
agent("wanderer", wanderer)
```

```java
import java.util.*;
import java.util.function.Function;

public class Main {
    record Call(String tool, String arg) {
        @Override public String toString() { return tool + "(" + arg + ")"; }
    }

    static String runTool(Call c) {
        return switch (c.tool()) {
            case "read_log" -> c.arg().equals("812") ? "config.yml not found" : "build ok";
            case "list_files" -> "main.py config.yaml";
            default -> "error: no such file";
        };
    }

    static Call careful(List<String> history) {
        String last = history.getLast();
        if (last.equals("task")) return new Call("read_log", "812");
        if (last.contains("not found")) return new Call("list_files", "app");
        return new Call("answer", "rename config.yaml to config.yml");
    }

    static String agent(Function<List<String>, Call> model, int maxSteps) {
        var history = new ArrayList<>(List.of("task"));
        var failed = new HashSet<Call>();
        int sent = 0;
        for (int step = 1; step <= maxSteps; step++) {
            sent += history.size();                  // the whole history goes out each time
            Call call = model.apply(history);
            if (call.tool().equals("answer"))
                return "done after " + step + " requests, " + sent
                    + " messages sent: " + call.arg();
            if (failed.contains(call))               // same call, same error: no progress
                return "stopped, " + call + " failed before, " + sent + " messages sent";
            String result = runTool(call);
            if (result.startsWith("error")) failed.add(call);
            System.out.println("  " + call + " -> " + result);
            history.addAll(List.of(call.toString(), result));
        }
        return "stopped, step limit, " + sent + " messages sent";
    }

    public static void main(String[] args) {
        System.out.println("careful: " + agent(Main::careful, 4));
        System.out.println("stubborn: " + agent(h -> h.getLast().equals("task")
            ? new Call("read_log", "812") : new Call("read_file", "config.yml"), 4));
        System.out.println("wanderer: " + agent(          // looks at older and older builds
            h -> new Call("read_log", String.valueOf(811 - h.size() / 2)), 4));
    }
}
```

```cpp
#include <functional>
#include <iostream>
#include <set>
#include <string>
#include <vector>
using std::string;
using History = std::vector<string>;
struct Call { string tool, arg; };
using Model = std::function<Call(const History&)>;

string run_tool(const Call& c) {
    if (c.tool == "read_log") return c.arg == "812" ? "config.yml not found" : "build ok";
    if (c.tool == "list_files") return "main.py config.yaml";
    return "error: no such file";
}
Call careful(const History& h) {
    if (h.back() == "task") return {"read_log", "812"};
    if (h.back().find("not found") != string::npos) return {"list_files", "app"};
    return {"answer", "rename config.yaml to config.yml"};
}
Call stubborn(const History& h) {
    if (h.back() == "task") return {"read_log", "812"};
    return {"read_file", "config.yml"};
}
Call wanderer(const History& h) {                 // looks at older and older builds
    return {"read_log", std::to_string(811 - h.size() / 2)};
}

string agent(const Model& model, int max_steps = 4) {
    History history{"task"};
    std::set<string> failed;
    size_t sent = 0;
    for (int step = 1; step <= max_steps; ++step) {
        sent += history.size();                   // the whole history goes out each time
        const Call c = model(history);
        const string call = c.tool + "(" + c.arg + ")", total = std::to_string(sent);
        if (c.tool == "answer")
            return "done after " + std::to_string(step) + " requests, " + total
                 + " messages sent: " + c.arg;
        if (failed.count(call))                   // same call, same error: no progress
            return "stopped, " + call + " failed before, " + total + " messages sent";
        const string result = run_tool(c);
        if (result.starts_with("error")) failed.insert(call);
        std::cout << "  " << call << " -> " << result << "\n";
        history.insert(history.end(), {call, result});
    }
    return "stopped, step limit, " + std::to_string(sent) + " messages sent";
}

int main() {
    std::cout << "careful: " + agent(careful) + "\n";
    std::cout << "stubborn: " + agent(stubborn) + "\n";
    std::cout << "wanderer: " + agent(wanderer) + "\n";
}
```

```go
package main

import (
	"fmt"
	"strings"
)

type Call struct{ tool, arg string }
type Model func(history []string) Call
func runTool(c Call) string {
	switch {
	case c.tool == "read_log" && c.arg == "812":
		return "config.yml not found"
	case c.tool == "read_log":
		return "build ok"
	case c.tool == "list_files":
		return "main.py config.yaml"
	}
	return "error: no such file"
}

func rules(next map[string]Call) Model { // chooses from the last result
	return func(h []string) Call { return next[h[len(h)-1]] }
}

func agent(model Model, maxSteps int) string {
	history, failed, sent := []string{"task"}, map[Call]bool{}, 0
	for step := 1; step <= maxSteps; step++ {
		sent += len(history) // the whole history goes out each time
		c := model(history)
		call := fmt.Sprintf("%s(%s)", c.tool, c.arg)
		if c.tool == "answer" {
			return fmt.Sprintf("done after %d requests, %d messages sent: %s", step, sent, c.arg)
		}
		if failed[c] { // same call, same error: no progress
			return fmt.Sprintf("stopped, %s failed before, %d messages sent", call, sent)
		}
		result := runTool(c)
		failed[c] = strings.HasPrefix(result, "error")
		fmt.Printf("  %s -> %s\n", call, result)
		history = append(history, call, result)
	}
	return fmt.Sprintf("stopped, step limit, %d messages sent", sent)
}
func main() {
	log, again := Call{"read_log", "812"}, Call{"read_file", "config.yml"}
	fmt.Println("careful:", agent(rules(map[string]Call{
		"task": log, "config.yml not found": {"list_files", "app"},
		"main.py config.yaml": {"answer", "rename config.yaml to config.yml"}}), 4))
	fmt.Println("stubborn:", agent(rules(map[string]Call{
		"task": log, "config.yml not found": again, "error: no such file": again}), 4))
	fmt.Println("wanderer:", agent(func(h []string) Call { // looks at older and older builds
		return Call{"read_log", fmt.Sprint(811 - len(h)/2)}
	}, 4))
}
```

```js
function runTool(tool, arg) {
  if (tool === 'read_log') return arg === '812' ? 'config.yml not found' : 'build ok';
  if (tool === 'list_files') return 'main.py config.yaml';
  return 'error: no such file';
}

const models = {
  careful(history) {
    const last = history.at(-1);
    if (last === 'task') return ['read_log', '812'];
    if (last.includes('not found')) return ['list_files', 'app'];
    return ['answer', 'rename config.yaml to config.yml'];
  },
  stubborn: h => h.at(-1) === 'task' ? ['read_log', '812'] : ['read_file', 'config.yml'],
  // looks at older and older builds
  wanderer: h => ['read_log', String(811 - Math.floor(h.length / 2))],
};

function agent(model, maxSteps = 4) {
  const history = ['task'], failed = new Set();
  let sent = 0;
  for (let step = 1; step <= maxSteps; step++) {
    sent += history.length; // the whole history goes out each time
    const [tool, arg] = model(history), call = `${tool}(${arg})`;
    if (tool === 'answer') return `done after ${step} requests, ${sent} messages sent: ${arg}`;
    // same call, same error: no progress
    if (failed.has(call)) return `stopped, ${call} failed before, ${sent} messages sent`;
    const result = runTool(tool, arg);
    if (result.startsWith('error')) failed.add(call);
    console.log(`  ${call} -> ${result}`);
    history.push(call, result);
  }
  return `stopped, step limit, ${sent} messages sent`;
}

for (const [name, model] of Object.entries(models)) console.log(`${name}: ${agent(model)}`);
```

```output
  read_log(812) -> config.yml not found
  list_files(app) -> main.py config.yaml
careful: done after 3 requests, 9 messages sent: rename config.yaml to config.yml
  read_log(812) -> config.yml not found
  read_file(config.yml) -> error: no such file
stubborn: stopped, read_file(config.yml) failed before, 9 messages sent
  read_log(811) -> build ok
  read_log(810) -> build ok
  read_log(809) -> build ok
  read_log(808) -> build ok
wanderer: stopped, step limit, 16 messages sent
```

The wanderer never makes an error. Only a hard limit stops it.

**What differs between the languages.** The guard needs a call that can be compared by value. A Java record and a Go struct with string fields work as keys directly. In JavaScript two arrays with the same content are different keys in a `Set`, so the program builds a string first. In a real agent, independent tool calls also run at the same time, and [[async-await]] is the natural tool for that.

## What goes wrong
- **No limit.** `while true` with a model inside can spend a lot of money in one night. Limit steps, time and cost, and check before each request.
- **A false success.** The tool failed, and the model writes "done". Let code check the state: does the file exist, do the tests pass?
- **An action happens twice.** A timeout leaves the result unknown, and the agent tries again. Tools that change something need [[idempotency]].
- **The history is full of old results.** The model misses the important line. Shorten large results, and keep the [[context-window]] for what matters now.
- **Foreign text gives orders.** A web page that the agent reads can contain instructions. See [[prompt-injection]].

| Choose | When |
|---|---|
| One request | The text already contains all the facts |
| Workflow | You can draw the steps before you start |
| Agent | The path depends on what is found, and a result can be checked |

## One level deeper
**State belongs outside the process.** A run can take 20 minutes, and servers restart. LangGraph can write a checkpoint of the state after each step, if you give it a store for this (a checkpointer). Temporal records each finished step in a history and replays it. Both leave one gap: a step that acted but was not yet recorded runs again. The usual guarantee is "at least once".

**Subagents protect the context.** A main agent gives a small task to a second loop with an empty history. That one reads 30 files and returns ten lines. The main history grows by ten lines. The price is more tokens in total and a risk of lost details.

**Test the path, not only the answer.** Store each request, call and result as a trace, as in [[distributed-tracing]]. Then measure three things: was the task solved, how many steps did it take, and did a forbidden action happen? Run each test several times, because the same agent can take another path tomorrow.

The point that separates a very good answer: the loop is about 30 lines. The engineering is in everything around it: limits, permissions, readable errors, saved state, and a check of the result that does not ask the model.

## Check yourself
? What is the difference between a workflow and an agent?
! In a workflow, your code fixes the steps. In an agent, the model chooses the next step from the last result. The program still controls permissions and limits.

? Why does a run with twice as many steps cost much more than twice as much?
! Each request sends the whole history again. The sum of all requests grows with about the square of the number of steps.

? An agent calls the same tool with the same wrong argument until the step limit. What do you change?
! First the error text: it should say what is wrong and what to do next. Then the loop: detect a repeated failing call and stop, or tell the model to choose another way.

? The agent reports "all tests pass", but the build is red. How do you prevent this?
! Do not take the claim as proof. When the model says that it has finished, the program runs the tests itself. If they fail, it returns the output to the model as a new result, or ends the run as failed.
