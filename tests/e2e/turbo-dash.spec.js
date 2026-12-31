import { expect, test } from '@playwright/test';

const requiredKartStyles = ['formula', 'sport', 'buggy'];

test('menu, optimized karts and race render without runtime errors', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  const loadedKartStyles = new Set();
  const pageErrors = [];
  const consoleErrors = [];
  const consoleWarnings = [];
  const failedKartRequests = [];
  const glbWarnings = [];

  page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message));
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error') consoleErrors.push(text);
    if (message.type() === 'warning') consoleWarnings.push(text);
    if (text.includes('GLB kart unavailable') || text.includes('GLB is missing')) glbWarnings.push(text);

    const loaded = text.match(/\[TurboDash\] GLB kart ready: (formula|sport|buggy)/);
    if (loaded) loadedKartStyles.add(loaded[1]);
  });
  page.on('requestfailed', (request) => {
    if (request.url().includes('/assets/models/karts/')) {
      failedKartRequests.push(`${request.url()} — ${request.failure()?.errorText ?? 'request failed'}`);
    }
  });

  let canvasSize = { width: 0, height: 0 };
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('title-overlay')).toBeVisible();

    const canvas = page.getByTestId('race-canvas-container').locator('canvas');
    await expect(canvas).toBeVisible();
    canvasSize = await canvas.evaluate((element) => ({
      width: element.width,
      height: element.height,
    }));
    expect(canvasSize.width).toBeGreaterThan(0);
    expect(canvasSize.height).toBeGreaterThan(0);

    await page.screenshot({
      path: testInfo.outputPath('01-menu-and-kart-preview.png'),
      fullPage: false,
      animations: 'disabled',
      timeout: 60_000,
    });

    await expect.poll(
      () => requiredKartStyles.every((style) => loadedKartStyles.has(style)),
      { message: 'Formula, GT and Buggy GLB models should all be mounted', timeout: 20_000 },
    ).toBe(true);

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
        fullPage: false,
          animations: 'disabled',
        timeout: 60_000,
      });
    }

    await page.getByTestId('start-race').click();
    await expect(page.locator('body')).toHaveAttribute('data-state', 'playing', { timeout: 15_000 });
    await expect(page.getByTestId('race-canvas-container').locator('canvas')).toBeVisible();

    // Wait until the HUD countdown has actually appeared and then detached.
    // toBeHidden alone would also pass before the HUD mounts; a fixed delay is
    // unreliable while the 3D scene is still initializing.
    const countdown = page.getByTestId('countdown-banner');
    await expect(countdown).toBeVisible({ timeout: 20_000 });
    await expect(countdown).toBeHidden({ timeout: 20_000 });
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(2_000);
    await page.keyboard.up('ArrowUp');
    await page.waitForTimeout(500);

    await page.screenshot({
      path: testInfo.outputPath('race-in-progress.png'),
      fullPage: false,
      animations: 'disabled',
      timeout: 60_000,
    });

    expect(pageErrors, 'Uncaught browser errors').toEqual([]);
    expect(failedKartRequests, 'Optimized kart GLB requests').toEqual([]);
  } finally {
    await testInfo.attach('browser-diagnostics.json', {
      body: Buffer.from(JSON.stringify({
        loadedKartStyles: [...loadedKartStyles],
        pageErrors,
        consoleErrors,
        consoleWarnings,
        glbWarnings,
        failedKartRequests,
        canvasSize,
        finalPhase: await page.locator('body').getAttribute('data-state').catch(() => null),
      }, null, 2)),
      contentType: 'application/json',
    });
  }
});

test('all five biomes can be selected and rendered in the scene', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('title-overlay')).toBeVisible();
  const canvas = page.getByTestId('race-canvas-container').locator('canvas');
  await expect(canvas).toBeVisible();

  const biomeTracks = [
    { id: 'circuito-relampago', name: 'coastal' },
    { id: 'nebulosa-bruma', name: 'starry' },
    { id: 'caldera-roja', name: 'volcanic' },
    { id: 'cumbre-boreal', name: 'alpine' },
    { id: 'espiral-esmeralda', name: 'tropical' },
  ];

  for (const entry of biomeTracks) {
    const selector = page.locator(`[data-track-id="${entry.id}"]`);
    await selector.evaluate((element) => {
      element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    });
    await selector.click({ force: true, timeout: 15_000 });
    await expect(selector).toHaveClass(/bg-orange-600/, { timeout: 15_000 });
    await page.waitForTimeout(900);
    await expect(canvas).toBeVisible();
    await canvas.screenshot({
      path: testInfo.outputPath(`biome-${entry.name}.png`),
      animations: 'disabled',
      timeout: 60_000,
    });
  }

  expect(pageErrors, 'Biome scene changes should not throw browser errors').toEqual([]);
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
