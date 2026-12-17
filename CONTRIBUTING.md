# Contributing

The repository stays focused on the Telegram ↔ agent bridge. The working contract
for code, tests and commits is [AGENTS.md](AGENTS.md); module boundaries are in
[docs/architecture.md](docs/architecture.md).

```bash
npm install
npm run typecheck
npm test
```

Open an issue before a large change. User-facing behaviour belongs in `docs/`,
with a short line in the README only when it changes the first impression.
