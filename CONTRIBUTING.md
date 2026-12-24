# Contributing

Issues and PRs are welcome! This is a personal project, so small focused changes are easiest to review.

## Development
Requirements: Windows 10/11 x64, Node 20+, npm.

```bash
git clone https://github.com/kenxyzt/musemux.git
cd musemux
npm install
npm run dev          # Electron + Vite dev
npm test             # 39 unit tests (node:test)
node tests/e2e.mjs   # Playwright Electron smoke
npm run dist         # NSIS installer (unsigned)
```

## Ground rules
- **Do not break account safety**: batch/queue flows should default to sequential per account; don't add aggressive concurrency/fingerprint evasion.
- Keep the UI **bilingual**: Indonesian is the source phrase, add English to the local `makeT` map / `src/shared/errorL10n.ts`. Never write secrets to logs or summaries.
- No personal data in tests/screenshots — use `example.com` addresses and fake keys (`mh_test_key_…`).
- Run `npx tsc --noEmit -p tsconfig.json`, `npm test`, `node tests/e2e.mjs` before opening a PR.

## Releasing (maintainers)
See [`docs/RELEASING.md`](docs/RELEASING.md). Development happens in the private repo; `npm run release:public` publishes a clean snapshot to this public repo.
