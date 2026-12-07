// F-phase visual regression: screenshots of home + workspace at required
// viewports x locales x themes. Run with dev server already on :3000.
import { chromium } from 'playwright';
import fs from 'node:fs';

const OUT = 'docs/reviews/dc21-engineering-hardening/screenshots';
fs.mkdirSync(OUT, { recursive: true });
const viewports = [
  [360, 800], [390, 844], [768, 1024], [1366, 768], [1440, 900], [1920, 1080],
];
const results = [];
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] });

async function shot(page, name) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
  results.push(name);
}

for (const [w, h] of viewports) {
  for (const lang of ['en', 'ar']) {
    for (const theme of ['light', 'dark']) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e).slice(0, 120)));
      await page.goto('http://localhost:3000/');
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(800);
      if (lang === 'ar') await page.getByRole('button', { name: /العربية/ }).click();
      await page.waitForTimeout(300);
      if (theme === 'dark') {
        const t = page.getByRole('button', { name: /Dark|مظلم/ });
        if (await t.count()) await t.first().click();
        await page.waitForTimeout(300);
      }
      await shot(page, `home-${w}x${h}-${lang}-${theme}`);
      if (errors.length) results.push(`ERRORS ${w}x${h} ${lang} ${theme}: ${errors.join('; ')}`);
      await ctx.close();
    }
  }
}

// Workspace screenshots at representative combos via demo project
for (const [w, h, lang, theme] of [
  [390, 844, 'ar', 'dark'],
  [1366, 768, 'en', 'light'],
  [1920, 1080, 'ar', 'light'],
]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 120)));
  await page.goto('http://localhost:3000/');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(800);
  if (lang === 'ar') await page.getByRole('button', { name: /العربية/ }).click();
  if (theme === 'dark') {
    const t = page.getByRole('button', { name: /Dark|مظلم/ });
    if (await t.count()) await t.first().click();
  }
  await page.getByRole('button', { name: /Demo Project|تجريبي/ }).click();
  await page.getByTestId('coverage-canvas').waitFor({ timeout: 180000 });
  await page.waitForTimeout(1500);
  await shot(page, `workspace-${w}x${h}-${lang}-${theme}`);
  // open Deep Zoom view if available
  const dz = page.getByRole('button', { name: /Deep Zoom|التقريب العميق/ });
  if (await dz.count()) {
    await dz.first().click();
    await page.waitForTimeout(2500);
    await shot(page, `deepzoom-${w}x${h}-${lang}-${theme}`);
  }
  if (errors.length) results.push(`ERRORS ws ${w}x${h} ${lang} ${theme}: ${errors.join('; ')}`);
  await ctx.close();
}

await browser.close();
fs.writeFileSync(`${OUT}/manifest.txt`, results.join('\n') + '\n');
console.log('DONE', results.length, 'artifacts');
