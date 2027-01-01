@@ 0 | From source file to running process
Simple: C and C++ programs are turned completely into machine code, the language of the processor itself, before they run. Each file is translated alone. At the end, a tool called the linker joins the pieces into one program. The result starts very fast, but while it runs nobody checks your mistakes.
Like: A book by several authors
- pen-line file-text~ > file-text | Each author writes one chapter alone. "See chapter Add" stays open for now. | The compiler sees one file and leaves addresses open
- file-text file-text > book* | The editor joins the chapters and fills in the page numbers. | The linker joins all files and fills the addresses
- file-text > circle-help! | One chapter is missing. The editor stops and names it. | "undefined reference": no definition was found
Breaks: An editor reads the chapters and sees contradictions. The linker compares only names, so two files can disagree about a struct, a group of values stored together, and still fit together.
Remember:
- A header, a file that lists functions, is only a promise. If it differs from the library, a C program still builds, but fails when it runs.
- "undefined reference" comes from the linker. Look for a missing file or library, or a wrong order.
- Build with -g also for production. Without it, a crash report has no line numbers.
Quiz: 0, 1

@@ 1 | Types, bytes and how a struct lies in memory
Simple: Memory holds only bytes. A type says how many bytes belong together, and how to read them. Large values must start at certain places, so the compiler leaves unused gaps between small and large ones. A good order of the fields makes the same data smaller.
Like: Bikes and buses in a parking lot
- bike x! bus bike | A bus may start only at a thick line. A bike in front of it leaves an empty gap. | Padding: unused bytes before a large field
- bus bike bike > badge-check* | Put the bus first and the bikes behind it. The gaps nearly disappear. | Sort the fields from large to small
- map > building=other_city x! | Another city paints its lines differently. Your plan does not fit there. | Another system can use other sizes and orders
Remember:
- Sort struct fields from large to small. With 100 million records, this saved a third of the memory in the lesson.
- Never send or store a whole struct. Write each field with a fixed size and byte order.
- Do not mix signed numbers with unsigned ones, which have no minus: -1 becomes a huge number, and the comparison is wrong.
Quiz: 2, 3, 5

@@ 2 | Pointers, arrays and strings from zero
Simple: Every place in memory has a number, its address. A pointer is a variable that holds such an address. With it, a program can reach a value without copying it. But the pointer does not know if the value still exists, or how many values stand there.
Like: A note with a hotel room number
- sticky-note=12 > bed* | The note says "room 12". It is not the room, it only tells you where to go. | A pointer holds the address of a value
- bed=12 > bed=13 | Add one, and you stand at the next room. | `p + 1` is the next element, not the next byte
- bed=last > fence! | Nobody stops you after the last room. You may walk into a wall or a stranger's room. | No check at the end of an array
- sticky-note=12 > user-x! | Your friend has left long ago. The note still says 12. | A dangling pointer: the object is gone
Breaks: In a hotel, a stranger would complain. In C a wrong address often gives no error at all, only wrong data.
Remember:
- Give a function the pointer and the length. The pointer alone does not know where the array ends.
- A C string ends with a zero byte, so a copy of "cat" needs 4 bytes.
- Read const from right to left: `int *const p` is a fixed pointer to a number that may change.
Quiz: 6, 7, 8

@@ 3 | The stack: what one function call costs
Simple: When a function calls another one, the program must remember where to go on afterwards. It writes this on a pile in memory, the stack. The values of the function lie there too. When the function ends, its part of the pile is gone. The pile is fast but small.
Like: Work with interruptions
- phone file-text > layers* | The phone rings. You write down where you stopped and put the sheet on a pile. | A call stores the return address on the stack
- layers > file-text* undo-2 | After the phone call you take the top sheet and go on from there. | ret takes the address and jumps back
- phone phone phone > layers! | Each phone call starts another one. The pile grows until it falls over. | Endless recursion: stack overflow
Breaks: You can read an old sheet again later. Data on the stack must not be used after its function has ended.
Remember:
- Limit the depth when the input decides it, for example with nested brackets. Otherwise a small message can crash the server.
- Never return the address of a local variable. The next call uses the same place.
- Large buffers belong on the heap, the big store of memory in the next lesson, because a stack can be small.
Quiz: 10, 11, 12

@@ 4 | The heap: what malloc and free really do
Simple: Sometimes a program knows only while it runs how much memory it needs. It then asks a function called malloc for a block, and gives it back with free. The operating system hands out only large pieces, and asking it is slow. So malloc keeps a store and cuts small blocks from it.
Like: The paper cupboard in the office
- user > inbox* | You need paper. Some sheets that you returned a moment ago lie in your own tray. | Fast: the free list of this thread, one of several workers in the program
- inbox~ > archive | The tray is empty, so you go to the shared cupboard and wait for its key. | Slower: shared lists behind a lock
- archive~ > truck! | The cupboard is empty too. The warehouse sends whole boxes only. | Slowest: the kernel, the core of the system, gives whole pages of memory
- package! > truck~ | A box can go back only when it is empty. One pencil inside keeps it here. | Fragmentation: memory is free but not returned
Remember:
- High memory after a peak is not always a leak. One small living block can hold a lot of free memory.
- Do not allocate a large new buffer for each request. Keep one and use it again.
- Plan the memory of a server for its peak, not for its average.
Quiz: 13, 14, 15

