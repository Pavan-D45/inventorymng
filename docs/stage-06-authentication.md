# Stage 6: Authentication

| | |
|---|---|
| Inputs | Stage 1 (US-01…04, NFR-01…06), Stage 2 section 5.1, Stage 3 auth design and ADR-07 |
| Version | 1.0 draft |
| Date | 2026-12-22 |
| Status | **Awaiting review by the product owner (you)** |

> **What is this stage?** The first **vertical slice**: one feature built through every layer (route → validation → controller → service → database) and tested end to end. Authentication comes first because every later feature depends on knowing *who* is asking and *what they may do*.
>
> **How we built it: tests first.** We turned the acceptance criteria of US-01…04 into 31 failing tests, *then* wrote the code until they passed. This is test-driven development (TDD) in its simplest form.

---

## 1. Authentication vs authorisation

| | Question | Failure | HTTP status | Our code |
|---|---|---|---|---|
| **Authentication** | *Who are you?* | Not logged in / bad token | **401** | `authenticate()` |
| **Authorisation** | *Are you allowed to do this?* | Logged in, wrong role | **403** | `requireRole('ADMIN')` |

A common beginner mistake is mixing the two. 401 means "I don't know who you are"; 403 means "I know who you are, and the answer is no".

---

## 2. The endpoints

All under `/api/v1/auth`. See also the Postman folder "Auth (Stage 6)".

| Method and path | Who | What |
|---|---|---|
| `POST /login` | anyone | Exchange login + password for a token |
| `GET /me` | any signed-in user | Who am I, and must I change my password |
| `POST /change-password` | any signed-in user | Needs the current password; returns a fresh token |
| `POST /logout` | any signed-in user | Acknowledged; the device discards its token |
| `POST /logout-all` | any signed-in user | Every token issued so far stops working |

**Login request and response**

```json
POST /api/v1/auth/login
{ "login": "owner", "password": "…" }

200 OK
{
  "token": "eyJ…",
  "expiresAt": "2026-12-23T08:00:00.000Z",
  "user": { "id": "…", "login": "owner", "role": "ADMIN",
            "mustChangePassword": false, "employee": null }
}
```

Later requests send the token in a header: `Authorization: Bearer eyJ…`

---

## 3. How it works

### 3.1 Passwords (NFR-01, NFR-06)

> **Never store a password.** Store a *hash*: a one-way scramble. To check a login, hash what was typed and compare. If the database leaks, the passwords still cannot be read back.

- Algorithm **argon2id**, the current recommended choice. It is deliberately slow and memory-hungry (about 19 MiB per hash), so an attacker guessing millions of passwords pays dearly.
- Each hash contains its own random **salt**, so two users with the same password have different hashes.
- Library: `@node-rs/argon2`: fast native code that ships pre-built, so installing it needs no compiler.
- The hash is never returned by the API (a test checks the login response does not contain it).

### 3.2 Tokens (ADR-07)

After a successful login the server hands out a **JWT** (JSON Web Token): a small signed note saying *"user X, role R, token version V, valid until T"*.

- Signed with HS256 using `JWT_SECRET`. Anyone can *read* a token; nobody can *change* it without breaking the signature.
- Lasts **12 hours** (NFR-04).
- Verification pins the algorithm, issuer and audience, so a token from somewhere else or signed a different way is refused. A test forges a token with another secret and one that has expired.

### 3.3 The server checks the database on every request

The token is only a claim. On **every** request `authenticate()` reloads the user and checks:

1. the token is genuine and not expired;
2. the user still exists and is active (and, for employees, the *employee* is still active);
3. the token's **version** equals the user's current `token_version`.

Why? Tokens cannot be recalled once issued. The version number is the recall mechanism: raise it and every older token dies at once. That is how "log out everywhere", password change, and later "admin resets a password" work. The cost is one small query per request, trivial for a shop.

### 3.4 Lockout (NFR-03)

- A wrong password adds 1 to `failed_login_count`. The increment happens **inside the database in one step**, so two simultaneous wrong attempts cannot both read "4" and both write "5".
- The 5th failure sets `locked_until` to now + 15 minutes and restarts the count.
- While locked, even the **correct** password is refused with `429 ACCOUNT_LOCKED` and the answer says how many seconds remain.
- A correct login resets the count. After 15 minutes the user may try again.

### 3.5 No information leaks (the "same answer" rule)

Unknown login, wrong password and inactive account all return the **same** `401 INVALID_CREDENTIALS` with the **same** message, so an attacker cannot discover which logins exist.

*Timing leaks too:* checking a real user costs about 30 ms of hashing, so an instant "unknown login" reply would give the game away. For unknown logins we hash against a decoy anyway, so both paths take about the same time.

### 3.6 Forced password change (US-03)

If an admin resets a password, the account has `must_change_password = true`. That user can log in, but `authenticate()` answers `403 PASSWORD_CHANGE_REQUIRED` everywhere except `/me`, `/change-password` and the logout routes. Changing the password clears the flag, bumps the token version (all other sessions end), and returns a fresh token.

### 3.7 Logout (US-04)

A token cannot be revoked individually, because the server keeps no list. So:
- **`/logout`**: the app throws away its copy. Acknowledged with 204.
- **`/logout-all`**: raises the version; every device is signed out. (Use it after losing a phone.)

Both are honest about what they do. The remaining risk, a stolen token working until it expires, is bounded by the 12-hour limit (accepted in Stage 3).

---

