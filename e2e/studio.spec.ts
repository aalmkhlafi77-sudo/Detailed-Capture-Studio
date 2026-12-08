import { test, expect, type Page } from '@playwright/test';
import zlib from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Real end-to-end tests against the unmodified engine (no mocks): the
// OpenCV.js WASM registration + fusion pipeline runs exactly as in production.
// Images are generated small (memory-safe for CI containers) but textured so
// ORB can genuinely match the close-ups against the overview.

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const combined = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crc]);
}

/** Deterministic high-contrast textured RGB PNG (crop window selects the region). */
function makePng(w: number, h: number, crop?: { x: number; y: number; w: number; h: number }): Buffer {
  const ox = crop?.x ?? 0;
  const oy = crop?.y ?? 0;
  const cw = crop?.w ?? 1;
  const ch = crop?.h ?? 1;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const stride = w * 3;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const nx = ox + ((x + 0.5) / w) * cw;
      const ny = oy + ((y + 0.5) / h) * ch;
      let acc = 128;
      for (let k = 1; k <= 5; k++) {
        const f = k * 7.3;
        const v = Math.sin(nx * f + ny * (k * 3.1)) + Math.cos(ny * (f * 1.17) - nx * (k * 2.7));
        if (v > 0.55) acc += 30;
        else if (v < -0.65) acc -= 26;
      }
      const lum = Math.max(12, Math.min(242, Math.round(acc)));
      const o = y * (stride + 1) + 1 + x * 3;
      raw[o] = lum;
      raw[o + 1] = Math.max(10, Math.min(245, Math.round(lum * 0.92 + 12 * (nx % 1))));
      raw[o + 2] = Math.max(10, Math.min(245, Math.round(lum * 0.85 + 22 * (ny % 1))));
    }
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

let tmpDir: string;
test.beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-e2e-'));
  // Overview 640x420; two overlapping close-up crops of the same master scene.
  fs.writeFileSync(path.join(tmpDir, 'overview.png'), makePng(480, 315));
  fs.writeFileSync(path.join(tmpDir, 'closeup1.png'), makePng(300, 195, { x: 0.15, y: 0.2, w: 0.45, h: 0.45 }));
  fs.writeFileSync(path.join(tmpDir, 'closeup2.png'), makePng(300, 195, { x: 0.45, y: 0.4, w: 0.4, h: 0.4 }));
});

test.afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function createProjectWithFrames(page: Page): Promise<void> {
  await page.goto('/');
  // Wait for full hydration (dev-server lazy chunks) so clicks are not lost.
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'New Project', exact: true }).click();
  const chooserDialog = page.getByRole('dialog');
  await expect(chooserDialog).toBeVisible({ timeout: 15_000 });
  await chooserDialog.getByRole('button', { name: /Detailed Capture Studio/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await page.locator('#np-name').fill('E2E Textured Rug');
  // Scope to the dialog: the home page has its own (import) file input.
  await dialog.locator('input[type=file]').setInputFiles(path.join(tmpDir, 'overview.png'));
  await expect(page.getByText(/480 × 315/i).first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Create Project', exact: true }).click();
  // New projects launch in Guided Workflow; switch to Advanced Studio for coverage/fusion tools.
  const advBtn = page.getByRole('button', { name: 'Advanced Studio', exact: true });
  await expect(advBtn).toBeVisible({ timeout: 30_000 });
  await advBtn.click();
  // Workspace opens in coverage mode. Poll (instead of a single long expect) so a
  // transient renderer crash surfaces as a short, debuggable failure and so we can
  // log page errors instead of only the generic "Target crashed".
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 200)));
  let canvasSeen = false;
  for (let i = 0; i < 12 && !canvasSeen; i++) {
    await page.waitForTimeout(1_000);
    if (page.isClosed()) break;
    canvasSeen = (await page.getByTestId('coverage-canvas').count().catch(() => 0)) > 0;
  }
  if (!canvasSeen) {
    throw new Error(
      'coverage-canvas never appeared. pageErrors=' + JSON.stringify(pageErrors.slice(0, 5)) +
      ' closed=' + page.isClosed() + ' url=' + page.url()
    );
  }
  await expect(page.getByText('overview.png').first()).toBeAttached({ timeout: 120_000 });

  // Add two close-ups through the sidebar file input.
  await page.locator('input[type=file][multiple]').setInputFiles([
    path.join(tmpDir, 'closeup1.png'),
    path.join(tmpDir, 'closeup2.png'),
  ]);
  await expect(page.getByText('closeup1.png').first()).toBeAttached({ timeout: 240_000 });
  await expect(page.getByText('closeup2.png').first()).toBeAttached({ timeout: 240_000 });
}

