# Algorithms and data structures for interviews
> Learn the patterns behind the problems that interviewers really ask, with tested templates in Python, Java and C++ and links to LeetCode.

@@lesson How the coding round works, and how to find the pattern
Nobody expects you to invent an algorithm in 45 minutes. You are expected to recognise a known pattern, build it cleanly and explain it. This lesson shows how the round runs. Each of the next lessons trains one pattern. Costs are written with a large O: n is the number of items, O(n) means that the work grows in step with n, and O(n²) means that twice the items need about four times the work. O(1) means that the work does not grow.

## The 45 minutes
| Minute | You do | What you say |
|---|---|---|
| 0 to 5 | Understand the task | "Can numbers be negative? Can the list be empty? How large is n?" |
| 5 to 8 | One example by hand, and the simple solution | "Trying all pairs is O(n²). For 100,000 items that is too slow." |
| 8 to 13 | Find the pattern, name its cost | "I need a contiguous part and all numbers are positive, so I try a sliding window: O(n)." |
| 13 to 33 | Write the code | One short sentence for each block, not for each line |
| 33 to 40 | Test it aloud | "With an empty list the loop does not run, and I return 0." |
| 40 to 45 | Follow-up and your questions | "If the data does not fit in memory, I would …" |

Ask before you write: "Shall I build this one?" If the interviewer expects something better, you hear it now and not after 20 minutes.

## What is graded
Companies use different forms, but the same four points come up almost everywhere:

- **Problem solving.** Did you get from a slow idea to a good one, with reasons?
- **Code.** Does it work? Are the names clear? Is there one function per idea?
- **Communication.** Could the interviewer follow you all the time?
- **Testing.** Did you find your own mistakes?

A working simple solution with clear talk is better than half of a perfect one.

## The input size tells you the allowed cost
Problem texts give limits, and an interviewer will tell you if you ask. A rough rule: 100 million simple steps take around a second in C++ or Java. Python needs many times longer, so count with about 10 million there.

| n is up to | Allowed cost | Typical patterns |
|---|---|---|
| 10 | O(n!) | All orders, backtracking |
| 20 | O(2ⁿ) | Subsets, bit masks |
| 100 to 400 | O(n³) | DP on ranges, Floyd-Warshall |
| 5,000 | O(n²) | Two nested loops, 2-D DP |
| 100,000 to 1,000,000 | O(n log n) or O(n) | Sorting, heap, window, stack, hash map |
| 1,000,000,000 and more | O(log n) or O(√n) | Binary search, mathematics |

It works in both directions. If n is at most 20, do not search for an O(n) trick: the task wants you to try all possibilities in a clever way.

## From signal to pattern
| The task says | First idea | Lesson |
|---|---|---|
| Pair, duplicate, "seen before", groups | Hash map or set | Arrays and hashing |
| Sum of a part, negative numbers allowed | Prefix sums and a map | Arrays and hashing |
| Sorted input, or pairs from both ends | Two pointers | Two pointers |
| Longest or shortest contiguous part | Sliding window | Sliding window |
| Next larger, next smaller, brackets | Stack | Stack |
| Sorted, or "smallest value that is enough" | Binary search | Binary search |
| Change links without extra memory | Dummy node, slow and fast | Linked lists |
| Largest k, smallest k, median of a stream | Heap | Heap |
| All combinations, all orders, boards | Choose, go deeper, undo | Backtracking |
| Shortest way, every step costs the same | BFS | Graphs |
| Order with requirements, "is it possible?" | Topological sort | Topological order |
| Are these connected? Connections are added | Union-find | Union-find |
| Shortest way with different costs | Dijkstra | Shortest paths |
| Number of ways, best value, choices depend on earlier ones | Dynamic programming | Dynamic programming |
| Many words, common beginnings | Trie | Tries |
| Meetings, overlaps | Sort by start or by end | Intervals |

Two signals can compete. "Subarray with sum k" sounds like a window. With negative numbers it is a job for prefix sums. That is why the questions of the first five minutes matter.

## A short dialogue
**Interviewer:** Given the delivery times of packages and a number of days, find the smallest truck that can ship everything in time.

**You:** The packages must stay in order? *(Yes.)* And one package is never split? *(Right.)* How many packages? *(Up to 50,000.)*

**You:** The simple way: try capacity 1, 2, 3 and so on, and count the days for each. That is too slow if the weights are large. But if a capacity is enough, every larger one is enough too. So the answers look like no, no, no, yes, yes. I can use binary search on the capacity. One check costs O(n), so in total O(n log sum). Shall I write it?

**Interviewer:** What are the borders of your search?

**You:** At least the heaviest package, or it never fits. At most the sum of all: then one day is enough.

Look at the order: questions, simple idea, the observation that makes it faster, cost, permission to write.

## When you are stuck
Say what you are doing. Silence gives the interviewer nothing to help with. Then go through this list:

1. Solve a small example by hand and watch what your own head does.
2. Name the work that the simple solution repeats. Can a map, a heap or a prefix sum remember it?
3. Would sorting help? It costs only O(n log n).
4. Go backwards: from the last element, or from the answer.
5. Solve an easier version: only positive numbers, only one row, k = 1.
6. Ask for a hint with a concrete question: "I look for a way to find the next smaller bar faster. Is that a good direction?"

A hint costs a little. Ten silent minutes cost much more. If time runs out, write the simple solution and explain the better one.

## Test aloud
Do not say "looks good". Take a small example and follow the variables, line by line. Then these cases:

- Empty input, one element, two elements.
- All equal. Already sorted. Sorted the wrong way round.
- Negative numbers and zero. The largest possible value: does a sum overflow in Java or C++?
- The answer is at the first or at the last place. There is no answer.

Then say the final cost in time **and** in memory, also the memory of the recursion.

## A plan for three weeks
In the Algorithms lessons, 73 problems are marked “Do first”. That is three or four per day.

| Week | Patterns |
|---|---|
| 1 | Arrays, two pointers, sliding window, stack, binary search, linked lists |
| 2 | Trees, tries, heap, backtracking, graphs, topological order and union-find, shortest paths |
| 3 | Dynamic programming, intervals, range queries, bits, design problems. Then mixed problems against the clock |

How to do one problem:

1. Try it for 25 minutes, aloud, without help.
2. No idea? Open the key idea. Try 10 minutes more.
3. Still nothing? Read a solution, close it, and write it from memory.
4. Mark it as solved only if you could explain it to somebody.
5. Repeat it after 3 days and after 10 days. Doing 70 problems twice is better than doing 140 once.

```real
Where: Coding rounds on the phone, on a shared editor or on a whiteboard. The same way of thinking helps at work: limits first, then the simple solution, then the slow part.
Problem: A candidate recognises the problem at once and starts to write. After 25 minutes it turns out that numbers can be negative, and the window solution is wrong.
Fix: Two minutes of questions about the input, and one example with a strange value, before the first line of code.
Problem: A candidate thinks in silence for 12 minutes. The solution is correct, but the interviewer can only write "could not follow".
Fix: Say each idea, also the ones you reject, with one reason: "Sorting does not help, because the order matters."
```

@@lesson Arrays, hashing and prefix sums: remember what you have seen
Many slow solutions look for the same thing again and again. A hash map remembers it and answers in O(1) on average. A prefix sum does the same for sums.

## How to recognise it
- You ask "did I see this before?" or "how often?": a **set** or a **map**.
- You ask for the sum of a contiguous part, and numbers may be negative: **prefix sums** and a map.
- Things belong together if they have the same form: a map from the form (the **key**) to the group.
- The values are between 1 and n, and extra memory is forbidden: **the array itself is the table**.

| The task says | Use |
|---|---|
| How many parts have sum k | Count earlier prefix sums |
| The longest part with sum k | Keep the **first** index of each prefix sum |
| Sum divisible by k | Prefix sum modulo k |
| As many zeros as ones | Count 0 as -1, then sum 0 |
| Sum of a rectangle, asked often | 2-D prefix sums |

## Template: count the subarrays with sum k
The **prefix sum** at a place is the sum of everything up to it. The part between two places has the sum `prefix now - prefix before`. We want this to be k, so we look for an earlier prefix of `now - k`.

```python
from collections import defaultdict

def subarray_sum(nums: list[int], k: int) -> int:
    seen = defaultdict(int)
    seen[0] = 1                     # the empty beginning
    total = result = 0
    for x in nums:
        total += x
        result += seen[total - k]   # 1. ask first
        seen[total] += 1            # 2. then store
    return result

assert subarray_sum([3, 4, -7, 1, 3, 3], 7) == 3
assert subarray_sum([1, 1, 1], 2) == 2
assert subarray_sum([], 0) == 0
```

```java
import java.util.*;

public class Main {
    static int subarraySum(int[] nums, int k) {
        Map<Long, Integer> seen = new HashMap<>();
        seen.put(0L, 1);                               // the empty beginning
        long total = 0;                                // long: the sum may not fit in int
        int result = 0;
        for (int x : nums) {
            total += x;
            result += seen.getOrDefault(total - k, 0); // 1. ask first
            seen.merge(total, 1, Integer::sum);        // 2. then store
        }
        return result;
    }

    public static void main(String[] args) {
        assert subarraySum(new int[]{3, 4, -7, 1, 3, 3}, 7) == 3;
        assert subarraySum(new int[]{1, 1, 1}, 2) == 2;
        assert subarraySum(new int[]{}, 0) == 0;
    }
}
```

```cpp
#include <cassert>
#include <unordered_map>
#include <vector>

int subarray_sum(const std::vector<int>& nums, int k) {
    std::unordered_map<long long, int> seen{{0, 1}};       // the empty beginning
    long long total = 0;
    int result = 0;
    for (int x : nums) {
        total += x;
        auto it = seen.find(total - k);                    // 1. ask first
        if (it != seen.end()) result += it->second;
        ++seen[total];                                     // 2. then store
    }
    return result;
}

int main() {
    assert(subarray_sum({3, 4, -7, 1, 3, 3}, 7) == 3);
    assert(subarray_sum({1, 1, 1}, 2) == 2);
    assert(subarray_sum({}, 0) == 0);
}
```

Follow it for `[3, 4, -7, 1, 3, 3]` with k = 7:

| x | Prefix sum | Look for (sum - 7) | Found | Result |
|---|---|---|---|---|
| 3 | 3 | -4 | 0 | 0 |
| 4 | 7 | 0 | 1 | 1 |
| -7 | 0 | -7 | 0 | 1 |
| 1 | 1 | -6 | 0 | 1 |
| 3 | 4 | -3 | 0 | 1 |
| 3 | 7 | 0 | 2 | 3 |

In the last row, the prefix 0 was there twice: at the empty beginning and after -7. So two parts end here: the whole array, and `[1, 3, 3]`. This is why the map keeps a **count** and not only yes or no.

Cost: O(n) time on average and O(n) memory. A sliding window fails here, because a longer part can have a smaller sum.

## Worked problem: First Missing Positive
**Task.** Find the smallest positive number that is not in the array, in O(n) time with O(1) extra memory. Example: `[3, 4, -1, 1]`, answer 2.

**First idea.** Put all numbers in a set and try 1, 2, 3 and so on. O(n) time, but also O(n) memory.

**The observation.** With n numbers, the answer is between 1 and n + 1. Values outside this range do not matter. So n places are enough, and the array has n places. Put each value v on index v - 1.

```python
def first_missing_positive(a: list[int]) -> int:
    n = len(a)
    for i in range(n):
        while 1 <= a[i] <= n and a[a[i] - 1] != a[i]:
            v = a[i]
            a[i], a[v - 1] = a[v - 1], v     # v goes to its own place
    for i in range(n):
        if a[i] != i + 1:
            return i + 1
    return n + 1

assert first_missing_positive([3, 4, -1, 1]) == 2
assert first_missing_positive([1, 1]) == 2
assert first_missing_positive([1, 2, 3]) == 4
assert first_missing_positive([]) == 1
```

| i | Value | Action | Array after it |
|---|---|---|---|
| 0 | 3 | Swap to index 2 | -1, 4, 3, 1 |
| 0 | -1 | Not between 1 and 4: go on | -1, 4, 3, 1 |
| 1 | 4 | Swap to index 3 | -1, 1, 3, 4 |
| 1 | 1 | Swap to index 0 | 1, -1, 3, 4 |
| 1 | -1 | Go on | 1, -1, 3, 4 |
| 2 and 3 | 3 and 4 | Already right | 1, -1, 3, 4 |

Index 1 should hold 2, but holds -1. The answer is 2.

**Why O(n), with a loop inside a loop?** Each swap puts one value on its final place, and it never leaves it again. So there are at most n swaps in total.

**The condition** compares the values, `a[a[i] - 1] != a[i]`, and not the indexes. With `[1, 1]`, comparing indexes would swap for ever.

## Traps
- **The start `seen[0] = 1` is missing.** Then all parts that begin at index 0 are lost.
- **Storing before asking.** With k = 0, each prefix would find itself.
- **Count or first index?** To count, add up. For the longest part, store only the first index and never overwrite it.
- **Modulo of a negative number.** `-1 % 5` is 4 in Python, but -1 in Java and C++. Use `((x % k) + k) % k` there.
- **A list as a key.** Python lists cannot be keys: use a tuple. In Java, an `int[]` as a key compares the object and not the content.
- **The swap in Python.** `a[i], a[a[i] - 1] = …` changes `a[i]` first and then uses the new value as an index. Save the value in `v`.
- **"O(1)" for a hash map is an average.** Say this. With many collisions one access can cost much more.

## Problems
Start with those marked “Do first”. Try to say the key of the map in one sentence before you write.

```problems
49 | Group Anagrams | group-anagrams | Medium | Words with the same letters share a key: the sorted word, or a tuple of 26 counts. O(n k) with counts.
128 | Longest Consecutive Sequence | longest-consecutive-sequence | Medium core | Put all numbers in a set. Start counting only at x where x - 1 is missing, so each run is walked once. O(n). | Numbers arrive one by one. Keep the longest run up to date.
238 | Product of Array Except Self | product-of-array-except-self | Medium core | The answer at i is the product of everything on the left times everything on the right. Two passes, no division. O(n). | What changes if division is allowed and zeros appear?
560 | Subarray Sum Equals K | subarray-sum-equals-k | Medium core | Count earlier prefix sums in a map. At each step add how often sum - k was seen. O(n). A sliding window fails because of negative numbers.
41 | First Missing Positive | first-missing-positive | Hard core | The answer is between 1 and n + 1, so the array itself is the table: swap each value v to index v - 1. O(n) time, O(1) space.
287 | Find the Duplicate Number | find-the-duplicate-number | Medium | Read the array as a linked list i to nums[i]. The duplicate is where the cycle starts, so use Floyd. O(n) time, O(1) space.
31 | Next Permutation | next-permutation | Medium | From the right, find the first value that is smaller than its right neighbour. Swap it with the smallest larger value on its right, then reverse the tail. O(n).
```

```real
Where: Reports over time ranges ("sales from day 40 to day 90"), grouping log lines by error, finding duplicate files by their hash, comparing a new batch with known IDs.
Problem: A dashboard adds up daily values for each range that a user selects. With three years of data and many users, the same days are added thousands of times.
Fix: Store a running total per day. Each range is then one subtraction. The price: if an old day is corrected, all later totals change. When corrections are frequent, a Fenwick tree does both in O(log n).
```

@@lesson Two pointers: throw away many pairs with one step
There are about n²/2 pairs in a list. Two pointers look at only n of them. This is allowed when one comparison proves that a whole group of pairs cannot be the answer.

## How to recognise it
- The input is **sorted**, or you may sort it, and you look for a pair or three numbers.
- You compare something from the **left end with the right end**: walls, palindromes.
- You must change an array **in place**: one pointer reads, one writes.

| Form | Movement | Example |
|---|---|---|
| From both ends | Towards each other | A pair with a given sum, Container With Most Water |
| Reader and writer | Both to the right, at different speeds | Remove or compress in place |
| Three zones | low, mid, high | Sort Colors |
| Slow and fast | One and two steps | Cycle in a linked list |

If sorting destroys something you need, such as the original index, use a hash map, or sort pairs of (value, index).

## Template: all triplets with sum 0
Sort, fix one number, and find the other two from both ends. If the sum is too small, only a larger left number can help. So all pairs with this left number are done, in one step.

First the part with two pointers alone: a pair with a given sum.

```viz twopointers
```

```python
def three_sum(nums: list[int]) -> list[list[int]]:
    a = sorted(nums)
    result = []
    for i in range(len(a) - 2):
        if a[i] > 0:
            break                              # three positive numbers: never 0
        if i > 0 and a[i] == a[i - 1]:
            continue                           # the same first number again
        left, right = i + 1, len(a) - 1
        while left < right:
            total = a[i] + a[left] + a[right]
            if total < 0:
                left += 1
            elif total > 0:
                right -= 1
            else:
                result.append([a[i], a[left], a[right]])
                left += 1
                right -= 1
                while left < right and a[left] == a[left - 1]:
                    left += 1                  # skip equal values
    return result

assert three_sum([-1, 0, 1, 2, -1, -4]) == [[-1, -1, 2], [-1, 0, 1]]
assert three_sum([0, 0, 0, 0]) == [[0, 0, 0]]
assert three_sum([1]) == []
```

```java
import java.util.*;

public class Main {
    static List<List<Integer>> threeSum(int[] nums) {
        int[] a = nums.clone();
        Arrays.sort(a);
        List<List<Integer>> result = new ArrayList<>();
        for (int i = 0; i < a.length - 2 && a[i] <= 0; i++) {
            if (i > 0 && a[i] == a[i - 1]) continue;       // the same first number
            int left = i + 1, right = a.length - 1;
            while (left < right) {
                long total = (long) a[i] + a[left] + a[right];
                if (total < 0) left++;
                else if (total > 0) right--;
                else {
                    result.add(List.of(a[i], a[left++], a[right--]));
                    while (left < right && a[left] == a[left - 1]) left++;
                }
            }
        }
        return result;
    }

    public static void main(String[] args) {
        assert threeSum(new int[]{-1, 0, 1, 2, -1, -4})
            .equals(List.of(List.of(-1, -1, 2), List.of(-1, 0, 1)));
        assert threeSum(new int[]{0, 0, 0, 0}).size() == 1;
        assert threeSum(new int[]{1}).isEmpty();
    }
}
```

```cpp
#include <algorithm>
#include <cassert>
#include <vector>

std::vector<std::vector<int>> three_sum(std::vector<int> a) {
    std::sort(a.begin(), a.end());
    std::vector<std::vector<int>> result;
    const int n = static_cast<int>(a.size());
    for (int i = 0; i < n - 2 && a[i] <= 0; ++i) {
        if (i > 0 && a[i] == a[i - 1]) continue;           // the same first number
        int left = i + 1, right = n - 1;
        while (left < right) {
            long long total = 0LL + a[i] + a[left] + a[right];
            if (total < 0) ++left;
            else if (total > 0) --right;
            else {
                result.push_back({a[i], a[left], a[right]});
                ++left;
                --right;
                while (left < right && a[left] == a[left - 1]) ++left;
            }
        }
    }
    return result;
}

int main() {
    assert((three_sum({-1, 0, 1, 2, -1, -4}) ==
            std::vector<std::vector<int>>{{-1, -1, 2}, {-1, 0, 1}}));
    assert(three_sum({0, 0, 0, 0}).size() == 1);
    assert(three_sum({1}).empty());
}
```

Cost: sorting is O(n log n), and for each of n first numbers the two pointers make at most n steps. So O(n²). In the C++ code, `n` is an `int` on purpose: `a.size() - 2` with an empty vector would be a huge unsigned number.

## Worked problem: Trapping Rain Water
**Task.** Each number is the height of a wall of width 1. How much water stays after the rain? Example: `[4, 2, 0, 3, 2, 5]`, answer 9.

**First idea.** The water above a wall is `min(highest on the left, highest on the right) - height`. Searching both maximums each time costs O(n²).

**Second idea.** Compute all left maximums and all right maximums before. O(n) time, O(n) memory. This is a good answer already. Say it first.

**Third idea.** We need only the **smaller** of the two maximums. If the left wall is lower than the right wall, then on the right there is something at least as high as everything we have passed on the left. So the left maximum decides, and we can finish this place.

```python
def trap(h: list[int]) -> int:
    left, right = 0, len(h) - 1
    max_left = max_right = water = 0
    while left < right:
        if h[left] < h[right]:
            max_left = max(max_left, h[left])
            water += max_left - h[left]        # the left side decides
            left += 1
        else:
            max_right = max(max_right, h[right])
            water += max_right - h[right]      # the right side decides
            right -= 1
    return water

assert trap([4, 2, 0, 3, 2, 5]) == 9
assert trap([0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1]) == 6
assert trap([]) == 0
assert trap([3, 2, 1]) == 0
```

| left | right | Side | Height | Maximum of this side | Water here | Sum |
|---|---|---|---|---|---|---|
| 0 | 5 | left | 4 | 4 | 0 | 0 |
| 1 | 5 | left | 2 | 4 | 2 | 2 |
| 2 | 5 | left | 0 | 4 | 4 | 6 |
| 3 | 5 | left | 3 | 4 | 1 | 7 |
| 4 | 5 | left | 2 | 4 | 2 | 9 |

Cost: O(n) time and O(1) memory. The pointers stop when they meet, and that is at the highest wall. No water stands there.

## Traps
- **Moving the wrong pointer.** Always say which pairs you throw away with this step. If you cannot say it, the step is probably wrong.
- **Duplicates.** In 3Sum, skip equal values for the first number and again after a hit. A set of tuples at the end also works, but costs more memory.
- **Not sorted.** Two pointers from both ends for a sum need a sorted array. Container With Most Water does not, because it has a different proof.
- **Three zones.** In Sort Colors, a swap with `high` brings a value that you have not seen. Do not move `mid` then.
- **Overflow.** In 4Sum the sum of four `int` values can overflow. Add in 64 bits.

## Problems
For each one, write down the sentence "I can move this pointer because …".

```problems
15 | 3Sum | 3sum | Medium core | Sort, fix one number, move two pointers towards each other. Skip equal values at all three places. O(n²). | How do you do 4Sum, and k numbers in general?
11 | Container With Most Water | container-with-most-water | Medium core | Always move the shorter side: with it, no narrower pair can hold more. O(n).
42 | Trapping Rain Water | trapping-rain-water | Hard core | Water above a bar depends on the lower of both maximums. Move the side with the smaller maximum. O(n) time, O(1) space. | Solve it with a monotonic stack too. Then the same in 2-D.
75 | Sort Colors | sort-colors | Medium | Three zones with low, mid and high. After a swap with high, look at the new value again: do not move mid. O(n), one pass.
```

```real
Where: Merging sorted files or sorted database results (a merge join is two pointers over two sorted inputs), comparing two sorted exports, removing old entries from a buffer in place.
Problem: Two systems export their customers, 5 million rows each. A nightly job loads both into memory to find the differences, and is killed for using too much memory.
Fix: Export both sorted by ID and read them with one pointer each. The smaller ID moves forward. An ID that appears on one side only is a difference. Memory stays constant.
```

@@lesson Sliding window: one pass instead of all subarrays
A list of n items has about n²/2 subarrays. A sliding window looks at only 2n of them, because both edges move only to the right.

## How to recognise it
- The question is about a **contiguous** part, which means items side by side without a gap: a subarray or a substring.
- It asks for the longest, the shortest or the number of such parts.
- The condition is **monotonic**: if a window is bad, every larger window around it is bad too. Or: if it is good, every larger one is good.

The third point decides. "Sum at most k" is monotonic if all numbers are positive. With negative numbers, a longer window can have a smaller sum, and the window fails. Then use prefix sums.

| The task says | Use |
|---|---|
| Longest part with at most … | Grow right. While bad, move left. Then measure |
| Shortest part with at least … | Grow right. While good, measure and move left |
| Exactly k different … | at most k, minus at most k - 1 |
| Maximum of each window of size k | A deque with falling values |
| A part with sum k, negative numbers allowed | No window. Prefix sums and a map |

## Template: the longest valid window
Longest part of a text with at most k different letters. This is the frame for most of the problems below. Only `add`, `remove` and `bad` change.

Step through it and watch both edges.

```viz slidingwindow
```

```python
from collections import defaultdict

def longest_at_most_k(s: str, k: int) -> int:
    count = defaultdict(int)
    left = best = 0
    for right, c in enumerate(s):
        count[c] += 1                      # 1. the new item comes in
        while len(count) > k:              # 2. repair the window
            out = s[left]
            count[out] -= 1
            if count[out] == 0:
                del count[out]             # or len(count) stays wrong
            left += 1
        best = max(best, right - left + 1) # 3. now it is valid: measure
    return best

assert longest_at_most_k("eceba", 2) == 3
assert longest_at_most_k("aa", 0) == 0
```

```java
import java.util.*;

public class Main {
    static int longestAtMostK(String s, int k) {
        Map<Character, Integer> count = new HashMap<>();
        int left = 0, best = 0;
        for (int right = 0; right < s.length(); right++) {
            count.merge(s.charAt(right), 1, Integer::sum);          // 1. in
            while (count.size() > k) {                              // 2. repair
                count.computeIfPresent(s.charAt(left++), (c, n) -> n == 1 ? null : n - 1);
            }
            best = Math.max(best, right - left + 1);                // 3. measure
        }
        return best;
    }

    public static void main(String[] args) {
        assert longestAtMostK("eceba", 2) == 3;
        assert longestAtMostK("aa", 0) == 0;
    }
}
```

```cpp
#include <algorithm>
#include <cassert>
#include <string>
#include <unordered_map>

int longest_at_most_k(const std::string& s, int k) {
    std::unordered_map<char, int> count;
    int left = 0, best = 0;
    for (int right = 0; right < static_cast<int>(s.size()); ++right) {
        ++count[s[right]];                               // 1. in
        while (static_cast<int>(count.size()) > k) {     // 2. repair
            auto it = count.find(s[left++]);
            if (--it->second == 0) count.erase(it);
        }
        best = std::max(best, right - left + 1);         // 3. measure
    }
    return best;
}

int main() {
    assert(longest_at_most_k("eceba", 2) == 3);
    assert(longest_at_most_k("aa", 0) == 0);
}
```

