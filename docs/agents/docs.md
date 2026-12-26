# Documentation

Read when your task changes behavior, setup, architecture, environment variables, folders or a public API, or edits the README. Docs are updated **in the same pull request as the change**; a PR that changes behavior without its docs is incomplete and the reviewer flags it.

| If your change... | Update |
|---|---|
| adds or changes a user-facing feature | README: *Try it*, *How it works*, and *Not done or simulated* if its state changes; `docs/submission.md` |
| changes the architecture, a component or a data flow | README: *How it works* diagram, and the file that details it: `soroban/README.md` (contract), `docs/dialog-spike.md` (signed text), `web/README.md` (web app) or `scripts/README.md` (replay) |
| adds, removes or changes how a sponsor technology is used | README: *How it works* and *Evidence*, with links to the files |
| changes setup, commands, dependencies or prerequisites | README: *Run each part*, `AGENTS.md`, and the commands in `CLAUDE.md` |
| adds or renames an environment variable | `.env.example` |
| adds, moves or removes a top-level folder | README: *Repository map*, and `CLAUDE.md` |
| changes the hosting | `docs/agents/deployments.md`, `CLAUDE.md`, and README: the live site links |
| changes a public function, API route or contract interface | its docstring, and `soroban/README.md` for a contract function or error |
| finishes or drops a planned item | `docs/roadmap.md`, and README: *Not done or simulated* |

- English, professional tone, no secrets, nothing the code does not actually do; never describe a feature before it works. What was only tested with test data, a fake service or an automatic approval is described that way.
- Docs go in the same commit or in a `docs(<scope>): ...` commit on the same branch; architecture notes that do not fit the README go in `docs/`, diagrams in Mermaid.

## README structure

The reader may have two minutes and no Chrome, so the proof comes first.

1. Title, one-line pitch, then what a hurried judge needs: the dialog, for whom, why it is new, the same attack on two accounts, the replay command, what is not proven.
2. **Try it**: how to read the transaction, what the replay does, the live site.
3. **Evidence**: each claim with its file or transaction. Judges look for this.
4. **The problem**: who has it and why it matters.
5. **How it works**: short, with one Mermaid diagram and what uses Stellar.
6. **Not done or simulated**: the only place where the README states it.
7. **Browser support**, **Limits**, then **Questions**.
8. **For wallet teams**: what to reuse, what changes, what is missing.
9. **Related projects**: what each does and what differs, checked in its code.
10. **Run each part**, then **Repository map**.
11. **License**.

Concise and factual: no marketing superlatives, no emoji in headings, no claim the code does not support.
