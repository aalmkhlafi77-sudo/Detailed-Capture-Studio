# Source Analysis — Detailed Capture Web Port

## 1. Original Repository Examined
- **Upstream reference**: `https://github.com/h4ni0/fable-5.2-projects/tree/main/detailed-capture` (commit `ed9035d95cd4f0457b1ecb7aaf7b9e06bfee6bf1`)
- **Archive inspected**: `/public/assets/aistudio/` (`00_MASTER_INDEX` through `14_GEMINI_ENGINEERING_GUIDE`)

## 2. Original Architecture Inventory

### A. Pure C++17 / OpenCV 4.12 Engine (`core/`) — Portable to WebAssembly via Emscripten
- `core/include/dc/common.h`, `geom.h`, `features.h`, `ba.h`, `imageio.h`, `compose.h`, `project.h`
- `core/src/api.cpp`: Single JSON command dispatcher (`dc::apiCall(cmd, argsJson, ctx)`)
- `core/src/geom.cpp`: Continuous pixel coordinate algebra, EXIF orientation 1–8 transforms, 1-parameter radial distortion (`k1`), Jacobian & `validateHomography`
- `core/src/features.cpp`: Multi-level tiled SIFT + RootSIFT (`<=40k` overview, `<=5k` close-ups), Lowe Hough pose clustering, `USAC_MAGSAC` homography, guided matching, translational self-similarity & near-tie ambiguity detection, epipolar parallax check (`findFundamentalMat`), DLT manual points (`homographyFromPoints`)
- `core/src/registrar.cpp`: Direct overview + neighbor chaining, dense block refinement (`matchTemplate`), Levenberg-Marquardt Bundle Adjustment (`ba.cpp`), dense ZNCC & sharpness cell verification, classification (`accepted` / `uncertain` / `rejected`), coverage grid & gap connected components (`distanceTransform`)
- `core/src/compose.cpp`: Output grid scale `S` from 75th/80th percentile effective detail gain capped by `maxScale`/`maxOutputMP`, seam-scale low-frequency affine tone + residual gain matching, MRF alpha-expansion (`GCGraph`), 5-band Laplacian blending in `512/1024 px` blocks with `96 px` margin, DZI 512px pyramid, provenance & resumable block journal
- `core/src/export.cpp`, `imageio.cpp`, `meta.cpp`, `project.cpp`, `viewer_html.cpp`: EXIF/ICC parsing, sRGB/Display P3/Adobe RGB linear conversion, streaming PNG/TIFF/JPEG encoders, DZI tile package + offline `viewer.html`, `inspect.point`, `measure` (with 1-sigma uncertainty)

### B. Android-Specific Layer (`android/`) — Replaced with Web APIs
- `android/app/src/main/cpp/jni.cpp` -> Replaced by Web Worker message protocol (`EngineBridge`) and optional Emscripten `native/wasm_bridge.cpp`
- Kotlin/Jetpack Compose UI -> Replaced by React 19 + TypeScript (strict) + Tailwind CSS v4 studio workspace
- `CameraX` -> Replaced by `navigator.mediaDevices.getUserMedia` + `MediaStreamTrack.getCapabilities()` (gracefully hiding unsupported controls)
- File system / SAF / Share Intent -> Replaced by IndexedDB + OPFS (with Blob fallback), File API / drag-drop, JSZip downloads, and Web Share API

### C. Evaluation & Test Suite (`eval/`, `core/tests/tests.cpp`)
- Synthetic ground-truth & real photo validation metrics, tolerance assertions, and deterministic geometry/fusion invariants ported to `node:test` suites (`tests/*.test.ts`).

## 3. Environment Finding & Web Engine Strategy
- **Emscripten Check**: Inside the AI Studio build container (`linux`), `emcc`/`emcmake` and pre-built Emscripten OpenCV 4.12 static libraries are **not installed** (`which emcc` returned empty; `g++`, `node`, `python3` are present).
- **Porting Deliverables Created**:
  1. Complete Emscripten CMake build configuration (`native/CMakeLists.txt`, `native/wasm_bridge.cpp`, `scripts/build_wasm.sh`, `BUILD-INSTRUCTIONS.md`) ready for external Emscripten compilation into `public/wasm/detailed_capture.{js,wasm}`.
  2. **Active Browser CV Runtime (`src/engine/` + `src/workers/cv.worker.ts`)**: Powered by `@techstark/opencv-js` (real OpenCV compiled to WebAssembly) executing genuine multi-scale feature detection, descriptor matching, RANSAC/MAGSAC homography estimation, homography validation, normalized 8-point RANSAC fundamental-matrix parallax diagnostics, dense template/ZNCC verification, cell masking, coverage & gap distance-transform detection, tone/gain matching, tiled multi-band blending, DZI tile pyramid generation, provenance tracking, non-destructive edit matrices, calibrated measurement uncertainty, and real PNG/JPEG/WebP/TIFF/DZI/E-Commerce Gallery ZIP export.
- **Explicit Differences Documented**: `@techstark/opencv-js` includes `cv.ORB` + `cv.BFMatcher` + `cv.findHomography` (`USAC_MAGSAC`/`RANSAC`), `cv.matchTemplate`, `cv.remap`, `cv.connectedComponentsWithStats`, and `cv.distanceTransform`, while omitting OpenCV non-free/extra `SIFT` and `findFundamentalMat` symbols from its prebuilt WASM binary. Accordingly, the active web engine uses multi-level tiled `ORB` (binary Hamming descriptors) + pure-TS normalized 8-point RANSAC Fundamental Matrix + multi-band feather/Laplacian tiled blending, whereas full RootSIFT + C++ `GCGraph` MRF seam optimization requires building the `native/` C++ Emscripten target externally. Every difference is disclosed honestly in `LIMITATIONS.md` and the Settings Engine Inspector.
