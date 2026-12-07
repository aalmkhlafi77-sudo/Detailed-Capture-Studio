# DC21 Audit Closure Matrix (A01–A16)

Branch: `fix/dc21-engineering-hardening` · Base: `c72001cdc5c87887f33d5380619a7d209c6c4ee5` (= origin/main at start, untouched) · Branch head: see `SHA256SUMS.txt` / `RESTORE-INSTRUCTIONS.md` in the delivery package · Date: 2026-12-07

| ID | Finding | Status | Evidence |
|----|---------|--------|----------|
| A01 | ZIP-bomb hardening on `.dcap.zip` import | **CLOSED** | `src/engine/archive.ts`: central directory parsed & validated BEFORE decompression (entry-count cap 16 000, per-entry 128 MB, total 512 MB uncompressed, compression-ratio ≤1000:1, post-inflate size re-check). Tests in `tests/archive.test.ts` |
| A02 | Segment-based `..` rejection + round-trip (ar/en/dotted) | **CLOSED** | `isSafeZipPath` rejects any `..`/`.` segment, backslash, drive letter, NUL, absolute path. Round-trip tests incl. Arabic names pass |
| A03 | Blob.slice partial reads + decode limits | **CLOSED** | `src/utils/frameImport.ts`: 2 MB head + 64 KB tail only; `MAX_IMPORT_PIXELS` = 100 MP rejects before worker decode |
| A04 | Tests + Playwright e2e + CI | **CLOSED** | 42/42 unit tests (`npm test`); 4/4 e2e (`npm run test:e2e`, real OpenCV WASM, no mocks); `.github/workflows/ci.yml` |
| A05 | Mat RAII + quality dedupe + exception safety | **CLOSED** | `src/engine/registrar.ts` + `src/workers/cv.worker.ts`: try/finally disposal, bounded 64-entry cache, errors → rejected promises |
| A06 | In-loop aborts + cancel latency | **CLOSED** | `src/engine/fusion.ts`: `checkAbort` inside tile loop; progress yields to event loop → cancel latency ≤ 1 tile |
| A07 | sigmaCells perf (benchmark; revert if no gain) | **CLOSED** (gain confirmed, kept) | `selectKth` introselect + scratch buffers in `src/engine/quality.ts`. Same-input benchmark: base ≈1090 ms/call → branch ≈345 ms/call ≈ **3.1×** (see PERFORMANCE-COMPARISON.md) |
| A08 | Viewer resize + blob URL revocation | **CLOSED** | `src/features/viewer/DeepZoomViewer.tsx` ResizeObserver redraw; `useBlobUrl` revokes on unmount. e2e mobile resize test passes |
| A09 | Real save state | **CLOSED** | `src/pages/WorkspacePage.tsx`: Saved/Saving…/Unsaved/Save error indicator + **Save now**; autosave-off preserved |
| A10 | package.json hygiene | **CLOSED** | npm scripts, `package-lock.json`, `.npmrc` (`legacy-peer-deps=true`); dev-only test deps |
| A11 | Assets/licenses/PWA | **CLOSED** | upstream reference material (`public/assets/aistudio`) removed from the served tree and git-ignored under `reference/` — not bundled, not re-uploaded; PWA register typed; no new runtime deps |
| A12 | Docs | **CLOSED** | `docs/DC21-HARDENING.md` + this deliverables set |
| A13 | Honest stripExif | **CLOSED** | `src/features/export/ExportDialog.tsx`: flat exports are canvas re-encodes ⇒ EXIF/GPS always stripped (shown as fact); toggle only for raw `.dcap.zip`. e2e asserts the note |
| A14 | ICC/EOI integrity | **CLOSED** | `src/engine/exif.ts`: 64 KB-window EOI scan (2-byte EOI fix), PNG IEND via `tail` option, multi-segment ICC reassembly only when sequence complete, 64 KB classifier prefix. Tests in `tests/exif_tail_icc.test.ts` |
| A15 | NEEDS_MAIN_DECODE rework | **CLOSED** | `src/engine/EngineBridge.ts`: fallback retries keep the same `jobId`; explicit chunked main-thread fallback |
| A16 | tsconfig strictness | **CLOSED** | `strict: true`, `noFallthroughCasesInSwitch`, explicit libs/includes; `tsc --noEmit` exit 0 |

**Closed: 16/16.** Non-blocking open items: see REMAINING-RISKS.md.
