# Stage 1: Requirements

| | |
|---|---|
| Project | Electronics shop: inventory and employee stock system |
| Version | **1.3, approved** (1.0 on 2026-12-21; last change 2026-12-24, see the change log) |
| Date | 2026-12-21 |
| Status | **Approved by the product owner**, with the proposed answers to Q1–Q5 |

> **What is this stage?** Requirements describe **what** the system must do and **how well**, never **how** it is built. No tables, no code, no screens yet. A developer, a tester and the shop owner should all be able to read this document and agree on what "done" means.
>
> **Why it matters:** every later stage traces back to this document. The design must satisfy it, the code must implement it, and the tests must prove it. If something is not written here, it is not in scope.

---

## 1. Business context

> **What this section is:** the problem in the owner's words, before any solution. Developers who skip this build the wrong thing very efficiently.

### 1.1 The problem today
The shop sells smartphones, ACs, TVs, refrigerators, washing machines and accessories. Every morning, the owner gives stock to 3–4 employees, who sell it outside the shop. The next day each employee brings back what they did not sell and takes fresh stock.

This is tracked by hand, so the owner cannot easily answer:
- How much of each product is in the shop right now?
- How much is with each employee?
- How many units did each employee sell yesterday?
- Which products need to be reordered?

### 1.2 Business goals

> Goals should be **measurable**, so we can later check whether the system succeeded.

| ID | Goal | How we will know |
|---|---|---|
| G1 | Always know where every unit is | Shop + employee quantities on screen match a physical count |
| G2 | Know daily sales per employee | Sold quantity per employee per day is available without calculation |
| G3 | Fast daily routine | Morning allocation + recording a return takes under 5 minutes per employee |
| G4 | No unexplained stock differences | Every change to stock has a record of who, when, why |
| G5 | Reorder on time | Low-stock products are visible on the dashboard |

---

## 2. Users (stakeholders)

> **What this section is:** who uses the system and what they need. Each requirement later belongs to one of these users.

| User | Who | Count | Uses the system to | Device |
|---|---|---|---|---|
| **Admin** | Shop owner, possibly a manager | 1–2 | Manage products and employees, allocate stock, record returns, see reports | Desktop or laptop in the shop; sometimes phone |
| **Employee** | Sales staff | 3–4 (max 10) | **View only:** their stock, their history | Phone |

Employees never enter anything. Everything is recorded by the admin.

---

## 3. Scope

> **What this section is:** a fence around version 1. "Out of scope" is just as important as "in scope": it stops the project growing forever.

### 3.1 In scope (version 1)
- Login for admins and employees; employees see only their own data
- Employees record each sale and how the customer paid; the admin sees the amount received per day
- Categories and products (name, category, price, low-stock level)
- Employees and their login accounts
- Opening stock, receiving new stock, correcting stock
- Morning allocation of stock to employees
- Daily return: recording unsold stock; sold is calculated
- Stock history (every movement)
- Admin dashboard
- Admin web app; employee view on the phone browser

### 3.2 Out of scope (version 1)
| Excluded | Why / when |
|---|---|
| Sales invoices, customers, GST | Later phase |
| Checking that money really arrived (bank or UPI statements), cash hand-over from employees, credit | Later phase. The app records what the employee *entered* |
| Suppliers and purchase orders | Later phase; receiving stock is recorded as a quantity only |
| Damaged and missing stock | Removed by the owner: stock is either unsold or sold |
| Serial numbers / IMEI | Later phase; quantities only now |
| Brands, SKU, model numbers | Removed by the owner |
| Multiple shops or warehouses | Not needed |
| Transfers between employees | Return, then allocate |
| Native mobile app | Stage 17, after the web version works |
| Offline use | Not needed; internet is available |

---

## 4. Glossary

> **What this section is:** one meaning per word. Many project failures come from two people using the same word differently.

| Term | Meaning |
|---|---|
| **Shop stock** | Units in the shop, available to allocate |
| **Held stock** | Units an employee has taken and not yet returned |
| **Allocation** | Admin gives products to an employee (shop stock ↓, held stock ↑) |
| **Daily return** | Admin records what an employee brought back. Covers everything the employee holds |
| **Unsold** | Units brought back; they go back into shop stock |
| **Sold** | Held − unsold. Calculated, never typed |
| **Opening stock** | The quantity of a product already in the shop on the day the system starts |
| **Stock received** | New units arriving at the shop |
| **Stock adjustment** | A correction to shop stock, with a reason (e.g. a count found 2 fewer) |
| **Stock movement** | One record of units moving from one place to another. Never edited or deleted |
| **Low stock** | Shop stock is at or below the product's low-stock level |
| **Active / inactive** | Inactive items are hidden from new work but keep their history |

