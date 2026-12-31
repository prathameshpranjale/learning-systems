short: A binary search tree keeps smaller keys on the left and larger keys on the right, so one comparison skips a whole subtree. A traversal is the order in which you visit the nodes.
lessons: dsa/7, java/9, storage-engines/6
---
## In plain words
Think of a number guessing game. You ask "is it smaller or larger than 50?", and one answer removes half of the numbers. Now draw all possible questions on paper: 50 at the top, 25 below it on the left, 75 on the right, and so on. This is a search tree.

A **tree** is a set of nodes in which each node has one parent, except the **root** at the top. A **binary search tree** (BST) gives each node at most two children and follows one rule: all keys in the left subtree are smaller than the node, and all keys in the right subtree are larger. A **traversal** is a fixed order for visiting all nodes.

## Why it exists
A sorted array allows [[binary-search]] in O(log n). But an insert in the middle must move all later elements, which is O(n). A linked list inserts cheaply once you stand at the right place, but it has no middle to jump to.

A BST combines both. The "middle" elements are fixed as links: from each node you can jump to the middle of the left part or of the right part. An insert changes one link and moves nothing.

A [[hash-table]] is faster for a single key. But it has no order, so it cannot answer "the next larger key", "all orders between 10:00 and 11:00", or "the smallest price". A search tree can.

## How it works
```graph
node 50 1.5 0
node 30 0.5 1
node 70 2.5 1
node 20 0 2
node 40 1 2
node 60 2 2
node 80 3 2
50 -> 30: smaller
50 -> 70: larger
30 -> 20
30 -> 40
70 -> 60
70 -> 80
```

### Search and insert
Start at the root. Compare. Go left if your key is smaller, right if it is larger. Stop when you find the key or an empty place. A new key goes exactly into that empty place. The cost is the **height** of the tree: the number of levels.

### Delete
1. A node without children: remove it.
2. A node with one child: the child takes its place.
3. A node with two children: find its **successor**, the smallest key in its right subtree. Copy this key into the node, then delete the successor below. The successor has no left child, so this is case 1 or 2.

### Four traversals
Three of them go deep first and are a short [[recursion|recursion]]. They differ only in the moment when the node itself is visited. The orders below belong to the picture above.

| Name | Rule | Result | Used for |
|---|---|---|---|
| Preorder | node, left, right | 50 30 20 40 70 60 80 | Copy or save a tree |
| Inorder | left, node, right | 20 30 40 50 60 70 80 | Sorted output of a BST |
| Postorder | left, right, node | 20 40 30 60 80 70 50 | Sizes, heights, freeing memory |
| Level order | row by row, with a queue | 50 30 70 20 40 60 80 | Nearest node, printing |

Each traversal visits every node once: O(n) time. The three deep ones need O(height) memory for the stack. Level order needs memory for the widest row, up to about n/2 nodes.

## Worked example
Insert 41, 20, 65, 11, 29, 32 into an empty tree.

| Insert | Compared with | New place |
|---|---|---|
| 41 | nothing | root |
| 20 | 41 | left of 41 |
| 65 | 41 | right of 41 |
| 11 | 41, 20 | left of 20 |
| 29 | 41, 20 | right of 20 |
| 32 | 41, 20, 29 | right of 29 |

The height is 4. Now delete 20. It has two children, 11 and 29. The successor is the smallest key in the right subtree. That subtree holds 29 and 32, so the successor is 29. Write 29 into the node, and let 32 take the old place of 29. Inorder before: 11 20 29 32 41 65. After: 11 29 32 41 65. Still sorted.

Now insert 11, 20, 29, 32, 41, 65, the same keys but **sorted**. Each key is larger than all before it and goes to the far right. The result is a chain with height 6. With a million sorted keys, a search would need up to a million steps.

## In code
The program builds the tree of the picture with one more key, 65. One recursive walk records the three deep orders at once: the only difference is the line on which the key is written down. The same walk returns the height. A queue gives the level order. At the end, two trees get the same keys 1 to 15, once sorted and once mixed.

