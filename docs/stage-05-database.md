# Stage 5: Database

| | |
|---|---|
| Inputs | [Stage 2 design](stage-02-design.md), [Stage 3 architecture](stage-03-architecture.md) (both approved) |
| Version | 1.0 draft |
| Date | 2026-12-22 |
| Status | **Awaiting review by the product owner (you)** |
| Reference | [database-schema.md](database-schema.md): every table, column, constraint and index, generated from the live database |

> **What is this stage?** Until now the database existed only on paper: a schema file and a migration that had never run. This stage makes it real: apply it to PostgreSQL, **prove** it behaves as designed, fix what the proof exposes, and document it.
>
> **The headline:** the first real run found a bug in the design's safety net (section 7). That is exactly why we test against the real thing.

---

## 1. What happened in this stage

| Step | Result |
|---|---|
| Applied the initial migration to PostgreSQL 17 | Worked first time, including the hand-written rules and the ledger trigger |
| Checked the schema file against the real database ("drift check") | **No difference.** The partial-index concern from Stage 3 is closed |
| Ran the full test suite for the first time | 38 passed, **2 failed**: found a real problem in the ledger trigger |
| Fixed it with a **new** migration (never by editing an applied one) | 40 of 40 |
| Added the login-lockout columns found in the Stage 2 design review | New migration, with a safety rule and tests |
| Wrote a **ledger audit** that proves the central invariant | Tested both ways: silent when right, loud when wrong |
| Loaded the starting data (7 categories), repeatably | Run twice, same result |
| Generated the complete schema reference from the live database | [database-schema.md](database-schema.md) |

**Tests: 48 of 48 pass** (8 files): 20 pipeline and configuration tests that need no database, 28 that run against PostgreSQL.

---

## 2. Which data model are we using?

> **Why this section:** "the database design" is really a stack of decisions. Naming them lets you recognise them in any other project.

### 2.1 The relational model, designed in three levels

| Level | What | Where we did it |
|---|---|---|
| **Conceptual** | The business things and their relationships (an ER diagram). No technology | Stage 2, section 2 and 7 |
| **Logical** | Tables, columns, keys, relationships, written in a tool's language | `prisma/schema.prisma` |
| **Physical** | What PostgreSQL actually holds: real types, indexes, constraints, triggers | The migrations, and [database-schema.md](database-schema.md) |

We use the **relational model**: data lives in **tables** (rows and columns); a row is identified by a **primary key**; tables are connected by **foreign keys** (a column that must match a row in another table); and changes happen in **transactions** that are all-or-nothing. PostgreSQL is a relational database, and SQL is its language. For money and stock, where every number must add up and be traceable, this is the standard professional choice.

### 2.2 Normalisation (third normal form)

Normalising means each fact is stored **once**, in the right place, so it cannot disagree with itself. The rule of thumb for third normal form (3NF): *every column depends on the key, the whole key, and nothing but the key.*

| Principle | Our example |
|---|---|
| **No repeating groups** (1NF) | An allocation's products are not columns `product1, product2…`. They are rows in `stock_allocation_items`, one per product |
| **A fact depends on the whole key** (2NF) | The product's price is in `products`, not copied into every allocation line |
| **No fact about something else** (3NF) | The category's name is in `categories`; a product stores only `category_id`. Rename a category once and every product follows |

### 2.3 Deliberate exceptions to normalisation

Professionals break the rule **on purpose, and write down why**:

| Where | Why it is repeated | How we keep it safe |
|---|---|---|
| `inventory_balances.quantity` | It is derivable from the movements, but adding up half a million movements for every screen would be slow | Changed only together with its movement; the **ledger audit** proves they agree |
| `stock_return_items.sold_quantity` | Equals held − unsold | A database `CHECK (unsold + sold = held)` makes disagreement impossible |
| `stock_return_items.unit_price` | A **snapshot**: the price on that day. If it pointed to the product's current price, changing a price would silently rewrite past sales (BR-12) | It is intentionally frozen |

### 2.4 Design patterns used

