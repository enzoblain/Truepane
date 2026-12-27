# Roadmap

Who builds what, and when, until the Stellar Hacks: Full Orbit submission. Every agent picks its task here and works only on it.

Last updated: 2026-12-27. All times are Europe/Paris (UTC+1). Days are targets.

## Who is who
| Person | Role | Time zone | Owns (folders) |
|--------|------|-----------|----------------|
| enzoblain | Decisions, device tests, accounts, submission | Europe/Paris | everything |

## Milestones
| When | Milestone | Status |
|------|-----------|--------|
| Dec 25 | T1: riskiest assumption tested, go or no-go | Go: signed text confirmed in Chromium code. The real dialog followed on Dec 27 (T1b) |
| Dec 28 | End-to-end demo on testnet | ✅ Dec 25, with automatic approval ([evidence](testnet.md#hacked-page-demo)) |
| Dec 28 | README, evidence and submission text | ✅ Dec 25 |
| Before Dec 29, 09:00 | T1b and T3b: a person uses the real dialog ([guide](device-test.md)) | ✅ Dec 27 ([result](dialog-spike.md#result)) |
| Dec 29, 09:00 | Crunch start | |
| Dec 29, 20:30 | Merge freeze | |
| Dec 29, 21:00 | Submission deadline | |

## Shared groundwork (blocks everything else)
| # | Task | When | Depends on | Branch | Files | Done when | Status |
|---|------|------|------------|--------|-------|-----------|--------|
| T1 | **UI** Repository skeleton, CI, and a page that opens the real payment dialog and records what is signed (hard) | Dec 25 | — | `feat/skeleton` | /, web/ | The page registers a passkey, opens the dialog for three payees and verifies the result; docs/dialog-spike.md holds the expected text layout, the provisional format and the test steps; UI skills from docs/agents/ui.md applied, ux-audit clean | ✅ |
| T1b | User test in Chrome: capture real dialog samples ([steps](device-test.md), enzoblain, needs a fingerprint). Blocks no task: T2 starts with generated signatures | When Chrome is available | T1 | `docs/dialog-samples` | docs/dialog-spike.md, contracts/ | The result table of docs/dialog-spike.md is filled in from the exported samples, and the payee format is final | ✅ |
| T1c | Publish the static site on GitHub Pages from `main` | Dec 25 | T1 | `ci/pages` | .github/, web/, docs/ | A push to `main` deploys `web/` to https://enzoblain.github.io/Truepane/ and every asset and link works under that path | ✅ |
| T1d | Shared test samples signed by real Chromium code, with automatic approval. Does not replace T1b | Dec 25 | T1, T2 | `test/wallet-chromium-samples` | contracts/, soroban/, web/src/spc/, docs/ | The contract and the web app accept the captured samples and refuse them for another amount or payee; docs/dialog-spike.md says what this proves and what it does not | ✅ |

## Track A — build · enzoblain
Features, each merged into `main` when finished: `feature/wallet` (T2, T3); `feature/attacks` (T4, T5). T1, T1c and T6 go straight to `main`.

| # | Task | When | Depends on | Branch | Files | Done when | Status |
|---|------|------|------------|--------|-------|-----------|--------|
| T2 | Smart account contract: display check, default deny, contacts, recovery (hard) | Dec 26 | T1 | `feat/wallet-account` | soroban/, contracts/ | Tests use generated signatures in the layout of docs/dialog-spike.md (captured samples once T1b is done) and refuse: wrong amount, wrong payee, other call, two transfers, approve, plain passkey, replay, lookalike contact names, altered instrument | ✅ |
| T3 | **UI** Wallet web app: create account, pay, contacts (hard) | Dec 27 | T2 | `feat/wallet-web` | web/ | The app creates a wallet, adds a contact and pays on testnet through its own pages, with the browser's automatic test approval (docs/testnet.md); UI skills from docs/agents/ui.md applied, ux-audit clean | ✅ |
| T3b | First payment with the real dialog on testnet ([steps](device-test.md#t3b-a-first-real-payment), enzoblain, needs a fingerprint). Can be done with T1b | When Chrome is available | T3 | `docs/first-payment` | docs/testnet.md | A payment approved by a person in the real dialog lands on testnet, and its transaction is in docs/testnet.md | ✅ |
| T4 | **UI** Hacked-page switch and ordinary passkey account for comparison | Dec 27 | T3 | `feat/attacks-hacked-page` | web/, soroban/plain/ | On testnet, with links: a lying dialog is refused by Truepane's contract, an honest one shows the theft (and pays if confirmed), and the ordinary account loses the same money; UI skills from docs/agents/ui.md applied, ux-audit clean | ✅ |
| T5 | Replay script for people without the dialog (hard) | Dec 28 | T2 | `feat/attacks-replay` | scripts/ | One command replays every case on testnet and says clearly that its signatures are generated | ✅ |

## Code quality
Small refactors with no change of behavior. They belong to no feature and go straight to `main`, one pull request each.

| # | Task | When | Depends on | Branch | Files | Done when | Status |
|---|------|------|------------|--------|-------|-----------|--------|
| T7 | Split the replay script and the stylesheet, share what the web app and the scripts had twice (#16) | Dec 26 | T5 | `refactor/scripts-split` | scripts/, web/src/shared/, web/src/styles/, contracts/, docs/ | `scripts/` and the stylesheets are within the size limits; the replay passes from a clean clone; the pages look the same | ✅ |
| T8 | Split the wallet contract (#17) | Dec 26 | T2 | `refactor/wallet-contract-split` | soroban/ | The contract's source files are within the size limits, and the build gives the same WebAssembly hash as before | ✅ |
| T9 | Split the long files of the web app: `web/src/ui/wallet.ts` and `web/src/wallet/chain.ts` (#18), `web/demo/main.ts` (#19). `web/index.html` stays whole, for the reason given in #18 | Dec 27 | T7 | `refactor/web-split`, `refactor/demo-split` | web/ | Each of these files is within the size limits, or the pull request says why `index.html` is not; tests of the wallet and demo screens cover the main path, an error and a reload during an action; wallets already in a browser still open | ✅ |
| T10 | CI checks file sizes and the hashes of the two published contracts (#20). HTML is counted since T14 | Dec 28 | T8, T9 | `ci/size-and-hashes` | .github/, docs/ | CI fails when a file is over its limit, or when the build of `soroban/wallet` or `soroban/plain` no longer gives the hash in docs/testnet.md | ✅ |
| T12 | Tests, dependency audit and docs that the quality review found missing (#22) | Dec 26 | T10, T11 | `test/quality-gaps` | web/ and soroban/ (tests), contracts/, .github/, docs/, AGENTS.md, CLAUDE.md | Removing an event, the renewal of the lifetime, or what a browser prompt is asked breaks a test; the entry page, the recovery key, the ordinary account and the dialog test page have tests; the name rule has shared examples; CI audits the dependencies; both contract hashes are unchanged | ✅ |
| T13 | One payment cycle for the wallet page and the demo, a table for the checks of an assertion, and the small rules that were repeated (#23) | Dec 26 | T12 | `refactor/quality-duplicates` | web/, README.md, AGENTS.md, docs/roadmap.md | Both pages lock, check, record, send and conclude through one function, in the same order as before; breaking any of these steps fails a test; every earlier test passes | ✅ |
| T14 | Share the calls that `web/` and `scripts/` both built, and split `web/index.html` (#24) | Dec 26 | T12 | `refactor/shared-calls` | web/, scripts/, .github/, docs/ | Transactions, encoded values and constructor arguments have one implementation, and authorizations have shared examples; the replay passes from a clean clone; the served pages are identical; CI counts HTML files and none is over the limit | ✅ |
| T16 | Tests for the two script commands, and types checked in `scripts/` and in all of `web/` (#29) | Dec 26 | T14 | `test/scripts-entry-points` | scripts/, web/e2e/, web/tsconfig.json, .github/, AGENTS.md, docs/roadmap.md | Changing an exit code or ignoring an option of either command, or changing the order of the replay's steps, fails a test that needs no network; CI checks the types of `scripts/`; both commands pass on testnet | ✅ |
| T17 | Last duplicates and long functions of the web app that the quality audit found: checks of the payment form, shared test helpers, public signature vectors (#30) | Dec 26 | T13 | `refactor/web-audit-leftovers` | web/, scripts/src/errors.mjs, README.md, docs/roadmap.md | The tests written for the payment form before its split still pass unchanged; cancelling a recovery is tested for a double click and a reload; the signature conversion passes public vectors; the pages look and behave the same | ✅ |
| T18 | One file for form fields and one for the refusals of the demo; the review remarks of #30; the longest line of the dialog in the test guide (#31) | Dec 27 | T17 | `refactor/web-file-splits` | web/, README.md, docs/ | The pages look and behave the same; the encodings that `derToRaw` tolerates are pinned by a test; the guide opens `Remove contact` with a 16-character name | ✅ |
| T20 | Gaps a judge found: security settings and limits that no test covered, repeated test helpers, comments that claimed more than the contract knows, a first automatic run on the public site, a dialog announced for a stranger still waiting (#33) | Dec 27 | T18, T19 | `test/judge-gaps` | web/, scripts/, soroban/ (tests and comments), README.md, AGENTS.md, docs/ | Removing a security setting or moving a limit by one unit fails a test, or the pull request says why it cannot; both contract hashes are unchanged; docs/testnet.md cites the run on the public site and says that no person approved it; the test guide is still exact | ✅ |

## Assembly and submission
| # | Task | When | Depends on | Branch | Files | Done when | Status |
|---|------|------|------------|--------|-------|-----------|--------|
| T6 | README, browser support, limits, evidence table, live link | Dec 28 | T4, T5 | `docs/submission` | README.md, AGENTS.md, docs/, web/ (texts) | Every claim links to a file or a transaction; a clean clone runs with one command; a final `vectorlab-ux-skills:ux-audit` of every screen has no open finding | ✅ |
| T15 | Test guide that decides on cut addresses and long names (#26). README and submission open with the attack, for whom and why it is new; claims checked at their source; section for wallet teams; stale sentences | Dec 26 | T6 | `docs/device-test-guide`, `docs/pitch-and-guide` | docs/, README.md, AGENTS.md, web/ (texts), soroban/ and scripts/ (commands in texts) | Each claim links to a source that says it; every admission of a limit is kept; the README is not longer than before | ✅ |

## Fixes
Defects found by the reviews. They go straight to `main`, one pull request each.

| # | Task | When | Depends on | Branch | Files | Done when | Status |
|---|------|------|------------|--------|-------|-----------|--------|
| T11 | Two tabs never send the same payment, on the demo or the wallet page (#21) | Dec 26 | T9 | `fix/demo-two-tabs` | web/, docs/roadmap.md | A second tab gets a message and no dialog while another one pays, and after the same payment was sent elsewhere; tested for both accounts, and in two real tabs; the tests that the reviews of #18 and #19 asked for exist | ✅ |
| T19 | What a first reader could not follow: what the demo's dialog is really asked to show, where to read error 147, the recovery path in the submission, and small inexact texts (#32) | Dec 27 | T15, T18 | `docs/first-reader-fixes` | README.md, docs/, web/ (texts), soroban/README.md | The demo says before the dialog whether it is asked to show Karim's name or his address, tested for both; the submission says how recovery works; every admission of a limit is kept; the test guide is still exact | ✅ |
| T21 | Defects a reader of the code found: a second click that unlocked the demo, a corrected recovery address ignored or hidden, test USD issued twice, a promised check that does not exist, an old balance after a payment, samples lost between two tabs, an example payee gone from testnet (#34) | Dec 27 | T20 | `fix/code-reader` | web/, scripts/, docs/roadmap.md | Each defect has a test that failed before its fix; closing a review during an approval, opening a typed wallet, the icon and the three built pages are tested; stored wallets and samples still open; the end-to-end run passes on testnet; the test guide is still exact | ✅ |
| T22 | A stale tab no longer writes over what another one stored: a finished wallet, its transactions, or the demo's results. Labels, progress and focus after a failure or a closed review, and tests that a break did not fail (#35) | Dec 27 | T21 | `fix/two-tabs` | web/, docs/roadmap.md | Each defect has a test that failed before its fix; each added test fails when what it covers is broken; stored wallets still open; the end-to-end run passes on testnet; the test guide is still exact | ✅ |

## Crunch mode (from Dec 29, 09:00)
- Only demo-path fixes on `hotfix/...` branches; merge freeze at 20:30; submission at 21:00.

## Interface tasks
Tasks marked **UI** follow [docs/agents/ui.md](agents/ui.md). Load these skills with the Skill tool before writing code: `vectorlab-ux-skills:defaults`, `vectorlab-ux-skills:anti-slop`, `ui-ux-behaves:ui-ux`, plus the ones listed there for the component. Load `vectorlab-ux-skills:page-patterns` before any new page. Run `vectorlab-ux-skills:ux-audit` before opening the pull request.

## Parallel-work rules
- One root folder per component. Smart contracts live in `soroban/`; `contracts/` holds the example data exchanged between components, tested from both sides.
- The task that creates a component adds its CI job in the same pull request and lists it in the `needs` of the final `ci` job.
- One task = one Claude Code session, in its own worktree.
- Two tasks run at the same time only if their files do not overlap.
- Contract interfaces are fixed by the contract task; changing one afterwards means updating every task that depends on it first.
- When a task changes status, update its row here in the same pull request.

## If we fall behind
Cut in this order: visual polish, secondary screens, then any case that is not in the demo script. Never cut the one-command launch, the refusal tests or the written limits.
