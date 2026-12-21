# Phase 1–2: Analysis and Design

Status: **revised and approved 2026-12-14**.

## Changes in this revision

| Before | Now |
|---|---|
| Employees submitted return requests; the admin approved them | The admin records everything. Employees never request or submit anything |
| Pending returns held stock until approval | No pending state: a recorded return updates stock immediately |
| Separate "return" and "settlement" (sold) documents | One **daily return**: for each product the admin enters the unsold quantity; the rest counts as sold |
| Damaged and missing stock tracked separately | Removed: stock is either unsold (back to the shop) or sold |
| Unreturned stock carried forward across days | The employee returns everything the next day, then takes fresh stock |
| Products had brand, model, SKU, description, two prices, tracking type | Products have **name, category, price, low-stock level** (quantity comes from stock) |
| Brands table | Removed |
| Employees could submit returns | Employees have a **view-only** login: their profile, stock and history |

## 1. What the system does

The system answers one question at any moment: **where is every unit of stock, and how did it get there?**

A unit is always in exactly one place:

| Place | Meaning |
|---|---|
| Shop | Available to allocate |
| Employee | Taken by a named employee and not yet returned |
| Outside | Not ours: before we received it, or after it was sold or lost |

Every change of place is one row in an append-only ledger. Balances are a running total of that ledger, stored for speed and updated in the same database transaction.

## 2. The daily cycle

```
Day 1 morning   Admin allocates stock to Ravi          Shop → Ravi
Day 1           Ravi sells
Day 2 morning   Ravi brings back what he didn't sell.
                Admin records the daily return:
                  unsold           → Shop
                  sold = the rest  → Outside
                Ravi now holds nothing.
Day 2 morning   Admin allocates fresh stock             Shop → Ravi
```

### Worked example

Ravi is allocated Phone X ×30, Phone Y ×20 and Samsung AC ×5 on day 1. On day 2 he brings back 8 Phone X, 5 Phone Y and all 5 ACs.

| Product | Held | Unsold | **Sold** (computed) |
|---|---:|---:|---:|
| Phone X | 30 | 8 | **22** |
| Phone Y | 20 | 5 | **15** |
| Samsung AC | 5 | 5 | **0** |

| Stock | Before allocation | After allocation | After daily return |
|---|---:|---:|---:|
| Phone X in shop | 100 | 70 | 78 |
| Phone X with Ravi | 0 | 30 | 0 |

## 3. Business rules

### Stock
1. Quantities are whole numbers. A balance can never be negative (enforced by the database, not only by code).
2. A balance changes only together with a ledger row, in one transaction.
3. Ledger rows are never edited or deleted. A mistake is fixed by a new, opposite row (a stock adjustment).
4. A product's "quantity" is its shop balance. It is not stored a second time on the product.
5. A product is low stock when `shop quantity <= low-stock level`.

### Products and employees
6. A product has a name (unique, ignoring case), a category, a price and a low-stock level.
7. A product with any stock history cannot be deleted, only deactivated. A product with stock in the shop or with an employee cannot be deactivated.
8. Inactive products cannot be received or allocated.
9. An employee holding stock cannot be deactivated. Deactivating an employee blocks their login immediately.

### Allocation
10. Only the admin allocates. One allocation can hold many products, each listed once.
11. If any line exceeds shop stock, the whole allocation fails. Nothing is partly saved.
12. A repeated submit (double click, network retry) creates only one allocation.
13. **New day, clean start:** if the employee still holds stock allocated on an earlier day, a new allocation is refused until the admin records their daily return. Extra allocations on the same day are allowed.
14. The admin can cancel an allocation made by mistake while the employee still holds all of it (before any return).

### Daily return
15. Only the admin records returns. It takes effect immediately.
16. A daily return covers **everything** the employee holds. For each product the admin enters the unsold quantity (0 up to what was held); the system computes `sold = held − unsold`.
17. Each return line stores the product's price at that moment, so a later price change does not alter the value of past sales.
18. A recorded return cannot be edited. Mistakes are corrected with a stock adjustment, with a reason.

