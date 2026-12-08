import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';

const containerChromium = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const resolvedExecutablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  (fs.existsSync(containerChromium) ? containerChromium : undefined);

// E2E runs against the real Vite dev server (no engine mocking): the OpenCV.js
// WASM pipeline executes exactly as in production.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 30_000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:3000',
    headless: true,
    viewport: { width: 1366, height: 768 },
    screenshot: 'only-on-failure',
    // Video/trace recording spawns ffmpeg per test and is a major memory consumer
    // in small CI containers (2 GB); screenshots on failure are kept instead.
    // Enable for local debugging with PW_RECORD=1.
    video: process.env.PW_RECORD === '1' ? 'retain-on-failure' : 'off',
    trace: process.env.PW_RECORD === '1' ? 'retain-on-failure' : 'off',
    launchOptions: {
      ...(resolvedExecutablePath ? { executablePath: resolvedExecutablePath } : {}),
      // Containers often have a tiny /dev/shm; without this flag Chromium
      // crashes mid-run while the OpenCV WASM heap grows.
      args: [
        '--disable-dev-shm-usage',
        '--no-sandbox',
        // Keep the renderer lean: this suite must also run in small CI containers.
        '--js-flags=--max-old-space-size=768',
        '--disable-features=Translate,BackForwardCache,Prerender2',
        '--disable-background-networking',
        '--disable-component-update',
        '--disable-sync',
        '--mute-audio',
      ],
    },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --strictPort',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // The Playwright runner and the Vite dev server share the CI container's
    // RAM; keep both node processes well inside a 2 GB budget.
    env: { NODE_OPTIONS: '--max-old-space-size=768' },
  },
});