@@ 5 | Memory bugs, and the tools that find them
Simple: In C and C++ you must give memory back yourself, and nobody checks how you use it. You can forget it, give it back twice, or use it after you gave it back. The program often goes on and fails much later in another place. Special tools find the real spot.
Like: The locker at the swimming pool
- user > key! | You give your locker back, but you secretly keep a copy of the key. | free, but a copy of the pointer remains
- user-check > lock* | A new guest gets the same locker. | The next malloc often returns the same block
- umbrella! > shirt! | You put a wet umbrella inside. The new guest finds wet clothes and has no idea why. | The crash appears in innocent code
- shield-check* > key! | A guard checks every key and stops you at the door. | AddressSanitizer, a test tool, stops at the first bad access
Remember:
- The line that crashes is often not the line with the mistake. Look for who freed the memory.
- Run your tests with AddressSanitizer. It shows where the memory was used, freed and allocated.
- These tools see only code that runs, so they are as good as your tests.
Quiz: 16, 17, 18

@@ 6 | Undefined behaviour, attacks and defences
Simple: C and C++ forbid some actions but do not say what happens if you do them, for example reading past an array. The compiler assumes that you never do it. So it may even delete a safety check that looks useless. Attackers use such mistakes to take over programs.
Like: The bridge without a scale
- handshake > route | You promise the builder: no heavy truck will ever use this bridge. | Your code promises to avoid undefined behaviour
- scale~ > trash-2 | So the builder removes the scale and the warning sign. They seem useless. | The compiler deletes the check
- truck! > route! | One day a heavy truck comes. Nothing stops it. | The bad value arrives, and the guard is gone
Breaks: A bridge breaks with a loud noise. A program may go on with wrong data, and nobody notices.
Remember:
- Check before you calculate. If you test for a too large result (overflow) only afterwards, the compiler may delete the test.
- "It works here" proves nothing. Another compiler or compiler setting can change the result.
- Defences such as random memory addresses make attacks harder. They do not repair the mistake.
Quiz: 19, 20

@@ 7 | C++ objects: constructors, RAII, copy and move
Simple: A C++ object can run code when it is created and when its life ends, at a known moment. So an object can take something, such as a file, and always give it back by itself. And when you hand over an object, you can copy its content, which can be slow, or move it, which only changes the owner.
Like: A rented storage room
- user > warehouse* key | The contract starts and you get the key. When it ends, the room is always given back. | RAII: taken at the start, released at the end
- warehouse > warehouse=2 | A friend wants the same things. You rent a second room and fill it. This takes long. | Copy: a new block with the same content
- key* > user | You do not need your things any more. You hand over the key. Done in a second. | Move: only the pointer changes its owner
Breaks: std::move hands over nothing by itself. It only says "you may take it". Without a move function, the object is copied silently.
Remember:
- Let an object own each file, lock or memory block. Its destructor, the code at its end, always gives it back.
- Best is a class whose members clean up after themselves. Then you write no copy, move or destructor code.
- Mark move constructors noexcept, a promise that they never throw. Otherwise a growing vector copies its elements.
Quiz: 21, 22, 23

@@ 8 | Smart pointers, exceptions and who owns what
Simple: A plain pointer does not say who must delete the object. A smart pointer does, and it deletes the object by itself at the right moment. There is one kind for a single owner, and one kind that counts several owners. Then the last owner deletes the object.
Like: The last one locks the office
- key > user* | One person has the only key. Whoever gets it next must take care of the office. | unique_ptr: one owner, can be handed over
- clipboard-list* > lock | Several people work there. A list counts them, and the last one locks up. | shared_ptr: the counter reaches 0, then delete
- user! user! lock-open! | Two people each wait for the other to leave first. The office is never locked. | A cycle: both counters stay at 1
- phone > circle-help | A caller only asks if somebody is still there, and is not on the list. | weak_ptr looks without owning
Remember:
- Start with unique_ptr. Use shared_ptr only when it is really unclear who finishes last.
- Ownership goes in one direction, from parent to child. The way back is a weak_ptr.
- An exception, an error that leaves the function at once, is slow. Use it for rare failures, not for a normal "not found".
Quiz: 24, 25

