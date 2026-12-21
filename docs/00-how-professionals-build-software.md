# How professional developers build software

A guide to the whole process, from first idea to running in production, using this project (the electronics shop inventory system) as the example at every step.

---

## 1. The big picture

Professional software is built in a cycle called the **Software Development Life Cycle (SDLC)**:

```
 ┌──────────────┐   ┌──────────────┐   ┌──────────────┐   ┌──────────────┐
 │ 1. Discover  │ → │ 2. Design    │ → │ 3. Build     │ → │ 4. Test      │
 │ requirements │   │ architecture │   │ code         │   │ verify       │
 └──────────────┘   └──────────────┘   └──────────────┘   └──────┬───────┘
        ↑                                                         ↓
 ┌──────┴───────┐                     ┌──────────────┐   ┌──────────────┐
 │ 7. Improve   │ ←───────────────────│ 6. Operate   │ ← │ 5. Deploy    │
 │ feedback     │                     │ monitor, fix │   │ release      │
 └──────────────┘                     └──────────────┘   └──────────────┘
```

The single most important idea: **the cost of fixing a mistake grows the later you find it.**

| Mistake found during | Rough cost to fix |
|---|---|
| Requirements (a wrong assumption) | Change a sentence |
| Design (a wrong table) | Change a diagram |
| Coding | Change some code and tests |
| Production (real data is wrong) | Fix code, repair data, apologise to users |

That is why professionals spend real time on steps 1 and 2 before writing code. In this project, you changed the return workflow (no employee requests, no damaged/missing) **before** any of it was coded, which cost minutes instead of days.

---

## 2. Development process models

A "process model" is how a team organises the cycle above.

### Waterfall
Do each stage once, fully, in order: all requirements, then all design, then all code, then all testing.

- **Good for:** fixed, well-understood requirements (government contracts, medical devices).
- **Problem:** users see nothing until the end. If a requirement was wrong, you learn it too late.

### V-Model
Waterfall where every design stage has a matching test stage (requirements ↔ acceptance tests, design ↔ integration tests, code ↔ unit tests). Used where safety matters.

### Agile (Iterative and incremental)
Build a small working piece, show it, learn, repeat. Requirements are allowed to change.

- **Scrum:** work in fixed **sprints** (usually 2 weeks). Each sprint: plan → build → demo → retrospective. Roles: Product Owner (decides what), Scrum Master (removes blockers), Developers.
- **Kanban:** a board of cards (To do → In progress → Review → Done), with a limit on work in progress. No fixed sprints.

### What the industry actually does
Most teams use **Agile with some up-front design**: enough requirements and architecture to avoid big mistakes (the data model, security, the core workflow), then build in small increments.

**This project uses exactly that:** Phase 1–2 did the up-front analysis and design; Phases 3–12 are increments, each ending with something that runs and is tested, and each waiting for your approval (like a sprint demo).

---

## 3. The stages in detail

### Stage 1: Requirements (Discovery)

**Goal:** understand the problem before solving it.

**Activities**
1. **Identify stakeholders:** who uses it, who pays, who is affected. (Here: shop owner/admin, 3–4 employees.)
2. **Interview and observe:** how does the business work *today*? On paper? In a notebook?
3. **Write requirements** in two kinds:
   - **Functional:** what the system does. "The admin can allocate many products to one employee in one transaction."
   - **Non-functional:** how well it does it: security, speed, reliability, usability. "Stock can never go negative." "Works on a phone screen." "Employees see only their own data."
4. **Write user stories** with **acceptance criteria**:
   > *As an admin, I want to record what an employee brought back unsold, so that shop stock is correct.*
   > **Accepted when:** shop stock rises by the unsold amount; sold = held − unsold; the employee holds zero afterwards; the record cannot be edited.
5. **Define scope:** what is in the first release (the **MVP**, Minimum Viable Product) and what is explicitly **out**. (Here: no invoices, payments, suppliers in version 1.)
6. **Find gaps and ask questions.** This is where seniors earn their salary. Example from this project: "If employees sell goods but there's no sales module, how does sold stock leave the employee?"

**Output:** a requirements document, business rules, a list of open questions. → `docs/01-analysis-and-design.md`, sections 1–4.

### Stage 2: Analysis and design

**Goal:** decide *what* to build in enough detail that coding is mostly mechanical.

