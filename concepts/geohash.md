short: An ordinary index sorts by one value, but a place has two. A geohash cuts the map into cells and gives each cell a short text, so "what is near me?" becomes a search for a few cells.
lessons: case-studies/10, storage-engines/9, case-studies/14
---
## In plain words
On a paper map, you do not compare your position with every restaurant in the city. The map has a grid with squares such as C4. You look into your own square and the squares around it, and you ignore the rest.

A **geohash** is the name of such a square, made by a computer. It turns latitude (north to south) and longitude (west to east) into one short text such as `gcpuzg`. A longer text means a smaller cell, and a cell contains all cells whose names begin with its own name. So a normal index on text can find places that are close together.

## Why it exists
The task is "all bikes within 500 metres". The simple way calculates the distance to every bike. One million bikes and a thousand searches a second make a billion calculations a second.

A normal [[db-index]] does not help much. It sorts by one column. An index on latitude finds all bikes between 51.47 and 51.48, but this is a strip around the whole earth. An index on longitude gives another strip. A composite index on both columns sorts by latitude first. Inside the strip, longitude is in order only among rows with exactly the same latitude, so almost the whole strip must be read.

What we want is **one** value with this property: places that are close on the map are mostly close in the sorted order too. Then one short range of the index holds one area of the map.

## How it works
### From a position to a text
1. Start with the whole world: longitude -180 to 180, latitude -90 to 90.
2. Cut the longitude range in half. The right half gives bit 1, the left half gives bit 0. Keep the half that contains the point.
3. Do the same with latitude. The upper half gives 1.
4. Repeat, always in turn: longitude, latitude, longitude, and so on.
5. Write each group of 5 bits as one sign. The 32 signs are the digits and the small letters without a, i, l and o.

```tree
g | Iceland, Ireland, most of Britain and the sea around them
  gc | Ireland, most of England and Wales, southern Scotland
    gcp | south-east England, west of Greenwich
      gcpu | south London and its edge, about 24 km by 20 km
        gcpuz | about 3 km by 4.9 km, at Greenwich
          gcpuzg | about 0.8 km by 0.6 km
```

Each step down adds one sign, which cuts the cell into 32 smaller cells. This is a tree in which the path is the name, the same idea as in a [[trie]].

### From a text to a search
1. Choose a cell length. The smallest side of the cell must be at least the search radius.
2. Calculate the cell of the user and its 8 neighbours.
3. Read all places in these 9 cells. Each cell is one range of the index, as shown below.
4. Calculate the real distance for these candidates, and drop those outside the circle.

```cells
North: gcpuzs, gcpuzu, u10hbh
Middle: gcpuze, *gcpuzg (user), u10hb5
South: gcpuzd, gcpuzf, u10hb4
```

Step 4 is necessary, because the 9 cells form a rectangle and not a circle.

Why is a cell one range? Store a longer geohash for each place, for example 9 signs. All texts that begin with `gcpuzg` stand next to each other in sorted order, and the first text after them would be `gcpuzh`:

```sql
SELECT id, lat, lon FROM bikes WHERE cell >= 'gcpuzg' AND cell < 'gcpuzh';
```

The column must sort by plain bytes, for example with `COLLATE "C"` in PostgreSQL.

## Worked example
Take a point at Greenwich in London: latitude 51.478, longitude -0.0005. The first five bits:

| Cut | Range before | Middle | Point is | Bit |
|---|---|---|---|---|
| Longitude | -180 to 180 | 0 | left | 0 |
| Latitude | -90 to 90 | 0 | above | 1 |
| Longitude | -180 to 0 | -90 | right | 1 |
| Latitude | 0 to 90 | 45 | above | 1 |
| Longitude | -90 to 0 | -45 | right | 1 |

01111 is 15. In the alphabet `0123456789bcdefghjkmnpqrstuvwxyz`, counted from 0, sign 15 is `g`.

Now walk about 62 metres to the east, to longitude 0.0004. The first cut gives 1, and the next longitude cuts give 0. The bits are 11010 = 26, and sign 26 is `u`. The two points are neighbours on the street, but their texts `gcpuzg` and `u10hb5` have **no common beginning at all**. This is the reason for step 2 of the search.