**Why is this O(n), with a loop inside a loop?** `left` only grows, and it never passes `right`. So over the whole run the inner loop makes at most n steps. Say this sentence in the interview. It is the most common question about this pattern.

## Worked problem: Minimum Window Substring
**Task.** Find the shortest part of `s` that contains all letters of `t`, with repeats. Example: `s = "ADOBECODEBANC"`, `t = "ABC"`, answer `"BANC"`.

**First idea.** Check every part: O(n²) parts, and each needs a count. Too slow for n = 100,000.

**Better.** If a window contains everything, every larger window does too. So the condition is monotonic, and we want the shortest: measure **while it is good**.

**The detail that matters.** Comparing two tables at each step costs 52 steps each time. Instead keep one number: `missing`, how many letters we still need. The table `need` may go below zero. That means "more than enough of this letter".

```python
from collections import Counter

def min_window(s: str, t: str) -> str:
    need = Counter(t)
    missing = len(t)
    left = 0
    best = (float("inf"), 0)               # (length, start)
    for right, c in enumerate(s):
        if need[c] > 0:
            missing -= 1                   # this letter was really needed
        need[c] -= 1
        while missing == 0:                # good: measure, then shrink
            best = min(best, (right - left + 1, left))
            need[s[left]] += 1
            if need[s[left]] > 0:
                missing += 1               # we lost a letter that we need
            left += 1
    length, start = best
    return "" if length == float("inf") else s[start:start + length]

assert min_window("ADOBECODEBANC", "ABC") == "BANC"
assert min_window("a", "aa") == ""
assert min_window("aab", "ab") == "ab"
```

| right at | Window that becomes good | Shrink to | Best so far |
|---|---|---|---|
| C (5) | ADOBEC | cannot lose A | ADOBEC (6) |
| A (10) | DOBECODEBA | CODEBA | 6 stays |
| C (12) | ODEBANC | BANC | BANC (4) |

Cost: O(|s| + |t|) time, and memory for the different letters only.

## Traps
- **Measuring at the wrong place.** Longest: after the repair loop. Shortest: inside the loop.
- **The left edge jumps back.** In Longest Substring Without Repeating Characters with a map of last positions, write `left = max(left, last[c] + 1)`. Test it with `"abba"`.
- **Counting exactly k directly.** The window is not monotonic for "exactly". Count "at most k" twice and subtract.
- **Zeros left in the map.** Then `len(count)` is too large. Delete the key.
- **Empty input and k = 0.** Say them aloud before you write.

## Problems
Do the ones marked “Do first” in this order. Then mix the rest with other patterns, so that you practise recognising them.

```problems
3 | Longest Substring Without Repeating Characters | longest-substring-without-repeating-characters | Medium core | Keep the last position of each character. The left edge jumps to one after it, but never backwards. O(n).
424 | Longest Repeating Character Replacement | longest-repeating-character-replacement | Medium core | A window is valid when its length minus its most frequent letter is at most k. That maximum never has to shrink. O(n).
76 | Minimum Window Substring | minimum-window-substring | Hard core | Grow right until all needed letters are inside, then shrink left while it stays valid. One counter of missing letters makes the check O(1). O(n + m).
992 | Subarrays with K Different Integers | subarrays-with-k-different-integers | Hard | Exactly k = at most k minus at most k - 1. Each part is a normal window. O(n).
239 | Sliding Window Maximum | sliding-window-maximum | Hard core | A deque of indexes with falling values. The front is the maximum. Drop it when it leaves the window. O(n).
862 | Shortest Subarray with Sum at Least K | shortest-subarray-with-sum-at-least-k | Hard | Negative numbers allowed: a deque of rising prefix sums. Pop the front when the sum is enough, the back when it is not smaller. O(n).
```

```real
Where: Rate limits ("100 requests in the last minute"), alerts on error rates, network protocols that keep a window of unconfirmed packets, features such as "purchases in the last 7 days".
Problem: A limiter that counted per calendar minute allowed 200 requests in two seconds: 100 at 11:59:59 and 100 at 12:00:00.
Fix: A real sliding window: keep the times of the last requests and drop those older than 60 seconds from the left. It is this pattern with time as the index. For millions of users, two counters per user give a good estimate with little memory.
```

@@lesson Stack and monotonic stack: who is still waiting for an answer
A stack keeps the things that are not finished yet, with the newest on top. A monotonic stack also keeps them sorted. Then one new element can finish many old ones.

## How to recognise it
- Things are **nested**: brackets, folders, expressions, function calls.
- You ask for the **next larger or next smaller** element, on the left or on the right.
- You ask how far a value can **reach** before something smaller or larger stops it: areas, spans.
- A later element can **cancel** earlier ones: collisions, removing digits.

| You look for | Keep in the stack | Pop when |
|---|---|---|
| The next larger element | Falling values | The new one is larger |
| The next smaller element | Rising values | The new one is smaller |
| How far a bar reaches | Rising heights | The new bar is lower |
| Matching brackets | Open brackets | A closing one arrives |

Store **indexes**, not values. An index gives you the value, and also the distance.

## Template: the next larger element
For each day: how many days until a warmer one? The stack holds the days that still wait. Their temperatures never rise from bottom to top.

Watch who waits, and who gets an answer.

```viz monostack
```

```python
def daily_temperatures(t: list[int]) -> list[int]:
    result = [0] * len(t)
    waiting = []                               # indexes, temperatures never rise
    for i, x in enumerate(t):
        while waiting and t[waiting[-1]] < x:  # x is the answer for these days
            j = waiting.pop()
            result[j] = i - j
        waiting.append(i)
    return result                              # who still waits keeps 0

assert daily_temperatures([73, 74, 75, 71, 69, 72, 76, 73]) == [1, 1, 4, 2, 1, 1, 0, 0]
assert daily_temperatures([50, 50]) == [0, 0]
```

```java
import java.util.*;

public class Main {
    static int[] dailyTemperatures(int[] t) {
        int[] result = new int[t.length];
        Deque<Integer> waiting = new ArrayDeque<>();          // not java.util.Stack
        for (int i = 0; i < t.length; i++) {
            while (!waiting.isEmpty() && t[waiting.peek()] < t[i]) {
                int j = waiting.pop();
                result[j] = i - j;
            }
            waiting.push(i);
        }
        return result;
    }

    public static void main(String[] args) {
        assert Arrays.equals(dailyTemperatures(new int[]{73, 74, 75, 71, 69, 72, 76, 73}),
                             new int[]{1, 1, 4, 2, 1, 1, 0, 0});
        assert Arrays.equals(dailyTemperatures(new int[]{50, 50}), new int[]{0, 0});
    }
}
```

```cpp
#include <cassert>
#include <vector>

std::vector<int> daily_temperatures(const std::vector<int>& t) {
    std::vector<int> result(t.size(), 0), waiting;       // a vector is a good stack
    for (int i = 0; i < static_cast<int>(t.size()); ++i) {
        while (!waiting.empty() && t[waiting.back()] < t[i]) {
            const int j = waiting.back();
            waiting.pop_back();
            result[j] = i - j;
        }
        waiting.push_back(i);
    }
    return result;
}

int main() {
    assert((daily_temperatures({73, 74, 75, 71, 69, 72, 76, 73}) ==
            std::vector<int>{1, 1, 4, 2, 1, 1, 0, 0}));
    assert((daily_temperatures({50, 50}) == std::vector<int>{0, 0}));
}
```

**Why O(n)?** Each index is pushed once and popped at most once. So all inner loops together make at most n steps.

## Worked problem: Largest Rectangle in Histogram
**Task.** Bars of width 1 stand side by side. Find the largest rectangle inside them. Example: `[2, 1, 5, 6, 2, 3]`, answer 10.

**First idea.** For each bar, go left and right until a lower bar stops you. O(n²).

**The observation.** For a rectangle with the full height of a bar, we need the first lower bar on each side. Keep a stack of rising heights. When a lower bar arrives, it is the **right** limit for the bar on top. And the bar below it in the stack is the **left** limit, because everything between them was higher and has been popped.

A bar of height 0 at the end empties the stack, so no code is needed after the loop.

```python
def largest_rectangle(heights: list[int]) -> int:
    stack, best = [], 0
    for i, h in enumerate(heights + [0]):              # 0 empties the stack
        while stack and heights[stack[-1]] >= h:
            height = heights[stack.pop()]
            left = stack[-1] if stack else -1          # the first lower bar on the left
            best = max(best, height * (i - left - 1))
        stack.append(i)
    return best

assert largest_rectangle([2, 1, 5, 6, 2, 3]) == 10
assert largest_rectangle([2, 2]) == 4
assert largest_rectangle([]) == 0
```

| i | Height | Popped: height × width = area | Stack after it (indexes) | Best |
|---|---|---|---|---|
| 0 | 2 | nothing | 0 | 0 |
| 1 | 1 | 2 × 1 = 2 | 1 | 2 |
| 2 | 5 | nothing | 1, 2 | 2 |
| 3 | 6 | nothing | 1, 2, 3 | 2 |
| 4 | 2 | 6 × 1 = 6, then 5 × 2 = 10 | 1, 4 | 10 |
| 5 | 3 | nothing | 1, 4, 5 | 10 |
| 6 | 0 | 3 × 1 = 3, then 2 × 4 = 8, then 1 × 6 = 6 | 6 | 10 |

Look at `2 × 4 = 8` in the last row. The bar of height 2 stands at index 4, but its rectangle begins at index 2, because the bars 5 and 6 were higher.

**Equal heights.** With `>=`, the first of two equal bars gets a rectangle that is too small. That does no harm: the last one gets the full width. For *sums* over all bars (Sum of Subarray Minimums) this matters: use a strict comparison on one side only, or parts are counted twice.

Cost: O(n) time, O(n) memory.

## Traps
- **`i - top` as the width.** After the pop, the width is `i - new top - 1`. If the stack is empty, it is `i`.
- **Forgetting who is left.** After the loop some elements may still wait. Give them a default value, or add a last element that pops everything.
- **Order of the operands.** In Reverse Polish Notation, the first pop is the right number. It matters for minus and divide.
- **Division.** `-7 // 2` is -4 in Python, but the tasks usually want -3. Use `int(a / b)` for small numbers.
- **`java.util.Stack`.** It is old and locks on every call. Use `ArrayDeque`.
- **Popping from an empty stack.** Check the input `")"` first.

## Problems
Before each one, say which elements wait in the stack, and which event finishes them.

```problems
155 | Min Stack | min-stack | Medium | Store each value together with the minimum at that time. All operations O(1). | Do it with one extra variable and no second stack.
394 | Decode String | decode-string | Medium | A stack of (text so far, repeat count). At a closing bracket, combine with the top. Cost follows the length of the output.
739 | Daily Temperatures | daily-temperatures | Medium core | A stack of days that still wait for a warmer one. A warmer day pops them all. O(n).
402 | Remove K Digits | remove-k-digits | Medium | A rising stack: remove a larger digit when a smaller one follows, while k is left. Then cut the end and the leading zeros. O(n).
84 | Largest Rectangle in Histogram | largest-rectangle-in-histogram | Hard core | A rising stack. When a bar is popped, its limits are the new bar on the right and the new top on the left. O(n). | Largest rectangle of ones in a matrix.
32 | Longest Valid Parentheses | longest-valid-parentheses | Hard | A stack of indexes with the last unmatched position at the bottom. Length = i - top. O(n). | Do it in O(1) space with two counters.
224 | Basic Calculator | basic-calculator | Hard core | Keep a sign and a result. An opening bracket pushes both, a closing one combines them. O(n).
```

```real
Where: Parsers and compilers (brackets, expressions), undo in an editor, checking HTML and JSON, finding the next price above today's price in a time series.
Problem: A service that reads JSON from customers uses recursion for nested lists. One request with 100,000 opening brackets ends in a stack overflow and stops the process.
Fix: Set a limit for the depth, for example 100, and answer with an error above it. If deep input is really allowed, use your own stack on the heap instead of recursion.
```

@@lesson Binary search: one template for boundaries and for answers
Binary search is not about sorted arrays. It is about a row of answers that looks like no, no, no, yes, yes. It finds the first yes, in about 30 steps for a billion candidates.

## How to recognise it
- The input is sorted, or it is sorted in two pieces (rotated).
- The task says **"the smallest value that is enough"** or "the largest value that still works". Then search on the answer.
- The input is huge and the expected cost is O(log n).
- You can check one candidate easily, and if it works, **every larger one works too**.

| Task | Candidates | The question for mid |
|---|---|---|
| First position of x | Indexes 0 to n | `a[mid] >= x` |
| First position after x | Indexes 0 to n | `a[mid] > x` |
| Eating speed, ship capacity | Speeds, capacities | Is it finished in time? |
| Split Array Largest Sum | Possible largest sums | Do k parts suffice? |
| Minimum in a rotated array | Indexes 0 to n - 1 | `a[mid] <= a[last]` |

## Template: the first yes
Learn exactly one version. This one finds the first value in `lo … hi` where `ok` is true. If nothing is true, it returns `hi`. So `hi` is either known to be good, or it means "not found".

Here the question is: is this number at least x?

```viz binarysearch
```

```python
def first_true(lo: int, hi: int, ok) -> int:
    while lo < hi:
        mid = (lo + hi) // 2        # always lo <= mid < hi
        if ok(mid):
            hi = mid                # mid may be the answer: keep it
        else:
            lo = mid + 1            # mid is not the answer: drop it
    return lo

a = [5, 7, 7, 8, 8, 10]

def search_range(a, x):
    first = first_true(0, len(a), lambda i: a[i] >= x)
    after = first_true(0, len(a), lambda i: a[i] > x)
    return [first, after - 1] if first < after else [-1, -1]

assert search_range(a, 8) == [3, 4]
assert search_range(a, 6) == [-1, -1]
assert search_range([], 1) == [-1, -1]
```

```java
import java.util.Arrays;
import java.util.function.IntPredicate;

public class Main {
    static int firstTrue(int lo, int hi, IntPredicate ok) {
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;      // lo + hi can overflow
            if (ok.test(mid)) hi = mid;        // keep mid
            else lo = mid + 1;                 // drop mid
        }
        return lo;
    }

    static int[] searchRange(int[] a, int x) {
        int first = firstTrue(0, a.length, i -> a[i] >= x);
        int after = firstTrue(0, a.length, i -> a[i] > x);
        return first < after ? new int[]{first, after - 1} : new int[]{-1, -1};
    }

    public static void main(String[] args) {
        int[] a = {5, 7, 7, 8, 8, 10};
        assert Arrays.equals(searchRange(a, 8), new int[]{3, 4});
        assert Arrays.equals(searchRange(a, 6), new int[]{-1, -1});
        assert Arrays.equals(searchRange(new int[]{}, 1), new int[]{-1, -1});
    }
}
```

```cpp
#include <cassert>
#include <utility>
#include <vector>

template <class Pred>
int first_true(int lo, int hi, Pred ok) {
    while (lo < hi) {
        int mid = lo + (hi - lo) / 2;          // lo + hi can overflow
        if (ok(mid)) hi = mid;                 // keep mid
        else lo = mid + 1;                     // drop mid
    }
    return lo;
}

std::pair<int, int> search_range(const std::vector<int>& a, int x) {
    const int n = static_cast<int>(a.size());
    const int first = first_true(0, n, [&](int i) { return a[i] >= x; });
    const int after = first_true(0, n, [&](int i) { return a[i] > x; });
    return first < after ? std::pair{first, after - 1} : std::pair{-1, -1};
}

int main() {
    const std::vector<int> a{5, 7, 7, 8, 8, 10};
    assert((search_range(a, 8) == std::pair{3, 4}));
    assert((search_range(a, 6) == std::pair{-1, -1}));
    assert((search_range({}, 1) == std::pair{-1, -1}));
}
```

**Why it cannot loop for ever.** `mid` is rounded down, so it is always smaller than `hi`. If the answer is yes, `hi` becomes smaller. If it is no, `lo` becomes larger. The range shrinks in every step. The dangerous version is `lo = mid`: with `lo = 3, hi = 4`, `mid` is 3 and nothing changes.

| lo | hi | mid | a[mid] >= 8 | Then |
|---|---|---|---|---|
| 0 | 6 | 3 | 8, yes | hi = 3 |
| 0 | 3 | 1 | 7, no | lo = 2 |
| 2 | 3 | 2 | 7, no | lo = 3 |

**The largest value that still works?** Search the first value that fails, and subtract one. So you need no second template.

## Worked problem: Split Array Largest Sum
**Task.** Cut the array into k parts so that the largest part sum is as small as possible. Example: `[7, 2, 5, 10, 8]` with k = 2, answer 18.

**First idea.** Try all places for the cuts. DP does it in O(n² · k).

**The observation.** Turn the question around: "Is a limit of X enough?" This is easy: fill each part until the next number does not fit. And if X is enough, X + 1 is enough as well. So the answers are no, no, yes, yes.

**The borders.** The limit must be at least the largest number. The sum of all is always enough.

```python
def first_true(lo, hi, ok):
    while lo < hi:
        mid = (lo + hi) // 2
        if ok(mid):
            hi = mid
        else:
            lo = mid + 1
    return lo

def split_array(nums: list[int], k: int) -> int:
    def enough(limit: int) -> bool:
        parts, total = 1, 0
        for x in nums:
            if total + x > limit:       # x starts a new part
                parts += 1
                total = 0
            total += x
        return parts <= k
    return first_true(max(nums), sum(nums), enough)

assert split_array([7, 2, 5, 10, 8], 2) == 18
assert split_array([1, 4, 4], 3) == 4
```

| lo | hi | Limit (mid) | Parts needed | Enough? |
|---|---|---|---|---|
| 10 | 32 | 21 | 2 | yes |
| 10 | 21 | 15 | 3 | no |
| 16 | 21 | 18 | 2 | yes |
| 16 | 18 | 17 | 3 | no |

Now `lo = hi = 18`. Cost: O(n log sum). Koko Eating Bananas and Capacity To Ship Packages are the same program with another `enough`.

*Why `parts <= k` and not `== k`?* If fewer parts are enough, you can cut one of them again, and no part becomes larger.

## Worked problem: Median of Two Sorted Arrays
**Task.** Find the median of two sorted arrays in O(log(m + n)). Example: `[1, 3, 8]` and `[2, 4, 5, 7, 9]`.

**First idea.** Merge both: O(m + n). Say it first, it is a correct answer.

**The observation.** The median cuts all numbers into a small half and a large half. If the small half takes `i` numbers from A, it must take `j = half - i` from B. So there is only **one** thing to search: i. The cut is right when no number on the left is larger than one on the right.

We look for the first i with `A[i] >= B[j - 1]`. If `A[i]` is smaller than that, it belongs to the left half, and i is too small.

```python
def find_median(a: list[int], b: list[int]) -> float:
    if len(a) > len(b):
        a, b = b, a                         # search in the shorter one
    half = (len(a) + len(b) + 1) // 2
    lo, hi = 0, len(a)
    while lo < hi:                          # the same template
        i = (lo + hi) // 2
        if a[i] >= b[half - i - 1]:
            hi = i
        else:
            lo = i + 1
    i, j = lo, half - lo
    INF = float("inf")
    left = max(a[i - 1] if i > 0 else -INF, b[j - 1] if j > 0 else -INF)
    if (len(a) + len(b)) % 2:
        return left
    right = min(a[i] if i < len(a) else INF, b[j] if j < len(b) else INF)
    return (left + right) / 2

assert find_median([1, 3, 8], [2, 4, 5, 7, 9]) == 4.5
assert find_median([1, 3], [2]) == 2
assert find_median([], [1]) == 1
assert find_median([3, 4], [1, 2]) == 2.5

import random                               # compare with the simple solution
for _ in range(2000):
    p = sorted(random.choices(range(9), k=random.randrange(6)))
    q = sorted(random.choices(range(9), k=random.randrange(1, 7)))
    m, n = sorted(p + q), len(p + q)
    assert find_median(p, q) == (m[(n - 1) // 2] + m[n // 2]) / 2
```

| lo | hi | i | j | A[i] | B[j - 1] | A[i] >= B[j - 1] |
|---|---|---|---|---|---|---|
| 0 | 3 | 1 | 3 | 3 | 5 | no |
| 2 | 3 | 2 | 2 | 8 | 4 | yes |

The cut: left half `1, 3 | 2, 4`, right half `8 | 5, 7, 9`. The median is (4 + 5) / 2 = 4.5.

Searching in the shorter array gives O(log(min(m, n))). It also keeps `j` inside B, so there is no index error in the loop.

## Traps
- **Mixing versions.** `while lo <= hi` belongs to `hi = mid - 1`. `while lo < hi` belongs to `hi = mid`. Mixed, they loop for ever or miss an element.
- **A wrong upper border.** If "not found" is possible, `hi` must be n and not n - 1.
- **No monotonic condition.** Say why every larger candidate works too. If you cannot, binary search is wrong.
- **Overflow.** `lo + hi` in Java and C++. Also the sum inside the check: use 64 bits.
- **Rotated array with duplicates.** If left, middle and right are equal, you do not know which half is sorted. You can only drop one element, so the worst case is O(n).
- **Decimal numbers.** Do not wait until `lo == hi`. Do a fixed number of steps, for example 100.

## Problems
For the problems that search on the answer, write the function `enough` first. The rest is the template.

```problems
33 | Search in Rotated Sorted Array | search-in-rotated-sorted-array | Medium core | One half is always sorted. Check if the target lies in that half, else go to the other. O(log n). | With duplicates, why is the worst case O(n)?
34 | Find First and Last Position of Element in Sorted Array | find-first-and-last-position-of-element-in-sorted-array | Medium core | Two searches with the same function: first index >= target, and first index >= target + 1. O(log n).
162 | Find Peak Element | find-peak-element | Medium | Go towards the larger neighbour: that side must have a peak. The array does not need to be sorted. O(log n).
875 | Koko Eating Bananas | koko-eating-bananas | Medium core | Search on the answer: the speed. If a speed is enough, every higher one is too. O(n log max).
410 | Split Array Largest Sum | split-array-largest-sum | Hard core | Minimise the largest part: guess a limit, count how many parts it needs. O(n log sum).
4 | Median of Two Sorted Arrays | median-of-two-sorted-arrays | Hard core | Cut both arrays so that the left halves together have half of the elements. Search the cut in the shorter one. O(log min(m, n)).
981 | Time Based Key-Value Store | time-based-key-value-store | Medium | Times arrive in rising order, so each key has a sorted list. Find the last time <= t. O(log n) per read.
```

```real
Where: Indexes in databases, `git bisect` (the first bad commit), finding a time in a large log file, the highest load that a server can take within its latency limit.
Problem: After a release, one page is slower. There are 300 commits since the last good version, and one test run takes ten minutes. Testing all of them takes two days.
Fix: Commits are a row of "good, good, bad, bad". `git bisect` needs about nine tests, or one and a half hours. It works only if the test is reliable: a random result sends the search into the wrong half.
```

@@lesson Linked lists: change links without losing the rest
List problems need little theory. They test if you can change pointers in the right order. Three tools solve nearly all of them: a dummy node, slow and fast pointers, and reversing a part.

## How to recognise the tool
| The task says | Tool |
|---|---|
| The head itself may be removed or replaced | A **dummy node** in front of it |
| The middle, the n-th from the end | Two pointers with a gap or with different speeds |
| Is there a cycle, and where does it start | **Slow and fast** (Floyd) |
| Reverse the list, a range, or groups | Save next, turn the link, move on |
| Palindrome, reorder | Find the middle, reverse the second half, walk both |
| Merge k sorted lists | A heap with the heads |
| Remove and move a node in O(1) | A doubly linked list plus a map, as in LRU Cache |

Draw three nodes and the arrows before you write. Then number the arrows in the order in which you change them.

## Template: reverse a range
Reverse the nodes from place `left` to place `right`. The node `before` stays fixed. Each step takes the node behind `cur` and puts it to the front of the range.

Follow the three changed arrows of each step.

```viz listreverse
```

```python
class Node:
    def __init__(self, val, next=None):
        self.val, self.next = val, next

def build(values):
    dummy = tail = Node(0)
    for v in values:
        tail.next = Node(v)
        tail = tail.next
    return dummy.next

def to_list(node):
    out = []
    while node:
        out.append(node.val)
        node = node.next
    return out

def reverse_between(head, left, right):
    dummy = Node(0, head)                  # the head may change
    before = dummy
    for _ in range(left - 1):
        before = before.next
    cur = before.next                      # will be the last one of the range
    for _ in range(right - left):
        moved = cur.next
        cur.next = moved.next              # 1. take it out
        moved.next = before.next           # 2. it points to the front
        before.next = moved                # 3. it is the front
    return dummy.next

assert to_list(reverse_between(build([1, 2, 3, 4, 5]), 2, 4)) == [1, 4, 3, 2, 5]
assert to_list(reverse_between(build([1, 2]), 1, 2)) == [2, 1]
```

```java
import java.util.*;

public class Main {
    static class Node {
        int val; Node next;
        Node(int val, Node next) { this.val = val; this.next = next; }
    }

    static Node reverseBetween(Node head, int left, int right) {
        Node dummy = new Node(0, head), before = dummy;
        for (int i = 1; i < left; i++) before = before.next;
        Node cur = before.next;
        for (int i = left; i < right; i++) {
            Node moved = cur.next;
            cur.next = moved.next;             // 1. take it out
            moved.next = before.next;          // 2. it points to the front
            before.next = moved;               // 3. it is the front
        }
        return dummy.next;
    }

    static Node build(int... values) {
        Node head = null;
        for (int i = values.length - 1; i >= 0; i--) head = new Node(values[i], head);
        return head;
    }

    static List<Integer> toList(Node n) {
        List<Integer> out = new ArrayList<>();
        for (; n != null; n = n.next) out.add(n.val);
        return out;
    }

    public static void main(String[] args) {
        assert toList(reverseBetween(build(1, 2, 3, 4, 5), 2, 4)).equals(List.of(1, 4, 3, 2, 5));
        assert toList(reverseBetween(build(1, 2), 1, 2)).equals(List.of(2, 1));
    }
}
```

