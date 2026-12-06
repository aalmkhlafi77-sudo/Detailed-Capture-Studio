# Test Report (`TEST-REPORT.md`)

> Strictly records verified automated unit tests, TypeScript checks, build checks, and real headless Chromium verification runs executed in this environment.

## 1. Automated Unit & OpenCV WebAssembly Engine Tests
Command: `npx --yes tsx --test tests/*.test.ts`

- **Result**: 11 passed, 0 failed (`4.00 s` total runtime across `tests/geom.test.ts`, `tests/exif_edits_measure.test.ts`, `tests/quality_fundamental.test.ts`, `tests/opencv_pipeline.test.ts`).
- **Verified Behaviors**:
  - `parseImageMetadata` extracts PNG IHDR dimensions and flags truncated streams (`ok`).
  - `sanitizeFilename` strips path-traversal sequences and illegal characters (`ok`).
  - `makeEditTransform` maps measurement coordinates accurately across crop, rotation, and flip (`ok`).
  - `computeMeasurement` calculates calibrated unit distances and 1σ error bars (`ok`).
  - Homography inversion & OpenCV index-to-continuous `(x - 0.5, y - 0.5)` convention round-trip cleanly (`ok`).
  - Normalized DLT + Gauss-Newton refinement solves projective warp residuals accurately (`ok`).
  - `validateHomography` rejects mirrored and folded transforms (`ok`).
  - `applyOrientationRGBA` rotates dimensions and corner pixels cleanly for EXIF orientation 6 (`ok`).
  - Real `@techstark/opencv-js` ORB extraction, BFMatcher k-NN, Hough filtering, MAGSAC homography estimation, dense 11×11 ZNCC verification, and coverage gain calculation register a genuine 2.3× close-up while rejecting a blank unmatchable frame (`ok`).
  - `analyzeQualityRGBA` separates sharp stepped edges from Gaussian-blurred frames (`ok`).
  - Pure-TS normalized 8-point RANSAC `evaluateParallax` classifies planar correspondences cleanly (`ok`).

## 2. TypeScript & Production Build Verification
- `npm run lint` (`tsc --noEmit`): 0 errors.
- `vite build`: succeeded (`dist/` generated with Workbox service worker, PWA manifest, and bundle assets).

## 3. Real Browser End-to-End Verification (`playwright-cli` + Headless Chromium)
Executed two full verification rounds against `http://localhost:3000`:

- **Round 1 Findings (Detected & Fixed)**:
  1. OpenSeadragon 6.1.1 custom `TileSource.downloadTileStart` required `job.finish(img, null, "image")` (dataType argument `'image'`). Without it, Deep Zoom canvas showed blank black tiles and logged `TileCache.cacheTile` type errors. **Fixed.**
  2. Arabic RTL TopBar (`390×844` mobile) had non-truncating brand wordmark clipping `"مشروع جديد"` partially off-screen. **Fixed** with `min-w-0 truncate max-w-[44vw]` and responsive compact padding.
  3. Vertical/Horizontal Split Compare rendered separate full-image bounds for each half instead of clipping identical viewport geometry, and `sampleGenerator.ts` left rotated alpha=0 corner strips along close-up edges. **Fixed** in `DeepZoomViewer.tsx`, `sampleGenerator.ts`, and `fusion.ts` alpha-aware bicubic sampler.
  4. Duplicate `"Export"` button in workspace strip, truncated `"Camera Capt..."` label, and toast overlapping the footer `"Saved"` indicator. **Fixed.**

- **Round 2 Final Verified Outcomes**:
  - **Console Errors**: 0 console errors, 0 page errors, 0 warnings across full demo generation, registration, fusion, Deep Zoom viewing, Compare split, Source Map, Edit/Measure, Export, reload, and mobile RTL light-mode switch.
  - **Real Demo CV Pipeline**:
    - Generated procedural 2400×1600 museum tapestry (960×640 overview + 3× 2.5× close-ups + 1 blurry test frame).
    - **Analyze & Register**: 3/4 verified (`closeup_01_left_medallion.png`: `2.50x`, `0.98 px` error, `ZNCC 0.99`, `1,126 / 667` features; `closeup_02_center_seal.png` & `closeup_03_right_indigo.png`: verified), `closeup_04_blurry_test.png` automatically **Rejected**, Coverage `40.4%`, uncovered bottom-left gap `G1 (56.8%)` highlighted accurately.
    - **Fuse Final Image**: Produced `2,400 × 1,600 px (3.8 MP · 1.9 detail MP · 2.50x)` multi-level DZI pyramid stored in OPFS.
    - **Deep Zoom & Compare**: OpenSeadragon pyramid and mini-map rendered crisp tiles cleanly; Vertical Split slider aligned overview left vs high-detail fused right cleanly.
    - **Export & Download**: Triggered real archive download (`Qashqai_Tapestry_Study_(Demo).dcap.zip`).
    - **Reload Persistence**: Full reload restored project & fused output cleanly (`6.5 MB / 10.0 GB · OPFS`).
    - **Responsive Arabic RTL + Light Mode (`390×844`)**: `dir="rtl"`, light theme active, `scrollWidth === 390 === innerWidth` (0 horizontal overflow), TopBar `56 px` (`6.6%` of viewport height), `"مشروع جديد"` fully visible (`ctaLeft: 211.05`, `ctaRight: 378`).
