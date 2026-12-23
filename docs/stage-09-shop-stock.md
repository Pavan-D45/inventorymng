# Stage 9: Shop stock

| | |
|---|---|
| Inputs | Stage 1 (US-15…18, BR-01…06), Stage 2 sections 2, 5.2 and 5.5, Stage 3 section 4 and ADR-05 |
| Version | **1.0, approved** |
| Date | 2026-12-22 |
| Status | **Approved by the product owner** |

> **What is this stage?** The heart of the system. Until now no stock number could change. This stage builds the **inventory service**: the single piece of code allowed to move stock. Then, on top of it, the first three ways stock enters the shop (opening stock, receiving, adjusting) and the history that explains every number.
>
> Every later money-and-stock feature (allocation, returns, sales) will call the code written here, so this is where we are most careful: 47 new tests, and **four deliberate sabotage experiments** to prove the safety mechanisms really work.

---

## 1. The inventory service (ADR-05)

### 1.1 The one rule

> **Only `moveStock()` may change a stock balance or write a stock movement.**

This is enforced, not just promised: a test reads every source file and **fails** if any file other than `inventory.service.ts` contains code that writes the balances or movements tables. (While adding it, the test caught something: product deletion still carried a leftover "delete empty balance rows" line. It was unnecessary, since a product with no history can have no balance rows, so I removed it. The rule now has no exceptions.)

### 1.2 What `moveStock` does

```
moveStock(tx, { productId, quantity, type, from, to, createdById, reference?, notes? })
```

Inside the caller's transaction, always together:

1. **Take the units out** of the source place, refusing if there are too few.
2. **Put them into** the destination place (creating the balance row the first time).
3. **Write the permanent movement record.**

If anything fails, the caller's transaction rolls back and *none of it happened*. That is BR-02 ("a stock number never changes without its movement"). A test proves it: the movement is made to fail (an unknown user) and the balance change that came just before it is undone.

**Places:** `SHOP`, an `EMPLOYEE` (one balance per person), or `EXTERNAL` ("outside": where new stock comes from and sold or lost stock goes to). Outside has no balance.

### 1.3 Allowed moves

The service refuses combinations that make no sense, so a programming mistake fails loudly instead of corrupting data:

| Type | From → to |
|---|---|
| `OPENING_STOCK`, `STOCK_RECEIVED` | Outside → Shop |
| `STOCK_ADJUSTMENT` | Outside → Shop, Shop → Outside, Employee → Shop (cancelling an allocation) |
| `EMPLOYEE_ALLOCATION` | Shop → Employee |
| `EMPLOYEE_RETURN` | Employee → Shop |
| `EMPLOYEE_SALE` | Employee → Outside |

Quantities must be positive whole numbers. Tests cover each refusal.

### 1.4 Three techniques that make it safe under pressure

**A. "Subtract only if enough", in one statement.**

```sql
UPDATE inventory_balances SET quantity = quantity - 60
 WHERE …product and place… AND quantity >= 60
```

If two admins try to take the last 100 units at once, PostgreSQL locks the row while the first update runs, the second then sees the lowered number, fails the `quantity >= 60` condition, and changes nothing. A "read the number, check it in code, then write" approach would let both through. **Test:** two requests of 60 against 100: exactly one wins, stock ends at 40.

**B. "Insert or add", in one statement** (`INSERT … ON CONFLICT … DO UPDATE`). The first-ever receipt of a product must create its balance row. Two first receipts at the same moment would both try to create it. With a single statement the second simply adds to the first. **Test:** 20 simultaneous receipts to a brand-new product give exactly 20 units and one row.

**C. A fixed locking order (deadlock prevention).** An allocation moves stock *shop → employee*; a return moves it *employee → shop*. If each locked "its source first", an allocation and a return for the same product would each hold one row and wait for the other: a **deadlock**. `moveStock` always locks the **shop row first, then the employee row**, whatever the direction, so such moves queue up. Entries also process their products in sorted id order.

**We proved it matters.** I temporarily changed the code to lock source-first. The "allocations and returns at the same moment" test failed **three runs out of three**, with PostgreSQL detecting real deadlocks (the 5–6 second hangs in the test log). Restored, it passes.

### 1.5 Why raw SQL here

These statements need things the friendly ORM cannot express: conditional updates returning the new value, `ON CONFLICT` on a partial index, row locks. Every value is passed as a **parameter** (never glued into the text), so SQL injection is impossible. All the raw SQL lives in this one file.

---

## 2. The endpoints

All admin-only, under `/api/v1/inventory`. Each entry takes a list of lines and is **all or nothing**.

| Method and path | What | Story |
|---|---|---|
| `POST /inventory/opening-stock` | The starting stock. Only for products with **no history** | US-15 |
| `POST /inventory/receipts` | New stock arrives; optional note (e.g. bill number) | US-16 |
| `POST /inventory/adjustments` | Correct after a physical count; **reason required** | US-17 |
| `GET /inventory/movements` | History: `productId`, `employeeId`, `type`, `from`, `to`, paging | US-18 |

```json
POST /api/v1/inventory/receipts
{ "lines": [ { "productId": "…", "quantity": 10 } ], "note": "Supplier bill 4711" }

201 Created
{ "batchId": "…", "type": "STOCK_RECEIVED", "note": "Supplier bill 4711",
  "lines": [ { "productId": "…", "name": "Galaxy A15 128GB", "quantity": 10, "shopStockAfter": 25 } ] }

POST /api/v1/inventory/adjustments
{ "lines": [ { "productId": "…", "direction": "DECREASE", "quantity": 2 } ],
  "reason": "Counted 48, system said 50" }
```

