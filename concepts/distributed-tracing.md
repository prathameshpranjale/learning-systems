short: Follow one request through many services. Every service records timed steps with the same trace ID, and a tool joins them into one tree that shows where the time went and where an error began.
lessons: microservices/17, microservices/4, system-design/24
---
## In plain words
A parcel travels through five depots. Each depot scans the same number on the label and writes down when the parcel came in and when it left. If it arrives late, the number shows that it lay in depot three for two days.

**Distributed tracing** does this for a request. The first service creates a number, the *trace ID*, and every service passes it on. Each service records its own timed steps, called *spans*. A storage system collects all spans with the same trace ID and draws them as one tree.

## Why it exists
In one program, a stack trace shows how you came to an error, and a profiler shows where the time goes. With ten services, each one sees only its own part. The gateway log says "2.1 seconds". Nine other logs contain thousands of lines from the same second. Which lines belong to this one slow request?

People first tried to match log lines by time. That fails with many requests per second, and with machines whose clocks differ. The next step was a request ID in every log line. It finds the right lines, but it does not show which call caused which other call, what ran in parallel, or how long each step took.

[[metrics-percentiles|Metrics]] do not help here either. They tell you *that* 1% of the requests are slow, not *why* this one was.

## How it works
A **span** is one timed step: a name, a start, an end, a few attributes such as the [[http-status|status code]], and three IDs. These are the trace ID, its own span ID, and the span ID of its parent. The first span has no parent and is called the *root*.

The IDs must cross the network. With HTTP they travel in a header of the [[http-request]] named `traceparent`, a W3C standard:

```fields
version 00:1, trace ID (32 hex digits):8, parent span ID (16):4, flags 01:1
```

In a real header this looks like `00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`. The next diagram is shorter: `T` stands for the trace ID, and 1, 2, 3 for span IDs.

```seq
Gateway -> Orders: traceparent 00-T-1-01
note: Orders creates span 2 with parent 1
Orders -> Payments: traceparent 00-T-2-01
note: Payments creates span 3 with parent 2
Payments --> Orders: 200
Orders --> Gateway: 200
```

1. A request arrives. If it has a valid `traceparent`, the service takes the trace ID from it, and the span ID in it becomes the parent. If not, it creates a new trace ID.
2. The service starts its span and remembers it as the *current context*.
3. For each outgoing call it writes a new `traceparent`: the same trace ID, but its **own** span ID.
4. At the end of a step, the span is finished and put into a queue in memory. A background task sends the spans in batches. The user's request does not wait for this.
5. The storage receives spans from all services, in any order, and builds the tree from the parent IDs.

Step 3 is called **context propagation**. Everything depends on it. Real libraries usually make one more span for each outgoing call, a *client span*, and send the ID of that one. "Bank call" in the example below is such a span. No service knows the whole tree. Each one knows only its parent.

## Worked example
A checkout took 900 ms. This is its trace:

```timeline
unit ms
Gateway: 0-900 POST /checkout
Orders: 20-880 create order
Stock: 40-140 reserve
Prices: 40-240 calculate
Payments: 260-860! charge
Bank call: 280-840! HTTP to the bank
```

The longest bar is the Gateway, but it only waits. Look at the **self time**: the duration of a span minus the time in which at least one of its children runs.

| Span | Duration | Covered by children | Self time |
|---|---|---|---|
| Gateway | 900 | 860 | 40 |
| Orders | 860 | 200 + 600 = 800 | 60 |
| Stock | 100 | 0 | 100 |
| Prices | 200 | 0 | 200 |
| Payments | 600 | 560 | 40 |
| Bank call | 560 | 0 | **560** |

Stock and Prices run in parallel from 40 to 240, so together they cover 200 ms and not 300.

What is worth improving? If Stock becomes twice as fast, the user gains nothing, because Orders waits for Prices anyway. Stock is not on the **critical path**, the chain of steps that decides the end. If Prices needs 100 ms less, the user gains 100 ms. The bank call is 560 of 900 ms, or 62%.

## In code
A simulation of four services in one process. The headers are a small map, the clock is a counter, and the IDs are counted so that the output is always the same. Real IDs are random. The header check is simplified too: it accepts only the flag 01, while a real service also continues a trace with the flag 00. In the second run, Orders forgets to pass the header on.

