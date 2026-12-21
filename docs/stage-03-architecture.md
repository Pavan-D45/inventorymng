# Stage 3: Architecture

| | |
|---|---|
| Inputs | [Stage 1 requirements](stage-01-requirements.md) and [Stage 2 design](stage-02-design.md), both approved |
| Version | **1.0, approved** |
| Date | 2026-12-21 |
| Status | **Approved by the product owner**, with the proposed answers to AQ1–AQ5 |

> **What is this stage?** Stage 2 described *what the system does*. Stage 3 decides *how it is built*: which parts exist, how they are arranged, how they talk to each other, which technologies hold them up, and the rules every developer follows so the code stays consistent as it grows.
>
> **Architecture is the set of decisions that are expensive to change later.** A button's colour is not architecture. "Which database", "where do business rules live" and "how are users authenticated" are. So we decide them deliberately, write down *why*, and keep the reasoning (section 12, the decision records).
>
> **Still no feature code.** The output is this document, plus a short list of changes to the existing skeleton (section 13).

---

## 1. Architectural drivers

> **What this is:** architecture is shaped by a handful of requirements that matter far more than the rest. Professionals pick these out first and ask of every decision: "does this serve the drivers?"

| Driver | From | Consequence for the architecture |
|---|---|---|
| **Stock numbers must always be right**, even with two admins, retries and crashes | BR-01…03, NFR-07…09 | A relational database with real transactions and constraints; one single place in the code that changes stock |
| **Employees see only their own data**, enforced on the server | BR-15, NFR-02 | Authentication and ownership checks built into the request pipeline, not scattered through screens |
| **Small and cheap to run, one person maintains it** | C2 | Simple deployment: a modular monolith, not many services |
| **Web now, mobile later, sales and payments after that** | Scope, NFR-24 | A clean API shared by all clients; modules that can be added without rewriting stock |
| **Small scale** (3 admins, 10 employees, 2,000 products) | NFR-11 | No need for caching layers, queues or clustering. Do not over-engineer |
| **Learnable and maintainable** | NFR-21…23 | Mainstream tools, strict types, consistent structure, tests |

Notice what is **not** a driver: huge traffic or sub-millisecond speed. Choosing technology for a scale you do not have is one of the most common and expensive mistakes (the "YAGNI" principle from the guide).

---

## 2. System context

> **What this is:** the "big box" view (level 1 of the C4 model, a popular way to draw architecture at four zoom levels). Who uses the system, and what does it connect to?

```mermaid
flowchart LR
    admin([Admin<br/>laptop or phone])
    emp([Employee<br/>phone, view only])
    sys[Shop stock system]
    admin -->|manages stock| sys
    emp -->|views own stock| sys
    sys -.->|later phases| ext[(Sales, payments,<br/>suppliers modules)]
```

There are **no external systems** in version 1: no payment gateway, no email service, no SMS. That keeps the architecture, the security surface and the running cost small.

---

## 3. Containers (the deployable pieces)

> **What this is:** level 2: the separately running parts and how they communicate.

```mermaid
flowchart LR
    subgraph clients [Clients]
        web[Web app<br/>React + Vite<br/>admin and employee views]
        mob[Mobile app<br/>Expo, view only<br/>Stage 17]
    end
    subgraph server [Server]
        api[API<br/>Node.js + Express<br/>all business rules]
        db[(PostgreSQL<br/>the single source of truth)]
    end
    web -->|HTTPS + JSON<br/>Bearer token| api
    mob -->|HTTPS + JSON<br/>Bearer token| api
    api -->|SQL via Prisma<br/>transactions| db
```

| Container | Responsibility | Never does |
|---|---|---|
| **Web app** (browser) | Screens, input checks for convenience, calling the API | Business decisions. Anyone can bypass a browser, so the screen is a convenience, not a guard |
| **Mobile app** | The same API, phone-first, view only | Same |
| **API** | Authentication, authorisation, validation, **all business rules**, transactions | Rendering screens |
| **PostgreSQL** | Storing data; enforcing integrity (constraints, trigger) | Business workflow |