```python
from collections import deque

class Node:
    def __init__(self, key):
        self.key, self.left, self.right = key, None, None

def insert(t, key):                     # returns the root of the changed subtree
    if t is None:
        return Node(key)
    if key < t.key:
        t.left = insert(t.left, key)
    else:
        t.right = insert(t.right, key)
    return t

def build(keys):
    root = None
    for k in keys:
        root = insert(root, k)
    return root

def walk(t, pre, ino, post):            # returns the height
    if t is None:
        return 0
    pre.append(t.key)                   # before both subtrees
    left = walk(t.left, pre, ino, post)
    ino.append(t.key)                   # between them
    right = walk(t.right, pre, ino, post)
    post.append(t.key)                  # after both
    return 1 + max(left, right)

def by_level(root):
    out, queue = [], deque([root])
    while queue:
        if n := queue.popleft():
            out.append(n.key)
            queue += [n.left, n.right]
    return out

t = build([50, 30, 70, 20, 40, 60, 80, 65])
pre, ino, post = [], [], []
height = walk(t, pre, ino, post)
print("preorder:", *pre)
print("inorder:", *ino)
print("postorder:", *post)
print("by level:", *by_level(t))
print("height:", height)
print("1 to 15 sorted, height:", walk(build(range(1, 16)), [], [], []))
mixed = [8, 4, 12, 2, 6, 10, 14, 1, 3, 5, 7, 9, 11, 13, 15]
print("1 to 15 mixed, height:", walk(build(mixed), [], [], []))
```

```java
import java.util.*;

public class Main {
    static class Node {
        int key; Node left, right;
        Node(int key) { this.key = key; }
    }

    static Node insert(Node t, int key) {       // returns the root of the changed subtree
        if (t == null) return new Node(key);
        if (key < t.key) t.left = insert(t.left, key);
        else t.right = insert(t.right, key);
        return t;
    }
    static Node build(int... keys) {
        Node root = null;
        for (int k : keys) root = insert(root, k);
        return root;
    }

    static final StringBuilder pre = new StringBuilder(), in = new StringBuilder(),
        post = new StringBuilder();

    static int walk(Node t) {                   // returns the height
        if (t == null) return 0;
        pre.append(" ").append(t.key);          // before both subtrees
        int left = walk(t.left);
        in.append(" ").append(t.key);           // between them
        int right = walk(t.right);
        post.append(" ").append(t.key);         // after both
        return 1 + Math.max(left, right);
    }
    static String byLevel(Node root) {
        var out = new StringBuilder();
        var queue = new ArrayDeque<Node>(List.of(root));
        while (!queue.isEmpty()) {
            Node n = queue.poll();
            out.append(" ").append(n.key);
            if (n.left != null) queue.add(n.left);      // ArrayDeque does not accept null
            if (n.right != null) queue.add(n.right);
        }
        return out.toString();
    }

    public static void main(String[] args) {
        Node t = build(50, 30, 70, 20, 40, 60, 80, 65);
        int height = walk(t);
        System.out.println("preorder:" + pre + "\ninorder:" + in + "\npostorder:" + post);
        System.out.println("by level:" + byLevel(t) + "\nheight: " + height);
        Node sorted = build(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15);
        System.out.println("1 to 15 sorted, height: " + walk(sorted));
        Node mixed = build(8, 4, 12, 2, 6, 10, 14, 1, 3, 5, 7, 9, 11, 13, 15);
        System.out.println("1 to 15 mixed, height: " + walk(mixed));
    }
}
```