**Activities**
1. **Domain modelling:** the nouns (Product, Employee, Allocation, Return) and how they relate.
2. **Workflows:** step-by-step flows, including the failure cases ("what if two admins allocate the last 5 units at the same moment?").
3. **Data model / ER diagram:** tables, columns, keys, relationships, constraints.
4. **API design:** the endpoints, requests and responses (e.g. `POST /api/allocations`).
5. **UI design:** wireframes or mockups of each screen.
6. **Decisions recorded:** why you chose X over Y. Teams often write short **ADRs** (Architecture Decision Records).

**Output:** ER diagram, workflow descriptions, API list, wireframes.

### Stage 3: Architecture

**Goal:** decide how the system is split into parts and how they talk.

**Common architecture styles**

| Style | What it is | When |
|---|---|---|
| **Monolith** | One application, one deployment | Small teams, early products |
| **Modular monolith** | One deployment, but internally split into independent modules | Most business apps; easy to grow |
| **Microservices** | Many small apps, each deployed separately, talking over the network | Large teams, large scale; much more complex |

**This project:** a **modular monolith**. One backend, with modules (`products`, `employees`, `allocations`, `returns`) that can later be extended with `sales`, `payments` without rewriting.

**Client–server, three tiers:**
```
 Presentation tier      Application tier          Data tier
 React web / Expo   →   Express REST API     →    PostgreSQL
 (what users see)       (rules, security)         (the truth)
```

**Layered architecture inside the backend** (each layer only calls the one below):

| Layer | Job | Our file |
|---|---|---|
| Routes | URL + method → handler; attach auth | `x.routes.ts` |
| Validation | Is the input well-formed? | `x.schema.ts` (zod) |
| Controller | Read request, call service, send response | `x.controller.ts` |
| Service | **Business rules**, transactions | `x.service.ts` |
| Data access | Talk to the database | Prisma |

Why layers? You can test business rules without HTTP, swap the database tool without touching rules, and every developer knows where to find things.

**Design principles professionals follow**
- **Separation of concerns:** each piece has one job.
- **Single source of truth:** a fact is stored in one place (shop quantity lives only in `inventory_balances`, never also on `products`).
- **Defence in depth:** check rules in the UI (friendly), the service (authoritative) *and* the database (last line). We did all three for "stock never negative".
- **Keep it simple (KISS)** and **you aren't gonna need it (YAGNI):** don't build features nobody asked for. (You removed brands, SKUs, damaged tracking: good YAGNI.)
- **Design for change** where change is likely (new modules) but not everywhere.

### Stage 4: Technology choice

Choose tools by: team skills, community size, long-term support, fit for the problem, hosting cost. Not by what is fashionable.

| Need | Our choice | Why |
|---|---|---|
| Web UI | React + Vite + TypeScript | Most popular; huge ecosystem; types catch bugs |
| Mobile | Expo (React Native) | Reuses React knowledge |
| API | Node.js + Express + TypeScript | Same language front and back |
| Database | PostgreSQL | Reliable, real transactions and constraints, free |
| DB access | Prisma | Type-safe queries, migrations |
| Tests | Vitest + Supertest | Fast, TypeScript-native |

**Relational database (PostgreSQL) vs document database (MongoDB):** for money and stock, where every number must add up, relational databases with transactions and constraints are the professional default.

### Stage 5: Project setup

Before features, set up the foundation:

- **Version control (Git)** with a remote (GitHub/GitLab). Every change is a commit with a clear message.
- **Branching strategy:** `main` is always working; new work happens on a branch (`feature/allocation`) and is merged through a **Pull Request** after review and passing tests.
- **Repository structure** (monorepo here: `apps/`, `packages/`, `docs/`).
- **Configuration via environment variables** (`.env`), never hard-coded. **Secrets never committed** (`.gitignore` excludes `.env`).
- **Consistent formatting and linting** (Prettier, ESLint) so code looks the same whoever wrote it.
- **README:** how to install, run, test.
- **Dependency hygiene:** pinned versions, `npm audit`, updates.

→ This was Phase 3.

### Stage 6: Database work

