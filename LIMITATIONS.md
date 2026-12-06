# Technical Limitations & Scope Boundaries

1. **Subject Physical Constraints (Inherited from Core)**:
   - Designed strictly for **flat, static, textured subjects** (rugs, textiles, paintings, manuscripts, maps, flat products, reliefs with shallow depth).
   - Non-planar 3D objects, moving scenes, glossy mirrors, or blank textureless surfaces trigger genuine parallax, ZNCC, or texture rejections.
   - 8-bit per channel sRGB/Display P3 working pipeline; no HDR/16-bit RAW demosaicing.
   - **No Generative Enhancement**: Output pixels come exclusively from the real overview and verified close-up photographs. Areas without verified close-ups use enlarged overview pixels and are explicitly labeled as overview-only (`label = 0`).

2. **Browser WebAssembly Engine vs. Native C++17 Core**:
   - The active browser engine uses `@techstark/opencv-js` (OpenCV WASM) inside Web Workers because Emscripten (`emcc`) is not installed in the container environment.
   - `@techstark/opencv-js` ships `ORB` (binary descriptors) rather than `SIFT`/RootSIFT and omits `cv.findFundamentalMat` and `cv.detail::GCGraph`.
   - To preserve real diagnostics without faking results:
     - Registration uses multi-scale tiled `ORB` + `BFMatcher` + Lowe ratio test + Hough pose clustering + `USAC_MAGSAC`/`RANSAC` homography + dense template refinement + ZNCC cell verification.
     - Parallax diagnostics compute a real normalized 8-point RANSAC Fundamental Matrix in TypeScript.
     - Seam selection uses quality-ranked smooth feathered/Laplacian multi-band block composition (`512px` blocks) rather than C++ `GCGraph` MRF alpha-expansion.
   - To run the exact C++17 RootSIFT + `GCGraph` MRF core in the browser, build `native/` externally with Emscripten via `scripts/build_wasm.sh`.

3. **Memory, Pixel & Browser Storage Limits**:
   - Standard browser 32-bit WebAssembly address space (typically 2–4 GB) and single-tab JS heap limits constrain simultaneous multi-hundred-megapixel composition compared to native 64-bit C++ streaming `RowWriter`.
   - `HTMLCanvasElement` dimensions have browser-specific limits (~16,384–32,767 px per side depending on GPU/browser); very large flat exports above browser canvas limits are rejected cleanly with a clear recommendation to export as **Tiled Deep Zoom ZIP**, **E-Commerce Interactive Gallery ZIP**, or **TIFF** strip export.
   - JPEG specification limits dimensions to `65,535 x 65,535` px.
   - Browser storage (`IndexedDB` / `OPFS`) can be evicted by the OS under disk pressure or cleared in Private/Incognito browsing; always export `.dcap.zip` backups for critical work.

4. **Camera API Capabilities**:
   - `getUserMedia` requires HTTPS (or `localhost`) and explicit user permission.
   - Optical zoom, manual focus/exposure lock, and lens selection are exposed **only** when `MediaStreamTrack.getCapabilities()` reports hardware support in the current browser/OS.
