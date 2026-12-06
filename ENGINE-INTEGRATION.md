# Engine Integration Architecture

## Unified Engine Interface (`src/engine/EngineBridge.ts`)
The UI interacts exclusively with `EngineBridge` rather than direct OpenCV calls or storage primitives, ensuring non-blocking responsiveness and allowing drop-in native C++/Wasm or future server backends without UI changes.

### Supported Operations
1. `analyzeFrameMetadata(blob)` — Container magic check, truncation check, JPEG SOF / PNG IHDR / TIFF dimensions, EXIF orientation 1–8, EXIF telemetry, ICC color-space detection.
2. `analyzeQuality(frameId, imageBitmap/rgba)` — 16xN grid blur sigma via Gaussian gradient ratio across 1x/2x/4x pyramid levels, Immerkaer noise floor, highlight/shadow clipping, glare blob fraction, textured cell fraction.
3. `registerProject(overview, closeups, options, onProgress, abortSignal)` — Multi-level tiled keypoint extraction (`ORB` in OpenCV.js WASM), kNN ratio test, Hough scale/rotation pose clustering, `USAC_MAGSAC`/`RANSAC` homography + guided match polish, `validateHomography`, self-similarity ambiguity detection, normalized 8-point RANSAC Fundamental Matrix parallax check, neighbor chaining, dense block NCC refinement, iterative Gauss-Newton alignment polish, dense ZNCC + sharpness + exposure verification & cell mask, classification (`accepted` / `uncertain` / `rejected` / `manual`), coverage grid + connected gap centers.
4. `computeManualHomography(pairs, srcW, srcH, refineAuto)` — DLT homography from >= 4 correspondence pairs + optional local guided refinement.
5. `fuseProject(overview, frames, settings, overrides, onProgress, abortSignal)` — Output scale `S` from 75th/80th percentile effective detail gain capped by `maxScale`/`maxOutputMP`, affine tone + smooth gain matching to overview, block-based tiled composition (`512px` / `1024px`) with Lanczos/bicubic resampling and multi-band feather blending, 512px DZI pyramid tile generation, per-tile source provenance & detail map.
6. `exportResult(...)` — PNG, JPEG, WebP, real TIFF (`UTIF`), DZI `.zip`, `.dcap.zip`, and Standalone E-Commerce Interactive Gallery `.zip`.

## Memory & Cancellation Discipline
- All OpenCV `cv.Mat` instances are explicitly `.delete()`d inside `try/finally` blocks.
- Long-running operations poll `AbortSignal` / worker cancel flags between tiles and stages.
- Previous valid fused results remain untouched until the new result finishes committing to OPFS/IndexedDB.
