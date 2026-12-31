short: A linked list keeps each item in its own node, and each node points to the next one. Adding or removing a node changes a few pointers and moves nothing, but finding item number i needs a walk.
lessons: dsa/6, cpu-memory/14, c-cpp/10, java/9
---
## In plain words
Think of a treasure hunt. Each note contains a message and the place of the next note. You can add a note in the middle: you only rewrite the note before it. But nobody can jump to the seventh note. You must follow the first six.

A **linked list** is a chain of **nodes**. A node is a small object with a value and a [[pointer]] to the next node. In a **doubly linked list**, each node also points to the one before it. The program keeps a pointer to the first node, the **head**, and often one to the last node, the **tail**.

## Why it exists
A [[dynamic-array]] keeps its items side by side. This makes reading by index fast. But removing an item in the middle leaves a hole, so all later items must move one place. With 100,000 items, a removal near the front moves almost 100,000 of them.

There is a second problem. When items move, their addresses change. If another part of the program remembers "my entry is at this address", that address is now wrong.

A linked list solves both. No item ever moves. Each node stays at its address until it is removed, so other structures can keep a pointer to it. The [[lru]] cache works this way: a hash table points directly at the nodes of a list.

The price is the order in memory. The nodes can lie anywhere, so there is no formula for the address of item `i`.

## How it works
```graph
node Head 0 0 store
node A 1 0
node B 2 0
node C 3 0
node null 4 0 store
Head -> A
A -> B: next
B -> C: next
C -> null: next
```

### Find an item
Start at the head and follow `next` until you arrive. This is O(n) in [[big-o]] terms.

### Insert behind a node
1. Let the new node point to the old next node.
2. Let the node before it point to the new node.

The order matters. If you do step 2 first, you overwrite the only pointer to the rest of the list, and the rest is lost.

### Remove a node
The node **before** it must skip it. In a singly linked list you do not know that node, so you have to walk from the head. In a doubly linked list the node itself knows both neighbours:

1. `node.prev.next = node.next`
2. `node.next.prev = node.prev`

These are two pointer changes, for a list of any length.

### The sentinel removes the special cases
At the ends a neighbour is missing, so simple code needs an `if` for the first and the last node. A **sentinel** is one extra node without a value. The list becomes a ring: the sentinel stands before the first node and behind the last one. Now every real node always has two neighbours, and the two lines above are always right. In an empty list the sentinel points to itself.

## Worked example
The ring contains the sentinel S and the nodes A, B, C, D. We remove C, and then we move D to the front.

| Step | Pointers that change | List afterwards |
|---|---|---|
| Start | | A, B, C, D |
| Remove C | B.next = D, D.prev = B | A, B, D |
| Move D, part 1: take it out | B.next = S, S.prev = B | A, B |
| Move D, part 2: insert it behind S | D.prev = S, D.next = A, A.prev = D, S.next = D | D, A, B |

Taking out costs 2 writes and inserting costs 4, so moving a node costs 6. With a million nodes it is still 6.

Now the memory. Take one million numbers of 4 bytes on a 64-bit Linux system in C++:

| Structure | Bytes per item | Total |
|---|---|---|
| `vector<int>` | 4 | 4 MB |
| `list<int>` | 4 value, 16 pointers, 4 padding, 8 allocator | 32 MB |

The list needs eight times more memory for the same numbers.

## In code
A doubly linked list with a sentinel. It counts its pointer writes, so you can compare them with the table. The walk backwards at the end proves that the `prev` pointers are right too.

```python
class Node:
    def __init__(self, value=None):
        self.value, self.prev, self.next = value, self, self   # a ring of one

class LinkedList:
    def __init__(self):
        self.s, self.writes = Node(), 0       # s is the sentinel

    def insert_after(self, place, node):
        node.prev, node.next = place, place.next   # first the new node ...
        place.next.prev = node                     # ... then its neighbours
        place.next = node
        self.writes += 4

    def unlink(self, node):
        node.prev.next = node.next
        node.next.prev = node.prev
        self.writes += 2

    def values(self, forward=True):
        n = self.s.next if forward else self.s.prev
        while n is not self.s:
            yield n.value
            n = n.next if forward else n.prev

lst, node = LinkedList(), {}
for v in "ABCD":
    node[v] = Node(v)
    lst.insert_after(lst.s.prev, node[v])     # behind the last node
print("start:", *lst.values())
lst.writes = 0
lst.unlink(node["C"])
print("remove C:", *lst.values(), "| writes", lst.writes)
lst.writes = 0
lst.unlink(node["D"])
lst.insert_after(lst.s, node["D"])
print("D to front:", *lst.values(), "| writes", lst.writes)
print("backwards:", *lst.values(forward=False))
```