Cell sizes at the equator:

| Signs | Width | Height | Good for a radius up to |
|---|---|---|---|
| 4 | 39 km | 19.5 km | 19 km |
| 5 | 4.9 km | 4.9 km | 4.8 km |
| 6 | 1.2 km | 0.61 km | 600 m |
| 7 | 153 m | 153 m | 150 m |

Away from the equator, the width shrinks with the cosine of the latitude. In London, a cell with 6 signs is about 0.76 km wide.

## In code
The program puts five bikes into a table by cell. Then it searches 500 metres around the point at Greenwich, first in the user's own cell only, then in all 9 cells.

```python
from math import asin, cos, radians, sin, sqrt

SIGNS = "0123456789bcdefghjkmnpqrstuvwxyz"

def geohash(lat, lon, size=6):
    y, x, text, bits = [-90.0, 90.0], [-180.0, 180.0], "", 0
    for i in range(size * 5):
        side, value = (y, lat) if i % 2 else (x, lon)     # longitude first, then in turn
        mid = (side[0] + side[1]) / 2
        bit = 1 if value >= mid else 0
        side[1 - bit] = mid                               # keep the half with the point
        bits = bits * 2 + bit
        if i % 5 == 4:
            text, bits = text + SIGNS[bits], 0
    return text

def metres(lat1, lon1, lat2, lon2):                       # haversine, on a ball
    a = (sin(radians(lat2 - lat1) / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2))
         * sin(radians(lon2 - lon1) / 2) ** 2)
    return 2 * 6371000 * asin(sqrt(a))

BIKES = [("A", 51.4782, 0.0004), ("B", 51.4790, -0.0040), ("C", 51.4745, -0.0010),
         ("D", 51.4801, 0.0070), ("E", 51.4700, -0.0300)]
LAT, LON, HIGH, WIDE = 51.4780, -0.0005, 180 / 2 ** 15, 360 / 2 ** 15

index = {}
for bike in BIKES:
    index.setdefault(geohash(*bike[1:]), []).append(bike)

def search(name, reach):
    found = []
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            found += index.get(geohash(LAT + dy * HIGH, LON + dx * WIDE), [])
    near = sorted((round(metres(LAT, LON, b[1], b[2])), b[0]) for b in found)
    text = "".join(f" {b} {d} m" for d, b in near if d <= 500)
    print(f"{name}: {len(found)} candidates, near:{text}")

print("user:", geohash(LAT, LON), "bike A:", geohash(51.4782, 0.0004))
search("own cell only", 0)
search("with neighbours", 1)
```

```java
import java.util.*;
import java.util.stream.*;

public class Main {
    record Bike(String name, double lat, double lon) {
        long metres() {                                   // haversine, on a ball
            double a = Math.pow(Math.sin(Math.toRadians(lat - LAT) / 2), 2)
                + Math.cos(Math.toRadians(LAT)) * Math.cos(Math.toRadians(lat))
                * Math.pow(Math.sin(Math.toRadians(lon - LON) / 2), 2);
            return Math.round(2 * 6371000 * Math.asin(Math.sqrt(a)));
        }
    }
    static final String SIGNS = "0123456789bcdefghjkmnpqrstuvwxyz";
    static final double LAT = 51.4780, LON = -0.0005, HIGH = 180.0 / 32768, WIDE = 360.0 / 32768;
    static final Map<String, List<Bike>> index = new HashMap<>();

    static String geohash(double lat, double lon) {
        double[] y = {-90, 90}, x = {-180, 180};
        var text = new StringBuilder();
        for (int i = 0, bits = 0; i < 30; i++) {
            double[] side = i % 2 == 0 ? x : y;           // longitude first, then in turn
            double value = i % 2 == 0 ? lon : lat, mid = (side[0] + side[1]) / 2;
            int bit = value >= mid ? 1 : 0;
            side[1 - bit] = mid;                          // keep the half with the point
            bits = bits * 2 + bit;
            if (i % 5 == 4) { text.append(SIGNS.charAt(bits)); bits = 0; }
        }
        return text.toString();
    }

    static void search(String name, int reach) {
        var found = new ArrayList<Bike>();
        for (int dy = -reach; dy <= reach; dy++)
            for (int dx = -reach; dx <= reach; dx++)
                found.addAll(index.getOrDefault(
                    geohash(LAT + dy * HIGH, LON + dx * WIDE), List.of()));
        String near = found.stream().filter(b -> b.metres() <= 500)
            .sorted(Comparator.comparingLong(Bike::metres))
            .map(b -> " " + b.name() + " " + b.metres() + " m").collect(Collectors.joining());
        System.out.println(name + ": " + found.size() + " candidates, near:" + near);
    }

    public static void main(String[] args) {
        for (Bike b : List.of(new Bike("A", 51.4782, 0.0004), new Bike("B", 51.4790, -0.0040),
                new Bike("C", 51.4745, -0.0010), new Bike("D", 51.4801, 0.0070),
                new Bike("E", 51.4700, -0.0300)))
            index.computeIfAbsent(geohash(b.lat(), b.lon()), k -> new ArrayList<>()).add(b);
        System.out.println("user: " + geohash(LAT, LON) + " bike A: " + geohash(51.4782, 0.0004));
        search("own cell only", 0);
        search("with neighbours", 1);
    }
}
```

