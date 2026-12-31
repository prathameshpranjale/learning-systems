short: Access control decides who may do what with which object. RBAC gives rights to roles, an object check asks "is this one yours?", and least privilege keeps every right as small as the work allows.
lessons: api-design/3, api-design/15, system-design/16
---
## In plain words
A nurse has a badge that opens the medicine room. The badge proves the job. It does not mean that the nurse may read the file of every patient in the country. For that, somebody must also ask: is this patient on your ward?

**Access control** answers one question for every request: may this **user** do this **action** on this **object**? **RBAC** (role-based access control) answers the part about the action, with roles such as "nurse". An **object check** answers the part about the object. **Least privilege** is the principle behind both: give each person, program and key only the rights that its work needs, and only for as long as it needs them.

## Why it exists
A login tells you who somebody is. Many programs stop there. The code checks "is there a user?", loads the object by the ID in the address, and returns it.

Then a user changes `/reports/7` to `/reports/9` and reads the report of a colleague. No password was broken, and the log shows a normal request with status 200. This hole has two names: **BOLA** (broken object level authorization), and the older **IDOR** (insecure direct object reference). BOLA is number 1 in the 2023 list of API risks from OWASP, a non-profit group for software security. No framework finds it for you, because only your data knows who owns what.

The other half is damage control. Some account will be stolen one day. What the thief can do then is exactly what the account may do.

## How it works
A request must pass several gates. Each gate can only say no. If no rule says yes, the answer is no: **deny by default**.

```graph
node Request 0 0 user
node Scope of token 1 0
node Object visible 2 0
node Role has action 3 0
node Special rules 4 0
node 403 1 1 queue
node 404 2 1 queue
node 403 again 3.5 1 queue
Request -> Scope of token
Scope of token -> Object visible: yes
Object visible -> Role has action: yes
Role has action -> Special rules: yes
Scope of token --> 403: no
Object visible --> 404: no
Role has action --> 403 again: no
Special rules --> 403 again: no
```

1. **Scope.** The app may have fewer rights than its user. A reporting app got only `read` through [[oauth|OAuth 2.0]], even if the user is a manager.
2. **Object.** Does this object belong to the user, or to the team of the user? If not, answer 404. A 403 would confirm that the object exists.
3. **Role.** Does one of the user's roles contain this action?
4. **Special rules.** For example: nobody approves their own report.

### Three models
| Model | The rule looks at | Example |
|---|---|---|
| RBAC | The role | "Managers may approve" |
| ABAC, attribute-based | Facts about user, object and situation | "Only in the same department, only under 5,000" |
| ReBAC, relationship-based | A chain of relations | "You may read a file if you may read its folder" |

Most products start with RBAC plus an ownership check. That is already a small mix of the first two.

## Worked example
An expense system has three users and two reports.

| User | Role | Department |
|---|---|---|
| asha | employee | sales |
| ravi | manager | sales |
| meera | manager | tech |

Report 7 belongs to asha, report 9 belongs to ravi, and both are in sales. Employees may `read`. Managers may `read` and `approve`. A user sees their own reports, and a manager sees all reports of the department.

| Request | Scope | Visible | Role | Own report | Answer |
|---|---|---|---|---|---|
| asha reads 7 | yes | yes, own | yes | | 200 |
| asha reads 9 | yes | **no** | | | 404 |
| asha approves 7 | yes | yes | **no** | | 403 |
| ravi approves 7 | yes | yes, department | yes | no | 200 |
| ravi approves 9 | yes | yes, own | yes | **yes** | 403 |
| meera approves 7 | yes | **no** | | | 404 |

Look at the last row. Meera's role contains `approve`. A check of the role alone would let her approve reports of every department.

**Why not a role for each case?** With 4 jobs, 10 departments and 3 countries you would need 4 × 10 × 3 = **120** roles. With 4 roles and two attributes on the user, you need 4 roles and one rule. Names such as `manager_sales_india` are the sign that you need attributes.

