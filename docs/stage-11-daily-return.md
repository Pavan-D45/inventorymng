# Stage 11: Daily return

| | |
|---|---|
| Inputs | Stage 1 (US-22, US-23, BR-10…14), Stage 2 section 5.3, Stage 10 (idempotency, lock order) |
| Version | **1.0, approved** |
| Date | 2026-12-23 |
| Status | **Approved by the product owner (2026-12-23)** |

> **What is this stage?** The evening half of the daily cycle. Ravi comes back; the admin counts what is **unsold**; the system works out what was **sold**, puts the unsold stock back on the shop shelf, records the sale at **the price of that moment**, and leaves Ravi holding **nothing**. With this stage the backend does the whole day: stock in → allocate → return.
>
> Built tests-first: 36 acceptance tests, then the code, then sabotage experiments (section 6, where one **found my own tests too weak** and I fixed them).

---

## 1. The endpoints

All admin-only, under `/api/v1/returns`:

| Method and path | What | Story |
|---|---|---|
| `GET /employees/{id}/stock` | *(already built, Stage 8)* What the employee holds now: the numbers on the return screen | US-22 |
| `POST /returns` | Record the return. **Needs an `Idempotency-Key` header** | US-22 |
| `GET /returns` | List: `employeeId`, `from`, `to` (dates), `page`, `pageSize` | US-23 |
| `GET /returns/{id}` | One return with each product's held, unsold, sold, price, value | US-23 |

```http
POST /api/v1/returns
Idempotency-Key: 8e2d7c10-4b0e-4d5e-9a41-3f1b2c6d7a90

{ "employeeId": "…", "notes": "Evening",
  "items": [ { "productId": "…", "heldSeen": 30, "unsold": 8 } ] }
```

`201 Created`:

```json
{ "number": "RET-000001", "returnDate": "2026-12-23",
  "employee": { "code": "EMP-0001", "fullName": "Ravi Kumar" },
  "items": [ { "name": "Phone X", "held": 30, "unsold": 8, "sold": 22,
               "unitPrice": "14999.00", "soldValue": "329978.00" } ],
  "totalHeldUnits": 30, "totalUnsoldUnits": 8, "totalSoldUnits": 22,
  "totalSoldValue": "329978.00" }
```

The admin enters only **unsold**. **Sold = held − unsold** is worked out by the server (BR-10), so it can never be typed wrongly. There is no edit and no delete (BR-13).

---

## 2. What happens when you press "Save return"

One transaction, in the **same lock order as allocation** (this is what stops the two from deadlocking):

| # | Step | If it fails |
|---|---|---|
| 1 | **Lock the employee's row** | `422 EMPLOYEE_NOT_FOUND` |
| 2 | Has this `Idempotency-Key` been used? Same request: return the first result. Different: refuse | `409 IDEMPOTENCY_KEY_REUSED` |
| 3 | What does the employee hold **right now**? | `422 NOTHING_TO_RETURN` |
| 4 | Lock the products and read each **price now** | |
| 5 | Does it match what the screen showed (`heldSeen`) **for every product**? | `409 HELD_STOCK_CHANGED` + the current numbers |
| 6 | Take the number (RET-000001), save the return and its lines | |
| 7 | Move stock: **unsold** → back to the shop; **sold** → out of the system | |

If anything fails, **nothing is saved and no number is used up.**

---

## 3. The new ideas

### 3.1 `heldSeen`: "did anything change while I was counting?"

The admin counts goods against numbers on screen. Suppose the screen said Ravi holds **30**, and meanwhile another admin allocates **10 more**. If we just trusted the typed numbers, the return would record the wrong sales.

So the screen sends back what it *saw* (`heldSeen`). The server compares it with the truth, **for every product**. Any difference gives `409 HELD_STOCK_CHANGED` and the **current** numbers, so the screen can reload and let the admin count again. Nothing is saved.

> This is called **optimistic concurrency control**: assume nobody interferes (the normal case, so no one is made to wait), but detect it cheaply when someone does.

The check is strict in both directions: a product the employee holds but the list omits is refused (BR-10: a return covers *everything held*), and so is a product in the list that the employee doesn't hold.

### 3.2 The price at that moment (BR-12)

Each return line stores the product's price **when the return was recorded**. The value of sales is always worked out from that stored price. So raising the Phone X price next month does **not** change last week's reported sales. A test changes the price before and after saving and checks both facts.

*A detail:* the products are locked while we read the price, so a price edit cannot slip in halfway through a return.

### 3.3 Money is never a decimal number

Values travel as **strings with two decimals** (`"329978.00"`) and are added with an exact decimal type, never floating point (where `0.1 + 0.2` is `0.30000000000000004`). A test adds `3 × 10000.00 + 25 × 250.50` and gets exactly `36262.50`.

### 3.4 Two kinds of movement

The ledger records what really happened to each unit:

| Units | Movement | From → to |
|---|---|---|
| Unsold | `EMPLOYEE_RETURN` | employee → shop |
| Sold | `EMPLOYEE_SALE` | employee → outside (they left the system as sales) |

