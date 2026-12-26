# Truepane

A Stellar smart wallet that only pays what you actually saw: the browser shows the payment, and the contract checks it.

Built for **Stellar Hacks: Full Orbit** (submission deadline: 2026-12-29 21:00 Europe/Paris (UTC+1)), targeting: Open track (single track).

These rules apply to everyone. A session started by the owner also follows [Owner's sessions](#owners-sessions), at the end.

## Project context

- **Roadmap**: [`docs/roadmap.md`](docs/roadmap.md), the task breakdown. Work only on your task; update its row in your own pull request.
- **Detailed rules**, read only when your task needs them:

| Read | When your task... |
|---|---|
| [`docs/agents/secrets.md`](docs/agents/secrets.md) | touches config, environment variables, keys, auth, payments, wallets, CORS or frontend variables |
| [`docs/agents/deployments.md`](docs/agents/deployments.md) | touches hosting, `.github/workflows/pages.yml`, CI deploys, or merges to `main` during the hackathon |
| [`docs/agents/docs.md`](docs/agents/docs.md) | changes behavior, setup, architecture, env vars, folders or a public API (it says which doc to update), or edits the README |
| [`docs/agents/hygiene.md`](docs/agents/hygiene.md) | adds files, dependencies or folders, or before opening a pull request |
| [`docs/agents/branches.md`](docs/agents/branches.md) | starts, merges or syncs a branch |
| [`docs/agents/review.md`](docs/agents/review.md) | is a review, or needs one |
| [`docs/agents/ui.md`](docs/agents/ui.md) | builds or changes anything a user sees (pages, components, forms, copy, styles) |

## Repository layout

| Folder | Role | Language |
|---|---|---|
| `soroban/` | smart account contracts | Rust |
| `web/` | wallet web app | TypeScript |
| `contracts/` | example data tested by both sides | JSON |
| `scripts/` | testnet replay and lifetime checks | JavaScript |

One component per folder, created by its own task; the folder name is the commit scope.

## Stack and commands

- Stack: Rust (soroban-sdk 28, to match stellar CLI 28.1; checked on testnet), TypeScript, static web app (Vite), Secure Payment Confirmation, Stellar testnet
- `web/` (Node 22.12 or later), from the repository root:
  - Install: `npm --prefix web ci`
  - Run: `npm --prefix web run dev`, then open <http://localhost:5173>
  - Check: `npm --prefix web run lint`, `npm --prefix web run typecheck`, `npm --prefix web test`, `npm --prefix web run build`
- `soroban/` (Stellar CLI 28.1; Rust 1.91 or later with the `wasm32v1-none` target), from that folder:
  - Check: `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked`
  - Build: `stellar contract build --locked`
- `scripts/` (Node 22.12 or later), from the repository root:
  - Install: `npm --prefix scripts ci`
  - Run on testnet: `npm --prefix scripts run replay`, `npm --prefix scripts run lifetimes`
  - Check: `npm --prefix scripts run lint`, `npm --prefix scripts test`

## Rules

### Language

Everything in the repository is in **English**: code, identifiers, comments, commits, docs, README, issues, pull requests.

### Commits

[Conventional Commits](https://www.conventionalcommits.org/), enforced by `.githooks/commit-msg`: `<type>(<scope>): <subject>`, types `feat fix docs style refactor perf test build ci chore revert`, imperative lowercase subject, no trailing period, 72 characters max. One logical change per commit; every commit builds. Never `--no-verify`: if a hook blocks by mistake, tell the user.

### Branches and pull requests

**Never commit or push to `main`** (the hooks block it). Full rules: [`docs/agents/branches.md`](docs/agents/branches.md).

- A feature lives on `feature/<name>`; each task branches from it (`feat/<name>-<task>`) and returns by a squash-merged pull request. The roadmap names both.
- A finished feature goes to `main` in one pull request, after a full review by a separate agent.
- A pull request is merged only when CI is green and no required review has a blocking finding left. Never during the merge freeze.

**CI.** Every pull request must pass the `ci` check before merging. Never disable a job, skip a test or loosen a lint rule to make it pass; fix the cause or tell the user.

### Process level

This project runs at the **light** level.

**`light`**: one branch per task, merged into its feature branch. A separate review is required only for PRs touching secrets, auth, payments, transactions or smart contracts, or changing more than about 300 lines. Review comments do not block the merge; blocking findings must be fixed.

### Crunch mode

Crunch mode starts at **2026-12-29 09:00 Europe/Paris**, the merge freeze at **2026-12-29 20:30 Europe/Paris**, the deadline is **2026-12-29 21:00 Europe/Paris (UTC+1)**. Check `date` at the start of every session.
- **Crunch:** no new features, no refactoring; only demo-path fixes, deliverables and docs, on small `hotfix/<topic>` PRs. Review limited to demo-breaking bugs and secrets (the user's approval replaces it if time is short). Non-blocking comments get "Deferred until after the hackathon" and are resolved.
- **Freeze:** nothing is merged unless the user asks for that specific change.

### Always

- No secret in code, tests, docs, comments, commits or logs: environment variables only, listed in `.env.example`. If one is committed or exposed, stop and tell the user at once.
- Comments explain why, not what; no commented-out code, no vague `TODO`; public functions have a docstring.
- Source files stay at 300 lines at most, tests and stylesheets at 500; the other code quality rules are in [`docs/agents/hygiene.md`](docs/agents/hygiene.md). No personal path (`/Users/<name>/...`, `/home/<name>/...`) in any file: this file is public.
- Docs are updated in the same pull request as the change (`docs/agents/docs.md` says which).
- No scratch files, dead code or template leftovers.

## Owner's sessions

**Contributors can skip this section.** It is for the Claude Code sessions that enzoblain starts: the project note, `/pilot` and `/scout-audit` exist only on the owner's computer.

- Talking to the user (chat, questions, reports) is always in **French**.
- **Project note** (Obsidian vault, in French): `~/Obsidian/Hackathons/Événements/2026-12-29 Stellar Hacks Full Orbit 2/Projet.md`. Scope, plan, demo script, submission checklist, decision log. When your work decides something about scope, stack, architecture, tracks or way of working, add a French line to its decision log (`- YYYY-MM-DD — décision — raison`, with the PR number) and update the part of the plan it changes. It is outside the repository: nothing to commit.
- A session handles **exactly one task**: a roadmap row, a review or an audit. A session started by the pilot (`/pilot`) has its task confirmed; otherwise propose the next ⬜ task whose dependencies are ✅ and wait for confirmation.
- Read this file, the project note, the roadmap, and only what the task needs.
- Work outside the task (another feature, a bug elsewhere) goes to a new session: say so and hand it off. Review fixes for this task are part of it.
- **End** once the pull request is open and its checks have run; do not start the next task. Report: PR number, CI result, what was done, how it was tested, anything uncertain. Without the pilot, suggest `/pilot` for the next task.
- Nothing lives only in the conversation: what the next session needs goes in the PR body, the roadmap row or the decision log.
- Parallel sessions on one machine each use their own git worktree.
- Merging is autonomous under the conditions of [Branches and pull requests](#branches-and-pull-requests).
- `/scout-audit` reviews the whole project before submission.
