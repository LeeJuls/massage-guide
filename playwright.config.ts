import { defineConfig } from '@playwright/test';

/**
 * The installed Chrome is used, so no browser is downloaded. Two builds are tested:
 * `.cache/fixture` with fake content (every behaviour), and `dist/pages` with the real files (the main path).
 */
const ci = !!process.env.CI;
const PORT = { fixture: 4181, pages: 4182 };
const serve = (mode: string, outDir: string, port: number) => ({
  command: `npx vite build --mode ${mode} --logLevel warn && npx vite preview --mode ${mode} --outDir ${outDir} --port ${port} --strictPort`,
  url: `http://localhost:${port}`,
  reuseExistingServer: false,
  timeout: 90_000,
});

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  workers: ci ? 2 : 8,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 6_000 },
  reporter: [['list']],
  use: { channel: 'chrome', actionTimeout: 6_000, launchOptions: { args: ['--enable-unsafe-swiftshader'] } },
  projects: [
    { name: 'fixture', testIgnore: /(real|demo|work|areas)\.spec/, use: { baseURL: `http://localhost:${PORT.fixture}` } },
    { name: 'real', testMatch: /(real|demo|work|areas)\.spec/, use: { baseURL: `http://localhost:${PORT.pages}` } },
  ],
  webServer: [serve('fixture', '.cache/fixture', PORT.fixture), serve('pages', 'dist/pages', PORT.pages)],
});