@@ 9 | Virtual functions, templates and lambdas in memory
Simple: Often one call must do different things for different types. C++ can choose the right function while the program runs, with a virtual function. Or the compiler writes separate code for each type before the run, with a template. The first is flexible, the second is usually faster.
Like: Starting the machines in a workshop
- printer drill > tag* | Each machine has a tag with the number of its manual. | Each object holds a pointer to a table
- tag > book > cog | You want to start one. You read the tag, open the manual, and do what it says. | Virtual call: look up, then call
- user=printer user=drill > zap* | Or you train one worker for each machine. Nobody has to look anything up. | Template: own code for each type
Breaks: Reading a manual takes long. A virtual call costs only nanoseconds. The larger loss is that the compiler cannot look inside the called function.
Remember:
- Pass a Circle as a reference to Shape. If Shape is passed by value, only the Shape part is copied.
- A base class that is deleted through a base pointer needs a virtual destructor.
- A lambda is a small function without a name. Do not return one that refers to a local variable: the variable is gone by then.
Quiz: 26, 27

@@ 10 | The standard library inside: containers and their real cost
Simple: C++ has ready containers for groups of values. A vector keeps all values side by side, and others spread them over the memory. Values side by side are read much faster, because the processor fetches neighbours together. So vector is the normal choice.
Like: One notebook, or pages all over the house
- book-open > eye* | All pages are in one notebook. You read on without getting up. | vector: one block of memory
- file-text > footprints file-text! | Each page lies in another room and says where the next one is. You walk all day. | list: each step can wait for main memory
- book! > copy book*=larger | The notebook is full. You copy all pages into a larger one and throw the old one away. | Growth: old pointers into it are now invalid
Breaks: You copy a notebook only once in a while and by hand. A vector grows by a large step each time, often to double its size. So on average one insertion stays cheap.
Remember:
- Start with vector. In the test, a list with scattered nodes was about 500 times slower to read than a vector.
- After a vector has grown, do not use old pointers or iterators, which mark a position in it. They lead to the old block.
- If you know the size, call reserve. This avoids one very slow insertion in the middle of a request.
Quiz: 28, 29, 30

@@ 11 | Threads in C++: the parts that are special here
Simple: Two threads, workers inside one program, can work on the same data. If one writes while the other reads, and nothing sets an order, C++ promises nothing at all about the whole program. So threads need a clear signal that says "the data is ready". C++ has special variables and locks for this.
Like: A parcel box with a flag
- flag! > box~ | The flag goes up too early. The neighbour opens the box, and it is still empty. | No order: the reader sees unfinished data
- package > box flag* | First put the parcel into the box. Only then raise the flag. | Write the data, then store with release
- eye > flag package* | The neighbour looks for the flag first, and only then opens the box. | Load with acquire, then read the data
Breaks: The neighbour sees your hands move in order. The compiler and the processor may swap your steps if you do not forbid it.
Remember:
- A data race can pass every test. ThreadSanitizer finds it even in a run with the right result.
- volatile does not make data safe between threads in C++. Use std::atomic, a variable made for this, or a lock.
- Use std::jthread. It asks the thread to stop and waits for it. A forgotten std::thread ends the program.
Quiz: 32, 33

@@ 12 | Systems programming: files, sockets, processes and signals
Simple: A program cannot touch files or the network itself. It asks the kernel, the core of the operating system. The kernel may do only a part of what you asked, and then it tells you how much. Good programs check every answer and ask again.
Like: Messages on a long paper strip
- message-square message-square > file-text | You write two messages on one paper strip and send it off. | TCP carries bytes, not messages
- file-text > scissors! file-text file-text | The strip arrives in pieces. It was torn anywhere, also in the middle of a word. | One read can return a part, or two messages
- file-text file-text > puzzle* mail-open | The reader collects pieces up to an end mark, and only then reads the message. | Loop, buffer, and a separator or a length
Remember:
- read and write may handle fewer bytes than you asked for. Put them in a loop.
- A socket is your end of a network connection. When read returns 0 on it, the other side has closed.
- A signal is a message such as "please stop". Its handler only sets a flag, and the normal code then stops the program cleanly.
Quiz: 34, 35

@@ 13 | Performance: what makes native code fast, measured
Simple: A processor calculates much faster than it can fetch data from memory. So the speed of a program depends mostly on where its data lies. C and C++ let you choose this place. First measure which part is slow, and then change only that part.
Like: Boxes from the cellar
- box > tag file-text~ file-text~ | You need many prices. Each box from the cellar holds one price and much other paper. | Structs: most of each cache line, the 64 bytes fetched in one go, is not used
- box* > tag tag tag | Pack only prices into a box. One walk brings many of them. | An array of prices: every byte is useful
- circle-help > box!=wrong footprints | You do not wait to hear which box is next. You guess and fetch one. A wrong guess costs a second walk. | The CPU guesses the result of an if
Remember:
- Values that are used together should lie together. This often helps more than a clever trick.
- Never optimise from a feeling. A profiler shows which function uses the time.
- A CPU profile does not show waiting. If the processor is idle, look at locks, disks and other services.
Quiz: 36