---

## 5. Functional requirements (user stories)

> **What this section is:** what the system does, written as **user stories**:
>
> *As a* (user) *I want* (something) *so that* (benefit).
>
> Each story has **acceptance criteria**: precise, testable conditions. When they all pass, the story is done. Many are written as **Given / When / Then**, which turns directly into automated tests later.
>
> **Priority (MoSCoW):** **Must** = version 1 fails without it. **Should** = important, but a workaround exists. **Could** = nice to have. **Won't** = not this time (see 3.2).
>
> **IDs** (US-01, BR-03…) let us trace each requirement to its design, code and tests.

### Epic A: Access and login

**US-01 Admin login** · Must
*As an admin, I want to log in, so that only I can manage stock.*
- Correct login and password → the admin dashboard opens.
- Wrong login or password → "Login or password is incorrect" (never says which one was wrong).
- An inactive account cannot log in.
- After 5 failed attempts within 15 minutes, that login is blocked for 15 minutes.

**US-02 Employee login** · Must
*As an employee, I want to log in on my phone, so that I can see the stock I hold.*
- Opens the employee home page, not the admin dashboard.
- Any attempt to open an admin page or call an admin function is refused.
- The employee sees only their own data, never another employee's.

**US-03 Change own password** · Must
*As a user, I want to change my password, so that my account stays mine.*
- Requires the current password; the new one must be at least 8 characters.
- After an admin reset (US-13), the user must change the password before doing anything else.

**US-04 Log out** · Must
- Logging out ends the session on that device.
- A session also ends automatically after 12 hours.

### Epic B: Categories and products

**US-05 Manage categories** · Must
*As an admin, I want to group products into categories, so that lists are easy to filter.*
- Add, rename, deactivate and reactivate a category.
- Names are unique, ignoring capital letters ("TVs" and "tvs" are the same).
- A category that still has active products cannot be deactivated.

**US-06 Add a product** · Must
*As an admin, I want to add a product with its name, category and price, so that I can stock it.*
- Required: name, category, price. Optional: low-stock level (default 0).
- Name is unique, ignoring capital letters.
- Price is 0 or more, with at most 2 decimal places.
- A new product starts with 0 shop stock. Stock is added only through opening stock (US-15) or receiving (US-16).

**US-07 Edit a product** · Must
- Name, category, price and low-stock level can be changed.
- Changing the price does not change the value of past daily returns (BR-12).

**US-08 Deactivate or delete a product** · Must
- A product with stock in the shop or with any employee cannot be deactivated.
- An inactive product cannot be allocated or received; its history stays visible.
- A product can be deleted only if it never had any stock movement. Otherwise only deactivation is offered.

**US-09 Product list** · Must
*As an admin, I want to see all products with their stock, so that I know what I have.*
- Shows name, category, price, shop stock, stock with employees, low-stock flag.
- Search by name; filter by category, status, and "low stock only".
- 25 per page, with page navigation.

### Epic C: Employees

**US-10 Add and edit employees** · Must
*As an admin, I want to record my employees, so that I can give them stock.*
- Required: full name, phone number, date of joining. Optional: email, address.
- Each employee gets a readable ID (EMP-0001).
- Phone number is unique; email, if given, is unique.

**US-11 Deactivate an employee** · Must
- An employee who holds stock cannot be deactivated (record their return first).
- Deactivating also blocks their login immediately.
- They can be reactivated later; history is kept.

**US-12 Create an employee login** · Must
*As an admin, I want to give an employee a login, so that they can check their stock.*
- The admin sets a login name and a temporary password.
- The employee must change the password at first login (US-03).

**US-13 Reset an employee's password** · Must
- The admin sets a new temporary password.
- The employee is logged out on all devices and must change it at next login.

**US-14 Employee profile (admin view)** · Must
- Shows details, stock currently held, allocation history and return history.

### Epic D: Shop stock

