# DC21 Engineering Hardening — Developer Notes (A01–A16)

This document describes the security, integrity, performance and UX hardening
applied on branch `fix/dc21-engineering-hardening` (base `c72001c`). Each item
maps to a finding from review round DC21. Full evidence lives in
`docs/reviews/dc21-engineering-hardening/`.

## A01 — ZIP bomb hardening (`src/engine/archive.ts`)
`importProjectArchiveZip` now reads the central directory itself, enforces a
maximum entry count, per-entry and total *uncompressed* size caps
(`MAX_UNCOMPRESSED_ENTRY_BYTES`, `MAX_TOTAL_UNCOMPRESSED_BYTES`), rejects
overlapping/central-directory inconsistencies, and streams entries through a
counting reader so a lying header cannot make us allocate more than the cap.
Tests: `tests/archive.test.ts` (zip-bomb rejection, ratio lies, etc.).

## A02 — Safe ZIP paths
`isSafeZipPath` rejects absolute paths, drive letters, any `..` path segment
(not just a leading `../`), NUL bytes and backslashes-as-separators. Round-trip
tests cover Arabic, English and dotted file names.

## A03 — Partial reads & decode limits (`src/utils/frameImport.ts`)
`inspectImageFile` reads only a 2 MB head plus a 64 KB tail via `Blob.slice`
instead of buffering whole files, and rejects images above
`MAX_IMPORT_PIXELS` (100 MP = ~400 MB RGBA) before the worker decode.

## A04 — Tests & CI
42 `node:test` unit tests (`npm test`) plus a Playwright e2e suite
(`npm run test:e2e`, `e2e/studio.spec.ts`) covering home/RTL, full pipeline,
export dialog and mobile viewport. CI: `.github/workflows/ci.yml`.

## A05 — Mat lifecycle (`src/engine/registrar.ts`, `src/workers/cv.worker.ts`)
All OpenCV Mats are wrapped in try/finally disposal (RAII); the quality-score
cache is deduplicated by key; worker exceptions are caught and surfaced as
rejected promises instead of leaking Mats.

## A06 — Fusion aborts (`src/engine/fusion.ts`)
The per-tile loop checks the abort flag and cancel deadline *inside* the loop;
`onProgress` yields to the event loop so cancel latency is bounded by one tile.

## A07 — sigmaCells perf (`src/engine/quality.ts`)
Median/percentile sigma uses an in-place introselect (`selectKth`) with reusable
scratch buffers instead of allocating and sorting a copy per cell. Benchmark:
`tests/quality_quickselect.test.ts`.

## A08 — Viewer hygiene (`src/features/viewer/DeepZoomViewer.tsx`)
ResizeObserver-driven canvas sizing and explicit `URL.revokeObjectURL` on
unmount/frame change prevent blob-URL leaks and stale buffers.

## A09 — Real save state (`src/pages/WorkspacePage.tsx`)
The header shows a genuine save state (Saved / Saving… / Unsaved changes /
Save error) with an explicit **Save now** action; autosave-off still works.

## A10–A11, A16 — Hygiene
`package.json` cleaned (npm + `package-lock.json`, `.npmrc` with
`legacy-peer-deps`), PWA assets reviewed, upstream reference material moved out
of `public/` into git-ignored `reference/` (never shipped or re-uploaded),
`tsconfig.json` strictness, documented `.env.example`, cleaned `vite.config.ts`.

## A12 — Docs
This file plus the review deliverables under `docs/reviews/dc21-engineering-hardening/`.

## A13 — Honest EXIF stripping (`src/features/export/ExportDialog.tsx`)
Flat exports (PNG/JPEG/WebP/TIFF) are re-encoded through a canvas, so EXIF/GPS
is **always** stripped — the dialog says so explicitly. The "strip EXIF" toggle
only affects the raw-source `.dcap.zip` export, the only path where original
bytes (and their metadata) can be preserved.

## A14 — EXIF/ICC integrity (`src/engine/exif.ts`)
JPEG trailer check scans a 64 KB window (2-byte EOI fix), PNG trailer via an
optional `tail` buffer, multi-chunk APP2 ICC profiles reassembled in sequence
order only when the sequence is complete, classifier scans a 64 KB prefix.

## A15 — Worker decode fallback (`src/engine/EngineBridge.ts`)
`NEEDS_MAIN_DECODE` responses fall back to chunked main-thread decode and
retries keep the same `jobId`, so a transient worker failure no longer wedges
the pipeline.