**The rule that follows from this picture:** *the API is the only door to the database, and the API is the only place business rules are decided.* The web app and the mobile app are interchangeable clients. This is why we can add the mobile app later without touching stock logic.

### Architecture style: modular monolith

> **Why not microservices?** Microservices (many small services, each deployed separately) solve problems of *large teams and huge scale*. They cost a lot: network failures between services, distributed transactions (our stock operations need one transaction across several tables, which is trivial in one database and very hard across services), many deployments, harder debugging. For one developer and 10 users they are pure cost.
>
> A **modular monolith** gives the main benefit people want from microservices, clear boundaries, without the cost: one deployable program, internally divided into modules that only talk through defined doors.

---

## 4. Inside the API (components)

> **What this is:** level 3: the parts inside the API container.

```mermaid
flowchart TD
    req[HTTP request] --> mw
    subgraph mw [Cross-cutting pipeline]
        direction LR
        m1[security headers + CORS] --> m2[request id + logging] --> m3[JSON body] --> m4[authenticate] --> m5[authorise role]
    end
    mw --> mod
    subgraph mod [Feature modules]
        direction LR
        auth[auth]
        cat[categories]
        prod[products]
        emp[employees]
        alloc[allocations]
        ret[returns]
        dash[dashboard]
    end
    alloc --> inv
    ret --> inv
    prod --> inv
    emp --> inv
    inv[inventory<br/>the ONLY writer of balances and movements]
    inv --> prisma[Prisma client]
    mod --> prisma
    prisma --> pg[(PostgreSQL)]
    mod --> eh[error handler]
```

### 4.1 The layers inside every module

```
 routes      URL + method → handler; attaches authenticate / authorise
    ↓
 schema      zod: is the input well-formed? (rejects with 400 before anything else runs)
    ↓
 controller  reads the request, calls ONE service function, shapes the response
    ↓
 service     business rules; starts and owns the transaction
    ↓
 data access Prisma queries (and the few raw SQL statements that need locks)
```

**Dependency rule (enforced in code review and by a lint rule):** each layer may only call the layer **below** it.

| Layer | May import | May not |
|---|---|---|
| routes | controller, schema, auth middleware | services, Prisma |
| controller | its service, `lib/` | Prisma, other modules' internals |
| service | Prisma, `inventory` service, `lib/`, other modules' **exported** service functions | Express (`req`, `res`) |
| `lib/`, `config/` | nothing from modules | modules |

> **Why the "service may not know about Express" rule?** A service takes plain values and returns plain values. That makes every business rule testable by calling a function (fast, no server needed), reusable by a future mobile-specific or batch job, and impossible to confuse with HTTP concerns. It is the single most valuable layering rule.

### 4.2 The inventory service: the one writer

All stock changes go through **one module**, `inventory`, exposing a few functions (names indicative):

```
moveStock(tx, { productId, quantity, type, from, to, employeeId?, reference, createdBy, notes })
holdingOf(tx, employeeId)                       // what an employee holds
lockEmployeeBalances(tx, employeeId)            // SELECT … FOR UPDATE
```

`moveStock` does three things **together**, always: decrease the source balance (refusing if it would go negative), increase the destination balance, insert the movement. Nothing else in the codebase changes `inventory_balances` or inserts `stock_movements`. A lint rule and a test (`grep`-style) can assert that.

This is how we guarantee BR-02 ("never change a stock number without its movement"), and why sales and payments can be added later: they call `moveStock`, they do not reinvent it.

### 4.3 Transactions: the pattern

```ts
// the shape of every stock operation (illustration, not final code)
await prisma.$transaction(async (tx) => {
  // 1. check preconditions (employee active, no stale stock …)
  // 2. for each line, in sorted product-id order: moveStock(tx, …)
  // 3. take the document number, insert the document and its lines
});
// if anything throws inside, everything above is rolled back
```

