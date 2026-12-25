# Deployments

Read when your task touches hosting, `.github/workflows/pages.yml`, CI deploys, or merges to `main` during the hackathon.

The web app is hosted on GitHub Pages at <https://enzoblain.github.io/Truepane/>, testnet only. Every project page of this GitHub account shares the origin `https://enzoblain.github.io`: a passkey registered there (and the browser storage) is usable by those sibling sites.

- **Only `main` deploys,** through [`pages.yml`](../../.github/workflows/pages.yml), when a push touches `web/` or the workflow. Branches have no preview: check them locally.
- **The site lives under `/Truepane/`.** Never write a root-absolute path in a page link or a URL built in code: use a relative link, or `import.meta.env.BASE_URL` (Vite rewrites the asset paths in HTML). To check a build as it is served: `npm run build -- --base=/Truepane/`, then `npm run preview -- --base=/Truepane/` (from `web/`).
- **Push a branch when its pull request is ready for review,** not after every commit; review fixes go in one push.
- **A manual run** (`gh workflow run pages.yml`) is only for redeploying `main` after a failed deployment.
- **Check that each merge to `main` touching the app deployed:** `gh run list --workflow pages.yml --limit 3`. If a run failed, tell the user at once.