test('home page loads in English and switches to Arabic RTL', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);
  await expect(page.getByText(/No capture projects yet/i).first()).toBeVisible({ timeout: 30_000 });
  const before = await page.evaluate(() => document.documentElement.dir);
  expect(before).toBe('ltr');
  const themeControl = page.getByRole('button', { name: /^(Dark|Light) Studio$/ });
  const initialDark = await page.locator('html').evaluate((html) => html.classList.contains('dark'));
  await themeControl.click();
  await expect.poll(() => page.locator('html').evaluate((html) => html.classList.contains('dark'))).toBe(!initialDark);
  await themeControl.click();
  await expect.poll(() => page.locator('html').evaluate((html) => html.classList.contains('dark'))).toBe(initialDark);
  await page
    .getByRole('button', { name: /العربية|English/i })
    .first()
    .click();
  await page.waitForFunction(() => document.documentElement.dir === 'rtl', null, { timeout: 15_000 });
});

test('full pipeline: create project, add close-ups, register, fuse, view, persist after reload', async ({ page }) => {
  await createProjectWithFrames(page);

  // Register (real OpenCV.js ORB pipeline in the worker). The button is
  // disabled while frames ingest/persist, so wait until it is enabled.
  const registerBtn = page.getByRole('button', { name: 'Analyze & Register', exact: true });
  await expect(registerBtn).toBeEnabled({ timeout: 120_000 });
  await registerBtn.click();
  // Registration completes when the footer coverage summary appears
  // ("N/M Verified · x% covered") — the footer always contains a %, so wait
  // for the summary text instead of a progress percent disappearing.
  const statusFooter = page.locator('footer:not([data-testid="designer-signature"])');
  await expect(statusFooter).toContainText(/covered/i, { timeout: 300_000 });
  await expect(statusFooter).toContainText(/2\/2 Verified/i);

  // Fuse (real tiled fusion + pyramid build).
  const fuseBtn = page.getByRole('button', { name: 'Fuse Final Image', exact: true });
  await expect(fuseBtn).toBeEnabled({ timeout: 120_000 });
  await fuseBtn.click();

  // Viewer mode shows the OpenSeadragon stage once fusion committed.
  await page.getByRole('button', { name: 'Deep Zoom', exact: true }).click();
  await expect(page.getByTestId('osd-viewer')).toBeVisible({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.getByTestId('compare-stage')).toBeVisible();
  await page.getByRole('button', { name: 'Deep Zoom', exact: true }).click();

  // Reload: project must persist (local-first storage) & reopen via ?project=... query.
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('osd-viewer')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Projects', exact: true }).first().click();
  const saved = page.locator('article').filter({ hasText: 'E2E Textured Rug' });
  await expect(saved).toBeVisible({ timeout: 60_000 });
  await saved.getByRole('button', { name: 'Open Studio', exact: true }).click();
  await page.getByRole('button', { name: 'Deep Zoom', exact: true }).click();
  await expect(page.getByTestId('osd-viewer')).toBeVisible({ timeout: 60_000 });
});

test('export dialog opens from the workspace and lists all export kinds honestly', async ({ page }) => {
  await createProjectWithFrames(page);
  // Flat-image export needs a fused manifest, so run the real pipeline first.
  const registerBtn = page.getByRole('button', { name: 'Analyze & Register', exact: true });
  await expect(registerBtn).toBeEnabled({ timeout: 120_000 });
  await registerBtn.click();
  await expect(page.locator('footer:not([data-testid="designer-signature"])')).toContainText(/covered/i, { timeout: 300_000 });
  const fuseBtn = page.getByRole('button', { name: 'Fuse Final Image', exact: true });
  await expect(fuseBtn).toBeEnabled({ timeout: 120_000 });
  await fuseBtn.click();
  await page.getByRole('button', { name: 'Deep Zoom', exact: true }).click();
  await expect(page.getByTestId('osd-viewer')).toBeVisible({ timeout: 180_000 });
  await page.getByRole('button', { name: 'Export', exact: true }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /Flat Image/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Project Backup/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Deep Zoom Pyramid/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Gallery/i })).toBeVisible();
  // Flat export states the EXIF fact instead of showing a dead toggle.
  const flatBtn = page.getByRole('button', { name: /Flat Image/i });
  await expect(flatBtn).toBeEnabled({ timeout: 30_000 });
  await flatBtn.click();
  await expect(page.getByText(/EXIF\/GPS metadata is always stripped/i)).toBeVisible({ timeout: 15_000 });
  const generate = page.getByRole('button', { name: 'Generate & Download', exact: true });
  const flat = page.waitForEvent('download');
  await generate.click();
  const flatDownload = await flat;
  expect(flatDownload.suggestedFilename()).toMatch(/\.(png|jpe?g|tiff?)$/i);
  expect(fs.statSync((await flatDownload.path())!).size).toBeGreaterThan(100);

  await page.getByRole('button', { name: /Project Backup/i }).click();
  const backup = page.waitForEvent('download');
  await generate.click();
  const backupDownload = await backup;
  const archivePath = path.join(tmpDir, backupDownload.suggestedFilename());
  await backupDownload.saveAs(archivePath);
  await page.getByRole('dialog').getByText('Cancel', { exact: true }).click();
  await page.getByRole('button', { name: 'Projects', exact: true }).first().click();
  await page.locator('input[accept*="dcap.zip"]').setInputFiles(archivePath);
  await expect(page.getByText(/E2E Textured Rug imported/i)).toBeVisible();
  await page.getByRole('button', { name: 'Advanced Studio', exact: true }).click();
  await expect(page.getByText('closeup1.png').first()).toBeAttached();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Deep Zoom', exact: true }).click();
  await expect(page.getByTestId('osd-viewer')).toBeVisible();
});

test('the workspace cancels an actual registration job and remains usable', async ({ page }) => {
  await createProjectWithFrames(page);
  const register = page.getByRole('button', { name: 'Analyze & Register', exact: true });
  await expect(register).toBeEnabled();
  await register.click();
  await page.getByRole('button', { name: 'Cancel Job', exact: true }).click();
  await expect(page.getByText('Job cancelled.', { exact: true })).toBeVisible();
  await expect(register).toBeEnabled();
  await expect(page.getByTestId('coverage-canvas')).toBeVisible();
});

test('mobile viewport (390x844) renders workspace and canvas follows resizes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createProjectWithFrames(page);
  await expect(page.getByTestId('coverage-canvas')).toBeVisible({ timeout: 30_000 });
  const w1 = await page.getByTestId('coverage-canvas').evaluate((el) => Math.round(el.getBoundingClientRect().width));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.waitForTimeout(800);
  const w2 = await page.getByTestId('coverage-canvas').evaluate((el) => Math.round(el.getBoundingClientRect().width));
  expect(w2).not.toBe(w1); // Responsive stage container must follow viewport width
});
