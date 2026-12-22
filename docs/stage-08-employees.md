# Stage 8: Employees

| | |
|---|---|
| Inputs | Stage 1 (US-10…14, BR-07, BR-16), Stage 2 sections 5.6 and 8, Stage 6 guards |
| Version | 1.0 draft |
| Date | 2026-12-22 |
| Status | **Awaiting review by the product owner (you)** |

> **What is this stage?** The people side of the shop: record employees, give them readable IDs (EMP-0001), create their view-only logins, reset forgotten passwords, and deactivate people who leave, but never while they hold stock.
>
> Same template as Stage 7, tests first: 42 acceptance tests written and watched failing (41 failed), then the code.

---

## 1. The endpoints

All admin-only (employees reach their own data through `/me`, Stage 12). Under `/api/v1/employees`:

| Method and path | What | Story |
|---|---|---|
| `GET /employees` | List: `q` (name, code or phone), `status`, `page`, `pageSize`, `sort` (`name`, `code`, `joinedOn`), `order` | US-10 |
| `POST /employees` | Add | US-10 |
| `GET /employees/{id}` | Profile: details, login info, units held, value held | US-14 |
| `PATCH /employees/{id}` | Edit, activate, deactivate | US-10, 11 |
| `GET /employees/{id}/stock` | What they hold right now | US-14 |
| `POST /employees/{id}/login` | Create the login with a temporary password | US-12 |
| `POST /employees/{id}/reset-password` | New temporary password; ends all their sessions | US-13 |

*Allocation and return history (`/allocations`, `/returns` on the profile) arrive with their features in Stages 10 and 11.*

**Example**

```json
POST /api/v1/employees
{ "fullName": "Ravi Kumar", "phone": "90000 00001", "joinedOn": "2026-03-01",
  "email": "ravi@example.com" }

201 Created
{ "id": "…", "code": "EMP-0001", "fullName": "Ravi Kumar", "phone": "9000000001",
  "email": "ravi@example.com", "address": null, "joinedOn": "2026-03-01",
  "status": "ACTIVE", "hasLogin": false, "login": null, "unitsHeld": 0 }
```

---

## 2. New ideas in this stage

### 2.1 Readable numbers that never repeat (`document_counters`)

`EMP-0001`, and later `ALC-000001` and `RET-000001`, must be unique even when two people press "Save" in the same instant. The obvious approach, "find the highest number and add 1", has a classic bug: both requests read 7, both write 8.

Our counter does the increment **in one database statement** (`INSERT … ON CONFLICT DO UPDATE SET last_value = last_value + 1 RETURNING last_value`). The database locks that counter row until our transaction finishes, so a second request waits its turn. Two consequences, both tested:

- **Eight employees created at the same moment** get exactly `EMP-0001` … `EMP-0008`, no duplicates.
- **A failed creation uses up no number.** The counter increment is part of the same transaction, so when "duplicate phone" rolls it back, the number is released. (Gaps in invoice-style numbering confuse people and auditors.)

I also **sabotaged the counter** (count rows and add 1) and the concurrent test failed, so the test really guards this.

### 2.2 Cleaning input: normalisation

People type phone numbers as `90000 00001`, `90000-00001` or `(90000) 00001`. If we stored those as typed, "unique phone" would be useless, because the same number could be saved three ways. So input is **normalised** first: spaces, dashes and brackets are removed, and then it must be 7 to 15 digits (optionally starting with `+`). The tidy value is stored and checked for duplicates.

Blank optional fields (`"email": ""`) mean "nothing", so they become `null`. That matters because many employees may have *no* email, but two may not share one.

In `PATCH`, **omitted means "leave alone"** and **`null` means "clear it"**: a useful distinction in every update API.

### 2.3 Friendly errors first, database as the final judge

Before inserting, the service checks "is this phone already used?" so it can say so in plain words. But two requests could both pass that check at the same instant. So the database's unique index remains the real guarantee: if it fires anyway, the service still answers `409 DUPLICATE`. The same two-layer pattern as Stage 7.

### 2.4 The deactivation rule, and why it locks the row

BR-07: an employee holding stock cannot be deactivated. The service locks the employee's row (`SELECT … FOR UPDATE`), adds up the units they hold, and refuses with `422 EMPLOYEE_HOLDS_STOCK` (the answer includes how many units). The lock matters because in Stage 10 the allocation service will lock **the same row** before handing stock over. Either "deactivate" waits for "allocate" to finish and then sees the stock, or the other way round. Neither can sneak between the other's check and write.

Deactivating also raises the user's `token_version`, so the employee is signed out **immediately**: their existing token fails the very next request (tested).

