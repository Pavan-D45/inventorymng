# Roadmap: building the shop system the professional way

We follow the stages in [00-how-professionals-build-software.md](00-how-professionals-build-software.md). Each stage produces a document (and later, code). Each ends with your review and approval before the next one starts.

| Stage | What we produce | Document | Status |
|---|---|---|---|
| 1. Requirements | Goals, users, user stories with acceptance criteria, business rules, non-functional requirements, scope | [stage-01-requirements.md](stage-01-requirements.md) | **Approved 2026-12-21** (v1.0) |
| 2. Analysis and design | Workflows, data model (ER diagram), API list, screen sketches | [stage-02-design.md](stage-02-design.md) | **Approved 2026-12-21** (v1.0) |
| 3. Architecture | System structure, layers, technology choices, decision records | [stage-03-architecture.md](stage-03-architecture.md) | **Approved 2026-12-21** (v1.0) |
| 4. Project setup | Git workflow, folders, tooling, settings, coding standards | [stage-04-setup.md](stage-04-setup.md) | **Approved 2026-12-22** (v1.0) |
| 5. Database | Schema, constraints, migrations, seed data | [stage-05-database.md](stage-05-database.md) | **Approved 2026-12-22** (v1.0) |
| 6. Build: authentication | Login, roles, passwords | [stage-06-authentication.md](stage-06-authentication.md) | **Approved 2026-12-22** (v1.0) |
| 7. Build: catalogue | Categories, products | [stage-07-catalogue.md](stage-07-catalogue.md) | **Approved 2026-12-22** (v1.0) |
| 8. Build: employees | Employees and their logins | [stage-08-employees.md](stage-08-employees.md) | **Approved 2026-12-22** (v1.0) |
| 9. Build: stock intake | Opening stock, receiving, adjustments, history | [stage-09-shop-stock.md](stage-09-shop-stock.md) | **Approved 2026-12-22** (v1.0) |
| 10. Build: allocation | Morning allocation | [stage-10-allocation.md](stage-10-allocation.md) | **Approved 2026-12-23** (v1.0) |
| 11. Build: daily return | Unsold / sold | [stage-11-daily-return.md](stage-11-daily-return.md) | **Approved 2026-12-23** (v1.0) |
| 12a. Build: minimal website | The daily cycle in the browser, employee view-only pages, demo | [stage-12a-website.md](stage-12a-website.md) | **Approved 2026-12-23** (v1.0) |
| 12b. Build: full website | Dashboard, stock corrections, employee profile, more filters | [stage-12b-full-website.md](stage-12b-full-website.md) | **Approved** 2026-12-24 |
| 12c. Build: sales and payments | Employees record sales with the payment method; amount received per day | [stage-12c-sales-payments.md](stage-12c-sales-payments.md) | **Approved** 2026-12-24 |
| 13. Testing | End-to-end tests of the daily cycle, acceptance testing with you | [stage-13-testing.md](stage-13-testing.md), [acceptance-checklist.md](acceptance-checklist.md) | **Approved** 2026-12-24 |
| 14. Review and CI | Pull requests, automatic checks on every change | [stage-14-review-and-ci.md](stage-14-review-and-ci.md) | **Awaiting your review** |
| 15. Deployment | Staging and production, backups, HTTPS | | To do |
| 16. Operations | Monitoring, logs, maintenance | | To do |
| 17. Mobile app | Expo, view-only employee app | | To do |

Each build stage (6–11) is a **vertical slice**: database → service → API → tests → Postman, so every stage ends with something that works.

## Note on work already done

Before we adopted this process, we wrote [01-analysis-and-design.md](01-analysis-and-design.md) and set up the backend ([02-phase-3-backend-setup.md](02-phase-3-backend-setup.md)). Nothing is thrown away:

- Its requirements and business rules are carried into Stage 1, now written properly as user stories.
- Its workflows and ER diagram become the starting point of Stage 2.
- The backend code and database schema become Stages 4 and 5. We will review them against the approved requirements and design when we get there, and change them if anything no longer fits.
