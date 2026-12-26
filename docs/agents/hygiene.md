# Repository hygiene and code comments

Read when your task adds files, dependencies or folders, and before opening a pull request. Judges read the repository.

- No dependencies, build output, caches, logs, coverage, OS or editor files: they belong in `.gitignore`.
- No file over 5 MB (the hook blocks it): compress images, link videos.
- No scratch files: personal notes, temporary scripts, debug output, agent plans (`docs/roadmap.md` is the only plan kept), `test.js`, `old_*`, `*_copy`, `*_v2`, backups.
- No dead code: remove unused files, functions, dependencies and commented-out blocks.
- No unused template or scaffolding leftovers (default logos, sample pages, placeholder tests).
- A clear folder structure, described in the README.

## Code quality

- **Small files.** 300 lines at most for a source file, 500 for a test or a stylesheet. Split by responsibility while you write, not at the end: one screen, one state machine or one API client per file. No file is exempt: raising a limit or adding an exception needs the user's approval, and a change to the job.
  - **What CI checks.** The `file-size` job counts every line, blank ones included, of the tracked code and stylesheet files: 500 for `.css` and `.scss`, for names like `*.test.*`, and for anything in a `test/`, `tests/` or `e2e/` folder; 300 for the rest. The full list of extensions and test names is in [`ci.yml`](../../.github/workflows/ci.yml).
  - **What it does not check.** HTML, Markdown, data files such as JSON, and the hooks in `.githooks/`, whose names have no extension. An HTML page still follows the 300-line rule: check it by hand (`git ls-files '*.html' | xargs wc -l`).
  - **Over the limit today:** `web/index.html`, 403 lines. HTML has no include, so splitting it needs a template step in the build, or markup made by scripts, which changes the served page (see #18). It stays whole until the owner decides.
- **Every important screen has a component or browser test**: the main path, one error, and a reload in the middle of an action. Anything that sends money is also tested for a double click, a second tab and an unknown result, so that it never pays twice.
- **Test behavior, not source text.** A test that compares exact CSS or code strings proves nothing.
- **No duplicated logic.** Look for an existing helper before writing one; the second copy becomes a shared function.
- **No hand-written cryptography** when a maintained library or a platform function does it. If there is no choice, say so in the README limits and test it with official vectors.
- **Dependencies are current**: the audit command of each package manager (`npm --prefix web audit`, `npm --prefix scripts audit`, and `cargo audit` from `soroban/`) reports no known vulnerability, in every folder that has a lockfile. The `audit` job in CI runs all three. It can fail on an unchanged branch when an advisory is new: update the dependency in a pull request of its own. The only two exceptions, listed in [`audit.toml`](../../soroban/.cargo/audit.toml), RUSTSEC-2026-0387 and RUSTSEC-2026-0620, are used only by the contract tests and have no compatible fix: see [Dependency advisories](../../soroban/README.md#dependency-advisories). Any other finding must be fixed, and these two as soon as soroban-sdk allows it.

## Comments

- Explain **why**: intent, constraints, non-obvious decisions, workarounds for known SDK issues (with the issue link).
- No commented-out code; a `TODO` says what is missing and why it is deferred.
- Public functions, classes and modules have a docstring (JSDoc, rustdoc, NatSpec...) with purpose, parameters, return value and errors.

## Before ending a session

- Build passes, tests run; no scratch files, debug output or dead code left.
- No secret outside environment variables, and no personal path (`/Users/<name>/...`, `/home/<name>/...`) in any file.
- `CLAUDE.md` matches the repository: commands, folders and hosting, with no `TBD` for something that now exists. It is public, and judges read it.
- README and docs reflect the change (`docs/agents/docs.md`).
- Commits are conventional, on a task branch; the PR is open, with a review requested when required.
- The roadmap row and PR body say everything the next session needs.
