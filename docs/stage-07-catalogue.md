# Stage 7: Catalogue (categories and products)

| | |
|---|---|
| Inputs | Stage 1 (US-05…09, BR-05, 06, 12, 15, 16), Stage 2 section 8, Stage 6 guards |
| Version | **1.0, approved** |
| Date | 2026-12-22 |
| Status | **Approved by the product owner** |

> **What is this stage?** The first real admin feature: the list of things the shop sells. It uses everything built so far: the database rules (Stage 5) and the `authenticate()` / `requireRole()` guards (Stage 6), for the first time on real routes. It is also the **template** for every later feature (employees, stock, allocations): same layers, same shapes, same kind of tests.
>
> Built tests-first again: 53 acceptance tests written and watched failing (47 of them), then the code.

---

## 1. The endpoints

All under `/api/v1`. **A** = admin, **E** = employee.

| Method and path | Who | What | Story |
|---|---|---|---|
| `GET /categories` | A, E | List, with `?status=ACTIVE\|INACTIVE`; each shows its active-product count | US-05 |
| `POST /categories` | A | Create | US-05 |
| `PATCH /categories/{id}` | A | Rename, activate, deactivate | US-05 |
| `GET /products` | A, E | List. Admin: stock and flags. Employee: names and prices only | US-09 |
| `GET /products/{id}` | A | One product, with which employees hold it | US-09 |
| `POST /products` | A | Create (starts with 0 stock; add it with `POST /inventory/receipts`) | US-06 |
| `PATCH /products/{id}` | A | Edit, activate, deactivate | US-07, 08 |
| `DELETE /products/{id}` | A | Delete, only if it never had any history | US-08 |

**List query parameters** (`GET /products`): `q` (name search), `categoryId`, `status`, `lowStock=true`, `page` (default 1), `pageSize` (default 25, max 100), `sort` (`name`, `price`, `createdAt`), `order` (`asc`, `desc`).

**Response shapes**

```json
// GET /products  (admin)
{
  "items": [{
    "id": "…", "name": "Galaxy A15 128GB", "price": "14999.00",
    "lowStockLevel": 5, "status": "ACTIVE",
    "category": { "id": "…", "name": "Smartphones" },
    "shopStock": 12, "employeeStock": 8, "isLowStock": false
  }],
  "page": 1, "pageSize": 25, "total": 1
}

// GET /products  (employee): no stock, no inactive products
{ "items": [{ "id": "…", "name": "Galaxy A15 128GB", "price": "14999.00",
              "category": { "id": "…", "name": "Smartphones" } }], … }
```

---

## 2. The rules and where each one is enforced

| Rule | Screen | Service | Database |
|---|---|---|---|
| Names unique ignoring capitals (BR-16) | | friendly message | `citext` unique index, the real guarantee |
| Price ≥ 0, at most 2 decimals | | zod checks the text | `numeric(12,2)` and `CHECK price >= 0` |
| Low-stock level whole number ≥ 0 | | zod | `CHECK low_stock_level >= 0` |
| Category must exist and be active | | checked under a lock | foreign key |
| Category with active products cannot be deactivated | | counted under a lock | |
| Product with stock cannot be deactivated (BR-06) | | summed under a lock | |
| Product with history cannot be deleted | | counted | foreign keys (`RESTRICT`) |
| Employees see names and prices only (BR-15) | | different query result | |
| Low stock = shop stock **≤** level (BR-05) | | SQL | |

This is the "three levels" idea from Stage 2: friendly checks in the service, with the database as the final, unbypassable guarantee.

---

## 3. What is new, and worth understanding

### 3.1 Money as text

Prices travel as strings (`"14999.00"`). JSON numbers are floating-point, where `0.1 + 0.2 = 0.30000000000000004`. For money we never let a float enter the picture: the input is checked with a text pattern (`/^\d{1,10}(\.\d{1,2})?$/`), stored as an exact decimal, and returned as text. Tests refuse `"-1"`, `"10.999"`, `"abc"`, `""`, and `"1e3"`.

### 3.2 Pagination, search and sorting

A list can never return "everything": the page size is capped at 100 (NFR-13). The response always reports `total`, so the screen can draw page links. Two safety details:

- **Sort fields are a whitelist.** The sort column ends up in SQL, so it must never be free text (that would be SQL injection). zod accepts only `name`, `price`, `createdAt`; a test sends `sort=passwordHash` and gets a 400.
- **Searching treats `%` and `_` as plain characters.** In SQL `LIKE`, `%` means "anything". A product called "Cable 100%" must not match "Cable 1000". A test covers it.

### 3.3 Raw SQL, deliberately, for one query

Most database access uses Prisma's friendly methods. The product *list* joins products with the summed balances and needs filters like "shop stock ≤ low-stock level", which compares two computed values. That is awkward in Prisma and natural in SQL, so that one query is hand-written. Every user-supplied value goes in as a **parameter** (`${value}`), never glued into the text, so it cannot be used for SQL injection. This is the standard professional rule: *use the ORM by default, SQL where it is clearly better, always parameterised.*

### 3.4 Locks that prevent a rare, real bug

Imagine two things happening in the same instant:

