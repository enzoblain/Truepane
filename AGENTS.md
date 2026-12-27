# Working in this repository

Truepane is a Stellar smart wallet whose contract compares each transfer with the text that the browser's payment dialog signed. Start with the [README](README.md), including its [current state](README.md#not-done-or-simulated) and [limits](README.md#limits).

## Run

From the repository root. Everything uses Stellar testnet; no key, account or environment variable is needed.

```bash
# Create a wallet on testnet, then try two honest payments and nine lies.
# About a minute and a half. Exit code 0 when every case behaves as expected.
npm --prefix scripts ci && npm --prefix scripts run replay

# Web app: http://localhost:5173/, demo: http://localhost:5173/demo/
npm --prefix web ci && npm --prefix web run dev
```

## Check

The same commands as [CI](.github/workflows/ci.yml), each in its own folder. The tests need no network.

```bash
(cd scripts && npm ci && npm run lint && npm test)
(cd web && npm ci && npm run lint && npm run typecheck && npm test && npm run build)
(cd soroban && cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings \
  && cargo test --locked && stellar contract build --locked)
```

CI also audits the dependencies, with the network: `npm audit` in `web/` and `scripts/`, and `cargo audit` in `soroban/`. The two accepted advisories are in [`audit.toml`](soroban/.cargo/audit.toml).

| Tool | Version |
|---|---|
| Node.js | 22.12 or later |
| Rust | 1.91 or later, with the `wasm32v1-none` target |
| Stellar CLI | 28.1, only to build the contracts |
| cargo-audit | 0.23, only to audit the contracts |

Outside CI, because they use testnet:

```bash
npm --prefix scripts run lifetimes   # until when testnet keeps the cited contracts
npm --prefix web run e2e:testnet -- "<path to a Chromium browser>"
```

The second one clicks through a local copy of the web app with automatic approval, in about four minutes. The address of a published copy can follow the browser's path.

## Where things are

| Question | File |
|---|---|
| What the contract accepts, its functions and errors | [soroban/README.md](soroban/README.md) |
| The signed text, byte by byte | [docs/dialog-spike.md](docs/dialog-spike.md) |
| Web app and hacked-page demo | [web/README.md](web/README.md) |
| Replay cases | [scripts/README.md](scripts/README.md) |
| Transactions and contract addresses | [docs/testnet.md](docs/testnet.md) |

## Change

[Fork the repository](https://github.com/enzoblain/Truepane/fork) first and clone your fork, unless you can push to this one. Turn on its hooks once per clone. They check the branch name, the commit message, and that no secret is committed:

```bash
git config core.hooksPath .githooks
```

Then start a branch from `main`, such as `fix/<topic>` or `docs/<topic>`, push it to your fork, and open a pull request to `main` here.

| Before you | Read |
|---|---|
| commit | [Rules](CLAUDE.md#rules): language, commits, secrets, comments |
| add files, code or dependencies | [Hygiene](docs/agents/hygiene.md): file sizes, tests, no duplicates |
| open the pull request | [Documentation](docs/agents/docs.md): which file to update with your change |

These rules exist both in the contract and in JavaScript. Change both sides, and the examples in [`contracts/`](contracts/) when their tests share some:

| Rule | Contract | JavaScript | Kept equal by |
|---|---|---|---|
| Lines to show for each call | [`display.rs`](soroban/wallet/src/display.rs) | [`wallet/display.ts`](web/src/wallet/display.ts) chooses them, [`shared/dialog.mjs`](web/src/shared/dialog.mjs) writes them | [`dialog-examples.json`](contracts/dialog-examples.json) |
| Signed text | [`dialog.rs`](soroban/wallet/src/dialog.rs) | [`shared/dialog.mjs`](web/src/shared/dialog.mjs), which the web app and the scripts use, and the comparison in [`client-data.ts`](web/src/spc/client-data.ts) | The same examples |
| Contact names | [`contacts.rs`](soroban/wallet/src/contacts.rs) | [`names.ts`](web/src/wallet/names.ts) | [`name-examples.json`](contracts/name-examples.json) |
| Error codes and names | [`errors.rs`](soroban/wallet/src/errors.rs) | [`shared/contract-errors.mjs`](web/src/shared/contract-errors.mjs) | [`cases.test.mjs`](scripts/test/cases.test.mjs), which reads the Rust file |
