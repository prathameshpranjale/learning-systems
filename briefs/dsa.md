@@ 0 | How the coding round works, and how to find the pattern
Simple: In a coding interview you solve a problem in about 45 minutes while somebody listens. You do not have to invent anything new. You recognise a known pattern, write clean code and explain what you do. The size of the input is your best hint, because it tells you how slow your solution may be.
Like: The 45 minutes, step by step
- message-circle circle-help* | First 5 minutes: ask questions. Can numbers be negative? How large is the input?
- pencil > lightbulb* | Up to minute 13: one example by hand, the simple solution, then the better pattern.
- keyboard file-text | Up to minute 33: write the code, and say one short sentence for each block.
- bug~ > check | The rest: test aloud, also with an empty list. Then answer the last questions.
Remember:
- Say the simple solution and its cost first. A working simple solution is better than half of a perfect one.
- With up to 20 items you may try all subsets. With 100,000 items, comparing all pairs is too slow.
- Do not think in silence. Say each idea, also the ones that you reject, with one reason.
Quiz: 0

@@ 1 | Arrays, hashing and prefix sums: remember what you have seen
Simple: Slow solutions often look through the same data again and again. You can write down what you have seen and look it up in one step. A hash map is such a notebook: you ask for a key and get the answer at once. A running total does the same for sums.
Like: Notes about a money box
- piggy-bank > notebook-pen=3 | Each evening, you write down the total in your money box. | A running total, called prefix sum
- piggy-bank=10 > notebook-pen*=3? | Today it is 10. Since when did exactly 7 come in? You look for an old note with 3. | Look up "total now minus the wanted sum" in the hash map
- calendar! calendar! > notebook-pen* | Without notes, you would add up every group of days. Now one look is enough. | One pass over the data instead of all pairs of places
Breaks: You would read your notes line by line. A hash map goes to the right entry at once, at least on average.
Remember:
- Start the map with the total 0, seen once. Otherwise you miss all parts that begin at the first element.
- Ask the map first, then store the new total. If you look for the sum 0, a total would otherwise find itself.
- This also works with negative numbers, where a sliding window fails.
Quiz: 2, 3

@@ 2 | Two pointers: throw away many pairs with one step
Simple: You look for two items that fit together. A list of n items has about n²/2 pairs, and checking them all is slow. If the list is sorted, you can start with the first and the last item. Each comparison then proves that one of them cannot be part of an answer, so you drop it.
Like: Two boards for one shelf
- ruler=shortest ruler=longest | Two boards together must be exactly 2 metres. They lie in order, and you take the two at the ends. | One pointer at each end of a sorted list
- ruler ruler!=too_long | Too long. Even the shortest board does not help the long one, so it can never fit. Away with it. | The right pointer moves: all pairs with this item are done
- ruler!=too_short ruler | The next two are too short. Even the longest board left does not help the short one. Away with it. | The left pointer moves, for the same reason
Remember:
- Before you move a pointer, say which pairs you throw away. If you cannot say it, the step is probably wrong.
- To find a sum from both ends, the list must be sorted. For n items, sorting takes about n log n steps, the walk only n.
- If you need the original positions, use a hash map, because sorting changes them.
Quiz: 4, 5

@@ 3 | Sliding window: one pass instead of all subarrays
Simple: You look for the longest or shortest part of a list that follows a rule, and the items must stand side by side. Checking every part is slow. Instead you keep one part, the window, and move its two edges. Both edges only go forward, so you pass over the list once.
Like: A basket for two kinds of fruit
- tree-pine > apple shopping-basket | You walk along a row of trees and pick one fruit from each. Only two kinds are allowed. | The right edge moves and takes in the next item
- shopping-basket! > apple~ apple~ | A third kind comes in. You take out the oldest fruits until two kinds are left. | The left edge moves until the window follows the rule again
- shopping-basket ruler* | Now you count: is this the longest row of trees so far? Then you walk on, and never back. | Measure, keep the best, and go on. About 2n steps in all
Remember:
- It works only if the rule is one-way: when a window is bad, every larger window around it is bad too.
- With negative numbers, a longer part can have a smaller sum. Then use running totals and a map.
- For the longest part, measure after the repair. For the shortest part, measure while the window is still good.
Quiz: 1