## In code
One function makes every decision for the example above. It also returns the reason, which belongs in the log and not in the reply to the client. The seventh call is the manager with a token that may only read.

```python
from collections import namedtuple

User = namedtuple("User", "name role dept")
Report = namedtuple("Report", "id owner dept")
ROLES = {"employee": {"read"}, "manager": {"read", "approve"}}

def decide(user, scopes, action, report):
    if action not in scopes:                      # the app may do less than its user
        return "403 token scope"
    own = report.owner == user.name
    if not own and not (user.role == "manager" and report.dept == user.dept):
        return "404 not visible"                  # do not confirm that it exists
    if action not in ROLES.get(user.role, ()):    # an unknown role has no rights
        return "403 role"
    if action == "approve" and own:
        return "403 own report"
    return "200 ok"

asha = User("asha", "employee", "sales")
ravi = User("ravi", "manager", "sales")
meera = User("meera", "manager", "tech")
r7, r9 = Report(7, "asha", "sales"), Report(9, "ravi", "sales")
full, read_only = {"read", "approve"}, {"read"}

for user, scopes, action, report in [
    (asha, full, "read", r7), (asha, full, "read", r9), (asha, full, "approve", r7),
    (ravi, full, "approve", r7), (ravi, full, "approve", r9), (meera, full, "approve", r7),
    (ravi, read_only, "approve", r7),
]:
    print(user.name, action, f"{report.id}:", decide(user, scopes, action, report))
```

```java
import java.util.*;

public class Main {
    record User(String name, String role, String dept) {}
    record Report(int id, String owner, String dept) {}
    record Call(User user, Set<String> scopes, String action, Report report) {}

    static final Map<String, Set<String>> ROLES =
        Map.of("employee", Set.of("read"), "manager", Set.of("read", "approve"));

    static String decide(User user, Set<String> scopes, String action, Report report) {
        if (!scopes.contains(action)) return "403 token scope";  // the app may do less
        boolean own = report.owner().equals(user.name());
        boolean team = user.role().equals("manager") && report.dept().equals(user.dept());
        if (!own && !team) return "404 not visible";       // do not confirm that it exists
        if (!ROLES.getOrDefault(user.role(), Set.of()).contains(action)) return "403 role";
        if (action.equals("approve") && own) return "403 own report";
        return "200 ok";
    }

    public static void main(String[] args) {
        var asha = new User("asha", "employee", "sales");
        var ravi = new User("ravi", "manager", "sales");
        var meera = new User("meera", "manager", "tech");
        var r7 = new Report(7, "asha", "sales");
        var r9 = new Report(9, "ravi", "sales");
        Set<String> full = Set.of("read", "approve"), readOnly = Set.of("read");
        for (Call c : List.of(
                new Call(asha, full, "read", r7), new Call(asha, full, "read", r9),
                new Call(asha, full, "approve", r7), new Call(ravi, full, "approve", r7),
                new Call(ravi, full, "approve", r9), new Call(meera, full, "approve", r7),
                new Call(ravi, readOnly, "approve", r7)))
            System.out.println(c.user().name() + " " + c.action() + " " + c.report().id() + ": "
                + decide(c.user(), c.scopes(), c.action(), c.report()));
    }
}
```