```cpp
#include <cassert>
#include <deque>
#include <vector>

struct Node {
    int val;
    Node* next;
};

Node* reverse_between(Node* head, int left, int right) {
    Node dummy{0, head};                       // on the stack: nothing to delete
    Node* before = &dummy;
    for (int i = 1; i < left; ++i) before = before->next;
    Node* cur = before->next;
    for (int i = left; i < right; ++i) {
        Node* moved = cur->next;
        cur->next = moved->next;               // 1. take it out
        moved->next = before->next;            // 2. it points to the front
        before->next = moved;                  // 3. it is the front
    }
    return dummy.next;
}

std::vector<int> run(const std::vector<int>& values, int left, int right) {
    std::deque<Node> store;                    // owns the nodes; addresses stay valid
    Node* head = nullptr;
    for (auto it = values.rbegin(); it != values.rend(); ++it) {
        store.push_back({*it, head});
        head = &store.back();
    }
    std::vector<int> out;
    for (Node* n = reverse_between(head, left, right); n; n = n->next) out.push_back(n->val);
    return out;
}

int main() {
    assert((run({1, 2, 3, 4, 5}, 2, 4) == std::vector<int>{1, 4, 3, 2, 5}));
    assert((run({1, 2}, 1, 2) == std::vector<int>{2, 1}));
}
```

The list 1, 2, 3, 4, 5 with the range 2 to 4: `before` is node 1 and `cur` is node 2 all the time.

| Step | Moved node | List after it |
|---|---|---|
| 1 | 3 | 1, 3, 2, 4, 5 |
| 2 | 4 | 1, 4, 3, 2, 5 |

## Worked problem: Reverse Nodes in k-Group
**Task.** Reverse each group of k nodes. If fewer than k remain at the end, leave them. Example: 1, 2, 3, 4, 5 with k = 2 gives 2, 1, 4, 3, 5.

**The plan for one group:**

1. Go k nodes forward from `before`. If the list ends, stop. So the short rest is never touched.
2. Reverse the group. Start with `prev = after`, the node behind the group. Then its last link is right at once.
3. Connect `before` to the new front. The old front is now the end, and it is the `before` of the next group.

```python
class Node:
    def __init__(self, val, next=None):
        self.val, self.next = val, next

def reverse_k_group(head, k):
    dummy = before = Node(0, head)
    while True:
        end = before
        for _ in range(k):
            end = end.next
            if end is None:
                return dummy.next              # fewer than k: leave them
        after, first = end.next, before.next
        prev, cur = after, first               # the last link points to "after"
        while cur is not after:
            cur.next, prev, cur = prev, cur, cur.next
        before.next = end                      # end is the new front
        before = first                         # first is the new end

def run(values, k):
    head = None
    for v in reversed(values):
        head = Node(v, head)
    node, out = reverse_k_group(head, k), []
    while node:
        out.append(node.val)
        node = node.next
    return out

assert run([1, 2, 3, 4, 5], 2) == [2, 1, 4, 3, 5]
assert run([1, 2, 3, 4, 5], 3) == [3, 2, 1, 4, 5]
assert run([1, 2, 3, 4], 4) == [4, 3, 2, 1]
assert run([], 2) == []
```

| Group | before | first | end | after | List after it |
|---|---|---|---|---|---|
| 1 | dummy | 1 | 2 | 3 | 2, 1, 3, 4, 5 |
| 2 | 1 | 3 | 4 | 5 | 2, 1, 4, 3, 5 |
| 3 | 3 | - | the list ends | - | stop |

Cost: each node is visited twice, so O(n) time, and O(1) memory. A recursive version is shorter, but needs O(n / k) stack. Mention this.

## Worked problem: Copy List with Random Pointer
**Task.** Each node has `next` and also `random`, which points to any node or to nothing. Make a full copy.

**First idea.** A map from each old node to its copy. Two passes, O(n) time and O(n) memory. This is a good answer, and the clearest one.

**Without the map.** Put each copy directly behind its original: A, A', B, B'. Then the copy of any node is `node.next`. The links are the map.

```python
class Node:
    def __init__(self, val):
        self.val, self.next, self.random = val, None, None

def copy_list(head):
    cur = head
    while cur:                                 # 1. A, A', B, B'
        copy = Node(cur.val)
        copy.next, cur.next = cur.next, copy
        cur = copy.next
    cur = head
    while cur:                                 # 2. the copy of random is random.next
        if cur.random:
            cur.next.random = cur.random.next
        cur = cur.next.next
    dummy = tail = Node(0)
    cur = head
    while cur:                                 # 3. separate, and repair the original
        tail.next = tail = cur.next
        cur.next = cur.next.next
        cur = cur.next
    return dummy.next

a, b, c = Node(7), Node(13), Node(11)
a.next, b.next = b, c
b.random, c.random = a, c                      # one back, one to itself
x = copy_list(a)
assert [x.val, x.next.val, x.next.next.val] == [7, 13, 11]
assert x.random is None and x.next.random is x and x.next.next.random is x.next.next
assert a.next is b and b.next is c and c.next is None and x is not a
assert copy_list(None) is None
```

The random links can be set only in a **second** pass, because a random pointer may go forward to a node that has no copy yet. And step 3 must restore the original list: an interviewer will check this.

Cost: O(n) time and O(1) extra memory. The price is that the original changes for a moment. So another thread must not read it meanwhile.

## Traps
- **The rest is lost.** Save `next` before you overwrite it.
- **No dummy node.** Then the head needs special code, and that is where the bugs are.
- **Fast pointer.** Check `fast and fast.next` in this order.
- **The old tail still points into the list.** After a cut, set `tail.next` to null, or you build a cycle. Then printing never ends.
- **Comparing values instead of nodes.** In a cycle, two nodes can have the same value. Compare with `is`, or with `==` on references in Java.
- **Who frees the memory?** In C++, a removed node must be deleted. Say who owns the nodes.

## Problems
Write them without running the code, then test with zero, one and two nodes.

```problems
142 | Linked List Cycle II | linked-list-cycle-ii | Medium core | Slow and fast meet inside the cycle. A new pointer from the head and slow then meet at its start. O(n) time, O(1) space.
143 | Reorder List | reorder-list | Medium | Find the middle, reverse the second half, merge both halves. O(n) time, O(1) space.
138 | Copy List with Random Pointer | copy-list-with-random-pointer | Medium core | Put each copy right behind its original, set the random pointers, then separate the lists. O(n) time, O(1) extra space.
148 | Sort List | sort-list | Medium | Merge sort: split at the middle, sort both, merge. O(n log n). | Do it bottom-up, without recursion.
23 | Merge k Sorted Lists | merge-k-sorted-lists | Hard core | A heap with the head of each list, or merge the lists in pairs. O(n log k).
25 | Reverse Nodes in k-Group | reverse-nodes-in-k-group | Hard core | First check that k nodes are left, then reverse them and connect both ends. O(n) time, O(1) space.
```

```real
Where: LRU caches, free lists inside memory allocators, timers and wait queues inside operating systems, change histories.
Problem: A cache keeps its order in an array list. Moving an entry to the front costs O(n), and with 100,000 entries the cache is slower than the database query it should save.
Fix: A doubly linked list plus a hash map to its nodes: each move is a few pointer changes. For small collections an array is still faster, because its elements lie side by side in the CPU cache. So measure before you change it.
```

@@lesson Trees: what does each node tell its parent?
Almost every tree problem is one short recursion. The hard part is not the code. It is to decide what a node returns to its parent, and what it only writes down.

## How to recognise it
| The task says | Use |
|---|---|
| Level by level, nearest to the root, view from the side | BFS, and remember the size of each level |
| Height, balance, sum, best path | DFS from below: children first, then the node |
| Is it a search tree? The k-th smallest | Inorder, or a range (low, high) from above |
| Path sum from any node down to any node | Prefix sums on the current path |
| Distance from a node, also upwards | Add links to the parents, then BFS |
| Build, copy or save a tree | Preorder with marks for empty places |

Four words that you need here: **BFS** (breadth-first search) visits level by level. **DFS** (depth-first search) follows one branch to its end first. **Preorder** visits the node, then its left side, then its right side. **Inorder** visits the left side, the node, then the right side, and in a search tree this gives the values in sorted order.

Two directions exist. Information from **above** (a range, a sum so far) goes into the parameters. Information from **below** (a height, a best path) comes back as the return value.

## Template: return one thing, update another
**Diameter:** the longest path between two nodes, counted in edges. The path may turn at any node. But a parent can only continue a path that goes **down on one side**. So the function returns the height, and updates the best left + right on the way.

Watch the two numbers: what a node returns, and the best so far.

```viz treereturn
```

```python
class Node:
    def __init__(self, val, left=None, right=None):
        self.val, self.left, self.right = val, left, right

def diameter(root) -> int:
    best = 0

    def height(node) -> int:
        nonlocal best
        if node is None:
            return 0
        left = height(node.left)
        right = height(node.right)
        best = max(best, left + right)      # the path that turns here
        return 1 + max(left, right)         # what the parent can use

    height(root)
    return best

t = Node(1, Node(2, Node(4), Node(5)), Node(3))
assert diameter(t) == 3                     # 4, 2, 1, 3
assert diameter(None) == 0
```

```java
public class Main {
    record Node(int val, Node left, Node right) {
        Node(int val) { this(val, null, null); }
    }

    private int best = 0;

    static int diameter(Node root) {
        Main m = new Main();            // a new object: no old result stays behind
        m.height(root);
        return m.best;
    }

    private int height(Node node) {
        if (node == null) return 0;
        int left = height(node.left());
        int right = height(node.right());
        best = Math.max(best, left + right);     // the path that turns here
        return 1 + Math.max(left, right);        // what the parent can use
    }

    public static void main(String[] args) {
        Node t = new Node(1, new Node(2, new Node(4), new Node(5)), new Node(3));
        assert diameter(t) == 3;
        assert diameter(null) == 0;
    }
}
```

```cpp
#include <algorithm>
#include <cassert>

struct Node {
    int val;
    Node* left = nullptr;
    Node* right = nullptr;
};

int height(const Node* node, int& best) {
    if (!node) return 0;
    int left = height(node->left, best);
    int right = height(node->right, best);
    best = std::max(best, left + right);     // the path that turns here
    return 1 + std::max(left, right);        // what the parent can use
}

int diameter(const Node* root) {
    int best = 0;
    height(root, best);
    return best;
}

int main() {
    Node d{4}, e{5}, c{3}, b{2, &d, &e}, a{1, &b, &c};
    assert(diameter(&a) == 3);
    assert(diameter(nullptr) == 0);
}
```

Cost: O(n) time, because each node is visited once. Memory is O(h) for the call stack: about log n in a balanced tree, but n in a tree that is only a chain.

## Worked problem: Binary Tree Maximum Path Sum
**Task.** Values may be negative. A path goes from any node to any other and uses each node at most once. Find the largest sum.

```tree
-10
  9
  20
    15
    7
```

**First idea.** Try every node as the top of the path and walk down from it: O(n²) in a chain. The same sums are computed again and again.

**Better.** It is the diameter with values. For each node:
- **Return** the best path that starts here and goes down on **one** side: `val + max(left, right)`.
- **Update** the best with **both** sides: `val + left + right`.
- A side that is negative does not help. Replace it with 0, which means "do not go there".

```python
from math import inf

class Node:
    def __init__(self, val, left=None, right=None):
        self.val, self.left, self.right = val, left, right

def max_path_sum(root) -> int:
    best = -inf                             # not 0: all values can be negative

    def down(node) -> int:
        nonlocal best
        if node is None:
            return 0
        left = max(0, down(node.left))      # drop a side that only costs
        right = max(0, down(node.right))
        best = max(best, node.val + left + right)
        return node.val + max(left, right)

    down(root)
    return best

t = Node(-10, Node(9), Node(20, Node(15), Node(7)))
assert max_path_sum(t) == 42
assert max_path_sum(Node(-3)) == -3
assert max_path_sum(Node(2, Node(-1))) == 2
```

| Node | Left | Right | Path that turns here | Returned to the parent | Best |
|---|---|---|---|---|---|
| 9 | 0 | 0 | 9 | 9 | 9 |
| 15 | 0 | 0 | 15 | 15 | 15 |
| 7 | 0 | 0 | 7 | 7 | 15 |
| 20 | 15 | 7 | 42 | 35 | 42 |
| -10 | 9 | 35 | 34 | 25 | 42 |

Look at node 20: it returns 35, not 42. The path 15, 20, 7 is finished. The parent cannot use it without visiting 20 twice.

## Worked problem: Serialize and Deserialize Binary Tree
**Task.** Turn a tree into text and back. The format is your choice.

**The question behind it.** Preorder alone is not enough: `1, 2` can mean that 2 is on the left or on the right. With a mark for every empty place, preorder is unique.

```python
class Node:
    def __init__(self, val, left=None, right=None):
        self.val, self.left, self.right = val, left, right

def serialize(root) -> str:
    out = []

    def walk(node):
        if node is None:
            out.append("#")
            return
        out.append(str(node.val))
        walk(node.left)
        walk(node.right)

    walk(root)
    return ",".join(out)

def deserialize(text: str):
    parts = iter(text.split(","))           # one position, shared by all calls

    def build():
        part = next(parts)
        if part == "#":
            return None
        node = Node(int(part))
        node.left = build()                 # the same order as walk
        node.right = build()
        return node

    return build()

t = Node(1, Node(-2), Node(3, Node(4), Node(5)))
s = serialize(t)
assert s == "1,-2,#,#,3,4,#,#,5,#,#"
assert serialize(deserialize(s)) == s
assert deserialize("#") is None
```

Both directions cost O(n). A tree with n nodes has n + 1 empty places, so the text has 2n + 1 parts. The separator is needed, or `12` could be 1 and 2.

## Traps
- **Comparing only with the parent** in Validate Binary Search Tree. A node deep on the right side must be larger than **every** ancestor on whose right side it stands. Pass a range down.
- **Best starts at 0.** With only negative values the answer is then wrong. Start with minus infinity or the root value.
- **Recursion depth.** Python stops at about 1,000 calls by default. A chain of 10,000 nodes gives `RecursionError`. Say it, and offer a version with your own stack.
- **Global or static variables** for the best value. The second test case starts with the result of the first one.
- **Sizes of levels in BFS.** Read `len(queue)` once, before the inner loop. It grows while you work.
- **Slicing lists** in Construct Binary Tree from Preorder and Inorder. Each slice copies, and the cost becomes O(n²). Pass indexes, and use a map for the positions.

## Problems
Start with the ones marked “Do first”. For each problem, first write one sentence: “My function returns …, and it updates …”.

```problems
199 | Binary Tree Right Side View | binary-tree-right-side-view | Medium | The last node of each level, or DFS that visits the right child first. O(n).
98 | Validate Binary Search Tree | validate-binary-search-tree | Medium core | Pass the allowed range (low, high) down. Comparing only with the parent is the classic mistake. O(n).
236 | Lowest Common Ancestor of a Binary Tree | lowest-common-ancestor-of-a-binary-tree | Medium core | If both sides report something, this node is the answer. Else pass up what was found. O(n).
105 | Construct Binary Tree from Preorder and Inorder Traversal | construct-binary-tree-from-preorder-and-inorder-traversal | Medium core | The first preorder value is the root. A map gives its place in inorder and so the size of the left side. O(n).
437 | Path Sum III | path-sum-iii | Medium | Prefix sums on the path from the root, in a map. Undo the count when you leave a node. O(n).
863 | All Nodes Distance K in Binary Tree | all-nodes-distance-k-in-binary-tree | Medium | Give each node a link to its parent, then the tree is a graph: BFS k steps from the target. O(n).
124 | Binary Tree Maximum Path Sum | binary-tree-maximum-path-sum | Hard core | Return the best one-sided path, and update the best with both sides. Cut negative sides to 0. O(n).
297 | Serialize and Deserialize Binary Tree | serialize-and-deserialize-binary-tree | Hard core | Preorder with a mark for empty children. Read it back in the same order with one moving index. O(n).
```

```real
Where: File systems, the DOM of a web page, comment threads, categories in a shop, syntax trees in a compiler, query plans in a database.
Problem: A service computed the size of each folder by walking its whole subtree, for every folder again. With deep trees the page needed many seconds.
Fix: One walk from below. Each folder returns its total to its parent and stores it on the way. The cost drops from O(n · depth) to O(n).
Problem: User comments were nested thousands of levels deep, and the recursive export crashed.
Fix: A loop with an explicit stack on the heap, and a limit for the depth when a comment is saved.
```

@@lesson Tries: search by prefix
A trie stores words letter by letter. Words with the same beginning share the same path. So one step in the trie answers a question about many words at once.

## How to recognise it
- The task speaks about **prefixes**: autocomplete, "starts with", longest common beginning.
- **Many words** are checked against the same text or board. A trie walks all of them together.
- A search can **stop early**: "no word begins like this".
- For numbers: the largest XOR of a pair. Then the letters are the bits, from the highest one.

| Question | Hash set | Sorted list | Trie |
|---|---|---|---|
| Is this word there? | O(L) | O(L log n) | O(L) |
| Is there a word with this prefix? | No, unless you store all prefixes | O(L log n) | O(L) |
| Memory | Small | Smallest | Largest: one table per node |

L is the length of the word, n the number of words. If the task needs only complete words, take the hash set. A trie is right when the **prefix** matters.

## Template: insert, search, prefix

```python
class Trie:
    def __init__(self):
        self.root = {}

    def insert(self, word: str) -> None:
        node = self.root
        for c in word:
            node = node.setdefault(c, {})
        node["$"] = True                    # a word ends here

    def _walk(self, text: str):
        node = self.root
        for c in text:
            node = node.get(c)
            if node is None:
                return None
        return node

    def search(self, word: str) -> bool:
        node = self._walk(word)
        return node is not None and "$" in node

    def starts_with(self, prefix: str) -> bool:
        return self._walk(prefix) is not None

t = Trie()
t.insert("apple")
assert t.search("apple") and not t.search("app")
assert t.starts_with("app") and not t.starts_with("b")
```

```java
public class Main {
    static class Trie {
        private static class Node {
            final Node[] next = new Node[26];
            boolean end;
        }
        private final Node root = new Node();

        void insert(String word) {
            Node node = root;
            for (char c : word.toCharArray()) {
                int i = c - 'a';
                if (node.next[i] == null) node.next[i] = new Node();
                node = node.next[i];
            }
            node.end = true;                 // a word ends here
        }

        private Node walk(String text) {
            Node node = root;
            for (char c : text.toCharArray()) {
                node = node.next[c - 'a'];
                if (node == null) return null;
            }
            return node;
        }

        boolean search(String word) {
            Node node = walk(word);
            return node != null && node.end;
        }

        boolean startsWith(String prefix) { return walk(prefix) != null; }
    }

    public static void main(String[] args) {
        Trie t = new Trie();
        t.insert("apple");
        assert t.search("apple") && !t.search("app");
        assert t.startsWith("app") && !t.startsWith("b");
    }
}
```

```cpp
#include <array>
#include <cassert>
#include <memory>
#include <string>

class Trie {
    struct Node {
        std::array<std::unique_ptr<Node>, 26> next;   // frees the whole tree by itself
        bool end = false;
    };
    Node root_;

    const Node* walk(const std::string& text) const {
        const Node* node = &root_;
        for (char c : text) {
            node = node->next[c - 'a'].get();
            if (!node) return nullptr;
        }
        return node;
    }

public:
    void insert(const std::string& word) {
        Node* node = &root_;
        for (char c : word) {
            auto& slot = node->next[c - 'a'];
            if (!slot) slot = std::make_unique<Node>();
            node = slot.get();
        }
        node->end = true;                             // a word ends here
    }
    bool search(const std::string& word) const {
        const Node* node = walk(word);
        return node && node->end;
    }
    bool starts_with(const std::string& prefix) const { return walk(prefix) != nullptr; }
};

int main() {
    Trie t;
    t.insert("apple");
    assert(t.search("apple") && !t.search("app"));
    assert(t.starts_with("app") && !t.starts_with("b"));
}
```

The end mark is the detail that people forget. Without it, `search("app")` is true as soon as "apple" is stored.

## Worked problem: Word Search II
**Task.** A board of letters and a list of up to 30,000 words. Which words can you spell by moving to neighbour cells, without using a cell twice?

**First idea.** Run Word Search once for each word. That starts 30,000 searches from every cell.

**Better.** Turn it around. Put all words in a trie. Start one DFS from each cell and walk through the board and the trie **at the same time**. If the trie has no child for this letter, no word begins like this, and the DFS stops.

**The detail that matters: prune.** After a word is found, take its end mark away, so it is not reported twice. And when a trie node has no children left, delete it from its parent. Without this, the search goes on walking paths whose words are all found.

```python
def find_words(board, words):
    root = {}
    for w in words:
        node = root
        for c in w:
            node = node.setdefault(c, {})
        node["$"] = w                       # store the word itself: no path to rebuild

    rows, cols, found = len(board), len(board[0]), []

    def dfs(r, c, parent):
        letter = board[r][c]
        node = parent.get(letter)
        if node is None:                    # no word begins like this ("#" is never a key)
            return
        word = node.pop("$", None)          # report each word only once
        if word:
            found.append(word)
        board[r][c] = "#"                   # used on this path
        for nr, nc in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
            if 0 <= nr < rows and 0 <= nc < cols:
                dfs(nr, nc, node)
        board[r][c] = letter                # give it back
        if not node:                        # nothing left below: prune
            del parent[letter]

    for r in range(rows):
        for c in range(cols):
            dfs(r, c, root)
    return found

board = [list("oaan"), list("etae"), list("ihkr"), list("iflv")]
assert sorted(find_words(board, ["oath", "pea", "eat", "rain"])) == ["eat", "oath"]
assert find_words([["a", "a"]], ["aaa"]) == []
```

The board, row by row: `oaan`, `etae`, `ihkr`, `iflv`. The words: oath, pea, eat, rain.

| Start cell | Path in the trie | Result |
|---|---|---|
| (0, 0) o | o, oa, oat, oath | Found "oath". The whole branch under o is empty now and is deleted |
| (1, 0) e | e | Its neighbours o, t and i do not continue "e" |
| (1, 3) e | e, ea, eat | Found "eat". The branch under e is deleted |
| (2, 3) r | r | No a next to it, so "rain" is not possible |
| All 12 others | none | No word begins with this letter: one step each |

The complete search takes 46 calls.

Cost: at most rows · cols · 4 · 3^(L - 1) steps, where L is the longest word. After the first cell, only three directions are new. The number of words does not appear in this bound. It only decides the size of the trie.

## Traps
- **No end mark**, or the end mark is checked too early. A word can end at a node that still has children: "app" and "apple".
- **Memory.** An array of 26 pointers takes 208 bytes per node on a 64-bit machine. For few children per node, use a map. Say this trade-off aloud.
- **Other alphabets.** `c - 'a'` breaks for capital letters, digits and accents. Ask which characters are allowed.
- **The end mark is also a letter.** `"$"` as a key is only safe if no word contains it.
- **Freeing a deep trie in C++.** Nested `unique_ptr` are destroyed recursively. For words of 100,000 letters the stack overflows.

## Problems
Write the trie class until you can do it in five minutes. The interesting part of each problem comes after it.

```problems
208 | Implement Trie (Prefix Tree) | implement-trie-prefix-tree | Medium core | Each node has a table of children and an end mark. Cost depends on the word length, not on the number of words.
211 | Design Add and Search Words Data Structure | design-add-and-search-words-data-structure | Medium | A dot tries every child, so search becomes DFS. Other letters go one step down.
212 | Word Search II | word-search-ii | Hard core | Put all words in one trie and run DFS from each cell once. Remove found words from the trie to keep it fast.
421 | Maximum XOR of Two Numbers in an Array | maximum-xor-of-two-numbers-in-an-array | Medium | A trie of bits, from the highest. For each number, take the opposite bit whenever it exists. O(32 n).
```

```real
Where: Autocomplete in search fields, routes in web frameworks, the longest matching prefix in IP routing, spell checkers, lists of blocked words.
Problem: An autocomplete collected all words below the prefix and sorted them. For the prefix "s" that was a large part of the dictionary, on every key press.
Fix: Store the best few suggestions in each node when the trie is built. A request then only walks the prefix. The price is more memory and a slower update, so the trie is rebuilt in the background.
```

@@lesson Heaps: the best element, again and again
A heap answers only one question: what is the smallest element now? It does so in O(1), and adding or removing costs O(log n). It does not keep the rest sorted, and that is why it is cheap.

## How to recognise it
- "The k largest", "the k nearest", "the k most frequent".
- The best item is needed **many times**, and items come and go in between.
- Several **sorted** lists become one.
- A simulation: which job is next, which room is free first.
- The median of numbers that keep arriving.

| Situation | Best tool | Cost |
|---|---|---|
| The k largest of n, once | Heap of size k | O(n log k) time, O(k) memory |
| The k-th largest, all in memory | Quickselect | O(n) on average, O(n²) at worst |
| Everything sorted, once | Sort | O(n log n) |
| Best item, with changes in between | Heap | O(log n) per change |
| Also delete any item | Heap with lazy deletion, or a sorted tree | O(log n) |

## Template: the k largest
It sounds wrong at first: for the k **largest** you need a **min**-heap. Its top is the weakest of the current winners, and this is the one that has to go.

Step through it and watch the top.

```viz topkheap
```

```python
import heapq

def k_largest(nums, k):
    heap = []
    for x in nums:
        if len(heap) < k:
            heapq.heappush(heap, x)
        elif heap and x > heap[0]:           # better than the weakest winner
            heapq.heapreplace(heap, x)       # pop and push in one step
    return sorted(heap, reverse=True)

assert k_largest([3, 2, 1, 5, 6, 4], 2) == [6, 5]
assert k_largest([1], 0) == []
```

```java
import java.util.*;

public class Main {
    static List<Integer> kLargest(int[] nums, int k) {
        PriorityQueue<Integer> heap = new PriorityQueue<>();   // smallest first
        for (int x : nums) {
            heap.add(x);
            if (heap.size() > k) heap.poll();                  // the weakest one goes
        }
        List<Integer> out = new ArrayList<>(heap);
        out.sort(Comparator.reverseOrder());
        return out;
    }

    public static void main(String[] args) {
        assert kLargest(new int[]{3, 2, 1, 5, 6, 4}, 2).equals(List.of(6, 5));
        assert kLargest(new int[]{1}, 0).isEmpty();
    }
}
```

