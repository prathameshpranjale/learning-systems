short: Actors and channels let tasks work together by sending messages in place of sharing variables. Each piece of data has one owner, so it needs no lock around it.
lessons: concurrency/14, concurrency/8
---
## In plain words
In a bank vault without rules, ten people reach into the same box and need a guard with a key. In another bank only one clerk may touch the box. You put a note into the clerk's tray: "take out 50". The clerk works through the notes one by one and sends an answer. Nobody needs a key, because nobody else touches the box.

An **actor** is this clerk: a task with private data and a tray for messages, the **mailbox**. A **channel** is a tray without a fixed owner: a queue through which tasks hand over values. In both designs, tasks do not share data. They send it.

## Why it exists
With shared memory, every line that touches the data must take the right [[mutex]]. One forgotten line is a [[race-condition]], and the compiler usually says nothing. Two locks in a different order are a [[deadlock]].

Messages change the question. The data has **one owner**. Other tasks cannot reach it, so they cannot damage it. The order of changes is simply the order in the mailbox.

Two traditions use this idea:

| | Actor model | CSP (communicating sequential processes) |
|---|---|---|
| You send to | An actor, by its address | A channel. You do not know who reads |
| The queue | Belongs to the actor | Stands alone; several may send and receive |
| Usual sending | Continues at once | May wait for the receiver |
| Known from | Erlang, Elixir, Akka | Go, Kotlin, Clojure |

## How it works
### An actor
```graph
node Seller 1 0 0 user
node Seller 2 0 1 user
node Mailbox 1 0.5 queue
node Hall actor 2 0.5
node Free seats 3 0.5 store
Seller 1 -> Mailbox: book
Seller 2 -> Mailbox: book
Mailbox -> Hall actor: one at a time
Hall actor -> Free seats: only owner
```

1. A sender puts a message into the mailbox. If it wants an answer, the message contains a place for the reply.
2. The actor takes the oldest message.
3. It changes its private data, sends messages to others or creates new actors.
4. Only after this step is complete does it take the next message.

Because of step 4, "check, then change" is safe inside one message. No other code can run between the two.

### A channel
A channel is a [[producer-consumer]] queue as part of the language. Its size decides how strongly the two sides are coupled.

- **Unbuffered (size 0):** the sender waits until a receiver takes the value. Both know that the hand-over has happened.
- **Buffered (size n):** the sender continues until n values are waiting. Then it must wait, which gives [[backpressure]].
- **Closed:** the sender says "no more values". Receivers get the rest and then notice the end.

With `select`, a task waits for several channels at once and takes one that is ready, for example an answer or a timeout. If several are ready, Go picks one at random.

## Worked example
Three steps handle images: read, resize, save. They run as three tasks with channels between them. Per image, reading takes 2 ms, resizing 10 ms and saving 3 ms.

**One task for everything:** `2 + 10 + 3 = 15 ms` per image. 1,000 images need 15 seconds.

**Three tasks in a pipeline:** all three work at the same time on different images. The slowest step sets the speed: one image every 10 ms. 1,000 images need about 10 seconds. The reader is faster and waits when its channel is full.

**Several workers for the slow step:** five resize tasks read from the same channel. On a machine with enough cores, resizing now gives one image every `10 / 5 = 2 ms`. The slowest step is saving with 3 ms, so 1,000 images need about 3 seconds. More resize workers would change nothing.

Your code has no lock. An image belongs to exactly one task at a time, and sending it means giving it away.

## In code
A cinema hall has 50 seats. Four sellers run at the same time, and each tries to book 20 seats. The hall is an actor: only its task knows the next free seat. The sum of all seat numbers proves that no seat was sold twice: `1 + 2 + ... + 50 = 1275`.

```python
import queue, threading

def hall(mailbox, seats):                  # only this thread ever sees next_seat
    next_seat = 1
    while (reply := mailbox.get()) is not None:
        if next_seat <= seats:             # check, then change: safe without a lock
            reply.put(next_seat)
            next_seat += 1
        else:
            reply.put(0)                   # sold out

def seller(mailbox, results):
    for _ in range(20):
        reply = queue.Queue(maxsize=1)     # the place for the answer
        mailbox.put(reply)
        results.put(reply.get())

mailbox, results = queue.Queue(maxsize=10), queue.Queue()
actor = threading.Thread(target=hall, args=(mailbox, 50))
sellers = [threading.Thread(target=seller, args=(mailbox, results)) for _ in range(4)]
for t in [actor, *sellers]:
    t.start()
for t in sellers:
    t.join()
mailbox.put(None)                          # a message that means: stop
actor.join()

got = [results.get() for _ in range(80)]
print(f"sold {sum(s > 0 for s in got)}, refused {got.count(0)}")
print("sum of seat numbers", sum(got))
```

