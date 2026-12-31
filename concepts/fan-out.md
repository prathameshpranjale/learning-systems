short: Fan-out means that one event leads to many deliveries. A feed can do this work when somebody posts (on write) or when somebody opens the app (on read). The choice decides which side is slow.
lessons: case-studies/2, caching/18, case-studies/4, system-design/7
---
## In plain words
A teacher has news for 30 parents. She can put a letter into each of 30 letterboxes. That is a lot of work once, but each parent only opens one box. Or she can pin the letter to a board at the school. That is one action for her, but each parent with children in five schools must now visit five boards.

**Fan-out** is the step from one event to many receivers. With **fan-out on write** (push), the system copies the event to every receiver when it happens. With **fan-out on read** (pull), it stores the event once, and each reader collects what they need later.

## Why it exists
Think of the start page of a social app. A user follows 200 people and wants their newest posts in one list. The direct way is one query over all posts:

```sql
SELECT p.id FROM posts p JOIN follows f ON p.author_id = f.followee_id
WHERE f.follower_id = 42 ORDER BY p.id DESC LIMIT 20;
```

This works for a small site. But the 200 authors lie in 200 different parts of the index, and the database must merge them. The same work repeats each time any user opens the app, even when nothing is new.

Most feeds are read much more often than they are written. So the idea is to do the merge once, at the time of the post, and to keep the finished list. That is a form of [[denormalization]]: more copies and more writes, for cheap reads.

The idea has its own weak point. The number of copies is the number of followers, and followers are very unequal. Most accounts have a few hundred. A few have many millions.

## How it works
### Push: the work happens at the post
1. The post service saves the post once. This row is the source of truth.
2. It puts a small message, "author 7, post 981", into a [[message-queue]]. The author gets the answer now and does not wait for the copies.
3. Workers read the message and load the list of followers in pages, for example 1,000 at a time.
4. For each follower, a worker adds the post ID to that follower's list, and cuts the list to a fixed length, such as 500.

```graph
node Author 0 0 user
node Post service 1 0
node Posts 2 0 store
node Queue 1 1 queue
node Worker 2 1
node Feed lists 3 1 store
node Feed service 3 2
node Reader 2 2 user
Author -> Post service: post
Post service -> Posts: save once
Post service --> Queue: post ID
Queue --> Worker
Worker -> Feed lists: one per follower
Feed service -> Feed lists: read one list
Reader -> Feed service: open
```

The lists hold only IDs. The text of the posts comes from a normal [[cache-aside]] cache. An edit then changes one row, not a million copies.

### Pull: the work happens at the read
Each author has one list of their own posts. The reader's request gets the newest entries of every followed author and merges the sorted lists. It keeps the first 20.

### Hybrid: choose per author
Authors below a follower limit are pushed. Authors above it are pulled. A read takes the ready list, adds the lists of the few large accounts that this user follows, and merges them by ID. The merge is easy because the IDs rise with time, see [[id-generation]].

## Worked example
Assume 10 million users a day. Each opens the feed 10 times and follows 200 authors. Together they write 2 million posts a day, and a post has 200 followers on average.

| Work per day | Push | Pull |
|---|---|---|
| Per post | 200 list inserts | 1 list insert |
| All posts | 400 million inserts | 2 million inserts |
| Per feed read | 1 list | 200 lists |
| All feed reads | 100 million lists | 20,000 million lists |
| List operations per second | about 5,800 | about 231,500 |

A day has 86,400 seconds, so (400 + 100) million / 86,400 = 5,787. Push needs about 40 times fewer operations.

Now one star with 20 million followers posts. If the workers manage 100,000 inserts per second, this one post takes 200 seconds. Everything behind it in the queue waits as well. And many of these followers do not open the app today, so their copies are wasted. With pull, the same post costs one insert.

The average speaks for push, and the extreme case speaks for pull. That is the reason for the hybrid.

