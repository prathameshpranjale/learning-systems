short: Matrix multiplication turns one list of numbers into another. The rank says how many independent directions survive this step. A low rank means that two thin matrices can replace a big one.
lessons: ai-tools/9, llm-architecture/0, llm-architecture/14
---
## In plain words
Think of a paint shop with 200 colours on the wall. If every colour is a mix of the same three basic paints, the shop needs only three buckets and a recipe for each colour. The wall looks rich, but there are only three independent things behind it.

A matrix is a table of numbers. **Matrix multiplication** uses that table to turn an input vector (a list of numbers) into an output vector. Columns are *independent* when none of them is a mix of the others. The **rank** is the largest number of independent columns that you can pick from the matrix. It is the number of buckets behind the wall.

## Why it exists
A language model is mostly matrix multiplication. Every [[attention]] projection and every [[feed-forward]] layer multiplies a vector by a table of learned weights. If you know the shapes, you can calculate memory, time and parameter count with a pencil.

The rank answers a second question: does this table really need all its numbers? A 4,096 × 4,096 matrix stores 16.8 million values. If its rank is only 16, two thin matrices with 131,072 values together describe it exactly. Without this idea, adapting a model would mean training and storing a full-size change for every matrix. [[lora]] exists because a change of low rank is often good enough.

## How it works
### Multiplication
The shapes decide what is allowed: (m × **n**) times (**n** × p) gives (m × p). The two inner sizes must be equal, and they disappear.

Each output number is a **dot product**: take one row of the left matrix and one column of the right matrix, multiply the pairs, and add the results. So the product needs m × n × p multiplications.

There is a second way to look at the same calculation, and it explains rank. The result of `A × x` is a **mix of the columns of A**. The numbers in x say how much of each column to take. Whatever x you send in, the output can only be a mix of those columns.

### Rank as a narrow door
Let A turn n numbers into r numbers, and let B turn these r numbers into m numbers. When r is small, everything must pass through a narrow door:

```graph
node Input x 0 0
node A 1 0 store
node r numbers 2 0 queue
node B 3 0 store
node Output 4 0
Input x -> A: n numbers
A -> r numbers: shrink
r numbers -> B: r only
B -> Output: m numbers
```

What A drops cannot come back in B. Therefore the rank of B × A is **at most r**, however large m and n are. In general, the rank of a product is never larger than the smallest rank of its factors.

### Finding the rank
1. Take a row with a number other than 0 in the first column, and move it to the top. This is the pivot row. If the column has only zeros, go to the next column.
2. Subtract multiples of it from the rows below, until their first number is 0.
3. Go on with the next column and the remaining rows.
4. Count the pivot rows. That count is the rank. Rows that became all zeros were only mixes of the others.

A matrix has **full rank** when the rank equals the smaller of its two sizes.

## Worked example
A has 2 rows and 3 columns. B has 3 rows and 2 columns.

| | Row 1 | Row 2 | Row 3 |
|---|---|---|---|
| A | 1, 0, 2 | 0, 1, 1 | |
| B | 1, 0 | 2, 1 | 0, 3 |
| B × A | 1, 0, 2 | 2, 1, 5 | 0, 3, 3 |

Check one number: row 2 of B is (2, 1), and column 3 of A is (2, 1). 2 × 2 + 1 × 1 = 5.

Now look at the columns of the product. Two times column 1 plus column 2 is (2, 5, 3), which is column 3. Only two columns are independent, so the rank is 2, although the matrix has the size 3 × 3.

Send x = (1, 2, 3) through both ways:

- First A, then B: A × x = (7, 5), and B × (7, 5) = (7, 19, 15). This takes 6 + 6 = 12 multiplications.
- With the finished product: (7, 19, 15) again, with 9 multiplications.

So here the two thin matrices are **more** expensive. They pay off when r × (m + n) is smaller than m × n. At 4,096 × 4,096 with r = 16 that is 131,072 against 16,777,216, which is 128 times less.

## In code
The program multiplies a 6 × 2 matrix by a 2 × 6 matrix, finds ranks by elimination and compares the two orders of multiplication. It uses whole numbers only, so there is no rounding.

