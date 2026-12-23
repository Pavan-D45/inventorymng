# Stage 10: Allocation

| | |
|---|---|
| Inputs | Stage 1 (US-19…21, BR-08, 09, 13, 14), Stage 2 sections 5.2, 5.4 and 8, ADR-05 and ADR-12 |
| Version | **1.0, approved** |
| Date | 2026-12-22 |
| Status | **Approved by the product owner (2026-12-23)** |

> **What is this stage?** The morning hand-over, the most important daily operation of the shop: the admin gives several products to an employee in one step. It must be impossible to hand out stock you don't have, to do it twice by accident, or to give more stock to someone who hasn't accounted for yesterday's.
>
> Built tests-first: 38 acceptance tests, then the code. Then **five deliberate sabotage experiments**, which paid off twice (section 6).

---

## 1. The endpoints

All admin-only, under `/api/v1/allocations`:

| Method and path | What | Story |
|---|---|---|
| `POST /allocations` | Allocate stock to an employee. **Needs an `Idempotency-Key` header** | US-19 |
| `GET /allocations` | List: `employeeId`, `status`, `from`, `to` (dates), `page`, `pageSize` | US-21 |
| `GET /allocations/{id}` | One allocation with its lines, who made it, and cancellation details | US-21 |
| `POST /allocations/{id}/cancel` | Cancel with a required reason | US-20 |

**Allocate**

```http
POST /api/v1/allocations
Idempotency-Key: 5b1c9a4e-0f3c-4a77-9c1e-2d8f6a1b7e10

{ "employeeId": "…", "notes": "Morning run, north area",
  "items": [ { "productId": "…", "quantity": 30 }, { "productId": "…", "quantity": 20 } ] }
```

`201 Created` with the allocation (`number: "ALC-000001"`, `allocationDate`, `status`, `items`, `productCount`, `totalUnits`…). A repeat with the same key answers `200 OK` with the **same** allocation and the header `Idempotent-Replayed: true`.

There is no edit and no delete (BR-13). A mistake is corrected by **cancelling** and allocating again.

---

## 2. What happens when you press "Allocate"

One database transaction, always in this order. *The order is deliberate: locks are always taken in the same sequence, which is what prevents deadlocks.*

| # | Step | If it fails |
|---|---|---|
| 1 | **Lock the employee's row.** Everything about this person now takes turns | |
| 2 | **Has this `Idempotency-Key` been used?** Same request: return the first result. Different request: refuse | `409 IDEMPOTENCY_KEY_REUSED` |
| 3 | Is the employee active? | `422 EMPLOYEE_INACTIVE` / `EMPLOYEE_NOT_FOUND` |
| 4 | Lock the products (in id order); are they active? | `422 PRODUCT_INACTIVE` / `PRODUCT_NOT_FOUND` |
| 5 | Does the employee still hold stock from an earlier day? (BR-09) | `422 PREVIOUS_DAY_STOCK_UNRETURNED`: "Record Ravi Kumar's return first" |
| 6 | Lock the shop balances; does the shop have enough of **every** line? (BR-08) | `422 INSUFFICIENT_STOCK`, **listing every short product** |
| 7 | Take the number (ALC-000001) and save the allocation and its lines | |
| 8 | `moveStock` shop → employee, once per line | |

If anything fails at any step, **nothing is saved**: no allocation, no stock moved, **no allocation number used up** (the counter rolls back with the transaction).

**Example of a refusal** (the admin sees everything wrong at once, not one problem per attempt):

```json
422
{ "error": { "code": "INSUFFICIENT_STOCK",
    "message": "Not enough stock in the shop for 2 products",
    "details": [ { "productId": "…", "name": "Samsung AC", "requested": 30, "available": 25 },
                 { "productId": "…", "name": "LG TV",      "requested": 3,  "available": 2 } ] } }
```

---

## 3. The new ideas

### 3.1 Idempotency: pressing "Save" twice saves once (BR-14)

> **Idempotent** means "doing it twice has the same effect as doing it once". Networks are unreliable: a request can be sent, the answer lost, and the app (or the user) tries again. Without protection, the shop would hand out the stock twice.

