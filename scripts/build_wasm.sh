#!/usr/bin/env bash
set -euo pipefail

# Build Detailed Capture C++17 core into WebAssembly using Emscripten (emsdk).
# Prerequisites:
#   1. Emscripten SDK activated (emcc / emcmake on PATH)
#   2. OpenCV 4.12.0 built for Emscripten (OpenCV_DIR pointing to wasm install)
#   3. Original core/ C++ directory copied to native/core/ (including core/third_party/json.hpp)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
BUILD_DIR="${ROOT_DIR}/native/build-wasm"
OUT_DIR="${ROOT_DIR}/public/wasm"

if ! command -v emcmake >/dev/null 2>&1; then
  echo "Error: emcmake not found. Activate emsdk (source emsdk_env.sh) before running this script." >&2
  exit 1
fi

if [ ! -d "${ROOT_DIR}/native/core/src" ]; then
  echo "Error: native/core/src not found. Copy the original core/ directory into native/core/ first." >&2
  exit 1
fi

mkdir -p "${BUILD_DIR}" "${OUT_DIR}"

emcmake cmake -S "${ROOT_DIR}/native" -B "${BUILD_DIR}" \
  -DCMAKE_BUILD_TYPE=Release \
  ${OpenCV_DIR:+-DOpenCV_DIR="${OpenCV_DIR}"}

cmake --build "${BUILD_DIR}" --parallel "$(nproc 2>/dev/null || echo 4)"

cp "${BUILD_DIR}/detailed_capture.js" "${OUT_DIR}/detailed_capture.js"
cp "${BUILD_DIR}/detailed_capture.wasm" "${OUT_DIR}/detailed_capture.wasm"
echo "Built WebAssembly core into ${OUT_DIR}/"
