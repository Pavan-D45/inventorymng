# Stage 2: Analysis and design

| | |
|---|---|
| Input | [Stage 1 requirements v1.0](stage-01-requirements.md) (approved) |
| Version | **1.0, approved** |
| Date | 2026-12-21 |
| Status | **Approved by the product owner**, with the proposed answers to DQ1–DQ4 |

> **What is this stage?** Stage 1 said *what* the system must do. Stage 2 decides *how it behaves*, in enough detail that building it is mostly mechanical: the things it manages, the steps of each workflow (including what goes wrong), the data it stores, the interface it offers (API), and the screens.
>
> **Still no code.** Design is cheap to change; code is not. A mistake found in this document costs minutes.
>
> **Architecture** (which technology, how the layers are arranged) comes in Stage 3. Here we only note where a design decision depends on it.

---

## 1. How a designer works from requirements

A common professional method:

| Requirement text | Becomes |
|---|---|
| **Nouns** in the stories and glossary (product, employee, allocation, return) | Entities, later tables |
| **Verbs** (allocate, record, cancel, receive) | Operations, later API endpoints and service functions |
| **Rules** (BR-xx) | Constraints, checks and states |
| **Quality needs** (NFR-xx) | Design choices (transactions, locking, idempotency) |
| **Roles** (admin, employee) | Who may call which operation |

Then we **test the design on paper** by walking real scenarios through it, including the failures. Section 5 does that.

---

## 2. Domain model

> **What this is:** the "things" the business talks about, and how they relate, with no database details yet.

```
Category 1───* Product
                 │
                 │ is held, in some quantity, in a place
                 ▼
            Stock balance ◄──── Location: SHOP  or  an EMPLOYEE
                 ▲
                 │ every change is explained by
                 │
            Stock movement  (permanent history)
                 ▲
                 │ most are caused by a document:
        ┌────────┴─────────┐
   Allocation (+ lines)   Daily return (+ lines)
        │                   │
        └───── Employee ────┘ ── may have one ── Login account (User)
```

| Entity | Plain meaning | Requirement |
|---|---|---|
| **User** | A login. Role admin or employee | US-01…04 |
| **Employee** | A person who sells. May have a User | US-10…14 |
| **Category** | Group of products | US-05 |
| **Product** | Name, category, price, low-stock level | US-06…09 |
| **Stock balance** | How many units of one product are in one place now | BR-04 |
| **Stock movement** | One permanent record of units moving place to place | BR-02, BR-03 |
| **Allocation** | A morning hand-over of products to an employee | US-19…21 |
| **Daily return** | The admin's record of what an employee brought back | US-22, 23 |

### 2.1 The central idea: places and movements

> **Why this matters:** the whole system rests on one model. If you understand this, you understand the project.

Every unit of stock is in exactly one **place**:

| Place | Meaning |
|---|---|
| **Shop** | Available to allocate |
| **Employee X** | Held by that employee |
| **Outside** | Not ours: before it arrived, or after it was sold or written off |

A **movement** moves a quantity from one place to another. Quantity is always positive; the two places give the direction. Every operation is a set of movements:

| Operation | Movements (per product) |
|---|---|
| Opening stock / receive | Outside → Shop |
| Adjustment up / down | Outside → Shop / Shop → Outside |
| Allocation | Shop → Employee |
| Cancel allocation | Employee → Shop |
| Daily return, unsold part | Employee → Shop |
| Daily return, sold part | Employee → Outside |

A **balance** is the running total of movements into a place minus movements out. We store balances (fast to read) but only ever change them together with a movement, in one transaction (BR-02).

**Invariant, always true:** for any product and place, `balance = sum(movements in) − sum(movements out)`. A test can check this at any time, and a mismatch means a bug. This is how accountants think too: a balance is the total of its journal entries.

---

## 3. Lifecycles (state diagrams)

> **What this is:** the states a thing can be in, and what moves it between them. Rules like "cannot cancel after the return" are really statements about states.

### 3.1 Allocation

```mermaid
stateDiagram-v2
    [*] --> COMPLETED : admin allocates
    COMPLETED --> CANCELLED : admin cancels (US-20)<br/>only if employee still holds it all
    CANCELLED --> [*]
    COMPLETED --> [*] : stays forever
```

There is no "draft" state: an allocation is saved in one step and takes effect immediately.

### 3.2 Employee

```mermaid
stateDiagram-v2
    [*] --> ACTIVE : created
    ACTIVE --> INACTIVE : deactivate<br/>(only if holding nothing)
    INACTIVE --> ACTIVE : reactivate
```

### 3.3 Product

```mermaid
stateDiagram-v2
    [*] --> ACTIVE : created (0 stock)
    ACTIVE --> INACTIVE : deactivate<br/>(only if no stock anywhere)
    INACTIVE --> ACTIVE : reactivate
    ACTIVE --> [*] : delete<br/>(only if it never had a movement)
```