@@ 4 | Stack and monotonic stack: who is still waiting for an answer
Simple: Sometimes an item cannot get its answer yet, because the answer comes later in the list. For example: when is the next warmer day? You put the waiting items on a pile, with the newest on top. That pile is a stack. One new item can answer many waiting ones at once.
Like: Who can reach the top shelf?
- user=160_cm user=150_cm | Guests arrive one by one. Each waits for the next taller guest to help. | The stack holds items that still wait. No item is larger than the one below it
- user*=180_cm > user~ user~ | A tall guest arrives and helps all smaller ones, the newest first. They leave. | A larger value takes all smaller values off the stack
- user=180_cm hourglass | Then the tall guest waits too, for somebody even taller. | The new item goes onto the stack
Remember:
- Each item goes onto the stack once and comes off at most once. So the work only grows in step with the list, O(n), despite two loops.
- Store positions, not values. A position gives you the value and also the distance.
- Use a stack for everything nested: brackets, folders, function calls. The last one opened closes first.
Quiz: 6, 7

@@ 5 | Binary search: one template for boundaries and for answers
Simple: You look for the smallest value that is enough, among very many values. If one value is enough, every larger one is enough too. So you test the middle. The answer tells you which half to forget. A billion candidates need only about 30 tests.
Like: The smallest shirt that fits
- shirt!=S,M shirt=L shirt=XL shirt=XXL | Shirts hang in order of size. You want the smallest one that you can get into. | A row of answers: no, no, yes, yes
- shirt*=middle > shirt~ shirt~ | The middle one fits, so all larger ones fit too. You forget them and keep this one. | Yes: the upper border moves to the middle
- shirt~ shirt!=too_small shirt | The next middle one is too small. You forget it and all smaller ones. | No: the lower border moves to one after the middle
Remember:
- Learn one version by heart. After a yes: hi = mid. After a no: lo = mid + 1. Mixed versions can run for ever.
- The list does not have to exist. You can search among possible answers, such as speeds or capacities.
- Say why every larger value works too. If you cannot, binary search is the wrong tool.
Quiz: 8, 9, 10

@@ 6 | Linked lists: change links without losing the rest
Simple: In a linked list, each item knows only where the next one is. So you can insert or move an item by changing a few links, and nothing has to shift. The danger is the order of your steps. If you overwrite a link too early, you lose everything behind it.
Like: Notes in a treasure hunt
- sticky-note > sticky-note > gift | In a treasure hunt, each note tells you only where the next note is. | Each node has a link to the next node
- pencil sticky-note! > sticky-note~ | You write a new place on the first note. Now nobody knows where the old way went on. | A link is overwritten, and the rest of the list is lost
- copy*=old_place pencil | Next time, you first write down the old place. Then you change the note. | Save "next", then change the link
Remember:
- Draw three nodes and number the arrows in the order in which you change them.
- Put a helper node in front of the first one. Then removing the first node needs no special code.
- To find a circle, let one pointer go one step and another go two. In a circle, they meet.
Quiz: 11

@@ 7 | Trees: what does each node tell its parent?
Simple: A tree is data with branches, such as folders in folders. Most tree problems have a short solution: each point asks the points below it the same question, combines their answers and gives one result to the point above. The hard part is to decide what that one result is.
Like: Counting the people in a company
- crown=director > user user | The director wants to know how many people work here, and asks only the two managers. | The function starts at the top, the root
- user=manager > users | Each manager asks the people directly below, with the same question. | The function calls itself for each child
- users > user*=12 > crown | Each one adds up the answers, plus one for themselves, and reports one number to the person above. | The return value: what the parent can use
Breaks: The report is not always the answer. For the longest path, a node reports only its better side, and notes left plus right in a separate place.
Remember:
- Write one sentence before the code: "My function returns ..., and it updates ...".
- In a search tree (smaller values left, larger right), a node must fit the rules of all nodes above it, not only of its parent.
- If you save a tree as text, mark the empty places. Without marks, different trees can give the same text.
Quiz: 12, 13, 14