```python
def mul(a, b):
    return [[sum(x * y for x, y in zip(row, col)) for col in zip(*b)] for row in a]

def rank(m):
    m, r = [row[:] for row in m], 0
    for c in range(len(m[0])):
        p = next((i for i in range(r, len(m)) if m[i][c]), None)
        if p is None:
            continue                       # this column is a mix of earlier ones
        m[r], m[p] = m[p], m[r]
        for i in range(r + 1, len(m)):     # make the column 0 below the pivot
            f = m[i][c]
            m[i] = [v * m[r][c] - f * w for v, w in zip(m[i], m[r])]
        r += 1
    return r

A = [[1, 0, 2, 1, 0, 1], [0, 1, 1, 0, 2, 1]]
B = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2], [0, 3]]
W = [[3 if i == j else 0 for j in range(6)] for i in range(6)]
x = [[1], [2], [0], [1], [1], [3]]         # a vector is a matrix with one column

BA = mul(B, A)
merged = [[w + d for w, d in zip(r1, r2)] for r1, r2 in zip(W, BA)]
print("rank of B x A:", rank(BA))
print("rank of W:", rank(W))
print("rank of W + B x A:", rank(merged))
print("numbers stored: full", 6 * 6, "factors", 6 * 2 + 2 * 6)
print("(B x A) x:", *(r[0] for r in mul(BA, x)))
print("B x (A x):", *(r[0] for r in mul(B, mul(A, x))))
```

```java
public class Main {
    static long[][] mul(long[][] a, long[][] b) {
        var out = new long[a.length][b[0].length];
        for (int i = 0; i < a.length; i++)
            for (int k = 0; k < b.length; k++)          // i, k, j reads memory row by row
                for (int j = 0; j < b[0].length; j++) out[i][j] += a[i][k] * b[k][j];
        return out;
    }

    static int rank(long[][] source) {
        var m = new long[source.length][];
        for (int i = 0; i < m.length; i++) m[i] = source[i].clone();
        int r = 0;
        for (int c = 0; c < m[0].length && r < m.length; c++) {
            int p = r;
            while (p < m.length && m[p][c] == 0) p++;
            if (p == m.length) continue;                // this column is a mix of earlier ones
            var t = m[r]; m[r] = m[p]; m[p] = t;
            for (int i = r + 1; i < m.length; i++) {
                long f = m[i][c];
                for (int j = 0; j < m[i].length; j++) m[i][j] = m[i][j] * m[r][c] - f * m[r][j];
            }
            r++;
        }
        return r;
    }

    static String show(long[][] v) {
        var s = new StringBuilder();
        for (var row : v) s.append(' ').append(row[0]);
        return s.toString();
    }

    public static void main(String[] args) {
        long[][] a = {{1, 0, 2, 1, 0, 1}, {0, 1, 1, 0, 2, 1}};
        long[][] b = {{1, 0}, {0, 1}, {1, 1}, {2, 1}, {1, 2}, {0, 3}};
        long[][] x = {{1}, {2}, {0}, {1}, {1}, {3}};    // a vector is a matrix with one column
        long[][] ba = mul(b, a), w = new long[6][6], merged = new long[6][6];
        for (int i = 0; i < 6; i++) w[i][i] = 3;
        for (int i = 0; i < 6; i++)
            for (int j = 0; j < 6; j++) merged[i][j] = w[i][j] + ba[i][j];
        System.out.println("rank of B x A: " + rank(ba));
        System.out.println("rank of W: " + rank(w));
        System.out.println("rank of W + B x A: " + rank(merged));
        System.out.println("numbers stored: full " + 6 * 6 + " factors " + (6 * 2 + 2 * 6));
        System.out.println("(B x A) x:" + show(mul(ba, x)));
        System.out.println("B x (A x):" + show(mul(b, mul(a, x))));
    }
}
```