How it works:
1. When the confirmation dialog opens, the screen invents a random key and sends it with the request.
2. The key is stored on the allocation, in a column with a **unique** constraint.
3. A repeat with the same key finds the stored allocation and returns it. Stock is not touched again.

**Two independent layers protect this**, which is why it is trustworthy:

- **Layer 1, the employee lock.** Twin requests take turns. The second one finds the first one's result and returns it.
- **Layer 2, the database's unique key.** Even if the lock were missing, the second insert is refused by the database, and the service answers with the winner's allocation.

*A nice proof of the layering:* when I removed layer 1 in an experiment, the "six identical requests at once" test **still passed**, because layer 2 caught them. Only the other tests, which depend on the lock, failed. Defence in depth means one layer can fail without harm.

**An extra rule beyond the design:** reusing a key for a **different** request (another employee, another quantity) is refused with `409 IDEMPOTENCY_KEY_REUSED`. Without this, a buggy client reusing a key would silently receive an unrelated allocation and believe its own request had succeeded.

### 3.2 BR-09: no new day's allocation on top of unreturned stock

> *Ravi still holds yesterday's stock → refuse until his return is recorded. A second allocation the same day is fine.*

Precisely: refused when the employee **holds units** *and* has a **completed, uncancelled** allocation dated **before today** that was made **after their last return**. So:

| Situation | Allowed? |
|---|---|
| Holds stock from yesterday | **No** |
| Holds stock only from today's earlier allocation | Yes |
| Yesterday's stock was returned (a return was recorded after it) | Yes |
| Yesterday's allocation was cancelled | Yes |
| Holds nothing | Yes |

"Today" is the **Indian date** computed by the server (`todayInIndia()`), never sent by the client: no back-dating (design decision DQ1).

### 3.3 Cancelling (US-20)

Allowed only when **all** of these hold, checked inside one transaction with the employee locked:

