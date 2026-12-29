# Turbo Dash — visual browser tests

These tests launch the real Turbo Dash development server in Chromium with WebGL enabled
through SwiftShader. They verify the initial menu, the Formula/GT/Buggy GLB load events,
canvas dimensions, the transition into a race, and the mobile viewport flow.

## Run locally

From the repository root:

```bash
cd tests/e2e
npm install --no-package-lock
npx playwright install chromium
npm test
```

The test runner starts `npm run dev` on port 4173 automatically. Results are written to
`tests/e2e/test-results` and the HTML report to `tests/e2e/playwright-report`.

The first visual smoke test saves screenshots of the menu, each kart preset, and a race in
progress. In GitHub Actions, the screenshots, HTML report, traces, videos (on failure), and
browser diagnostics are uploaded as the `turbo-dash-visual-evidence` artifact.

Use `PLAYWRIGHT_BASE_URL` to test an already running preview URL instead of the local server.
