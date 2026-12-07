# DC21 final verification

7 December 2026

## Recovery

| Item | Result |
| --- | --- |
| Base | `c72001cdc5c87887f33d5380619a7d209c6c4ee5` |
| Restored HEAD | `aab8bce0ec802b67b70490b2596536c736dc6cbf` |
| Restored history | 16 original commits preserved |
| Delivery branch | `fix/dc21-engineering-hardening` |
| Verified application commit | `c15886c9f771f5458a362007efe9e94ecba6b8d9` |
| Application commits | 24 since base, including 16 from Arena and 8 from this review |
| Application files changed | 22 since restored HEAD, or 106 since base |

The report commit follows the verified application commit and adds this document. Its own SHA is recorded by Git as `git log -1 -- docs/reviews/dc21-engineering-hardening/CODEX-FINAL-VERIFICATION.md`.

All four SHA-256 values from the delivery manifest matched. Git verified the thin bundle against the base and recovered the original branch. The working tree was clean at recovery. All 127 tracked files matched the source ZIP byte for byte. Applying the patch to a temporary index initialized at the base produced the exact Git tree `ec622cf635c00a0ec7b78137f0e6df15168f3260`. `git fsck --strict` passed. The source ZIP served as comparison evidence.

The earlier `4322df5` object was absent in the clone and the supplied bundle. The GitHub commit endpoint also returned no matching commit. The difference between the reported 46 tests and the 42 tests in the recovered tree cannot establish which tests or changes are missing. This review checked the recovered code and exercised the affected workflows directly.

## Findings

| ID | Status | Independent verification |
| --- | --- | --- |
| A01 | CLOSED | Bounded DEFLATE output, limits on the directory and actual bytes, integrity checks, legacy restore and storage rollback exercised in archive tests. |
| A02 | CLOSED | Traversal and ambiguous separators rejected. NFC and case collision tests passed. Arabic and dotted filenames restored with their original bytes. |
| A03 | CLOSED | Frame ingestion reads bounded head and tail slices. Backup restoration uses the same 100 MP guard and reads bounded image metadata. PNG and JPEG tail tests passed. |
| A04 | CLOSED | Strict check, 54 unit and integration cases and 5 Chromium cases passed locally. The GitHub Actions run for the verified application commit passed both jobs. |
| A05 | CLOSED | Real OpenCV.js WASM matched the positive control and rejected the negative control. A forced native resize error confirmed release of the allocated destination. Earlier ORB allocations are now cleaned up if subsequent constructors fail. |
| A06 | CLOSED | Worker checks for cancellation before and inside tile work. Chromium exercised cancellation of real registration and kept the workspace usable. No fixed millisecond bound was measured. |
| A07 | CLOSED | Independent same-input benchmark on a 1600×1200 image measured 910.82 ms at base and 310.38 ms on this branch, about 2.93× faster. Maximum output difference was zero for this input. The selection unit tests passed. |
| A08 | CLOSED | ResizeObserver and URL cleanup were inspected. Chromium exercised Deep Zoom and resized the mobile coverage canvas. |
| A09 | CLOSED | The workspace exposes save states and the project store publishes a completed result. Browser persistence was checked by reopening the named project after reload. |
| A10 | CLOSED | npm lockfile and scripts checked. Updated the incompatible esbuild peer and patched Workbox's glob dependency. Final `npm ls --all` and `npm audit` passed. |
| A11 | BLOCKED | Production assets and PWA precache were inspected. Reference files are absent from the branch tree. Rights to upstream-derived material remain unresolved for public release. |
| A12 | CLOSED | Reviewed Arena's notes against the code and recorded the independent results here. |
| A13 | CLOSED | Flat export re-encodes the image and explains EXIF/GPS stripping. Chromium checked the label, exported a file, and restored a project backup without replaying the previous export dialog. |
| A14 | CLOSED | The header and end marker tests cover JPEG EOI and PNG IEND. ICC tests cover complete and incomplete segments and sRGB. |
| A15 | CLOSED | Same-job fallback retained. A regression test shows a late fallback request cannot restart a cancelled job. The real Chromium worker still registers successfully. A browser without worker image decoding was not tested. |
| A16 | CLOSED | Strict TypeScript check passed after restoring the coverage module omitted by the broad ignore rule. The ignore rule now applies to root-level coverage output. |