@@ 8 | Tries: search by prefix
Simple: You type two letters, and the search field suggests words. To do this fast, a program needs a structure that knows beginnings of words. A trie stores words letter by letter. Words with the same beginning share the same path, so a few steps answer a question about many words at once.
Like: A house with letters on the doors
- door-open=a > door-open=p | Behind door A are new doors for the second letter. You spell a word by walking. | One step per letter. Same beginnings share the way
- flag*=app > door-open=l | A flag says: a word ends here. But the way goes on, to "apple". | The end mark: "app" and "apple" are both stored
- door-open > door-closed!=none | You look for the next letter, and there is no such door. You can go home. | No word begins like this: stop early
Remember:
- Use a trie when beginnings matter. For whole words only, a hash set is enough and needs less memory.
- Do not forget the end mark. Without it, "app" seems to be stored as soon as "apple" is.
- The number of steps depends on the length of the word, not on the number of words.
Quiz: 15

@@ 9 | Heaps: the best element, again and again
Simple: Sometimes you need only the best item, again and again, while new items keep coming. Sorting everything each time is too much work. A heap always has the smallest item ready at the top, or the largest if you build it that way. The rest is not fully sorted, and that saves the work.
Like: The ten best scores on the wall
- trophy list-ordered=10_best | A games hall shows only the ten best scores of all time. | A heap with k places, and not all numbers
- user > list-ordered!=10th | A new player compares with one score only: the weakest on the wall. | The top of a min-heap is the smallest of the winners
- x=old > list-ordered*=new | The new score is better. So the weakest one goes, and the new one comes in. | Replace the top. That takes few steps, O(log k)
Breaks: The list on the wall is sorted. A heap is not. Only its top is sure, and a new weakest score comes up after each change.
Remember:
- For the k largest numbers, use a heap with the smallest on top. It sounds wrong, but the weakest winner must go first.
- Two heaps give the middle value of a stream: one for the smaller half, one for the larger half.
- Python and Java give the smallest item first, C++ gives the largest first.
Quiz: 16, 17

@@ 10 | Backtracking: choose, go deeper, undo
Simple: Some tasks ask for all solutions, or for one that follows strict rules, as in Sudoku. You build it step by step. When no next step is possible, you take back the last one and try something else. The number of possibilities grows very fast, so you must notice a dead end early.
Like: Guests who do not like each other
- user > armchair armchair~ | You seat the guests one after another. Each seat is a choice. | Choose, then go one step deeper
- armchair armchair user! | For the next guest, every free seat is beside an enemy. | A rule is broken: this path is a dead end
- undo-2* user > armchair | You do not start again. You move only the last guest to another seat and go on. | Undo the last choice and try the next one
Remember:
- Everything you change before going deeper must be changed back after it, also when you return early.
- It fits small inputs: about 20 items for all subsets, about 10 for all orders.
- If the task asks only for the number of ways or the best value, think of dynamic programming first.
Quiz: 18, 19

@@ 11 | Graphs with BFS and DFS
Simple: A graph is a set of points with connections: streets, friends, squares on a board. Many problems are graphs without saying so. To find the way with the fewest steps, visit everything that is one step away, then everything two steps away, and so on. This is called BFS.
Like: News in a village
- user* megaphone | One person in a village hears some news. | The start point
- user > user* user* | Each day, those who heard it yesterday tell their neighbours. | BFS goes in rounds: distance 1, then distance 2
- calendar=day_3 user~ user* | Who knows it already is not counted again. The day you hear it is your distance. | Mark each point once. The first arrival is the shortest
Breaks: This works because each step takes one day. If steps have different costs, you need another method, such as Dijkstra.
Remember:
- First say what a point is and what a connection is. Then the problem is half solved.
- Mark a point when it goes into the queue (the waiting line), not when it comes out. Otherwise it is added many times.
- DFS, which follows one way to its end, finds a way but not always the shortest one.
Quiz: 20