- `tx` is passed down explicitly, so every query inside uses the same transaction.
- Default isolation (**Read Committed**) is enough, because we do not rely on "read, then decide, then write". We use *conditional updates* and *row locks* (section 6 of the design).
- Transactions stay **short**: no network calls or slow work inside them.

---

## 5. Technology stack

> **How to read this:** every choice lists *why*, and *what we considered*. "Everyone uses it" is not a reason; "fits our drivers" is.

### 5.1 Backend

| Concern | Choice | Why | Alternatives considered |
|---|---|---|---|
| Runtime | **Node.js 22 LTS** | Same language as the front end; strong ecosystem | Python/Django, Java/Spring (fine, but two languages for you to learn) |
| Language | **TypeScript** (strict) | Catches whole classes of bugs before running; types document the code | Plain JavaScript |
| Web framework | **Express 5** | Mainstream, simple, huge documentation; v5 handles async errors | Fastify (faster, but speed is not a driver), NestJS (more structure but heavier to learn) |
| Database | **PostgreSQL 17** | Real transactions, `CHECK` constraints, partial indexes, triggers: our integrity drivers | MongoDB (weak fit for money and stock), MySQL (workable, fewer features) |
| ORM and migrations | **Prisma 7** | Type-safe queries, versioned migrations, good for learning | Drizzle, TypeORM, raw SQL |
| Validation | **zod** | Schemas double as TypeScript types | Joi, class-validator |
| Authentication tokens | **JWT**, signed with **`jose`** | Stateless transport that works the same for web and mobile | Server sessions with cookies (see ADR-03) |
| Password hashing | **argon2id** | Current best-practice, memory-hard | bcrypt (acceptable), scrypt |
| Logging | **pino** | Fast structured JSON logs | winston |
| Security headers | **helmet**, **cors** | Standard | n/a |
| Testing | **Vitest** + **Supertest**, real PostgreSQL test database | Fast, TypeScript-native; the database *is* the integrity layer so tests must hit a real one | Jest; mocking the database (rejected: it would not test our constraints) |

### 5.2 Web app

| Concern | Choice | Why |
|---|---|---|
| Framework | **React 19 + Vite + TypeScript** | Chosen at project start; Vite is fast to start and build |
| Routing | **React Router** | Standard |
| Server data | **TanStack Query** | Handles loading, error, caching and refresh of API data, so screens do not hand-write that logic. *Recommended addition* |
| Forms | **React Hook Form + zod** | Reuses our zod rules for form validation. *Recommended addition* |
| HTTP | **Axios** | Chosen at project start; one configured client attaches the token and handles errors |
| Styling | **Tailwind CSS** | Fast to build consistent, responsive, professional screens |
| Components | Headless accessible components (e.g. Radix) styled with Tailwind | Dialogs, menus, dropdowns without reinventing accessibility. Final choice in Stage 12 |

### 5.3 Mobile (Stage 17)

**Expo + React Native + TypeScript**, using the same API, the shared types and the same zod schemas. View-only, so it is small.

### 5.4 Shared package

`packages/shared` holds what both sides must agree on: **enums, request/response schemas (zod) and their TypeScript types, error codes**. One definition, used by the API to validate and by the apps to build forms and read responses. When a rule changes, it changes in one place and the compiler points at everything affected.

### 5.5 Tooling

| Concern | Choice |
|---|---|
| Repository | npm workspaces monorepo (`apps/*`, `packages/*`) |
| Version control | Git, GitHub |
| Lint and format | ESLint + Prettier |
| Continuous integration | GitHub Actions: install, type-check, lint, test (with a PostgreSQL service) on every pull request |
| API testing | Postman collection (kept in the repo) |
| End-to-end tests | Playwright (Stage 13) |

---

## 6. Authentication and authorisation

> **Why a whole section?** Security is not a feature you add at the end. How users are identified shapes every endpoint.

### 6.1 Identifying the user