- Admin A **deactivates** the category "Phones" (checks: no active products ✓).
- Admin B **adds** a product to "Phones" (checks: category active ✓).

Both checks pass, both writes happen, and now an **active product sits in an inactive category**: a state the rules forbid. This kind of bug appears once in a thousand times, in production, and is nearly impossible to reproduce.

The fix is a row lock. Adding a product takes a *shared* lock on its category row (`FOR SHARE`): many products may be added at once. Deactivating takes an *exclusive* lock (`FOR UPDATE`): it must wait for in-flight additions and blocks new ones until it finishes. The same idea protects "deactivate a product" from stock arriving at the same moment.

**We proved the lock is necessary.** A test fires deactivate and add-product simultaneously, eight rounds, and checks the forbidden state never appears. Then I removed the locks on purpose: the test **failed**. Put back: it passes. Without that experiment, we would only be hoping the lock works.

### 3.5 Employees see less, enforced on the server

An employee may list products (they need prices to understand their stock) but gets only `id`, `name`, `price`, `category`: no stock numbers, no inactive products, and the `lowStock` filter is ignored for them (it would leak stock levels indirectly). They get `403` on the single-product route (which includes who holds what) and on every change. A test checks the exact shape.

### 3.6 Status codes used

| Situation | Status and code |
|---|---|
| Created | `201` |
| Deleted | `204` (no body) |
| Bad input (blank name, price `-1`, page size 101, unknown sort field, malformed id) | `400 VALIDATION_ERROR` |
| No token / not allowed | `401` / `403` |
| No such category or product | `404 NOT_FOUND` |
| Duplicate name | `409 DUPLICATE` |
| Product has history, cannot delete | `409 IN_USE` |
| Valid request, business rule says no | `422`: `CATEGORY_NOT_FOUND`, `CATEGORY_INACTIVE`, `CATEGORY_HAS_ACTIVE_PRODUCTS`, `PRODUCT_HAS_STOCK` |

The split between 400 and 422 is useful to remember: **400** means "your request is malformed"; **422** means "well-formed, but the shop's rules forbid it".

---

## 4. The feature template (copy this for every module)

```
src/modules/<name>/
  <name>.schema.ts       zod: shapes of body, query, params
  <name>.service.ts      rules + database  (no Express)
  <name>.controller.ts   parse request → call service → send response  (no database)
  <name>.routes.ts       URL table + guards
tests/<name>.test.ts     acceptance tests named after the user stories
```

Shared pieces added this stage and reused from now on: `lib/pagination.ts`, `lib/validation.ts` (`idParam`, `escapeLike`), `lib/db-errors.ts` (recognise duplicate / in-use database errors), `tests/helpers/auth.ts` (a user with a valid token in one line), and the shared response types in `packages/shared`.

---

## 5. Tests

53 new tests (133 in total), grouped by story:

| Group | Count | Highlights |
|---|---:|---|
| Access rules | 2 | No token → 401; employee can read but every change → 403 |
| US-05 categories | 12 | Case-insensitive duplicates · rename own capitals · counts · cannot deactivate with active products · empty change refused |
| US-06 add product | 15 | Defaults · 5 bad prices · bad low-stock levels · missing fields · duplicate name · unknown/inactive category |
| US-07 edit | 6 | Partial update · duplicate name · **past returns keep their price (BR-12)** · inactive category |
| US-08 deactivate/delete | 7 | Stock in shop, stock with employee · reactivate into inactive category · delete with/without history |
| US-09 list and detail | 12 | Stock and low-stock flag at exactly the level · no stock row = zero · search · `%` search · filters · paging · sorting · limits · detail · employee view |
| Concurrency | 1 | The category race |

**Mutation checks (deliberate sabotage):** removing the stock check and changing `≤` to `<` made 5 tests fail; removing the locks made the race test fail. Restored, everything passes.

**Quality gates:** formatting, lint (layering rules), types: clean. Test result: **133 of 133**.

---

## 6. Try it (Postman)

The collection has new folders **Categories (Stage 7)** and **Products (Stage 7)**. Order:

1. Run **Auth → Login** (token is saved automatically). *You need an admin first: `npm run admin:create -- owner`.*
2. **Create category** (saves `categoryId`) → **Create product** (saves `productId`).
3. Try **List products**, search and low-stock; try creating the same name in other capitals to see `DUPLICATE`; try `price: "-5"` to see the validation error.
4. **Deactivate**, then **Delete** the product (works, because it never had stock history).

To start the API: `npm run dev --workspace @em/backend`, then use `http://localhost:4000/api`.

---

## 7. Definition of Done

- [x] Acceptance criteria of US-05…09 expressed as tests, written first
- [x] 133 of 133 tests pass; sabotage caught; race proven
- [x] Format, lint, types clean
- [x] Postman requests added
- [x] Documented and committed
- [ ] **You:** create your admin, then try the requests in Postman

## 8. Next

On approval: **Stage 8, Employees**: add and edit employees with readable IDs (EMP-0001, from the safe counter table), unique phone and email, create a login for an employee, admin password reset (the first user of the `must change password` flow and token revocation), and the deactivation rule (an employee holding stock cannot be deactivated).