```python
import re

class Tracer:
    def __init__(self):
        self.now = self.traces = 0
        self.spans = []                          # what the storage receives

    def handle(self, service, headers, broken):
        name, own_ms, calls = service
        m = re.fullmatch(r"00-([0-9a-f]{32})-([0-9a-f]{16})-01", headers.get("traceparent", ""))
        if m:
            trace, parent = m.groups()           # continue the caller's trace
        else:
            self.traces += 1                     # no valid header: a new trace starts here
            trace, parent = f"{self.traces:032x}", "--"
        span = {"name": name, "trace": trace, "id": f"{len(self.spans) + 1:016x}",
                "parent": parent, "start": self.now}
        self.spans.append(span)
        self.now += own_ms
        for call in calls:                       # the same trace ID, but our own span ID
            out = {} if name == broken else {"traceparent": f"00-{trace}-{span['id']}-01"}
            self.handle(call, out, broken)
        span["ms"] = self.now - span["start"]

shop = ("gateway", 10, [("orders", 20, [("stock", 30, []), ("payments", 400, [])])])
for broken in ("nobody", "orders"):
    t = Tracer()
    t.handle(shop, {}, broken)
    print("header forgotten by:", broken)
    for s in t.spans:                            # the last two digits are enough here
        print(f"  trace {s['trace'][-2:]}, span {s['id'][-2:]}, parent {s['parent'][-2:]}:",
              s["name"], s["ms"], "ms")
```

```java
import java.util.*;
import java.util.regex.*;

public class Main {
    record Service(String name, int ownMs, List<Service> calls) {}
    static class Span { String name, trace, id, parent; int start, ms; }

    static String last2(String id) { return id.substring(id.length() - 2); }
    static final Pattern HEADER = Pattern.compile("00-([0-9a-f]{32})-([0-9a-f]{16})-01");

    static class Tracer {
        int now, traces;
        final List<Span> spans = new ArrayList<>();      // what the storage receives

        void handle(Service service, Map<String, String> headers, String broken) {
            var span = new Span();
            Matcher m = HEADER.matcher(headers.getOrDefault("traceparent", ""));
            boolean known = m.matches();                 // no valid header: a new trace starts here
            span.trace = known ? m.group(1) : "%032x".formatted(++traces);
            span.parent = known ? m.group(2) : "--";
            span.name = service.name();
            span.start = now;
            spans.add(span);
            span.id = "%016x".formatted(spans.size());
            now += service.ownMs();
            for (Service call : service.calls()) {       // the same trace ID, but our own span ID
                Map<String, String> out = service.name().equals(broken) ? Map.of()
                        : Map.of("traceparent", "00-" + span.trace + "-" + span.id + "-01");
                handle(call, out, broken);
            }
            span.ms = now - span.start;
        }
    }

    public static void main(String[] args) {
        var shop = new Service("gateway", 10, List.of(new Service("orders", 20, List.of(
                new Service("stock", 30, List.of()), new Service("payments", 400, List.of())))));
        for (String broken : List.of("nobody", "orders")) {
            var t = new Tracer();
            t.handle(shop, Map.of(), broken);
            System.out.println("header forgotten by: " + broken);
            for (Span s : t.spans)                       // the last two digits are enough here
                System.out.printf("  trace %s, span %s, parent %s: %s %d ms%n", last2(s.trace),
                        last2(s.id), last2(s.parent), s.name, s.ms);
        }
    }
}
```