```cpp
#include <iostream>
#include <vector>

using Matrix = std::vector<std::vector<long long>>;

Matrix mul(const Matrix& a, const Matrix& b) {
    Matrix out(a.size(), std::vector<long long>(b[0].size()));
    for (size_t i = 0; i < a.size(); i++)
        for (size_t k = 0; k < b.size(); k++)           // i, k, j reads memory row by row
            for (size_t j = 0; j < b[0].size(); j++) out[i][j] += a[i][k] * b[k][j];
    return out;
}

int rank_of(Matrix m) {                                 // a copy: elimination destroys it
    size_t r = 0;
    for (size_t c = 0; c < m[0].size() && r < m.size(); c++) {
        size_t p = r;
        while (p < m.size() && m[p][c] == 0) p++;
        if (p == m.size()) continue;                    // this column is a mix of earlier ones
        std::swap(m[r], m[p]);
        for (size_t i = r + 1; i < m.size(); i++) {
            const long long f = m[i][c];
            for (size_t j = 0; j < m[i].size(); j++) m[i][j] = m[i][j] * m[r][c] - f * m[r][j];
        }
        r++;
    }
    return static_cast<int>(r);
}

void show(const char* name, const Matrix& v) {
    std::cout << name;
    for (auto& row : v) std::cout << ' ' << row[0];
    std::cout << '\n';
}

int main() {
    const Matrix A{{1, 0, 2, 1, 0, 1}, {0, 1, 1, 0, 2, 1}};
    const Matrix B{{1, 0}, {0, 1}, {1, 1}, {2, 1}, {1, 2}, {0, 3}};
    const Matrix x{{1}, {2}, {0}, {1}, {1}, {3}};       // a vector is a matrix with one column
    const Matrix BA = mul(B, A);
    Matrix W(6, std::vector<long long>(6)), merged = BA;
    for (size_t i = 0; i < 6; i++) { W[i][i] = 3; merged[i][i] += 3; }
    std::cout << "rank of B x A: " << rank_of(BA) << "\nrank of W: " << rank_of(W)
              << "\nrank of W + B x A: " << rank_of(merged)
              << "\nnumbers stored: full " << 6 * 6 << " factors " << 6 * 2 + 2 * 6 << '\n';
    show("(B x A) x:", mul(BA, x));
    show("B x (A x):", mul(B, mul(A, x)));
}
```

```go
package main

import "fmt"

type matrix [][]int

func zeros(rows, cols int) matrix {
	m := make(matrix, rows)
	for i := range m {
		m[i] = make([]int, cols)
	}
	return m
}

func mul(a, b matrix) matrix {
	out := zeros(len(a), len(b[0]))
	for i := range a {
		for k := range b { // i, k, j reads memory row by row
			for j := range b[k] {
				out[i][j] += a[i][k] * b[k][j]
			}
		}
	}
	return out
}

func rank(src matrix) int {
	m, r := zeros(len(src), len(src[0])), 0
	for i := range src {
		copy(m[i], src[i])
	}
	for c := 0; c < len(m[0]) && r < len(m); c++ {
		p := r
		for p < len(m) && m[p][c] == 0 {
			p++
		}
		if p == len(m) {
			continue // this column is a mix of earlier ones
		}
		m[r], m[p] = m[p], m[r]
		for i := r + 1; i < len(m); i++ {
			f := m[i][c]
			for j := range m[i] {
				m[i][j] = m[i][j]*m[r][c] - f*m[r][j]
			}
		}
		r++
	}
	return r
}

func show(name string, v matrix) {
	fmt.Print(name)
	for _, row := range v {
		fmt.Print(" ", row[0])
	}
	fmt.Println()
}

func main() {
	a := matrix{{1, 0, 2, 1, 0, 1}, {0, 1, 1, 0, 2, 1}}
	b := matrix{{1, 0}, {0, 1}, {1, 1}, {2, 1}, {1, 2}, {0, 3}}
	x := matrix{{1}, {2}, {0}, {1}, {1}, {3}} // a vector is a matrix with one column
	ba, w, merged := mul(b, a), zeros(6, 6), mul(b, a)
	for i := range w {
		w[i][i] = 3
		merged[i][i] += 3
	}
	fmt.Println("rank of B x A:", rank(ba))
	fmt.Println("rank of W:", rank(w))
	fmt.Println("rank of W + B x A:", rank(merged))
	fmt.Println("numbers stored: full", 6*6, "factors", 6*2+2*6)
	show("(B x A) x:", mul(ba, x))
	show("B x (A x):", mul(b, mul(a, x)))
}
```

```js
const mul = (a, b) =>
  a.map(row => b[0].map((_, j) => row.reduce((sum, v, k) => sum + v * b[k][j], 0)));

function rank(source) {
  const m = source.map(row => [...row]);
  let r = 0;
  for (let c = 0; c < m[0].length && r < m.length; c++) {
    const p = m.findIndex((row, i) => i >= r && row[c] !== 0);
    if (p < 0) continue;                       // this column is a mix of earlier ones
    [m[r], m[p]] = [m[p], m[r]];
    for (let i = r + 1; i < m.length; i++) {   // make the column 0 below the pivot
      const f = m[i][c];
      m[i] = m[i].map((v, j) => v * m[r][c] - f * m[r][j]);
    }
    r++;
  }
  return r;
}

const A = [[1, 0, 2, 1, 0, 1], [0, 1, 1, 0, 2, 1]];
const B = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2], [0, 3]];
const W = B.map((_, i) => B.map((_, j) => (i === j ? 3 : 0)));
const x = [[1], [2], [0], [1], [1], [3]];      // a vector is a matrix with one column

const BA = mul(B, A);
const merged = W.map((row, i) => row.map((v, j) => v + BA[i][j]));
console.log('rank of B x A:', rank(BA));
console.log('rank of W:', rank(W));
console.log('rank of W + B x A:', rank(merged));
console.log('numbers stored: full', 6 * 6, 'factors', 6 * 2 + 2 * 6);
console.log('(B x A) x:', ...mul(BA, x).flat());
console.log('B x (A x):', ...mul(B, mul(A, x)).flat());
```

