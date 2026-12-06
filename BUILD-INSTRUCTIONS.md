# Build Instructions

## 1. Web Application (Local Development & Production)
Requirements: Node.js >= 20, npm >= 10.

```bash
npm install
npm run lint        # TypeScript strict check (tsc --noEmit)
npm test            # Pure-logic & CV unit test suite (node:test via tsx)
npm run dev         # Dev server on http://localhost:3000
npm run build       # Production bundle into dist/
npm run preview     # Preview production build
```

## 2. Optional Native C++17 -> WebAssembly Build (External Emscripten Toolchain)
If you wish to compile the original C++17 RootSIFT + GCGraph engine to WebAssembly outside this container:

### Prerequisites
- **Emscripten SDK (`emsdk`)**: tested target 3.1.56+
- **OpenCV 4.12.0** built with `emcmake` (`core, imgproc, imgcodecs, features2d, flann, calib3d`)
- **zlib** (`-sUSE_ZLIB=1` or compiled static `libz.a`)
- Original Detailed Capture `core/` directory placed at `native/core/` (including `core/third_party/json.hpp`)

### Build Steps
```bash
source /path/to/emsdk/emsdk_env.sh
export OpenCV_DIR=/path/to/opencv-wasm-install/lib/cmake/opencv4
./scripts/build_wasm.sh
```
Artifacts are written to `public/wasm/detailed_capture.js` and `public/wasm/detailed_capture.wasm`, which `EngineBridge` detects automatically.