```cpp
#include <format>
#include <iostream>
#include <map>
#include <regex>
#include <string>
#include <vector>

struct Service { std::string name; int own_ms; std::vector<Service> calls; };
struct Span { std::string name, trace, id, parent; int start, ms; };
using Headers = std::map<std::string, std::string>;

struct Tracer {
    int now = 0, traces = 0;
    std::vector<Span> spans;                         // what the storage receives

    void handle(const Service& service, Headers headers, const std::string& broken) {
        static const std::regex format("00-([0-9a-f]{32})-([0-9a-f]{16})-01");
        std::smatch m;
        std::string trace, parent = "--";
        if (std::regex_match(headers["traceparent"], m, format)) {
            trace = m[1];                            // continue the caller's trace
            parent = m[2];
        } else {
            trace = std::format("{:032x}", ++traces); // no valid header: a new trace
        }
        const size_t at = spans.size();              // an index stays valid when the vector grows
        const std::string id = std::format("{:016x}", at + 1);
        spans.push_back({service.name, trace, id, parent, now, 0});
        now += service.own_ms;
        for (const auto& call : service.calls) {     // the same trace ID, but our own span ID
            Headers out;
            if (service.name != broken) out["traceparent"] = "00-" + trace + "-" + id + "-01";
            handle(call, out, broken);
        }
        spans[at].ms = now - spans[at].start;
    }
};

std::string last2(const std::string& id) { return id.substr(id.size() - 2); }

int main() {
    const Service shop{"gateway", 10, {{"orders", 20, {{"stock", 30, {}}, {"payments", 400, {}}}}}};
    for (const std::string broken : {"nobody", "orders"}) {
        Tracer t;
        t.handle(shop, {}, broken);
        std::cout << "header forgotten by: " << broken << "\n";
        for (const auto& s : t.spans)                // the last two digits are enough here
            std::cout << "  trace " << last2(s.trace) << ", span " << last2(s.id) << ", parent "
                      << last2(s.parent) << ": " << s.name << " " << s.ms << " ms\n";
    }
}
```

```go
package main

import (
	"fmt"
	"regexp"
)

type Service struct {
	name  string
	ownMs int
	calls []Service
}
type Span struct {
	name, trace, id, parent string
	start, ms               int
}
type Tracer struct {
	now, traces int
	spans       []*Span // what the storage receives
}

var format = regexp.MustCompile(`^00-([0-9a-f]{32})-([0-9a-f]{16})-01$`)

func (t *Tracer) handle(s Service, headers map[string]string, broken string) {
	span := &Span{name: s.name, parent: "--", start: t.now}
	if m := format.FindStringSubmatch(headers["traceparent"]); m != nil {
		span.trace, span.parent = m[1], m[2] // continue the caller's trace
	} else {
		t.traces++ // no valid header: a new trace starts here
		span.trace = fmt.Sprintf("%032x", t.traces)
	}
	t.spans = append(t.spans, span)
	span.id = fmt.Sprintf("%016x", len(t.spans))
	t.now += s.ownMs
	for _, call := range s.calls { // the same trace ID, but our own span ID
		out := map[string]string{}
		if s.name != broken {
			out["traceparent"] = "00-" + span.trace + "-" + span.id + "-01"
		}
		t.handle(call, out, broken)
	}
	span.ms = t.now - span.start
}

func last2(id string) string { return id[len(id)-2:] }

func main() {
	shop := Service{"gateway", 10, []Service{{"orders", 20,
		[]Service{{"stock", 30, nil}, {"payments", 400, nil}}}}}
	for _, broken := range []string{"nobody", "orders"} {
		t := &Tracer{}
		t.handle(shop, nil, broken)
		fmt.Println("header forgotten by:", broken)
		for _, s := range t.spans { // the last two digits are enough here
			fmt.Printf("  trace %s, span %s, parent %s: %s %d ms\n",
				last2(s.trace), last2(s.id), last2(s.parent), s.name, s.ms)
		}
	}
}
```

```js
const hex = (n, width) => n.toString(16).padStart(width, '0');

class Tracer {
  now = 0;
  traces = 0;
  spans = [];                                    // what the storage receives

  handle({ name, ownMs, calls = [] }, headers, broken) {
    const m = /^00-([0-9a-f]{32})-([0-9a-f]{16})-01$/.exec(headers.traceparent ?? '');
    const trace = m ? m[1] : hex(++this.traces, 32);  // no valid header: a new trace starts here
    const span = { name, trace, parent: m ? m[2] : '--', id: hex(this.spans.length + 1, 16) };
    this.spans.push(span);
    const start = this.now;
    this.now += ownMs;
    for (const call of calls) {                  // the same trace ID, but our own span ID
      const out = name === broken ? {} : { traceparent: `00-${trace}-${span.id}-01` };
      this.handle(call, out, broken);
    }
    span.ms = this.now - start;
  }
}

const shop = { name: 'gateway', ownMs: 10, calls: [{ name: 'orders', ownMs: 20,
  calls: [{ name: 'stock', ownMs: 30 }, { name: 'payments', ownMs: 400 }] }] };
for (const broken of ['nobody', 'orders']) {
  const t = new Tracer();
  t.handle(shop, {}, broken);
  console.log('header forgotten by:', broken);
  for (const s of t.spans) {                     // the last two digits are enough here
    const [trace, span, parent] = [s.trace, s.id, s.parent].map(id => id.slice(-2));
    console.log(`  trace ${trace}, span ${span}, parent ${parent}: ${s.name} ${s.ms} ms`);
  }
}
```

