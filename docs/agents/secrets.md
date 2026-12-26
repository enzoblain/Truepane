# Secrets and production

Read when your task touches config, environment variables, keys, auth, payments, wallets, CORS or frontend variables. The `pre-commit` hook blocks environment files, key material, Stellar secret keys (`S...`) and common secret patterns, and the `secrets` job of CI scans the whole history with gitleaks, but they cannot catch everything.

Secrets (API keys, private keys, seed phrases, tokens, passwords, RPC URLs with embedded keys) never go in code, tests, fixtures, docs, comments, commit messages, logs or screenshots.

- **Project secrets** (CI and deployment tokens, development keys) live **only in environment variables**; every variable is listed in `.env.example` with an empty or dummy value and a comment. Today there is none.
- **User secrets** never reach a log, a server or another site.
  - The passkey's private key stays in the browser's or the system's authenticator. The app only handles its public half.
  - The recovery key is shown once, for the person to save. The page never stores it.
  - The browser's storage holds one key, that of the throwaway account that pays the fees. It exists on testnet only and cannot move the wallet's funds: see [What the browser keeps](../../web/README.md#what-the-browser-keeps). Other sites of the same GitHub account can read this storage, so never store another key there. The person can remove the wallet and this key, and the app says so when the browser refuses to store them.
- **Nothing secret in the frontend.** The site is static and has no server: everything in `web/`, `VITE_*` variables included, ships to every visitor. A call that needs a secret has no place there.
- **Deployment secrets** live in GitHub's encrypted secrets, never in a committed file. Separate keys for development and production.
- **Wallets:** a dedicated wallet for this project, on testnet whenever possible, holding only what the demo needs. Never a personal wallet.
- Never log secrets or full request headers; redact them in errors.
- Lock down production: no debug page and no hidden control in the published site. The one intended exception is `/spike/`, the payment dialog test page, which the [device test](../device-test.md) needs. If a server is ever added: no unauthenticated admin endpoint, no `*` CORS on routes that use secrets, and rate limits on anything that spends money.
- **A committed or exposed secret:** stop and tell the user. The key must be revoked and rotated; removing it from history is not enough once pushed.
- A known false positive (a public, documented test key) can be allowed with a trailing `secret-scan:allow` comment, only with the user's approval.