```cpp
#include <cassert>
#include <functional>
#include <queue>
#include <vector>

std::vector<int> k_largest(const std::vector<int>& nums, std::size_t k) {
    // std::priority_queue is a MAX-heap. std::greater turns it into a min-heap.
    std::priority_queue<int, std::vector<int>, std::greater<>> heap;
    for (int x : nums) {
        heap.push(x);
        if (heap.size() > k) heap.pop();     // the weakest one goes
    }
    std::vector<int> out(heap.size());
    for (std::size_t i = out.size(); i > 0; --i) {
        out[i - 1] = heap.top();             // smallest first, so fill from the end
        heap.pop();
    }
    return out;
}

int main() {
    assert((k_largest({3, 2, 1, 5, 6, 4}, 2) == std::vector<int>{6, 5}));
    assert(k_largest({1}, 0).empty());
}
```

The defaults differ: Python and Java give the **smallest** first, C++ gives the **largest** first. Python 3.14 also has `heappush_max` and similar functions. In older versions, store negative numbers.

## Worked problem: Find Median from Data Stream
**Task.** Numbers arrive one by one. Return the median at any time.

**First idea.** Keep a sorted list. Binary search finds the place in O(log n), but making room for the number moves up to n others.

**Better.** The median needs only the middle. Keep the smaller half in a max-heap `low` and the larger half in a min-heap `high`. The middle is then at the two tops.

Two rules must always be true:
1. Every number in `low` is at most as large as every number in `high`.
2. `low` has the same size as `high`, or one more.

**The detail that matters.** Do not compare the new number with the tops. Send it **through** `low` into `high`. So rule 1 is always true. Then repair rule 2.

```python
import heapq

class MedianFinder:
    def __init__(self):
        self.low = []                            # max-heap: negative numbers
        self.high = []                           # min-heap

    def add(self, x: int) -> None:
        heapq.heappush(self.low, -x)
        heapq.heappush(self.high, -heapq.heappop(self.low))      # rule 1
        if len(self.high) > len(self.low):
            heapq.heappush(self.low, -heapq.heappop(self.high))  # rule 2

    def median(self) -> float:
        if len(self.low) > len(self.high):
            return -self.low[0]
        return (self.high[0] - self.low[0]) / 2  # low is negative

m = MedianFinder()
seen = []
for x in [5, 2, 8, 3, 9]:
    m.add(x)
    seen.append(m.median())
assert seen == [5, 3.5, 5, 4.0, 5]
```

| New number | low | high | Median |
|---|---|---|---|
| 5 | 5 | empty | 5 |
| 2 | 2 | 5 | 3.5 |
| 8 | 2, 5 | 8 | 5 |
| 3 | 2, 3 | 5, 8 | 4 |
| 9 | 2, 3, 5 | 8, 9 | 5 |

Cost: O(log n) to add, O(1) to read. **Follow-up:** if all numbers are between 0 and 100, use 101 counters. Adding is then O(1), and reading takes at most 101 steps.

## Worked problem: merge k sorted lists
**Task.** k sorted lists with n numbers in all. Return one sorted list.

The next number is always one of the k **first** numbers. So the heap holds one number of each list, not all n. After you take one, push the next number **of the same list**.

```python
import heapq

def merge(lists):
    heap = [(l[0], i, 0) for i, l in enumerate(lists) if l]   # (value, list, position)
    heapq.heapify(heap)
    out = []
    while heap:
        value, i, j = heap[0]
        out.append(value)
        if j + 1 < len(lists[i]):
            heapq.heapreplace(heap, (lists[i][j + 1], i, j + 1))
        else:
            heapq.heappop(heap)              # this list is finished
    return out

assert merge([[1, 4, 7], [2, 5], [3, 6, 8]]) == [1, 2, 3, 4, 5, 6, 7, 8]
assert merge([[], []]) == []
```

| In the heap | Take | From list | Push |
|---|---|---|---|
| 1, 2, 3 | 1 | 0 | 4 |
| 2, 3, 4 | 2 | 1 | 5 |
| 3, 4, 5 | 3 | 2 | 6 |
| 4, 5, 6 | 4 | 0 | 7 |
| 5, 6, 7 | 5 | 1 | nothing, list 1 is empty |
| 6, 7 | 6 | 2 | 8 |

Then 7 and 8 follow. Cost: O(n log k). With n in the heap it would be O(n log n).

## Traps
- **Ties in Python.** `(value, node)` compares the nodes when two values are equal, and that raises `TypeError`. Put a number between them: `(value, i, node)`.
- **`a - b` as a comparator in Java.** It overflows for large numbers. Write `Integer.compare(a, b)`.
- **Changing an item inside the heap.** The heap does not notice. Push a new entry, and skip the old one when it comes out. This is lazy deletion.
- **A heap printed as a list looks almost sorted.** It is not. Only the first place is guaranteed.
- **Building with n pushes** costs O(n log n). `heapify` costs O(n).

## Problems
Before you write, say two things: what is in the heap, and what its top means.

```problems
215 | Kth Largest Element in an Array | kth-largest-element-in-an-array | Medium core | A min-heap of size k is O(n log k). Quickselect with a random pivot is O(n) on average. | The numbers do not fit in memory.
347 | Top K Frequent Elements | top-k-frequent-elements | Medium core | Count, then a heap of size k, or buckets by frequency for O(n). | The same for an endless stream on many servers.
295 | Find Median from Data Stream | find-median-from-data-stream | Hard core | Two heaps: the smaller half as max-heap, the larger half as min-heap. Sizes differ by at most one. O(log n) per number. | All numbers are between 0 and 100.
621 | Task Scheduler | task-scheduler | Medium | The most frequent task sets the frame: (max - 1) · (n + 1) + tasks with that frequency. Never less than the number of tasks. O(n).
632 | Smallest Range Covering Elements from K Lists | smallest-range-covering-elements-from-k-lists | Hard | A heap with one number of each list. The range is from the smallest to the largest inside. Advance the list with the smallest. O(n log k).
```

```real
Where: Timers in event loops, schedulers, "top 10" lists, merging sorted files in databases (LSM compaction, external sort), Dijkstra in route planning.
Problem: A report sorted hundreds of millions of rows to show the 100 largest customers. It needed more memory than the machine had.
Fix: A heap of size 100 and one pass over the rows. Memory stays tiny, and each machine can compute its own 100. A last step merges these short lists.
Problem: A timer queue filled up with cancelled timers that waited for their time to pass.
Fix: Count the cancelled entries. When they are more than half, rebuild the heap without them.
```

@@lesson Backtracking: choose, go deeper, undo
Backtracking builds a solution step by step and takes back the last step when it leads nowhere. It is a DFS over all possible choices. The art is to see early that a path is hopeless.

## How to recognise it
- The task wants **all** solutions: all subsets, all orders, all ways to split.
- Or one solution under rules, as in Sudoku.
- The input is **small**. n up to about 20 allows 2ⁿ, and n up to about 10 allows n!.

If the task asks only for the **number** of ways or the best value, and n is large, it is usually dynamic programming.

| Task | Choices at each step | Next call starts at | Results |
|---|---|---|---|
| Subsets | Every later item | i + 1 | 2ⁿ |
| Combinations with a sum, each item once | Every later item that fits | i + 1 | up to 2ⁿ |
| The same, items may repeat | This item or a later one | i | depends on the target |
| Permutations | Every unused item | 0, with a `used` table | n! |

## Template: subsets with duplicates
One frame solves all four rows of the table. Only the start index and the skip rule change.

```python
def subsets(nums):
    nums = sorted(nums)                      # equal numbers stand together
    out, path = [], []

    def go(start):
        out.append(path[:])                  # a copy, or all results are the same list
        for i in range(start, len(nums)):
            if i > start and nums[i] == nums[i - 1]:
                continue                     # the same choice at the same level
            path.append(nums[i])             # choose
            go(i + 1)                        # go deeper
            path.pop()                       # undo

    go(0)
    return out

assert subsets([2, 1, 2]) == [[], [1], [1, 2], [1, 2, 2], [2], [2, 2]]
assert subsets([]) == [[]]
```

```java
import java.util.*;

public class Main {
    static List<List<Integer>> subsets(int[] input) {
        int[] nums = input.clone();
        Arrays.sort(nums);                                   // equal numbers stand together
        List<List<Integer>> out = new ArrayList<>();
        go(nums, 0, new ArrayList<>(), out);
        return out;
    }

    private static void go(int[] nums, int start, List<Integer> path, List<List<Integer>> out) {
        out.add(new ArrayList<>(path));                      // a copy
        for (int i = start; i < nums.length; i++) {
            if (i > start && nums[i] == nums[i - 1]) continue;   // same choice, same level
            path.add(nums[i]);                               // choose
            go(nums, i + 1, path, out);                      // go deeper
            path.removeLast();                               // undo (Java 21)
        }
    }

    public static void main(String[] args) {
        assert subsets(new int[]{2, 1, 2}).toString()
                .equals("[[], [1], [1, 2], [1, 2, 2], [2], [2, 2]]");
        assert subsets(new int[]{}).size() == 1;
    }
}
```

```cpp
#include <algorithm>
#include <cassert>
#include <vector>

using Ints = std::vector<int>;

void go(const Ints& nums, std::size_t start, Ints& path, std::vector<Ints>& out) {
    out.push_back(path);                                     // copies the path
    for (std::size_t i = start; i < nums.size(); ++i) {
        if (i > start && nums[i] == nums[i - 1]) continue;   // same choice, same level
        path.push_back(nums[i]);                             // choose
        go(nums, i + 1, path, out);                          // go deeper
        path.pop_back();                                     // undo
    }
}

std::vector<Ints> subsets(Ints nums) {
    std::sort(nums.begin(), nums.end());
    std::vector<Ints> out;
    Ints path;
    go(nums, 0, path, out);
    return out;
}

int main() {
    assert((subsets({2, 1, 2}) == std::vector<Ints>{{}, {1}, {1, 2}, {1, 2, 2}, {2}, {2, 2}}));
    assert(subsets({}).size() == 1);
}
```

**Why `i > start` and not `i > 0`?** At one level, the second 2 would start the same subsets as the first 2. So we skip it. One level deeper, it is the first choice (`i == start`), and there it is allowed. That gives `[1, 2, 2]`.

## The same frame for combinations and permutations

```python
def combination_sum(nums, target, reuse):
    nums, out, path = sorted(nums), [], []

    def go(start, left):
        if left == 0:
            out.append(path[:])
            return
        for i in range(start, len(nums)):
            if nums[i] > left:
                break                        # sorted: all later ones are too large as well
            if i > start and nums[i] == nums[i - 1]:
                continue
            path.append(nums[i])
            go(i if reuse else i + 1, left - nums[i])
            path.pop()

    go(0, target)
    return out

def permutations(nums):
    nums, out, path = sorted(nums), [], []
    used = [False] * len(nums)

    def go():
        if len(path) == len(nums):
            out.append(path[:])
            return
        for i in range(len(nums)):
            if used[i] or (i > 0 and nums[i] == nums[i - 1] and not used[i - 1]):
                continue                     # equal numbers only from left to right
            used[i] = True
            path.append(nums[i])
            go()
            path.pop()
            used[i] = False

    go()
    return out

assert combination_sum([2, 3, 6, 7], 7, reuse=True) == [[2, 2, 3], [7]]
assert combination_sum([1, 1, 2, 5], 3, reuse=False) == [[1, 2]]
assert permutations([1, 2, 1]) == [[1, 1, 2], [1, 2, 1], [2, 1, 1]]
```

The rule `not used[i - 1]` is a common follow-up question. It allows the second 1 only if the first 1 is already in the path. So the two equal numbers always appear in the same order, and each result comes once: 3 instead of 6.

## Worked problem: N-Queens
**Task.** Place n queens on an n × n board. No two may share a row, a column or a diagonal.

**First idea.** Try all ways to choose n cells. For n = 8 that is about 4.4 billion.

**Better.** Each row has exactly one queen, so choose a column **per row**. The check must be O(1). All cells on one diagonal have the same `row - col`, and on the other the same `row + col`. So three sets are enough.

Watch the search until the first solution.

```viz queens
```

```python
def solve(n: int):
    cols, down, up = set(), set(), set()
    queens, out = [], []

    def go(row):
        if row == n:
            out.append(queens[:])
            return
        for col in range(n):
            if col in cols or row - col in down or row + col in up:
                continue
            queens.append(col); cols.add(col); down.add(row - col); up.add(row + col)
            go(row + 1)
            queens.pop(); cols.remove(col); down.remove(row - col); up.remove(row + col)

    go(0)
    return out

assert solve(4) == [[1, 3, 0, 2], [2, 0, 3, 1]]
assert [len(solve(n)) for n in (1, 2, 3, 6, 8)] == [1, 0, 0, 4, 92]
```

The first solution for n = 4, step by step. The list shows the column of each queen, from row 0 down.

| Step | Queens | What happens |
|---|---|---|
| 1 | 0 | Row 0, first try |
| 2 | 0, 2 | Row 2 has no free column. Undo |
| 3 | 0, 3 | |
| 4 | 0, 3, 1 | Row 3 has no free column. Undo three times |
| 5 | 1 | Row 0, second try |
| 6 | 1, 3 | |
| 7 | 1, 3, 0 | |
| 8 | 1, 3, 0, 2 | Solution |

Cost: at most about n! paths, and far fewer because of the check. Memory O(n). A faster version uses three integers as bit masks instead of sets.

## Traps
- **Storing `path` instead of a copy.** At the end all results are the same empty list.
- **Undo does not mirror choose.** Everything you change before the call must be changed back after it, also on an early `return`.
- **Removing duplicates with a set at the end.** It works, but you still walk all the double paths. Skip them while you build.
- **`i > 0` in the skip rule for subsets.** You lose correct results such as `[2, 2]`.
- **Wrong cost.** Say the number of results times the cost of copying one: O(n · 2ⁿ) for subsets, O(n · n!) for permutations.

## Problems
For each one, answer three questions before you write: What do I choose? When do I stop? When can I give up early?

```problems
40 | Combination Sum II | combination-sum-ii | Medium core | Each number once: go to i + 1, and skip equal numbers at the same level, not in deeper ones.
46 | Permutations | permutations | Medium | Choose one of the unused numbers for each place. n! results.
22 | Generate Parentheses | generate-parentheses | Medium core | Add an opening bracket while some are left, and a closing one only while more are open than closed.
131 | Palindrome Partitioning | palindrome-partitioning | Medium | Cut every prefix that is a palindrome. A table of palindromes makes the check O(1).
79 | Word Search | word-search | Medium core | DFS from each cell. Mark the cell as used, and restore it on the way back.
51 | N-Queens | n-queens | Hard core | One queen per row. Three sets for columns and both diagonals make the check O(1).
282 | Expression Add Operators | expression-add-operators | Hard | Remember the last factor, because multiplication must undo it: value - last + last · x. Watch leading zeros and overflow.
```

```real
Where: Solvers for timetables and shifts, matching in regular expressions, package managers that search for versions that fit together, test generators.
Problem: A regular expression with nested repeats, such as `(a+)+$`, made a server hang on one short input. The engine tries every way to split the letters, which is exponential.
Fix: Write the pattern without nested repeats, limit the input length and the time, or use an engine without backtracking such as RE2.
Problem: A shift planner found no result in an hour for 30 people.
Fix: Fill the shift with the fewest possible people first, and check the rules after every choice. Dead ends then show up at the top of the tree. For large cases, use a constraint solver.
```

@@lesson Graphs with BFS and DFS
Many graph problems never say the word "graph". They show a grid, a list of words or a lock with four wheels. The first step is to say: what is a node, and what is an edge?

## How to recognise it
| The task says | Use |
|---|---|
| Fewest steps, and every step costs the same | BFS |
| Is there a path? How many regions? | DFS or BFS, both are right |
| Something spreads from several places at once | BFS that starts with all of them |
| Which cells can reach the border or the ocean? | Search backwards, from the border |
| Fewest changes from one state to another | BFS, where each state is a node |
| Can it be split into two groups? | Colour neighbours with two colours |
| Steps with different costs | Not BFS. See the lesson on shortest paths |

**Why is BFS the shortest?** It visits everything at distance 1 before anything at distance 2. So the first arrival is the best. DFS runs deep into one direction and can arrive by a long way first.

Run both on the same grid.

```viz bfsdfs
```

## Template: BFS from many starts
Rotting Oranges: a fresh orange rots one minute after a neighbour. 2 is rotten, 1 is fresh, 0 is empty. After how many minutes are all rotten?

One BFS per rotten orange would be slow and hard to combine. Put **all** of them into the queue at the start. It is as if one invisible node were connected to each of them.

```python
from collections import deque

def minutes(grid) -> int:
    rows, cols = len(grid), len(grid[0])
    queue, fresh = deque(), 0
    for r in range(rows):
        for c in range(cols):
            if grid[r][c] == 2:
                queue.append((r, c))
            elif grid[r][c] == 1:
                fresh += 1
    time = 0
    while queue and fresh:
        time += 1
        for _ in range(len(queue)):              # exactly one round
            r, c = queue.popleft()
            for nr, nc in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
                if 0 <= nr < rows and 0 <= nc < cols and grid[nr][nc] == 1:
                    grid[nr][nc] = 2             # mark now, not when it is taken out
                    fresh -= 1
                    queue.append((nr, nc))
    return -1 if fresh else time

assert minutes([[2, 1, 1], [1, 1, 0], [0, 1, 1]]) == 4
assert minutes([[2, 1, 1], [0, 1, 1], [1, 0, 1]]) == -1
assert minutes([[0, 2]]) == 0
```

```java
import java.util.*;

public class Main {
    private static final int[][] STEPS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};

    static int minutes(int[][] grid) {
        int rows = grid.length, cols = grid[0].length, fresh = 0, time = 0;
        Deque<int[]> queue = new ArrayDeque<>();
        for (int r = 0; r < rows; r++)
            for (int c = 0; c < cols; c++) {
                if (grid[r][c] == 2) queue.add(new int[]{r, c});
                else if (grid[r][c] == 1) fresh++;
            }
        while (!queue.isEmpty() && fresh > 0) {
            time++;
            for (int left = queue.size(); left > 0; left--) {     // exactly one round
                int[] cell = queue.poll();
                for (int[] s : STEPS) {
                    int r = cell[0] + s[0], c = cell[1] + s[1];
                    if (r < 0 || r >= rows || c < 0 || c >= cols || grid[r][c] != 1) continue;
                    grid[r][c] = 2;                               // mark now
                    fresh--;
                    queue.add(new int[]{r, c});
                }
            }
        }
        return fresh > 0 ? -1 : time;
    }

    public static void main(String[] args) {
        assert minutes(new int[][]{{2, 1, 1}, {1, 1, 0}, {0, 1, 1}}) == 4;
        assert minutes(new int[][]{{2, 1, 1}, {0, 1, 1}, {1, 0, 1}}) == -1;
        assert minutes(new int[][]{{0, 2}}) == 0;
    }
}
```

```cpp
#include <array>
#include <cassert>
#include <queue>
#include <utility>
#include <vector>

int minutes(std::vector<std::vector<int>> grid) {
    const int rows = static_cast<int>(grid.size()), cols = static_cast<int>(grid[0].size());
    constexpr std::array<std::pair<int, int>, 4> steps{{{1, 0}, {-1, 0}, {0, 1}, {0, -1}}};
    std::queue<std::pair<int, int>> queue;
    int fresh = 0, time = 0;
    for (int r = 0; r < rows; ++r)
        for (int c = 0; c < cols; ++c) {
            if (grid[r][c] == 2) queue.emplace(r, c);
            else if (grid[r][c] == 1) ++fresh;
        }
    while (!queue.empty() && fresh > 0) {
        ++time;
        for (std::size_t left = queue.size(); left > 0; --left) {   // exactly one round
            auto [r, c] = queue.front();
            queue.pop();
            for (auto [dr, dc] : steps) {
                int nr = r + dr, nc = c + dc;
                if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || grid[nr][nc] != 1) continue;
                grid[nr][nc] = 2;                                   // mark now
                --fresh;
                queue.emplace(nr, nc);
            }
        }
    }
    return fresh > 0 ? -1 : time;
}

int main() {
    assert(minutes({{2, 1, 1}, {1, 1, 0}, {0, 1, 1}}) == 4);
    assert(minutes({{2, 1, 1}, {0, 1, 1}, {1, 0, 1}}) == -1);
    assert(minutes({{0, 2}}) == 0);
}
```

| Minute | New rotten cells (row, column) | Fresh left |
|---|---|---|
| 0 | (0, 0) from the start | 6 |
| 1 | (1, 0), (0, 1) | 4 |
| 2 | (1, 1), (0, 2) | 2 |
| 3 | (2, 1) | 1 |
| 4 | (2, 2) | 0 |

Cost: O(rows · cols), because each cell enters the queue at most once.

## Worked problem: Word Ladder
**Task.** Go from "hit" to "cog". Change one letter at a time, and each word on the way must be in the list `hot, dot, dog, lot, log, cog`. How many words does the shortest way have?

**Nodes and edges.** Each word is a node. Two words are connected if they differ in one letter. We want the fewest steps, so it is BFS.

**First idea.** Compare every pair of words to find the edges: O(n² · L). With 5,000 words that is 12.5 million pairs.

**Better.** Group the words by **patterns**. "hot" belongs to `*ot`, `h*t` and `ho*`. All words in one group are neighbours. Building the groups costs O(n · L²): n words, L patterns each, and L letters to copy.

```python
from collections import defaultdict, deque

def ladder_length(begin: str, end: str, words: list[str]) -> int:
    if end not in words:
        return 0
    groups = defaultdict(list)
    for w in words:
        for i in range(len(w)):
            groups[w[:i] + "*" + w[i + 1:]].append(w)

    queue, seen = deque([(begin, 1)]), {begin}
    while queue:
        word, length = queue.popleft()
        if word == end:
            return length
        for i in range(len(word)):
            key = word[:i] + "*" + word[i + 1:]
            for nxt in groups.pop(key, ()):      # a group is needed only once
                if nxt not in seen:
                    seen.add(nxt)
                    queue.append((nxt, length + 1))
    return 0

words = ["hot", "dot", "dog", "lot", "log", "cog"]
assert ladder_length("hit", "cog", words) == 5
assert ladder_length("hit", "cog", words[:-1]) == 0
```

| Words so far | New words in this round |
|---|---|
| 1 | hit |
| 2 | hot |
| 3 | dot, lot |
| 4 | dog, log |
| 5 | cog |

**Faster: from both ends.** If each word has b new neighbours and the way has d steps, one BFS sees about b^d words. Two searches that meet in the middle see about 2 · b^(d/2). Always extend the smaller side.

## Traps
- **Marking too late.** Mark a node when it goes **into** the queue. If you mark it when it comes out, the same node is added many times, and the queue can grow very large.
- **DFS for the shortest way.** It finds a way, not the shortest one.
- **Recursion in a big grid.** A 300 × 300 grid full of land can be 90,000 calls deep. Python and Java overflow. Use a queue or your own stack.
- **Only one start.** A graph may have several parts. Loop over all nodes, for example in Is Graph Bipartite.
- **`list.pop(0)` as a queue** in Python costs O(n) each time. Use `deque`.
- **Changing the input.** Marking in the grid saves memory. Ask if it is allowed.

## Problems
Say first what a node is, what an edge is, and whether each edge costs the same.

```problems
200 | Number of Islands | number-of-islands | Medium core | Each unvisited land cell starts one DFS or BFS that marks its island. O(rows · cols). | The map does not fit in memory, or land is added over time.
994 | Rotting Oranges | rotting-oranges | Medium core | BFS from all rotten oranges at the same time. The number of rounds is the time. O(rows · cols).
417 | Pacific Atlantic Water Flow | pacific-atlantic-water-flow | Medium | Turn it around: walk uphill from each ocean, and take the cells that both reach. O(rows · cols).
127 | Word Ladder | word-ladder | Hard core | Words are nodes. Find neighbours through patterns such as h*t. BFS, best from both ends. O(n L²). | Return all shortest paths.
815 | Bus Routes | bus-routes | Hard | Do BFS over bus routes, not over stops. Mark routes as used. Cost is the sum of all route lengths.
```

```real
Where: Web crawlers, "people you may know", network discovery, garbage collectors that mark reachable objects, the fill tool in image editors.
Problem: A crawler marked a page as seen only after the download. Popular pages were linked from many places, so they were in the queue hundreds of times and were downloaded again and again.
Fix: Mark the address when it goes into the queue, after bringing it into one standard form. With many workers, "check and mark" must be one atomic step, for example `SADD` in Redis, which reports whether the item was new.
```

@@lesson Topological sort and union-find
Two tools for two questions. Topological sort: in which order can I do things that depend on each other? Union-find: do these two belong together, while new connections keep arriving?

## How to recognise it
| The task says | Use |
|---|---|
| "Before", "requires", "depends on" | Topological sort |
| Is there a cycle in a **directed** graph? | Topological sort, or DFS with three colours |
| Longest chain in a graph without cycles | Topological order, then dynamic programming |
| Connected parts, and edges are only **added** | Union-find |
| Which edge closes a cycle in an **undirected** graph? | Union-find |
| Which single edge cuts the network in two? | Tarjan, bridges |

## Template: topological sort (Kahn)
Count for each node how many requirements are still open. Take those with zero. Each one that you take closes requirements of others.

```python
from collections import deque

def order(n: int, edges: list[tuple[int, int]]) -> list[int]:
    """edges: (a, b) means a comes before b. Returns [] if there is a cycle."""
    after = [[] for _ in range(n)]
    open_ = [0] * n
    for a, b in edges:
        after[a].append(b)
        open_[b] += 1
    queue = deque(i for i in range(n) if open_[i] == 0)
    out = []
    while queue:
        a = queue.popleft()
        out.append(a)
        for b in after[a]:
            open_[b] -= 1
            if open_[b] == 0:
                queue.append(b)
    return out if len(out) == n else []      # some never got free: a cycle

assert order(4, [(0, 1), (0, 2), (1, 3), (2, 3)]) == [0, 1, 2, 3]
assert order(2, [(0, 1), (1, 0)]) == []
```