```java
import java.util.*;

public class Main {
    static class Node {
        final String value; Node prev = this, next = this;   // a ring of one
        Node(String value) { this.value = value; }
    }

    static final Node s = new Node(null);     // the sentinel
    static int writes = 0;

    static void insertAfter(Node place, Node node) {
        node.prev = place;                    // first the new node ...
        node.next = place.next;
        place.next.prev = node;               // ... then its neighbours
        place.next = node;
        writes += 4;
    }

    static void unlink(Node node) {
        node.prev.next = node.next;
        node.next.prev = node.prev;
        writes += 2;
    }

    static String values(boolean forward) {
        var out = new StringJoiner(" ");
        for (Node n = forward ? s.next : s.prev; n != s; n = forward ? n.next : n.prev)
            out.add(n.value);
        return out.toString();
    }

    public static void main(String[] args) {
        Map<String, Node> node = new HashMap<>();
        for (String v : List.of("A", "B", "C", "D")) {
            node.put(v, new Node(v));
            insertAfter(s.prev, node.get(v)); // behind the last node
        }
        System.out.println("start: " + values(true));
        writes = 0;
        unlink(node.get("C"));
        System.out.println("remove C: " + values(true) + " | writes " + writes);
        writes = 0;
        unlink(node.get("D"));
        insertAfter(s, node.get("D"));
        System.out.println("D to front: " + values(true) + " | writes " + writes);
        System.out.println("backwards: " + values(false));
    }
}
```

```cpp
#include <iostream>
#include <vector>

struct Node {
    char value;
    Node *prev = this, *next = this;          // a ring of one
    explicit Node(char v) : value(v) {}
    Node(const Node&) = delete;               // a copy would point into the wrong ring
    Node& operator=(const Node&) = delete;
};

struct LinkedList {
    Node s{'-'};                              // the sentinel
    int writes = 0;

    ~LinkedList() { while (s.next != &s) remove(s.next); }   // the list owns its nodes
    void insert_after(Node* place, Node* node) {
        node->prev = place;                   // first the new node ...
        node->next = place->next;
        place->next->prev = node;             // ... then its neighbours
        place->next = node;
        writes += 4;
    }
    void unlink(Node* node) {
        node->prev->next = node->next;
        node->next->prev = node->prev;
        writes += 2;
    }
    void remove(Node* node) { unlink(node); delete node; }
    void show(const char* label, bool forward = true) const {
        std::cout << label;
        for (const Node* n = forward ? s.next : s.prev; n != &s; n = forward ? n->next : n->prev)
            std::cout << " " << n->value;
    }
};

int main() {
    LinkedList list;
    std::vector<Node*> node;                  // direct pointers to A, B, C, D
    for (char v : {'A', 'B', 'C', 'D'}) {
        node.push_back(new Node(v));
        list.insert_after(list.s.prev, node.back());   // behind the last node
    }
    list.show("start:");
    list.writes = 0;
    list.remove(node[2]);
    list.show("\nremove C:");
    std::cout << " | writes " << list.writes;
    list.writes = 0;
    list.unlink(node[3]);
    list.insert_after(&list.s, node[3]);
    list.show("\nD to front:");
    std::cout << " | writes " << list.writes;
    list.show("\nbackwards:", false);
}
```

```go
package main

import "fmt"

type Node struct {
	value      string
	prev, next *Node
}

type LinkedList struct {
	s      *Node // the sentinel
	writes int
}

func (l *LinkedList) InsertAfter(place, node *Node) {
	node.prev, node.next = place, place.next // first the new node ...
	place.next.prev = node                   // ... then its neighbours
	place.next = node
	l.writes += 4
}

func (l *LinkedList) Unlink(node *Node) {
	node.prev.next = node.next
	node.next.prev = node.prev
	l.writes += 2
}

func (l *LinkedList) Values() string {
	out := ""
	for n := l.s.next; n != l.s; n = n.next {
		out += " " + n.value
	}
	return out
}

func main() {
	s := &Node{}
	s.prev, s.next = s, s // a ring of one
	l, node := &LinkedList{s: s}, map[string]*Node{}
	for _, v := range []string{"A", "B", "C", "D"} {
		node[v] = &Node{value: v}
		l.InsertAfter(l.s.prev, node[v]) // behind the last node
	}
	fmt.Println("start:" + l.Values())
	l.writes = 0
	l.Unlink(node["C"])
	fmt.Println("remove C:"+l.Values(), "| writes", l.writes)
	l.writes = 0
	l.Unlink(node["D"])
	l.InsertAfter(l.s, node["D"])
	fmt.Println("D to front:"+l.Values(), "| writes", l.writes)
	back := "backwards:"
	for n := l.s.prev; n != l.s; n = n.prev {
		back += " " + n.value
	}
	fmt.Println(back)
}
```

