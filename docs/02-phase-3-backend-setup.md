# Phase 3: Monorepo, PostgreSQL, Prisma and backend skeleton

## 1. Purpose

Phase 3 builds the foundation every later phase stands on:

- one repository holding the backend, the web app, the mobile app and shared code;
- the full database schema, so later phases add code rather than tables;
- a backend that starts, checks its configuration, connects to PostgreSQL, logs every request and turns every error into one standard JSON shape;
- automated tests, including tests showing the database itself refuses bad stock data.

There are no business endpoints yet: login comes in Phase 4, products in Phase 5. The only endpoint is `GET /api/health`.

## 2. Architecture

```
Browser / Postman
      │  HTTP + JSON
      ▼
┌─────────────────── Express app (src/app.ts) ───────────────────┐
│ helmet        security headers                                  │
│ cors          only allowed web origins                          │
│ pino-http     request ID + request log                          │
│ express.json  parse body (max 100 KB)                           │
│ /api router   src/routes.ts → modules/<name>/<name>.routes.ts   │
│ 404 handler   no route matched                                  │
│ error handler any thrown error → { error: { code, message } }   │
└─────────────────────────────────────────────────────────────────┘
      │  Prisma Client (src/config/prisma.ts)
      ▼
  @prisma/adapter-pg → pg connection pool → PostgreSQL
```

From Phase 4, each module has four layers:

| File | Job |
|---|---|
| `x.routes.ts` | URL and HTTP method → controller; attaches auth and role checks |
| `x.schema.ts` | zod rules for the request body and query |
| `x.controller.ts` | reads the request, calls the service, sends the response |
| `x.service.ts` | business rules and database work, inside transactions |

Only services touch the database, so the rules live in one place and are testable without HTTP.

## 3. Folder structure

```
C:\dev\Analytix\                       repository root
├─ package.json                       npm workspaces, root scripts, overrides
├─ package-lock.json                  exact versions of every package
├─ tsconfig.base.json                 TypeScript settings shared by all packages
├─ .gitignore  .editorconfig  .npmrc
├─ README.md
├─ docs/
│  ├─ 01-analysis-and-design.md
│  ├─ 02-phase-3-backend-setup.md     this file
│  └─ postman/electronics-management.postman_collection.json
├─ packages/
│  └─ shared/                         @em/shared: enums + API types for all apps
│     ├─ package.json  tsconfig.json
│     └─ src/  index.ts  enums.ts  api.ts
└─ apps/
   └─ backend/                        @em/backend
      ├─ package.json
      ├─ prisma.config.ts             Prisma CLI settings (Prisma 7)
      ├─ tsconfig.json                type-checking (src + tests)
      ├─ tsconfig.build.json          compiling src → dist
      ├─ vitest.config.ts             test settings, picks the _test database
      ├─ .env.example                 copy to .env
      ├─ prisma/
      │  ├─ schema.prisma             all tables, enums, relations, indexes
      │  ├─ migrations/
      │  │  ├─ migration_lock.toml
      │  │  └─ 20261214000000_init/migration.sql
      │  └─ seed.ts                   starting categories
      ├─ src/
      │  ├─ server.ts                 starts and stops the HTTP server
      │  ├─ app.ts                    builds the middleware chain
      │  ├─ routes.ts                 mounts every module under /api
      │  ├─ config/  env.ts  logger.ts  prisma.ts
      │  ├─ lib/errors.ts             AppError and helpers
      │  ├─ middleware/error-handler.ts
      │  ├─ modules/health/health.routes.ts
      │  └─ generated/prisma/         created by `prisma generate`, not committed
      └─ tests/
         ├─ global-setup.ts           creates + migrates the test database
         ├─ helpers/db.ts             resetDatabase(), fixtures
         ├─ app.test.ts               pipeline: 404, bad JSON, headers, CORS
         ├─ env.test.ts               configuration checks
         ├─ shared-enums.test.ts      @em/shared matches the schema
         ├─ health.test.ts            health with a real database
         ├─ health-down.test.ts       health with the database down
         └─ database-rules.test.ts    constraints and the append-only ledger
```

`apps/admin-web` arrives in Phase 10 and `apps/employee-mobile` in Phase 12.

## 4. Important files and functions

