# Stage 13: Testing

| | |
|---|---|
| Inputs | Every story and rule of [Stage 1](stage-01-requirements.md), the test plan in Stage 3 |
| Version | 1.0 |
| Date | 2026-12-24 |
| Status | **Approved by the product owner** on 2026-12-24 |

> **What is this stage?** Until now every part was tested on its own while it was built. This stage asks three other questions: do all parts work **together**, is it still **fast** after years of use, and is it what the **customer** needs? A computer can answer the first two. Only you can answer the third.

---

## 1. Your part: acceptance testing

Go through the [acceptance checklist](acceptance-checklist.md), about 30 minutes. Write down everything that is wrong or that you would like differently.

> **Verification or validation?** *Verification*: did we build it right, as written in the requirements? That is what automatic tests check. *Validation*: did we build the right thing? Requirements can be wrong too, and no test notices that. Your payment-method request was exactly this.

---

## 2. The kinds of tests we have now

| Kind | What it checks | How many | Speed |
|---|---|---|---|
| API and database | Each rule, each refusal, two people at the same moment | 365 | about 2 minutes |
| Website | Screens and number formatting, with a pretend server | 36 | seconds |
| **Browser (new)** | A whole day, real browser + real API + real database | 16 steps | about 1 minute |
| **Speed (new)** | Every screen with 500,000 stock movements | 24 | about 2 minutes |
| **By hand (new)** | Whether it suits the shop | the checklist | 30 minutes |

Many small tests and few big ones is on purpose (the *test pyramid*). A small test is quick and says exactly what broke. A browser test is slow and only says "somewhere here", but it is the only one that notices when two correct parts do not fit together.

---

## 3. The browser tests

```powershell
npm run test:e2e
```

```powershell
npm run test:e2e -- --headed
```

The second one lets you watch: two browser windows, the owner and Ravi, working by themselves.

[Playwright](https://playwright.dev) starts the system on its own ports (4300, 5300) and its own database (`electronics_e2e`), then tells one story from an empty shop to the next morning:

set up the shop → morning allocation → Ravi's first login → sales with four payment methods → a lost connection → a cancelled sale → the owner sees the money → evening return with a forgotten sale → next morning, somebody has not returned.

At the end, every stock number is compared with its history.

| File | Contains |
|---|---|
| `apps/e2e/playwright.config.ts` | Which browser, which ports, how to start the system |
| `apps/e2e/tests/shop-day.spec.ts` | The story |
| `apps/e2e/tests/helpers.ts` | Finding things by the words on the screen, as a person does |
| `apps/backend/scripts/e2e.ts` | The empty database, "a night passes", the final check |
| `apps/backend/scripts/lib/practice-database.ts` | Databases that may be thrown away; shared with the demo |

**The step to look at** is `BR-14: the connection drops after saving`. The server saves the sale, but the test throws the answer away, like a phone losing signal. Ravi presses Save again, and the money must be counted once.

On GitHub the same story runs in **Chrome, Firefox and WebKit** (the engine of Safari on iPhones) on every push.

---

## 4. What testing found

| Found | Fixed |
|---|---|
| **The last page of the stock history was too slow** with 500,000 movements: up to 2.3 seconds, the limit is 2 | Index on time + id; the page is found first, its rows read after. In the same comparison: 1.74 s before, 0.21 s after |
| Rules BR-04, BR-11 and BR-13 had no test naming them (NFR-22) | Tests added. `requirements.test.ts` now reads the IDs from the requirements and fails if one has no test |
| 12 checks "stock equals history" were calculated but **their answer was never looked at** | Now they are. All 12 were right |
| My new browser test sometimes cancelled the wrong sale, because it clicked before the list was refreshed | It now picks the sale by its text, as a person would |

The third one is worth remembering: **a test that cannot fail is worse than no test**, because it makes you feel safe. That is why we break the code on purpose.

**Sabotage:** five protections were broken in a separate copy, and the browser tests noticed all five: saving twice, an owner page open to employees, the previous-day rule removed, cancelled money still counted, a screen too wide for a phone.

---

## 5. Speed after years of use

```powershell
npm run test:speed
```

NFR-11 and NFR-12 promise: 2,000 products, 10 employees, 500,000 movements, and nothing takes longer than 2 seconds. This is more than two years of 10 employees each taking 20 products a day. The slowest answers on this computer:

| Screen or action | Slowest answer |
|---|---|
| Dashboard | 0.58 s |
| Stock history, sales only, last page | 0.35 s |
| Save a return of 20 products | 0.35 s |
| Save an allocation of 20 products | 0.29 s |
| Amount received over all years | 0.26 s |
| Every other screen | 0.23 s or less |

This is the API alone; the internet connection comes on top. The script is not part of the GitHub checks, because their computers vary too much in speed. Run it after changing a list or a report.

---

## 6. Known limits

- One story, not every combination. The combinations are tested at the API, where they are fast.
- WebKit is Safari's engine, not a real iPhone. Try your own phone once the system is online (Stage 15).
- Not tested: many people at once beyond what NFR-11 asks for.

---

## 7. Definition of Done

- [x] A whole shop day runs in real browsers, with money and stock worked out by hand
- [x] Every story and rule is named by a test, checked automatically
- [x] Speed promise measured at full size
- [x] Sabotage: the new tests notice broken code
- [x] Accepted by the product owner on 2026-12-24, after two changes: no list of sales that do not match on the dashboard, no "Opening stock" choice

---

## Next

Stage 14: review and CI. How professionals bring a change in: a branch, a pull request, a review, automatic checks that must be green before it can be merged.