```cpp
#include <algorithm>
#include <cmath>
#include <iostream>
#include <numbers>
#include <string>
#include <unordered_map>
#include <vector>

const std::string SIGNS = "0123456789bcdefghjkmnpqrstuvwxyz";
constexpr double LAT = 51.4780, LON = -0.0005, HIGH = 180.0 / 32768, WIDE = 360.0 / 32768;

double rad(double degrees) { return degrees * std::numbers::pi / 180; }

struct Bike {
    std::string name;
    double lat, lon;
    long metres() const {                                 // haversine, on a ball
        double a = std::pow(std::sin(rad(lat - LAT) / 2), 2)
            + std::cos(rad(LAT)) * std::cos(rad(lat)) * std::pow(std::sin(rad(lon - LON) / 2), 2);
        return std::lround(2 * 6371000 * std::asin(std::sqrt(a)));
    }
};

std::string geohash(double lat, double lon) {
    double y[] = {-90, 90}, x[] = {-180, 180};
    std::string text;
    for (int i = 0, bits = 0; i < 30; i++) {
        double* side = i % 2 == 0 ? x : y;                // longitude first, then in turn
        double value = i % 2 == 0 ? lon : lat, mid = (side[0] + side[1]) / 2;
        int bit = value >= mid ? 1 : 0;
        side[1 - bit] = mid;                              // keep the half with the point
        bits = bits * 2 + bit;
        if (i % 5 == 4) { text += SIGNS[bits]; bits = 0; }
    }
    return text;
}

std::unordered_map<std::string, std::vector<Bike>> cells;

void search(const std::string& name, int reach) {
    std::vector<Bike> found;
    for (int dy = -reach; dy <= reach; dy++)
        for (int dx = -reach; dx <= reach; dx++)
            if (auto it = cells.find(geohash(LAT + dy * HIGH, LON + dx * WIDE)); it != cells.end())
                found.insert(found.end(), it->second.begin(), it->second.end());
    std::ranges::sort(found, {}, &Bike::metres);
    std::cout << name << ": " << found.size() << " candidates, near:";
    for (const Bike& b : found)
        if (b.metres() <= 500) std::cout << " " << b.name << " " << b.metres() << " m";
    std::cout << "\n";
}

int main() {
    for (const Bike& b : std::vector<Bike>{{"A", 51.4782, 0.0004}, {"B", 51.4790, -0.0040},
             {"C", 51.4745, -0.0010}, {"D", 51.4801, 0.0070}, {"E", 51.4700, -0.0300}})
        cells[geohash(b.lat, b.lon)].push_back(b);
    std::cout << "user: " << geohash(LAT, LON) << " bike A: " << geohash(51.4782, 0.0004) << "\n";
    search("own cell only", 0);
    search("with neighbours", 1);
}
```