### Access
19. Employees can log in to view their own profile, current stock, allocation history and return history. They cannot change anything.
20. The server takes the employee's identity from the login token, never from the request.

## 4. Other defaults (change any of them)

| Topic | Default |
|---|---|
| Goods arriving | "Receive stock" screen: products, quantities, note |
| Starting stock at go-live | "Opening stock", once per product |
| Count mismatch, or a unit written off in the shop | Admin stock adjustment, reason required |
| First admin account | Created by a seed script; no public sign-up |
| Forgotten password | Admin sets a temporary one; the user must change it at next login |
| Document numbers | `EMP-0001`, `ALC-000001`, `RET-000001` |
| Time | Stored in UTC, shown in the shop's local time |

Left out of version 1: sales invoices, customers, payments, suppliers, transfers between employees, multiple shops, serial/IMEI tracking.

## 5. Workflow details

### Allocation
```
Admin picks employee, adds lines, confirms
  → API checks: admin role, employee active, products active, no repeated lines,
                employee has no stock left from an earlier day
  → BEGIN
      for each line (in product-id order, to avoid deadlocks):
        UPDATE shop balance SET quantity = quantity - n
          WHERE product = p AND quantity >= n     -- 0 rows → ROLLBACK
        add n to employee balance
        insert ledger row: EMPLOYEE_ALLOCATION, SHOP → EMPLOYEE
      insert allocation and items
    COMMIT
```
The condition inside the `UPDATE` stops two admins from allocating the same last units.

### Daily return
```
Admin opens "Record return" for an employee
  → screen lists every product the employee holds, with the quantity
  → admin enters the unsold quantity; sold is shown as it is computed
  → BEGIN
      lock the employee's balance rows (SELECT ... FOR UPDATE)
      check the held quantities still match what the admin saw
      for each product:
        employee balance → 0
        unsold    → shop        ledger: EMPLOYEE_RETURN, EMPLOYEE → SHOP
        sold      → outside     ledger: EMPLOYEE_SALE,   EMPLOYEE → EXTERNAL
      insert return and items (with price snapshot)
    COMMIT
```
The held-quantity check stops a return being recorded against stale numbers, for example if an extra allocation happened while the screen was open.

### Reconciliation
For each employee and product, at any time:

`held = allocated − cancelled − unsold returned − sold`

and right after a daily return, `held = 0`.

## 6. Database design

### Choices
- **UUID primary keys** (time-ordered v7), plus readable numbers for people (`EMP-`, `ALC-`, `RET-`).
- **`users` and `employees` are separate.** `users` is for logging in; `employees` is the business record. An admin needs no employee row.
- **One balance table** keyed by product, location and employee.
- **Ledger quantity is always positive**; source and destination give the direction.
- **Money is `Decimal(12,2)`**, never floating point.
- **Case-insensitive text** (`citext`) for logins, emails and names, so `iPhone 15` and `IPHONE 15` cannot both exist.