@@ 12 | Topological sort and union-find
Simple: Some tasks must wait for others. Topological sort finds an order for them, or shows that no order is possible. Another question is which things belong together, while new connections keep coming. Union-find answers it: it keeps groups and joins them quickly.
Like: Planning a wedding
- clipboard-list > cake* shirt* | Some jobs must wait for others. You start with the jobs that wait for nothing. | Topological sort: take items with no open requirement
- check=date > mail* hotel* | The date is fixed, so the invitations can go out. Each finished job frees others. | Count down open requirements. If some never reach zero, the tasks wait in a circle
- users > handshake users | Two groups of guests turn out to be related. Now they are one family with one speaker. | Union-find: join two groups under one root
Breaks: A family can break apart again. Union-find cannot take a connection away.
Remember:
- Tasks that are free at the same moment can run in parallel.
- To ask if two things are connected, compare the speakers (roots) of their groups.
- Union-find ignores directions. To find a circle among tasks with a direction, use topological sort.
Quiz: 21, 22

@@ 13 | Shortest paths and minimum spanning trees
Simple: The way with the fewest steps is not always the cheapest. When steps have different costs, you need another method. Dijkstra's algorithm always goes on from the nearest place that is still open. It is right as long as no cost is below zero.
Like: The fastest way home
- house=10_min route=3+3_min | The direct road takes 10 minutes. Two small streets take 3 minutes each. | Fewest steps and lowest cost are different questions
- map-pin*=3_min map-pin~=10_min | You always go on from the place that you can reach first. | Dijkstra takes the nearest open node from a heap
- x=10 > check*=6 | Over this place, home takes only 6 minutes in total. You cross out the old 10. | A better distance replaces the old one
Breaks: A street never gives you time back. If a cost can be negative, the nearest place is not final, and you need the slower Bellman-Ford method.
Remember:
- Choose by the costs: all equal, BFS. Not negative, Dijkstra. Negative or a limit on steps, Bellman-Ford.
- Dijkstra with negative costs can give a wrong result, and no error tells you.
- A minimum spanning tree connects all points as cheaply as possible. It does not give the shortest ways.
Quiz: 23, 24

@@ 14 | Dynamic programming 1: one sequence, one number per place
Simple: Some problems contain the same smaller problem many times. A plain solution solves it again each time, and takes far too long when the input is large. Dynamic programming solves each small problem once and writes the result down. Bigger results are then built from the small ones.
Like: Paying 6 with few coins
- coins=1 coins=3 coins=4 | You have many coins of 1, 3 and 4. You want to pay 6 with as few coins as possible. | The best value is asked, and each step is a choice
- coins=4 coins=1 coins!=1 | You take the largest coin first and need three coins. That is not the best. | The greedy rule fails here
- notebook-pen* > coins=3 coins=3 | So you note the best way for 1, 2, 3 and so on. For 6 you use the note for 3: one coin more. | A table: each cell is the best result for one amount
Remember:
- Before any code, finish the sentence "a cell means ...". If it is unclear, the rest will be wrong.
- Mark an impossible amount as infinity, not as 0. Otherwise it looks like the best result.
- Start with the plain recursion (a function that calls itself) and add a memory. Turn it into a table afterwards.
Quiz: 25, 26, 35

@@ 15 | Dynamic programming 2: two texts, knapsacks and ranges
Simple: Sometimes one number does not describe what is left to solve. You need two: which items you have looked at, and how much room you have. Or how far you are in each of two texts. Then the notes become a table with rows and columns, and each cell uses cells that are already filled.
Like: Packing for a hike
- backpack=5_kg tent camera book | Your backpack can carry only 5 kilos. You want the most useful things in it. | Choose items under a limit: the knapsack problem
- tent > check=2_left x=5_left | For the tent you compare: take it and have 2 kilos left, or leave it and keep all 5. | Each item: take it or skip it
- table-2* > backpack | You write the best result for each number of things and each weight. Later rows use earlier ones. | A cell has two indexes: items and room
Remember:
- If one index must know something about the past, that something is your second index.
- If you keep only one row of the table, fill it from high to low to use each item once. From low to high, an item can be used again.
- If removing an item changes the neighbours of others, ask which one goes last, not first. Then the left and right parts are independent.
Quiz: 27, 28