1. The allocation is still `COMPLETED` (so it can't be cancelled twice).
2. **No return has been recorded for this employee since** (if one has, the stock has been accounted for).
3. The employee **still holds all of it**, per product.

Then the stock goes back to the shop (a movement employee → shop, type `STOCK_ADJUSTMENT`, with the reason) and the allocation becomes `CANCELLED` with who, when, and why. The **original movements stay**, so the history shows what happened and what undid it. A cancelled allocation no longer counts for BR-09.

*Condition 2 is stricter than the design text:* "holds all of it" alone would wrongly pass if an employee returned everything and was then given the same product again that day. The extra check closes that gap (tested).

### 3.4 One lock order for the whole system

```
employee  →  products (shared)  →  shop balances  →  employee balances
```

Every operation takes its locks in this order: allocating, cancelling, deactivating an employee, and (next stage) returns. Since nobody ever waits in the opposite order, nobody can deadlock. Two race tests prove the *consequences*:

- **Allocate while deactivating the employee** (8 rounds): never ends with an inactive employee holding stock.
- **Allocate while deactivating the product** (8 rounds): never ends with an inactive product holding stock.

### 3.5 A lesson about Prisma and transactions

My new "parallel queries on one connection" guard (section 6) found that Prisma, when loading a record with several relations (employee, lines, creator, canceller), fires **sibling queries in parallel**. Inside a transaction there is only one connection, so those queries queue on it: harmless today, but the driver warns it will refuse in a future version.

The fix is a pattern worth remembering: **inside a transaction do the writes and the checks; read the finished document after the commit**, on the connection pool. The service now returns just an id from the transaction and loads the full allocation afterwards.

---

## 4. Rules and where they live

| Rule | Service | Database |
|---|---|---|
| Never more than the shop has; all lines or none (BR-08) | Every line checked under lock | `quantity >= n` condition, `CHECK (quantity >= 0)` |
| No allocation without movements, no movements without allocation (BR-02) | Single transaction | |
| Save once (BR-14) | Employee lock, key lookup | `UNIQUE (idempotency_key)` |
| Each product once per allocation | Validation | `UNIQUE (allocation_id, product_id)` |
| Quantities ≥ 1 | Validation | `CHECK (quantity > 0)` |
| Numbers never repeat or skip on failure | Counter inside the transaction | `UNIQUE (number)` |
| Not editable (BR-13) | No such endpoint | |

---

## 5. Tests

38 new tests (260 in total):

| Group | Count | Highlights |
|---|---:|---|
| Access | 1 | Every route: no token 401, employee 403 |
| Allocate | 25 | The worked example (shop 100 → 70, Ravi 30, ALC-000001) · movement per line with the allocation reference · numbering · exactly everything · same-day second allocation · missing/bad key · 9 invalid bodies · unknown/inactive employee and product · **all short products listed** · no number used on refusal · never-stocked product · BR-09 (4 situations) · idempotency (replay, replay after stock gone, key reused for a different request, **six simultaneous identical requests**) · last-units race · 8 simultaneous allocations over 2 products · two deactivation races |
| Cancel | 9 | Stock returns, allocation stays visible · movement trail · reason required · not twice · employee no longer holds it · return recorded since · allocating again afterwards · 404 · two simultaneous cancels |
| List and open | 4 | Newest first, counts · filters (employee, status, dates) · paging and bad filters · detail with who and when |

Every test that changes stock ends with the **ledger audit**.

---

## 6. Sabotage experiments (and what they taught)

| Experiment | Result |
|---|---|
| Remove the employee lock | The deactivation race test failed **3 runs of 3**. (The duplicate-request test survived, saved by layer 2, section 3.1) |
| Remove the previous-day check | BR-09 test failed |
| Ignore the request's contents when a key is reused | The "different request" test failed |
| Cancel ignores later returns | The return-recorded test failed |
| Skip the "all lines" stock check | Three tests failed (the "list every short product" ones) |

**A bonus find, from a harmless-looking warning.** After finishing, the test output contained a Node *deprecation warning* about parallel queries on a connection. I traced it with a stack trace (it was Prisma's own query interpreter, section 3.5) and fixed the code. Then I made sure it can never come back unnoticed: `tests/setup.ts` now **turns that warning into a test failure**. I confirmed the guard works (it flagged the old code: "1 error") and now stays silent. A warning you ignore is a bug you postpone; a warning you turn into a failing test cannot be ignored.

I also fixed the one genuine instance in the product-delete code (three `count` queries run with `Promise.all` inside a transaction → now one after another).

**Gates:** format, lint, types clean; **260 of 260** pass; deprecation guard silent.

---

## 7. Try it (Postman)

Folder **Allocations (Stage 10)**. You need a product with stock (Stage 9) and an employee (Stage 8), saved in `productId` and `employeeId`.

1. **Allocate**: a script invents a fresh key each time you send it, as the real screen will.
2. **Allocate again with the SAME key**: answers `200` with the same allocation and the replay header. Check the product's stock: it moved only once.
3. List, open, then **Cancel** with a reason; check the stock returned and the history shows both movements.
4. Try allocating more than the shop has, or allocating to the same employee again tomorrow while he still holds stock.

---

## 8. Definition of Done

- [x] Acceptance criteria of US-19…21 as tests, written first
- [x] 260 of 260 tests pass; races and idempotency proven by deliberately breaking each protection
- [x] A new permanent guard against parallel queries inside transactions
- [x] Format, lint, types clean
- [x] Postman folder added
- [x] Documented and committed
- [ ] **You:** try the allocation requests in Postman

## 9. Next

On approval: **Stage 11, Daily return**, the other half of the daily cycle. The admin sees what the employee holds, enters the **unsold** quantity per product; **sold = held − unsold** is worked out, each line keeps **the price at that moment** (BR-12), and afterwards the employee holds nothing (BR-11). It reuses everything from this stage: the idempotency key, the employee lock, the lock order, `moveStock`, the counter (RET-000001). New: the **"held quantity changed since you opened the screen"** check (`heldSeen`), so a return never silently overwrites a concurrent allocation.
