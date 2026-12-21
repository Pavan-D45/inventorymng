# Stage 4: Project setup

| | |
|---|---|
| Inputs | [Stage 3 architecture](stage-03-architecture.md) (approved) |
| Version | **1.0, approved** |
| Date | 2026-12-22 |
| Status | **Approved by the product owner** (database connection verified; GitHub repository still to be created) |

> **What is this stage?** Before building features, a professional team sets up the **workshop**: version control, a repeatable way to install and run the project, automatic code checks, and written standards. Done once, it saves effort on every later change and prevents whole classes of problems ("works on my machine", inconsistent code, secrets in Git).
>
> **What changed in this stage:** we did not write new features. We added tools and checks, fixed what the checks found, and made the first Git commit.

---

## 1. What we set up

| Area | What | Files |
|---|---|---|
| Repository | Git repository, consistent line endings, what to ignore | `.git`, `.gitattributes`, `.gitignore` |
| Installing | npm workspaces, exact dependency versions, locked install | `package.json`, `.npmrc`, `package-lock.json` |
| Formatting | Prettier: one code style for everyone | `.prettierrc.json`, `.prettierignore` |
| Linting | ESLint: finds bugs and **enforces our layering rules** | `eslint.config.js` |
| Types | TypeScript strict mode | `tsconfig.base.json` |
| Editor | Recommended extensions, format on save | `.vscode/` |
| Automation | Continuous Integration (CI) on GitHub | `.github/workflows/ci.yml` |
| API layout | `/api/v1` for business routes, `/api/health` unversioned | `src/app.ts`, `src/routes.ts` |
| Standards | This document, sections 5–8 | |

---

## 2. Git and version control

> **Why Git?** Git records every change with who, when and why. You can go back to any earlier version, work on a risky change without breaking the working copy (a *branch*), and combine work from several people. Every professional project uses it, even when there is one developer.

### 2.1 Key ideas

| Term | Meaning |
|---|---|
| **Repository** | The project folder plus its full history |
| **Commit** | A saved snapshot with a message explaining *why* |
| **Branch** | A separate line of work. `main` is the trusted one |
| **Pull request (PR)** | A request to merge a branch into `main`, where checks run and others can review |
| **Remote** | A copy of the repository on a server (GitHub) |

### 2.2 What is committed and what never is

| Committed | **Never** committed |
|---|---|
| Source code, tests, docs | `.env` files (passwords and keys) |
| `package-lock.json` (exact versions) | `node_modules/` (rebuilt by `npm ci`) |
| `.env.example` (placeholders only) | `dist/` (build output) |
| Migrations | `src/generated/` (rebuilt by `prisma generate`) |

`.gitignore` enforces the right-hand column. **A secret committed once is compromised forever**, even if deleted later, because it stays in the history. So the protection is built in before the first commit.

### 2.3 Line endings
Windows and Mac/Linux end lines differently. Without a rule, a file edited on both looks "completely changed". `.gitattributes` stores everything with LF, and `.prettierrc.json` and `.editorconfig` agree.

### 2.4 Our workflow (from now on)

```
main  ●────●────●────────────●────●
              \            /
 feat/auth     ●──●──●────●      (branch → PR → CI passes → merge)
```

1. Start from an up-to-date `main`: `git switch main` then `git pull`.
2. Create a branch for one piece of work: `git switch -c feat/auth-login`.
3. Make small commits with clear messages.
4. Push the branch and open a pull request. CI runs automatically.
5. When green (and reviewed, if someone else is available), merge into `main`.
6. `main` is **always working**; never commit broken code to it.

**Branch names:** `feat/…` new feature · `fix/…` bug · `docs/…` documentation · `chore/…` tooling.

**Commit messages:** a type, then what and why, in the present tense.

```
feat: refuse allocation while previous day's stock is unreturned
fix: stop double-save of a return when Save is clicked twice
docs: add stage 4 setup guide
```
A good message answers "why was this change needed?", not just "what changed", because the diff already shows the what.

---

## 3. Dependencies

> **What this is:** every package we use is code written by someone else, which makes it part of our security and reliability.

