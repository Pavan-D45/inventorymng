# Acceptance checklist

You are the customer. Work through this list and decide: **does this do what my shop needs?** It takes about 30 minutes. It is also a ready script for showing the system to your own customer.

**Start:** run `npm run demo` in the project folder and open http://localhost:5174. The two logins (owner and Ravi) are in the file `apps/backend/.env.demo`. This is sample data in its own database; you cannot break anything, and starting the demo again brings the sample data back.

**Two people, one computer:** use a normal window for the owner and a private window (Ctrl+Shift+N) for Ravi. In Ravi's window press F12, then Ctrl+Shift+M, to see it at phone size.

**How to fill it in:** put `x` in the box if it is right. If something is wrong *or just not how you would like it*, write it in the table at the end, even if it seems small.

---

## Part 1: The owner starts the morning

| | Do this | You should see |
|---|---|---|
| [ ] | Log in as the owner | The dashboard. Anil Das has not returned yesterday's 8 units. One of Ravi's sales does not match the count: 1 charger |
| [ ] | Products → **Add product**: a name, category, price | It is in the list with 0 in the shop |
| [ ] | **Add stock**: that product, quantity 20 | The list shows 20 |
| [ ] | Try to add the same product name again in CAPITALS | Refused, with a clear message |
| [ ] | Allocations → **Allocate stock**: 5 × Redmi Note 15 to Anil Das | Refused: he still holds stock from an earlier day |
| [ ] | Follow "Record the return first". Redmi unsold 4, TV unsold 2. Review, save | A warning (2 sold but not entered), and it still saves with a RET number |
| [ ] | Allocate to Anil again | Now it works |
| [ ] | Allocate to Ravi Kumar: 10 × Galaxy A17 and 20 × USB-C Charger | An ALC number; the shop's stock went down |
| [ ] | Try to allocate 500 of something | Refused, and it tells you how many there are |

## Part 2: Ravi sells (phone size)

| | Do this | You should see |
|---|---|---|
| [ ] | Log in as Ravi | Only his own stock: 10 and 20 |
| [ ] | **Record sale**: 2 × Galaxy, UPI | ₹37,998.00 is worked out for him; he cannot change it |
| [ ] | Record sale: 5 × Charger, Cash | ₹6,495.00 |
| [ ] | Record sale: 1 × Galaxy, Card. Then cancel it with a reason | It stays in the list, crossed out; the total goes down again |
| [ ] | Try to sell 50 chargers | Refused: only 15 left |
| [ ] | Look at every tab at the bottom | Nothing about other employees |

## Part 3: The owner closes the day

| | Do this | You should see |
|---|---|---|
| [ ] | Dashboard | Received today **₹44,493.00**: UPI 37,998.00 and Cash 6,495.00 |
| [ ] | Daily returns → Ravi. Galaxy unsold 8, Charger unsold 14 | A warning: 1 charger sold but not entered |
| [ ] | As Ravi: add that sale (1 × Charger, Cash). As the owner: **Check again** | The warning is gone |
| [ ] | Review and save | 8 units sold, value **₹45,792.00** |
| [ ] | As Ravi: look at Sales | His sales can no longer be cancelled |
| [ ] | Sales: choose yesterday as both dates | Yesterday's money per method and per employee |
| [ ] | Stock history | Every movement of today, with who and when |

## Part 4: Now and then

| | Do this | You should see |
|---|---|---|
| [ ] | Correct stock: take 1 off a product, with a reason | The shop has 1 less; the reason is in the history |
| [ ] | Employees: add someone and create a login. Log in as them in a private window | They must choose their own password first |
| [ ] | Make that new employee inactive | They can no longer log in |
| [ ] | Change a product's price, then open Ravi's return | The old return keeps the old price |

---

## What you found

| Where | What happened, or what you would like instead | How important (must / nice) |
|---|---|---|
| | | |

## Decision

- [ ] **Accepted:** good enough to go on
- [ ] **Accepted after the "must" items above are fixed**
