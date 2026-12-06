# Detailed Capture Studio — استوديو التصوير فائق التفاصيل

**Detailed Capture Studio** is a standalone, local-first bilingual (Arabic RTL / English LTR) web application ported from the **Detailed Capture** Android + C++17/OpenCV engine. It aligns an overview photograph with overlapping high-resolution close-ups using genuine local computer vision in WebAssembly, builds a multi-source tiled Deep Zoom pyramid without generative AI upscaling, tracks exact pixel-level provenance, and exports high-resolution flat images, `.dcap.zip` project backups, DZI pyramids, and standalone interactive e-commerce product galleries.

## Core Guarantees

- **Zero Generative Upscaling**: Every pixel in the fused output originates strictly from verified overlapping close-ups or explicit overview fallback (`OV`).
- **Genuine Computer Vision (`@techstark/opencv-js` + TypeScript Engine)**: Multi-scale tiled ORB extraction, Hough scale/angle consistency filtering, USAC_MAGSAC/RANSAC homography estimation, Gauss-Newton refinement, repetitive-pattern ambiguity disambiguation, normalized 8-point RANSAC Fundamental Matrix parallax check, dense 11×11 ZNCC + exposure-ratio verification, Poisson exposure seam equalization, and Voronoi feather + Laplacian pyramid fusion (`cv.pyrDown` / `cv.pyrUp` via `detailGain`).
- **Local-First Persistence & Privacy**: Projects live locally in IndexedDB and OPFS (`Origin Private File System`, with IndexedDB blob fallback). No images leave the device.
- **PWA & Offline Capable**: Installable Web App Manifest and Workbox Service Worker with protected `prompt` updates during active CV runs.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. Click **Create Demo Project with Sample Photos** to generate a deterministic 2400×1600 procedural museum tapestry scene (960×640 overview + 3 high-detail close-ups + 1 blurry test frame) and test the entire pipeline immediately.

## Scripts

- `npm run dev` — Start Vite dev server on port 3000
- `npm run build` — Build production bundle to `dist/`
- `npm run preview` — Preview production build locally
- `npm run lint` — TypeScript check (`tsc --noEmit`)
- `npx --yes tsx --test tests/*.test.ts` — Run pure TypeScript + OpenCV WebAssembly unit tests
- `node scripts/generate_pwa_icons.mjs` — Regenerate PWA icons in `public/`
- `bash scripts/build_wasm.sh` — Compile optional Emscripten `detailed_capture.wasm` (requires `emsdk` + OpenCV-Emscripten sysroot; see `BUILD-INSTRUCTIONS.md`)

## Architecture Overview

See [`ARCHITECTURE.md`](./ARCHITECTURE.md), [`SOURCE-ANALYSIS.md`](./SOURCE-ANALYSIS.md), [`ENGINE-INTEGRATION.md`](./ENGINE-INTEGRATION.md), and [`HOSTINGER-DEPLOYMENT.md`](./HOSTINGER-DEPLOYMENT.md).
