import { defineConfig, devices } from '@playwright/test';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

/**
 * FZ Poket! E2E config.
 *
 * Server topology (docs/DEMO.md):
 *   - engine :8090  Rust fz-service (cargo run -p fz-service)
 *   - edge   :8080  Go fzd (go run ./edge/cmd/fzd, proxies /api/v1 to engine)
 *   - web    :5173  vite dev fallback (SPA only, API unavailable)
 *
 * webServer selection (auto-detected at config load):
 *   1. Full-stack: Go + Rust toolchains present AND web/dist built.
 *      Playwright starts the edge (ENGINE_URL wired to :8090).
 *      The engine itself is expected to run in a separate terminal
 *      (`cargo run -p fz-service`); set FZ_E2E_START_ENGINE=1 to have the
 *      config chain `cargo run -p fz-service & go run ./edge/cmd/fzd`.
 *   2. Vite fallback: vite dev server on :5173 for SPA-only checks.
 *
 * Run from the repo root:
 *   npx playwright test --config tests/e2e/playwright.config.ts
 * (the repo root package.json has no "type": "module", so the explicit
 *  --config flag is required for playwright to load this file as ESM.)
 */

const repoRoot = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));

function toolchainAvailable(cmd: string): boolean {
  try {
    execSync(`${cmd} version`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const hasGo = toolchainAvailable('go');
const hasRust = toolchainAvailable('cargo');
let hasDist = false;
try {
  hasDist = readFileSync(`${repoRoot}/web/dist/index.html`, 'utf8').length > 0;
} catch {
  hasDist = false;
}
const fullStack = hasGo && hasRust && hasDist;
const baseURL = fullStack ? 'http://localhost:8080' : 'http://localhost:5173';
// CI 预起全栈时，Playwright 不再自行拉起服务（避免端口冲突）。
const startServer = process.env.FZ_E2E_NO_WEBSERVER !== '1';

const webServerCommand = fullStack
  ? process.env.FZ_E2E_START_ENGINE === '1'
    ? 'cargo run -p fz-service & go run ./edge/cmd/fzd'
    : 'go run ./edge/cmd/fzd'
  : 'npm --workspace web run dev';

export default defineConfig({
  testDir: './',
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], [['html', { open: 'never' }]]] : [['list']],

  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } },
      testMatch: /real-flow\.spec\.ts/,
    },
    {
      name: 'chromium-mobile',
      use: { ...devices['iPhone 13'] },
      testMatch: /real-flow\.spec\.ts/,
    },
    {
      name: 'real-mode',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } },
      testMatch: /real-mode\.spec\.ts/,
    },
    {
      name: 'growth-module',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
      testMatch: /growth-module\.spec\.ts/,
    },
    {
      name: 'scene-visual',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
      testMatch: /scene-visual\.spec\.ts/,
    },
    {
      name: 'dust-wallet',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
      testMatch: /dust-wallet\.spec\.ts/,
    },
    {
      name: 'scene-interactive',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
      testMatch: /scene-interactive\.spec\.ts/,
    },
    {
      name: 'battle',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
      testMatch: /battle\.spec\.ts/,
    },
  ],

  webServer: startServer
    ? {
        command: webServerCommand,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        cwd: repoRoot,
        env: fullStack ? { ENGINE_URL: 'http://127.0.0.1:8090' } : {},
      }
    : undefined,
});