1. `POST /auth/login` verifies the login and the argon2id password hash (design 5.1).
2. The server returns a **JWT** (a signed token, readable but not forgeable) valid for **12 hours** (Q5), containing: user id, role, **token version**, expiry.
3. The client sends it on every request: `Authorization: Bearer <token>`.
4. On each request the `authenticate` middleware:
   - verifies the signature and expiry;
   - **loads the user from the database** (one indexed lookup) and checks: user is active, employee (if any) is ACTIVE, and the token's version equals the user's current `token_version`.

Step 4's database lookup is a deliberate trade. Pure "stateless" JWTs cannot be revoked before they expire. Ours can: increasing `token_version` (password reset, deactivation) invalidates every token instantly (NFR-04). At our scale, one extra indexed lookup per request is invisible.

5. If the user must change their password, the token only works for `POST /auth/change-password` and `GET /auth/me`.

### 6.2 Authorisation: three checks, in order

```
authenticate        who are you?           → 401 if not valid
requireRole('ADMIN') are you allowed here?   → 403 if not
ownership           is this YOUR record?    → 404 if not
```

- **Role checks** are attached to routes, e.g. `router.post('/allocations', requireRole('ADMIN'), …)`. The default for a new route is "deny"; every route states its role explicitly. A test lists every route and fails if one has no declared role.
- **Ownership (BR-15):** employee-facing endpoints live under `/me/…` and **take the employee id from the token, never from the URL or body**. There is nothing to tamper with.

### 6.3 Where the token lives on the client

| Client | Storage | Notes |
|---|---|---|
| Web | `localStorage` | Survives closing the tab (12-hour working day). Risk: script injection (XSS) could read it. Mitigations: React escapes output, a strict Content-Security-Policy via helmet, no third-party scripts, no raw HTML rendering |
| Mobile | Secure storage (Expo SecureStore) | Encrypted by the OS |

*The alternative, an httpOnly cookie, is safer against XSS but needs extra protection against cross-site request forgery, is awkward for the mobile app, and complicates cross-domain hosting. See ADR-03.*

### 6.4 Logging out (US-04)

The client discards the token. The server does not keep a list of tokens, so "log out this device" cannot revoke *that one token*. This is acceptable: tokens last 12 hours, and **"log out everywhere"** happens automatically on password change, reset and deactivation.

### 6.5 Threats and mitigations

> A light threat model (what could go wrong, and what stops it).

| Threat | Mitigation |
|---|---|
| Guessing passwords | argon2id; lockout after 5 failures; identical error for every failure |
| Stolen token | 12-hour expiry; instant revocation by version; HTTPS only |
| Employee reading another's data | `/me` endpoints; identity from token; `404` on others' ids |
| Employee calling an admin endpoint directly | `requireRole` on every route; tested |
| SQL injection | Prisma parameterises; the few raw queries use tagged templates with parameters |
| Script injection (XSS) | React escaping; Content-Security-Policy; no `dangerouslySetInnerHTML` |
| Oversized or malformed requests | 100 KB limit; zod validation on every input |
| Secrets leaking | `.env` ignored by Git; startup validation; secrets redacted from logs; startup refuses a short `JWT_SECRET` |
| Vulnerable dependencies | `npm audit` in CI; pinned versions; regular updates |
| Direct database tampering with history | Append-only trigger on `stock_movements` |

---

## 7. Cross-cutting concerns

> **What this is:** things every module needs. Solving them once, in shared code, keeps the system consistent. Most already exist in the skeleton.

| Concern | Decision | Status |
|---|---|---|
| **Configuration** | Environment variables, validated by zod at startup; the server refuses to start if wrong | Done |
| **Errors** | Services throw `AppError(status, code, message)`; one error handler turns everything into the standard body; unknown errors become a generic 500 with a request id | Done |
| **Logging** | pino, JSON in production, one line per request with a request id, secrets redacted | Done |
| **Validation** | zod at the edge of every endpoint; services still check business rules | Pattern set |
| **Pagination** | One helper: `?page&pageSize` → `{items, page, pageSize, total}`; maximum 100 | To build with products |
| **Idempotency** | Helper that stores the key on the document with a unique constraint | To build with allocations |
| **Document numbers** | `nextNumber(tx, 'ALC')` using the counter table | To build with employees |
| **Time** | Server calls `todayInIndia()`; the one place that knows the shop's time zone | To build with allocations |
| **Money** | Prisma `Decimal`, JSON as strings with 2 decimals | Schema done |
| **Health check** | `GET /api/health` | Done |
| **Graceful shutdown** | Finish requests, close database | Done |
| **API versioning** | `/api/v1/…` (ADR-06); health stays at `/api/health` | To change |