## In code
A small simulation with four readers. `star` has four followers, and the others have two each. The same five posts run through all three methods. The follower limit alone decides which method you get.

```python
FOLLOWERS = {
    "ana": ["ben", "eva"],
    "leo": ["ben", "dan"],
    "star": ["ben", "dan", "eva", "fay"],
}
POSTS = [(1, "ana"), (2, "star"), (3, "leo"), (4, "ana"), (5, "star")]
KEEP = 4                                    # length of one feed

def run(name, limit, reader):
    own, feeds, writes = {}, {}, 0
    for post, author in POSTS:
        own.setdefault(author, []).append(post)        # always stored once
        if len(FOLLOWERS[author]) <= limit:            # small author: push
            for f in FOLLOWERS[author]:
                feeds[f] = (feeds.get(f, []) + [post])[-KEEP:]
                writes += 1
    lists = [feeds[reader]] if reader in feeds else []
    for author, followers in FOLLOWERS.items():        # large authors: pull
        if len(followers) > limit and reader in followers:
            lists.append(own[author])
    merged = sorted((p for l in lists for p in l), reverse=True)[:KEEP]
    print(f"{name}: {writes} feed writes, {len(lists)} lists read, feed", *merged)

run("push", 1000, "ben")
run("pull", 0, "ben")
run("hybrid", 3, "ben")
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    record Post(int id, String author) {}
    static final int KEEP = 4;                          // length of one feed
    static final Map<String, List<String>> FOLLOWERS = Map.of(
        "ana", List.of("ben", "eva"),
        "leo", List.of("ben", "dan"),
        "star", List.of("ben", "dan", "eva", "fay"));
    static final List<Post> POSTS = List.of(new Post(1, "ana"), new Post(2, "star"),
        new Post(3, "leo"), new Post(4, "ana"), new Post(5, "star"));

    static void run(String name, int limit, String reader) {
        var own = new HashMap<String, List<Integer>>();
        var feeds = new HashMap<String, List<Integer>>();
        int writes = 0;
        for (Post p : POSTS) {
            own.computeIfAbsent(p.author(), k -> new ArrayList<>()).add(p.id());  // stored once
            var followers = FOLLOWERS.get(p.author());
            if (followers.size() > limit) continue;     // large author: no push
            for (String f : followers) {
                var feed = feeds.computeIfAbsent(f, k -> new ArrayList<>());
                feed.add(p.id());
                if (feed.size() > KEEP) feed.removeFirst();
                writes++;
            }
        }
        var lists = new ArrayList<List<Integer>>();
        if (feeds.containsKey(reader)) lists.add(feeds.get(reader));
        FOLLOWERS.forEach((author, followers) -> {      // large authors: pull
            if (followers.size() > limit && followers.contains(reader)) lists.add(own.get(author));
        });
        String merged = lists.stream().flatMap(List::stream).sorted(Comparator.reverseOrder())
            .limit(KEEP).map(String::valueOf).collect(Collectors.joining(" "));
        System.out.println(name + ": " + writes + " feed writes, " + lists.size()
            + " lists read, feed " + merged);
    }

    public static void main(String[] args) {
        run("push", 1000, "ben");
        run("pull", 0, "ben");
        run("hybrid", 3, "ben");
    }
}
```

