# License Review (A11)

- Repository license untouched; no license created for the original owner.
- `THIRD-PARTY-LICENSES.md` remains the attribution source (OpenCV.js BSD-3, JSZip MIT, React MIT, etc.). Playwright + fake-indexeddb added as **devDependencies only** — not shipped in the production bundle.
- Upstream reference material (`public/assets/aistudio/*`, present in base commit) was removed from the served `public/` tree by this branch and is git-ignored under `reference/`: not bundled, not deployed, not re-uploaded. (Note: the blobs still exist in the base history on GitHub — that is upstream's pre-existing state, not added by this branch; the branch diff only deletes them.)
- PWA assets are the project's own; `virtual:pwa-register` typed in `src/vite-env.d.ts` (if present) / vite client types.
- No new runtime dependencies.