### 7.1 API versioning and the mobile app

Phones update slowly, so an old app will talk to a new server for weeks. Prefixing the API with `/api/v1` lets us later add `/api/v2` for a breaking change while v1 keeps working. Adding fields to responses is not breaking; removing or renaming them is.

---

## 8. Source code architecture

```
C:\dev\Analytix\
├─ apps/
│  ├─ backend/
│  │  ├─ prisma/            schema, migrations, seed
│  │  ├─ src/
│  │  │  ├─ config/         env, logger, prisma client
│  │  │  ├─ lib/            AppError, pagination, idempotency, time, numbers (no business rules)
│  │  │  ├─ middleware/     authenticate, requireRole, error handler
│  │  │  ├─ modules/
│  │  │  │   ├─ auth/  categories/  products/  employees/
│  │  │  │   ├─ inventory/    the one writer (+ opening, receipts, adjustments, movements)
│  │  │  │   ├─ allocations/  returns/  dashboard/  health/
│  │  │  │   └─ <each>: routes, controller, service, tests co-named
│  │  │  ├─ app.ts  routes.ts  server.ts
│  │  └─ tests/             integration tests, helpers
│  ├─ admin-web/            React app (admin + employee views)
│  │   src/api/  components/  features/<module>/  layouts/  routes/  main.tsx
│  └─ employee-mobile/      Expo (Stage 17)
├─ packages/shared/         enums, zod schemas, types, error codes
└─ docs/                    stage documents, ADRs, Postman collection
```

**Naming conventions:** files in `kebab-case`; types and components in `PascalCase`; functions and variables in `camelCase`; database tables and columns in `snake_case` (mapped by Prisma); API URLs plural and lowercase.

**Feature-first folders:** everything about "allocations" is in one folder, not spread across `controllers/`, `services/`, `models/`. This keeps modules independent and easy to find.

---

## 9. Quality strategy

### 9.1 Testing architecture

| Layer | What | Tool | Notes |
|---|---|---|---|
| Unit | Pure functions: validation, time, number formatting, `sold = held − unsold` | Vitest | No database; milliseconds |
| Database | Constraints and trigger refuse bad data | Vitest + test DB | Already written (20 tests wait for PostgreSQL) |
| Integration | Endpoint → service → real PostgreSQL | Supertest + test DB | **Most of our tests.** One test per acceptance criterion; names start with the ID: `US-19: refuses allocation larger than shop stock` |
| Concurrency | Two allocations of the last units at once; double-submitted returns | Vitest, `Promise.all` | Proves NFR-08 and BR-14 |
| Invariant | After any test sequence: balance = movements in − out | Vitest | A "ledger audit" helper reused everywhere |
| End-to-end | Admin logs in, allocates, records a return in the browser | Playwright | Stage 13 |

- The test database is separate and refuses to run unless its name ends in `_test` (done).
- **Traceability:** a script lists every `US-`/`BR-` ID in the requirements that has no test name mentioning it.

### 9.2 Code quality gates (run in CI on every pull request)

`tsc --noEmit` (types) → ESLint → Prettier check → tests → `npm audit` (high severity fails). A change cannot merge if any step fails.

### 9.3 Git workflow

- `main` is always releasable.
- Work happens on short-lived branches (`feat/allocation`), merged by pull request after CI passes (and review, when there is a second person).
- Commits are small and say *why*; branch names and commit messages follow a simple convention (`feat:`, `fix:`, `docs:`, `test:`).