**US-15 Opening stock** · Must
*As an admin, I want to enter the stock I already have when we start, so that the system matches the shop.*
- Several products in one entry, each with a quantity of at least 1.
- Allowed only for a product that has no stock history yet.
- *Changed 2026-12-24 (v1.3):* the website has no separate choice for this. The first count is entered with Add stock or Receive stock, like a delivery. The API still offers it.

**US-16 Receive stock** · Must
*As an admin, I want to record new stock arriving, so that shop stock goes up.*
- Several products in one entry, each with a quantity of at least 1, plus an optional note (e.g. supplier bill number).
- Shop stock increases immediately.

**US-17 Adjust stock** · Should
*As an admin, I want to correct shop stock after a physical count, so that the system matches reality.*
- Increase or decrease, with a reason (required).
- Cannot make shop stock negative.

**US-18 Stock history** · Must
*As an admin, I want to see every stock movement, so that I can explain any number.*
- Shows date and time, product, quantity, from → to, employee, type, reference number, who recorded it, note.
- Filter by product, employee, type and date range; 25 per page.
- Nothing in the history can be edited or deleted.

### Epic E: Daily cycle

**US-19 Allocate stock** · Must
*As an admin, I want to give several products to an employee in one step each morning, so that they can go and sell.*

- **Given** the shop has 100 Phone X, **when** I allocate 30 to Ravi, **then** the shop has 70, Ravi holds 30, an allocation number (ALC-000001) is shown, and the movement appears in stock history.
- **Given** the shop has 25 Samsung AC, **when** I try to allocate 30, **then** nothing is saved and the message says "Samsung AC: only 25 in the shop".
- If any line fails, **no** line is saved (all or nothing).
- The same product cannot appear twice in one allocation.
- Clicking "Allocate" twice, or a network retry, creates only one allocation.
- Inactive employees and inactive products cannot be chosen.
- **Given** Ravi still holds stock allocated yesterday, **when** I try to allocate to him today, **then** it is refused: "Record Ravi's return first" (BR-09).
- A second allocation on the **same day** is allowed and adds to what Ravi holds.
- A confirmation step shows the summary before saving.

**US-20 Cancel an allocation** · Should
*As an admin, I want to undo an allocation I made by mistake.*
- Allowed only before the employee's return is recorded, and only if they still hold all of it.
- A reason is required. Stock goes back to the shop; the original allocation stays visible, marked "Cancelled".

**US-21 Allocation list** · Must
- List with number, date, employee, number of products, total units, status.
- Filter by employee and date range; open one to see its lines.

**US-22 Record a daily return** · Must
*As an admin, I want to record what an employee brought back, so that shop stock is correct and I know what they sold.*

- The screen lists every product the employee holds, with the quantity.
- For each product I enter **unsold** (0 up to the held quantity). **Sold** = held − unsold is shown as I type.
- **Given** Ravi holds 30 Phone X and the shop has 70, **when** I record 8 unsold, **then** the shop has 78, Ravi holds 0, sold is recorded as 22, and a return number (RET-000001) is shown.
- After saving, the employee holds nothing.
- If the held quantities changed after I opened the screen (e.g. another admin allocated more), saving is refused and the screen reloads with current numbers.
- Clicking "Save" twice creates only one return.
- A confirmation step shows the totals before saving.
- A saved return cannot be edited (BR-13).
- The screen compares units sold with the sales the employee entered. A difference is a **warning**; saving is still allowed (BR-20).

**US-23 Return list** · Must
- List with number, date, employee, units held, unsold, sold.
- Open one to see each product's held, unsold, sold, and price.

### Epic G: Sales and payments (added 2026-12-23)

**US-26 Record a sale** · Must
*As an employee, I want to record each sale and how the customer paid, so that the owner knows where the money is.*
- I choose a product I hold, a quantity and one method: **Cash, UPI, Card or Bank transfer**.
- The amount is quantity × list price. I cannot change it.
- **Given** I hold 5 Phone X and already entered 4 sold, **when** I enter 2 more, **then** it is refused: "only 1 left to sell".
- If the price changed after I opened the form, saving is refused and the new amount is shown.
- Saving twice (double click, retry) records one sale.

**US-27 Cancel a wrong sale** · Must
- Only my own sale, with a reason, and only until the return that covers it is recorded.
- A cancelled sale stays visible, marked "Cancelled", and no longer counts.

**US-28 Amount received** · Must
*As an admin, I want to see the money received on a day.*
- The dashboard shows today's total and the amount per payment method.
- A Sales page shows any dates: totals per method, per employee, and every sale.
- An employee sees their own sales and totals, never another's.

