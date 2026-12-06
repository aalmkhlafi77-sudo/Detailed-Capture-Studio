# Codex Engineering Handoff (`CODEX-HANDOFF.md`)

This document gives any follow-up engineer (or Codex session) complete operational context to audit, extend, or build the optional custom native C++ Emscripten WebAssembly backend without reverse-engineering the codebase.

## 1. Repository & Module Map

```
/
├── src/
│   ├── types/project.ts              # Shared project, frame, registration, coverage, fusion, edit, measurement schemas
│   ├── engine/
│   │   ├── geom.ts                   # Mat3 homographies, normalized DLT, Gauss-Newton refinement, FrameModel, RadialModel
│   │   ├── fundamental.ts            # Pure-TS 8-pt RANSAC Fundamental Matrix + Sampson error (parallax check)
│   │   ├── exif.ts                   # PNG/JPEG/WebP header parser, EXIF IFD0/ExifIFD orientation + focal/ISO, filename sanitizer
│   │   ├── quality.ts                # Multi-scale blur sigma estimation, Immerkaer sensor noise, glare/clip stats, detailGain
│   │   ├── opencvLoader.ts           # Universal @techstark/opencv-js loader (Browser Main, Web Worker, Node test runner)
│   │   ├── registrar.ts              # Tiled ORB extraction, Hough filtering, MAGSAC/RANSAC, ambiguity & ZNCC verification, coverage
│   │   ├── fusion.ts                 # Tiled Poisson exposure gain, Voronoi/gain weight map, multi-band blend, DZI pyramid
│   │   ├── edits.ts                  # Non-destructive geometry matrix (crop/rot/flip) & per-pixel color LUT
│   │   ├── measure.ts                # Calibrated length & 1-sigma uncertainty from homography RMS & calibration points
│   │   ├── flatExport.ts             # Pyramid-backed flat renderer for PNG / JPEG / WebP / uncompressed TIFF (utif)
│   │   ├── archive.ts                # DZI ZIP, .dcap.zip backup/restore (Zip Slip & bomb hardened), E-Commerce Gallery ZIP
│   │   └── EngineBridge.ts           # Main-thread promise controller managing cv.worker.ts lifecycle & cancellation
│   ├── workers/cv.worker.ts          # Dedicated Web Worker host for CV analysis, ORB matching, registration & tiled fusion
│   ├── storage/
│   │   ├── opfs.ts                   # OPFS binary blob store with automatic IndexedDB (`detailed-capture-studio-blobs`) fallback
│   │   └── projectDb.ts              # IndexedDB project catalog, settings, 20-step undo/redo history, input hash, atomic commit
│   ├── features/
│   │   ├── projects/NewProjectDialog.tsx
│   │   ├── capture/CameraCaptureModal.tsx
│   │   ├── coverage/CoverageCanvas.tsx
│   │   ├── registration/ManualAlignView.tsx
│   │   ├── viewer/DeepZoomViewer.tsx
│   │   ├── editor/EditorPanel.tsx
│   │   └── export/ExportDialog.tsx
│   ├── pages/
│   │   ├── HomePage.tsx
│   │   ├── WorkspacePage.tsx
│   │   └── SettingsDialog.tsx
│   ├── components/
│   │   ├── TopBar.tsx
│   │   ├── PWAComponents.tsx
│   │   ├── ToastHub.tsx
│   │   └── ErrorBoundary.tsx
│   ├── hooks/                        # usePWAInstall, useOnlineStatus, useBlobUrl
│   ├── i18n/translations.ts          # Complete Arabic (RTL) and English (LTR) dictionaries
│   └── utils/                        # sampleGenerator.ts, frameImport.ts
├── native/                           # Emscripten C++ bridge (wasm_bridge.cpp, CMakeLists.txt)
├── wasm/                             # Output target directory + integration guide (wasm/README.md)
├── scripts/                          # generate_pwa_icons.mjs, build_wasm.sh
└── tests/                            # 4 unit/integration test suites executed with `npx --yes tsx --test`
```

## 2. Runtime Data Flow
1. **Frame Import (`frameImport.ts` -> `opfs.ts` + `EngineBridge`)**: Validates MIME/dimensions, parses EXIF & orientation, saves raw blob (`rawKey`) and oriented RGBA preview/thumbnail, runs `analyzeQuality` inside `cv.worker.ts`, stores `FrameRecord` in IndexedDB (`detailed-capture-studio`).
2. **Registration (`EngineBridge.runRegistration` -> `cv.worker.ts`)**: Decodes overview + included close-ups to RGBA, extracts multi-level tiled ORB descriptors (`extractOrbFeatures`), computes homographies directly / via hints / via 4+ manual points / via neighbor chaining, verifies dense ZNCC + parallax, computes `CoverageReport` (gain grid + Manhattan-distance BFS gaps), persists registrations & coverage.
3. **Fusion (`EngineBridge.runFusion` -> `cv.worker.ts`)**: Re-checks staleness via `computeInputHash`, computes overview exposure ratios, fuses base tiles (`2048px` max) with Voronoi/gain feathering, writes tile PNG blobs + `sourceGrid` + `tileWinners` JSON, builds DZI pyramid down to 1×1, calls `commitFusionResultAtomic` + prunes previous run blobs.
4. **Viewing & Provenance (`DeepZoomViewer.tsx`)**: OpenSeadragon custom `TileSource` fetches blobs from OPFS/IDB (`downloadTileStart`), while Canvas Compare renders live interactive split/side-by-side/toggle views and Source Map overlays exact winner/overview tiles from `tileWinners` + `CoverageReport`.

## 3. Optional Upgrade Path: Native Emscripten Core Engine
- `@techstark/opencv-js` covers ORB, BFMatcher, MAGSAC/RANSAC Homography, Pyramid Laplacian (`pyrDown`/`pyrUp`), and WarpPerspective cleanly, with single-thread ~13 MB WASM execution.
- To swap in the full C++17 upstream engine (adding SIFT/AKAZE, Levenberg-Marquardt joint bundle adjustment, radial lens distortion `k1`, and optional `pthreads` under COOP/COEP headers):
  1. Run `bash scripts/build_wasm.sh` in an environment with `emsdk` + OpenCV-for-Emscripten compiled.
  2. Emit `/public/wasm/detailed_capture.{js,wasm}`.
  3. Add a feature toggle in `src/workers/cv.worker.ts` that prefers `detailed_capture.wasm` when loaded and retains the `@techstark/opencv-js` + TypeScript engine as its fallback.

## 4. Known Constraints & Security Boundaries
- Single-canvas browser flat exports are capped cleanly (`<= 16384px` per side, `<= 64 MP`) in `src/engine/flatExport.ts` to prevent tab OOM; full ultra-res outputs should use **Deep Zoom (DZI)** or **Standalone E-Commerce Gallery ZIP**.
- Imported `.dcap.zip` archives enforce strict Zip Slip path normalization and decompressed byte/file count ceilings in `src/engine/archive.ts`.
- Notice in `src/engine/archive.ts`: Standalone E-Commerce Gallery HTML embeds only external script/style (`gallery.js`, `gallery.css`, `gallery-config.js`) so CSP `script-src 'self'` works out of the box without `'unsafe-inline'`.