```java
import java.util.*;

public class Main {
    /** edges: {a, b} means a comes before b. Returns an empty list if there is a cycle. */
    static List<Integer> order(int n, int[][] edges) {
        List<List<Integer>> after = new ArrayList<>();
        for (int i = 0; i < n; i++) after.add(new ArrayList<>());
        int[] open = new int[n];
        for (int[] e : edges) {
            after.get(e[0]).add(e[1]);
            open[e[1]]++;
        }
        Deque<Integer> queue = new ArrayDeque<>();
        for (int i = 0; i < n; i++) if (open[i] == 0) queue.add(i);
        List<Integer> out = new ArrayList<>();
        while (!queue.isEmpty()) {
            int a = queue.poll();
            out.add(a);
            for (int b : after.get(a)) if (--open[b] == 0) queue.add(b);
        }
        return out.size() == n ? out : List.of();     // some never got free: a cycle
    }

    public static void main(String[] args) {
        assert order(4, new int[][]{{0, 1}, {0, 2}, {1, 3}, {2, 3}}).equals(List.of(0, 1, 2, 3));
        assert order(2, new int[][]{{0, 1}, {1, 0}}).isEmpty();
    }
}
```

```cpp
#include <cassert>
#include <queue>
#include <utility>
#include <vector>

// edges: {a, b} means a comes before b. Returns an empty vector if there is a cycle.
std::vector<int> order(int n, const std::vector<std::pair<int, int>>& edges) {
    std::vector<std::vector<int>> after(n);
    std::vector<int> open(n, 0);
    for (auto [a, b] : edges) {
        after[a].push_back(b);
        ++open[b];
    }
    std::queue<int> queue;
    for (int i = 0; i < n; ++i)
        if (open[i] == 0) queue.push(i);
    std::vector<int> out;
    while (!queue.empty()) {
        int a = queue.front();
        queue.pop();
        out.push_back(a);
        for (int b : after[a])
            if (--open[b] == 0) queue.push(b);
    }
    if (static_cast<int>(out.size()) != n) out.clear();   // some never got free: a cycle
    return out;
}

int main() {
    assert((order(4, {{0, 1}, {0, 2}, {1, 3}, {2, 3}}) == std::vector<int>{0, 1, 2, 3}));
    assert(order(2, {{0, 1}, {1, 0}}).empty());
}
```

Cost: O(V + E), where V is the number of nodes and E the number of edges. If the queue holds more than one node at some moment, there is more than one correct order. All nodes in the queue at the same time could run in parallel.

## Worked problem: Alien Dictionary
**Task.** The words `wrt, wrf, er, ett, rftt` are sorted by an unknown alphabet. Find the order of the letters.

**The key.** Only **neighbouring** words matter, and in each pair only the **first different** letter. It gives one edge. The letters after it say nothing.

```python
from collections import deque

def alien_order(words: list[str]) -> str:
    after = {c: set() for w in words for c in w}      # every letter, also without edges
    open_ = dict.fromkeys(after, 0)
    for first, second in zip(words, words[1:]):
        for a, b in zip(first, second):
            if a != b:
                if b not in after[a]:                 # count each edge only once
                    after[a].add(b)
                    open_[b] += 1
                break                                 # the rest says nothing
        else:
            if len(first) > len(second):              # "abc" before "ab" is impossible
                return ""
    queue = deque(c for c in open_ if open_[c] == 0)
    out = []
    while queue:
        a = queue.popleft()
        out.append(a)
        for b in after[a]:
            open_[b] -= 1
            if open_[b] == 0:
                queue.append(b)
    return "".join(out) if len(out) == len(after) else ""

assert alien_order(["wrt", "wrf", "er", "ett", "rftt"]) == "wertf"
assert alien_order(["z", "x", "z"]) == ""
assert alien_order(["abc", "ab"]) == ""
```

| Pair | First difference | Edge |
|---|---|---|
| wrt, wrf | t and f | t before f |
| wrf, er | w and e | w before e |
| er, ett | r and t | r before t |
| ett, rftt | e and r | e before r |

Only w has no open requirement. Taking w frees e, then r, t and f. Result: **wertf**.

## Template: union-find
Each group is a tree, and its root is the name of the group. Two improvements make it nearly O(1) per step: hang the **smaller** tree under the larger one, and **shorten** the path during every search.

```python
class UnionFind:
    def __init__(self, n: int):
        self.parent = list(range(n))
        self.size = [1] * n
        self.groups = n

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]   # jump over one: shorter path
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> bool:
        a, b = self.find(a), self.find(b)
        if a == b:
            return False                                   # this edge closes a cycle
        if self.size[a] < self.size[b]:
            a, b = b, a
        self.parent[b] = a
        self.size[a] += self.size[b]
        self.groups -= 1
        return True

def redundant(edges):
    uf = UnionFind(len(edges) + 1)
    for a, b in edges:
        if not uf.union(a, b):
            return [a, b]

assert redundant([[1, 2], [2, 3], [3, 4], [1, 4], [1, 5]]) == [1, 4]
```

```java
public class Main {
    static class UnionFind {
        private final int[] parent, size;
        int groups;

        UnionFind(int n) {
            parent = new int[n];
            size = new int[n];
            groups = n;
            for (int i = 0; i < n; i++) { parent[i] = i; size[i] = 1; }
        }

        int find(int x) {
            while (parent[x] != x) {
                parent[x] = parent[parent[x]];        // jump over one: shorter path
                x = parent[x];
            }
            return x;
        }

        boolean union(int a, int b) {
            a = find(a);
            b = find(b);
            if (a == b) return false;                 // this edge closes a cycle
            if (size[a] < size[b]) { int t = a; a = b; b = t; }
            parent[b] = a;
            size[a] += size[b];
            groups--;
            return true;
        }
    }

    public static void main(String[] args) {
        UnionFind uf = new UnionFind(5);
        assert uf.union(0, 1) && uf.union(1, 2) && !uf.union(0, 2);
        assert uf.groups == 3 && uf.find(0) == uf.find(2) && uf.find(3) != uf.find(4);
    }
}
```

```cpp
#include <cassert>
#include <numeric>
#include <utility>
#include <vector>

class UnionFind {
    std::vector<int> parent_, size_;
    int groups_;
public:
    explicit UnionFind(int n) : parent_(n), size_(n, 1), groups_(n) {
        std::iota(parent_.begin(), parent_.end(), 0);
    }
    int find(int x) {
        while (parent_[x] != x) {
            parent_[x] = parent_[parent_[x]];         // jump over one: shorter path
            x = parent_[x];
        }
        return x;
    }
    bool unite(int a, int b) {                        // "union" is a keyword in C++
        a = find(a);
        b = find(b);
        if (a == b) return false;                     // this edge closes a cycle
        if (size_[a] < size_[b]) std::swap(a, b);
        parent_[b] = a;
        size_[a] += size_[b];
        --groups_;
        return true;
    }
    int groups() const { return groups_; }
};

int main() {
    UnionFind uf(5);
    bool first = uf.unite(0, 1), second = uf.unite(1, 2), third = uf.unite(0, 2);
    assert(first && second && !third);
    assert(uf.groups() == 3 && uf.find(0) == uf.find(2) && uf.find(3) != uf.find(4));
}
```

Union-find cannot remove an edge. If edges are only deleted, read the story backwards: start at the end and add them.

## Bridges: which edge must not fail?
In Critical Connections in a Network, we look for edges whose loss cuts the network. Tarjan needs one DFS. `time` is when a node was first seen. `low` is the earliest node that its subtree can reach **without** the edge to its parent. If a child cannot reach its parent or anything earlier, the edge between them is a bridge.

```python
def bridges(n: int, edges: list[tuple[int, int]]) -> list[tuple[int, int]]:
    near = [[] for _ in range(n)]
    for a, b in edges:
        near[a].append(b)
        near[b].append(a)
    time, low, out, clock = [-1] * n, [0] * n, [], 0

    def dfs(u, parent):
        nonlocal clock
        time[u] = low[u] = clock
        clock += 1
        for v in near[u]:
            if v == parent:
                continue
            if time[v] == -1:
                dfs(v, u)
                low[u] = min(low[u], low[v])
                if low[v] > time[u]:              # v's side has no other way back
                    out.append((u, v))
            else:
                low[u] = min(low[u], time[v])     # an edge back to an earlier node

    for u in range(n):
        if time[u] == -1:
            dfs(u, -1)
    return out

assert bridges(5, [(0, 1), (1, 2), (2, 0), (1, 3), (3, 4)]) == [(3, 4), (1, 3)]
```

| Node | 0 | 1 | 2 | 3 | 4 |
|---|---|---|---|---|---|
| time | 0 | 1 | 2 | 3 | 4 |
| low | 0 | 0 | 0 | 3 | 4 |

Nodes 0, 1 and 2 form a circle, so all three reach time 0. Node 3 reaches only itself: `low[3] = 3` is larger than `time[1] = 1`. So 1 to 3 is a bridge, and 3 to 4 as well.

## Traps
- **The direction of the edge.** Course Schedule gives `[a, b]` as "b before a". Read it twice.
- **Forgetting nodes without edges.** They belong into the order too.
- **Counting the same edge twice** in Alien Dictionary. The number of open requirements then never gets to zero.
- **Comparing `parent[a] == parent[b]`.** Compare the **roots**: `find(a) == find(b)`.
- **Union-find for a directed cycle.** It ignores directions and gives wrong answers.
- **Two parallel edges** between the same nodes. The bridge code above skips the parent by node. Then it must skip by edge number.
- **Deep recursion.** A network of 100,000 nodes in a line breaks the recursive DFS in Python.

## Problems
Learn both templates by heart. They are short, and they are the same in every problem below.

```problems
207 | Course Schedule | course-schedule | Medium core | Kahn: take courses with no open requirement. If some remain at the end, there is a cycle. O(V + E).
210 | Course Schedule II | course-schedule-ii | Medium | The order in which Kahn takes the courses is the answer. O(V + E).
269 | Alien Dictionary | alien-dictionary | Hard core premium | Compare neighbouring words: the first different letter gives an edge. A longer word before its own prefix is invalid. Then a topological sort.
329 | Longest Increasing Path in a Matrix | longest-increasing-path-in-a-matrix | Hard core | Edges go only to larger cells, so there is no cycle: DFS with memory. O(rows · cols).
684 | Redundant Connection | redundant-connection | Medium core | The first edge whose two ends already have the same root closes the cycle. Nearly O(n).
721 | Accounts Merge | accounts-merge | Medium core | Join accounts through a map from email to account. Then collect the emails by root. O(n log n) for sorting.
1192 | Critical Connections in a Network | critical-connections-in-a-network | Hard core | Tarjan: an edge is critical if the child cannot reach the parent or above without it: low[child] > time[parent]. O(V + E).
```

```real
Where: Build tools (Make, Bazel), package managers, the order of database migrations, workflow engines such as Airflow, recalculation in spreadsheets.
Problem: Services were started in a fixed list. After a new dependency was added, two services waited for each other, and the start hung without a message.
Fix: Compute the order from the declared dependencies, and check for cycles in CI. When Kahn stops early, the nodes that remain contain the cycle: print them.
Problem: Duplicate customer records had to be joined by email, phone or address. Comparing all pairs was impossible.
Fix: Group the records by each value and join them with union-find. But one shared company phone number joined thousands of strangers, so very common values must be left out.
```

@@lesson Shortest paths and minimum spanning trees
BFS is right while every step costs the same. As soon as steps have different costs, the question is: which algorithm does this graph allow?

## How to recognise it
| The graph | Algorithm | Cost |
|---|---|---|
| All steps cost the same | BFS | O(V + E) |
| Costs are only 0 or 1 | BFS with a deque: 0 to the front, 1 to the back | O(V + E) |
| Costs are not negative | Dijkstra with a heap | O(E log V) |
| Negative costs, or a limit on the number of steps | Bellman-Ford | O(V · E), or O(k · E) with a limit |
| No cycles | Topological order, also with negative costs | O(V + E) |
| Between all pairs, up to a few hundred nodes | Floyd-Warshall | O(V³) |
| Connect everything as cheaply as possible | Minimum spanning tree: Prim or Kruskal | O(E log V) |

The cost of a path need not be a sum. "The smallest possible largest step" works with Dijkstra too: use `max` instead of plus. The condition is that a path never gets better when it gets longer.

## Template: Dijkstra
Take the nearest open node. Its distance is final, because every other way would go through a node that is already farther away. That argument needs costs that are **not negative**.

Watch what is in the heap, and when a number becomes final.

```viz dijkstra
```

```python
import heapq
from math import inf

def dijkstra(n: int, edges: list[tuple[int, int, int]], start: int) -> list[float]:
    near = [[] for _ in range(n)]
    for a, b, cost in edges:
        near[a].append((b, cost))
    dist = [inf] * n
    dist[start] = 0
    heap = [(0, start)]
    while heap:
        d, a = heapq.heappop(heap)
        if d > dist[a]:                      # an old entry: we know a better way
            continue
        for b, cost in near[a]:
            if d + cost < dist[b]:
                dist[b] = d + cost
                heapq.heappush(heap, (dist[b], b))
    return dist

edges = [(0, 1, 4), (0, 2, 1), (2, 1, 2), (2, 3, 7), (1, 3, 3)]
assert dijkstra(4, edges, 0) == [0, 3, 1, 6]
assert dijkstra(2, [], 0) == [0, inf]
```

```java
import java.util.*;

public class Main {
    record Edge(int to, int cost) {}
    record Entry(long dist, int node) {}

    static long[] dijkstra(int n, int[][] edges, int start) {
        List<List<Edge>> near = new ArrayList<>();
        for (int i = 0; i < n; i++) near.add(new ArrayList<>());
        for (int[] e : edges) near.get(e[0]).add(new Edge(e[1], e[2]));
        long[] dist = new long[n];
        Arrays.fill(dist, Long.MAX_VALUE);
        dist[start] = 0;
        PriorityQueue<Entry> heap = new PriorityQueue<>(Comparator.comparingLong(Entry::dist));
        heap.add(new Entry(0, start));
        while (!heap.isEmpty()) {
            Entry e = heap.poll();
            if (e.dist() > dist[e.node()]) continue;          // an old entry
            for (Edge x : near.get(e.node())) {
                long d = e.dist() + x.cost();
                if (d < dist[x.to()]) {
                    dist[x.to()] = d;
                    heap.add(new Entry(d, x.to()));
                }
            }
        }
        return dist;
    }

    public static void main(String[] args) {
        int[][] edges = {{0, 1, 4}, {0, 2, 1}, {2, 1, 2}, {2, 3, 7}, {1, 3, 3}};
        assert Arrays.equals(dijkstra(4, edges, 0), new long[]{0, 3, 1, 6});
    }
}
```

```cpp
#include <cassert>
#include <functional>
#include <limits>
#include <queue>
#include <utility>
#include <vector>

struct Edge { int from, to, cost; };

std::vector<long long> dijkstra(int n, const std::vector<Edge>& edges, int start) {
    std::vector<std::vector<std::pair<int, int>>> near(n);
    for (const Edge& e : edges) near[e.from].emplace_back(e.to, e.cost);
    std::vector<long long> dist(n, std::numeric_limits<long long>::max());
    dist[start] = 0;
    using Entry = std::pair<long long, int>;                  // (distance, node)
    std::priority_queue<Entry, std::vector<Entry>, std::greater<>> heap;
    heap.emplace(0, start);
    while (!heap.empty()) {
        auto [d, a] = heap.top();
        heap.pop();
        if (d > dist[a]) continue;                            // an old entry
        for (auto [b, cost] : near[a]) {
            if (d + cost < dist[b]) {
                dist[b] = d + cost;
                heap.emplace(dist[b], b);
            }
        }
    }
    return dist;
}

int main() {
    std::vector<Edge> edges{{0, 1, 4}, {0, 2, 1}, {2, 1, 2}, {2, 3, 7}, {1, 3, 3}};
    assert((dijkstra(4, edges, 0) == std::vector<long long>{0, 3, 1, 6}));
}
```

The same graph with names: A = 0, B = 1, C = 2, D = 3.

| Take | Better distances | Heap after it |
|---|---|---|
| A, 0 | B = 4, C = 1 | C 1, B 4 |
| C, 1 | B = 3, D = 8 | B 3, B 4, D 8 |
| B, 3 | D = 6 | B 4, D 6, D 8 |
| B, 4 | Old entry, skip | D 6, D 8 |
| D, 6 | none | D 8 |
| D, 8 | Old entry, skip | empty |

B is in the heap twice. The heaps in the standard libraries cannot lower a value, so we add a second entry and skip the old one later.

## Worked problem: Cheapest Flights Within K Stops
**Task.** Find the cheapest price from 0 to 3 with at most k stops between them. The flights: 0 to 1 costs 1, 1 to 2 costs 1, 2 to 3 costs 1, 0 to 2 costs 5, 1 to 3 costs 9.

**Why plain Dijkstra fails.** It keeps only the cheapest way to each city. For k = 1 it finds city 2 for 2 units with one stop, and forgets the way for 5 units **without** a stop. But the cheap way has no stop left to go on to city 3, and the expensive one has.

**Better.** Bellman-Ford in rounds. After round r we know the cheapest prices with at most r flights. k stops are k + 1 flights, so do k + 1 rounds.

```python
from math import inf

def cheapest(n, flights, src, dst, k):
    price = [inf] * n
    price[src] = 0
    for _ in range(k + 1):
        before = price[:]                    # only prices of the last round
        for a, b, cost in flights:
            price[b] = min(price[b], before[a] + cost)
    return -1 if price[dst] == inf else price[dst]

flights = [(0, 1, 1), (1, 2, 1), (2, 3, 1), (0, 2, 5), (1, 3, 9)]
assert [cheapest(4, flights, 0, 3, k) for k in (0, 1, 2)] == [-1, 6, 3]
```

| Round (flights) | City 0 | City 1 | City 2 | City 3 |
|---|---|---|---|---|
| Start | 0 | none | none | none |
| 1 | 0 | 1 | 5 | none |
| 2 | 0 | 1 | 2 | 6 |
| 3 | 0 | 1 | 2 | 3 |

**The detail that matters: the copy.** Without `before`, one round can use a price that was improved in the same round. With the flights in the order above, the first round already gives 3 for city 3. That way uses three flights, not one.

For k = 1 the answer is 6: the way over city 2 for 5 + 1. It uses exactly the price for city 2 that Dijkstra would have thrown away.

Bellman-Ford also finds **negative cycles**. After V - 1 rounds nothing may change any more. If one more round still improves a price, there is a cycle that gets cheaper for ever.

## Minimum spanning tree
**Task.** Connect all points with the smallest total cost. This is not a shortest path: the way between two points in the result may be long.

**Kruskal:** sort all edges, and take each one that joins two different groups (union-find). Good for few edges. **Prim:** grow one tree, and always add the nearest point outside. When every point is connected to every other, Prim without a heap is best.

```python
from math import inf

def connect_all(points) -> int:
    n, total = len(points), 0
    best = [inf] * n                         # distance from each point to the tree
    best[0] = 0
    outside = set(range(n))
    while outside:
        a = min(outside, key=lambda i: best[i])
        outside.remove(a)
        total += best[a]
        for b in outside:
            d = abs(points[a][0] - points[b][0]) + abs(points[a][1] - points[b][1])
            best[b] = min(best[b], d)        # to the tree, not to the start
    return total

assert connect_all([[0, 0], [2, 2], [3, 10], [5, 2], [7, 0]]) == 20
```

Here n points have about n²/2 edges. Prim costs O(n²). Kruskal would have to sort all of them: O(n² log n).

Compare the marked line with Dijkstra. Dijkstra stores the distance **from the start**, Prim the distance **to the tree**. That is the only difference.

## Traps
- **Negative costs with Dijkstra.** The result can be wrong, and no error tells you.
- **No check for old entries.** The answer stays right, but nodes are worked on again and again.
- **Marking a node as finished when it is pushed.** In BFS that is right. In Dijkstra a better way can still come. It is final only when it is **taken**.
- **Overflow.** `Integer.MAX_VALUE + cost` is negative. Use `long`, or test for infinity first.
- **Undirected graphs.** Add each edge in both directions.
- **Floyd-Warshall loops.** The node in the middle must be the **outer** loop.

## Problems
First name the row of the table at the top. Then write.

```problems
743 | Network Delay Time | network-delay-time | Medium core | Dijkstra with a heap. Skip entries that are older than the best known distance. O(E log V). | One edge has a negative weight. What now?
787 | Cheapest Flights Within K Stops | cheapest-flights-within-k-stops | Medium core | Bellman-Ford with k + 1 rounds, each from a copy of the last round. Plain Dijkstra drops a path that costs more but has fewer stops.
1631 | Path With Minimum Effort | path-with-minimum-effort | Medium core | The cost of a path is its largest step. Dijkstra with max instead of plus, or binary search with BFS. O(cells log cells).
1584 | Min Cost to Connect All Points | min-cost-to-connect-all-points | Medium | Minimum spanning tree. All points are connected, so Prim without a heap is best: O(n²).
332 | Reconstruct Itinerary | reconstruct-itinerary | Hard | Use every ticket exactly once: an Euler path. Hierholzer adds an airport when it has no tickets left, then reverses. O(E log E).
```

```real
Where: Maps and navigation, routing inside networks (OSPF uses Dijkstra), prices with changes of plane or currency, planning of cables and pipes.
Problem: A route service ran Dijkstra over a whole country for each request. Every search looked at millions of crossings before it reached the goal.
Fix: A* adds an estimate of the distance that is left, such as the straight line, and so searches towards the goal. It stays correct while the estimate is never too high. Large map services also compute shortcuts between important crossings before any request comes.
Problem: Costs that change with the time of day made stored routes wrong.
Fix: Keep the shortcuts for the fixed part of the network, and update only the costs of the areas that changed.
```

@@lesson Dynamic programming 1: one sequence, one number per place
Dynamic programming is recursion that does not solve the same small problem twice. The hard part is not the table. It is the sentence that says what one cell means.

## How to recognise it
- The task asks for the **best value**, the **number of ways**, or **possible or not**. If it asks for all solutions, it is usually backtracking.
- At each step you have a **choice**, and the choice changes what is left.
- The same rest comes up again on different ways. For coins, 6 - 1 - 3 and 6 - 3 - 1 both leave 2.
- A greedy rule looks good, but you find a small example where it fails.

| The task says | A cell means |
|---|---|
| Best result up to here, take or skip | Best for the first i items |
| Fewest coins, squares, steps | Best for amount a |
| Best part that ends here | Best that **ends at** i. The answer is the maximum of all cells |
| Can the text be split | Is the prefix of length i possible |

## Coin Change in five steps
**Task.** Fewest coins for an amount, each coin as often as you like. Coins 1, 3, 4 and amount 6. Greedy takes 4 + 1 + 1, three coins. The best is 3 + 3.

1. **Say what a cell means.** `best(a)` is the fewest coins that sum to exactly a.
2. **Write the choice.** The last coin is some c. So `best(a) = 1 + min(best(a - c))` over all coins c <= a.
3. **Write the start.** `best(0) = 0`. An amount that cannot be reached is infinity, not 0 and not -1.
4. **Remember results.** The plain recursion is exponential. With a cache, each amount is solved once: O(amount · coins).
5. **Turn it around.** Fill a table from small to large. Now there is no recursion limit. Then ask which cells are still needed, and drop the others.

Here are step 4 and step 5 side by side:

```python
from functools import cache
from math import inf

def coins_memo(coins, amount):
    @cache
    def best(a):                                   # fewest coins for exactly a
        if a == 0:
            return 0
        return min((1 + best(a - c) for c in coins if c <= a), default=inf)
    r = best(amount)                               # deep recursion for a large amount
    return -1 if r == inf else r

def coins_table(coins, amount):
    dp = [0] + [inf] * amount
    for a in range(1, amount + 1):
        for c in coins:
            if c <= a:
                dp[a] = min(dp[a], dp[a - c] + 1)
    return -1 if dp[amount] == inf else dp[amount]

for f in (coins_memo, coins_table):
    assert f((1, 3, 4), 6) == 2
    assert f((2,), 3) == -1
    assert f((5,), 0) == 0
```

```java
import java.util.*;

public class Main {
    static int coins(int[] coins, int amount) {
        int none = amount + 1;                     // more than any real answer, and safe to add 1
        int[] dp = new int[amount + 1];
        Arrays.fill(dp, none);
        dp[0] = 0;
        for (int a = 1; a <= amount; a++)
            for (int c : coins)
                if (c <= a) dp[a] = Math.min(dp[a], dp[a - c] + 1);
        return dp[amount] == none ? -1 : dp[amount];
    }

    public static void main(String[] args) {
        assert coins(new int[]{1, 3, 4}, 6) == 2;
        assert coins(new int[]{2}, 3) == -1;
        assert coins(new int[]{5}, 0) == 0;
    }
}
```

```cpp
#include <algorithm>
#include <cassert>
#include <vector>

int coins(const std::vector<int>& coins, int amount) {
    const int none = amount + 1;                   // more than any real answer
    std::vector<int> dp(amount + 1, none);
    dp[0] = 0;
    for (int a = 1; a <= amount; ++a)
        for (int c : coins)
            if (c <= a) dp[a] = std::min(dp[a], dp[a - c] + 1);
    return dp[amount] == none ? -1 : dp[amount];
}

int main() {
    assert(coins({1, 3, 4}, 6) == 2);
    assert(coins({2}, 3) == -1);
    assert(coins({5}, 0) == 0);
}
```

| Amount | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|---|
| Fewest coins | 0 | 1 | 2 | 1 | 1 | 2 | 2 |

**Less memory.** Coin Change needs cells far back, so the table stays. House Robber needs only the last two cells, so two variables replace the whole table:

```python
def rob(money):
    before, last = 0, 0                 # best without the last house, best with all so far
    for m in money:
        before, last = last, max(last, before + m)
    return last

assert rob([2, 7, 9, 3, 1]) == 12
assert rob([]) == 0
```

## Worked problem: Longest Increasing Subsequence
**First solution.** `dp[i]` is the longest rising sequence that **ends at** i. Look at all smaller values before it: O(n²). For n = 100,000 this is too slow.

**Better.** For each length, keep only the **smallest last value**. A smaller end is never worse, because more numbers can follow it. This list `tails` is always sorted, so the right place for a new number is found by binary search.

