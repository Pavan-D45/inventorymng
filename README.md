# Electronics Management

Inventory and employee management for an electronics wholesale and retail shop: products, employees, stock allocation to employees, returns and a permanent stock ledger.

Later phases will add sales, retailers, payments, purchases and reporting.

## Repository layout

| Path                   | What                                                           |
| ---------------------- | -------------------------------------------------------------- |
| `apps/backend`         | REST API: Node.js, Express 5, TypeScript, Prisma 7, PostgreSQL |
| `apps/admin-web`       | Admin and employee web app (Phase 10)                          |
| `apps/employee-mobile` | Expo employee app (Phase 12)                                   |
| `packages/shared`      | Enums and API types shared by all apps                         |
| `docs/`                | Design and a guide for each phase                              |

## Requirements

- Node.js 22.12 or newer
- PostgreSQL 15 or newer (17 recommended)

## Quick start

See [docs/02-phase-3-backend-setup.md](docs/02-phase-3-backend-setup.md) for the full walkthrough, including PostgreSQL setup.

```powershell
npm install
Copy-Item apps\backend\.env.example apps\backend\.env   # then edit DATABASE_URL
npm run db:migrate
npm run db:seed
npm run dev          # API on http://localhost:4000/api
npm test
```

## Root scripts

| Script                            | Does                                                         |
| --------------------------------- | ------------------------------------------------------------ |
| `npm run dev`                     | Builds `shared`, starts the API with auto-restart            |
| `npm test`                        | Runs all backend tests against a separate `_test` database   |
| `npm run typecheck`               | Type-checks without running                                  |
| `npm run build`                   | Compiles for production into `apps/backend/dist`             |
| `npm run db:migrate`              | Applies database migrations (development)                    |
| `npm run db:seed`                 | Loads starting data                                          |
| `npm run db:studio`               | Opens Prisma Studio to browse the database                   |
| `npm run db:doc`                  | Regenerates `docs/database-schema.md` from the live database |
| `npm run admin:create -- <login>` | Creates an admin account (password typed at a hidden prompt) |

## Documentation

Start with the [roadmap](docs/ROADMAP.md): the project follows the professional stages described in [How professionals build software](docs/00-how-professionals-build-software.md).

- [Stage 1: Requirements](docs/stage-01-requirements.md)
- [Stage 2: Analysis and design](docs/stage-02-design.md)
- [Stage 3: Architecture](docs/stage-03-architecture.md)
- [Stage 4: Project setup](docs/stage-04-setup.md)
- [Stage 5: Database](docs/stage-05-database.md) and the generated [schema reference](docs/database-schema.md)
- [Stage 6: Authentication](docs/stage-06-authentication.md)
- [Stage 7: Catalogue](docs/stage-07-catalogue.md)
- [Stage 8: Employees](docs/stage-08-employees.md)
- [Stage 9: Shop stock](docs/stage-09-shop-stock.md)
- [Stage 10: Allocation](docs/stage-10-allocation.md)
- [Stage 11: Daily return](docs/stage-11-daily-return.md)
- Earlier work, to be folded into the stage documents: [analysis and design](docs/01-analysis-and-design.md), [backend setup](docs/02-phase-3-backend-setup.md)
