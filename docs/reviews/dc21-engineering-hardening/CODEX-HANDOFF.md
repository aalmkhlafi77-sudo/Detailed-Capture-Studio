# Codex Handoff

## Verify in 2 minutes
```bash
npm ci            # .npmrc sets legacy-peer-deps=true
npm run lint      # tsc --noEmit
npm test          # 42 unit tests
npm run test:e2e  # 4 Playwright tests (dev server on :3000)
```

## Review landmarks
- Security-critical: `src/engine/archive.ts` (`parseZipCentralDirectory`/`validateZipPlan`/`isSafeZipPath`), `src/utils/frameImport.ts`.
- Perf (A07): `src/engine/quality.ts` `selectKth` + `scripts/perf-sigma.bench.ts`; numbers in PERFORMANCE-COMPARISON.md.
- UX truthfulness (A09/A13): `WorkspacePage.tsx` save state, `ExportDialog.tsx` EXIF note.
- Restore/push instructions: `RESTORE-INSTRUCTIONS.md` in the delivery package (outside the repo).
- Do not merge to main without owner review; open a DRAFT PR.
