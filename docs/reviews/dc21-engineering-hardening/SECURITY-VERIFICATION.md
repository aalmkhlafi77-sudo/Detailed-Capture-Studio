# Security Verification (DC21)

## A01 — malicious `.dcap.zip` import
- Central directory parsed from raw bytes before any inflation; rejects non-ZIP, truncated CD, bad signatures, out-of-range offsets.
- Pre-inflate limits: ≤16 000 entries, ≤128 MB uncompressed/entry, ≤512 MB total, deflate ratio ≤1000:1, per-entry path + extension allowlist.
- Post-inflate byte length re-checked against the central-directory claim (lying headers caught).
- >512 MB archive file rejected up front.
- Tests (`tests/archive.test.ts`): patched 10 GB-claim bomb, traversal entries, ratio bombs, oversized file, non-ZIP, valid round-trips. All pass.

## A02 — path traversal
Segment-based rejection (`a/../b`, `..\x`, `/abs`, `C:\x`, NUL, backslashes). Round-trip import test with Arabic frame names passes.

## A03 — memory exhaustion via huge images
Files >2 MB are never fully buffered: 2 MB head + 64 KB tail via `Blob.slice`; `MAX_IMPORT_PIXELS` (100 MP ≈ 400 MB RGBA) rejects before worker decode.

## A13/A14 — metadata
EXIF/ICC parsing bounded (ICC reassembly ≤8 MB, classifier ≤64 KB). Flat exports are canvas re-encodes ⇒ EXIF/GPS always stripped; raw `.dcap.zip` preserves originals only when the user keeps the explicit toggle off.

## A15 — worker bridge
`NEEDS_MAIN_DECODE` fallback retries reuse the same `jobId`; cancel/progress stay correlated; no unbounded retries.

## Results
`tsc --noEmit` exit 0 · unit 42/42 pass · e2e 4/4 pass (includes the real import/ingest path).
