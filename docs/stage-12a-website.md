# Stage 12a: The website (minimal, for the customer demo)

| | |
|---|---|
| Inputs | Stage 2 section 9 (screens), Stage 3 (ADR-11, section 6.3), your decision of 2026-12-23: a minimal website first |
| Version | 1.0 draft |
| Date | 2026-12-23 |
| Status | **Awaiting review by the product owner (you)** |

> **What is this stage?** Until now the system could only be used through Postman. Now it has screens: the admin runs the whole day in a browser, and an employee sees their own stock on a phone. "Minimal" means the daily cycle is complete, and the dashboard and a few extras come later (section 7).

---

## 1. Show it to the customer

One command starts everything, on its **own database** filled with sample data. Your real data is never touched.

```powershell
npm run demo
```

Open <http://localhost:5174>. The logins are in `apps/backend/.env.demo` (random, made on your computer, ignored by Git). Stop with Ctrl+C.

- `npm run demo` always starts again from the sample data: rehearse as often as you like.
- `npm run demo -- --keep` continues where you stopped.

### A five-minute story

| # | Do | Say |
|---|---|---|
| 1 | Log in as the admin, open **Products** | "Prices, what is in the shop, what is with staff. Yellow means running low." |
| 2 | **Allocations → Allocate stock**, choose **Anil Das**, add a product, type 500 | "It will not let me hand out more than the shop has." |
| 3 | Correct it to 4, **Review**, **Allocate stock** | "Refused: Anil never brought back yesterday's stock. Nobody can lose track." |
| 4 | Follow the link, type the unsold units, **Review** | "I only count what came back. What was sold, and its value, is worked out." |
| 5 | **Save return**, then allocate to Anil again | "Now he can start a new day." |
| 6 | **Stock history** | "Every unit that ever moved, who, when, and why. It cannot be edited." |
| 7 | Log out, log in as **ravi**, make the window narrow like a phone | "Employees see only their own stock, and cannot change anything." |

*It runs only on your computer.* The customer cannot open it from theirs until Stage 15 (deployment).

---

## 2. How the pieces fit

```
Browser ── http://localhost:5173 ──> Vite (serves the website)
                                       └─ /api/... ──> Express API ──> PostgreSQL
```

The browser only talks to one address; Vite passes `/api` on. For daily development, with your real development database, use two terminals:

```powershell
npm run dev
```

```powershell
npm run dev:web
```

Then open <http://localhost:5173> and log in with the admin you made with `npm run admin:create -- owner`.

### The folders of `apps/admin-web/src`

| Folder | What is in it |
|---|---|
| `lib/` | `api.ts` (the only file that talks to the server), `format.ts` (rupees, dates), `use-save-key.ts`, `queries.ts` |
| `auth/` | Who is signed in, login page, change password |
| `components/` | Buttons, tables, dialogs, product search: the same everywhere |
| `layouts/` | The admin's side menu; the employee's four tabs |
| `features/` | One folder per subject: catalogue, stock, employees, allocations, returns, me |
| `app.tsx` | Which address shows which screen |

### New words

| Word | Meaning |
|---|---|
| **React component** | A function that returns a piece of the screen. A page is components inside components |
| **State** | What a component remembers, such as the text in a box. When it changes, React redraws |
| **TanStack Query** | Loads data from the API and keeps it fresh. After any save, everything on screen is read again |
| **React Hook Form + zod** | Checks a form and shows the message under the right box |
| **Tailwind** | Styling with small class names. All the colours are at the top of `styles.css` |

---

## 3. New endpoints: `/me`

Employees may not use the admin endpoints, so they got their own, read-only:

`GET /me/profile`, `/me/stock`, `/me/allocations`, `/me/allocations/{id}`, `/me/returns`, `/me/returns/{id}`

**The employee's identity comes from the login token and nowhere else** (BR-15). Adding `?employeeId=someone-else` changes nothing, and opening another person's document gives `404`, not "forbidden", which would confirm that it exists.

---

## 4. Decisions worth understanding

**The screen helps; the server decides.** The website warns early ("Only 10 in the shop"), but anyone can bypass a browser. Every rule is still checked by the API.

**Saving twice is impossible, even when the connection drops.** The save key depends on the *content*: the same allocation gets the same key, even after closing and reopening the dialog. So after "the server did not answer" you can safely press save again.

**Numbers do not move while you count.** Web pages normally refresh when you come back to the tab. On the return screen that would be dangerous: "held" could change from 10 to 15 under your count and nobody would notice. That screen keeps the numbers still, and the server compares them on saving. If they changed, only the changed lines must be counted again.

**An empty box is not zero.** Each product must be counted, even if the answer is 0, so nobody records "all sold" by forgetting a line.

**Logging out wipes the loaded data,** so the next person at the same computer cannot see it.

**Adding a product can include its quantity** (added after your first try of the demo). The number is not simply written on the product: it is saved as an "Opening stock" movement, so the history still explains every unit. Product and stock are saved in one transaction, so there is never a product with half its data. Saving twice is refused because the name already exists. When *editing* a product there is no quantity box, on purpose: more stock arrives through **Receive stock**, which leaves a record.

### Differences from the Stage 2 sketches

| Sketch | Built | Why |
|---|---|---|
| A product menu on every line | One search box that adds lines | Faster with many products; works with the keyboard alone |
| Radix component library | The browser's own `<dialog>` | It already does what we need; one library less to maintain |
| Employee sees prices on a return | Counts only | Price columns did not fit on a phone |

---

## 5. Tests

| Where | Count | What |
|---|---:|---|
| Backend, new `/me` | 8 | Own data only, `404` for others, closed until the password is changed |
| Backend, opening stock with a new product | 8 | Shop number, history line, bad numbers, all or nothing, saved twice at once |
| Backend, all | 312 | Everything from before still passes |
| Website, new | 21 | Real screens against a pretend server |

**Sabotage:** seven protections were broken on purpose (two in `/me`, one in adding a product with stock, four in the website: save key, still numbers, recounting, forced password). Every one was caught.

**By hand, in a real browser:** the whole story of section 1, plus receiving stock, cancelling an allocation, creating a login, a first login with a temporary password, a duplicate name, a wrong password, and a second admin changing the stock in the middle of a count. Employee and admin pages were checked at 360 pixels wide.

**CI** now also builds the website on every push.

**Faster test runs:** test files share one database, so they run one after another. `TEST_DB_PART` gives each part of the suite its own database, so parts can run side by side.

---

## 6. Known limits

- **Receiving stock has no save-once key** (allocating and returning do). If the connection drops at that moment, the website says to check the stock history before trying again. Worth closing before going live.
- **The name "Shop Stock" is a placeholder.** Tell me the shop's name.
- The website runs only on this computer until Stage 15.

## 7. Left for the full website (Stage 12b)

- Admin dashboard (US-24)
- Correcting stock (US-17; the API exists, the screen does not)
- Employee profile page with history (US-14)
- More filters on the allocation and return lists; "log out everywhere"

---

## 8. Definition of Done

- [x] The daily cycle works in the browser, from delivery to return
- [x] Employee view on a phone, own data only
- [x] Tests, sabotage checks, a full run by hand
- [x] One-command demo that cannot touch real data
- [x] Format, lint, types, build and security audit clean
- [ ] **You:** run `npm run demo` and go through the story