- **Schema** with correct types (money as `DECIMAL`, never float), keys, relationships.
- **Constraints** so bad data is impossible, not just unlikely (`CHECK (quantity >= 0)`).
- **Indexes** for the queries you will run often.
- **Migrations:** every schema change is a versioned script in Git. You never change a production database by hand.
- **Seed data:** starting data for development and first deployment.
- **Transactions:** a group of changes that all succeed or all fail. Allocating stock (shop −30, employee +30, ledger row) must never half-happen.
- **Audit trail:** for important data, keep history (our append-only stock ledger).

### Stage 7: Implementation (coding)

**Build in vertical slices.** Don't build "all the database, then all the API, then all the UI". Build one feature through every layer (DB → service → API → test → UI), get it working, then the next. Each slice is usable and testable.

**Order features by dependency and risk:** authentication first (everything needs it), then the data that others depend on (products, employees), then the core, riskiest workflow (allocation, returns).

**What "production-quality code" means** (vs. tutorial code):

| Topic | Tutorial code | Production code |
|---|---|---|
| Input | Trusts the request | Validates every field (type, length, range) |
| Errors | `console.log(err)` or crash | Consistent error responses, logged with request ID, no internal details leaked |
| Security | Passwords stored as text; any user can call any API | Hashed passwords (bcrypt/argon2), JWT with expiry, role checks on every route, users see only their own data |
| Data integrity | Read, compute, write (race conditions) | Transactions, row locks, conditional updates, DB constraints |
| Duplicates | Double-click creates two records | Idempotency keys |
| Config | URLs and passwords in code | Environment variables, validated at startup |
| Logging | Nothing, or noise | Structured logs, secrets redacted |
| Readability | Clever, long functions | Small functions, clear names, comments that explain *why* |
| Tests | None | Automated tests for rules and edge cases |
| Failure | Hangs or crashes | Timeouts, graceful shutdown, health checks |

**Security basics every developer must know** (the OWASP Top 10 in short):
- Check **authorisation** on the server for every request ("is this user allowed to see *this* employee?"), never just hide buttons.
- Never build SQL by gluing strings (SQL injection); use the ORM or parameters.
- Hash passwords; never log them.
- Validate and limit all input (size, type).
- Keep dependencies updated.
- Use HTTPS in production.

### Stage 8: Testing

**The testing pyramid:** many fast small tests at the bottom, few slow big ones at the top.

```
            ╱╲        End-to-end (E2E)
           ╱  ╲       Click through the real UI (Playwright). Few, slow.
          ╱────╲
         ╱      ╲     Integration
        ╱        ╲    API + real database (Supertest + test DB). Some.
       ╱──────────╲
      ╱            ╲  Unit
     ╱              ╲ One function, no database. Many, fast.
    ╱────────────────╲
```

| Kind | Example from this project |
|---|---|
| Unit | `parseEnv` rejects a bad `DATABASE_URL` |
| Integration | `POST /api/allocations` with 31 units when the shop has 30 → 422, nothing changed |
| Database | Inserting a negative balance is refused by PostgreSQL |
| E2E | Admin logs in, allocates, records the return, sees shop stock updated |
| Manual / exploratory | Postman requests; trying weird inputs |
| Acceptance | You, the business owner, confirm it matches the real workflow |

**Good habits:**
- Test the **unhappy paths** (not enough stock, wrong role, double submit), not just the happy one. Most bugs live there.
- Use a **separate test database**; tests must never touch real data.
- **TDD** (Test-Driven Development): write the failing test first, then the code. Very useful for business rules.
- A bug found → first write a test that reproduces it → then fix. It never comes back.

### Stage 9: Code review and Continuous Integration (CI)

- Every change goes through a **Pull Request**. Another developer reviews it: correctness, security, readability, tests.
- **CI** (e.g. GitHub Actions) automatically runs type-check, lint and tests on every PR. Red = cannot merge.
- Commit messages explain *why*: `Refuse allocation while previous day's stock is unreturned`.

### Stage 10: Deployment (CD)

**Environments**

| Environment | Purpose | Data |
|---|---|---|
| Development | Your machine | Fake |
| Test | Automated tests | Wiped each run |
| Staging | Copy of production for final checks | Realistic, not real |
| Production | Real users | Real; protect it |

**A deployment includes:** build → run migrations (`prisma migrate deploy`) → start the new version → health check → switch traffic. Professionals automate this (CD = Continuous Delivery/Deployment) so it is boring and repeatable.

**Production setup checklist:** HTTPS, environment variables set on the server, strong secrets, database backups (and a tested restore!), a process manager or container that restarts on crash, logs collected somewhere you can search.