```cpp
#include <algorithm>
#include <functional>
#include <iostream>
#include <map>
#include <string>
#include <vector>

using Names = std::vector<std::string>;
const std::map<std::string, Names> FOLLOWERS = {
    {"ana", {"ben", "eva"}},
    {"leo", {"ben", "dan"}},
    {"star", {"ben", "dan", "eva", "fay"}},
};
const std::vector<std::pair<int, std::string>> POSTS = {
    {1, "ana"}, {2, "star"}, {3, "leo"}, {4, "ana"}, {5, "star"}};
constexpr size_t KEEP = 4;                             // length of one feed

void run(const std::string& name, size_t limit, const std::string& reader) {
    std::map<std::string, std::vector<int>> own, feeds;
    int writes = 0;
    for (const auto& [post, author] : POSTS) {
        own[author].push_back(post);                   // always stored once
        const Names& followers = FOLLOWERS.at(author);
        if (followers.size() > limit) continue;        // large author: no push
        for (const auto& f : followers) {
            auto& feed = feeds[f];
            feed.push_back(post);
            if (feed.size() > KEEP) feed.erase(feed.begin());
            writes++;
        }
    }
    std::vector<int> merged;
    int lists = 0;
    auto add = [&](const std::vector<int>& l) {
        merged.insert(merged.end(), l.begin(), l.end());
        lists++;
    };
    if (feeds.contains(reader)) add(feeds[reader]);
    for (const auto& [author, fs] : FOLLOWERS)         // large authors: pull
        if (fs.size() > limit && std::ranges::find(fs, reader) != fs.end()) add(own[author]);
    std::ranges::sort(merged, std::greater<>());
    if (merged.size() > KEEP) merged.resize(KEEP);
    std::cout << name << ": " << writes << " feed writes, " << lists << " lists read, feed";
    for (int p : merged) std::cout << " " << p;
    std::cout << "\n";
}

int main() {
    run("push", 1000, "ben");
    run("pull", 0, "ben");
    run("hybrid", 3, "ben");
}
```

```go
package main

import (
	"fmt"
	"slices"
)

type post struct {
	id     int
	author string
}

const keep = 4 // length of one feed

var followers = map[string][]string{
	"ana":  {"ben", "eva"},
	"leo":  {"ben", "dan"},
	"star": {"ben", "dan", "eva", "fay"},
}
var posts = []post{{1, "ana"}, {2, "star"}, {3, "leo"}, {4, "ana"}, {5, "star"}}

func run(name string, limit int, reader string) {
	own, feeds, writes := map[string][]int{}, map[string][]int{}, 0
	for _, p := range posts {
		own[p.author] = append(own[p.author], p.id) // always stored once
		if len(followers[p.author]) > limit {
			continue // large author: no push
		}
		for _, f := range followers[p.author] {
			feed := append(feeds[f], p.id)
			feeds[f] = feed[max(0, len(feed)-keep):]
			writes++
		}
	}
	merged, lists := slices.Clone(feeds[reader]), min(1, len(feeds[reader]))
	for author, fs := range followers { // large authors: pull
		if len(fs) > limit && slices.Contains(fs, reader) {
			merged = append(merged, own[author]...)
			lists++
		}
	}
	slices.SortFunc(merged, func(a, b int) int { return b - a })
	merged = merged[:min(keep, len(merged))]
	fmt.Printf("%s: %d feed writes, %d lists read, feed", name, writes, lists)
	for _, id := range merged {
		fmt.Print(" ", id)
	}
	fmt.Println()
}

func main() {
	run("push", 1000, "ben")
	run("pull", 0, "ben")
	run("hybrid", 3, "ben")
}
```

```js
const FOLLOWERS = {
  ana: ['ben', 'eva'],
  leo: ['ben', 'dan'],
  star: ['ben', 'dan', 'eva', 'fay'],
};
const POSTS = [[1, 'ana'], [2, 'star'], [3, 'leo'], [4, 'ana'], [5, 'star']];
const KEEP = 4;                                   // length of one feed

function run(name, limit, reader) {
  const own = {}, feeds = {};
  let writes = 0;
  for (const [post, author] of POSTS) {
    (own[author] ??= []).push(post);              // always stored once
    if (FOLLOWERS[author].length > limit) continue; // large author: no push
    for (const f of FOLLOWERS[author]) {
      feeds[f] = [...(feeds[f] ?? []), post].slice(-KEEP);
      writes++;
    }
  }
  const lists = feeds[reader] ? [feeds[reader]] : [];
  for (const [author, followers] of Object.entries(FOLLOWERS)) { // large authors: pull
    if (followers.length > limit && followers.includes(reader)) lists.push(own[author]);
  }
  const merged = lists.flat().sort((a, b) => b - a).slice(0, KEEP);
  console.log(`${name}: ${writes} feed writes, ${lists.length} lists read, feed`, ...merged);
}

run('push', 1000, 'ben');
run('pull', 0, 'ben');
run('hybrid', 3, 'ben');
```

