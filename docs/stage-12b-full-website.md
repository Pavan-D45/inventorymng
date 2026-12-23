# Stage 12b: The full website

| | |
|---|---|
| Inputs | Stage 1 (US-14, US-17, US-24, BR-14), Stage 2 section 9, the list left over from [Stage 12a](stage-12a-website.md) |
| Version | 1.0 draft |
| Date | 2026-12-23 |
| Status | **Awaiting review by the product owner (you)** |

> **What is this stage?** Stage 12a could run the day. This stage adds what the owner needs around it: one screen that shows today's picture, a way to fix the numbers after a count, and everything about one employee in one place. It also closes the last way to save the same stock twice.

---

## 1. Try it

```powershell
npm run demo
```

If the demo was already running, stop it first (Ctrl+C): the server and its database changed. Then open <http://localhost:5174>.

| # | Do | See |
|---|---|---|
| 1 | Log in as the admin | The **Dashboard**: four totals, who is late, what runs low, the last 10 movements |
| 2 | Click **Anil Das** | His **profile**: details, what he holds and its value, his allocations and returns |
| 3 | **Correct stock**, add Galaxy A17, type a count of 70, give a reason, **Review** | "Now 73, change -3, after 70" |
| 4 | Save, then open **Stock history** | A "Correction" line with your reason |
| 5 | **Allocations**: choose an employee, a status or dates | Only those documents |
| 6 | **Password → Log out everywhere** | Every phone and computer using this login is logged out |

---

## 2. What was added

| Screen | Address | Story |
|---|---|---|
| Dashboard, the new first page | `/` | US-24 |
| Correct stock | `/correct` | US-17 |
| Employee profile | `/employees/{id}` | US-14 |
| Filters on allocations and returns | `/allocations`, `/returns` | US-21, US-23 |
| Stock history: filter by product and employee, "Recorded by" | `/history` | US-18 |
| Delete a product that never had stock | `/products`, Edit | US-08 |
| Log out everywhere | `/password`, and **Me** for employees | Stage 6 |

| API | Change |
|---|---|
| `GET /dashboard` | New, admin only |
| `POST /inventory/receipts`, `/opening-stock`, `/adjustments` | Now **require** an `Idempotency-Key` |
| `POST /inventory/adjustments` | Each line may carry `shopStockSeen`; if the number changed: `409 SHOP_STOCK_CHANGED` |

One new table, `stock_entries` (migration `20261223000000_add_stock_entries`). Existing data is not touched.

---

## 3. Decisions worth understanding

### 3.1 Saving stock once

Allocations and returns kept their save key on their own document. Receiving stock has no document, so there was nowhere to keep it, and a retry after a lost connection could add a delivery twice.

`stock_entries` is that place. The row with the key is written **first**, in the same transaction as the stock:

- **A twin at the same moment** must wait, because the key is unique. When the first one finishes, the twin gets the first one's answer.
- **If the first one is refused,** its row disappears with everything else, so the same key can be tried again.
- **The same key with different content** is refused. That would be a programming mistake, and guessing would be worse.

### 3.2 You type the count, not the difference

After counting a shelf you know "there are 70", not "minus 3". So the screen asks for the count and works out the difference.

That creates a trap. The screen says 73, and while you count, someone allocates 10. You count 63, the screen works out -10, and the shop would end at 53. So the screen sends the number it *showed*, and the server refuses if it is no longer true. Only the changed products must be counted again. It is the same idea as on the return screen.

### 3.3 One rule, written once

"Still holds stock from an earlier day" decides two things: whether an allocation is refused, and who is on the dashboard. Both now use one function, `findNotReturned`, so the dashboard can never disagree with the refusal.

---

## 4. Tests

| Where | New | Total |
|---|---:|---:|
| Backend | 19 | 323 |
| Website | 10 | 30 |

**Sabotage: nine protections broken on purpose.** Eight were caught at once. The ninth was not: a weaker lock on corrections passed every test, because the lock only matters for a product that *never* had stock. A new test races on exactly that case; with the weaker lock, 14 corrections were accepted instead of 5.

**Two problems found in our own tools:**

- A test helper let five products race to create the same category, so a test could fail by chance. Fixed. *A test that fails for the wrong reason proves nothing, so the sabotage above was repeated after the fix.*
- The script that writes [database-schema.md](database-schema.md) silently skipped tables it did not know. Now it stops and names them.

**By hand:** section 1 in a real browser, all new pages at 360 pixels wide, and "log out everywhere" with a second session, which really stopped working.

---

## 5. Known limits

- **The name "Shop Stock" is still a placeholder.** Tell me the shop's name.
- The employee lists in the filters show the first 100 employees. More than enough for this shop.
- Adding a product, category or employee has no save key. It does not need one: names, phone numbers and logins are unique, so a second save is refused.
- The website still runs only on this computer (Stage 15).

---

## 6. Definition of Done

- [x] Every "Must" story of Stage 1 has a screen
- [x] No stock change can be saved twice by accident
- [x] Tests, sabotage checks, a run by hand
- [x] Format, lint, types, build and security audit clean
- [x] Postman: `Dashboard` and `Employee's own view` folders; stock entries send a key
- [ ] **You:** go through section 1