| Pattern | What it means | Where |
|---|---|---|
| **Ledger (journal)** | History is an append-only list of events; nothing is edited. The same idea as accounting books | `stock_movements`, protected by a trigger |
| **Balance as a projection** | A fast "current total" kept alongside the ledger and always provable from it | `inventory_balances` |
| **Double entry** | Every movement has a *from* and a *to*: units never appear or vanish, they move | `source_location`, `destination_location` |
| **Header and lines** | A document (header) owns its rows (lines) | `stock_allocations` + `_items`, `stock_returns` + `_items` |
| **Generalised "place"** | One balance table for "shop" and "each employee", so a new kind of place needs no new table | `location` + optional `employee_id` |
| **Surrogate keys + readable codes** | Meaningless, never-changing keys for the database; friendly numbers for people | UUID v7 `id`; `EMP-0001`, `ALC-000001` |
| **Status flags, not deletion** | Records go inactive and stay in history | `status`, `is_active` |
| **Fixed lists as enums** | Values that never change by user choice are database types | `Role`, `LocationType`, `MovementType`… |
| **No "polymorphic" references** | A movement can come from an allocation *or* a return. Instead of one vague "reference" column (no real foreign key), there are two real foreign keys plus a `CHECK` that at most one is set | `stock_movements` |

### 2.5 Keys, types and conventions

| Topic | Choice | Reason |
|---|---|---|
| Primary keys | **UUID v7** | Unique without coordination, and time-ordered, so indexes stay compact. Generated by Prisma, not by the database, so the column has no database default |
| Money | `numeric(12,2)` | Exact. Floating point cannot store 0.1 exactly |
| Text compared ignoring case | `citext` | `Samsung` and `SAMSUNG` are the same name (BR-16) |
| Times | `timestamptz(3)` | Stored in UTC, millisecond precision |
| Dates | `date` | Allocation and return dates are calendar days (IST) |
| Deletion | `ON DELETE RESTRICT` nearly everywhere | You cannot delete a product, employee or user that history refers to |

---

## 3. Entity-relationship diagram

> Rendering note: this uses Mermaid. It shows in GitHub and in VS Code with a Mermaid extension. The same diagram appeared in our chat.

```mermaid
erDiagram
    users ||--o| employees : "logs in as"
    categories ||--o{ products : groups
    products ||--o{ inventory_balances : has
    employees ||--o{ inventory_balances : holds
    employees ||--o{ stock_allocations : receives
    stock_allocations ||--|{ stock_allocation_items : contains
    products ||--o{ stock_allocation_items : "listed in"
    employees ||--o{ stock_returns : returns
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
        text password_hash
        Role role
        boolean is_active
        boolean must_change_password
        int token_version
        int failed_login_count
        timestamptz locked_until
    }
    employees {
        uuid id PK
        text code UK
        uuid user_id FK
        text full_name
        text phone UK
        citext email UK
        date joined_on
        EmployeeStatus status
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
        numeric price
        int low_stock_level
        ProductStatus status
    }
    inventory_balances {
        uuid id PK
        uuid product_id FK
        LocationType location
        uuid employee_id FK
        int quantity
    }
    stock_allocations {
        uuid id PK
        text number UK
        uuid employee_id FK
        date allocation_date
        AllocationStatus status
        text idempotency_key UK
        uuid created_by_id FK
    }
    stock_allocation_items {
        uuid id PK
        uuid allocation_id FK
        uuid product_id FK
        int quantity
    }
    stock_returns {
        uuid id PK
        text number UK
        uuid employee_id FK
        date return_date
        text idempotency_key UK
        uuid created_by_id FK
    }
    stock_return_items {
        uuid id PK
        uuid return_id FK
        uuid product_id FK
        int held_quantity
        int unsold_quantity
        int sold_quantity
        numeric unit_price
    }
    stock_movements {
        uuid id PK
        uuid product_id FK
        int quantity
        MovementType movement_type
        LocationType source_location
        LocationType destination_location
        uuid employee_id FK
        uuid allocation_id FK
        uuid return_id FK
        uuid batch_id
        uuid created_by_id FK
        timestamptz created_at
    }
```

`document_counters (series, last_value)` is a small standalone helper table that issues the readable numbers.

### Reading the relationship symbols