```python
from bisect import bisect_left

def lis(nums):
    tails = []                          # tails[k]: smallest end of a sequence of length k + 1
    for x in nums:
        k = bisect_left(tails, x)
        if k == len(tails):
            tails.append(x)             # x makes the longest one longer
        else:
            tails[k] = x                # the same length, but a smaller end
    return len(tails)

assert lis([10, 9, 2, 5, 3, 7, 101, 18]) == 4
assert lis([7, 7, 7]) == 1
```

| Number | Place | tails after it |
|---|---|---|
| 10 | 0 | 10 |
| 9 | 0 | 9 |
| 2 | 0 | 2 |
| 5 | 1 | 2, 5 |
| 3 | 1 | 2, 3 |
| 7 | 2 | 2, 3, 7 |
| 101 | 3 | 2, 3, 7, 101 |
| 18 | 3 | 2, 3, 7, 18 |

The length is 4, in O(n log n). **`tails` is not the sequence itself.** For `[3, 4, 1]` it ends as `[1, 4]`, which never appears in this order. To return the sequence, save for each number the index of the one before it. If equal values may follow each other, use `bisect_right`.

## Worked problem: Maximum Profit in Job Scheduling
**Task.** Jobs with start, end and profit. Two jobs must not overlap, but one may start when another ends. Earn the most.

**The cell.** Sort by end. `best[i]` is the most profit from the first i jobs. **The choice.** Skip job i, or take it. If you take it, only jobs that end before its start can come earlier, and they are a prefix of the sorted list. Binary search finds how long that prefix is.

```python
from bisect import bisect_right

def job_scheduling(start, end, profit):
    jobs = sorted(zip(start, end, profit), key=lambda j: j[1])
    ends = [j[1] for j in jobs]
    best = [0]
    for i, (s, _, p) in enumerate(jobs):
        k = bisect_right(ends, s, 0, i)      # so many jobs end at or before s
        best.append(max(best[i], best[k] + p))
    return best[-1]

assert job_scheduling([1, 2, 3, 4, 6], [3, 5, 10, 6, 9], [20, 20, 100, 70, 60]) == 150
```

| Job (start, end, profit) | k | Skip | Take | Best |
|---|---|---|---|---|
| (1, 3, 20) | 0 | 0 | 20 + 0 = 20 | 20 |
| (2, 5, 20) | 0 | 20 | 20 + 0 = 20 | 20 |
| (4, 6, 70) | 1 | 20 | 70 + 20 = 90 | 90 |
| (6, 9, 60) | 3 | 90 | 60 + 90 = 150 | 150 |
| (3, 10, 100) | 1 | 150 | 100 + 20 = 120 | 150 |

O(n log n) for sorting and n searches. The same frame solves every "choose intervals with a value" task. Without values, greedy is enough.

## Traps
- **0 for "not possible".** Then an impossible amount looks like the best one. Use infinity, and turn it into -1 at the end.
- **`Integer.MAX_VALUE + 1`** is negative in Java, and undefined in C++. Use `amount + 1` as "none".
- **"Up to i" mixed with "ends at i".** For "ends at", the answer is the maximum of all cells, not the last cell.
- **Starting Kadane with 0.** For `[-3, -1]` the best sum is -1. Start with the first number.
- **Cutting text in Word Break.** `s[j:i]` copies. Limit j by the longest word.
- **A mutable argument with `@cache`.** Lists cannot be hashed. Pass an index and let the function see the list.

## Problems
For each one, write the sentence "a cell means …" before any code.

```problems
198 | House Robber | house-robber | Medium | Best up to here = max(skip this house, take it + best up to two before). O(n) time, O(1) space.
152 | Maximum Product Subarray | maximum-product-subarray | Medium core | A negative number turns the smallest product into the largest, so keep both. O(n).
91 | Decode Ways | decode-ways | Medium | One digit if it is not 0, two digits if between 10 and 26. O(n) time, O(1) space.
139 | Word Break | word-break | Medium core | Position i is reachable if some j before it is, and the word between is in the dictionary. O(n · longest word) checks.
322 | Coin Change | coin-change | Medium core | Fewest coins for each amount from 1 up. Greedy fails, for example 6 with coins 1, 3 and 4. O(amount · coins).
300 | Longest Increasing Subsequence | longest-increasing-subsequence | Medium core | tails[k] is the smallest end of a rising sequence of length k + 1. Replace by binary search. O(n log n). | Return the sequence itself.
1235 | Maximum Profit in Job Scheduling | maximum-profit-in-job-scheduling | Hard core | Sort by end. Best = max(skip, profit + best before the start), found by binary search. O(n log n).
```

```real
Where: Text layout that chooses line breaks, query planners that choose the join order, "optimal change" and packing calculations, routes in a network.
Problem: A price tool calculated the best mix of packages with a recursion. It was correct in all tests with small orders. An order of 60 pieces never finished, because the same rest was solved millions of times.
Fix: The same recursion with a cache by "pieces left". Each rest is solved once, so 60 pieces need at most 61 results. The rule itself did not change.
```

@@lesson Dynamic programming 2: two texts, knapsacks and ranges
One index is not always enough to describe what is left. With two, the cell becomes a place in a grid, and most problems fall into three families.

## How to recognise it
| Family | The task says | A cell means |
|---|---|---|
| Two texts | Compare, change or match two sequences | The first i letters of A and the first j letters of B |
| Knapsack | Choose items under a limit | The first i items and the capacity c |
| Range | The order of removing or joining matters | Everything between i and j |
| State | "Cooldown", "at most k trades" | Day i, and what you hold now |

If a solution with one index needs to know something about the past, that something is the second index.

## Template: Edit Distance
**Task.** Fewest steps to turn word A into word B. A step inserts, deletes or replaces one letter.

`dp[i][j]` is the cost to turn the first i letters of A into the first j letters of B. Look at the last letters:
- Equal: nothing to do. Take the cell on the diagonal, `dp[i-1][j-1]`.
- Not equal: 1 plus the smallest of diagonal (replace), above (delete) and left (insert).

Row 0 and column 0 are the start: from an empty word, j inserts are needed. Only the row above is used, so one row is enough.

Here is the full table, cell by cell.

```viz editdistance
```

```python
def edit_distance(a: str, b: str) -> int:
    row = list(range(len(b) + 1))           # from "" to each prefix of b
    for i, x in enumerate(a, 1):
        diagonal, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            above = row[j]                  # still the old row
            row[j] = diagonal if x == y else 1 + min(diagonal, above, row[j - 1])
            diagonal = above
    return row[-1]

assert edit_distance("horse", "ros") == 3
assert edit_distance("", "abc") == 3
assert edit_distance("same", "same") == 0
```

```java
public class Main {
    static int editDistance(String a, String b) {
        int[] row = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) row[j] = j;
        for (int i = 1; i <= a.length(); i++) {
            int diagonal = row[0];
            row[0] = i;
            for (int j = 1; j <= b.length(); j++) {
                int above = row[j];                          // still the old row
                row[j] = a.charAt(i - 1) == b.charAt(j - 1)
                        ? diagonal
                        : 1 + Math.min(diagonal, Math.min(above, row[j - 1]));
                diagonal = above;
            }
        }
        return row[b.length()];
    }

    public static void main(String[] args) {
        assert editDistance("horse", "ros") == 3;
        assert editDistance("", "abc") == 3;
        assert editDistance("same", "same") == 0;
    }
}
```

```cpp
#include <algorithm>
#include <cassert>
#include <numeric>
#include <string>
#include <vector>

int edit_distance(const std::string& a, const std::string& b) {
    std::vector<int> row(b.size() + 1);
    std::iota(row.begin(), row.end(), 0);
    for (std::size_t i = 1; i <= a.size(); ++i) {
        int diagonal = row[0];
        row[0] = static_cast<int>(i);
        for (std::size_t j = 1; j <= b.size(); ++j) {
            const int above = row[j];                        // still the old row
            row[j] = a[i - 1] == b[j - 1] ? diagonal
                                          : 1 + std::min({diagonal, above, row[j - 1]});
            diagonal = above;
        }
    }
    return row.back();
}

int main() {
    assert(edit_distance("horse", "ros") == 3);
    assert(edit_distance("", "abc") == 3);
    assert(edit_distance("same", "same") == 0);
}
```

The full table for "horse" to "ros". The answer is in the last corner:

| | "" | r | o | s |
|---|---|---|---|---|
| "" | 0 | 1 | 2 | 3 |
| h | 1 | 1 | 2 | 3 |
| o | 2 | 2 | 1 | 2 |
| r | 3 | 2 | 2 | 2 |
| s | 4 | 3 | 3 | 2 |
| e | 5 | 4 | 4 | 3 |

O(m · n) time. If you must also print the steps, keep the full table and walk back from the corner.

## Knapsack: the order of the loops is the rule
Here is one question in three versions. Count the ways to reach 6 with the numbers 2 and 3:

| Version | Loops | dp[0..6] at the end | Ways for 6 |
|---|---|---|---|
| Each number **once** (0/1) | Numbers outside, amount from **high to low** | 1, 0, 1, 1, 0, 1, 0 | 0 |
| **Unlimited** use | Numbers outside, amount from **low to high** | 1, 0, 1, 1, 1, 1, 2 | 2 |
| Unlimited, and **order counts** | Amount outside, numbers inside | 1, 0, 1, 1, 1, 2, 2 | 2 |

**Why does the direction matter?** `dp[a]` reads `dp[a - x]`. From low to high, `dp[a - x]` was already changed in this round, so x may be inside already: used again. From high to low, it is still the value from before x: used at most once.

The third version gives 2 for amount 5, because 2 + 3 and 3 + 2 are now different.

```python
def ways(numbers, target, reuse):
    dp = [1] + [0] * target
    for x in numbers:
        amounts = range(x, target + 1) if reuse else range(target, x - 1, -1)
        for a in amounts:
            dp[a] += dp[a - x]
    return dp

def ordered_ways(numbers, target):
    dp = [1] + [0] * target
    for a in range(1, target + 1):
        dp[a] = sum(dp[a - x] for x in numbers if x <= a)
    return dp

assert ways([2, 3], 6, reuse=False) == [1, 0, 1, 1, 0, 1, 0]
assert ways([2, 3], 6, reuse=True) == [1, 0, 1, 1, 1, 1, 2]
assert ordered_ways([2, 3], 6) == [1, 0, 1, 1, 1, 2, 2]
```

**The cost is O(items · target).** That depends on the size of a number, not on the length of the input. With a target of 10⁹ and 30 items, this table is impossible. Then split the items in two halves and combine the sums (meet in the middle).

## Worked problem: Burst Balloons
**Task.** Bursting balloon k earns left · k · right, with the neighbours that are still there. Outside the row counts as 1. Earn the most for `[3, 1, 5, 8]`.

**Why the first idea fails.** Choose which balloon to burst **first**: then the two sides become neighbours, so they depend on each other. No clean smaller problem.

**Turn it around.** Choose which one bursts **last** between i and j. At that moment only the borders i and j are left, so it earns `a[i] · a[k] · a[j]`. And the balloons on its left never met those on its right.

```python
def burst(nums):
    a = [1] + nums + [1]
    n = len(a)
    dp = [[0] * n for _ in range(n)]        # dp[i][j]: everything strictly between i and j
    for length in range(2, n):              # short ranges first
        for i in range(n - length):
            j = i + length
            dp[i][j] = max(dp[i][k] + a[i] * a[k] * a[j] + dp[k][j]
                           for k in range(i + 1, j))
    return dp[0][-1]

assert burst([3, 1, 5, 8]) == 167
assert burst([5]) == 5
```

With the borders, a = 1, 3, 1, 5, 8, 1. The last cell, range (0, 5), tries each balloon as the last one:

| Last balloon | Left part + its own points + right part | Total |
|---|---|---|
| 3 | 0 + 1·3·1 + 159 | 162 |
| 1 | 3 + 1·1·1 + 48 | 52 |
| 5 | 30 + 1·5·1 + 40 | 75 |
| **8** | 159 + 1·8·1 + 0 | **167** |

O(n³) time, O(n²) memory. "Which one comes last?" is the key for the whole range family.

## Traps
- **Rows that are the same list.** `[[0] * n] * m` in Python is one row, m times.
- **One row, wrong order.** After you reduce the table to one row, check for each value whether it is the old or the new one. Keep the diagonal in a variable.
- **Filling ranges by i and j.** A range needs all shorter ones, so loop over the length.
- **Target Sum:** if target + sum is odd, or the target is larger than the sum, the answer is 0. Zeros among the numbers double the ways, and the loop down to `x` handles that.
- **Text by index.** `dp[i]` belongs to letter `i - 1`. Most wrong answers come from here.

## Problems
Before you write code, name the family.

```problems
1143 | Longest Common Subsequence | longest-common-subsequence | Medium core | Equal letters: diagonal + 1. Else the best of top and left. O(m n) time, one row of space.
72 | Edit Distance | edit-distance | Medium core | Insert, delete and replace are the three neighbours in the table. O(m n). | Print the operations as well.
5 | Longest Palindromic Substring | longest-palindromic-substring | Medium | Grow from every centre, for odd and even length. O(n²) time, O(1) space.
10 | Regular Expression Matching | regular-expression-matching | Hard core | A star removes the pair, or matches one letter and stays. O(m n).
221 | Maximal Square | maximal-square | Medium | The square ending here = 1 + minimum of left, top and diagonal. O(rows · cols).
416 | Partition Equal Subset Sum | partition-equal-subset-sum | Medium core | Can a subset reach half of the sum? 0/1 knapsack, amounts from high to low, or a bit set. O(n · sum).
518 | Coin Change II | coin-change-ii | Medium core | Coins in the outer loop count each combination once. Amount outside would count orders. O(amount · coins).
309 | Best Time to Buy and Sell Stock with Cooldown | best-time-to-buy-and-sell-stock-with-cooldown | Medium | Three states: holding, just sold, free. O(n) time, O(1) space.
312 | Burst Balloons | burst-balloons | Hard core | Choose the balloon that bursts last in a range. Then left and right are independent. O(n³).
```

```real
Where: "Did you mean …?" in a search, comparing two versions of a file, matching names in two customer lists, choosing jobs for a machine with limited memory.
Problem: A service compared each new customer name with two million stored names by edit distance. One request took minutes.
Fix: Filter first, compute later: only names with a similar length and some common three-letter pieces are compared, which left a few hundred. The table also stops early when all values in a row are above the allowed distance.
```

@@lesson Greedy choices and intervals
A greedy algorithm takes the best next step and never looks back. It is short and fast, and often wrong. So the real task in the interview is to say why it is right here.

## How to recognise it
- The question asks for a minimum or maximum, and sorting makes the next choice obvious.
- One number is enough to describe the past: the farthest reach, the last end, the balance.
- The items are **intervals**: meetings, bookings, ranges.

| Task with intervals | Sort by | Keep |
|---|---|---|
| Join overlapping ones | Start | The last joined interval |
| Keep as many as possible without overlap | **End** | The last end |
| Rooms needed at the same time | Start | A min-heap of ends |
| Most profit, intervals with a value | End | Not greedy: dynamic programming |

## The exchange argument
**Claim.** To keep as many meetings as possible, always take the one that **ends first**.

**Why.** Take any best plan. Its first meeting is M. The one that ends first is E. Replace M by E. E ends no later than M, so nothing after it breaks, and the number of meetings is the same. So there is a best plan that starts with E. Repeat this for the rest.

This is the pattern of nearly every greedy proof: *take a best solution, exchange its first choice for mine, and show that it does not get worse.* Two sentences are enough in an interview.

**And how do you see that a rule is wrong?** Search for a small counterexample. "Take the shortest meeting first" fails for (1, 5), (4, 7), (6, 10): the short one in the middle blocks two others.

## Template: merge, and choose without overlap
To merge, sort by start. Then compare each interval only with the last result.

```viz mergeintervals
```

```python
def merge(intervals):
    out = []
    for start, end in sorted(intervals):
        if out and start <= out[-1][1]:              # touching counts as overlap here
            out[-1][1] = max(out[-1][1], end)        # max: the new one may lie inside
        else:
            out.append([start, end])
    return out

def most_meetings(intervals):
    count, last_end = 0, float("-inf")
    for start, end in sorted(intervals, key=lambda x: x[1]):
        if start >= last_end:
            count, last_end = count + 1, end
    return count

assert merge([[1, 10], [2, 3], [12, 15], [15, 18]]) == [[1, 10], [12, 18]]
assert most_meetings([(1, 5), (4, 7), (6, 10)]) == 2
```

```java
import java.util.*;

public class Main {
    static int[][] merge(int[][] in) {
        int[][] a = in.clone();
        Arrays.sort(a, Comparator.comparingInt(x -> x[0]));
        List<int[]> out = new ArrayList<>();
        for (int[] x : a) {
            if (!out.isEmpty() && x[0] <= out.getLast()[1])
                out.getLast()[1] = Math.max(out.getLast()[1], x[1]);
            else
                out.add(x.clone());                          // do not change the input
        }
        return out.toArray(new int[0][]);
    }

    static int mostMeetings(int[][] in) {
        int[][] a = in.clone();
        Arrays.sort(a, Comparator.comparingInt(x -> x[1]));
        int count = 0;
        long lastEnd = Long.MIN_VALUE;
        for (int[] x : a) if (x[0] >= lastEnd) { count++; lastEnd = x[1]; }
        return count;
    }

    public static void main(String[] args) {
        assert Arrays.deepToString(merge(new int[][]{{1, 10}, {2, 3}, {12, 15}, {15, 18}}))
                .equals("[[1, 10], [12, 18]]");
        assert mostMeetings(new int[][]{{1, 5}, {4, 7}, {6, 10}}) == 2;
    }
}
```

```cpp
#include <algorithm>
#include <cassert>
#include <climits>
#include <utility>
#include <vector>

using Interval = std::pair<int, int>;

std::vector<Interval> merge(std::vector<Interval> a) {
    std::sort(a.begin(), a.end());
    std::vector<Interval> out;
    for (const auto& x : a) {
        if (!out.empty() && x.first <= out.back().second)
            out.back().second = std::max(out.back().second, x.second);
        else
            out.push_back(x);
    }
    return out;
}

int most_meetings(std::vector<Interval> a) {
    std::sort(a.begin(), a.end(), [](const Interval& x, const Interval& y) { return x.second < y.second; });
    int count = 0, last_end = INT_MIN;
    for (const auto& x : a)
        if (x.first >= last_end) { ++count; last_end = x.second; }
    return count;
}

int main() {
    assert((merge({{1, 10}, {2, 3}, {12, 15}, {15, 18}}) == std::vector<Interval>{{1, 10}, {12, 18}}));
    assert(most_meetings({{1, 5}, {4, 7}, {6, 10}}) == 2);
}
```

Both cost O(n log n) for the sorting. The walk after it is O(n).

## Worked problem: Jump Game II
**Task.** `nums[i]` is the longest jump from i. Fewest jumps to reach the end? The end can always be reached.

**The idea.** Think in levels, as in BFS. With one jump you reach a range of places. With two jumps, everything reachable from that range. Walk through the range and remember the farthest place seen. When you arrive at the end of the range, you **must** have made one more jump.

```python
def jump(nums):
    jumps = end = far = 0
    for i in range(len(nums) - 1):        # not the last place: from there no jump is needed
        far = max(far, i + nums[i])
        if i == end:                      # the current range is used up
            jumps += 1
            end = far
    return jumps

assert jump([2, 3, 1, 1, 4]) == 2
assert jump([0]) == 0
```

| i | nums[i] | Farthest | Range ends at | Jumps |
|---|---|---|---|---|
| 0 | 2 | 2 | 2 | 1, new range |
| 1 | 3 | 4 | 2 | 1 |
| 2 | 1 | 4 | 4 | 2, new range |
| 3 | 1 | 4 | 4 | 2 |

O(n) time, O(1) memory. The version with dynamic programming is O(n²). Mention it, then show this one.

## Worked problem: Meeting Rooms II
**Task.** How many rooms do these meetings need: (0, 30), (5, 10), (15, 20), (16, 25)?

Go through the meetings by start time. The only question for each: is **any** room free? The room that gets free first answers it, so a min-heap of end times is enough.

```python
import heapq

def rooms(meetings):
    ends = []                                  # when each room in use gets free
    for start, end in sorted(meetings):
        if ends and ends[0] <= start:
            heapq.heapreplace(ends, end)       # use this room again
        else:
            heapq.heappush(ends, end)          # a new room
    return len(ends)

assert rooms([(0, 30), (5, 10), (15, 20), (16, 25)]) == 3
assert rooms([(1, 5), (5, 8)]) == 1
```

| Meeting | First room free at | Decision | Ends in the heap |
|---|---|---|---|
| (0, 30) | none | New room | 30 |
| (5, 10) | 30 | New room | 10, 30 |
| (15, 20) | 10 | Use it again | 20, 30 |
| (16, 25) | 20 | New room | 20, 25, 30 |

O(n log n). **Another way:** write each start as +1 and each end as -1, sort by time and add them up. The highest sum is the answer. At equal times, the end must come first. This sweep is better if the question is "at which time were most rooms in use?".

## Traps
- **Does touching count?** (1, 5) and (5, 8) merge into one, but need only one room. Ask. It decides between `<` and `<=`.
- **Forgetting `max` in merge.** (1, 10) and (2, 3) must stay (1, 10).
- **Sorting with `a - b`.** With large and negative numbers it overflows. Use a comparator that compares.
- **Greedy without a reason.** For coins 1, 3, 4, the largest coin first is wrong. If you have no exchange argument in two minutes, think of dynamic programming.
- **Changing the caller's list** by sorting in place. Copy it, or say that you do it.

## Problems
For each one, say in one sentence why the greedy choice is safe.

```problems
45 | Jump Game II | jump-game-ii | Medium core | The current jump covers a range. When you reach its end, count one more and take the farthest seen. O(n).
135 | Candy | candy | Hard | Two passes: left to right for left neighbours, right to left for right ones. Take the maximum. O(n).
678 | Valid Parenthesis String | valid-parenthesis-string | Medium | Keep the lowest and highest possible number of open brackets. Fail when the highest is negative. O(n).
56 | Merge Intervals | merge-intervals | Medium core | Sort by start. Extend the last one, or begin a new one. O(n log n).
435 | Non-overlapping Intervals | non-overlapping-intervals | Medium core | Sort by end, keep each interval that starts at or after the last kept end. The answer is all minus the kept ones. O(n log n).
253 | Meeting Rooms II | meeting-rooms-ii | Medium core premium | A min-heap of end times, or sweep over sorted starts and ends. The peak is the answer. O(n log n).
```

```real
Where: Calendars, room and vehicle booking, joining maintenance windows, combining time ranges with errors into one incident, assigning jobs to machines.
Problem: A booking page showed "free" for a time that was taken. The code compared each new booking only with the previous one by start time. A long booking from 9 to 17 followed by a short one from 10 to 11 made 12 o'clock look free.
Fix: Merge with the maximum of the ends, not with the last end. A property test with random intervals against a simple table of minutes then found no more differences.
```

@@lesson Range queries: Fenwick trees, segment trees, counting while merging, sweep line
A prefix sum answers any range in O(1), as long as nothing changes. One update destroys it. This lesson is about data that changes, and about counting pairs without looking at all pairs.

## How to recognise it
| The task says | Use |
|---|---|
| Range sums, no updates | Prefix sums |
| Range sums, values change | **Fenwick tree** |
| Range minimum or maximum, or changing a whole range | **Segment tree** |
| "How many smaller numbers after …", "how many pairs with …" | Fenwick tree on ranks, or count during **merge sort** |
| Many rectangles, buildings, bookings: what holds at each point? | **Sweep line** with a heap or a sorted map |

If n is 100,000 and the simple solution compares all pairs, the wanted cost is O(n log n), and one of these is meant.

## Template: Fenwick tree
A Fenwick tree (also "binary indexed tree") is an array where place i holds the sum of the last `i & -i` elements up to i. `i & -i` is the lowest set bit of i.

- **Read a prefix:** add `tree[i]`, then remove the lowest bit of i, until i is 0.
- **Update:** change `tree[i]`, then add the lowest bit of i, until the end.

Each walk has at most log₂ n steps. Places start at 1, because 0 has no lowest bit.

| Place | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| Covers | 1 | 1 to 2 | 3 | 1 to 4 | 5 | 5 to 6 | 7 | 1 to 8 |

So the sum of the first 7 elements is place 7 + place 6 + place 4. Three reads instead of seven.

```python
class Fenwick:
    def __init__(self, n):
        self.tree = [0] * (n + 1)

    def add(self, i, delta):                 # i starts at 1
        while i < len(self.tree):
            self.tree[i] += delta
            i += i & -i

    def prefix(self, i):                     # sum of places 1 to i
        total = 0
        while i > 0:
            total += self.tree[i]
            i -= i & -i
        return total

    def between(self, a, b):
        return self.prefix(b) - self.prefix(a - 1)

f = Fenwick(8)
for i, x in enumerate([5, 3, 7, 1, 4, 2, 6, 8], 1):
    f.add(i, x)
assert f.prefix(7) == 28 and f.between(3, 5) == 12
f.add(4, 10)                                 # the 1 becomes 11
assert f.between(3, 5) == 22
```

```java
public class Main {
    static final class Fenwick {
        private final long[] tree;
        Fenwick(int n) { tree = new long[n + 1]; }

        void add(int i, long delta) {                        // i starts at 1
            for (; i < tree.length; i += i & -i) tree[i] += delta;
        }
        long prefix(int i) {
            long total = 0;
            for (; i > 0; i -= i & -i) total += tree[i];
            return total;
        }
        long between(int a, int b) { return prefix(b) - prefix(a - 1); }
    }

    public static void main(String[] args) {
        int[] values = {5, 3, 7, 1, 4, 2, 6, 8};
        Fenwick f = new Fenwick(8);
        for (int i = 0; i < 8; i++) f.add(i + 1, values[i]);
        assert f.prefix(7) == 28 && f.between(3, 5) == 12;
        f.add(4, 10);                                        // the 1 becomes 11
        assert f.between(3, 5) == 22;
    }
}
```