## 4. The code, file by file

```
apps/backend/src/modules/auth/
  password.ts          hashPassword, verifyPassword, decoy for timing
  token.ts             signToken, verifyToken (jose)
  auth.schema.ts       zod shapes of the requests
  auth.types.ts        AuthContext, and adds req.auth to Express
  auth.service.ts      login, lockout, resolveToken, getMe, changePassword, logoutEverywhere
  auth.middleware.ts   authenticate(), requireRole()
  auth.controller.ts   reads request, calls service, writes response
  auth.routes.ts       URL table
apps/backend/scripts/create-admin.ts   creates the first admin
apps/backend/tests/auth.test.ts        31 acceptance tests
apps/backend/tests/helpers/guarded-app.ts   tiny app to test the role guard
packages/shared/src/api.ts             AuthUser, LoginResponse, ChangePasswordResponse
```

**The layers in action** (this is the pattern every later feature copies):

| Layer | File | Allowed to | Not allowed to |
|---|---|---|---|
| Routes | `auth.routes.ts` | map URLs to controllers, attach guards | contain logic, touch the database |
| Controller | `auth.controller.ts` | parse the request (zod), shape the response | contain rules, touch the database |
| Service | `auth.service.ts` | rules and database access | know about `req` / `res` |

ESLint enforces the right-hand column (Stage 4), so the structure cannot erode by accident.

### New configuration: `JWT_SECRET`

A new required setting, at least 32 characters. **Whoever knows it can forge a login for anyone**, so it:
- lives only in `.env` (never in Git), different on every machine and in production;
- is validated at startup (a short or missing one stops the server with a clear message);
- was generated for your `.env` automatically; you never needed to see it. Tests and CI use their own throw-away values.

---

## 5. Tests: acceptance criteria become checks

31 new tests, mapped to the stories. Examples:

| Story | Test |
|---|---|
| US-01 | Logs in with correct login and password · ignores capitals in the login · same answer for wrong password, unknown login and inactive account · missing field → validation error |
| NFR-03 | Locks after 5 wrong in a row, **even for the right password** · not after 4 · correct login resets the count · lets in again after 15 minutes · lock lasts about 15 minutes |
| US-02 | Employee logs in with their employee details · inactive employee refused · employee token refused on an admin route (403) · admin token allowed |
| Tokens | No token, garbage token, wrong secret, expired token, deactivated account: all 401 |
| US-03 | New password works, old does not · needs correct current password · min 8 · must differ · other sessions end, this one continues · forced-change flow |
| US-04 | Log out everywhere kills all tokens · new login afterwards works |

### Did the tests really test anything? (mutation check)

A test that passes tells you nothing unless you know it *can* fail. After the tests went green I deliberately broke the code (lockout at 6 attempts; ignoring the token version) and ran them again: **4 tests failed**, naming exactly the broken rules. Restored, all 31 pass. Professionals call this *mutation testing*; we did it by hand once.

**Totals:** 80 tests, all passing; format, lint, types, `npm audit` (0 vulnerabilities) all clean. We also started the real server with your `.env` and called it: health OK, a bad login answers `INVALID_CREDENTIALS`, no token answers `UNAUTHORIZED`.

---

## 6. Create your first admin

There is deliberately no default password and no admin in the seed (a password committed to Git is a password everyone has). You create the admin yourself, **in your own terminal**, with a hidden prompt:

```powershell
npm run admin:create -- owner
```

It asks for the password twice; nothing is shown as you type, and it is never stored anywhere except as a hash in the database. **Do not paste the password into this chat.** Choose one you have not used elsewhere.

Then try it with Postman: import the updated collection, run **Auth → Login** (type your password into the body just for that request, don't save it), then **Who am I**. The Login request saves the token automatically for the following requests.

---

## 7. Security checklist for this stage

| Threat | Defence |
|---|---|
| Stolen database | Passwords are argon2id hashes |
| Guessing passwords | Slow hashing + lockout after 5 failures |
| Finding out which logins exist | Same answer and about the same time |
| Forged token | HS256 signature, pinned algorithm, issuer and audience |
| Stolen token | 12-hour life; "log out everywhere"; checked against the database each request |
| Employee calling admin functions | `requireRole('ADMIN')` → 403 (admin routes in later stages use it) |
| Employee seeing others' data | Identity comes from the token, never from the URL (`/me/…`, Stage 12) |
| Secrets in Git | `.env` ignored; `JWT_SECRET` validated at startup |
| Passwords in logs | Request bodies are not logged |

**Known limits (deliberate, to revisit):** no rate limit per IP address (only per login), no two-factor login, tokens in browser storage (XSS risk mitigated later by the web app's strict content policy). Reasonable for a single shop; noted for after the MVP.

---

## 8. Definition of Done

- [x] Acceptance criteria of US-01…US-04 expressed as tests, written first
- [x] 80 of 80 tests pass; deliberate sabotage was caught
- [x] Format, lint (layering rules), types, audit clean
- [x] Real server booted and answered correctly
- [x] Postman requests added
- [x] No secret committed; `JWT_SECRET` documented and validated
- [x] Documented and committed
- [ ] **You:** create your admin with `npm run admin:create -- owner` and try it in Postman

## 9. Next

On approval: **Stage 7, Catalogue (categories and products)**, our first admin CRUD feature: list with search/paging, create, rename, deactivate with the "category in use" rule (US-05…09), using `authenticate()` and `requireRole('ADMIN')` for the first time on real routes.
