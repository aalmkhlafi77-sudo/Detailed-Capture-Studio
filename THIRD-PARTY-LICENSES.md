# Third-Party Licenses & Attribution

This web application ports concepts, architecture, and algorithms documented in the **Detailed Capture** project reference (`https://github.com/h4ni0/fable-5.2-projects/tree/main/detailed-capture`).

## Upstream License Notice
As noted in the original archive's `LICENSES.md` (`12_LICENSES_AND_ATTRIBUTION_520a10fb.txt`), the original `LICENSES.md` inventories third-party and dataset licenses, but **does not contain an explicit open-source license grant for Detailed Capture's own source code**. Permission to redistribute or publish original upstream source files requires owner review. All original reference files in `/public/assets/aistudio/` remain unmodified and credited.

## Active Web Application Dependencies

| Package | Version | License | Role |
|---|---|---|---|
| `react`, `react-dom` | ^19.0.1 | MIT | UI framework |
| `lucide-react` | ^0.546.0 | ISC | Studio iconography |
| `motion` | ^12.23.24 | MIT | UI transitions |
| `openseadragon` | ^6.1.1 | New BSD (BSD-3-Clause) | Deep Zoom tiled viewer |
| `@techstark/opencv-js` | ^5.0.0-release.1 | Apache-2.0 | OpenCV compiled to WebAssembly |
| `jszip` | ^3.10.2 | MIT / GPLv3 dual | Archive, DZI & Gallery ZIP packaging |
| `utif` | ^3.1.0 | MIT | Client-side TIFF encoding/decoding |
| `vite-plugin-pwa` | ^2.0.0 | MIT | Service Worker & Web App Manifest |
| `tailwindcss`, `@tailwindcss/vite` | ^4.3.3 | MIT | Styling engine |
| `typescript` | ^7.0.2 | Apache-2.0 | Static type checking |

## Original Upstream Core Components (Referenced for C++/Wasm Bridge)
- **OpenCV 4.12.0** (Apache-2.0): core, imgproc, imgcodecs, features2d, flann, calib3d
- **nlohmann/json 3.12.0** (MIT)
- **zlib** (zlib License)
- **libjpeg-turbo** (IJG / BSD-3-Clause / zlib), **libpng** (libpng-2.0), **libtiff** (BSD-like), **libwebp** (BSD-3-Clause)

## External Fonts (Optional Online Load)
- `Plus Jakarta Sans`, `IBM Plex Sans Arabic`, `JetBrains Mono` (SIL Open Font License 1.1)
