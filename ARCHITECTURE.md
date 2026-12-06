# System Architecture — Detailed Capture Studio

```
src/
├── types/          # Strict domain models: Project, Frame, Registration, Coverage, Fusion, Edits, Measurements
├── i18n/           # Bilingual EN (LTR) & AR (RTL) dictionaries with Western numeral helpers
├── engine/         # Pure CV math & OpenCV.js WASM algorithms (decoupled from DOM/React)
│   ├── exif.ts         # Binary JPEG/PNG/TIFF metadata, EXIF orientation 1–8, ICC parser
│   ├── geom.ts         # Continuous-coordinate 3x3 homography, Jacobian, validateHomography, DLT, convex hull
│   ├── quality.ts      # Blur sigma estimation, Immerkaer noise, glare & clipping analysis
│   ├── fundamental.ts  # Normalized 8-point RANSAC Fundamental Matrix for parallax diagnostics
│   ├── registrar.ts    # Multi-level tiled feature extraction, matching, chaining, ZNCC verification, coverage
│   ├── fusion.ts       # Tone/gain matching, tiled multi-band composition, DZI pyramid, provenance
│   ├── edits.ts        # Non-destructive geometric & color matrices + undo/redo snapshots
│   ├── measure.ts      # Calibrated Euclidean distance + 1-sigma uncertainty propagation
│   ├── archive.ts      # Hardened .dcap.zip & DZI & Standalone E-Commerce Product Gallery ZIP builders
│   └── EngineBridge.ts # Typed Web Worker RPC client + cancellation + progress dispatcher
├── workers/
│   └── cv.worker.ts    # Dedicated Web Worker loading @techstark/opencv-js WASM off main thread
├── storage/
│   ├── opfs.ts         # Origin Private File System wrapper with IndexedDB Blob fallback
│   └── projectDb.ts    # IndexedDB store for projects, frames metadata, edits, tiles, settings & quota
├── features/
│   ├── projects/       # Home project manager, search, sort, rename, duplicate, delete, import/restore
│   ├── capture/        # Camera capture modal (getUserMedia, capability-aware controls, guidelines)
│   ├── coverage/       # Interactive footprint, gap, uncertain/rejected map overlay
│   ├── registration/   # Manual >=4-point correspondence alignment workspace
│   ├── viewer/         # OpenSeadragon DZI viewer, Before/After Compare modes, Source Map inspector
│   ├── editor/         # Non-destructive crop/rotate/perspective/color tools
│   ├── measurement/    # Interactive calibration & measurement overlay + notes
│   └── export/         # Flat formats, DZI, Backup Archive & Standalone E-Commerce Product Gallery ZIP
├── components/         # Top bar, responsive panels, PWA install/offline banners, error toast hub
├── utils/              # Deterministic realistic high-res test set generator (zero external URLs)
native/                 # C++17 Emscripten wasm_bridge.cpp & CMakeLists.txt
scripts/                # build_wasm.sh & PWA asset generator
tests/                  # node:test suites for CV math, EXIF, geometry, registration, fusion & exports
```
