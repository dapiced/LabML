import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    colorScheme: 'light',
    trace: 'on-first-retry',
    // The webcam e2e uses Chromium's built-in fake camera (a rolling test
    // pattern) so no real device or permission prompt is involved.
    permissions: ['camera'],
    launchOptions: {
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
      // Lets local sandboxes point at a pre-installed Chromium instead of downloading one.
      ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    },
  },
  // V35 — until this wave there was ONE project: Desktop Chrome, light mode.
  // Every e2e test in the repository ran at 1280 px, which is exactly why six
  // doc pages shipped scrolling sideways on a phone and nobody saw it. The two
  // projects below close that blind spot without paying for it: the full suite
  // still runs once, and only the specs that can actually catch a viewport or
  // a theme regression are replayed.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /routing\.spec\.ts/ },
    {
      name: 'mobile',
      testMatch: /(layout|a11y)\.spec\.ts/,
      use: { ...devices['Pixel 5'] },
    },
    {
      // V35 wave 4 — the axis nobody had added: language.
      //
      // The config declared a viewport and a colour scheme and no locale, so
      // every e2e test in this repository has always run against the ENGLISH
      // UI. Measured: the footer link row overflowed the page by 33 px at
      // 375 px and 15 px at 393 px, on every route — in French only, because
      // French is the longer language. The `mobile` project ran the exact
      // assertion that would have caught it and read 0, because it read it in
      // English. LabML is a bilingual product written by a francophone; the
      // language it is authored in is the one its layouts give way in.
      //
      // Only the layout spec is replayed. Behaviour is language-agnostic and
      // rerunning the whole suite would buy CI minutes, not defects.
      name: 'mobile-fr',
      testMatch: /layout\.spec\.ts/,
      use: { ...devices['Pixel 5'], locale: 'fr-FR' },
    },
    {
      // V72: the accessibility checks, in French. `mobile-fr` replays the
      // layout only; axe had never read a French page. A longer label or a
      // translated name is exactly what a contrast or a role check can miss
      // in the other language.
      name: 'fr',
      testMatch: /a11y\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], locale: 'fr-FR' },
    },
    {
      name: 'dark',
      // Contrast and focus styling are the theme-dependent failures worth
      // guarding; the rest of the suite is theme-agnostic and replaying it
      // would only buy CI minutes.
      testMatch: /a11y\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], colorScheme: 'dark' },
    },
    {
      // V41 — Cloudflare Pages' routing, emulated. `vite preview` serves
      // `index.html` with a 200 for every unknown path and ignores
      // `_redirects`, `_headers` and `404.html`, so the suite above cannot
      // tell a real 404 from a soft one, nor see the headers production
      // sends. `wrangler pages dev` applies the same asset routing Pages
      // does; only the spec that needs it runs there.
      name: 'pages',
      testMatch: /routing\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:8788' },
    },
  ],
  webServer: [
    {
      command: 'npm run preview',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'npx wrangler pages dev dist --port 8788 --ip 127.0.0.1',
      url: 'http://127.0.0.1:8788/',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      // No telemetry from the test runner, and no interactive prompt.
      env: { WRANGLER_SEND_METRICS: 'false', CI: '1' },
    },
  ],
});