Typical hosting for this project: the API on a small server or platform (Render, Railway, a VPS), managed PostgreSQL, the web app on static hosting (Netlify, Vercel), the mobile app through Expo/app stores.

### Stage 11: Operations and maintenance

Software is never "done".

- **Monitoring:** health checks (our `/api/health`), error tracking (e.g. Sentry), uptime alerts.
- **Logs** with request IDs, to trace a user's complaint to the exact failing request.
- **Backups** daily; restore tested.
- **Bug fixing** with priorities (data-corrupting bugs first).
- **Updates:** security patches for dependencies.
- **Feedback loop:** what do users struggle with? That feeds the next round of requirements (back to Stage 1).

### Stage 12: Documentation

| Document | For whom |
|---|---|
| README | Any developer: how to install, run, test |
| Requirements and design (`docs/01`) | Anyone changing behaviour |
| API reference (OpenAPI/Swagger, Postman collection) | Front-end and mobile developers |
| ADRs | Future you: why was it built this way? |
| Runbook | Whoever operates production: how to deploy, restore a backup |
| User guide | Shop staff |
| Code comments | Explain *why*, not *what* |

---

## 4. Who does what in a team

| Role | Responsibility | In this project |
|---|---|---|
| Product owner / client | Decides what to build and in what order | You |
| Business analyst | Turns needs into clear requirements | Me, with your answers |
| Architect / tech lead | Structure, technology, standards | Me, explaining choices to you |
| Developers | Build and test features | Both of us |
| QA / tester | Tries to break it | Automated tests + you in Postman |
| DevOps | Pipelines, servers, monitoring | Later phase |
| UI/UX designer | Screens and usability | Phase 10 |

In small teams and solo projects, one person wears all these hats, which is exactly why knowing the whole process matters.

---

## 5. How this project maps to the process

| Professional stage | Our phase | Status |
|---|---|---|
| Requirements | Phase 1 + your design changes | Done, approved |
| Analysis, data model, ER diagram | Phase 2 | Done, approved |
| Architecture, tech stack | Phase 2–3 | Done |
| Project setup, database schema, migrations | Phase 3 | Code done; database setup in progress |
| Security (authentication, roles) | Phase 4 | Next |
| Feature slices | Phases 5–9 | Planned |
| User interface | Phase 10 | Planned |
| System and acceptance testing | Phase 11 | Planned (plus tests in every phase) |
| Mobile app | Phase 12 | Planned |
| CI, deployment, monitoring | After Phase 11 | To add |

---

## 6. Mistakes beginners make (and professionals avoid)

1. **Coding before understanding the problem.** Leads to rewrites.
2. **Building everything at once.** Build one slice, make it work, then the next.
3. **Only testing the happy path.** Real users double-click, lose network, type letters into number fields.
4. **Trusting the front end.** Anyone can call your API directly; the server must check everything.
5. **Storing the same fact in two places.** They will disagree eventually.
6. **Using floats for money.** `0.1 + 0.2 = 0.30000000000000004`.
7. **No transactions.** A crash halfway leaves stock wrong forever.
8. **Committing secrets** (`.env`, passwords) to Git.
9. **Changing the production database by hand.** Use migrations.
10. **Copying code without understanding it.** You will have to debug it later.
11. **No backups,** or backups never tested.
12. **Gold-plating:** adding features nobody asked for instead of finishing the ones they did.

---

## 7. Your learning path alongside this project

| While we build | Learn |
|---|---|
| Phase 3 (now) | Git basics; npm and packages; environment variables; SQL basics (`SELECT`, `INSERT`, `JOIN`); what a migration is |
| Phase 4 | HTTP (methods, status codes, headers); how JWT works; password hashing; middleware |
| Phases 5–6 | REST API design; validation; Prisma queries; pagination |
| Phases 7–9 | Database transactions and locking; race conditions; idempotency |
| Phase 10 | React components, state, hooks; React Router; forms; calling APIs with Axios |
| Phase 11 | Testing strategy; Playwright for E2E |
| Phase 12 | React Native and Expo |
| Afterwards | GitHub Actions (CI); deploying to a server; monitoring |

**The habit that matters most:** for every piece of code, be able to answer *what does it do, why is it needed, and what happens when it fails?* If you can answer those three, you are thinking like a professional developer.
