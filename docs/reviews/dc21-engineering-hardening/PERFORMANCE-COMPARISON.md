# Performance Comparison (DC21, A07)

Method: identical synthetic input (1600×1200 gray, 40×30 grid, noise 2.5), same machine, `tsx`, median of repeated calls after warmup. Harness: `scripts/perf-sigma.bench.ts`. Base measured via `git worktree` at `c72001c` with the same harness.

| Build | ms / call | Speedup |
|-------|-----------|---------|
| base `c72001c` (per-cell push + full `sort`) | 1137 / 1111 / 1022 (≈1090 avg) | 1.0× |
| branch (in-place `selectKth` + reusable scratch buffers) | 370 / 346 / 319 (≈345 avg) | **≈3.1×** |

A07 verdict: real, reproducible gain → change kept (no revert).

Other measurements (2 GB sandbox, headless Chromium): unit suite 42 tests in ~4 s; e2e 4 tests pass in ~30 s total (real OpenCV.js WASM pipeline). Absolute numbers will differ on CI runners; the base-vs-branch ratio on identical input is the meaningful comparison.
