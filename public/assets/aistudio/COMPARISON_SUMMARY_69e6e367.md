# DC28 — Comparison of GitHub main vs external hero reference

Repository: https://github.com/aalmkhlafi77-sudo/Detailed-Capture-Studio
Reviewed main commit: 0a9db2a122d9d2d82d853e3084f037c67cebc094
External reference SHA-256: 718f494fe6c5485291aa657f4cae04fa380f7682830995375cd6adf3d394b2a6

| Function | GitHub main | External HTML | Decision |
| --- | --- | --- | --- |
| Image/product templates T01-T16 | Implemented in React/TypeScript | Present | Preserve; do not rewrite |
| T17-T24 advanced swatches/shapes/banners | Not in React registry | Present | Port typed shape/layout support |
| T25-T28 hero floating card layouts | Not in React registry | Present | Port layout and gestures |
| Image source, crop, rotate, flip | Present | Present | Reuse React components |
| Custom template and undo/redo | Present | Present | Preserve |
| Swatch/colorbar and circle/polygon slot masks | Not present | Present | Extend type/renderer/editor |
| Auto-slice panorama across cells | Not present | Present | Port with lossless mapping |
| Download individual image cells | Not present | Present | Port, preferably ZIP for mobile |
| Video background/record to MP4/WebM | Not present | Present | Port only after compatibility test |
| Backup for video and v4 schema | Current schema v1 and image-only JSON | External schema v4; silent omission of video >25 MB | Migration + complete archive |
| Image-only PNG/JPEG/WebP export | Present | Present | Preserve |
| Original detailed-capture engine | Present | Not involved | Do not modify |
| CI for last new main commit | No independent run observed | N/A | Create QA evidence before merge |

Previous GitHub Actions run (brand PR): https://github.com/aalmkhlafi77-sudo/Detailed-Capture-Studio/actions/runs/47893233185
Unit/build passed; E2E failed 5/6: one locator(title) assertion and four timeouts awaiting coverage-canvas in guided workflow. Distinguish test drift from product defects.

Major external-source issues to fix during port:
- Backup JSON skips video assets above 25 MiB without explicit failure.
- JSON import hard cap is 35 MiB, which conflicts with video + Base64 expansion.
- Video export independently clamps canvas width/height to 1920 px, distorting ratios at certain sizes.
- External HTML video capture runs without an audio track and needs robust error cleanup and WebView checks.
- Never transplant external inline scripting and innerHTML directly into React.