```output
header forgotten by: nobody
  trace 01, span 01, parent --: gateway 460 ms
  trace 01, span 02, parent 01: orders 450 ms
  trace 01, span 03, parent 02: stock 30 ms
  trace 01, span 04, parent 02: payments 400 ms
header forgotten by: orders
  trace 01, span 01, parent --: gateway 460 ms
  trace 01, span 02, parent 01: orders 450 ms
  trace 02, span 03, parent --: stock 30 ms
  trace 03, span 04, parent --: payments 400 ms
```

In the second run, trace 01 shows Orders with 450 ms and no children. It looks slow by itself, although Payments used 400 of these milliseconds. Payments is still recorded, but alone in trace 03, where nobody looks.

**What differs between the languages.** The current context must follow the code without a parameter in every function. Java keeps it in a `ThreadLocal`, so it is lost when you hand work to another thread pool without wrapping the task. `thread_local` in C++ has the same weakness. Python uses `contextvars` and Node uses `AsyncLocalStorage`, and both follow an `await`. Go has no such hidden place: you pass `ctx` as the first argument, and a forgotten `ctx` cuts the trace.

## What goes wrong
- **The trace ends in the middle.** One old service, proxy or thread pool does not pass the context on. Test it with a known trace ID.
- **The queue breaks the trace.** HTTP libraries add the header by themselves, but a [[message-queue]] may not. Put the context into the message headers.
- **Too many spans.** Someone creates a span for each row in a loop. Make one span for the loop and write the number of rows as an attribute.
- **Secrets in attributes.** A full SQL text or URL can contain a token or an e-mail address. Remove such values before the data is stored.
- **The last spans are missing.** The process stops before the queue in memory is sent. Flush it during a [[graceful-shutdown]].

## One level deeper
**You seldom keep everything.** 1,000 requests per second with 12 spans of about 500 bytes are 6 MB per second, or about 518 GB per day. *Head sampling* decides at the root, for example 1%, and writes the decision into the last bit of `traceparent`, the sampled flag. The other services follow it, so a trace is complete or absent. *Tail sampling* waits for the whole trace and keeps slow and failed ones, but the program that collects the spans must hold them all in memory until then.

**OpenTelemetry**, the common standard, has these defaults. The sampler follows the parent and otherwise keeps 100%. The batch processor sends every 5 seconds, or earlier when 512 spans are ready. Its queue holds 2,048 spans, and when it is full, new spans are **dropped**. A gap in a trace can therefore mean overload and not a bug.

**Spans come from different clocks.** Durations are reliable, because one machine measures start and end. Comparing the start on two machines is not. A client span runs from 100 to 180 ms, and the server span inside it from 95 to 155 ms. The server cannot start before it was called. Its 60 ms are right, and the other 20 ms were spent on the network. If both directions take the same time, the server really ran from 110 to 170, so its clock is 15 ms behind. See [[clocks]].

**A trace shows waiting, not its reason.** A gap without a child span can be a lock, garbage collection, a wait for a connection, or simply code that has no span. For the reason you need logs with the trace ID, or a profiler.

## Check yourself
? What is the difference between a trace and a span?
! A span is one timed step in one service. A trace is the tree of all spans that have the same trace ID, so it describes one whole request.

? Which ID changes in `traceparent` from service to service, and which stays?
! The trace ID stays the same. The span ID changes: each service writes the ID of its own span, so that the next service knows its parent.

? A span of 800 ms has two children of 300 ms that run at the same time. How long is its self time?
! 500 ms. The children overlap completely, so they cover 300 ms and not 600.

? With 1% head sampling, support cannot find the trace of a failed payment. Why, and what do you change?
! The decision was made at the start, before anybody knew about the failure, so 99% of the failures are not stored. Keep payment requests at 100%, or use tail sampling and keep all traces with an error.