```js
class Node {
  constructor(value) { this.value = value; this.prev = this; this.next = this; } // a ring of one
}

class LinkedList {
  constructor() { this.s = new Node(null); this.writes = 0; } // s is the sentinel

  insertAfter(place, node) {
    node.prev = place;            // first the new node ...
    node.next = place.next;
    place.next.prev = node;       // ... then its neighbours
    place.next = node;
    this.writes += 4;
  }
  unlink(node) {
    node.prev.next = node.next;
    node.next.prev = node.prev;
    this.writes += 2;
  }
  *values(way = 'next') {
    for (let n = this.s[way]; n !== this.s; n = n[way]) yield n.value;
  }
}

const list = new LinkedList(), node = {};
for (const v of 'ABCD') {
  node[v] = new Node(v);
  list.insertAfter(list.s.prev, node[v]); // behind the last node
}
console.log('start:', ...list.values());
list.writes = 0;
list.unlink(node.C);
console.log('remove C:', ...list.values(), '| writes', list.writes);
list.writes = 0;
list.unlink(node.D);
list.insertAfter(list.s, node.D);
console.log('D to front:', ...list.values(), '| writes', list.writes);
console.log('backwards:', ...list.values('prev'));
```

```output
start: A B C D
remove C: A B D | writes 2
D to front: D A B | writes 6
backwards: B A D
```

**What differs between the languages.** C++ has no garbage collector, so somebody must own the nodes and delete them. Here the list does it. For real code, C++ has `std::list` and Go has `container/list`; both let you keep a handle to a node. Java's `LinkedList` hides its nodes, so `remove(object)` has to walk. Python and JavaScript have no general linked list in their standard libraries.

## What goes wrong
- **"Removal is O(1)" is only half true.** It holds if you already have a pointer to the node. If you have only a value or an index, you walk first, and the whole operation is O(n).
- **An index loop over a list.** `for i: list.get(i)` on a Java `LinkedList` walks again for each item. For n items that is about n²/4 steps, because Java starts from the nearer end. Use an iterator.
- **The removed node still points into the list.** Code that visits the list and removes the current node must read `next` **before** the removal. In C++, reading it after `delete` is a use after free, one of the classic [[memory-bugs]].
- **A stack overflow in the destructor.** In C++, a chain of `unique_ptr` nodes deletes itself recursively: each node deletes the next. With a long enough list the call stack is full. The limit depends on the stack size and the compiler. Release the nodes in a loop.
- **Two threads insert at the same place.** Both read the same old `next`, and one new node disappears. Several pointers must change together, so use a [[mutex]].

| Choose | When |
|---|---|
| Dynamic array | Nearly always: reading, sorting, adding at the end |
| Linked list | You hold pointers to nodes and remove or move them often, or addresses must stay the same |
| Ring buffer | You add and remove only at the ends |

## One level deeper
**Walking is slower than the step count says.** An array and a list both need n steps. But a [[cache-line]] of 64 bytes holds 16 numbers of an array, and the processor loads the next lines early. In a list, the address of the next node is known only after the current node has arrived. If the nodes are spread over memory, each step can wait about 100 ns. For small collections, an array often wins even for inserts in the middle.

**Intrusive lists.** In the usual design, the node contains the value. The Linux kernel does the opposite: the object contains the node. A `struct list_head` has only `next` and `prev`, and it is a field inside the object, for example inside the structure of a process. No extra allocation is needed, and one object can stand in several lists at once. The kernel's list is a ring with a sentinel, as in the code above.

**Free lists.** A memory allocator must remember its free blocks. Many write the pointer to the next free block **into** the free block itself. The list costs no extra memory, because nobody uses those bytes now. See [[heap-memory]].

**Unrolled lists.** Store many items in each node. The `deque` of CPython keeps 64 pointers per block, and the blocks form a doubly linked list. You get cheap growth at both ends and few allocations.

**The subtle point.** A linked list is seldom the best container, but it is a very good **second** structure. A hash table or a tree finds the node, and the list keeps the order. In an interview, say who gives you the pointer to the node. Without that answer, O(1) means little.

## Check yourself
? Why is reading item number 500 slow in a linked list?
! The nodes lie anywhere in memory, so no formula gives the address. Only the neighbours of node 500 know where it is, so you must follow the chain from an end.

? Why does removal need a doubly linked list to be O(1)?
! The node before the removed one must get a new `next`. With a `prev` pointer you reach it directly. In a singly linked list you would have to walk from the head to find it.

? What does a sentinel give you?
! Every real node always has a neighbour on both sides. So inserting and removing need no special code for the first node, the last node or an empty list.

? A colleague replaces an array of 50 items by a linked list, because items are often inserted in the middle. The program becomes slower. Why?
! Moving at most 50 small items is one short copy inside a few cache lines. The list needs a memory allocation for each insert and a walk to the place, and each step may be a cache miss.