The missing coverage component was reconstructed using the existing workspace inputs, theme and translation keys, plus the supplied screenshots. Coverage cells use the engine's gain grid and 1.5× threshold. The component exposes frame selection and gap capture. It is a reconstruction of the missing component, so pixel identity with the unavailable original cannot be measured.

## A01 archive import

The restored implementation used JSZip to materialize each complete entry before checking its actual length. The 1000:1 limit described by Arena was absent from the import path.

The reader slices the ZIP footer, central directory and local records from the input blob. It accepts the single-disk STORE and DEFLATE methods used by Studio backups. The reader rejects unsupported ZIP variants, ambiguous paths, overlapping data and disagreement between local and central records. ZIP64 and encrypted ZIPs fall outside the supported backup format. JSZip still writes backups and exports.

The limits are 16,000 directory entries, 512 MiB compressed input, 16 MiB central directory, 128 MiB per file, 8 MiB for `project.json`, 512 MiB total decoded content and a 1000:1 expansion limit per file. The native [Compression Streams API](https://compression.spec.whatwg.org/) receives DEFLATE input in 1 KiB slices. Every output chunk is checked before it is retained, counted against the declared length, remaining total budget, per-file ceiling and expansion ceiling. On violation, the reader cancels the upstream stream. A bounded decoder chunk can be in flight while the cap is checked. Exact decoded length and CRC are checked before storage.

DEFLATE import requires a browser with `DecompressionStream('deflate-raw')` support. When browser support is absent, the importer reports the error and rolls back.

Assets staged under a new project ID are bounded by the same budgets. The record becomes visible only after the final IndexedDB transaction commits. Abort and storage errors remove staged blobs. Cleanup errors are reported if the storage backend cannot remove the files. The original project stays available and a current fused result keeps its validity when the imported blob keys are remapped.

Acceptance tests used small ordinary ZIP data, a tiny output budget on a real DEFLATE stream and in-memory metadata and boundary checks. They verify empty or incomplete input, entry count, per-file and cumulative size, the 1000:1 boundary, CRC disagreement, unsupported entries, path safety, duplicate names, cancellation, storage failure and legacy STORE/DEFLATE restoration including descriptor-based data.

## Local verification

| Check | Evidence |
| --- | --- |
| TypeScript | `npm run lint` passed with strict mode. |
| Unit and integration | 54 passed, 0 failed or skipped. Includes real OpenCV.js WASM, storage, ZIP streams and worker bridge regression coverage. |
| Browser | 5 passed, 0 failed or skipped on Chromium with real OpenCV.js WASM and browser storage. The run included both languages and themes, creation and imports, verified registration, coverage, fusion, deep zoom, comparison, reopen after reload, flat export, backup download and restore, registration cancellation and mobile resizing. |
| Production build | `npm run build` passed with Vite and Workbox. The output contained 13 files. All 16 precache references and local HTML asset references resolved. Bundle size and Vite import warnings remain. |
| Dependencies | `npm ls --all` reported no tree problems and `npm audit` reported 0 vulnerabilities at verification time. |
| Secret patterns | The 16 recovered commit trees were searched for private key headers and common credential formats. No matches. This is a pattern scan. |

## Licensing and GitHub

`public/assets/aistudio/` was deleted in the recovered branch. No entries were restored to that path, and the production output contains no reference assets. The 24 entries remain in the pre-existing base history. The native bridge is a reference wrapper and the original C++ core is absent from the active tree and build. The web code documents concepts from Detailed Capture. Its upstream manifest does not provide an explicit license grant for its own source. Permission for any upstream-derived code or artwork is a public release blocker.

| Delivery check | Evidence |
| --- | --- |
| Branch | [fix/dc21-engineering-hardening](https://github.com/aalmkhlafi77-sudo/Detailed-Capture-Studio/tree/fix/dc21-engineering-hardening) pushed and checked against the verified application commit. |
| Draft pull request | [#1](https://github.com/aalmkhlafi77-sudo/Detailed-Capture-Studio/pull/1), draft against `main`. |
| GitHub CI | [Application run](https://github.com/aalmkhlafi77-sudo/Detailed-Capture-Studio/actions/runs/47813680573) passed the `unit` and `e2e` jobs. The [pull request checks](https://github.com/aalmkhlafi77-sudo/Detailed-Capture-Studio/pull/1/checks) show the results for the latest branch tip including this report. |

The remote `main` pointer matched the base at verification. Real phone hardware, browser engines other than Chromium and storage failure in a real browser remain outside the measured test coverage. Storage failures and cancellation were tested with the IndexedDB fallback in integration tests.
