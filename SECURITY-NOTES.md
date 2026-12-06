# Security & Privacy Architecture Notes

1. **100% Local Processing**:
   - Zero photographs, project files, calibration data, or exports are uploaded to any external server or cloud AI model.
   - Zero API keys, user accounts, or external secrets are stored or required.

2. **Input Validation & Archive Hardening**:
   - Uploaded images verify MIME signature / binary magic bytes (`FF D8 FF` JPEG, `89 50 4E 47` PNG, `52 49 46 46` WEBP, `49 49`/`4D 4D` TIFF) and container integrity (truncation checks for JPEG EOI `FF D9` and PNG `IEND`) before acceptance.
   - Imported `.dcap.zip` project backups enforce:
     - Path traversal rejection (`..`, absolute paths, Windows backslashes).
     - Strict allowlist of file extensions inside archives (`.json`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.tif`, `.tiff`, `.dzi`).
     - Decompression bomb bounds (max entry count <= 5,000, max uncompressed total <= 1.5 GB, max single JSON <= 32 MB).
     - Filename sanitization stripping control characters and path separators.
   - Corrupted or malformed image payloads are caught safely inside worker decoders and surfaced via localized `UserError` messages without crashing the UI or corrupting existing project state.

3. **Public Gallery Privacy & Metadata Control**:
   - Flat exports support stripping EXIF/camera metadata (enabled automatically when exporting via Canvas encoders or explicitly stripped).
   - Standalone **E-Commerce Product Gallery ZIP** excludes raw close-up source photographs, EXIF details, and internal project files by default, shipping only public display tiles, thumbnail, and sanitized viewer metadata.

4. **XSS & Content Security Policy (CSP)**:
   - No raw HTML injection (`dangerouslySetInnerHTML` avoided); standalone gallery `viewer` renders metadata strictly via `textContent` / JSON escaping (`</script>` escaped).
   - Recommended Hostinger CSP headers documented in `HOSTINGER-DEPLOYMENT.md`.