@@ 16 | Greedy choices and intervals
Simple: A greedy method takes the best next step and never looks back. It is short and fast, and often wrong. So you must give a reason why it is right for this task. It fits many questions about times with a start and an end, such as meetings in one room.
Like: One tennis court, many games
- users users > calendar | Many groups want the same court today. You want as many games as possible. | Intervals with a start and an end
- clock*=ends_first check | You take the game that ends first. It leaves the most time for the others. | Sort by end time, then take each one that fits
- timer!=shortest x x | Taking the shortest game first would be wrong. It can lie in the middle and block two others. | One small counterexample shows that a rule is wrong
Remember:
- To prove your choice, replace the first step of any best plan with yours, and show that it gets no worse.
- No proof after two minutes? Look for a small counterexample and think of dynamic programming.
- If each meeting has its own profit, taking the earliest end is wrong. You must compare "take" and "skip".
Quiz: 29, 37

@@ 17 | Range queries: Fenwick trees, segment trees, counting while merging, sweep line
Simple: You often need the sum of a part of a long list, and the values keep changing. Adding up each time is slow. Ready-made running totals are slow to repair after a change. A Fenwick tree stores sums of blocks of different sizes. Then reading and changing both need only a few steps.
Like: Signs in a large car park
- car=row_1 > sigma!=all_signs | Each sign shows the cars from row 1 up to there. One more car in row 1, and every sign is wrong. | Running totals: one change repairs up to n values
- sigma=1-4 sigma=5-6 sigma=7 | New signs count blocks of rows. For rows 1 to 7, you add three signs. | A Fenwick tree reads a few blocks
- car=row_7 > sigma*=7 sigma*=1-8 | One more car in row 7 changes only the signs of blocks with row 7 in them. | An update changes at most about log n places
Remember:
- If nothing changes, plain running totals are enough. If single values change, take a Fenwick tree.
- For a maximum or minimum, take a segment tree, which stores one result per block. You cannot subtract one maximum from another.
- If values are huge or negative and only their order matters, replace each one by its rank.
Quiz: 30, 36

@@ 18 | Bits, maths and string matching
Simple: Every number in a list appears twice, except one. How do you find it without extra memory? A trick with bits, the zeros and ones of a number, does it. Other tricks compute large powers in a few steps, or find a word in a long text without going back. They are hard to invent, but quick to learn.
Like: The guest who did not leave
- user > toggle-right lightbulb* | Each guest has a personal lamp. On arrival, the guest presses the switch: on. | XOR puts a number in
- user > toggle-left lightbulb~ | On leaving, the guest presses again: off. As if nobody had been there. | The same number twice: x ^ x = 0
- lightbulb~ lightbulb*=Ann lightbulb~ | At night one lamp is on. So you know who is still in the house. | The number that appears only once is left
Breaks: XOR has no lamp for each number. All numbers share the same few bits, but pairs still cancel out.
Remember:
- "Every number appears twice, except one" means XOR. It needs no extra memory.
- For x to the power of n, square again and again. That needs about log n steps instead of n.
- KMP prepares a table of the pattern first. After a mismatch it goes on and never goes back in the text.
Quiz: 31, 32

@@ 19 | Design a data structure: combine two simple ones
Simple: You must build a collection where every operation is fast: add, delete, find, pick one at random. No simple structure can do it all. So you combine two that help each other. The difficult part is to keep them in agreement after every change.
Like: Bags in a museum cloakroom
- luggage=1 luggage=2 luggage=3 clipboard-list | Bags stand in a row without gaps. A list says which name has which place. | An array, and a hash map from value to position
- luggage=1 x=gap luggage=3 | Somebody takes bag 2. Moving up all bags behind it would take long. | Shifting an array takes up to n steps, O(n)
- luggage*=3 > x=gap clipboard-list* | Instead, only the last bag moves into the gap. Then you correct its place in the list. | Move the last element and update its index. Always few steps, O(1)
Remember:
- List the operations with their cost first. Then find one structure for each of them.
- Say one sentence that must always be true, for example "the map always holds the right position".
- An LRU cache is a hash map plus a linked list. The map finds the entry, and the list knows the order of use.
Quiz: 33, 34