`||--o{` means "one … to zero-or-many". `categories ||--o{ products`: one category has many products; each product has exactly one category. `||--o|` is one-to-zero-or-one: an employee may or may not have a login.

---

## 4. The tables in one page

Full column-by-column detail, with every rule the database enforces, is in [database-schema.md](database-schema.md).

| Table | Purpose | Key rules enforced by the database |
|---|---|---|
| `users` | Logins, roles, lockout counters | Login unique (any case) · failed attempts ≥ 0 |
| `employees` | Staff records | Phone and email unique · optional link to a login |
| `categories` | Product groups | Name unique (any case) |
| `products` | Name, category, price, low-stock level | Name unique (any case) · price ≥ 0 · low-stock ≥ 0 |
| `inventory_balances` | Quantity per product per place | Quantity ≥ 0 · employee named exactly when the place is EMPLOYEE · one row per product and place |
| `stock_movements` | Permanent history | Quantity > 0 · from ≠ to · employee consistent · at most one source document · **cannot be updated or deleted** |
| `stock_allocations` + `_items` | Morning hand-over | Number and idempotency key unique · each product once per allocation · quantity > 0 |
| `stock_returns` + `_items` | Daily return | Number and key unique · each product once · **unsold + sold = held** |
| `document_counters` | Readable numbers | Value ≥ 0 |

---

## 5. Migrations

> **What is a migration?** A versioned script that changes the database structure. Instead of editing a live database by hand ("add a column here…"), every change is a file in Git, applied in order. Anyone can rebuild an identical database from the files, and the history of how the schema evolved is preserved.

### 5.1 Our three migrations

| Migration | What |
|---|---|
| `20261214000000_init` | Creates every table, type, index; adds the hand-written `CHECK` rules and the ledger trigger |
| `20261222000000_fix_ledger_trigger_errcode` | Fixes the trigger's error code (section 7) |
| `20261222000100_add_login_lockout` | Adds `failed_login_count`, `locked_until` and a non-negative rule |

Prisma records which migrations have run in a table called `_prisma_migrations`. A migration is applied **once**, in name order.

### 5.2 The workflow for any schema change

```
1. edit prisma/schema.prisma
2. generate the SQL          npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
3. create the migration folder  prisma/migrations/<timestamp>_<what>/migration.sql
   (add hand-written rules Prisma cannot express: CHECK constraints, triggers)
4. apply                      npm run db:migrate   (development)    or    prisma migrate deploy  (production)
5. drift check                 prisma migrate diff ... --exit-code   → "No difference detected"
6. tests, then regenerate the reference:  npm run db:doc
7. commit the schema, the migration and the regenerated document together
```

### 5.3 The rules

1. **Never edit a migration that has been applied** anywhere (even only on your computer, if it is committed). Other databases have already run the old version, and the two histories would silently diverge. **Fix forward** with a new migration. This stage did exactly that.
2. **One purpose per migration**, with a name that says what: `add_login_lockout`.
3. **Always commit the migration with the code that needs it.**
4. **Production runs `migrate deploy`** as a release step, never `migrate dev` (which can reset data).
5. **Back up before risky migrations** (section 9).
6. `migrate reset` **deletes all development data**. Fine on your computer, never anywhere else.

### 5.4 The drift check

"Drift" means the real database differs from what the migrations (and `schema.prisma`) say, usually because someone edited it by hand. We checked and got *No difference detected*, in both directions: the file matches the database.

---

## 6. Seed data

`prisma/seed.ts` loads the 7 starting categories (Smartphones, Air Conditioners, Televisions, Refrigerators, Washing Machines, Accessories, Other Electronics). It uses *upsert* (create if missing, otherwise leave alone), so it is **safe to run any number of times**. We ran it twice: 7 categories both times.

The first admin account will be added to the seed in Stage 6, once login exists.

```powershell
npm run db:seed
```

---

## 7. The bug the first real run found

> **Why this is the most important section.** Our tests were written against a design. Only running them against the real database proved the design worked, and it did not, in a small but revealing way.

**What the tests showed.** Two tests failed: "ledger rows cannot be edited" and "cannot be deleted". Looking closely: **the database did refuse the change** (the safety net worked), but the error that reached our code said *"Foreign key constraint violated"* with our message missing.