### 2.5 Temporary passwords and the forced change

The admin chooses a **temporary** password and tells the employee in person. From then on:

1. The employee logs in. The response says `mustChangePassword: true`.
2. Every route except `/auth/me`, `/auth/change-password` and logout answers `403 PASSWORD_CHANGE_REQUIRED` (built in Stage 6, used for real now).
3. After they set their own password, everything works. The admin never knows it.

One test walks through this whole story end to end across both modules (create employee → admin creates login → employee logs in → blocked → changes password → can use the app).

**Reset** (US-13) sets a new temporary password, forces another change, ends every existing session, **and clears a lockout**, so an employee who locked themselves out can be helped in one step (tested).

The API never returns the password or its hash, and request bodies are not logged.

### 2.6 One login per employee, by design

An employee has at most one login (`LOGIN_EXISTS` if you try again, which points to "reset password" instead). A login name is unique ignoring capitals. A login cannot be created for an inactive employee (`EMPLOYEE_INACTIVE`).

---

## 3. Two real bugs the tests found

1. **A crash (500) on an impossible date.** `2026-02-30` made my date check call `.toISOString()` on an *Invalid Date*, which throws. The user would have seen "Something went wrong" instead of "That date does not exist". Fixed by checking validity first. *Lesson:* input that is merely *wrong* must produce a polite 400, never a 500; hunt for it by feeding bad values.
2. **Searching for `%` listed everyone.** I assumed Prisma treats `%` and `_` as ordinary characters inside `contains`. It does not (they are SQL wildcards), so I now escape them, exactly as in the product search. *Lesson:* don't assume, test it. The test that found it was written because Stage 7 had taught us this risk.

---

## 4. Rules and where they live

| Rule | Service | Database |
|---|---|---|
| Phone unique (after tidying) | friendly message | unique index |
| Email unique ignoring capitals; optional | friendly message | `citext` unique index |
| Number sequence safe and gap-free on failure | counter in the transaction | counter row lock |
| Holding stock blocks deactivation (BR-07) | summed under a row lock | |
| Deactivation ends sessions | token version raised | |
| One login per employee; unique login name | checked under a lock | unique indexes on `employees.user_id` and `users.login` |
| Temporary password forces a change | `must_change_password` | |

---

## 5. Tests

42 new tests (175 in total):

| Group | Count | Highlights |
|---|---:|---|
| Access | 2 | Every route refuses no token (401) and an employee token (403) |
| US-10 add | 21 | Readable ID · ordering · phone tidying · each required field · bad phones, email, dates · duplicate phone written differently · duplicate email ignoring capitals · many without email · no number used on failure · 8 simultaneous creates |
| US-10 edit | 5 | Change and clear fields · partial update · keep own phone · cannot take another's · empty change · bad ids |
| US-10/14 list, profile | 7 | Paging and sorting · search by name/code/phone and `%` · status filter · units held · profile with value · held-stock list · 404 |
| US-11 deactivate | 4 | Deactivate/reactivate · refused with stock · empty balance row allowed · sessions end at once |
| US-12 create login | 6 | Created with forced change · full login-to-change-password story · duplicate login · second login · inactive employee · bad input |
| US-13 reset | 3 | Reset ends sessions and forces a change · unlocks · no-login and bad input |

**Mutation checks:** removing the holds-stock check and the session revocation made 2 tests fail; the unsafe counter made the concurrency test fail. Restored, all pass.

**Gates:** formatting, lint, types clean. **175 of 175 tests pass.**

---

## 6. Try it (Postman)

New folder **Employees (Stage 8)**. Suggested order: create admin and log in (Stage 6) → **Create employee** (saves `employeeId`) → **Create employee login** (type a temporary password into the body, don't save it) → log in as that employee in a second Postman tab and see the forced password change → **Reset employee password** → **Deactivate**.

---

## 7. Definition of Done

- [x] Acceptance criteria of US-10…14 (the parts available now) as tests, written first
- [x] 175 of 175 tests pass; sabotage caught; concurrency proven
- [x] Format, lint, types clean
- [x] Postman folder added
- [x] Documented and committed
- [ ] **You:** try the employee requests in Postman

## 8. Next

On approval: **Stage 9, Shop stock intake**: the first writer of balances. We build the **inventory service** (`moveStock`, ADR-05): the single place that changes stock and records the movement in the same transaction, with the conditional update, sorted row locks and idempotency from the design. On top of it: opening stock, receiving stock and adjustments, plus the movement history. After this stage the **ledger audit** from Stage 5 starts guarding real operations.