```cpp
#include <iostream>
#include <map>
#include <set>
#include <string>
using std::string;
using Actions = std::set<string>;

struct User { string name, role, dept; };
struct Report { int id; string owner, dept; };
struct Call { User user; Actions scopes; string action; Report report; };

const std::map<string, Actions> ROLES{{"employee", {"read"}}, {"manager", {"read", "approve"}}};

string decide(const User& user, const Actions& scopes, const string& action, const Report& report) {
    if (!scopes.contains(action)) return "403 token scope";   // the app may do less than its user
    bool own = report.owner == user.name;
    bool team = user.role == "manager" && report.dept == user.dept;
    if (!own && !team) return "404 not visible";              // do not confirm that it exists
    auto role = ROLES.find(user.role);                        // an unknown role has no rights
    if (role == ROLES.end() || !role->second.contains(action)) return "403 role";
    if (action == "approve" && own) return "403 own report";
    return "200 ok";
}

int main() {
    const User asha{"asha", "employee", "sales"}, ravi{"ravi", "manager", "sales"},
        meera{"meera", "manager", "tech"};
    const Report r7{7, "asha", "sales"}, r9{9, "ravi", "sales"};
    const Actions full{"read", "approve"}, read_only{"read"};
    const Call calls[] = {
        {asha, full, "read", r7},    {asha, full, "read", r9},     {asha, full, "approve", r7},
        {ravi, full, "approve", r7}, {ravi, full, "approve", r9},  {meera, full, "approve", r7},
        {ravi, read_only, "approve", r7},
    };
    for (const auto& [user, scopes, action, report] : calls)
        std::cout << user.name << " " << action << " " << report.id << ": "
                  << decide(user, scopes, action, report) << "\n";
}
```

```go
package main

import (
	"fmt"
	"slices"
)

type User struct{ name, role, dept string }

type Report struct {
	id          int
	owner, dept string
}

var roles = map[string][]string{"employee": {"read"}, "manager": {"read", "approve"}}

func decide(u User, scopes []string, action string, r Report) string {
	own := r.owner == u.name
	team := u.role == "manager" && r.dept == u.dept
	switch {
	case !slices.Contains(scopes, action): // the app may do less than its user
		return "403 token scope"
	case !own && !team: // do not confirm that it exists
		return "404 not visible"
	case !slices.Contains(roles[u.role], action): // an unknown role gives an empty list
		return "403 role"
	case action == "approve" && own:
		return "403 own report"
	}
	return "200 ok"
}

func main() {
	asha := User{"asha", "employee", "sales"}
	ravi := User{"ravi", "manager", "sales"}
	meera := User{"meera", "manager", "tech"}
	r7, r9 := Report{7, "asha", "sales"}, Report{9, "ravi", "sales"}
	full, readOnly := []string{"read", "approve"}, []string{"read"}

	for _, c := range []struct {
		user   User
		scopes []string
		action string
		report Report
	}{
		{asha, full, "read", r7}, {asha, full, "read", r9}, {asha, full, "approve", r7},
		{ravi, full, "approve", r7}, {ravi, full, "approve", r9}, {meera, full, "approve", r7},
		{ravi, readOnly, "approve", r7},
	} {
		fmt.Printf("%s %s %d: %s\n", c.user.name, c.action, c.report.id,
			decide(c.user, c.scopes, c.action, c.report))
	}
}
```

```js
const ROLES = new Map([['employee', ['read']], ['manager', ['read', 'approve']]]);

function decide(user, scopes, action, report) {
  if (!scopes.includes(action)) return '403 token scope';  // the app may do less than its user
  const own = report.owner === user.name;
  const team = user.role === 'manager' && report.dept === user.dept;
  if (!own && !team) return '404 not visible';             // do not confirm that it exists
  if (!ROLES.get(user.role)?.includes(action)) return '403 role'; // unknown role: no rights
  if (action === 'approve' && own) return '403 own report';
  return '200 ok';
}

const asha = { name: 'asha', role: 'employee', dept: 'sales' };
const ravi = { name: 'ravi', role: 'manager', dept: 'sales' };
const meera = { name: 'meera', role: 'manager', dept: 'tech' };
const r7 = { id: 7, owner: 'asha', dept: 'sales' }, r9 = { id: 9, owner: 'ravi', dept: 'sales' };
const full = ['read', 'approve'], readOnly = ['read'];

for (const [user, scopes, action, report] of [
  [asha, full, 'read', r7], [asha, full, 'read', r9], [asha, full, 'approve', r7],
  [ravi, full, 'approve', r7], [ravi, full, 'approve', r9], [meera, full, 'approve', r7],
  [ravi, readOnly, 'approve', r7],
]) console.log(`${user.name} ${action} ${report.id}: ${decide(user, scopes, action, report)}`);
```