| Practice | How |
|---|---|
| **Exact versions** | `.npmrc` has `save-exact=true`, so `1.2.3` is never silently replaced by `1.2.4` |
| **Locked install** | `package-lock.json` records the whole tree; CI uses `npm ci`, which fails if the lock and `package.json` disagree |
| **Security audit** | `npm audit` runs in CI (fails on high severity). Currently **0 vulnerabilities** |
| **Install scripts are opt-in** | npm 11 blocks packages from running code at install time. Only `prisma`, `@prisma/engines` and `esbuild` are approved (`allowScripts` in `package.json`) |
| **Overrides documented** | `effect` is forced to a patched version (a security fix Prisma has not shipped yet). Remove the override when Prisma updates |
| **Few dependencies** | We add a package only when a feature needs it |

---

## 4. Code quality tools

### 4.1 Prettier: formatting is not a discussion
Prettier rewrites code into one style (quotes, spacing, line width). Developers stop arguing about style, and diffs show only real changes. Configuration is in `.prettierrc.json`: single quotes, semicolons, trailing commas, 100-character lines.

```powershell
npm run format          # fix everything
npm run format:check    # only report (what CI runs)
```
With the recommended VS Code extension, files format when you save.

### 4.2 ESLint: finds bugs and enforces architecture
ESLint reads code without running it and reports problems.

**General rules** (beyond the TypeScript recommended set): `===` only, no `var`, `const` where possible, no `console.log` (use the logger), no unused variables.

**Architecture rules** (from Stage 3, section 4.1), so the design cannot erode quietly:

| Rule | Files | Effect |
|---|---|---|
| Must not import the database client | `*.routes.ts`, `*.controller.ts` | Business and data access stay in services |
| Must not import `express` | `*.service.ts` | Services stay independent of HTTP, so they are testable by calling a function |

We **tested that these rules fire**: planting a controller that imports Prisma and a service that imports Express produced two errors, and removing them made lint clean. A rule you have never seen fail is a rule you cannot trust.

```powershell
npm run lint
npm run lint:fix        # fixes what can be fixed safely
```

### 4.3 What the tools found immediately
Running ESLint for the first time found two **real** issues in code we had already written:

1. `health.routes.ts` talked to the database directly, breaking our own layering rule. **Fixed:** the logic moved to a new `health.service.ts`, and the route only calls it.
2. An error thrown in `tests/global-setup.ts` discarded the original failure, which would hide the real cause when debugging. **Fixed:** the original error is now attached as the `cause`.

This is the point of automation: it catches things humans miss, including the author.

### 4.4 The one command before every commit

```powershell
npm run check
```
Runs: format check → lint → type check → tests. If it passes locally, CI will pass.

---

## 5. Continuous Integration (CI)

> **What is CI?** A robot that runs the checks on every change, on a clean machine, and refuses to call it good unless everything passes. It catches "works on my machine" problems, such as a forgotten file or a locally installed tool.

`.github/workflows/ci.yml` runs on every pull request and every push to `main`:

| Step | Catches |
|---|---|
| `npm ci` | Lock file out of date |
| Prettier check | Unformatted code |
| ESLint | Bugs, broken layering |
| TypeScript | Type errors |
| Tests, **with a real PostgreSQL 17** | Broken rules, including database constraints |
| `npm audit` | Vulnerable dependencies |

Design points: it starts a PostgreSQL container for the tests; it asks GitHub for the **minimum permission** (read-only); it cancels an older run when a newer commit arrives; it times out after 15 minutes.

**It needs a GitHub repository to run** (AQ5). See section 9 for the steps.

---

## 6. Configuration and secrets

| Rule | Why |
|---|---|
| Settings come from **environment variables**, read once in `src/config/env.ts` and validated at startup | A wrong setting stops the server with a clear list, instead of failing later |
| `.env` is never committed; `.env.example` lists every variable with a harmless placeholder | New developers know what to set, and no secret leaks |
| Never log secrets; the logger redacts passwords, tokens, headers | Logs are often shared |
| Production secrets are set on the server, never in files in the repository | |

---

## 7. API layout and versioning

From ADR-06:

| URL | What |
|---|---|
| `GET /api/health` | Server and database status. **Unversioned**, so monitors keep working forever |
| `/api/v1/...` | Every business endpoint (auth, products, allocations…) |

