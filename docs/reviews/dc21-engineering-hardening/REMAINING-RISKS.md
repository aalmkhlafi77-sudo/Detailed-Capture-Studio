# Remaining Risks

1. CI not yet executed on GitHub Actions (no credentials in the packaging environment); commands verified locally. It runs automatically once the branch is pushed.
2. 2 GB sandbox needs the Playwright memory flags already in `playwright.config.ts`; harmless on normal runners.
3. A01 caps (512 MB total / 128 MB per entry / 16 000 entries) are deliberate policy; raise only deliberately.
4. A03 import limit 100 MP rejects gigapixel images with a clear error (intended).
5. ICC classification is a bounded string-scan heuristic; exotic profiles classify `unknown` without a warning (by design).
6. Screenshots reviewed manually, not pixel-diffed.
7. Push/PR requires the owner's GitHub credentials — see RESTORE-INSTRUCTIONS.md in the delivery package.