The **batch id** groups the lines of one entry in the history. There is deliberately **no** way to edit or delete history through the API (tests confirm `PATCH`, `PUT` and `DELETE` on a movement all answer 404), and the database trigger from Stage 5 refuses it even for code that tried.

---

## 3. The rules and how each is enforced

| Rule | Where |
|---|---|
| Stock never negative (BR-01) | Conditional update **and** `CHECK (quantity >= 0)` |
| Stock change and its movement are inseparable (BR-02) | One transaction in `moveStock` |
| History is permanent (BR-03) | No API, plus the append-only trigger |
| Opening stock only for products with no history (US-15) | Exclusive product lock, then a history check |
| Inactive products cannot be received (BR-06) | Checked under a shared product lock |
| Decreases cannot go below zero; **every** short product is listed (US-17) | Balances locked, all lines checked, then moved |
| Each product once per entry; quantities whole numbers ≥ 1 | Validation |
| An adjustment needs a reason | Validation; the reason is stored in the movement |

**Why the product row is locked.** Receiving takes a *shared* lock on each product (many entries can run together) which blocks "deactivate this product" until the entry finishes; deactivation (Stage 7) takes an *exclusive* lock and adds up the stock. So a product cannot be deactivated while stock is arriving. Opening stock takes an *exclusive* lock, so two opening entries for one product queue, and the second then sees the history and is refused.

### The test that was too weak

My first race test for opening stock fired two requests together and passed, but when I removed the exclusive lock **it still passed**: the requests had not really overlapped. A safeguard you cannot see fail is not a safeguard. I rewrote the test to fire 20 requests at once (4 per product across 5 products) and checked: sabotaged, it fails 3 times out of 3; real code, it passes 3 out of 3. *Always make your tests fail on purpose at least once.*

---

## 4. Stock history (US-18)

Newest first, with everything needed to explain a number: time, product, quantity, from → to, employee, type, reference (allocation or return number, or the batch of a stock entry), who recorded it, and the note.

- **Dates are Indian days.** A movement at 20:00 UTC on 1 December is 01:30 on **2 December** in India. Filtering `from=2026-12-02&to=2026-12-02` finds it; filtering for the 1st does not. (The helper is in `lib/time.ts` and will also decide "today" for allocations.)
- Filters: product, employee, type, date range; page size capped at 100; bad dates or `from` after `to` are refused with 400.

---

## 5. Tests

47 new tests (222 in total), in two files:

| File | Count | Highlights |
|---|---:|---|
| `move-stock.test.ts` | 19 | Balances and movements for allocation, return and sale directions · refuses too much · exactly everything allowed · **no stock change without its movement** · all-or-nothing across lines · invalid moves rejected · last-units race · 20 simultaneous first receipts · no deadlock · **only one file writes stock** |
| `inventory.test.ts` | 28 | Access (401/403) · opening stock (batch, refusal with history, twice, race) · line validation for every bad input · unknown and inactive products · receipts (note, all-or-nothing, 15 at once, opposite-order entries) · adjustments (reason, short products all named, exactly zero, never-held product, simultaneous decreases) · history (shape, filters, IST dates, paging, bad filters, no edit/delete) |

Every test that changes stock ends with the **ledger audit** from Stage 5: *balance = movements added up*. Since this stage, the audit guards real operations.

**Mutation experiments:** (1) lock order → deadlock test failed 3/3. (2) opening-stock lock → found weak, strengthened, then failed 3/3. (3) removing the "only if enough" condition → 2 tests failed. (4) earlier: the product-deletion leftover found by the "only one writer" scan.

**Gates:** format, lint, types clean; **222 of 222 pass**.

---

## 6. Known limitation (by design, noted)

*Update 2026-12-23: closed in [Stage 12b](stage-12b-full-website.md); all three now require the key.* Opening stock, receipts and adjustments have **no Idempotency-Key** (only allocations and returns do, per the design). Pressing "Save" twice on a receipt would add the stock twice. This is visible in the history and fixable with an adjustment; the screens (Stage 12) will disable the button while saving. If you want stronger protection later, the same idempotency mechanism built in Stage 10 can be added here.

---

## 7. Try it (Postman)

Folder **Shop stock (Stage 9)**. Order: create a category and product (Stage 7) → **Opening stock** (saves nothing in variables; it uses `productId`) → **Receive stock** → **Adjust stock** → **Stock history**. Then check the product list: shop stock and the low-stock flag now show real numbers. Try an adjustment that goes below zero to see `NEGATIVE_STOCK`, and opening stock a second time to see `OPENING_STOCK_NOT_ALLOWED`.

---

## 8. Definition of Done

- [x] Acceptance criteria of US-15…18 as tests, written first
- [x] 222 of 222 tests pass; races and deadlocks proven by deliberately breaking the protections
- [x] Only one module writes stock, and a test enforces it
- [x] Format, lint, types clean
- [x] Postman folder added
- [x] Documented and committed
- [ ] **You:** try the requests in Postman

## 9. Next

On approval: **Stage 10, Allocation**, the morning hand-over and the most important feature of the system: give several products to an employee in one step. It uses everything built so far: `moveStock` (shop → employee), employee and product locks, the **Idempotency-Key** (press twice, saved once), allocation numbers (ALC-000001), the rule "no new day's allocation while holding older stock" (BR-09), all-or-nothing with *every* short product listed, and cancellation (US-20).
