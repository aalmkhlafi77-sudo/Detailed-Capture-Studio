# Data Integrity Report (DC21)

- **Persistence round-trips** (`tests/storage.test.ts`): project save/get/list, cascade delete removes frame blobs (no orphans), OPFS put/get/delete, deterministic `computeInputHash` (changes when registration changes → fusion staleness detection intact).
- **Archive round-trip**: export → import preserves project name (incl. Arabic), frame names (Arabic/dotted), blobs, registration metadata; stored under a new project id.
- **A14 metadata integrity** (`tests/exif_tail_icc.test.ts`): JPEG EOI (2-byte `FF D9`) in a 64 KB tail window, missing EOI ⇒ `truncated`; PNG IEND in-head or via `tail`; multi-segment APP2 ICC reassembled in sequence order only when complete (else fallback to first chunk); unknown profiles stay `unknown` (no false warning). IHDR-only head slice (bytes 0..33) parses dimensions.
- **Fusion provenance** (`tests/fusion.test.ts`): `inspectFusionPoint` maps output pixel → seam label → source frame with frame coords and scale; label 0 = overview; out-of-bounds falls back correctly.
- **E2E persistence**: full pipeline reloads the page after fusion and the project is still loaded.