---

## 10. Deployment architecture (preview)

> Detailed in Stage 15. We decide the **shape** now because it influences code (stateless API, configuration from the environment, HTTPS-only).

```mermaid
flowchart LR
    u([Browsers and phones]) -->|HTTPS| cdn[Static hosting<br/>web app files]
    u -->|HTTPS /api| lb[Reverse proxy<br/>TLS certificate]
    lb --> api[API container<br/>Node.js]
    api --> pg[(Managed PostgreSQL<br/>daily backups)]
```

| Environment | Purpose | Database |
|---|---|---|
| Development | Your computer | `electronics_dev` |
| Test | Automated tests | `electronics_dev_test` (wiped) |
| Staging | Final check, same setup as production | Separate, fake data |
| Production | Real shop | Real, backed up daily |

Design consequences already followed: **the API is stateless** (no data kept in server memory), so it can run as one container or several; **all settings come from environment variables**; **migrations are applied by a command** (`prisma migrate deploy`) as a release step, never by hand.

Hosting is chosen in Stage 15, by cost, location of the shop (latency from India) and your comfort. Candidates: a small virtual server with Docker, or a platform service plus managed PostgreSQL.

---

## 11. Scalability and growth

| If this happens… | …then |
|---|---|
| 10× more users | One API instance still copes (we are at a tiny load). Add an index if a query slows; the API is stateless so a second instance is possible |
| A slow report | Add a read query or index; later a read replica. Not needed now |
| Sales and payments are added | New modules `sales`, `payments` that call `inventory.moveStock`. New tables only; no change to stock code |
| Suppliers and purchases | `purchases` module calling `moveStock(Outside → Shop)` in place of the manual "receive stock" |
| IMEI tracking | Add a `product_units` table; `moveStock` gains an optional list of unit ids |
| A second shop | Add a location dimension to balances (the "place" concept already generalises) |

This is the payoff of the central design idea (places and movements): the architecture bends where we expect growth, and nowhere else.

---

## 12. Architecture decision records (ADRs)

> **What is an ADR?** A short note recording one significant decision: the situation, the options, the choice and its consequences. Six months later, when someone asks "why did we do it this way?", the answer is written down. Teams keep them in the repository, next to the code.

### ADR-01: Modular monolith
- **Context:** one maintainer, small scale, stock operations need multi-table transactions.
- **Options:** microservices; modular monolith; a single unstructured app.
- **Decision:** modular monolith with strict module boundaries.
- **Consequences:** simple to run and debug; modules must be disciplined about the dependency rules, because nothing but convention stops a shortcut.

### ADR-02: PostgreSQL with constraints and a trigger, not only application checks
- **Context:** stock correctness is the top driver (NFR-09).
- **Options:** application checks only; database constraints as well.
- **Decision:** both: the service gives friendly errors and the database refuses bad data regardless.
- **Consequences:** a bug in the service cannot corrupt data. Cost: some rules exist twice and need matching tests.

### ADR-03: Bearer JWT with per-request user lookup
- **Context:** web and mobile clients; instant revocation required (NFR-04).
- **Options:** (a) server sessions in cookies; (b) stateless JWT only; (c) JWT plus a database lookup and a token version.
- **Decision:** (c), with the token in the `Authorization` header.
- **Consequences:** same mechanism for web and mobile; revocation works; one extra query per request; web token in `localStorage` carries XSS risk, mitigated by CSP and no raw HTML. No refresh tokens (12-hour life).

### ADR-04: argon2id for passwords
- **Decision:** argon2id (OWASP-recommended). bcrypt would also satisfy NFR-01 and is the fallback if the native package gives install problems.
- **Consequences:** one native dependency; stronger against GPU cracking.

### ADR-05: One inventory service is the only writer of balances and movements
- **Context:** BR-02 must hold forever, across features added later.
- **Decision:** `inventory.moveStock` is the sole code path; enforced by review, a lint rule and a test.
- **Consequences:** every future module depends on one well-tested function. Changes to it need extra care.