```cpp
#include <cassert>
#include <vector>

class Fenwick {
    std::vector<long long> tree_;
public:
    explicit Fenwick(int n) : tree_(n + 1) {}

    void add(int i, long long delta) {                       // i starts at 1
        for (; i < static_cast<int>(tree_.size()); i += i & -i) tree_[i] += delta;
    }
    long long prefix(int i) const {
        long long total = 0;
        for (; i > 0; i -= i & -i) total += tree_[i];
        return total;
    }
    long long between(int a, int b) const { return prefix(b) - prefix(a - 1); }
};

int main() {
    const int values[] = {5, 3, 7, 1, 4, 2, 6, 8};
    Fenwick f(8);
    for (int i = 0; i < 8; ++i) f.add(i + 1, values[i]);
    assert(f.prefix(7) == 28 && f.between(3, 5) == 12);
    f.add(4, 10);                                            // the 1 becomes 11
    assert(f.between(3, 5) == 22);
}
```

**Fenwick or segment tree?** A Fenwick tree gets a range by subtracting two prefixes. That works for sums, not for a maximum: you cannot take something out of a maximum. A segment tree keeps one value per range and combines about 2 log n of them, so it works for sum, minimum, maximum and more:

```python
class SegmentTree:                           # maximum of a range, with updates
    def __init__(self, values):
        self.n = len(values)
        self.t = [float("-inf")] * self.n + list(values)     # leaves start at n
        for i in range(self.n - 1, 0, -1):
            self.t[i] = max(self.t[2 * i], self.t[2 * i + 1])

    def set(self, i, value):
        i += self.n
        self.t[i] = value
        while i > 1:                         # repair all parents
            i //= 2
            self.t[i] = max(self.t[2 * i], self.t[2 * i + 1])

    def query(self, a, b):                   # a included, b not
        best = float("-inf")
        a += self.n; b += self.n
        while a < b:
            if a & 1: best = max(best, self.t[a]); a += 1
            if b & 1: b -= 1; best = max(best, self.t[b])
            a //= 2; b //= 2
        return best

s = SegmentTree([5, 3, 7, 1, 4])
assert s.query(0, 5) == 7 and s.query(3, 5) == 4
s.set(2, 0)
assert s.query(0, 5) == 5
```

## Worked problem: Count of Smaller Numbers After Self
**Task.** For each number, how many smaller numbers stand to its right? `[5, 2, 6, 1]` gives `[2, 1, 1, 0]`.

**The idea.** Walk from right to left. Keep a table "how often have I seen value v". The answer for x is the sum of all counts below x: a prefix sum over values. The table changes at each step, so it is a Fenwick tree.

**Values can be huge or negative.** Only their order matters. Replace each one by its **rank**: 1, 2, 5, 6 become 1, 2, 3, 4.

```python
def count_smaller(nums):
    rank = {v: i for i, v in enumerate(sorted(set(nums)), 1)}
    tree = [0] * (len(rank) + 1)
    out = []
    for x in reversed(nums):
        i, smaller = rank[x] - 1, 0          # everything strictly below x
        while i > 0:
            smaller += tree[i]
            i -= i & -i
        out.append(smaller)
        i = rank[x]                          # now x has been seen
        while i < len(tree):
            tree[i] += 1
            i += i & -i
    return out[::-1]

assert count_smaller([5, 2, 6, 1]) == [2, 1, 1, 0]
assert count_smaller([-1, -1]) == [0, 0]
```

| Number | Rank | Places read | Smaller | Places changed | tree[1..4] after |
|---|---|---|---|---|---|
| 1 | 1 | none | 0 | 1, 2, 4 | 1, 1, 0, 1 |
| 6 | 4 | 3, 2 | 0 + 1 = 1 | 4 | 1, 1, 0, 2 |
| 2 | 2 | 1 | 1 | 2, 4 | 1, 2, 0, 3 |
| 5 | 3 | 2 | 2 | 3, 4 | 1, 2, 1, 4 |

O(n log n) time, O(n) memory.

## The other way: count while merging
In merge sort, both halves are sorted before they are joined, and every number of the left half stood before every number of the right half. So pairs across the middle can be counted with two pointers. This is Reverse Pairs: how many pairs i < j have `nums[i] > 2 · nums[j]`?

```python
def reverse_pairs(nums):
    def sort(a):
        if len(a) < 2:
            return a, 0
        mid = len(a) // 2
        (left, x), (right, y) = sort(a[:mid]), sort(a[mid:])
        count, j = x + y, 0
        for v in left:                       # count first, with its own pointer
            while j < len(right) and v > 2 * right[j]:
                j += 1
            count += j
        return sorted(left + right), count   # two sorted runs: Python merges them in O(n)
    return sort(nums)[1]

assert reverse_pairs([1, 3, 2, 3, 1]) == 2
assert reverse_pairs([2, 4, 3, 5, 1]) == 3
```

Counting and merging need **separate** pointers, because their conditions are different.

## Traps
- **Place 0 in a Fenwick tree.** `0 & -0` is 0, so an update loops for ever. Start at 1.
- **`add` instead of "set".** To set a value, add the difference to the old one. So keep the plain array as well.
- **Equal numbers.** "Smaller" reads up to rank - 1, "smaller or equal" up to rank.
- **Overflow.** `2 * nums[j]` and sums of 10⁵ large numbers need 64 bits in Java and C++.
- **Skyline with equal positions.** Handle all edges at one x before you write a point, higher starts first.

## Problems
```problems
307 | Range Sum Query - Mutable | range-sum-query-mutable | Medium core | A Fenwick tree: update and prefix sum both in O(log n). A plain prefix array makes each update O(n).
315 | Count of Smaller Numbers After Self | count-of-smaller-numbers-after-self | Hard core | From the right, count smaller values with a Fenwick tree on ranks, or count during merge sort. O(n log n).
218 | The Skyline Problem | the-skyline-problem | Hard core | Sweep over the edges with a max-heap of heights and lazy deletion. Write a point when the maximum changes. O(n log n).
```

```real
Where: Live rankings ("you are number 4,211 of 90,000"), totals per time range in a dashboard, order books in trading, counting how many bookings overlap.
Problem: A game computed each player's rank by counting all players with a higher score. With 90,000 players and an update after each round, the database did nothing else.
Fix: A Fenwick tree with one place per possible score. A new score is two updates, a rank is one prefix sum, about 17 steps for 100,000 scores. Many teams get the same from a sorted set in Redis, which finds a rank in O(log n) too.
```

@@lesson Bits, maths and string matching
Three small areas that come as a single question, often at the end of a round. Each has two or three ideas. If you know them, the answer takes ten minutes. If not, it is hard to invent them.

## How to recognise it
| The task says | Think of |
|---|---|
| Every number appears twice, except one | XOR |
| O(1) memory, and numbers from a small range | Bits of an integer as a set |
| xⁿ, or something repeated n times with n up to 10⁹ | Repeated squaring |
| Find a pattern in a text in O(n + m) | KMP, or a rolling hash |
| Longest repeated part, or common part | Binary search on the length, with a rolling hash |
| "Multiply without *", "as a text" | Do it as on paper, digit by digit |

## Bit tools
| Expression | Meaning |
|---|---|
| `x & 1` | Is x odd |
| `x & (x - 1)` | x without its lowest set bit. 0 if x is a power of two |
| `x & -x` | Only the lowest set bit |
| `x ^ x = 0`, `x ^ 0 = x` | Pairs disappear |
| `mask \| (1 << i)`, `mask & ~(1 << i)` | Put i into a set, take it out |

**Single Number III** uses two of them. Two numbers appear once, all others twice. XOR of everything gives `a ^ b`. Any bit set there is different in a and b. So split all numbers by that bit: each group has one single number.

```python
def two_singles(nums):
    both = 0
    for x in nums:
        both ^= x                    # pairs cancel: a ^ b is left
    bit = both & -both               # one place where a and b differ
    a = 0
    for x in nums:
        if x & bit:
            a ^= x                   # only the group with this bit
    return {a, both ^ a}

assert two_singles([1, 2, 1, 3, 2, 5]) == {3, 5}
```

## Template: fast power
x¹⁰ is x⁸ · x². Square the base at each step, and multiply it in when the current bit of n is 1. That is log₂ n steps instead of n.

```python
def power(x: float, n: int) -> float:
    if n < 0:
        x, n = 1 / x, -n
    result = 1.0
    while n:
        if n & 1:
            result *= x
        x *= x
        n >>= 1
    return result

assert power(2, 10) == 1024
assert power(2, -2) == 0.25
```

```java
public class Main {
    static double power(double x, int exponent) {
        long n = exponent;                       // -2^31 has no positive int
        if (n < 0) { x = 1 / x; n = -n; }
        double result = 1;
        while (n > 0) {
            if ((n & 1) == 1) result *= x;
            x *= x;
            n >>= 1;
        }
        return result;
    }

    public static void main(String[] args) {
        assert power(2, 10) == 1024;
        assert power(2, -2) == 0.25;
        assert power(1, Integer.MIN_VALUE) == 1;
    }
}
```

```cpp
#include <cassert>
#include <climits>

double power(double x, int exponent) {
    long long n = exponent;                      // -exponent would overflow for INT_MIN
    if (n < 0) { x = 1 / x; n = -n; }
    double result = 1;
    while (n > 0) {
        if (n & 1) result *= x;
        x *= x;
        n >>= 1;
    }
    return result;
}

int main() {
    assert(power(2, 10) == 1024);
    assert(power(2, -2) == 0.25);
    assert(power(1, INT_MIN) == 1);
}
```

The same loop computes powers modulo a number, and powers of a matrix, for example Fibonacci number 10⁹ in about 30 steps.

## Worked problem: find a pattern with KMP
**The simple way** tries each start: O(n · m) in the worst case, such as "aaaa…ab". After a mismatch it throws away what it has already read.

**The idea of KMP.** After a mismatch we know the last k letters of the text: they are the first k letters of the pattern. So we can ask in advance: what is the longest **border** of these k letters, a part that is both a real prefix and a suffix? The pattern moves so that this prefix lies where the suffix was. The text pointer never goes back.

```python
def borders(p):
    b, k = [0] * len(p), 0
    for i in range(1, len(p)):
        while k and p[i] != p[k]:
            k = b[k - 1]                 # try the next shorter border
        if p[i] == p[k]:
            k += 1
        b[i] = k
    return b

def find(text, p):
    if not p:
        return 0
    b, k = borders(p), 0                 # k letters of p match at the moment
    for i, c in enumerate(text):
        while k and c != p[k]:
            k = b[k - 1]
        if c == p[k]:
            k += 1
        if k == len(p):
            return i - k + 1
    return -1

assert borders("ababaca") == [0, 0, 1, 2, 3, 0, 1]
assert find("ababababaca", "ababaca") == 4
assert find("aaa", "b") == -1
```

The table for "ababaca":

| i | Letter | k tried | Border length | The border |
|---|---|---|---|---|
| 0 | a | | 0 | |
| 1 | b | 0 | 0 | |
| 2 | a | 0 | 1 | a |
| 3 | b | 1 | 2 | ab |
| 4 | a | 2 | 3 | aba |
| 5 | c | 3, 1, 0 | 0 | |
| 6 | a | 0 | 1 | a |

The search in "ababababaca". At place 5 the pattern wants c, but the text has b:

| Text place | Letter | Matched before | Falls back to | Matched after |
|---|---|---|---|---|
| 0 to 4 | a b a b a | | | 5 |
| 5 | b | 5 | 3 | 4 |
| 6 | a | 4 | | 5 |
| 7 | b | 5 | 3 | 4 |
| 8 | a | 4 | | 5 |
| 9 | c | 5 | | 6 |
| 10 | a | 6 | | 7: found at 4 |

**Why O(n + m) with a loop inside?** k grows by at most 1 per letter, and each fallback makes it smaller. So there are at most as many fallbacks as letters.

**The other method: rolling hash (Rabin-Karp).** Keep a hash of the last m letters. When the window moves, take out the old letter and add the new one in O(1). On an equal hash, compare the letters, because two texts can have the same hash. It is better when you look for many patterns of the same length, or for a repeated part.

## Traps
- **Python integers never overflow.** For Sum of Two Integers, cut to 32 bits yourself: `& 0xFFFFFFFF`, and turn the top bit back into a sign.
- **`>>` and `>>>` in Java.** `>>` copies the sign. A loop with `>>` on a negative number never reaches 0.
- **Shifting by 32 or more** is undefined in C and C++ for a 32-bit type. Java uses only the lowest five bits.
- **Slopes as floating point** in Max Points on a Line. Use the reduced fraction (dy / g, dx / g) with a fixed sign.
- **Trusting a hash.** Compare after a hit, or use a large modulus and a random base.

## Problems
```problems
137 | Single Number II | single-number-ii | Medium | Count each bit position mod 3, or two variables as a small state machine. O(n) time, O(1) space.
50 | Pow(x, n) | powx-n | Medium core | Square the base and halve the exponent. The exponent -2³¹ overflows when you negate it. O(log n).
28 | Find the Index of the First Occurrence in a String | find-the-index-of-the-first-occurrence-in-a-string | Easy | KMP: a table of borders tells how far the pattern can move without reading the text again. O(n + m).
```

```real
Where: Permission flags in one integer, Bloom filters, checksums, fast power in cryptography, `grep` and virus scanners, finding double parts in files for backups.
Problem: A log filter searched a user's pattern with two nested loops. A log full of "aaaa…" and a pattern "aaaa…b" kept one core busy for minutes. A user could stop the service with one request.
Fix: Search with guaranteed linear cost, as in KMP, and a limit on the pattern length. The same idea protects against slow regular expressions: use an engine without backtracking for patterns from outside.
```

@@lesson Design a data structure: combine two simple ones
"Design a class where every operation is O(1)." No single structure can do it. The solution is nearly always two structures that point into each other, and the difficulty is to keep them in agreement.

## How to recognise it
Write the operations in a list, with the cost that is asked for. Then find a structure for each one:

| You need | Structure |
|---|---|
| Find by key | Hash map |
| Random element | Array |
| Delete from the middle, keep an order | Doubly linked list, and a map to its nodes |
| Smallest or largest | Heap. With deletes: lazy deletion or a sorted map |
| Value at an earlier time | A list of (time, value) and binary search |
| Nearest key below or above | Sorted map |

Then combine: `RandomizedSet` is an array and a map. LRU is a linked list and a map. LFU is a linked list **per frequency** and two maps.

**In this order in the interview:** the operations and their cost, the structures, one sentence that must always be true (the invariant), the code, then the small cases: capacity 0, a key that exists already, the last element.

## Template: Insert Delete GetRandom O(1)
**Invariant:** `place[v]` is always the index of v in the array. To delete, move the last element into the gap, so nothing has to shift.

```python
import random

class RandomizedSet:
    def __init__(self):
        self.items, self.place = [], {}

    def insert(self, v) -> bool:
        if v in self.place:
            return False
        self.place[v] = len(self.items)
        self.items.append(v)
        return True

    def remove(self, v) -> bool:
        if v not in self.place:
            return False
        i, last = self.place[v], self.items[-1]
        self.items[i], self.place[last] = last, i     # also right if v is the last one
        self.items.pop()
        del self.place[v]                             # after the line above, not before
        return True

    def get_random(self):
        return random.choice(self.items)

s = RandomizedSet()
assert s.insert(1) and s.insert(2) and not s.insert(1)
assert s.remove(1) and not s.remove(1) and s.get_random() == 2
assert s.remove(2) and s.insert(2)
```

```java
import java.util.*;
import java.util.concurrent.ThreadLocalRandom;

public class Main {
    static final class RandomizedSet {
        private final List<Integer> items = new ArrayList<>();
        private final Map<Integer, Integer> place = new HashMap<>();

        boolean insert(int v) {
            if (place.putIfAbsent(v, items.size()) != null) return false;
            items.add(v);
            return true;
        }
        boolean remove(int v) {
            Integer i = place.get(v);
            if (i == null) return false;
            int last = items.getLast();
            items.set(i, last);
            place.put(last, i);
            items.removeLast();
            place.remove(v);
            return true;
        }
        int getRandom() { return items.get(ThreadLocalRandom.current().nextInt(items.size())); }
    }

    public static void main(String[] args) {
        RandomizedSet s = new RandomizedSet();
        boolean ok = s.insert(1) && s.insert(2) && !s.insert(1);
        ok &= s.remove(1) && !s.remove(1) && s.getRandom() == 2;
        ok &= s.remove(2) && s.insert(2);
        assert ok;
    }
}
```

```cpp
#include <cstdlib>
#include <random>
#include <unordered_map>
#include <vector>

class RandomizedSet {
    std::vector<int> items_;
    std::unordered_map<int, std::size_t> place_;
    std::mt19937 gen_{std::random_device{}()};
public:
    bool insert(int v) {
        if (!place_.try_emplace(v, items_.size()).second) return false;
        items_.push_back(v);
        return true;
    }
    bool remove(int v) {
        const auto it = place_.find(v);
        if (it == place_.end()) return false;
        const std::size_t i = it->second;
        items_[i] = items_.back();
        place_[items_[i]] = i;
        items_.pop_back();
        place_.erase(v);
        return true;
    }
    int get_random() {
        std::uniform_int_distribution<std::size_t> d(0, items_.size() - 1);
        return items_[d(gen_)];
    }
};

int main() {
    RandomizedSet s;
    bool ok = s.insert(1) && s.insert(2) && !s.insert(1);
    ok = ok && s.remove(1) && !s.remove(1) && s.get_random() == 2;
    ok = ok && s.remove(2) && s.insert(2);
    return ok ? EXIT_SUCCESS : EXIT_FAILURE;
}
```

## Worked problem: LFU Cache
The LRU cache is solved in the lesson "Classic problems 2: print in order, rate limiter, LRU cache, once-only" in Concurrency. Do that one first. LFU is the harder sister.

**Task.** When the cache is full, remove the key that was used **least often**. If several have the same count, remove the one among them that was not used for the longest time. `get` and `put` in O(1).

**First idea.** A heap by (count, time). Each use changes the count, so it costs O(log n). Not enough.

**Better.** One group of keys per count, each group in order of use. A use moves the key from group c to group c + 1.

**How do we know the smallest count without a search?** It changes in only two ways:
- A new key comes in: the smallest count is 1.
- The last key leaves the smallest group: it moved to c + 1, so the smallest count is now c + 1.

That is the whole trick. One number, `least`, is enough.

```python
from collections import OrderedDict, defaultdict

class LFUCache:
    def __init__(self, capacity):
        self.cap, self.least = capacity, 0
        self.value, self.count = {}, {}
        self.group = defaultdict(OrderedDict)     # count -> keys, oldest use first

    def _use(self, key):
        c = self.count[key]
        del self.group[c][key]
        if not self.group[c]:
            del self.group[c]
            if self.least == c:
                self.least = c + 1
        self.count[key] = c + 1
        self.group[c + 1][key] = None

    def get(self, key):
        if key not in self.value:
            return -1
        self._use(key)
        return self.value[key]

    def put(self, key, value):
        if self.cap <= 0:
            return
        if key in self.value:
            self.value[key] = value
            self._use(key)
            return
        if len(self.value) == self.cap:           # make room before the new key comes in
            old, _ = self.group[self.least].popitem(last=False)
            del self.value[old], self.count[old]
        self.value[key], self.count[key] = value, 1
        self.group[1][key] = None
        self.least = 1

c = LFUCache(2)
c.put(1, 1); c.put(2, 2)
assert c.get(1) == 1
c.put(3, 3)                                       # removes 2
assert c.get(2) == -1 and c.get(3) == 3
c.put(4, 4)                                       # 1 and 3 have the same count: removes 1
assert [c.get(k) for k in (1, 3, 4)] == [-1, 3, 4]
```

```java
import java.util.*;

public class Main {
    static final class LFUCache {
        private final int cap;
        private int least;
        private final Map<Integer, Integer> value = new HashMap<>(), count = new HashMap<>();
        private final Map<Integer, LinkedHashSet<Integer>> group = new HashMap<>();

        LFUCache(int capacity) { cap = capacity; }

        private void use(int key) {
            int c = count.get(key);
            Set<Integer> keys = group.get(c);
            keys.remove(key);
            if (keys.isEmpty()) {
                group.remove(c);
                if (least == c) least = c + 1;
            }
            count.put(key, c + 1);
            group.computeIfAbsent(c + 1, k -> new LinkedHashSet<>()).add(key);
        }

        int get(int key) {
            if (!value.containsKey(key)) return -1;
            use(key);
            return value.get(key);
        }

        void put(int key, int v) {
            if (cap <= 0) return;
            if (value.containsKey(key)) { value.put(key, v); use(key); return; }
            if (value.size() == cap) {
                int old = group.get(least).removeFirst();    // Java 21: oldest use
                value.remove(old);
                count.remove(old);
            }
            value.put(key, v);
            count.put(key, 1);
            group.computeIfAbsent(1, k -> new LinkedHashSet<>()).add(key);
            least = 1;
        }
    }

    public static void main(String[] args) {
        LFUCache c = new LFUCache(2);
        c.put(1, 1); c.put(2, 2);
        int a = c.get(1);
        c.put(3, 3);                                         // removes 2
        int b = c.get(2), d = c.get(3);
        c.put(4, 4);                                         // the same count: removes 1
        assert a == 1 && b == -1 && d == 3;
        assert c.get(1) == -1 && c.get(3) == 3 && c.get(4) == 4;
    }
}
```

```cpp
#include <cstdlib>
#include <iterator>
#include <list>
#include <unordered_map>

class LFUCache {
    struct Entry { int value, count; std::list<int>::iterator where; };
    int cap_, least_ = 0;
    std::unordered_map<int, Entry> entry_;
    std::unordered_map<int, std::list<int>> group_;          // count -> keys, oldest use first

    void use(Entry& e) {
        auto& from = group_[e.count];
        auto& to = group_[e.count + 1];                      // references stay valid in this map
        to.splice(to.end(), from, e.where);                  // moves the node, no allocation
        if (from.empty()) {
            if (least_ == e.count) least_ = e.count + 1;
            group_.erase(e.count);
        }
        ++e.count;
    }
public:
    explicit LFUCache(int capacity) : cap_(capacity) {}

    int get(int key) {
        const auto it = entry_.find(key);
        if (it == entry_.end()) return -1;
        use(it->second);
        return it->second.value;
    }
    void put(int key, int value) {
        if (cap_ <= 0) return;
        if (const auto it = entry_.find(key); it != entry_.end()) {
            it->second.value = value;
            use(it->second);
            return;
        }
        if (static_cast<int>(entry_.size()) == cap_) {
            auto& keys = group_[least_];
            entry_.erase(keys.front());
            keys.pop_front();
        }
        auto& first = group_[1];
        first.push_back(key);
        entry_[key] = {value, 1, std::prev(first.end())};
        least_ = 1;
    }
};

int main() {
    LFUCache c(2);
    c.put(1, 1); c.put(2, 2);
    bool ok = c.get(1) == 1;
    c.put(3, 3);                                             // removes 2
    ok = ok && c.get(2) == -1 && c.get(3) == 3;
    c.put(4, 4);                                             // the same count: removes 1
    ok = ok && c.get(1) == -1 && c.get(3) == 3 && c.get(4) == 4;
    return ok ? EXIT_SUCCESS : EXIT_FAILURE;
}
```

| Step | Groups after it (oldest use first) | least |
|---|---|---|
| put 1, put 2 | 1: [1, 2] | 1 |
| get 1 | 1: [2], 2: [1] | 1 |
| put 3, full: removes 2 | 1: [3], 2: [1] | 1 |
| get 3 | 2: [1, 3] | 2 |
| put 4, full: removes 1 | 1: [4], 2: [3] | 1 |

**Follow-ups.** *What is bad about LFU in practice?* A key that was popular last week stays for ever. Real caches let the counts age. *Thread-safe?* One lock around both operations, because `get` changes the structure too.

## Traps
- **Two structures, one updated.** Every way out of a method must leave both correct. Write one private helper and use it everywhere.
- **Deleting the last element** in RandomizedSet: v and `last` are the same. The order of the lines decides.
- **Making room after the insert.** Then the new key, with count 1, may be removed at once.
- **`remove(int)` in Java.** On a list of `Integer` it removes by index, not by value.
- **O(1) on average or always?** A hash map is O(1) on average. Say it.

## Problems
```problems
146 | LRU Cache | lru-cache | Medium core | A hash map plus a doubly linked list. The map finds the node, the list knows the order. O(1). | Make it thread-safe. Then add a time limit per entry.
460 | LFU Cache | lfu-cache | Hard core | A list of keys per frequency, and the current smallest frequency. O(1).
380 | Insert Delete GetRandom O(1) | insert-delete-getrandom-o1 | Medium core | An array plus a map from value to index. To delete, move the last one into the gap. O(1). | Duplicates are allowed: the map keeps a set of indexes.
895 | Maximum Frequency Stack | maximum-frequency-stack | Hard core | A stack per frequency. A new copy goes one stack higher. O(1).
432 | All O`one Data Structure | all-oone-data-structure | Hard | A doubly linked list of buckets by count, plus a map from key to bucket. O(1).
1146 | Snapshot Array | snapshot-array | Medium | Store changes only: each index has a list of (snapshot, value). Read with binary search.
341 | Flatten Nested List Iterator | flatten-nested-list-iterator | Medium core | A stack of iterators. Do the unpacking in hasNext, so empty lists cause no trouble.
```

```real
Where: Page caches, database buffers, session stores, rate limiters, the undo history of an editor, leaderboards.
Problem: A cache of product data with least-frequently-used eviction became worse each week. Products of an old campaign had counts in the millions and never left, so new products were removed at once.
Fix: Halve all counts at regular times, so that old fame fades. Libraries with a modern policy do this for you, and combine recent use with frequent use.
```

@@lesson Mock interview: algorithms and data structures
Two full rounds of 45 minutes. Answer aloud before you open an answer. The interviewer listens to how you think, so silence costs more than a wrong first idea.

A plan for the time: 5 minutes for questions and examples, 10 for the idea and its cost, 20 for the code, 5 for tests, 5 for follow-ups.

## Round 1, part 1: understand the task
**"You get a log of page views: user, page, time. Find the most common path of three pages." What do you ask first?**
Is the log sorted by time? Must the three pages follow each other directly for that user, or can others lie between? Does one user count once per path or every time? What wins at a tie? How large is the log?

**Suppose: not sorted, any three pages in the right order, each user counts once per path, smallest path wins at a tie. Give me an example first.**
Ann visits home, cart, pay. Ben visits home, cart, help, pay. The path (home, cart, pay) has two users, all others have one. The example also shows that pages can lie between.

**What is your approach, and what does it cost?**
Sort by time, group by user, build all triples of each user as a set, and count them in a map. With v views of one user, there are about v³/6 triples. That is fine for 50 views per user, and impossible for 5,000.

**How would you say that you are not happy with this cost?**
I name it and ask. "This is cubic in the views of one user. What is a realistic maximum?" The answer decides if I need a better method or can start to write.

A weak answer: starts to write code in the first minute.

## Round 1, part 2: the main problem
**Given numbers and a target, how many subarrays have exactly this sum? Numbers can be negative.**
The simple way tries all starts and ends: O(n²) with a running sum. Then I look for repeated work.

**Can you use a sliding window?**
No. With negative numbers a longer window can have a smaller sum, so I never know which edge to move. It works only if all numbers are positive.

**So what do you do?**
Prefix sums. A subarray from i to j has the sum P[j] - P[i]. So at each j I need the number of earlier prefix sums that equal P[j] - target. A map holds these counts. One pass, O(n) time and O(n) memory.

**Why does the map start with 0 counted once?**
For subarrays that start at the first element. Their earlier prefix is empty, and its sum is 0. Without it, `[3]` with target 3 gives 0.

**Write it.**
Here is the whole function:

```python
from collections import defaultdict

