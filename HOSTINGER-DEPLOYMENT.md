# Hostinger Deployment Guide

Detailed Capture Studio runs completely client-side (static assets + Web Workers + WebAssembly + local IndexedDB/OPFS storage). No Node.js backend, external database, or secret keys are required in production.

## 1. Build for Production
```bash
npm run build
```
Upload the entire contents of `dist/` to `public_html/` (or a subdirectory such as `public_html/studio/`).

> **Subdirectory Note**: If deploying under a subpath rather than domain root, build with `npx vite build --base=/studio/` and update `start_url`/`scope` in `vite.config.ts` accordingly.

## 2. Apache `.htaccess` Configuration (Hostinger Shared / Cloud Hosting)
Create or merge the following `.htaccess` inside `public_html/` to serve `.wasm` with the proper MIME type, enable compression, configure SPA routing fallback, and permit Service Worker / camera access over HTTPS:

```apache
# MIME types for WebAssembly and Deep Zoom
AddType application/wasm .wasm
AddType application/xml .dzi
AddType application/javascript .js .mjs

<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteBase /
  # Force HTTPS (required for Camera getUserMedia & Service Worker)
  RewriteCond %{HTTPS} !=on
  RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]

  # SPA History Fallback (skip existing files/directories)
  RewriteCond %{REQUEST_FILENAME} !-f
  RewriteCond %{REQUEST_FILENAME} !-d
  RewriteRule . /index.html [L]
</IfModule>

<IfModule mod_headers.c>
  # Security Headers
  Header always set X-Content-Type-Options "nosniff"
  Header always set X-Frame-Options "SAMEORIGIN"
  Header always set Referrer-Policy "strict-origin-when-cross-origin"
  Header always set Permissions-Policy "camera=(self)"

  # Service Worker freshness
  <FilesMatch "^(sw\.js|registerSW\.js|manifest\.webmanifest)$">
    Header set Cache-Control "no-cache, no-store, must-revalidate"
  </FilesMatch>
</IfModule>

# Optional: Cross-Origin Isolation for multi-threaded SharedArrayBuffer WASM builds
# (Uncomment only if using a pthreads WASM build; note COEP may affect third-party fonts unless cached locally)
# <IfModule mod_headers.c>
#   Header always set Cross-Origin-Opener-Policy "same-origin"
#   Header always set Cross-Origin-Embedder-Policy "require-corp"
# </IfModule>
```

## 3. Standalone E-Commerce Gallery Hosting
Exported E-Commerce Product Gallery `.zip` archives are self-contained static sites (`index.html`, `gallery.js`, `gallery.css`, `image.dzi`, `tiles/`, `thumb.jpg`). Unzip into any Hostinger folder (e.g. `public_html/products/rug-01/`) and embed cleanly in any storefront via:
```html
<iframe
  src="https://yourdomain.com/products/rug-01/index.html"
  title="Interactive Ultra-Detail Product Viewer"
  width="100%"
  height="600"
  loading="lazy"
  allow="fullscreen"
  sandbox="allow-scripts allow-same-origin"
  style="border:0;border-radius:12px;"
></iframe>
```