```go
package main

import (
	"fmt"
	"math"
	"slices"
)

const signs = "0123456789bcdefghjkmnpqrstuvwxyz"
const lat0, lon0, high, wide = 51.4780, -0.0005, 180.0 / 32768, 360.0 / 32768

type bike struct {
	name     string
	lat, lon float64
}

func (b bike) metres() int { // haversine, on a ball
	rad := math.Pi / 180
	a := math.Pow(math.Sin((b.lat-lat0)*rad/2), 2) +
		math.Cos(lat0*rad)*math.Cos(b.lat*rad)*math.Pow(math.Sin((b.lon-lon0)*rad/2), 2)
	return int(math.Round(2 * 6371000 * math.Asin(math.Sqrt(a))))
}

func geohash(lat, lon float64) string {
	y, x, text, bits := []float64{-90, 90}, []float64{-180, 180}, "", 0
	for i := 0; i < 30; i++ {
		mid, bit := (x[0]+x[1])/2, 0
		if lon >= mid {
			bit = 1
		}
		x[1-bit] = mid // keep the half with the point
		bits = bits*2 + bit
		x, y, lon, lat = y, x, lat, lon // longitude first, then in turn
		if i%5 == 4 {
			text, bits = text+string(signs[bits]), 0
		}
	}
	return text
}

var index = map[string][]bike{}

func search(name string, reach int) {
	found := []bike{}
	for dy := -reach; dy <= reach; dy++ {
		for dx := -reach; dx <= reach; dx++ {
			found = append(found, index[geohash(lat0+float64(dy)*high, lon0+float64(dx)*wide)]...)
		}
	}
	slices.SortFunc(found, func(a, b bike) int { return a.metres() - b.metres() })
	fmt.Printf("%s: %d candidates, near:", name, len(found))
	for _, b := range found {
		if b.metres() <= 500 {
			fmt.Printf(" %s %d m", b.name, b.metres())
		}
	}
	fmt.Println()
}

func main() {
	for _, b := range []bike{{"A", 51.4782, 0.0004}, {"B", 51.4790, -0.0040},
		{"C", 51.4745, -0.0010}, {"D", 51.4801, 0.0070}, {"E", 51.4700, -0.0300}} {
		index[geohash(b.lat, b.lon)] = append(index[geohash(b.lat, b.lon)], b)
	}
	fmt.Println("user:", geohash(lat0, lon0), "bike A:", geohash(51.4782, 0.0004))
	search("own cell only", 0)
	search("with neighbours", 1)
}
```

```js
const SIGNS = '0123456789bcdefghjkmnpqrstuvwxyz';
const LAT = 51.4780, LON = -0.0005, HIGH = 180 / 2 ** 15, WIDE = 360 / 2 ** 15;

function geohash(lat, lon) {
  const y = [-90, 90], x = [-180, 180];
  let text = '';
  for (let i = 0, bits = 0; i < 30; i++) {
    const [side, value] = i % 2 ? [y, lat] : [x, lon]; // longitude first, then in turn
    const mid = (side[0] + side[1]) / 2, bit = value >= mid ? 1 : 0;
    side[1 - bit] = mid;                               // keep the half with the point
    bits = bits * 2 + bit;
    if (i % 5 === 4) { text += SIGNS[bits]; bits = 0; }
  }
  return text;
}

function metres(lat, lon) {                            // haversine, on a ball
  const rad = Math.PI / 180;
  const a = Math.sin((lat - LAT) * rad / 2) ** 2
    + Math.cos(LAT * rad) * Math.cos(lat * rad) * Math.sin((lon - LON) * rad / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(a)));
}

const index = new Map();
for (const [name, lat, lon] of [['A', 51.4782, 0.0004], ['B', 51.4790, -0.0040],
  ['C', 51.4745, -0.0010], ['D', 51.4801, 0.0070], ['E', 51.4700, -0.0300]]) {
  const cell = geohash(lat, lon);
  index.set(cell, [...(index.get(cell) ?? []), { name, d: metres(lat, lon) }]);
}

function search(name, reach) {
  const found = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      found.push(...(index.get(geohash(LAT + dy * HIGH, LON + dx * WIDE)) ?? []));
    }
  }
  const near = found.filter(b => b.d <= 500).sort((a, b) => a.d - b.d);
  const text = near.map(b => ` ${b.name} ${b.d} m`).join('');
  console.log(`${name}: ${found.length} candidates, near:${text}`);
}

console.log('user:', geohash(LAT, LON), 'bike A:', geohash(51.4782, 0.0004));
search('own cell only', 0);
search('with neighbours', 1);
```