```output
push: 14 feed writes, 1 lists read, feed 5 4 3 2
pull: 0 feed writes, 3 lists read, feed 5 4 3 2
hybrid: 6 feed writes, 2 lists read, feed 5 4 3 2
```

**What differs between the languages.** The feed is the same each time, and only the place of the work moves. In JavaScript, `sort()` without a function compares numbers as text, so 10 would come before 9. In Go, the order of a map changes from run to run, and Java promises no order for `Map.of` either. That is safe here only because the list is sorted after the merge.

## What goes wrong
- **One star blocks everybody.** A post with millions of copies fills the queue, and the posts of normal users arrive minutes late. Cut large jobs into batches, give them their own slower queue, and pull above a limit.
- **A worker crashes in the middle.** The queue delivers the message again, and some followers get the post twice. Make the insert [[idempotency|idempotent]]: a Redis sorted set keeps each ID only once.
- **The post is saved, but the message is lost.** Then no follower ever sees it. Write the message in the same transaction as the post, with an [[outbox]].
- **An author crosses the limit.** Old posts were pushed, and the reader now pulls them too. Remove double IDs in the merge.
- **Old copies stay after an unfollow, a block or a deletion.** Check these rules again at read time, when you load the posts.

| Choose | When |
|---|---|
| Push | Many reads, few receivers per event: normal accounts, chat groups, notifications |
| Pull | Very many receivers, or receivers who seldom look |
| Hybrid | Both kinds exist in one system, as in most social networks |

## One level deeper
**Twitter** is the best known example. In its talks from about 2012 and 2013, home timelines were Redis lists of at most about 800 entries, and the posts of very large accounts were merged in at read time. A user who had been away for long had no list in memory. It was built again from the database at the next visit. This is a good rule in general: a feed list is a cache, so you must be able to rebuild it.

**Pull moves the load to one place.** If ten million people follow a star, all of them now read the same list. The writes are gone, but you have a [[hot-key]]. The fix is simple, because the list is small and the same for everybody: keep copies in the memory of each feed server for a few seconds.

**The limit is not only a follower count.** The real cost of push is followers x posts per day, and its use is the number of followers who will read. So good systems also skip users who have been away for weeks. Two authors with 50,000 followers can deserve different treatment.

**The same word is used for requests.** A search page that asks 100 servers in parallel also has a fan-out of 100, on the read side. It is as slow as the slowest answer. If each server is slow in 1% of cases, 1 - 0.99^100 = 63% of the pages meet at least one slow server. See [[tail-latency]].

## Check yourself
? What is the difference between fan-out on write and fan-out on read?
! On write, the system copies an event to every receiver when it happens, so a read takes one ready list. On read, the event is stored once, and each reader collects and merges the lists of all sources.

? Why do the feed lists contain IDs and not the posts themselves?
! An ID has 8 bytes, so the many copies stay small. An edit or a deletion changes only the one stored post. The reader loads the content by ID in one batch.

? Each Sunday evening, posts of ordinary users reach their friends ten minutes late. The database is calm. What do you check?
! Look at the length and the age of the fan-out queue, and at the follower counts of the jobs in it. Probably a few very large accounts post at this time. Move large jobs to their own queue, and stop pushing for authors above a limit.

? You use pull for stars. What new problem appears, and how do you solve it?
! All followers now read the same few lists, so these keys become hot. Cache them in the memory of the feed servers for a few seconds. The lists are equal for all readers, so a small cache takes almost all of the load.
