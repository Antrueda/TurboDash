import { expect, test } from '@playwright/test';

const requiredKartStyles = ['formula', 'sport', 'buggy'];

test('menu, optimized karts and race render without runtime errors', async ({ page }, testInfo) => {
  const loadedKartStyles = new Set();
  const pageErrors = [];
  const consoleErrors = [];
  const failedKartRequests = [];

  page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message));
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error') consoleErrors.push(text);
    const loaded = text.match(/\[TurboDash\] GLB kart ready: (formula|sport|buggy)/);
    if (loaded) loadedKartStyles.add(loaded[1]);
  });
  page.on('requestfailed', (request) => {
    if (request.url().includes('/assets/models/karts/')) {
      failedKartRequests.push(`${request.url()} — ${request.failure()?.errorText ?? 'request failed'}`);
    }
  });

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('title-overlay')).toBeVisible();

  const canvas = page.getByTestId('race-canvas-container').locator('canvas');
  await expect(canvas).toBeVisible();
  await expect.poll(
    () => requiredKartStyles.every((style) => loadedKartStyles.has(style)),
    { message: 'The Formula, GT and Buggy GLB models should all load', timeout: 45_000 },
  ).toBe(true);

  const canvasSize = await canvas.evaluate((element) => ({
    width: element.width,
    height: element.height,
  }));
  expect(canvasSize.width).toBeGreaterThan(0);
  expect(canvasSize.height).toBeGreaterThan(0);

  await page.screenshot({
    path: testInfo.outputPath('01-menu-and-kart-preview.png'),
    fullPage: true,
    animations: 'disabled',
  });

  const kartPresets = [
    { id: 'sonic-rayo', style: 'formula' },
    { id: 'fuego-turbo', style: 'sport' },
    { id: 'cometa-verde', style: 'buggy' },
  ];

  for (const kart of kartPresets) {
    const selector = page.getByTestId(`kart-preset-${kart.id}`);
    await selector.click();
    await expect(selector).toHaveAttribute('data-kart-body-style', kart.style);
    await page.screenshot({
      path: testInfo.outputPath(`kart-${kart.style}.png`),
      fullPage: true,
      animations: 'disabled',
    });
  }

  await page.getByTestId('start-race').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing', { timeout: 20_000 });
  await expect(page.getByTestId('race-canvas-container').locator('canvas')).toBeVisible();
  await page.waitForTimeout(1_500);

  await page.screenshot({
    path: testInfo.outputPath('race-in-progress.png'),
    fullPage: true,
    animations: 'disabled',
  });

  await testInfo.attach('browser-diagnostics.json', {
    body: Buffer.from(JSON.stringify({
      loadedKartStyles: [...loadedKartStyles],
      pageErrors,
      consoleErrors,
      failedKartRequests,
      canvasSize,
      finalPhase: await page.locator('body').getAttribute('data-state'),
    }, null, 2)),
    contentType: 'application/json',
  });

  expect(pageErrors, 'Uncaught browser errors').toEqual([]);
  expect(failedKartRequests, 'Optimized kart GLB requests').toEqual([]);
});

test('mobile viewport can open the menu and start a race', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  await expect(page.getByTestId('title-overlay')).toBeVisible();
  await expect(page.getByTestId('race-canvas-container').locator('canvas')).toBeVisible();

  await page.getByTestId('start-race').click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'playing', { timeout: 20_000 });
  await expect(page.getByTestId('race-canvas-container').locator('canvas')).toBeVisible();
});
