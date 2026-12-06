import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function renderIcon(size, maskable) {
  const buf = Buffer.alloc(size * size * 4);
  const padScale = maskable ? 0.72 : 0.88;
  const offset = (1 - padScale) * 0.5;

  const drawStrokeRect = (nx, ny, x0, y0, w, h, t, r, g, b, a = 1) => {
    const insideOuter = nx >= x0 - t && nx <= x0 + w + t && ny >= y0 - t && ny <= y0 + h + t;
    const insideInner = nx >= x0 + t && nx <= x0 + w - t && ny >= y0 + t && ny <= y0 + h - t;
    return insideOuter && !insideInner ? [r, g, b, a] : null;
  };

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const idx = (py * size + px) * 4;
      const u = px / size;
      const v = py / size;

      // Subtle navy-slate gradient background
      let r = Math.round(11 + (1 - u) * 6);
      let g = Math.round(17 + (1 - v) * 8);
      let b = Math.round(32 + (u + v) * 6);
      let a = 255;

      // Normalized coordinate in safe-zone box [0..1]
      const nx = (u - offset) / padScale;
      const ny = (v - offset) / padScale;

      if (nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1) {
        // Overview outer frame (slate)
        const f1 = drawStrokeRect(nx, ny, 0.14, 0.16, 0.50, 0.42, 0.028, 100, 116, 139);
        if (f1) {
          [r, g, b] = f1;
        }
        // Highlighted overlap region (sky blue)
        if (nx >= 0.28 && nx <= 0.62 && ny >= 0.30 && ny <= 0.58) {
          r = Math.round(r * 0.75 + 14 * 0.25);
          g = Math.round(g * 0.75 + 165 * 0.25);
          b = Math.round(b * 0.75 + 233 * 0.25);
        }
        const f2 = drawStrokeRect(nx, ny, 0.28, 0.30, 0.34, 0.28, 0.028, 56, 189, 248);
        if (f2) {
          [r, g, b] = f2;
        }
        // Verified high-detail lens box (emerald)
        if (nx >= 0.46 && nx <= 0.86 && ny >= 0.46 && ny <= 0.84) {
          r = 15;
          g = 23;
          b = 42;
        }
        const f3 = drawStrokeRect(nx, ny, 0.46, 0.46, 0.40, 0.38, 0.028, 16, 185, 129);
        if (f3) {
          [r, g, b] = f3;
        }
        // Magnifier circle inside emerald box
        const dx = nx - 0.66;
        const dy = ny - 0.65;
        const dist = Math.hypot(dx, dy);
        if (Math.abs(dist - 0.095) <= 0.02) {
          r = 16;
          g = 185;
          b = 129;
        }
        // Magnifier handle
        const hx = nx - 0.73;
        const hy = ny - 0.72;
        if (hx >= 0 && hx <= 0.085 && Math.abs(hx - hy) <= 0.022) {
          r = 16;
          g = 185;
          b = 129;
        }
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = a;
    }
  }
  return encodePng(size, size, buf);
}

const outDir = path.resolve('public');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'pwa-192x192.png'), renderIcon(192, false));
fs.writeFileSync(path.join(outDir, 'pwa-512x512.png'), renderIcon(512, false));
fs.writeFileSync(path.join(outDir, 'pwa-maskable-512x512.png'), renderIcon(512, true));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), renderIcon(180, false));
console.log('Generated PWA PNG icons successfully.');