**The cause.** When writing the trigger I chose a specific database error code (`restrict_violation`) that sounds right for "you may not do this". Prisma interprets that code as a foreign-key error and throws away the original message.

**Why it matters.** (1) Anyone debugging would be told about a foreign key when the real problem is an attempt to alter history. (2) Our API's error handler maps foreign-key errors to "this record is in use", which would be a wrong answer to the user.

**The fix.** A new migration replaces the trigger function so it raises a plain error with our message ("stock_movements is append-only: UPDATE is not allowed"), which passes through unchanged.

**What to learn from it**
- Safety nets must be **tested by actually tripping them**, including that the *message* is useful.
- Don't edit applied migrations. We fixed forward, and the history now records both the mistake and the fix.
- This is the value of testing against the real database, not mocks (ADR-09).

---

## 8. Testing the database

48 tests, in 8 files. The ones about the database:

| File | What it proves |
|---|---|
| `database-rules.test.ts` | Negative stock refused · one shop row per product · one row per employee and product · employee required exactly for employee stock · no balance for "outside" · return lines must add up · movement rules · **ledger cannot be edited or deleted** · case-insensitive names · exact prices · deleting a product with history refused |
| `database-users.test.ts` | Lockout columns default correctly · count cannot be negative · logins are case-insensitive |
| `ledger-audit.test.ts` | The audit (below) |

### The ledger audit

The central idea of the design (Stage 2, section 2.1) is: **a balance always equals its movements added up.** `auditLedger()` checks that for every product and place by asking PostgreSQL to add up the movements and compare. It returns the mismatches; an empty list means the books are right.

We test the audit itself, in three situations:
1. **Silent when correct:** the worked example (100 received, 30 allocated, 8 returned, 22 sold → shop 78, Ravi 0).
2. **Loud when a balance changed without a movement** (someone secretly sets shop to 75 when the books say 70): it reports expected 70, actual 75.
3. **Loud when a movement never updated its balance.**

*A check that can never fail is worthless, so we proved it can.* From now on, every test that changes stock ends with this audit.

---

## 9. Backups (preview of Stage 15)

Since the database now holds data, you can make a safety copy any time:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" -U em_app -h localhost -Fc -f "$env:USERPROFILE\Documents\electronics_dev.backup" electronics_dev
```
It asks for the `em_app` password. To restore into an empty database, use `pg_restore`. **A backup you have never restored is not a backup:** in Stage 15 we will practise a restore before going live (NFR-18). Production will run this automatically every day.

---

## 10. Run it yourself

```powershell
npm run db:migrate           # apply migrations to your development database
npm run db:seed              # load starting categories
npm test                     # 48 tests, using a separate electronics_dev_test database
npm run db:doc               # regenerate docs/database-schema.md from the live database
npm run db:studio            # browse the tables in your browser
```

To look at the tables yourself, open **Prisma Studio** (`npm run db:studio`), or in psql:

```sql
\dt
\d stock_movements
```
(`\dt` lists tables; `\d name` shows one table's columns, constraints and triggers.)

Try to break it, and watch the database refuse (in psql, connected to `electronics_dev` as `em_app`):

```sql
INSERT INTO categories (id, name, updated_at) VALUES (gen_random_uuid(), 'smartphones', now());
```
It fails: the name `Smartphones` already exists, and `citext` ignores case.

---

## 11. Definition of Done for this stage

- [x] Schema applied to PostgreSQL; no drift
- [x] All business rules that can live in the database do, and each is tested
- [x] Both migrations of this stage applied; the history is honest (the fix is a new migration)
- [x] Seed data repeatable
- [x] Ledger invariant checkable by `auditLedger()`, and the audit itself tested
- [x] Schema reference generated from the live database
- [x] 48 of 48 tests pass; format, lint and types pass
- [x] Committed

## 12. What happens next

You review this stage. On approval, **Stage 6: Build, authentication**, our first full vertical slice: argon2id password hashing, login with lockout, tokens, the `authenticate` and `requireRole` middleware, change password, the first admin account in the seed, tests named after US-01…US-04, and Postman requests. We start with the acceptance criteria and write the tests first.
