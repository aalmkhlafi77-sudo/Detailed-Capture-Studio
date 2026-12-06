# WebAssembly Engine Directory

This directory holds metadata and optional native Emscripten build targets for the Detailed Capture WebAssembly runtime.

- **Active Runtime Engine (Built-In)**: `@techstark/opencv-js` (OpenCV 5.0/4.x compiled to WebAssembly) running inside dedicated Web Workers via `src/workers/cv.worker.ts` and `src/engine/`.
- **Optional C++17 Native Core Build**: When compiled externally with Emscripten via `scripts/build_wasm.sh`, place `detailed_capture.js` and `detailed_capture.wasm` into `public/wasm/`. The `EngineBridge` detects `/wasm/detailed_capture.js` at runtime and documents the active engine honestly in Settings.