### 3.4 Employee holding, for the "previous day" rule (BR-09)

```mermaid
stateDiagram-v2
    [*] --> EMPTY
    EMPTY --> HOLDING_TODAY : allocation
    HOLDING_TODAY --> HOLDING_TODAY : extra allocation, same day
    HOLDING_TODAY --> STALE : midnight passes
    HOLDING_TODAY --> EMPTY : daily return
    STALE --> EMPTY : daily return
    STALE --> STALE : new allocation REFUSED
```

`STALE` is the state the dashboard lists as "employees who have not returned".

---

## 4. Design decisions on time

> **Why a section on time?** Dates are a classic source of bugs. Our rules depend on "today" (BR-09), so we must define it exactly.

1. All timestamps are stored in **UTC** and shown in **India Standard Time** (Q1).
2. "Today" always means today's date **in IST**, worked out **by the server**, never by the user's device clock. A phone with a wrong clock cannot cause a wrong date.
3. Allocations and returns are always dated **today**. No back-dating in version 1 (a simplification; if the admin forgets to record yesterday's return, recording it today is fine, because the movement time is what matters).
4. **Stale stock** for an employee means: they hold stock, and at least one completed allocation since their last return has an allocation date **before today**.

---

## 5. Workflows

> **What this is:** every operation as a sequence of steps, including every way it can fail. The failure paths are where most real bugs hide, so we design them first.

### 5.1 Login (US-01, US-02, NFR-03, NFR-04)

```mermaid
flowchart TD
    A[Login + password received] --> B{Login exists?}
    B -- no --> X[401 Incorrect login or password]
    B -- yes --> C{Locked?}
    C -- yes --> L[429 Too many attempts, try later]
    C -- no --> D{Password correct?}
    D -- no --> E[add 1 failed attempt;<br/>at 5, lock for 15 min] --> X
    D -- yes --> F{Account active?<br/>If employee: employee active too?}
    F -- no --> X2[401 Incorrect login or password]
    F -- yes --> G[reset failed attempts;<br/>issue token valid 12 h]
    G --> H{Must change password?}
    H -- yes --> I[token limited to 'change password' only]
    H -- no --> J[full access for the role]
```

Design notes:
- Unknown login, wrong password and inactive account all return the **same message**, so an attacker cannot discover which logins exist.
- The token carries the user's id, role and a **token version**. If an admin resets the password or deactivates the account, the version increases, and every older token is refused (NFR-04).
- Lockout rule (a clarification of NFR-03): **5 wrong attempts in a row lock the login for 15 minutes**; a correct login resets the count.

### 5.2 Allocate stock (US-19, BR-01, 02, 06–09, 14)

**Actors:** admin. **Trigger:** "Allocate" pressed after the confirmation step.

```mermaid
sequenceDiagram
    actor Admin
    participant API
    participant DB as PostgreSQL
    Admin->>API: POST /allocations (employee, lines, Idempotency-Key)
    API->>API: check role = admin, validate shape
    API->>DB: BEGIN
    API->>DB: key already used? (idempotency)
    alt key already used
        API-->>Admin: 200 the original allocation
    else new
        API->>DB: employee active? products active?
        API->>DB: stale stock for this employee? (BR-09)
        loop each line, in product-id order
            API->>DB: shop balance −n WHERE quantity >= n
            Note over DB: 0 rows changed means not enough stock
            API->>DB: employee balance +n (create row if none)
            API->>DB: insert movement Shop → Employee
        end
        API->>DB: take number ALC-xxxxxx, insert allocation + lines
        API->>DB: COMMIT
        API-->>Admin: 201 allocation
    end
    Note over API,DB: any failure: ROLLBACK, nothing saved
```

**Failure paths**

| What goes wrong | Response | Saved? |
|---|---|---|
| Not logged in / not an admin | 401 / 403 | No |
| Same product twice, quantity 0 or negative, empty list | 400 `VALIDATION_ERROR` | No |
| Employee or product inactive | 422 `EMPLOYEE_INACTIVE` / `PRODUCT_INACTIVE` | No |
| Employee has stale stock | 422 `PREVIOUS_DAY_STOCK_UNRETURNED` | No |
| Any line exceeds shop stock | 422 `INSUFFICIENT_STOCK`, listing **every** short product, not just the first | No (whole allocation) |
| Same Idempotency-Key sent again | 200 with the original allocation | Not again |
| Server crashes mid-way | Transaction rolls back | No |
| Two admins take the last units together | One succeeds; the other gets `INSUFFICIENT_STOCK` | One only |

**How the last row is guaranteed (NFR-08):** the shop balance is changed with a single statement, `UPDATE … SET quantity = quantity − n WHERE quantity >= n`. PostgreSQL locks the row while it runs, so two admins cannot both pass the check. A "read the number, check it in code, then write it" approach would allow both through. This is the classic race condition, and a main reason professionals use database transactions rather than checking in application code alone.

**Deadlocks:** if admin A allocates products 1, 2 and admin B allocates 2, 1 at the same moment, each could hold a lock the other needs. We always process lines in **sorted product-id order**, so locks are always taken in the same order and cannot cross.

### 5.3 Record a daily return (US-22, BR-10…14)

**Actors:** admin. Two calls: first **read** what the employee holds, then **save**.

```mermaid
sequenceDiagram
    actor Admin
    participant API
    participant DB as PostgreSQL
    Admin->>API: GET /employees/{id}/stock
    API-->>Admin: lines: product, held (the numbers the admin sees)
    Note over Admin: enters unsold per product;<br/>screen shows sold = held − unsold
    Admin->>API: POST /returns (employee, lines: product, heldSeen, unsold, Idempotency-Key)
    API->>DB: BEGIN
    API->>DB: key already used? then return the original
    API->>DB: lock the employee's balance rows (SELECT … FOR UPDATE)
    API->>DB: do heldSeen values match current balances, and cover every product held?
    alt something changed or is missing
        API-->>Admin: 409 HELD_STOCK_CHANGED + current numbers
    else matches
        loop each product
            API->>DB: employee balance = 0
            API->>DB: unsold > 0 : shop balance +unsold; movement Employee → Shop
            API->>DB: sold > 0 : movement Employee → Outside
            API->>DB: line: held, unsold, sold, price now
        end
        API->>DB: take RET-xxxxxx, insert return + lines, COMMIT
        API-->>Admin: 201 return with totals and sold value
    end
```

**Failure paths**

| What goes wrong | Response |
|---|---|
| Employee holds nothing | 422 `NOTHING_TO_RETURN` |
| Unsold > held, or negative, or a product missing from the list | 400 `VALIDATION_ERROR` / 409 `HELD_STOCK_CHANGED` |
| Held numbers changed since the screen loaded (extra allocation) | 409 `HELD_STOCK_CHANGED`, screen reloads |
| Same key sent twice | 200 with the original return |
| Not an admin | 403 |

**Why `heldSeen` exists:** the admin counted goods against numbers on screen. If the numbers changed underneath, saving would record sold = wrong. Sending back what the screen showed, and refusing on mismatch, is called **optimistic concurrency control**: assume no conflict, detect it cheaply if one happens.

**Value of sales (Q3):** each line stores the price at that moment; sold value = sold × price, calculated when displayed and always from the stored line price (BR-12).

### 5.4 Cancel an allocation (US-20)

Preconditions, all checked inside one transaction with the employee's balances locked:
1. Allocation status is COMPLETED.
2. For **every** line, the employee currently holds at least the allocated quantity. This is automatically false once the daily return is recorded (they hold zero), which enforces "only before the return".
3. A reason is given.

Then: employee balance −n, shop balance +n, movement Employee → Shop (type `STOCK_ADJUSTMENT`, referencing the allocation, note = reason), allocation status → CANCELLED with who, when and why. The original lines and movements stay visible.

Refused otherwise: 422 `ALLOCATION_NOT_CANCELLABLE`.

### 5.5 Opening stock, receiving, adjusting (US-15…17)

| Operation | Rule | Movement |
|---|---|---|
| Opening stock | Every product listed must have **no movement history**; quantity ≥ 1 | Outside → Shop |
| Receive stock | Product active; quantity ≥ 1; optional note | Outside → Shop |
| Adjust, increase | Reason required; quantity ≥ 1 | Outside → Shop |
| Adjust, decrease | Reason required; refused if it would make shop stock negative | Shop → Outside |

All three take a list of lines and save all-or-nothing. A batch id groups the lines of one entry in history.

### 5.6 Employee deactivation and logins (US-11…13)

- **Deactivate:** refused (`EMPLOYEE_HOLDS_STOCK`) if the employee holds anything; otherwise status → INACTIVE and the user's token version increases, ending their sessions immediately.
- **Create login:** admin supplies login name and a temporary password; the account is created with "must change password".
- **Reset password:** new temporary password; token version increases (logs out everywhere); must change at next login.

**Single source of truth for "can this person log in?"** An employee can log in only if their *user* is active **and** their *employee record* is ACTIVE. We **compute** this at login time rather than copying one flag into the other, so the two can never disagree.

---

## 6. Integrity design summary

> **What this is:** the rules of the data-safety requirements (NFR-07…09) turned into concrete mechanisms. Each rule is enforced at **three levels** ("defence in depth").

| Rule | Screen | Service (authoritative, friendly error) | Database (last line) |
|---|---|---|---|
| Stock never negative (BR-01) | Quantity input limited | Conditional `UPDATE … WHERE quantity >= n` | `CHECK (quantity >= 0)` |
| Movement with every stock change (BR-02) | n/a | Only one service function changes balances, and it always inserts the movement | Movements and balances in one transaction |
| History permanent (BR-03) | No edit/delete buttons | No such endpoints | Trigger refuses UPDATE and DELETE |
| All or nothing (NFR-07) | n/a | One transaction per operation | PostgreSQL transaction |
| No double save (BR-14) | Button disabled while saving | Idempotency key | `UNIQUE (idempotency_key)` |
| Return lines add up (BR-10) | Sold computed on screen | Service computes sold | `CHECK (unsold + sold = held)` |
| Unique names (BR-16) | Message on duplicate | Check, friendly error | Case-insensitive unique index |
| Employee sees only own data (BR-15) | Only own pages | Identity read from the token, never from the request | n/a |
| One balance row per product and place | n/a | Upsert | Partial unique indexes |

**Idempotency:** the screen creates a random key when the confirmation dialog opens and sends it as the `Idempotency-Key` header. If the request is repeated (double click, a retry after a dropped connection), the server finds the key already stored and returns the first result. The key is stored on the document itself with a unique constraint, so even two simultaneous duplicates cannot both succeed.

---

## 7. Data model

> **What this is:** the ER (entity-relationship) diagram and table list. It turns the domain model into tables. Compared with the first draft, this version is checked against the approved requirements.

```mermaid
erDiagram
    users ||--o| employees : "logs in as"
    categories ||--o{ products : groups
    products ||--o{ inventory_balances : has
    employees ||--o{ inventory_balances : holds
    employees ||--o{ stock_allocations : receives
    stock_allocations ||--|{ stock_allocation_items : contains
    products ||--o{ stock_allocation_items : "listed in"
    employees ||--o{ stock_returns : "returns"
    stock_returns ||--|{ stock_return_items : contains
    products ||--o{ stock_return_items : "listed in"
    products ||--o{ stock_movements : "moved by"
    employees ||--o{ stock_movements : involves
    users ||--o{ stock_movements : records
    stock_allocations ||--o{ stock_movements : causes
    stock_returns ||--o{ stock_movements : causes
```

### 7.1 Tables

| Table | Holds | Key columns |
|---|---|---|
| `users` | Logins | login (unique, any case), password hash, role, active, must-change-password, token version, **failed attempts, locked until** |
| `employees` | Staff records | code EMP-0001, name, phone (unique), email (unique), address, joined on, status, user (optional) |
| `categories` | Product groups | name (unique), active |
| `products` | Catalogue | name (unique), category, price, low-stock level, status |
| `inventory_balances` | Current quantity per product per place | product, place (SHOP or EMPLOYEE), employee, quantity |
| `stock_allocations` | Allocation headers | number ALC-…, employee, date, status, notes, idempotency key, created by; cancelled by, at, reason |
| `stock_allocation_items` | Allocation lines | allocation, product, quantity |
| `stock_returns` | Return headers | number RET-…, employee, date, notes, idempotency key, created by |
| `stock_return_items` | Return lines | return, product, held, unsold, sold, unit price |
| `stock_movements` | Permanent history | product, quantity, type, from, to, employee, allocation or return or batch, note, created by, created at |
| `document_counters` | Next readable number per series | series, last value |

### 7.2 Constraints that make bad data impossible

Balances ≥ 0 · an employee named exactly when the place is EMPLOYEE · one balance per product per place · movement quantity > 0 · from ≠ to · movement employee consistent with its places · movement has at most one source document · allocation line quantity > 0 · return line: held > 0, all ≥ 0, unsold + sold = held · prices ≥ 0 · low-stock level ≥ 0 · stock history cannot be updated or deleted (trigger).

### 7.3 Review of the existing schema against this design

> **What this is:** we already wrote a first schema (Phase 3). A professional checks existing work against the approved requirements before building on it.

| Finding | Action in Stage 5 |
|---|---|
| **Gap:** login lockout (NFR-03) needs somewhere to store failed attempts | Add `failed_login_count` and `locked_until` to `users` |
| **Duplicate fact:** `users.is_active` and `employees.status` could disagree | Keep both columns, but define login-ability as computed from both (section 5.6); employee deactivation updates status and token version in one transaction |
| `STOCK_ADJUSTMENT` doubles as the type for allocation cancellation | Accept for v1: it references the allocation and carries the reason, so history is clear. Revisit if reports need to separate them |
| `EMPLOYEE_SALE` movement exists although "sold" is a calculation | Keep: it is what takes sold units out of the employee's balance and keeps the invariant true |
| Everything else (tables, indexes, constraints, trigger, return lines) | Matches the requirements; no change |
| Not in the schema, intentionally | No `DAMAGED`, brands, SKUs, pending returns (removed by the owner) |

### 7.4 Indexes (for the queries the screens run)

Products by category and status; balances by employee; allocations and returns by (employee, date) and by date; movements by (product, time), (employee, time), time, (type, time) and by document. Name search uses the unique name index plus a case-insensitive `ILIKE`; at 2,000 products this is instant (NFR-11), and a text index can be added later if needed.

---

## 8. API design

> **What this is:** the interface between the apps and the server: URLs, methods, who may call them, and what they return. Designing it now lets the web and mobile developers work from the same contract. A Postman collection will be the executable version.

### 8.1 Conventions

| Topic | Decision |
|---|---|
| Style | **REST** over HTTPS, JSON bodies. URLs are nouns (`/products`); the method is the verb |
| Methods | `GET` read · `POST` create or perform an action · `PATCH` partial change · `DELETE` remove |
| Base path | `/api` (versioning, e.g. `/api/v1`, decided in Stage 3) |
| Authentication | `Authorization: Bearer <token>` on everything except login and health (mechanism confirmed in Stage 3) |
| Success codes | `200` OK · `201` created |
| Error codes | `400` invalid input · `401` not logged in · `403` not allowed · `404` not found · `409` conflict with current data · `422` business rule refused · `429` too many attempts |
| Error body | `{ "error": { "code", "message", "details?", "requestId" } }` (already implemented) |
| Lists | `?page=1&pageSize=25&sort=name&order=asc` → `{ "items": […], "page", "pageSize", "total" }`. Maximum page size 100 (NFR-13) |
| Dates | Dates `YYYY-MM-DD`; times ISO 8601 in UTC. The apps display DD-MM-YYYY in IST |
| Money | A string with 2 decimals, `"14999.00"`, never a number, so no rounding error travels through JSON |
| IDs | Opaque UUIDs in URLs; readable numbers (EMP-0001, ALC-000001) shown to people |
| Safe retries | `POST` that creates a stock document needs an `Idempotency-Key` header |

### 8.2 Endpoints

Roles: **A** = admin, **E** = employee (own data only), **P** = public.

**Auth**

| Method and path | Who | Purpose | Story |
|---|---|---|---|
| `POST /auth/login` | P | Log in, get a token | US-01, 02 |
| `GET /auth/me` | A, E | Who am I, and must I change my password | US-02 |
| `POST /auth/change-password` | A, E | Change own password | US-03 |

Logging out (US-04) is done by the app discarding the token; whether the server also needs an endpoint is decided in Stage 3.

**Categories and products**

| Method and path | Who | Purpose | Story |
|---|---|---|---|
| `GET /categories` | A, E | List (`?status=`) | US-05 |
| `POST /categories` | A | Create | US-05 |
| `PATCH /categories/{id}` | A | Rename, activate, deactivate | US-05 |
| `GET /products` | A, E | List with stock; `q`, `categoryId`, `status`, `lowStock=true`, paging | US-09 |
| `POST /products` | A | Create | US-06 |
| `GET /products/{id}` | A | One product with shop stock, stock with employees | US-09 |
| `PATCH /products/{id}` | A | Edit, activate, deactivate | US-07, 08 |
| `DELETE /products/{id}` | A | Delete if it never had a movement | US-08 |

Employees may list products to see names and prices (Q4), without other employees' holdings.

**Employees**

| Method and path | Who | Purpose | Story |
|---|---|---|---|
| `GET /employees` | A | List; `q`, `status`, paging | US-10 |
| `POST /employees` | A | Create | US-10 |
| `GET /employees/{id}` | A | Profile with totals held | US-14 |
| `PATCH /employees/{id}` | A | Edit, activate, deactivate | US-10, 11 |
| `POST /employees/{id}/login` | A | Create login with temporary password | US-12 |
| `POST /employees/{id}/reset-password` | A | Set a new temporary password | US-13 |
| `GET /employees/{id}/stock` | A | Products and quantities held now | US-14, 22 |
| `GET /employees/{id}/allocations` | A | Allocation history | US-14 |
| `GET /employees/{id}/returns` | A | Return history | US-14 |
| `GET /me/stock`, `/me/allocations`, `/me/returns` | E | The same, **for the logged-in employee only**; the identity comes from the token | US-25 |
| `GET /me/profile` | E | Own profile | US-25 |
| `POST /me/sales` | E | Record a sale with its payment method (needs Idempotency-Key) | US-26 |
| `POST /me/sales/{id}/cancel` | E | Cancel an own, open sale with a reason | US-27 |
| `GET /me/sales`, `/me/sales/summary` | E | Own sales and totals | US-28 |

**Shop stock**

| Method and path | Who | Purpose | Story |
|---|---|---|---|
| `POST /inventory/opening-stock` | A | Lines of {product, quantity} (needs Idempotency-Key) | US-15 |
| `POST /inventory/receipts` | A | Lines + optional note (needs Idempotency-Key) | US-16 |
| `POST /inventory/adjustments` | A | Lines with direction + required reason (needs Idempotency-Key) | US-17 |
| `GET /inventory/movements` | A | History; `productId`, `employeeId`, `type`, `from`, `to`, paging | US-18 |

**Daily cycle**

| Method and path | Who | Purpose | Story |
|---|---|---|---|
| `POST /allocations` | A | Allocate (needs Idempotency-Key) | US-19 |
| `GET /allocations` | A | List; `employeeId`, `from`, `to`, paging | US-21 |
| `GET /allocations/{id}` | A | One allocation with lines | US-21 |
| `POST /allocations/{id}/cancel` | A | Cancel with reason | US-20 |
| `POST /returns` | A | Record daily return (needs Idempotency-Key) | US-22 |
| `GET /returns` | A | List; `employeeId`, `from`, `to`, paging | US-23 |
| `GET /returns/{id}` | A | One return with lines and sold value | US-23 |

**Dashboard and health**

| Method and path | Who | Purpose | Story |
|---|---|---|---|
| `GET /sales`, `/sales/summary` | A | Sales and money received; `employeeId`, `from`, `to`, `paymentMethod` | US-28 |
| `GET /dashboard` | A | The figures of US-24 | US-24 |
| `GET /health` | P | Server and database status | NFR-19 |

Actions that are not simple field changes (`cancel`, `reset-password`) are `POST …/verb`, a common and honest convention: they are operations, not edits.

### 8.3 Examples

**Allocate**
```http
POST /api/allocations
Authorization: Bearer …
Idempotency-Key: 5b1c9a4e-0f3c-4a77-9c1e-2d8f6a1b7e10

{
  "employeeId": "0193…",
  "notes": "Morning run, north area",
  "items": [
    { "productId": "0193…a1", "quantity": 30 },
    { "productId": "0193…b2", "quantity": 20 },
    { "productId": "0193…c3", "quantity": 5 }
  ]
}
```
`201`
```json
{
  "id": "0193…",
  "number": "ALC-000001",
  "employee": { "id": "0193…", "code": "EMP-0001", "fullName": "Ravi Kumar" },
  "allocationDate": "2026-12-22",
  "status": "COMPLETED",
  "items": [
    { "productId": "0193…a1", "name": "Phone X", "quantity": 30 }
  ]
}
```

**Refused: not enough stock** `422`
```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Not enough stock in the shop for 1 product",
    "details": [
      { "productId": "0193…c3", "name": "Samsung AC", "requested": 30, "available": 25 }
    ],
    "requestId": "6f0c…"
  }
}
```

**Record a return**
```http
POST /api/returns
Idempotency-Key: 8e2d…

{
  "employeeId": "0193…",
  "notes": "",
  "items": [
    { "productId": "0193…a1", "heldSeen": 30, "unsold": 8 },
    { "productId": "0193…b2", "heldSeen": 20, "unsold": 5 }
  ]
}
```
`201`: items now include `held`, `unsold`, `sold` (22, 15), `unitPrice`, and the response includes `totalSoldUnits` and `totalSoldValue`.

### 8.4 Error code catalogue

| Code | Status | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 400 | A field is missing or wrong; `details` lists them |
| `UNAUTHORIZED` | 401 | No valid token |
| `INVALID_CREDENTIALS` | 401 | Login or password incorrect (also for inactive accounts) |
| `FORBIDDEN` | 403 | Logged in, but not allowed |
| `PASSWORD_CHANGE_REQUIRED` | 403 | Must change password first |
| `NOT_FOUND` | 404 | No such record (also when an employee asks for another's) |
| `DUPLICATE` | 409 | Name, phone, login or email already used |
| `HELD_STOCK_CHANGED` | 409 | Employee's holdings changed since the screen loaded |
| `IN_USE` | 409 | Record is linked to other records and cannot be removed |
| `INSUFFICIENT_STOCK` | 422 | Shop does not have enough |
| `PRODUCT_INACTIVE`, `EMPLOYEE_INACTIVE` | 422 | Inactive record chosen |
| `PREVIOUS_DAY_STOCK_UNRETURNED` | 422 | BR-09 |
| `NOTHING_TO_RETURN` | 422 | Employee holds nothing |
| `EMPLOYEE_HOLDS_STOCK` | 422 | Cannot deactivate |
| `PRODUCT_HAS_STOCK` | 422 | Cannot deactivate |
| `ALLOCATION_NOT_CANCELLABLE` | 422 | US-20 conditions not met |
| `OPENING_STOCK_NOT_ALLOWED` | 422 | Product already has history |
| `NEGATIVE_STOCK` | 422 | Adjustment would go below zero |
| `TOO_MANY_ATTEMPTS` | 429 | Login locked for 15 minutes |

Employee requests for another employee's data return `404`, not `403`: telling someone "that exists but you can't see it" leaks information.

---

## 9. Screens

> **What this is:** the pages and the main layouts, as simple sketches (wireframes). Wireframes decide *what is on the page and where*, not colours or fonts; visual styling is part of building the interface in a later stage. Sketching first is cheap: moving a box in a sketch takes seconds.

### 9.1 Navigation map

```
Admin (sidebar)                               Employee (bottom tabs, phone)
├─ Dashboard                                  ├─ Home: stock I hold
├─ Products          ├─ Add / Edit            ├─ Allocations
├─ Categories                                 ├─ Returns
├─ Employees         ├─ Profile → login       └─ Profile, change password
├─ Allocate stock    ├─ Allocation list → detail
├─ Daily returns     ├─ Record return → Return list → detail
├─ Stock             ├─ Opening stock, Receive, Adjust
├─ Stock history
└─ Settings (change password)
```

### 9.2 Admin dashboard (US-24)

```
┌──────────┬───────────────────────────────────────────────────────────┐
│ Shop     │  Dashboard                                  Mon 22-12-2026 │
│ ──────── │  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐      │
│ Dashboard│  │ Products │ │ In shop  │ │ Employees│ │ With     │      │
│ Products │  │   142    │ │  1,380   │ │    4     │ │ staff 96 │      │
│ Categorie│  └──────────┘ └──────────┘ └──────────┘ └──────────┘      │
│ Employees│  ┌─ Not yet returned ─────────┐ ┌─ Low stock ────────────┐│
│ Allocate │  │ Ravi Kumar   EMP-0001  42  │ │ Samsung AC        3 / 5 ││
│ Returns  │  │ Anil Das     EMP-0003  18  │ │ Phone Y           2 / 10││
│ Stock    │  │            [Record return] │ │            See all (7)  ││
│ History  │  └────────────────────────────┘ └─────────────────────────┘│
│ Settings │  ┌─ Recent movements ────────────────────────────────────┐ │
│          │  │ 09:12 Phone X   30   Shop → Ravi    ALC-000014        │ │
│          │  └───────────────────────────────────────────────────────┘ │
└──────────┴───────────────────────────────────────────────────────────┘
```

### 9.3 Allocate stock (US-19)

```
Allocate stock
Employee [ Ravi Kumar (EMP-0001)           ▾ ]     Date: 22-12-2026
          ⚠ none, or "Ravi still holds stock from 21-12. Record return first."

 Product                    In shop   Quantity
 [ Search product…       ▾ ]   100     [  30 ]   [×]
 [ Phone Y               ▾ ]    80     [  20 ]   [×]
 [ Samsung AC            ▾ ]    25     [  30 ]   [×]  ← "Only 25 in the shop"
 [+ Add product]
 Notes [______________________________]

 Total: 3 products, 80 units                     [Cancel]  [Review ▸]
```
*Review* opens a confirmation dialog with the summary and the **Allocate** button, which disables itself while saving (NFR-15, 17).

### 9.4 Record a daily return (US-22)

```
Record return: Ravi Kumar (EMP-0001)             Allocated since 21-12-2026

 Product        Held    Unsold      Sold      Price      Value sold
 Phone X         30    [   8 ]       22     14,999.00   3,29,978.00
 Phone Y         20    [   5 ]       15     12,499.00   1,87,485.00
 Samsung AC       5    [   5 ]        0     38,000.00           0.00
 ─────────────────────────────────────────────────────────────────
 Total           55       18         37                 5,17,463.00

 Notes [____________________]                    [Cancel]  [Review ▸]
```
Sold and value update as the admin types. Unsold cannot exceed held (input limited, error shown). All held products are listed; none can be skipped.

### 9.5 Product list (US-09)

```
Products                                              [+ Add product]
[ Search name… ]  Category [All ▾]  Status [Active ▾]  [☐ Low stock only]

 Name           Category        Price     In shop   With staff   
 Phone X        Smartphones   14,999.00      70          30
 Samsung AC     Air Cond.     38,000.00       3 ⚠        20      [Edit] [⋯]
 ◂ 1 2 3 ▸                                       25 per page
```

### 9.6 Employee home, on a phone (US-25)

```
┌────────────────────────┐
│ Hello Ravi        ⋮    │
│ Stock I hold           │
│ ┌────────────────────┐ │
│ │ Phone X       30   │ │
│ │ Phone Y       20   │ │
│ │ Samsung AC     5   │ │
│ │ 3 products, 55 units│ │
│ └────────────────────┘ │
│ Allocated today 22-12  │
│                        │
│ [Home][Allocated][Returns][Me] │
└────────────────────────┘
```
Read-only: no buttons that change anything. A banner appears first if the password must be changed.

### 9.7 Other screens (patterns reused)

Login · Change password · Category list with inline add · Product form · Employee list and form · Employee profile with three tabs (Stock held, Allocations, Returns) and "Create login" / "Reset password" actions · Allocation list and detail · Return list and detail · Opening stock / Receive / Adjust (same table-of-lines pattern as 9.3) · Stock history with filters.

**Screen patterns every list follows:** search and filters at the top, a table, pagination at the bottom, an empty state ("No products yet. Add your first product"), a loading skeleton, and clear error messages (NFR-16).

---

## 10. Traceability matrix

> **What this is:** the proof that every requirement is covered by the design, and the map later stages use to show every requirement was built and tested.

| Story | Screen | Endpoints | Tables |
|---|---|---|---|
| US-01, 02 | Login | `POST /auth/login`, `GET /auth/me` | users, employees |
| US-03 | Change password | `POST /auth/change-password` | users |
| US-04 | Menu → Log out | (client) | n/a |
| US-05 | Categories | `/categories` | categories |
| US-06, 07, 08 | Product form, list | `/products` | products, inventory_balances |
| US-09 | Product list | `GET /products` | products, inventory_balances |
| US-10, 11 | Employee list, form | `/employees` | employees |
| US-12, 13 | Employee profile | `/employees/{id}/login`, `/reset-password` | users |
| US-14 | Employee profile | `/employees/{id}/stock` `/allocations` `/returns` | balances, allocations, returns |
| US-15, 16, 17 | Opening stock, Receive, Adjust | `/inventory/…` | balances, movements |
| US-18 | Stock history | `GET /inventory/movements` | movements |
| US-19 | Allocate stock | `POST /allocations` | allocations, items, balances, movements |
| US-20 | Allocation detail | `POST /allocations/{id}/cancel` | same |
| US-21 | Allocation list, detail | `GET /allocations` | allocations |
| US-22 | Record return | `GET /employees/{id}/stock`, `POST /returns` | returns, items, balances, movements |
| US-23 | Return list, detail | `GET /returns` | returns |
| US-24 | Dashboard | `GET /dashboard` | all, read-only |
| US-25 | Employee home | `/me/…` | balances, allocations, returns |
| US-26, US-27 | Record and cancel a sale | `/me/sales` | sales, balances |
| US-28 | Amount received | `/sales`, `/sales/summary`, `/dashboard` | sales, returns |

Business rules: BR-01…03 → section 6 and constraints 7.2 · BR-04…08 → services of products, employees, inventory · BR-09 → section 4 and 5.2 · BR-10…14 → 5.3, 6 · BR-15 → 8.2 `/me`, 8.4 · BR-16 → 7.2. Every NFR maps to section 6 (integrity), section 5.1 (security), or later stages (deployment, backups: Stage 15–16).

**Coverage check:** all 25 stories have a screen, endpoints and tables. No endpoint or table exists without a story, which confirms nothing was designed that nobody asked for.

---

## 11. Design decisions and risks

| # | Decision | Alternatives considered | Why |
|---|---|---|---|
| D1 | Store balances **and** movements | Compute balances from movements each time | Reads are instant; movements remain the proof; a test checks they agree |
| D2 | Sold is calculated, but also recorded as a movement | Not recording it | The movement keeps the "balance = movements" invariant true |
| D3 | One return per employee covering everything | Return line by line, over several visits | Matches the owner's daily routine; keeps "employee holds zero afterwards" simple |
| D4 | No back-dating | Admin chooses the date | Simpler and safer; revisit if the owner needs it |
| D5 | `404` for another employee's records | `403` | Does not reveal what exists |
| D6 | Money as strings in JSON | Numbers | Avoids rounding errors in transit |

| Risk | Mitigation |
|---|---|
| Admin forgets yesterday's return, blocking today's allocation | Dashboard lists it prominently with a "Record return" button |
| Two admins editing together | Row-level atomic updates; `HELD_STOCK_CHANGED` check on returns |
| Wrong data typed on opening stock | Adjustment with a reason fixes it, and history shows it |

## 12. Decisions on open design questions

All proposed defaults were **accepted on 2026-12-21**, so they are now part of the design.

| ID | Question | Decision |
|---|---|---|
| DQ1 | No back-dating of allocations and returns? | **Accepted:** always dated today |
| DQ2 | Can the admin override the stale-stock rule? | **No:** record the return first |
| DQ3 | Second-admin approval for decreasing adjustments? | **No:** a reason is enough |
| DQ4 | Note per product on a return? | **No:** one overall note |

## 13. Change log

| Date | Version | Change |
|---|---|---|
| 2026-12-21 | 1.0 | Approved. DQ1–DQ4 accepted as proposed |

## 14. What happens next

Stage 2 is complete. Next is **Stage 3: Architecture** ([stage-03-architecture.md](stage-03-architecture.md)): technology, layers, authentication mechanism, project structure and decision records.
