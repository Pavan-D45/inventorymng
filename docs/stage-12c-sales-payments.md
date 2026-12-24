# Stage 12c: Sales and payment methods

| | |
|---|---|
| Inputs | Your request of 2026-12-23, now [Stage 1](stage-01-requirements.md) version 1.1: US-26 to US-28, BR-17 to BR-20 |
| Version | 1.0 |
| Date | 2026-12-23 |
| Status | **Approved by the product owner, 2026-12-24** |

> **What is this stage?** A change request. The first design said "employees can only view" and "no payment tracking". You asked for both to change: employees now enter each sale with its payment method, and you see the money received per day. This happens in every real project. The professional way is: change the **requirements** first, then the design, the tests, the code, and record it in the change log.

---

## 1. Try it

Stop a running demo first (Ctrl+C): the server and its database changed.

```powershell
npm run demo
```

| # | Who | Do | See |
|---|---|---|---|
| 1 | Admin | Allocate 8 Galaxy A17 to Ravi Kumar | |
| 2 | Ravi (phone, or a private window) | **Record sale**: Galaxy A17, 2, **UPI** | ₹37,998.00, worked out for you |
| 3 | Ravi | Open **Sales** | Today's total, and how much of it is cash |
| 4 | Admin | **Dashboard** | "Amount received today", per payment method |
| 5 | Admin | **Record return** for Ravi, unsold **5** | A warning: "1 sold but not entered" |
| 6 | Admin | Save anyway | The difference stays on the return |
| 7 | Admin | **Sales**, choose yesterday | Yesterday's money per method and employee |

---

## 2. What was added

| Screen | Who | Story |
|---|---|---|
| **Record sale**, on My stock and Sales | Employee | US-26 |
| **Sales**: my day, totals, cancel a wrong sale | Employee | US-26, US-27 |
| **Amount received today** | Admin, dashboard | US-28 |
| **Sales**: any dates, per method, per employee, every sale | Admin | US-28 |
| "Sales entered" next to "Sold" on returns | Admin | US-22 |

| API | Who | Purpose |
|---|---|---|
| `POST /me/sales` | Employee | Record a sale (needs `Idempotency-Key`) |
| `POST /me/sales/{id}/cancel` | Employee | Cancel with a reason |
| `GET /me/sales`, `/me/sales/summary` | Employee | Own sales and totals |
| `GET /sales`, `/sales/summary` | Admin | All sales and totals |

New error codes: `NOT_ENOUGH_HELD`, `PRICE_CHANGED`, `SALE_NOT_CANCELLABLE`.
One new table, `sales` (migration `20261223010000_add_sales`).

---

## 3. Decisions worth understanding

### 3.1 Two independent numbers are a control

Stock tells you how many units are **gone** (you count them). Sales tell you what the employee **says** was sold. The app keeps the two apart on purpose and compares them. If entering a sale had changed the stock, both numbers would come from the same person and a forgotten sale would be invisible.

### 3.2 A sale has three states

```
open ──── cancelled (reason, stays visible)
  └────── covered by a return (final)
```

Saving a return "claims" the employee's open sales: it writes its own id on them. From then on they cannot change. The database itself refuses a sale that is both cancelled and claimed.

### 3.3 Everybody waits in the same queue

Recording a sale, cancelling it, allocating and returning all lock the same **employee row** first. So a sale sent at the very moment you save the return is either inside that return or refused. It cannot fall in between.

### 3.4 The price on the phone

The amount is always list price. The phone sends the price it *showed*. If you changed the price a second earlier, the sale is refused and the new amount appears, so nobody saves an amount they did not see.

---

## 4. Tests

| Where | New | Total |
|---|---:|---:|
| Backend | 37 | 360 |
| Website | 6 | 36 |

**Sabotage: seven protections broken on purpose, all seven noticed,** for example removing the lock, accepting another person's save key, and counting cancelled money.

**By hand:** the whole day of section 1 in a browser, the employee at phone size (360 pixels).

---

## 5. Known limits

- **"Amount received" is what employees entered.** The app cannot see your bank or count the cash.
- **Money counts on the day of the sale,** also when the return is recorded the next morning.
- One sale is one product and one payment method. Two products, or half cash and half UPI, are two entries.
- A difference is shown on the return itself, and stays there. The dashboard list of differences was removed on 2026-12-24 at the owner's request.
- Returns recorded before this stage have no sales, so they show as "not entered".
- No discounts, as you decided. No receipts or GST invoices.

---

## 6. Definition of Done

- [x] Requirements changed first and recorded in the change log
- [x] Tests before code, sabotage checks, a run by hand
- [x] Format, lint, types, build and security audit clean
- [x] Postman folder `Sales (Stage 12c)`
- [x] **You:** approved on 2026-12-24
