# Releasing

MuseMux is developed in a **private** repo (`kenxyzt/musemux-private`, full history) and published as clean snapshots in the **public** repo (`kenxyzt/musemux`). That keeps the public history free of personal data, private notes and old experiments while keeping the full dev history privately.

## One command

From a clean private clone (all changes committed, nothing uncommitted):

```bash
npm run release:public -- --dry-run   # preview: builds snapshot diff in a temp clone, publishes nothing
npm run release:public                # full release
npm run release:public -- --skip-build  # reuse existing dist/MuseMux-Setup-<version>.exe
```

What `scripts/release-public.mjs` does:

1. Verifies the private working tree is clean and reads the version from `package.json` (`v<version>`).
2. Refuses to continue if that tag already exists on the public repo.
3. Builds the NSIS installer locally (`npm run dist`) unless `--dry-run` / `--skip-build`.
4. Clones the public repo into a temp dir, replaces its tree with the tracked files of the current private `HEAD`, and commits **one snapshot commit** using the GitHub noreply identity (`kenxyzt <118510397+kenxyzt@users.noreply.github.com>`).
5. Tags `v<version>` and pushes `main` + the tag.
6. Creates the GitHub Release with notes from `docs/releases/v<version>.md` (falls back to a short note if the file is missing), appends installer install steps + SHA-256, and uploads `MuseMux-Setup-<version>.exe`.

A GitHub token is read from the git credential helper (`git credential fill`); the same credentials `git push` already uses. Nothing is stored in the repo.

## Release checklist

- Update `version` in `package.json` (and `VERSION` in `mcp/musemux-mcp.mjs`); run `npm install --package-lock-only --ignore-scripts`.
- Update `README.md` installer filenames, `docs/ROADMAP.md` and (if needed) `docs/COMPARISON.md`.
- Add `docs/releases/v<version>.md` with user-facing release notes (English).
- Run `npx tsc --noEmit -p tsconfig.json`, `npm test`, `node tests/e2e.mjs`.
- Make sure no secrets, personal paths, emails or tokens slipped into tracked files (`git diff` + a quick grep).
- Commit & push in the private repo, then `npm run release:public` (dry-run first).

## Notes

- The public repo only ever contains release snapshots, so `git log` there is one commit per release.
- Never push the private repo's commits or tags to the public repo; do not add the public repo as a second remote in the private clone.
- Release notes files live in `docs/releases/` and are only used by the script (never uploaded as assets).
