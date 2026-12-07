# Test Results (DC21)

Date: 2026-12-07 · Branch `fix/dc21-engineering-hardening` · Base `c72001c`

- **Lint/type check**: `npm run lint` (`tsc --noEmit`) → exit 0.
- **Unit**: `npm test` (`tsx --test tests/*.test.ts`) → **42 tests, 42 pass, 0 fail**: archive (A01/A02), storage/OPFS (A04), exif_tail_icc (A14), fusion provenance (A06), quality_quickselect (A07 + benchmark), plus pre-existing geom/opencv_pipeline/quality_fundamental/exif_edits_measure.
- **E2E**: `npm run test:e2e` (Playwright, real dev server, real OpenCV WASM, no mocks) → **4/4 pass**:
  1. home EN→AR RTL (`dir=rtl`)
  2. full pipeline: New Project → overview → create → 2 close-ups → Analyze & Register → Fuse → Deep Zoom viewer → reload persistence
  3. export dialog lists all kinds + honest EXIF note for flat exports (A13)
  4. mobile 390×844: canvas pixel size changes after resize (A08)
- **CI**: `.github/workflows/ci.yml` runs lint + unit + e2e on push/PR (executed on GitHub once the branch is pushed; commands verified locally).
- Sandbox notes: Chromium needs `--disable-dev-shm-usage` and a capped JS heap in 2 GB containers; video/trace recording off unless `PW_RECORD=1` (test-infra only; no app code changed to hide errors).