```cpp
#include <algorithm>
#include <iostream>
#include <memory>
#include <queue>
#include <string>
#include <vector>

struct Node { int key; std::unique_ptr<Node> left, right; };    // a parent owns its children
using Tree = std::unique_ptr<Node>;

Tree build(const std::vector<int>& keys) {
    Tree root;
    for (int k : keys) {
        Tree* place = &root;                    // walk to the empty link, then fill it
        while (*place) place = k < (*place)->key ? &(*place)->left : &(*place)->right;
        *place = std::make_unique<Node>(k);
    }
    return root;
}
struct Orders { std::string pre, in, post; };

int walk(const Tree& t, Orders& out) {          // returns the height
    if (!t) return 0;
    const std::string key = " " + std::to_string(t->key);
    out.pre += key;                             // before both subtrees
    int left = walk(t->left, out);
    out.in += key;                              // between them
    int right = walk(t->right, out);
    out.post += key;                            // after both
    return 1 + std::max(left, right);
}

void print_by_level(const Tree& root) {
    std::queue<const Node*> queue({root.get()});
    for (; !queue.empty(); queue.pop()) {
        const Node* n = queue.front();
        std::cout << " " << n->key;
        if (n->left) queue.push(n->left.get());
        if (n->right) queue.push(n->right.get());
    }
}

int main() {
    Tree t = build({50, 30, 70, 20, 40, 60, 80, 65});
    Orders o, unused;
    int height = walk(t, o);
    std::cout << "preorder:" << o.pre << "\ninorder:" << o.in << "\npostorder:" << o.post;
    std::cout << "\nby level:";
    print_by_level(t);
    std::cout << "\nheight: " << height << "\n";
    Tree sorted = build({1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15});
    std::cout << "1 to 15 sorted, height: " << walk(sorted, unused) << "\n";
    Tree mixed = build({8, 4, 12, 2, 6, 10, 14, 1, 3, 5, 7, 9, 11, 13, 15});
    std::cout << "1 to 15 mixed, height: " << walk(mixed, unused) << "\n";
}
```

```go
package main

import "fmt"
import "strings"

type Node struct {
	key         int
	left, right *Node
}

func build(keys ...int) (root *Node) {
	for _, k := range keys {
		place := &root // walk to the empty link, then fill it
		for *place != nil {
			if k < (*place).key {
				place = &(*place).left
			} else {
				place = &(*place).right
			}
		}
		*place = &Node{key: k}
	}
	return root
}
func walk(t *Node, pre, in, post *[]int) int { // returns the height
	if t == nil {
		return 0
	}
	*pre = append(*pre, t.key) // before both subtrees
	left := walk(t.left, pre, in, post)
	*in = append(*in, t.key) // between them
	right := walk(t.right, pre, in, post)
	*post = append(*post, t.key) // after both
	return 1 + max(left, right)
}

func main() {
	t := build(50, 30, 70, 20, 40, 60, 80, 65)
	var pre, in, post, level, unused []int
	height := walk(t, &pre, &in, &post)
	for queue := []*Node{t}; len(queue) > 0; queue = queue[1:] {
		if n := queue[0]; n != nil {
			level = append(level, n.key)
			queue = append(queue, n.left, n.right)
		}
	}
	names := []string{"preorder:", "inorder:", "postorder:", "by level:"}
	for i, order := range [][]int{pre, in, post, level} {
		fmt.Println(names[i], strings.Trim(fmt.Sprint(order), "[]"))
	}
	fmt.Println("height:", height)
	sorted := build(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15)
	fmt.Println("1 to 15 sorted, height:", walk(sorted, &unused, &unused, &unused))
	mixed := build(8, 4, 12, 2, 6, 10, 14, 1, 3, 5, 7, 9, 11, 13, 15)
	fmt.Println("1 to 15 mixed, height:", walk(mixed, &unused, &unused, &unused))
}
```

```js
function insert(t, key) {                 // returns the root of the changed subtree
  if (!t) return { key, left: null, right: null };
  if (key < t.key) t.left = insert(t.left, key);
  else t.right = insert(t.right, key);
  return t;
}
const build = keys => keys.reduce(insert, null);

function walk(t, out) {                   // returns the height
  if (!t) return 0;
  out.pre.push(t.key);                    // before both subtrees
  const left = walk(t.left, out);
  out.in.push(t.key);                     // between them
  const right = walk(t.right, out);
  out.post.push(t.key);                   // after both
  return 1 + Math.max(left, right);
}

function byLevel(root) {
  const out = [], queue = [root];
  for (const n of queue) {                // the loop also sees what we add on the way
    if (!n) continue;
    out.push(n.key);
    queue.push(n.left, n.right);
  }
  return out;
}

const orders = () => ({ pre: [], in: [], post: [] });
const t = build([50, 30, 70, 20, 40, 60, 80, 65]), o = orders();
const height = walk(t, o);
console.log('preorder:', ...o.pre);
console.log('inorder:', ...o.in);
console.log('postorder:', ...o.post);
console.log('by level:', ...byLevel(t));
console.log('height:', height);
const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
console.log('1 to 15 sorted, height:', walk(build(sorted), orders()));
const mixed = [8, 4, 12, 2, 6, 10, 14, 1, 3, 5, 7, 9, 11, 13, 15];
console.log('1 to 15 mixed, height:', walk(build(mixed), orders()));
```

