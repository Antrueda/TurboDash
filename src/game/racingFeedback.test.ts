import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeKartLightingFeedback,
  createKartLightingFeedback,
} from './racingFeedback';

const BASE = {
  speed: 24,
  braking: false,
  boostTimer: 0,
  gearShiftTimer: 0,
  driftDir: 0,
  driftCharge: 0,
  impactIntensity: 0,
  impactStaggerTimer: 0,
  wallScrapeTimer: 0,
};

test('Brake lights brighten progressively with speed while braking', () => {
  const low = computeKartLightingFeedback({ ...BASE, braking: true, speed: 8 });
  const high = computeKartLightingFeedback({ ...BASE, braking: true, speed: 48 });
  const released = computeKartLightingFeedback(BASE);

  assert.ok(high.brakeLightIntensity > low.brakeLightIntensity);
  assert.equal(released.brakeLightIntensity, 0.52);
});

test('Drift charge and boost increase dashboard feedback', () => {
  const calm = computeKartLightingFeedback(BASE);
  const drift = computeKartLightingFeedback({ ...BASE, driftDir: 1, driftCharge: 1.8 });
  const boost = computeKartLightingFeedback({ ...BASE, boostTimer: 1.15 });

  assert.ok(drift.dashIntensity > calm.dashIntensity);
  assert.ok(boost.dashIntensity > calm.dashIntensity);
  assert.ok(drift.driftGlowIntensity > 0);
});

test('Impact and scrape create a bounded body glow response', () => {
  const impact = computeKartLightingFeedback({
    ...BASE,
    impactIntensity: 1,
    impactStaggerTimer: 0.55,
  });
  const scrape = computeKartLightingFeedback({ ...BASE, wallScrapeTimer: 0.2 });

  assert.ok(impact.impactGlowIntensity > 0);
  assert.ok(scrape.impactGlowIntensity > 0);
  assert.ok(impact.impactGlowIntensity <= 0.32);
  assert.ok(scrape.impactGlowIntensity <= 0.32);
});

test('Lighting feedback remains bounded and can reuse its output object', () => {
  const out = createKartLightingFeedback();
  const result = computeKartLightingFeedback({
    ...BASE,
    speed: 120,
    braking: true,
    boostTimer: 9,
    gearShiftTimer: 9,
    driftDir: -1,
    driftCharge: 9,
    impactIntensity: 9,
    impactStaggerTimer: 9,
    wallScrapeTimer: 9,
  }, out);

  assert.equal(result, out);
  assert.ok(result.brakeLightIntensity <= 2.45);
  assert.ok(result.dashIntensity <= 1.45);
  assert.ok(result.impactGlowIntensity <= 0.32);
  assert.ok(result.driftGlowIntensity <= 0.12);
});