A line with nothing unsold writes no return movement; one with nothing sold writes no sale movement. The "ledger audit" (balance = movements in − out) runs after almost every test.

### 3.5 It closes the loop with allocation

- After a return, **BR-09 is satisfied**: the employee can be allocated stock again (tested: blocked with yesterday's stock, allowed after the return).
- After a return, the earlier allocation can **no longer be cancelled** (the stock has been accounted for).
- Return and allocation are stamped with the time **after** the locks are taken. I made allocation do this too (a one-line change), so "made after this return" is exact even when two requests overlap at the same instant.

---

## 4. Rules and where they live

| Rule | Service | Database |
|---|---|---|
| Return covers everything held; 0 ≤ unsold ≤ held (BR-10) | `heldSeen` match + validation | `CHECK (unsold + sold = held)` |
| Employee holds nothing afterwards (BR-11) | Every held unit is moved | |
| Price at that moment (BR-12) | Stored on each line | `unit_price` column |
| Not editable (BR-13) | No such endpoint | |
| Save once (BR-14) | Employee lock + key lookup | `UNIQUE (idempotency_key)` |
| Each product once per return | Validation | `UNIQUE (return_id, product_id)` |
| Numbers never repeat or skip on failure | Counter inside the transaction | `UNIQUE (number)` |

---

## 5. Tests

36 new tests (**296** in total):

| Group | Count | Highlights |
|---|---:|---|
| Access | 1 | Every route: no token 401, employee 403 |
| Record a return | 14 | The worked example (30 held, 8 unsold → shop 78, sold 22, RET-000001) · movement per line · all sold · none sold · several products and exact totals · numbering · **price at that moment** · nothing to return · unknown employee · missing/bad key · 7 invalid bodies |
| Holdings changed | 4 | heldSeen mismatch (shows the current numbers) · extra allocation meanwhile · a held product left out · a product not held included |
| Save once | 4 | Replay · key reused for a different request · **six simultaneous identical requests** · two different requests at once |
| Concurrency | 2 | **Return racing an allocation (15 rounds)** · 8 employees returning at once with a clean audit |
| After a return | 2 | Allocation allowed again · allocation no longer cancellable |
| List and open | 5 | Newest first with totals · filters · paging and bad filters · detail with price and value · 404/400 |

---

## 6. Sabotage experiments, and a lesson about my own tests

| Experiment | Result |
|---|---|
| Switch the `heldSeen` check off | 4 tests failed |
| Check only that held products match, not that the list is complete | 1 test failed |
| Don't compare a reused key's contents | 1 test failed |
| Compute sold wrongly | 19 tests failed |
| Read every price as 0 | 5 tests failed |
| **Remove the employee lock** | **No test failed (3 runs of 3). My tests were too weak** |

The last result is the valuable one. I looked at why: without the lock, the database's own "never go below zero" rule still protected the stock, so nothing was *corrupted*; the loser of two simultaneous returns just got the **wrong error** (a stock error instead of "nothing to return"), and my test accepted any 422. Likewise the race test checked only the final stock, which looks identical in either order.

Two fixes, so the tests now check **what the user is told**, not only what is stored:
1. The losing request must receive exactly `NOTHING_TO_RETURN`.
2. When a return and an allocation overlap and the return succeeds, the return must really have been stamped **before** the allocation.

Re-running the same sabotage: **caught 4 times out of 4.** (The same thing happened in Stage 9. The habit that catches it: *always sabotage, and distrust a test that has never failed.*)

**Gates:** format, lint, types clean; **296 of 296** pass; the "parallel queries in one connection" guard from Stage 10 stays silent.

---

## 7. Try it (Postman)

Folder **Returns (Stage 11)**. Continue from the Stage 10 folder: you allocated 5 units of a product to an employee.

1. **What does the employee hold?** Note the quantity.
2. **Record return.** Put that number in `heldSeen` and choose `unsold`. A fresh key is generated each send.
3. **Same key again** → `200` with the same return; check stock moved once.
4. Open the return: see sold, price and value. Change the product's price and open it again: nothing changed.
5. Try a wrong `heldSeen`: you get `HELD_STOCK_CHANGED` with the real numbers.

---

## 8. Definition of Done

- [x] Acceptance criteria of US-22 and US-23 as tests, written first
- [x] 296 of 296 tests pass; each protection deliberately broken and caught
- [x] A weak test found by sabotage and strengthened
- [x] Format, lint, types clean
- [x] Postman folder added
- [x] Documented and committed
- [ ] **You:** try the return requests in Postman

## 9. Next

On approval: **Stage 12a, the minimal website** (React + Vite) for the customer demo: login, products, shop stock, employees, **allocate**, **record return**, and the employee's view-only page. Before it, I'll need the endpoints the employee page calls (`/me/stock`, `/me/allocations`, `/me/returns`, from the design), a small addition on the backend side.