```output
preorder: 50 30 20 40 70 60 65 80
inorder: 20 30 40 50 60 65 70 80
postorder: 20 40 30 65 60 80 70 50
by level: 50 30 70 20 40 60 80 65
height: 4
1 to 15 sorted, height: 15
1 to 15 mixed, height: 4
```

**What differs between the languages.** Java has `TreeMap` and C++ has `std::map`. Both keep a balanced tree for you. Python, Go and JavaScript have no sorted map in the standard library. A sorted array with binary search is often enough there. In C++, the parent owns its children through `unique_ptr`, so cutting a link also frees the whole subtree.

## What goes wrong
- **Sorted input makes a chain.** Ids and timestamps arrive in order, so a plain BST becomes a slow linked list. Use a balanced tree from a library.
- **The check compares only parent and child.** In a tree with root 50 and left child 30, a node 55 to the right of 30 looks correct, because 55 is larger than 30. But it stands left of 50. Pass the allowed range (low, high) down, or check that the inorder output is strictly rising.
- **A key changes while it is in the tree.** The node now stands at the wrong place, and searches miss it. Remove it, change it, insert it again. Better: use keys that cannot change.
- **The order is inconsistent.** In a `TreeSet`, two objects are the same if the comparator returns 0. A comparator that looks only at the last name silently drops the second Smith. Add a unique field as the last comparison.

| Choose | When |
|---|---|
| [[hash-table]] | Only exact lookups |
| Balanced search tree | Order, ranges, next or previous key, and frequent changes |
| Sorted array | The data seldom changes |
| Heap | Only the smallest or largest element matters |

## One level deeper
**Balance.** A balanced tree repairs itself after each insert and delete with **rotations**. A rotation changes a few links and lifts one node a level up, but the inorder sequence stays the same:

```tree
before: 30 is the root
  left: 20
    left: 10
after: 20 is the root
  left: 10
  right: 30
```

If 20 already had a right subtree, its keys lie between 20 and 30. It then becomes the left subtree of 30, so no key ends up on a wrong side.

An **AVL tree** lets the heights of two sibling subtrees differ by at most 1. A **red-black tree** is less strict. It colours the nodes so that the longest path is at most twice as long as the shortest. Its height is at most 2 · log2(n + 1), so about 40 for a million keys, and usually close to 20. In exchange, it needs fewer rotations.

**Where they live.** `TreeMap` and the usual `std::map` are red-black trees. A Java `HashMap` turns a bucket with many collisions into one. In Linux, the fair scheduler keeps runnable tasks in one, and [[epoll|epoll]] keeps its watched files in another.

**Why databases use something else.** Each step down a binary tree probably touches another cache line or disk page. A [[b-tree|B+ tree]] puts hundreds of keys into one page, so the tree has 3 or 4 levels and not 20 or more.

**The subtle point.** A BST does not need balancing if the keys arrive in random order: a million random keys need about 26 comparisons per search on average. The problem is that real keys are rarely random. A [[skip-list]] uses this idea in another way. It takes the randomness from its own dice.

## Check yourself
? What rule does a binary search tree follow?
! For each node, all keys in the whole left subtree are smaller, and all keys in the whole right subtree are larger. It is not enough that the two direct children are correct.

? Which traversal gives sorted output, and which one computes folder sizes?
! Inorder gives the keys of a BST in sorted order. Postorder is right for folder sizes, because a folder needs the totals of its children first.

? Why is the successor easy to delete?
! It is the leftmost node of the right subtree. If it had a left child, that child would be smaller and would be the successor. So it has one child at most.

? A service keeps events in a hand-written BST, with the time as the key. It is fast after a restart and slower every hour. Why?
! Times always grow, so every insert goes to the far right, and the tree is a chain. A search costs O(n), and n grows. Use a balanced tree, a skip list, or simply an array, because the data already arrives sorted.
