# Performance Report (`PERFORMANCE-REPORT.md`)

> Records verified execution timings measured directly in Node (`tsx --test`) and headless Chromium (`playwright-cli` on `http://localhost:3000`). No synthetic estimates are included.

## 1. Unit & WebAssembly Engine Timings (Node + `@techstark/opencv-js`)
Command: `npx --yes tsx --test tests/*.test.ts`
- **Total 11-test suite runtime**: `4.00 s`
- **OpenCV.js WASM init + ORB registration (600×400 overview + 620×420 close-up + blank rejection test)**: `2.24 s`
- **`analyzeQualityRGBA` (sharp vs Gaussian blur check)**: `0.31 s`
- **Pure-TS 8-point RANSAC `evaluateParallax`**: `0.026 s`

## 2. Live Browser Pipeline Timings (Headless Chromium `1440×900` — Demo Dataset)
Dataset: 1 overview (`960×640 px`) + 4 close-ups (`980×720`, `1020×740`, `980×720`, `840×600 px blurry`) -> fused `2400×1600 px` DZI pyramid:
- **Registration pipeline (`Analyze & Register`, Round 1 / Round 2)**: `10,028 ms` / `9,568 ms`
- **Tiled fusion + DZI pyramid build + OPFS write (`Fuse Final Image`, Round 1 / Round 2)**: `6,517 ms` / `6,254 ms`
- **Persisted local storage footprint (`Qashqai Tapestry Study (Demo)`)**: `6.5 MB` (OPFS)

## 3. Memory & Browser Safety Architecture
- Dedicated background Web Worker (`src/workers/cv.worker.ts`) keeps main-thread React UI, hover states, and `Cancel Job` controls responsive throughout feature extraction and fusion.
- Working feature resolution bounds (`<= 2600 px` overview, `<= 1600 px` close-ups) prevent excessive descriptor heap allocation.
- Tile-by-tile fusion (`2048 px` max processing band, `512 px` output tiles) releases intermediate pixel buffers immediately after encoding each pyramid level.
- Single-canvas flat export (`src/engine/flatExport.ts`) enforces a safe browser allocation cap (`16384 px` per side, `64 MP` max).