### `package.json` (root): workspaces
`"workspaces": ["packages/*", "apps/*"]` makes npm install everything into one `node_modules` and link local packages. That is how the backend imports `@em/shared` without publishing it. `npm run dev` from the root builds `shared`, then starts the backend.

`overrides` forces `effect` (used by Prisma's config loader) to a patched version, fixing a reported security issue. `allowScripts` lists the packages allowed to run install scripts. npm 11 blocks them by default, and Prisma and esbuild need theirs to download their native programs.

### `packages/shared/src/enums.ts`
Roles, statuses and movement types as plain constants, for apps that must not depend on Prisma. `tests/shared-enums.test.ts` fails if they drift from the schema.

### `src/config/env.ts`: `parseEnv()`
Checks every environment variable with zod at startup. A wrong `.env` stops the server with a list of every problem, instead of a confusing crash later.

### `src/config/prisma.ts`
Creates **one** `PrismaClient` with a pool of up to 10 connections. Prisma 7 connects through a driver adapter (`@prisma/adapter-pg`, using the `pg` driver). The client code lives in `src/generated/prisma`, rebuilt by `prisma generate` whenever the schema changes.

### `src/lib/errors.ts`: `AppError`
Services will `throw unprocessable('INSUFFICIENT_STOCK', 'Only 12 units in the shop')`. The error carries an HTTP status, a stable `code` for the app to branch on, and a message to show the user.

### `src/middleware/error-handler.ts`: `errorHandler`
Every error ends here. Known errors (AppError, validation, bad JSON, duplicate records) get a proper status. Unknown errors are bugs: logged in full, answered with a generic 500 that reveals nothing internal. Express 5 sends errors from `async` handlers here automatically.

### `src/app.ts`: `createApp()`
Builds the app without starting it, so tests can send requests with no open port. Each request gets an ID, sent back as `X-Request-Id` and included in error bodies, so a user's screenshot can be matched to the log line.

### `src/server.ts`
Starts listening, explains port conflicts clearly, and on Ctrl+C finishes current requests before closing database connections.

## 5. Database operations

### The schema
`prisma/schema.prisma` defines all 10 tables from the revised design, plus `document_counters`, which hands out readable numbers (`ALC-000001`) safely under concurrency.

Points worth noticing:

- **`@db.Citext`** on logins, emails and names: PostgreSQL compares them case-insensitively, so `iPhone 15` and `IPHONE 15` cannot both exist.
- **`@db.Decimal(12, 2)`** for prices: exact money arithmetic.
- **`uuid(7)`** IDs: unique like normal UUIDs, but time-ordered, which keeps indexes compact.
- **Partial unique indexes** on `inventory_balances` (preview feature `partialIndexes`): one SHOP row per product, one EMPLOYEE row per product per employee.
- **`onDelete: Restrict`** almost everywhere: history can never be deleted by deleting its parent.
- No quantity column on `products`. Shop stock is the `SHOP` row in `inventory_balances`.

### The migration
`prisma/migrations/20261214000000_init/migration.sql` was generated from the schema by `prisma migrate diff`, then extended by hand with:

- `CHECK` constraints: no negative balances, return lines that must add up (unsold + sold = held), an employee named exactly for employee stock, positive ledger quantities, and more;
- a **trigger** that makes `stock_movements` append-only: PostgreSQL itself refuses `UPDATE` and `DELETE` on the ledger.

These are a safety net. Services will check the same rules first and return friendly errors.

### Commands (run inside `apps/backend`, or from the root with the `db:` scripts)

| Command | What it does |
|---|---|
| `npx prisma migrate dev` | Applies new migrations to the dev database; creates a migration if the schema changed |
| `npx prisma migrate deploy` | Applies pending migrations only (production, tests) |
| `npx prisma migrate reset` | **Deletes all dev data**, reapplies migrations, runs the seed |
| `npx prisma db seed` | Runs `prisma/seed.ts` |
| `npx prisma studio` | Opens a browser tool to look at the tables |
| `npx prisma generate` | Rebuilds the client in `src/generated/prisma` |

## 6. Set up PostgreSQL (one time)

### 6.1 Install
Run this in PowerShell. Windows will ask for administrator permission:

```powershell
winget install --id PostgreSQL.PostgreSQL.17 --source winget
```

The installer asks for a password for the `postgres` superuser. Choose one and keep it safe; you need it for the next step. Keep the default port **5432**. Stack Builder at the end is not needed.

Then close and reopen your terminal, and check:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" --version
```

(Optional: add `C:\Program Files\PostgreSQL\17\bin` to your PATH so `psql` works on its own.)

### 6.2 Create the application's database user and database
The app should not use the `postgres` superuser. Open psql as `postgres`:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h localhost
```

Then run, choosing your own password in place of `choose_a_password`:

```sql
CREATE ROLE em_app LOGIN PASSWORD 'choose_a_password' CREATEDB;
CREATE DATABASE electronics_dev OWNER em_app;
\q
```

`CREATEDB` lets Prisma create its temporary "shadow" database during `migrate dev`, and lets the tests create `electronics_dev_test`.

### 6.3 Configure the backend
```powershell
Copy-Item apps\backend\.env.example apps\backend\.env
```
Open `apps\backend\.env` and put your password into `DATABASE_URL`:
```
DATABASE_URL=postgresql://em_app:choose_a_password@localhost:5432/electronics_dev
```

## 7. Run it

From `C:\dev\Analytix`:

```powershell
npm install
```
```powershell
npm run db:migrate
```
This applies the `init` migration to `electronics_dev` (creating all tables) and generates the Prisma client. Prisma 7 does not seed automatically, so run:
```powershell
npm run db:seed
```
Expected: `Seed complete: 7 categories in the database.`

Start the API:
```powershell
npm run dev
```
Expected: `API listening on http://localhost:4000/api (development)`. `tsx watch` restarts it when you save a file. Stop it with Ctrl+C.

Look at the data:
```powershell
npm run db:studio
```

## 8. Test it

```powershell
npm test
```

The first run creates `electronics_dev_test` and migrates it. Expected: **6 test files, 38 tests passed**. The tests refuse to run against a database whose name does not end in `_test`, so they can never wipe your dev data.

What `database-rules.test.ts` proves, by attempting each bad write:

| Attempt | Refused by |
|---|---|
| Shop stock below zero | `inventory_balances_quantity_check` |
| Two SHOP rows for one product | partial unique index |
| Employee stock with no employee | `inventory_balances_employee_check` |
| Return line where unsold + sold ≠ held | `stock_return_items_balance_check` |
| Editing or deleting a ledger row | append-only trigger |
| Ledger quantity of 0 | `stock_movements_quantity_check` |
| Category `SMARTPHONES` when `Smartphones` exists | citext unique |
| Deleting a product with history | foreign key `Restrict` |

## 9. Postman

Import `docs/postman/electronics-management.postman_collection.json` (Postman → Import → choose file). It sets `{{baseUrl}}` to `http://localhost:4000/api`, and each request has tests that run automatically.

With `npm run dev` running:

| Request | Expect |
|---|---|
| **Health** `GET {{baseUrl}}/health` | `200`, `{ "status": "ok", "database": "up", ... }` |
| **Unknown route** `GET {{baseUrl}}/nothing-here` | `404`, `error.code` = `ROUTE_NOT_FOUND`, plus `requestId` |
| **Malformed JSON** `POST {{baseUrl}}/anything`, raw body `{"name":` with type JSON | `400`, `error.code` = `INVALID_JSON` |

Then stop PostgreSQL to see the failure path: open **Services** (Win+R → `services.msc`), stop **postgresql-x64-17**, send **Health** again. Expect `503` with `"database": "down"`, and the API keeps running. Start the service again and the next request returns `200`.

Compare the `X-Request-Id` header in Postman's Headers tab with the log line in your terminal: they match.

## 10. Troubleshooting

| Message | Cause and fix |
|---|---|
| `Invalid environment configuration: DATABASE_URL ...` | `.env` missing or wrong. Copy `.env.example` to `.env` |
| `P1000: Authentication failed` | Password in `DATABASE_URL` is wrong, or has special characters that need URL-encoding (`@` → `%40`) |
| `P1001: Can't reach database server` | PostgreSQL service not running (check `services.msc`) |
| `permission denied to create database` | The `em_app` role lacks `CREATEDB`: run `ALTER ROLE em_app CREATEDB;` as `postgres` |
| `Port 4000 is already in use` | Another API instance is running. Stop it, or change `PORT` in `.env` |
| `Cannot find module '../generated/prisma/client.js'` | Run `npm run db:generate --workspace @em/backend` |