```output
user: gcpuzg bike A: u10hb5
own cell only: 1 candidates, near: B 267 m
with neighbours: 4 candidates, near: A 66 m B 267 m C 391 m
```

**What differs between the languages.** The search in the own cell misses A, the nearest bike of all. The logic is the same everywhere, and only the table differs: `dict`, `HashMap`, `unordered_map`, `map` and `Map`. All of them find a full cell name only. If you want to search by a shorter beginning, you need a **sorted** structure, such as a B+ tree index or a `TreeMap`.

## What goes wrong
- **Only the own cell is searched.** Results are missing near every border, and testers seldom notice it. Always add the 8 neighbours.
- **The cell is too small for the radius.** With 6 signs and a radius of 3 km, the 9 cells reach only about 0.6 km to the north. Choose the length from the table above, and remember that cells get narrower towards the poles.
- **The map has an edge at longitude 180.** East of 179.999 comes -179.999, for example in Fiji. The short program above only adds the cell width. There it gets the last cell twice: places across the line are missing, and places in the own cell appear two times. Bring the longitude back into -180 to 180 first.
- **Latitude and longitude are exchanged.** People say "lat, lon", but `GEOADD` in Redis, GeoJSON and `ST_MakePoint` in PostGIS want longitude first. The point then lands in another country, often without an error.
- **Straight distance is taken for travel time.** A driver across a river is near on the map only. Use the cells to get candidates, and a routing service to rank them.

| Choose | When |
|---|---|
| Geohash in a normal index | The database has no spatial index, or you need a simple key for caching and [[sharding]] |
| Redis geo commands | Positions change every few seconds and may be lost. With one key per city, watch for a [[hot-key]] |
| PostGIS with GiST | Real shapes, such as delivery zones, and joins with other data |
| Quadtree | In memory, with very uneven density |

## One level deeper
**Redis** has no special structure for places. `GEOADD` stores a member of a sorted set, and the score is a geohash with 52 bits, 26 for each direction. A sorted set score is a double, which holds 52 bits exactly. `GEOSEARCH` calculates up to 9 cells, reads one score range for each, and checks the distances.

**Why the borders are a problem at all.** The order of the cells forms a line through the map, called the Z-order curve. It visits near cells together most of the time, but it makes long jumps, as at Greenwich. No line can keep all neighbours of a plane together. The Hilbert curve has no such jumps between one cell and the next. Google's **S2** uses it on the six sides of a cube, with cell ids of 64 bits. It still separates some neighbours, so you still search several ranges.

**Hexagons.** Uber's **H3** uses mostly six-sided cells. All six neighbours are at about the same distance from the centre, while a square has four near and four far ones. The price is that small hexagons do not fit exactly into a larger one.

**Trees adapt to the data.** A grid has the same cell size in the city and in the desert. A **quadtree** splits a square into four only when it holds too many points. An **R-tree**, used by PostGIS through GiST, groups near objects into rectangles. It can store shapes as well as points, and it can return the nearest ones in order. See [[tree-traversal]] for the way such a search skips whole branches.

## Check yourself
? Why does an index on latitude and longitude not solve the search for near places?
! The index sorts by latitude first. A range of latitudes is a strip around the earth, and inside this strip the longitudes are not in one common order. The database reads far too many rows.

? Two places have geohashes with different first letters. Are they far apart?
! Not always. A border of large cells can run between them, as at the meridian of Greenwich. They can be a few metres apart. That is why the search reads the neighbour cells.

? A user moves a few steps along a street, and the nearest cafe disappears from the list. What is the likely bug?
! The user crossed the border of a cell, and the program reads only the own cell. Read the 8 neighbours too, then filter by the real distance.

? Which cell length do you choose for a radius of 2 km, and why?
! 5 signs, with cells of about 4.9 km. The smallest side must be at least the radius, so that 9 cells cover the whole circle. Cells with 6 signs are too small. At high latitudes, check the width again.