```output
rank of B x A: 2
rank of W: 6
rank of W + B x A: 6
numbers stored: full 36 factors 24
(B x A) x: 5 7 12 17 19 21
B x (A x): 5 7 12 17 19 21
```

**What differs between the languages.** Python has integers without a size limit, so this elimination never overflows. In Java, C++ and Go a 64-bit integer overflows after enough steps, and JavaScript numbers lose exactness above 2^53. For real work use a library: NumPy in Python, Eigen or a BLAS library (standard, highly tuned matrix routines) in C++. The loop order i, k, j in three of the versions also matters for speed, because it walks along a [[cache-line]].

## What goes wrong
- **Wrong order.** B × A and A × B are different calculations, and often only one of them has matching shapes. An error such as "mat1 and mat2 shapes cannot be multiplied" means that the inner sizes differ.
- **Expensive brackets.** (B × A) × x and B × (A × x) are equal, but the first one builds the full matrix. Keep the thin matrices apart while you train.
- **Rank tested with `== 0`.** With [[floating-point]] numbers, a value that should be 0 becomes 0.0000001. Exact elimination then reports full rank. Use a tolerance.
- **Two linear layers "for more power".** Without a non-linear function between them they are one matrix, and its rank is limited by the narrow layer. This is why each feed-forward layer contains such a function.

| Choose | When |
|---|---|
| Full matrix | It is really used in many directions, or r would be near half of the size |
| Two thin matrices | The change is simple, and r is far below m × n ÷ (m + n) |

## One level deeper
Real matrices of weights nearly always have full rank in the exact sense, because noise makes every column a little independent. The useful question is: how close is the matrix to one of low rank? The **singular value decomposition** (SVD) answers it. It splits a matrix into directions, sorted by strength. These strengths are the *singular values*. Keep the r strongest directions, and you have the best possible approximation of rank r, measured by the squared error.

NumPy's `matrix_rank` works this way. It counts the singular values above a small threshold, which depends on the largest one, the size of the matrix and the precision of the number type.

The subtle point about LoRA: the **change** B × A has a low rank, but the **merged** matrix W + B × A usually has not. The program shows it: 2, and then 6. So the merged matrix needs as much memory as the original one. The extra step through A and B disappears, but you cannot read the adapter back from the merged matrix alone. The saving lies in training and in storing many adapters.

Low rank also hides inside [[multi-head-attention]]. If one head works with 128 numbers in a model with vectors of 4,096, then the output of this head can fill at most 128 directions.

GPUs calculate these products in tiles, because the calculation (m × n × p) grows faster than the data that must be read. A large product therefore uses the chip well, and a product with a single vector does not. See [[gpu-limits]].

## Check yourself
? You multiply a 10 × 4,096 matrix by a 4,096 × 1,024 matrix. What is the shape of the result, and how many multiplications does it take?
! The result is 10 × 1,024. It takes 10 × 4,096 × 1,024 = 41,943,040 multiplications.

? Why can the product of a 1,000 × 8 matrix and an 8 × 1,000 matrix not have rank 9?
! Every output is a mix of the 8 columns of the left matrix. Eight columns give at most eight independent directions.

? A colleague says: "We merged the LoRA adapter, so the model is now smaller." What do you answer?
! It has exactly the size of the original model. Merging adds the change into the full matrix. It saves the extra step per request, but it does not save memory compared with the base model.

? Your rank function returns 500 for a 500 × 500 matrix that was built from two matrices with an inner size of 20. What happened?
! Rounding errors. The entries are floating-point numbers, so rows that should be zero contain tiny values. Look at the singular values: 20 will be large and 480 nearly zero. Count only those above a tolerance.
