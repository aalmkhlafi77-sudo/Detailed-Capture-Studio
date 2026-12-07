# Changed Files (base c72001c → branch fix/dc21-engineering-hardening)

See `git log` / `git diff --stat c72001c..HEAD`. Summary:
- `src/engine/archive.ts` — A01/A02 · `src/engine/exif.ts` — A14 · `src/utils/frameImport.ts` — A03
- `src/engine/registrar.ts`, `src/workers/cv.worker.ts` — A05 · `src/engine/fusion.ts` — A06
- `src/engine/quality.ts` — A07 · `src/engine/EngineBridge.ts` — A15
- `src/pages/WorkspacePage.tsx` — A09 · `src/features/viewer/DeepZoomViewer.tsx` — A08 · `src/features/export/ExportDialog.tsx` — A13 · `src/i18n/translations.ts` — new keys (en/ar)
- `package.json`, `package-lock.json`, `.npmrc`, `tsconfig.json`, `.gitignore`, `.env.example`, `vite.config.ts`, `src/vite-env.d.ts` — A10/A11/A16
- `playwright.config.ts`, `e2e/studio.spec.ts`, `tests/*.test.ts` (5 new/updated) — A04
- `.github/workflows/ci.yml` — A04 CI
- `docs/DC21-HARDENING.md`, `docs/reviews/dc21-engineering-hardening/**`, `scripts/f-phase-visual.mjs`, `scripts/perf-sigma.bench.ts` — A12/F phase
- `public/assets/aistudio/**` deleted (moved to git-ignored `reference/`) — A11
