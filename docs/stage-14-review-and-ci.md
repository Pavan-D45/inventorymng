# Stage 14: Review and CI

| | |
|---|---|
| Inputs | The checks built in Stages 4 and 13; [Stage 3](stage-03-architecture.md), section 9.2 |
| Version | 1.0 draft |
| Date | 2026-12-26 |
| Status | **Awaiting review by the product owner (you)** |

> **What is this stage?** Until now every change went straight into `main`. That is fine for one person learning; it is not fine once a shop depends on the program. From now on a change must pass two gates before it becomes official: **a person reads it** and **a computer tests it**. CI means *continuous integration*: bringing changes together often, with automatic checks each time.

---

## 1. The new way of working

```
main      ●────────────────────●  always works, always ready for the shop
           \                  /
branch      ●──●──●──────────●    one change, one name
                  │  │
                  │  └ review: someone reads "Files changed"
                  └ pull request: the 4 checks start by themselves
```

| Step | Command or button |
|---|---|
| 1. Start from the latest `main` | `git switch main`, then `git pull` |
| 2. Make a branch | `git switch -c feat/short-name` |
| 3. Work, then save | `git add -A`, then `git commit -m "feat: what changed"` |
| 4. Send it to GitHub | `git push -u origin feat/short-name` |
| 5. Open the pull request | GitHub shows a yellow bar: **Compare & pull request** |
| 6. Read it, wait for green, merge | **Merge pull request**, then **Delete branch** |
| 7. Tidy up at home | `git switch main`, `git pull`, `git branch -d feat/short-name` |

Something red, or a comment to answer? Commit on the same branch and push. The pull request updates itself and the checks start again.

Your first one was [pull request 1](https://github.com/Pavan-D45/inventorymng/pull/1), the login page.

---

## 2. What was built

| What | Where | Why |
|---|---|---|
| Pull request template | `.github/pull_request_template.md` | Every description answers the same questions: what, why, what to look at |
| Browsers kept between runs | `.github/workflows/ci.yml` | One Firefox install took 11 of the 15 minutes allowed. A slow download must not make good code look broken |
| Rule on `main` | GitHub settings, section 3 | Without it, "never merge while red" is only a promise |

### The four checks

| Check | What it proves |
|---|---|
| `check` | Formatting, code rules, types, all backend and web tests on a real PostgreSQL, the build, and no known serious security hole in the packages we use |
| `browser (chrome)`, `browser (firefox)`, `browser (webkit)` | A whole shop day, clicked through in that browser |

They run on a new, empty machine each time. That catches "it works on my computer": a file you forgot to commit, or a setting only you have.

---

## 3. You: protect `main` (about 5 minutes)

Only the owner of the repository can do this. **Merge or close the open pull requests first**, so that nothing gets stuck.

1. On GitHub, open the repository, then **Settings → Rules → Rulesets → New ruleset → New branch ruleset**.
2. **Ruleset name:** `protect main`. **Enforcement status:** `Active`.
3. **Target branches → Add target → Include default branch.**
4. Leave **Restrict deletions** and **Block force pushes** ticked. They stop anyone from deleting `main` or rewriting its history.
5. Tick **Require a pull request before merging**. Leave **Required approvals** at `0`: GitHub does not let you approve your own pull request, so `1` would lock you out while you work alone.
6. Tick **Require status checks to pass**. With **Add checks**, add these four: `check`, `browser (chrome)`, `browser (firefox)`, `browser (webkit)`.
7. Leave the **Bypass list** empty, so that the rule also counts for you. Press **Create**.

**How to see that it works:** a direct push to `main` is now refused, and a pull request with a red check has no working merge button.

**When a second developer joins:** change Required approvals to `1`.

---

## 4. How to review

Read the description first, then "Files changed". Ask in this order; the first ones matter most.

1. **Is it right?** What happens with 0, with nothing filled in, when two people do it at once, when the connection drops?
2. **Is it safe?** Can an employee reach it who should not? Is every input checked on the server?
3. **Is it tested?** Would a test fail if this line were wrong?
4. **Can I understand it?** If you must ask, the next person must too.
5. **Is it only one change?** A small pull request gets read; a large one gets a tired "looks fine".

Leave spaces, commas and unused code to the `check` job. That is why it exists.

Write about the code, not the person, and say how strongly you mean it: *"This must change: an employee can see the total here"* or *"Small idea, your choice: a shorter name"*.

---

## 5. Known limits

- Working alone, nobody else approves your changes. The checks still count, and reading your own change on GitHub finds more than you expect.
- A saved browser is kept separately for each pull request until `main` has made its own copy. The first run after a new Playwright version is therefore slow once more.
- The checks run when something changes. A security hole found later in a package we already use is noticed at the next change; watching for that belongs to Stage 16.

---

## 6. Definition of Done

- [x] Pull request template
- [x] Browsers kept between runs
- [ ] **You:** merge pull request 1 (login page) and the pull request of this stage
- [ ] **You:** switch on the rule on `main` (section 3)
- [ ] Proof: a direct push to `main` is refused

---

## Next

Stage 15: deployment. Putting the system on the internet, with HTTPS, a practice copy next to the real one, and backups that we have really restored once.