### ADR-06: API versioned under `/api/v1`; health unversioned
- **Context:** mobile apps update slowly.
- **Decision:** prefix all business endpoints with `/api/v1`. `/api/health` stays fixed for monitors.
- **Consequences:** small change to the existing skeleton; breaking changes later become `v2`.

### ADR-07: Shared zod schemas in `packages/shared`
- **Context:** the API, the web forms and the mobile app must agree on request shapes.
- **Decision:** define schemas once in the shared package and derive TypeScript types from them.
- **Consequences:** one source of truth. The shared package gains a zod dependency and must be built before the apps use it (already part of our scripts).

### ADR-08: Money as `Decimal` in the database and strings in JSON
- **Decision:** `Decimal(12,2)`; JSON carries `"14999.00"`.
- **Consequences:** no rounding errors; the front end formats for display; arithmetic uses a decimal library, never floating point.

### ADR-09: Real database in tests
- **Decision:** integration tests run against a real PostgreSQL test database, not mocks.
- **Consequences:** slower than mocks (still seconds); tests actually exercise constraints, locks and the trigger.

### ADR-10: No back-dating; "today" computed by the server in IST
- **Decision:** from the approved design (DQ1). A single `todayInIndia()` helper is the only code that knows the time zone.
- **Consequences:** simple and safe; a "back-date" feature would be a deliberate later change.

### ADR-11: TanStack Query, React Hook Form and Tailwind for the web app
- **Decision:** recommended additions to the originally listed stack, to avoid hand-writing loading and error logic and to build responsive screens quickly.
- **Consequences:** three more libraries to learn; far less repeated code in Stage 12.

### ADR-12: Idempotency keys stored on the documents
- **Decision:** the `Idempotency-Key` header is stored in a unique column on allocations and returns.
- **Consequences:** duplicates are impossible even under concurrent retries. Keys are only needed for these two operations; other endpoints are naturally safe to repeat or are not repeatable by accident.

---

## 13. Review of the existing skeleton against this architecture

> **What this is:** as with the schema in Stage 2, we check the code we already wrote. It was written before the process, so we expect small mismatches.

| Finding | Action | Stage |
|---|---|---|
| Layers, error handler, logger, config validation, health check, graceful shutdown | Match the architecture. Keep | |
| Routes mount at `/api` | Mount business routers at `/api/v1`; keep `/api/health` | 4 |
| `.env` has no token settings | Add `JWT_SECRET` (at least 32 characters, validated at startup), `JWT_EXPIRES_IN=12h` | 6 |
| `packages/shared` has enums and error types only | Add zod and the first schemas with the first feature | 6–7 |
| No ESLint, Prettier, CI | Add | 4 |
| No `lib/` helpers (pagination, time, numbers, idempotency) | Build each when its first feature needs it (avoid building unused code) | 6–11 |
| Express version pinned at 5.3.0, helmet 9 | Fine; `npm audit` clean | |
| Database tests (20) and the migration have never run against PostgreSQL | Run them as soon as the database is created. This is the first job of Stage 5 | 5 |

## 14. Decisions on open architecture questions

All proposed defaults were **accepted on 2026-12-21**.

| ID | Question | Decision |
|---|---|---|
| AQ1 | TanStack Query, React Hook Form, Tailwind? | **Yes** (ADR-11) |
| AQ2 | `localStorage` token on the web? | **Yes**, with the listed mitigations (ADR-03) |
| AQ3 | `/api/v1` prefix? | **Yes** (ADR-06) |
| AQ4 | Hosting decided in Stage 15? | **Yes**, deferred |
| AQ5 | GitHub and GitHub Actions? | **Yes** |

## Change log

| Date | Version | Change |
|---|---|---|
| 2026-12-21 | 1.0 | Approved. AQ1–AQ5 accepted as proposed |

## 15. What happens next

Stage 3 is complete. Next is **Stage 4: Project setup** ([stage-04-setup.md](stage-04-setup.md)).