@@ 14 | C, C++ or Rust: choosing, calling from Python and Java, and who uses them
Simple: C and C++ are very fast, but their mistakes are dangerous. Rust is a language that finds many of these mistakes before the program runs. Often only one small part must be fast. Then you write that part in such a language and call it from Python or Java.
Like: The ferry to the fast workshop
- user > ship=1 factory | Over the river is a fast workshop. But each crossing by ferry takes time. | A call from Python into C costs extra
- ship! ship! ship! | You send each part alone. The trips take longer than the work. | A million tiny calls are slower than before
- boxes > ship* factory | You fill the ferry once with all the parts. Now the workshop pays off. | One call with a whole array, as in NumPy
Breaks: A fire in the workshop does not burn your side of the river. A crash in a C library ends the whole Python process.
Remember:
- Cross the border rarely and with much data. One tiny call for each item can make the program slower.
- Do not choose C++ for a service that mostly waits for a database. Faster code saves almost nothing there.
- Run native code that reads files from outside in its own process with limits.
Quiz: 37

@@ 15 | Production cases: from the symptom to the line of code
Simple: Many failures start when a program believes something without checking it, for example a length in a message. Often the program then breaks far away from the real mistake. The line that crashes shows only the damage. So you follow the traces back to the cause, step by step.
Like: The copy shop that trusts the form
- file-text=says_1 > printer | A customer gives one page and writes "1 page" on the form. One copy comes back. | A heartbeat message with the right length
- file-text!=says_24 > printer | Another one gives one page but writes "24 pages". The clerk does not count. | Heartbleed, a famous bug: the length was never compared
- printer > lock-open! | The clerk also copies the secret papers that lie behind the page. | The server sends its own memory
- list-checks* > ban | Now the clerk counts first and refuses a wrong form. | Compare the length with what arrived
Remember:
- A length that comes from outside is a claim. Compare it with the bytes that really arrived.
- A crash at a small address such as 0x8 usually means a null pointer (address 0) plus the position of a field.
- Treat configuration like code: check it, and give it to a few machines first.
Quiz: 38, 39, 40

@@ 16 | Interview exercises with full solutions
Simple: Some small tasks come up again and again in C and C++ interviews, such as copying memory or building a cache. They look easy, but each has one place where most people fail. A good example is copying text to a place that overlaps with the old one.
Like: Move "abcd" two places to the right
- box=a box=b box!=a box!=b box!=a box!=b | Six places hold abcdef. Copied from the front, a and b overwrite c and d too early.
- box=a box=b box*=a box*=b box*=c box*=d | Copied from the back, d moves first, then c, b and a. Nothing is lost.
Remember:
- Use memmove when the two areas can overlap. memcpy does not allow it.
- Say first who owns the memory, what happens with empty input, what happens on failure, and the cost.
- An LRU cache removes what was not used for the longest time. It needs a hash map to find, and a list for the order.
Quiz: none

@@ 18 | Coding round: implement it in C and C++
Simple: In these tasks you rebuild known tools, such as a growing array or a small malloc. The interviewer watches one thing above all: who owns the memory, also when a step fails in the middle. A good solution leaves the old data untouched until all risky steps are done.
Like: A full array needs more room
- boxes!=full package~=larger | The old block is full. Get a larger block, and leave the old one as it is.
- plus* > package=larger | Build the new element first. It may be a copy of an element in the old block.
- boxes > package*=larger | Bring over the old elements. Move them only if the move cannot fail.
- undo-2 > boxes* | If a step fails, throw the new block away. The old one is still complete.
Remember:
- Do everything that can fail in the new block, and switch over at the very end.
- Check before you multiply or add. After an overflow it is too late.
- In a hash map that is one array, an emptied slot can hide later keys. Leave a mark or move them back.
Quiz: 42, 44, 46

@@ 19 | What does this print, and why? C and C++
Simple: A short C or C++ program can have three kinds of answer. Some have one fixed output. In some the compiler may choose between several results. And some break a rule, so that no output is promised at all. First say which kind you see.
Like: Three lines, three kinds of answer
- lock* hash=2 | `vector<int> v{3, 1}` always has two elements, 3 and 1. This answer is fixed.
- shuffle hash=? | `make(read(), read())`: the compiler may choose which read comes first.
- ban! hash! | `j = j++ + ++j` changes j twice without an order. No output is promised.
Remember:
- "I tried it, and it printed 5" is no answer when the rules promise nothing.
- Make one change per line. Then nobody has to think about the order.
- Members are created in the order of their declaration. The order in the constructor list means nothing.
Quiz: 41, 43, 45