def count_subarrays(nums, target):
    seen = defaultdict(int)
    seen[0] = 1                       # the empty prefix
    total = answer = 0
    for x in nums:
        total += x
        answer += seen[total - target]    # first count, then add
        seen[total] += 1
    return answer

assert count_subarrays([1, 2, 3], 3) == 2
assert count_subarrays([1, -1, 0], 0) == 3
assert count_subarrays([1], 0) == 0
```

**What happens if you swap the last two lines in the loop?**
With target 0, each place would count the empty subarray. The third test catches it: it would return 1.

**Which tests do you choose, and why?**
One normal case, one with negative numbers and zeros, target 0, one element, and an empty list. I follow one of them through the code by hand, line by line, and say the values.

A weak answer: "It should work."

## Round 1, part 3: follow-ups
**Now give me the longest such subarray, not the number.**
The map keeps the first index of each prefix sum and is never overwritten. The first index gives the longest part.

**The numbers come as an endless stream.**
The answer still works, one step at a time, but the map grows without limit. I ask if only the last n numbers matter. Then I also keep a queue of old prefix sums and lower their counts when they leave.

**Now it is a matrix, and you look for rectangles.**
Fix a top and a bottom row, add up the columns between them, and run the same function on that array. With r rows and c columns, O(r² · c).

A weak answer: tries to find a new solution, although the old one can be used inside.

## Round 2, part 1: a graph in disguise
**A set of services depends on each other. Give a start order, or say that it is impossible.**
Services are nodes. An edge goes from a service to each one that waits for it. I need a topological order, and "impossible" means a cycle.

**How do you find it?**
Kahn's algorithm. Count for each service how many it still waits for. Start with those that have zero. When one is started, lower the count of those behind it. If at the end not all were started, the rest contains a cycle. O(V + E).

**Which services can start at the same time?**
All that are in the queue together. I process the queue level by level, as in BFS. The number of levels is the fewest rounds.

**The interviewer wants to see the cycle itself, not only that one exists.**
Then I use DFS with three states: new, in progress, done. An edge to a node in progress closes the cycle. I walk back over the parents until I am at that node again.

**Each service needs a different time to start. When is everything up?**
The start time of a service is the maximum finish time of those it waits for. In topological order, each edge is looked at once. The largest finish time is the answer: the longest path, which is easy here because there is no cycle.

A weak answer: "I sort them by the number of dependencies." A service with one dependency can wait for one with ten.

## Round 2, part 2: a search in disguise
**You have n files with given sizes and k workers. Each worker takes a contiguous block of files. Make the largest total as small as possible.**
I see "make the largest as small as possible". That is a sign for a binary search on the answer.

**Why does that work?**
Suppose the limit L is enough for k workers. Then every larger limit is enough too. So the answers are no, no, no, yes, yes, and I look for the first yes.

**How do you check one limit?**
Greedy: give files to the current worker until the next one does not fit, then take a new worker. If I need at most k, the limit is enough. O(n) per check.

**Where does the search start and end?**
From the largest single file to the sum of all. Below the largest file no plan exists. Starting at 0 or 1 is a common mistake, because the check would then need a special case.

**Write it.**
The check is a small function of its own:

```python
def smallest_limit(sizes, k):
    def workers(limit):
        count, load = 1, 0
        for s in sizes:
            if load + s > limit:
                count, load = count + 1, 0
            load += s
        return count

    low, high = max(sizes), sum(sizes)
    while low < high:
        mid = (low + high) // 2
        if workers(mid) <= k:
            high = mid                # enough: maybe a smaller one works
        else:
            low = mid + 1
    return low

assert smallest_limit([7, 2, 5, 10, 8], 2) == 18
assert smallest_limit([1, 4, 4], 3) == 4
```

**What is the cost? And what if workers can take any files, not only blocks?**
O(n · log(sum)). Without the block rule, the problem is NP-hard. For few files I would use backtracking or a bit mask. For many, a good approximation: sort from large to small and always give the next file to the worker with the least load.

A weak answer: does not notice that the changed rule makes a completely different problem.

## Round 2, part 3: when you are stuck
**You have no idea for two minutes. What do you do?**
I say what I know, and I go down a list. What is the simple solution, and which work does it repeat? Would sorting help? Can I solve it for three elements by hand, and what did I do? What do the limits say: does n = 20 allow 2ⁿ, does n = 10⁵ ask for O(n log n)?

**The interviewer gives a hint that you do not understand.**
I say in my own words what I think it means and ask if that is right. A hint is an offer to work together. To ignore it is the worse sign.

**You find a bug in your code five minutes before the end.**
I say it aloud, name the input that breaks it and the line, and fix that. If there is no time, I explain the fix. A bug that I found myself is a good sign.

A weak answer: hides the bug and hopes.

@@quiz
? n is at most 20. Which cost does the task probably expect?
- O(n), so look for a trick
- O(log n)
+ About O(2ⁿ): all subsets, with bit masks or backtracking
- O(n!), nothing better is possible
! 2²⁰ is about a million, which is fast. 20! is far too large.
? You count subarrays with sum k. Numbers can be negative. Why does a sliding window fail?
- The window needs a sorted array
- The hash map gets too large
+ A longer window can have a smaller sum, so you do not know which edge to move
- Windows work only on texts
! The condition is not monotonic. Prefix sums with a map solve it in O(n).
? In the prefix sum solution, why does the map start with the entry 0 → 1?
- To avoid a missing key
+ So that parts that begin at index 0 are counted
- To count the empty subarray in the result
- To handle negative numbers
! If the prefix sum itself is k, the earlier prefix must be the empty beginning with sum 0.
? First Missing Positive on an array of n numbers. Where can the answer be?
- Between 1 and the largest number
- Between 0 and n
+ Between 1 and n + 1
- Anywhere in the range of int
! n numbers can cover at most 1 to n. Then the answer is n + 1. So the array itself can be the table.
? Container With Most Water: the left wall is shorter. Why do you move the left pointer?
+ With this left wall, every narrower container holds less or the same
- The right wall could be too high
- The array is sorted from the left
- To keep both sides at the same height
! The shorter wall limits the height. A smaller width with the same limit cannot be better, so all these pairs are done.
? Trapping Rain Water with two pointers. What decides the water above the place you are finishing?
- The higher of both maximums
- The two neighbours
- The average of both maximums
+ The smaller of both maximums
! Water flows out over the lower side.
? A monotonic stack has a while loop inside a for loop. Why is it O(n)?
- The stack never has more than two elements
+ Each index is pushed once and popped at most once
- The inner loop runs once per step
- Sorting makes it fast
! All inner steps together are at most n. This is an amortised cost.
? Largest Rectangle: you pop a bar at step i, and the stack is not empty afterwards. How wide is its rectangle?
- i - popped index
- i - new top
+ i - new top - 1
- popped index - new top
! Both limits are lower bars and do not belong to the rectangle.
? `while lo < hi`, mid rounded down, and in one branch `lo = mid`. What can happen?
+ It can loop for ever when hi = lo + 1
- It misses the first element
- Nothing, this is correct
- It reads outside the array
! Then mid equals lo, so nothing changes. Use `lo = mid + 1`, or round mid up.
? For which task can you search on the answer with binary search?
- The number of different paths in a grid
- The longest word in a text
- All orders of a list
+ The smallest capacity that ships all packages in d days
! If a capacity is enough, every larger one is enough too. The answers are no, no, yes, yes.
? Median of Two Sorted Arrays: why do you search in the shorter array?
- The longer one may not be sorted
+ The search is shorter, and the matching cut in the other array always stays inside it
- The median is always in the shorter one
- It avoids an overflow
! The cut in the other array is half - i. If you searched the longer one, it could be negative.
? What does a dummy node in front of the head give you?
- Faster access to the end
- Protection against cycles
+ Removing or replacing the head needs no special code
- Less memory
! The head then has a node before it, like every other node. Return `dummy.next`.
? In Binary Tree Maximum Path Sum, what does the recursive function return to the parent?
- The best path anywhere in this subtree
- The node's value plus both sides
+ The node's value plus the better side, or neither side if both are negative
- The number of nodes on the best path
! A parent can continue only a path that goes down on one side. The path that uses both sides is finished, so it only updates the best value.
? A program checks a binary search tree by comparing each node with its two children. What is wrong?
+ A node deeper in the tree can break the rule of an ancestor
- Nothing, this is correct
- It fails only for an empty tree
- It is correct but needs O(n²) time
! Every node on the right side of 10 must be larger than 10, not only the direct child. Pass a range (low, high) down.
? You store a tree as preorder values without marks for empty places. What is the problem?
- The text is too long
- The root cannot be found
+ Different trees can give the same text
- Negative values cannot be stored
! `1, 2` can mean that 2 is the left or the right child. With a mark for every empty place, the preorder is unique.
? When is a trie a better choice than a hash set of words?
- When you only ask for complete words
+ When you ask for prefixes or want to stop a search early
- When memory is very short
- When all words have the same length
! A hash set answers "is this word there?" with less memory. It cannot answer "does any word begin like this?".
? You want the 10 largest of a billion numbers. What do you keep in memory?
- A max-heap with all numbers
- A max-heap of size 10
+ A min-heap of size 10
- A sorted list of all numbers
! The top of the min-heap is the weakest of the current winners. A better number replaces it. The cost is O(n log 10).
? The median structure has a heap for the smaller half and one for the larger half. Which kinds are they?
- Both are min-heaps
+ The smaller half is a max-heap, the larger half a min-heap
- The smaller half is a min-heap, the larger half a max-heap
- Both are max-heaps
! The median is in the middle: at the largest of the small numbers and the smallest of the large ones. Both must be at the top.
? In Subsets II, why is the skip rule `i > start` and not `i > 0`?
- It is faster
- `i > 0` would read outside the array
+ `i > 0` would also skip an equal number one level deeper, and `[2, 2]` would be missing
- There is no difference
! Skip only the same choice at the same level. Deeper, the second 2 is the first choice and is allowed.
? N-Queens checks a cell with three sets. What identifies the two diagonals of a cell?
+ `row - col` and `row + col`
- `row * col` and `row / col`
- `row` and `col`
- `row % n` and `col % n`
! All cells on one diagonal have the same difference, and all cells on the other one have the same sum.
? A BFS marks nodes as visited when they are taken out of the queue. What happens?
- The result is wrong at once
- Nothing, it is the same
+ The same node can enter the queue many times
- It becomes a DFS
! Between adding and taking, other neighbours add the node again. Mark it when it goes into the queue.
? In Alien Dictionary, the words "abc" and then "ab" are next to each other. What do you return?
- "abc"
- "cab"
- Any order is right
+ An empty string, because this order is impossible
! A word cannot come after a longer word that begins with it, whatever the alphabet is.
? Which task can union-find NOT solve directly?
- Count the connected parts of an undirected graph
+ Find a cycle in a directed graph
- Find the edge that closes a cycle in an undirected graph
- Join accounts with a common email
! Union-find ignores the direction of an edge. For directed cycles use Kahn, or DFS with three colours.
? One edge of your graph has a negative cost, and there are no negative cycles. Which algorithm is always correct?
- Dijkstra with a heap
- BFS
+ Bellman-Ford
- Prim
! Dijkstra treats the nearest node as final, and a negative edge can make a longer way cheaper. Bellman-Ford does V - 1 rounds over all edges.
? Cheapest Flights Within K Stops with Bellman-Ford: why does each round read from a copy of the last prices?
- To save memory
- To find negative cycles
+ Or one round could use several flights in a row, and the limit would be broken
- Because the prices must stay sorted
! Round r must know only ways with at most r - 1 flights. Without the copy, a price improved in this round is used again at once.
? Coin Change with coins 1, 3 and 4. Which amount shows that "always take the largest coin" is wrong?
- 4
- 5
+ 6
- 7
! Greedy pays 6 as 4 + 1 + 1, three coins. 3 + 3 needs only two. For 7, greedy finds 4 + 3, which is the best.
? In the O(n log n) solution of Longest Increasing Subsequence, what does `tails[k]` hold?
- The k-th number of the longest sequence
+ The smallest last value of any rising sequence of length k + 1
- The length of the longest sequence that ends at k
- The index of the k-th smallest number
! The list helps to find the length. It is often not a real subsequence of the input.
? A 0/1 knapsack uses one array. Why does the loop over the capacity go from high to low?
- It is faster for the cache
- It saves the first row
+ So that each item is used at most once
- It makes the result sorted
! From low to high, `dp[a - x]` may already include x in this round. Then x is used again, which is the unlimited version.
? In Burst Balloons, which question gives independent left and right parts?
- Which balloon bursts first?
+ Which balloon bursts last?
- Which balloon is the largest?
- Which neighbours are equal?
! If k is the last one between i and j, its neighbours are the borders, and the left part never touches the right part.
? You want to attend as many meetings as possible in one room. How do you sort?
- By start time
- By length
- By number of overlaps
+ By end time
! The meeting that ends first leaves the most room for the rest. An exchange argument proves it. Each of the other three rules has a counterexample.
? You need the maximum of a range, and single values change all the time. Why is a plain Fenwick tree a bad fit?
- It needs too much memory
+ A maximum cannot be computed by subtracting two prefixes
- It cannot be updated
- It works only for sorted data
! For a sum, range = prefix minus prefix. For a maximum there is nothing to subtract. A segment tree combines whole pieces instead.
? What does `x & -x` give for x = 12 (binary 1100)?
+ 4
- 8
- 3
- 0
! It keeps only the lowest set bit, 0100, which is 4. A Fenwick tree uses it to jump.
? The pattern "ababaca" matched 5 letters, then the next letter does not fit. KMP continues with how many matched letters?
- 0
- 2
+ 3
- 4
! "ababa" has the longest border "aba". These three letters already match, so the text pointer does not go back.
? In an LFU cache, the last key of the smallest group c is used. What is the new smallest count?
- You must search all groups
+ c + 1
- 1
- c - 1
! The key itself moved to group c + 1, so that group is not empty. This is why O(1) is possible.
? RandomizedSet deletes in O(1). How?
- It marks the place as empty
- It shifts the elements after it
+ It moves the last element into the gap and updates its index
- It builds the array again later
! The order in the array does not matter, so the last element can fill the gap. Empty marks would make the random choice unfair or slow.
? Which start value makes Maximum Subarray (Kadane) wrong for `[-3, -1]`?
+ Best = 0
- Best = the first number
- Best = minus infinity
- Best = -3
! With 0 the result is an empty subarray, but at least one number is required. The right answer is -1.
? Count of Smaller Numbers After Self: the values go from -10⁹ to 10⁹, and n is 100,000. What do you do before you use a Fenwick tree?
- Make the tree 2 · 10⁹ long
- Take all values modulo n
- Remove the negative numbers
+ Replace each value by its rank
! Only the order matters. There are at most 100,000 different ranks.
? Which task is dynamic programming and not greedy?
- Join overlapping intervals
- Keep the most intervals without overlap
+ Choose intervals without overlap with the most total profit
- Find the fewest points that hit all intervals
! With different profits, a long and valuable interval can beat two that end earlier. So for each one you must compare "take" and "skip".

@@qa
? {0-1} How do you start when you see a coding problem for the first time?
! I ask about the input: size, empty input, negative numbers, duplicates. Then I solve one small example by hand and name the simple solution with its cost.

The size tells me what is allowed. For 100,000 items I need about O(n log n). Then I look at what the simple solution repeats, and which structure could remember it. I say my plan and ask if I should write it.
? {0-1} When do you use two pointers, and when a hash map, to find a pair with a given sum?
! With a sorted array, two pointers: O(n) time and O(1) memory. With an unsorted array, a hash map: O(n) time on average and O(n) memory.

If I need the original indexes, I prefer the map, because sorting changes them. If I need all different triplets, I sort, because then equal values stand together and are easy to skip.
? {1-2} Why is a sliding window O(n), although it has two loops?
! Both edges only move to the right. The right edge makes n steps. The left edge never passes it, so it makes at most n steps in the whole run, not per step of the outer loop. Together at most 2n.

The same argument holds for a monotonic stack: every element is pushed once and popped at most once.
? {1-2} How do you recognise that you can use binary search on the answer?
! Three signs. The task asks for the smallest or largest value that is enough. I can check one candidate quickly. And the check is monotonic: if a value is enough, every larger one is too.

Then I need a lower border, an upper border that surely works, and the check. Examples are the eating speed, the capacity of a ship, and the largest part of a split array. The cost is the check times the logarithm of the range.
? {1-2} How do you make sure that your binary search does not loop for ever?
! I always use the same form: `while lo < hi`, mid rounded down, then either `hi = mid` or `lo = mid + 1`. Mid is always smaller than hi, so the range gets smaller in both cases.

At the end lo equals hi, and that is the first value for which the condition holds. If "not found" is possible, hi starts one behind the last candidate. In Java and C++ I write `lo + (hi - lo) / 2` against overflow.
? {1-2} How does Floyd's algorithm find the start of a cycle?
! Slow makes one step, fast makes two. If there is a cycle, they meet inside it. Then I start a new pointer at the head, and move it and slow one step at a time. They meet at the start of the cycle.

The reason: at the first meeting, fast has walked exactly twice as far as slow. So the distance that slow has walked is a whole number of rounds. If slow walks the distance from the head to the start once more, it is at the start too. It needs O(n) time and O(1) memory.
? {2-3} Trapping Rain Water in O(1) memory: why may you finish one side without knowing the maximum of the other?
! The water depends on the smaller of both maximums. When the left wall is lower than the right one, there is a wall on the right that is at least as high as everything I passed on the left. So the left maximum is the smaller one, and I can finish this place.

I always move the side with the lower wall, so this stays true. Before that I would show the version with two arrays of maximums, because it is easier to check.
? {2-3} The array does not fit in memory. You need the k largest numbers, or all duplicates. What changes?
! For the k largest, I read the data once as a stream and keep a min-heap of size k. That needs O(k) memory, and several machines can each send their own k candidates.

For duplicates, I split the data by a hash of the value into files that fit in memory. Equal values land in the same file, so I can handle each file alone. The other way is an external sort: sorted pieces, then a merge. If a few wrong answers are allowed, a Bloom filter needs much less memory.
? {0-1} When do you use BFS and when DFS?
! BFS for the fewest steps when every step costs the same, because it visits nodes in order of distance. DFS when I must see everything or follow a whole path: connected parts, cycles, backtracking, values from below in a tree.

Both cost O(V + E). The memory differs: BFS holds one level, which is wide in a bushy graph. DFS holds one path, which is long in a deep graph. For very deep graphs I write DFS with my own stack.
? {0-1} What does a heap guarantee, and what not?
! Only the top is guaranteed: the smallest element in a min-heap. Each parent is not larger than its children, but the rest is not sorted, and searching for another element is O(n).

Reading the top is O(1), adding and removing are O(log n), and building from n elements is O(n).
? {1-2} Find the k-th largest element. Which solutions do you know, and which one do you choose?
! Sorting is O(n log n). A min-heap of size k is O(n log k) with O(k) memory. Quickselect with a random pivot is O(n) on average and O(n²) at worst, and it changes the array.

If all numbers are in memory and I need the answer once, I take quickselect. If they arrive as a stream or do not fit in memory, I take the heap. Across many machines, each one sends its own k largest, and one machine merges them.
? {1-2} How do you find a cycle in a directed graph, and why is a simple visited set not enough?
! A visited node can be reached again by a second way without any cycle: A to B, A to C, and both to D. So I need three states: not seen, on the current path, finished. An edge to a node **on the current path** is a cycle.

The other way is Kahn's algorithm: take nodes without open requirements. If some nodes remain at the end, there is a cycle among them. In an undirected graph I would use union-find, or DFS that ignores the edge to the parent.
? {1-2} Why does Dijkstra fail with negative costs? Give an example.
! Dijkstra says that the nearest open node is final, because every other way is already longer. A negative edge breaks this.

Example: A to B costs 2, A to C costs 5, C to B costs -4. Dijkstra takes B with 2 as final, but the way over C costs 1. Versions that allow a node to be taken again can still be right without negative cycles, but they lose their good running time. So I use Bellman-Ford, which can also report a negative cycle.
? {1-2} How does union-find get nearly constant time?
! With two improvements. Union by size hangs the smaller tree under the larger one, so the height stays at most log n. Path compression connects the nodes on the way closer to the root during every find.

Together, the average cost per operation is the inverse Ackermann function, which is below 5 for any real input. It cannot undo a union in this form. If edges are removed, I process them backwards, or use a version without path compression that can roll back.
? {2-3} You must check dependencies between 100,000 build targets, and run as many as possible in parallel. How?
! It is a directed graph. I count the open requirements of each target and start all with zero. When a target finishes, I lower the counters of those that depend on it, and start each one that reaches zero. The workers take from one ready queue, and the counters are changed under a lock or with atomics.

A cycle is found before the start with the same algorithm. I print the cycle itself, not only "there is a cycle". The shortest possible time is the longest chain of durations, the critical path. So I give targets on long chains a higher priority. More workers do not help beyond that.
? {2-3} A backtracking solution is too slow. What do you try, in which order?
! First I look for work that can never succeed: sort the input and stop when the rest is too large, and skip equal choices at the same level. Then I change the order of the choices: the most limited one first, such as the Sudoku cell with the fewest options. Wrong paths then end early.

Next I make the check cheap, with sets or bit masks instead of a loop. If the same remaining problem appears again on different paths, I add memory, and it becomes dynamic programming. If the task asks only for the number or the best value, I should have started there.
? {0-1} How do you recognise a dynamic programming problem?
! It asks for the best value, a number of ways, or if something is possible. There is a choice at each step, and different choices lead to the same rest. Then I can solve each rest once and remember it.

I start with one sentence: "a cell means …". Then I write the choice as a recursion, add a cache, and turn it into a table if the recursion gets too deep. If I must list all solutions, I think of backtracking.
? {1-2} Memoization or a table: which one do you write?
! In the interview, first the recursion with a cache. It follows my explanation, and it computes only the states that are needed.

A table has no recursion limit, is usually faster, and lets me drop old rows. For Edit Distance, one row is enough, so memory falls from O(m · n) to O(n). I offer this as the second step.
? {1-2} How do you prove that a greedy solution is correct?
! With an exchange argument. I take any best solution, replace its first choice with the greedy choice, and show that it stays valid and does not get worse. Then the same holds for the rest.

For meetings: the one that ends first can replace the first meeting of any best plan, because it ends no later. If I find no argument in a short time, I look for a small counterexample and think about dynamic programming.
? {2-3} Is the knapsack solution with O(n · W) polynomial?
! No, it is called pseudo-polynomial. W is a number, and its size in the input is only log W bits. One more digit in W makes the table ten times larger.

So it is good for small limits, such as 10,000. For a limit of 10⁹ with 40 items, I would split the items into two halves, build all sums of each, sort one and search in it: about 2²⁰ sums per half.
? {2-3} Fenwick tree or segment tree?
! For prefix sums with updates of single values, a Fenwick tree: a few lines, one array, a small constant.

For minimum, maximum, or updates of whole ranges, a segment tree. It combines ranges and does not need to subtract. Updates of whole ranges need lazy marks: a node remembers a change and passes it down only when somebody goes there. Both cost O(log n) per operation.
? {1-2} How does KMP avoid reading the text twice?
! Before the search, it computes for each prefix of the pattern the longest border: a part that is both its beginning and its end. After a mismatch with k matched letters, it goes on with the border of these k letters. They match already.

So the text pointer only moves forward. The cost is O(n + m) in every case, while the simple search can need O(n · m).
? {1-2} Design an LFU cache with O(1) operations. What is the key idea?
! A map from key to value and count, and for each count a list of keys in order of use. Using a key moves it from the list of c to the list of c + 1.

To evict in O(1), I keep the smallest count. It is 1 after each new key. And when the last key leaves the smallest group, the new smallest is c + 1, because this key has just moved there. So no search is needed.
? {2-3} Your O(n log n) solution is right, but the interviewer wants O(n). How do you search for it?
! I ask what the log is paying for. If it is sorting, I check whether I need the full order. Often a hash set (Longest Consecutive Sequence), counting with a small range, buckets by frequency, or quickselect is enough.

If it is a heap or a binary search inside a loop, I check if the pointer moves only in one direction. Then two pointers or a monotonic deque remove the log. I also say the price: usually more memory, or O(n) only on average.

@@sources
- LeetCode: problem set | https://leetcode.com/problemset/
- LeetCode: concurrency problems | https://leetcode.com/problemset/concurrency/
- NeetCode: list of 150 interview problems (data) | https://github.com/neetcode-gh/leetcode/blob/main/.problemSiteData.json
- doocs: LeetCode problem pages with levels | https://github.com/doocs/leetcode
- kamyu104: LeetCode solutions by topic | https://github.com/kamyu104/LeetCode-Solutions