### Epic F: Dashboards

**US-24 Admin dashboard** · Must
*As an admin, I want one screen with today's picture.*
- Number of active products; total units in the shop; number of active employees; total units with employees.
- **Employees who have not returned:** holding stock allocated on an earlier day.
- Low-stock products (up to 10, with a link to the full list).
- The last 10 stock movements.

**US-25 Employee home** · Must
*As an employee, I want to see what I hold and my history on my phone.*
- My current stock (product, quantity).
- My allocations and my returns (most recent first).
- My profile (read-only) and change password.
- Usable on a phone screen 360 pixels wide.

---

## 6. Business rules

> **What this section is:** rules that are always true, whichever screen is used. Stories refer to them by ID. In the design, each rule will be enforced in the code and, where possible, in the database too.

| ID | Rule |
|---|---|
| BR-01 | Stock quantities are whole numbers and can never be negative, anywhere. |
| BR-02 | Every change to stock is recorded as a stock movement at the same moment. A stock number never changes without its movement record. |
| BR-03 | Stock movements are permanent: never edited, never deleted. Mistakes are corrected with a new movement. |
| BR-04 | A product's quantity is its shop stock. It is never typed directly; it changes only through opening stock, receiving, adjustment, allocation, cancellation and returns. |
| BR-05 | A product is low stock when shop stock ≤ its low-stock level. |
| BR-06 | Inactive products cannot be allocated or received. A product with stock anywhere cannot be deactivated. |
| BR-07 | An employee holding stock cannot be deactivated. An inactive employee cannot log in or receive stock. |
| BR-08 | An allocation is all or nothing, and never takes more than the shop has. |
| BR-09 | An employee cannot receive a new day's allocation while holding stock from an earlier day. Extra allocations on the same day are allowed. |
| BR-10 | A daily return covers everything the employee holds. For each product, 0 ≤ unsold ≤ held, and sold = held − unsold. |
| BR-11 | After a daily return the employee holds nothing. |
| BR-12 | Each return line keeps the product's price at that moment. Later price changes do not change past records. |
| BR-13 | Saved allocations and returns cannot be edited. An allocation can be cancelled under the conditions of US-20. |
| BR-14 | Saving the same allocation, return, stock entry or sale twice (double click, retry) has the effect of saving it once. |
| BR-15 | Employees see only their own data, and can change only one thing: their own sales (US-26, US-27). The server enforces this, not just the screens. |
| BR-16 | Category and product names, logins and emails are unique ignoring capital letters. |
| BR-17 | An employee can never have more units entered as sold than they hold. |
| BR-18 | A sale keeps the list price of that moment. The amount is always quantity × that price. |
| BR-19 | A sale is never edited or deleted. It can be cancelled with a reason, until the return that covers it is recorded. |
| BR-20 | Entering a sale does not move stock; the admin's evening count does. If the two disagree, the return can still be saved and the difference stays visible. |

---

## 7. Non-functional requirements

> **What this section is:** *how well* the system must work. These are often forgotten by beginners and are what separates a demo from a product. Each one must be checkable.

### Security
| ID | Requirement |
|---|---|
| NFR-01 | Passwords are stored only as secure hashes (bcrypt or argon2), never readable. Minimum length 8. |
| NFR-02 | Every request is checked on the server for login, role and ownership (BR-15). |
| NFR-03 | Login is limited to 5 failed attempts per 15 minutes per login name. |
| NFR-04 | Sessions expire after 12 hours. A password reset or deactivation ends all of that user's sessions. |
| NFR-05 | In production, all traffic uses HTTPS. |
| NFR-06 | No passwords or secret keys in the source code or in Git. Secrets are never written to logs. |

### Data integrity
| ID | Requirement |
|---|---|
| NFR-07 | Each stock operation (allocation, return, receipt, adjustment, cancellation) either completes fully or changes nothing, even if the server crashes midway. |
| NFR-08 | Two admins working at the same moment can never cause stock to be counted twice or go negative. |
| NFR-09 | The database itself refuses negative stock and edits to stock history, even if the application has a bug. |
| NFR-10 | Money is stored exactly (decimal), never as a floating-point number. |

