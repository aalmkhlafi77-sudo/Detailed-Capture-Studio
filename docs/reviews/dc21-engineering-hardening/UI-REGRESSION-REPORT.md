# UI Regression Report (F phase)

30 screenshots captured via `scripts/f-phase-visual.mjs` (real dev server, headless Chromium) in `screenshots/`, **0 page errors** (`screenshots/manifest.txt`):
- Home: 6 viewports (360×800, 390×844, 768×1024, 1366×768, 1440×900, 1920×1080) × {en, ar} × {light, dark} = 24
- Workspace (demo project): 390×844 ar dark, 1366×768 en light, 1920×1080 ar light
- Deep Zoom viewer: same 3 combos

Checks: Arabic RTL renders correctly at all viewports incl. 360×800; dark/light correct everywhere; workspace panels intact at 390×844; canvas resizes with viewport (e2e test 4); A09 save indicator visible ("Saved"); A13 export note verified by e2e; visual identity unchanged (no styling changes in the hardening diff).