```java
import java.util.*;
import java.util.concurrent.*;

public class Main {
    static class Hall implements Runnable {
        private static final CompletableFuture<Integer> STOP = new CompletableFuture<>();
        private final BlockingQueue<CompletableFuture<Integer>> mailbox =
            new ArrayBlockingQueue<>(10);
        private final int seats;
        private int nextSeat = 1;                      // only the actor's thread uses it

        Hall(int seats) { this.seats = seats; }

        int book() throws Exception {                  // runs in the thread of the seller
            var reply = new CompletableFuture<Integer>();   // the place for the answer
            mailbox.put(reply);
            return reply.get();
        }
        void stop() throws InterruptedException { mailbox.put(STOP); }

        @Override public void run() {
            try {
                for (var reply = mailbox.take(); reply != STOP; reply = mailbox.take())
                    reply.complete(nextSeat <= seats ? nextSeat++ : 0); // no lock needed
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
    }

    public static void main(String[] args) throws Exception {
        var hall = new Hall(50);
        Thread actor = Thread.startVirtualThread(hall);
        var got = new ArrayList<Integer>();
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            Callable<List<Integer>> seller = () -> {
                var mine = new ArrayList<Integer>();
                for (int i = 0; i < 20; i++) mine.add(hall.book());
                return mine;
            };
            for (var f : pool.invokeAll(Collections.nCopies(4, seller))) got.addAll(f.get());
        }
        hall.stop();
        actor.join();
        int refused = Collections.frequency(got, 0);
        System.out.println("sold " + (got.size() - refused) + ", refused " + refused);
        System.out.println("sum of seat numbers " + got.stream().mapToInt(s -> s).sum());
    }
}
```

```cpp
#include <condition_variable>
#include <future>
#include <iostream>
#include <mutex>
#include <optional>
#include <queue>
#include <thread>
#include <vector>

template <class T> class Channel {              // the only place with a lock
    std::mutex m;
    std::condition_variable changed;
    std::queue<T> items;
public:
    void send(T item) {
        { std::lock_guard g(m); items.push(std::move(item)); }
        changed.notify_one();
    }
    T receive() {
        std::unique_lock g(m);
        changed.wait(g, [&] { return !items.empty(); });
        T item = std::move(items.front());
        items.pop();
        return item;
    }
};

int main() {
    // Each message is a place for the answer. An empty message means: stop.
    Channel<std::optional<std::promise<int>>> mailbox;
    std::jthread actor([&mailbox] {
        int next_seat = 1;                      // only this thread sees it
        while (auto reply = mailbox.receive())
            reply->set_value(next_seat <= 50 ? next_seat++ : 0);
    });
    std::vector<std::future<std::vector<int>>> sellers;
    for (int s = 0; s < 4; s++)
        sellers.push_back(std::async(std::launch::async, [&mailbox] {
            std::vector<int> mine;
            for (int i = 0; i < 20; i++) {
                std::promise<int> reply;
                auto answer = reply.get_future();
                mailbox.send(std::move(reply)); // give the message away
                mine.push_back(answer.get());
            }
            return mine;
        }));
    int sold = 0, refused = 0, sum = 0;
    for (auto& s : sellers)
        for (int seat : s.get()) {
            (seat ? sold : refused)++;
            sum += seat;
        }
    mailbox.send(std::nullopt);
    std::cout << "sold " << sold << ", refused " << refused << "\n";
    std::cout << "sum of seat numbers " << sum << "\n";
}
```

```go
package main

import (
	"fmt"
	"sync"
)

// hall is the actor: only this goroutine sees nextSeat.
func hall(mailbox <-chan chan int, seats int) {
	nextSeat := 1
	for reply := range mailbox { // ends when the channel is closed
		if nextSeat <= seats { // check, then change: safe without a lock
			reply <- nextSeat
			nextSeat++
		} else {
			reply <- 0 // sold out
		}
	}
}

func main() {
	mailbox := make(chan chan int, 10) // each message is a channel for the answer
	results := make(chan int)
	go hall(mailbox, 50)

	var sellers sync.WaitGroup
	for s := 0; s < 4; s++ {
		sellers.Add(1)
		go func() {
			defer sellers.Done()
			for i := 0; i < 20; i++ {
				reply := make(chan int, 1)
				mailbox <- reply
				results <- <-reply
			}
		}()
	}
	go func() { // the one who knows that all senders are finished closes the channels
		sellers.Wait()
		close(mailbox)
		close(results)
	}()

	sold, refused, sum := 0, 0, 0
	for seat := range results {
		if seat > 0 {
			sold++
		} else {
			refused++
		}
		sum += seat
	}
	fmt.Printf("sold %d, refused %d\n", sold, refused)
	fmt.Println("sum of seat numbers", sum)
}
```