### Performance and capacity
| ID | Requirement |
|---|---|
| NFR-11 | Designed for up to 3 admins, 10 employees, 2,000 products and 500,000 stock movements. |
| NFR-12 | Any page or action responds within 2 seconds at that size, on a normal broadband connection. |
| NFR-13 | Lists are paginated; no screen loads unlimited rows. |

### Usability
| ID | Requirement |
|---|---|
| NFR-14 | The admin app works on a laptop screen and a phone; the employee view is designed for phones first (360 px wide). |
| NFR-15 | Actions that change stock show a confirmation summary before saving. |
| NFR-16 | Every error tells the user what went wrong and what to do, in plain words. Success is confirmed with a short message. |
| NFR-17 | Long operations show a loading state; buttons cannot be pressed twice while saving. |

### Reliability and operations
| ID | Requirement |
|---|---|
| NFR-18 | The production database is backed up daily; backups are kept 30 days; a restore is tested before go-live. |
| NFR-19 | A health check shows whether the server and database are working. |
| NFR-20 | Errors are logged with a request ID shown to the user, so a reported problem can be found in the logs. |

### Maintainability
| ID | Requirement |
|---|---|
| NFR-21 | Code is TypeScript in strict mode, organised in modules, with a README explaining how to run it. |
| NFR-22 | Every business rule (BR-xx) has at least one automated test. |
| NFR-23 | Database changes are made only through versioned migrations. |
| NFR-24 | The structure allows sales, payments and suppliers to be added later without rewriting stock handling. |

### Compatibility and locale
| ID | Requirement |
|---|---|
| NFR-25 | Works in current Chrome, Edge, Firefox and Safari, and Chrome/Safari on phones. |
| NFR-26 | English. Prices in Indian rupees (₹) with 2 decimals. Dates shown as DD-MM-YYYY, times in India Standard Time. *(Assumption A4: please confirm.)* |

---

## 8. Assumptions and constraints

> **What this section is:** things we believe but have not proven (**assumptions**), and limits we must live with (**constraints**). Writing them down means a wrong assumption gets caught early.

| ID | Assumption / constraint |
|---|---|
| A1 | One shop, one stock location. |
| A2 | Internet is available in the shop and for employees. |
| A3 | Products are tracked by quantity only. Variants (e.g. 128 GB vs 256 GB) are separate products. |
| A4 | The shop is in India (₹, IST, DD-MM-YYYY). |
| A5 | Prices are selling prices for reference; no billing happens in this system yet. |
| C1 | Built with React, Node.js, PostgreSQL and TypeScript (chosen at the start of the project). |
| C2 | Low-cost hosting; one developer (you) will maintain it. |

---

## 9. Decisions on open questions

> **What this section is:** decisions only the product owner can make. Each question had a proposed default. All were **accepted on 2026-12-21**, so they are now requirements.

| ID | Question | Decision |
|---|---|---|
| Q1 | Is the shop in India: ₹, IST, DD-MM-YYYY? (A4) | **Yes.** A4 is confirmed |
| Q2 | More than one admin account? | **Yes**, any number of admins |
| Q3 | Show the value of goods sold (sold × price) on returns and employee pages? | **Yes**, display only; no payment tracking |
| Q4 | Can employees see product prices? | **Yes** |
| Q5 | Login lasts 12 hours? | **Yes** |

---

## 10. Change log

> Requirements change after approval, as they do in Agile, but every change is recorded here.

| Date | Version | Change |
|---|---|---|
| 2026-12-21 | 1.0 | Approved. Q1–Q5 accepted as proposed |
| 2026-12-23 | 1.1 | Requested by the owner: employees record sales with a payment method, the owner sees the amount received per day. New: US-26 to US-28, BR-17 to BR-20. Changed: US-02, US-22, BR-14, BR-15, and Q3 (payments are now recorded) |
| 2026-12-24 | 1.2 | Requested by the owner: US-28 no longer lists sales that do not match the count on the dashboard. The warning while recording a return stays (US-22, BR-20) |
| 2026-12-24 | 1.3 | Requested by the owner: "Opening stock" is no longer a choice on the Receive stock page (US-15) |

## 11. What happens next

> **Traceability:** from now on, every design element, code module and test will name the requirement IDs it covers. For example, a test called `US-19: refuses allocation larger than shop stock` proves one acceptance criterion. At the end, we can show that every requirement has been built and tested.

Stage 1 is complete. Next is **Stage 2: Analysis and design** ([stage-02-design.md](stage-02-design.md)).