```output
asha read 7: 200 ok
asha read 9: 404 not visible
asha approve 7: 403 role
ravi approve 7: 200 ok
ravi approve 9: 403 own report
meera approve 7: 404 not visible
ravi approve 7: 403 token scope
```

**What differs between the languages.** The interesting case is a role that nobody defined. Go returns an empty list for a missing key, which safely means "no rights". Python and Java need a default value. In C++, `ROLES[user.role]` on a normal map would silently **add** the role, so use `find`. In JavaScript use a `Map`: on a plain object a role named `constructor` finds something that you never wrote.

## What goes wrong
- **The check is missing in one place.** The page checks the owner, but the export, the PDF and the batch endpoint do not. Put the owner into the query itself: `WHERE id = $1 AND owner_id = $2`. Then a forgotten check returns nothing.
- **Hidden buttons as protection.** The menu does not show "Delete", but the endpoint accepts it. Everybody can send a request without your page. Decide on the server.
- **Random IDs as protection.** A UUID is hard to guess, but it appears in links, logs and emails. It is a good extra, not a check.
- **Rights that only grow.** People change teams and keep the old roles. Give special rights an end date, and review the list regularly.
- **Fields are forgotten.** A user may edit their profile and sends `"role": "admin"` too. List the fields that may be written.

| Choose | When |
|---|---|
| Role plus owner check | Most products |
| Attributes | Role names begin to contain regions, departments or amounts |
| Relations | Users share folders and documents with each other |

## One level deeper
**Machines need least privilege too.** An application that connects to PostgreSQL as the owner of the tables can drop them. Give it a separate role with `SELECT`, `INSERT`, `UPDATE` and `DELETE` on its own tables only, and run schema changes with another role. Linux follows the same idea with [[file-permissions|permissions and capabilities]]: with `CAP_NET_BIND_SERVICE` a web server may open ports below 1024, such as 80, and gets nothing else of root.

**How systems combine rules.** In Kubernetes RBAC there are only rules that allow. You cannot write "all except secrets". In AWS IAM a rule can also deny, and one explicit deny beats every allow. Know which kind you have before you try to forbid one thing.

**The confused deputy.** Service A calls service B with A's own strong account, on behalf of a weak user. B sees only A and says yes. The user has borrowed A's rights. Pass on who the user is, and check at the place where the object lives.

**Relations at large scale.** Google described its system Zanzibar in 2019. It stores facts such as "group sales is viewer of folder 12" for many products, and answers checks from one place. The hard part is freshness: if you remove a person and then add a secret page, an old copy of the rules must not show the page to that person. The paper calls this the "new enemy" problem. Its answer is a small token, the **zookie**, that is stored with each new version of the content. A check sends it along and means: use rules that are at least as new as this.

**Stale rights.** A role inside a [[jwt|JWT]] is as old as the token. After you remove a role, the old token still carries it until it expires.

## Check yourself
? What is the difference between authentication and authorization?
! Authentication finds out who you are, for example with a password. Authorization decides what you may do. A request can pass the first and must still fail the second.

? Why answer 404 and not 403 for an object of another user?
! A 403 says "it exists, but not for you". With that, an attacker can test which IDs exist. A 404 gives the same answer for foreign and for missing objects.

? An endpoint checks the role `manager` correctly. A manager of one shop can still change prices in another shop. What is missing?
! The object check. The role answers "may managers change prices?", not "is this price in your shop?". Compare the shop of the object with the shop of the user, best inside the query.

? How do you prove that no endpoint has this hole?
! With automatic tests that use two users. For each endpoint with an ID, user A creates an object and user B tries to read, change and delete it. The test expects 404. A list of all routes shows which ones have no such test.