```js
const pause = () => new Promise(resolve => setImmediate(resolve));

class Hall {
  #nextSeat = 1;
  #seats;
  #last = Promise.resolve();            // the end of the mailbox

  constructor(seats) { this.#seats = seats; }

  book() {                              // puts a message behind all others
    const reply = this.#last.then(() => this.#handle());
    this.#last = reply.catch(() => {}); // one failed message must not stop the mailbox
    return reply;
  }
  async #handle() {                     // never runs twice at the same time
    if (this.#nextSeat > this.#seats) return 0;
    const seat = this.#nextSeat;
    await pause();                      // e.g. a database call: other code runs here
    this.#nextSeat = seat + 1;          // still correct, because the mailbox waits
    return seat;
  }
}

async function seller(hall) {
  const mine = [];
  for (let i = 0; i < 20; i++) mine.push(await hall.book());
  return mine;
}

async function main() {
  const hall = new Hall(50);
  const got = (await Promise.all([1, 2, 3, 4].map(() => seller(hall)))).flat();
  const refused = got.filter(seat => seat === 0).length;
  console.log(`sold ${got.length - refused}, refused ${refused}`);
  console.log('sum of seat numbers', got.reduce((a, b) => a + b));
}

main();
```

```output
sold 50, refused 30
sum of seat numbers 1275
```

**What differs between the languages.** Go has channels in the language. Python and Java have finished blocking queues, and C++ needs a small class around a queue and a condition variable. JavaScript has one thread, but the hall still needs a mailbox: without it, two bookings could read the same seat number before the `await` ends. The `catch` matters too: if one booking failed without it, all later ones would fail as well. The mailboxes of C++ and JavaScript have no limit here, to keep the code short.

## What goes wrong
- **Two actors wait for each other.** A asks B and waits for the reply. B asks A and waits too. Neither reads its mailbox any more. Do not wait inside an actor: send the question, return, and handle the answer as a later message.
- **The mailbox grows until memory is full.** Messages arrive faster than the actor works. Use a limit, and decide what happens when it is reached.
- **A leaked goroutine.** The receiver leaves after a timeout, and the sender waits at the channel forever. Give a reply channel one buffer place.
- **Closing from the wrong side.** In Go, sending to a closed channel is a panic. Only the sender side closes, and with several senders one coordinator does it after all have finished.
- **Sending a pointer and still using it.** The message contains the address of an object, and the sender changes the object later. This is shared memory again. Send a copy or do not touch it any more.

| Choose | When |
|---|---|
| Mutex | A short change of a counter or map |
| Actor | Complex state of one thing: a room, a document, a device |
| Channels | A pipeline, a group of workers, a signal to stop |

## One level deeper
**A Go channel is not free of locks.** Inside is a ring buffer, one lock, and two lists: goroutines that wait to send and to receive. If a receiver already waits, the sender copies the value directly to it and skips the buffer. For a plain counter, a mutex or an atomic operation is usually clearly faster than a channel.

**Erlang** builds whole systems from actors, which it calls processes. Each has its own small heap, 233 words at the start by default. Messages are copied, with exceptions such as large binaries. So one process can be cleaned up or can crash without touching the others. A **supervisor** watches its processes and starts a crashed one again with a clean state.

**Akka** has an unlimited mailbox by default. If you send faster than the actor works, you find out through an out-of-memory error.

**The subtle point: guarantees.** Messages from one sender to one actor stay in order. Between two senders there is no fixed order. And "sent" does not mean "done": in Erlang and Akka, each message arrives once or not at all. It is lost when the actor stops first or the network fails. If it matters, ask for a reply, set a [[timeout]], and make the message safe to repeat (see [[idempotency]]).

The pattern also works between machines. A Kafka partition with one consumer per group is an actor in large: one owner, one order. See [[event-log]].

## Check yourself
? Why does the data of an actor need no lock?
! Only the task of the actor can reach it, and it handles one message after another. Two changes can never overlap. The mailbox itself is synchronised, usually inside a library.

? A transfer takes money from account actor A and gives it to account actor B. What is difficult?
! Each actor protects only its own data. Between "A has paid" and "B has received", the system can fail. You need a protocol: a transfer actor that keeps the state, repeats messages safely, and pays back if B refuses. This is a small [[saga]].

? An actor handles 5,000 messages per second. The load grows to 8,000. What do you see, and what can you do?
! The mailbox grows by 3,000 per second, answers become slower and slower, and memory rises. More threads do not help, because one actor is one after another. Split the state over several actors by a key, do less per message, or refuse messages at a limit.