Done in this stage: `routes.ts` now exports `v1Router`; `app.ts` mounts health at `/api/health` and the rest at `/api/v1`. Two tests prove it: unknown paths under `/api/v1` give the standard error, and `/api/v1/health` does **not** exist. The Postman collection was updated.

---

## 8. Coding standards

> **What this is:** the written conventions every change follows. Consistent code is code others (and future you) can read.

### 8.1 Naming

| Thing | Style | Example |
|---|---|---|
| Files and folders | `kebab-case` | `error-handler.ts`, `allocations/` |
| Types, classes, React components | `PascalCase` | `StockAllocation`, `ProductList` |
| Functions, variables | `camelCase` | `moveStock`, `heldQuantity` |
| Constants that never change | `UPPER_SNAKE_CASE` | `MAX_PAGE_SIZE` |
| Database tables and columns | `snake_case` (Prisma maps them) | `stock_movements`, `created_at` |
| API URLs | plural, lowercase | `/api/v1/allocations` |
| Module files | `<module>.routes.ts`, `.controller.ts`, `.service.ts`, `.schema.ts`, `.test.ts` | `allocations.service.ts` |

Names describe **meaning**: `unsoldQuantity`, not `n2`.

### 8.2 Writing code
- **TypeScript strict.** No `any`; use `unknown` and narrow it.
- **Small functions** that do one thing.
- **Comments explain *why***, not *what*. The code shows what.
- **Never swallow errors.** Throw an `AppError` with a code, or let it propagate.
- **Validate input at the edge** with zod; check business rules in services.
- **All stock changes go through `inventory.moveStock`** (ADR-05).
- **Money is `Decimal`**, never `number`.
- **No `console.log`;** use the logger.
- **Do not build ahead.** Write code for a requirement that exists (YAGNI).

### 8.3 Tests
- Every acceptance criterion and business rule gets a test, named with its ID: `US-19: refuses allocation larger than shop stock`.
- Write the unhappy paths (refusals, duplicates, wrong role), not only the happy one.
- A bug fix starts with a test that fails because of the bug.
- Tests use the `_test` database and never touch development data.

### 8.4 Definition of Done
A piece of work is done only when **all** of these hold:

- [ ] Meets its acceptance criteria (Stage 1)
- [ ] Business rules are tested, including failure cases
- [ ] `npm run check` passes (format, lint, types, tests)
- [ ] No secrets in the change
- [ ] Documentation updated if behaviour changed
- [ ] Postman requests added or updated for new endpoints
- [ ] You have seen it run

---

## 9. Your steps

### 9.1 Finish the database setup (needed to start Stage 5)

PostgreSQL 17 is installed and running. These two steps remain, and they involve passwords you choose, so I cannot do them for you. Open psql (it asks for the `postgres` password you chose during installation):

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h localhost
```
Then run, with your own password in place of `choose_a_password`:
```sql
CREATE ROLE em_app LOGIN PASSWORD 'choose_a_password' CREATEDB;
```
```sql
CREATE DATABASE electronics_dev OWNER em_app;
```
```sql
\q
```
Create the settings file, then put your `em_app` password into the `DATABASE_URL` line:
```powershell
Copy-Item apps\backend\.env.example apps\backend\.env
```

### 9.2 GitHub (needed for CI and backups of your work)

1. Create a free account at github.com if you do not have one.
2. Create a **new empty repository** (private is fine). Do not add a README or .gitignore there.
3. Tell me, and I will connect it and push the commits. CI then runs on its own.

Until then, everything works locally; Git history is saved on your computer only, so a GitHub copy also protects you from disk failure.

---

## 10. State of the project after Stage 4

| Check | Result |
|---|---|
| Formatting (Prettier) | Pass |
| Lint (ESLint, including layering rules) | Pass |
| Types (TypeScript strict) | Pass |
| Tests without a database | 20 of 20 pass |
| Tests that need PostgreSQL | 20, written, **not yet run** (waiting for 9.1) |
| `npm audit` | 0 vulnerabilities |
| Git | First commit made, local only |
| CI | Written; runs once the GitHub repository exists |

## 11. What happens next

1. You do step 9.1 (database) and, when ready, 9.2 (GitHub).
2. You review this stage.
3. On approval, **Stage 5: Database**: apply the schema to PostgreSQL for the first time, run all 40 tests, add the login-lockout columns found in Stage 2, seed data, and document the migration workflow.