### ER diagram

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

    users {
        uuid id PK
        citext login UK
        string password_hash
        enum role "ADMIN, EMPLOYEE"
        boolean is_active
        boolean must_change_password
        int token_version
    }
    employees {
        uuid id PK
        string code UK "EMP-0001"
        uuid user_id FK,UK "null until login created"
        string full_name
        string phone UK
        citext email UK
        string address
        date joined_on
        enum status
    }
    categories {
        uuid id PK
        citext name UK
        boolean is_active
    }
    products {
        uuid id PK
        citext name UK
        uuid category_id FK
        decimal price
        int low_stock_level
        enum status
        datetime created_at
    }
    inventory_balances {
        uuid id PK
        uuid product_id FK
        enum location "SHOP, EMPLOYEE"
        uuid employee_id FK "only for EMPLOYEE"
        int quantity
    }
    stock_allocations {
        uuid id PK
        string number UK "ALC-000001"
        uuid employee_id FK
        date allocation_date
        string notes
        enum status "COMPLETED, CANCELLED"
        string idempotency_key UK
        uuid created_by FK
    }
    stock_allocation_items {
        uuid id PK
        uuid allocation_id FK
        uuid product_id FK
        int quantity
    }
    stock_returns {
        uuid id PK
        string number UK "RET-000001"
        uuid employee_id FK
        date return_date
        string notes
        string idempotency_key UK
        uuid created_by FK
    }
    stock_return_items {
        uuid id PK
        uuid return_id FK
        uuid product_id FK
        int held_quantity
        int unsold_quantity
        int sold_quantity
        decimal unit_price "price at that moment"
    }
    stock_movements {
        uuid id PK
        uuid product_id FK
        int quantity
        enum movement_type
        enum source_location
        enum destination_location
        uuid employee_id FK "optional"
        uuid allocation_id FK "optional"
        uuid return_id FK "optional"
        uuid batch_id "groups manual entries"
        uuid created_by FK
        datetime created_at
        string notes
    }
```

Plus a small `document_counters` table that hands out the readable numbers safely when two people save at once.

### Movement types

| Type | From → To |
|---|---|
| `OPENING_STOCK` | Outside → Shop |
| `STOCK_RECEIVED` | Outside → Shop |
| `EMPLOYEE_ALLOCATION` | Shop → Employee |
| `EMPLOYEE_RETURN` | Employee → Shop |
| `EMPLOYEE_SALE` | Employee → Outside |
| `STOCK_ADJUSTMENT` | Shop ↔ Outside or Employee → Shop: count corrections, write-offs, cancelled allocations |

### Constraints the database enforces
- Balances: `quantity >= 0`; an employee is named exactly when the location is `EMPLOYEE`; no balance for `EXTERNAL`.
- One balance per `(product, location)` without an employee, and one per `(product, employee)`.
- Ledger: `quantity > 0`; source ≠ destination; an employee whenever one side is `EMPLOYEE`; rows can never be updated or deleted (trigger).
- Return lines: every quantity `>= 0`, `held > 0`, and `unsold + sold = held`.
- Products: `price >= 0`, `low_stock_level >= 0`.
- Unique `(allocation_id, product_id)` and `(return_id, product_id)`.

## 7. Screens

**Admin sidebar:** Dashboard, Products, Categories, Employees, Allocate Stock, Daily Returns, Stock History, Settings.

**Dashboard:** total products, shop stock, employees, stock currently with employees, employees who haven't returned yet, low-stock products, recent movements.

**Employee (view-only, mobile-friendly):** profile, stock I hold, my allocations, my returns.

## 8. Project structure

```
C:\dev\Analytix\
  apps/
    backend/
      prisma/            schema, migrations, seed
      src/
        config/          environment, logger, database client
        middleware/      auth, roles, validation, errors
        modules/
          auth/  categories/  products/  employees/
          inventory/     balances and the one ledger service
          allocations/  returns/  dashboard/
        app.ts  server.ts
      tests/
    admin-web/           admin screens + view-only employee screens (Phase 10)
    employee-mobile/     Expo, view-only (Phase 12)
  packages/
    shared/              enums and API types
  docs/
```

Only the `inventory` service writes balances and ledger rows; allocations and returns go through it.

## 9. Updated phase plan

| Phase | Work |
|---|---|
| 3 | Monorepo, PostgreSQL, Prisma, backend skeleton |
| 4 | Login and roles (admin; view-only employee) |
| 5 | Categories and products |
| 6 | Employees and their login accounts |
| 7 | Inventory: opening stock, receiving, adjustments, ledger |
| 8 | Allocation |
| 9 | Daily return |
| 10 | Admin web app and employee view-only pages |
| 11 | End-to-end testing of the daily cycle |
| 12 | Expo employee app (view-only) |
