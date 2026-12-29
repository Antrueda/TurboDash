import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTireEmissionProfile,
  type TireParticleInput,
} from './tireParticleSystem.ts';

const BASE_TIRE_INPUT: TireParticleInput = {
  speed: 34,
  visualSteer: 0,
  heading: 0,
  driftDir: 0,
  driftCharge: 0,
  airborne: false,
  gripFactor: 1.0,
  rainIntensity: 0,
  boostTimer: 0,
  wallScrapeTimer: 0,
  impactIntensity: 0,
  surfaceType: 'track',
};

test('Straight low-slip or stationary driving emits zero tire smoke and zero sparks', () => {
  const straight = computeTireEmissionProfile(BASE_TIRE_INPUT);
  assert.equal(straight.smokeIntensity, 0);
  assert.equal(straight.sparkIntensity, 0);

  const slowTurn = computeTireEmissionProfile({
    ...BASE_TIRE_INPUT,
    speed: 8,
    visualSteer: 0.5,
    driftDir: 1,
  });
  assert.equal(slowTurn.smokeIntensity, 0);
  assert.equal(slowTurn.sparkIntensity, 0);
});

test('Drifting at high speed activates tire smoke and escalates spark color with drift charge', () => {
  const tier1 = computeTireEmissionProfile({
    ...BASE_TIRE_INPUT,
    speed: 36,
    visualSteer: 0.45,
    heading: 0.3,
    driftDir: 1,
    driftCharge: 0.35,
  });
  const tier2 = computeTireEmissionProfile({
    ...BASE_TIRE_INPUT,
    speed: 38,
    visualSteer: 0.48,
    heading: 0.35,
    driftDir: 1,
    driftCharge: 1.0,
  });
  const tier3 = computeTireEmissionProfile({
    ...BASE_TIRE_INPUT,
    speed: 42,
    visualSteer: 0.5,
    heading: 0.4,
    driftDir: 1,
    driftCharge: 1.7,
  });

  assert.ok(tier1.smokeIntensity > 0.35, `Expected drift smoke > 0.35, got ${tier1.smokeIntensity}`);
  assert.ok(tier1.sparkIntensity > 0.25, `Expected drift sparks > 0.25, got ${tier1.sparkIntensity}`);
  assert.equal(tier1.sparkColor, '#fbbf24');
  assert.equal(tier2.sparkColor, '#f97316');
  assert.equal(tier3.sparkColor, '#a855f7');
  assert.ok(tier3.sparkIntensity > tier1.sparkIntensity);
});

test('Airborne karts suppress ground tire smoke and road sparks', () => {
  const airborne = computeTireEmissionProfile({
    ...BASE_TIRE_INPUT,
    speed: 42,
    visualSteer: 0.5,
    driftDir: 1,
    driftCharge: 1.6,
    airborne: true,
  });
  assert.equal(airborne.smokeIntensity, 0);
  assert.equal(airborne.sparkIntensity, 0);
});

test('Track surface friction scales slip breakaway, wet spray mode, and high-friction dry sparks', () => {
  // Moderate turn on dry high-grip track vs slippery wet track
  const dryModTurn = computeTireEmissionProfile({
    ...BASE_TIRE_INPUT,
    speed: 35,
    visualSteer: 0.26,
    heading: 0.08,
    gripFactor: 1.0,
    rainIntensity: 0,
  });
  const wetModTurn = computeTireEmissionProfile({
    ...BASE_TIRE_INPUT,
    speed: 35,
    visualSteer: 0.26,
    heading: 0.08,
    gripFactor: 0.65,
    rainIntensity: 0.85,
  });

  assert.equal(dryModTurn.isWetSpray, false);
  assert.equal(wetModTurn.isWetSpray, true);
  assert.ok(
    wetModTurn.slipAngle > dryModTurn.slipAngle,
    'Lower surface friction should increase tire slip angle',
  );
  assert.ok(
    wetModTurn.smokeIntensity > dryModTurn.smokeIntensity,
    'Wet low-friction cornering should trigger wheel spray/smoke earlier',
  );

  // High-speed aggressive dry cornering creates road sparks from extreme friction load
  const dryHardTurn = computeTireEmissionProfile({
    ...BASE_TIRE_INPUT,
    speed: 42,
    visualSteer: 0.52,
    heading: 0.42,
    gripFactor: 1.0,
    rainIntensity: 0,
  });
  assert.ok(dryHardTurn.sparkIntensity > 0.15, 'High-speed dry hard turn should throw sparks');
});

test('Off-road tire trails use surface colors and suppress most asphalt sparks', () => {
  const drift = {
    ...BASE_TIRE_INPUT,
    visualSteer: 0.48,
    heading: 0.34,
    driftDir: 1,
    driftCharge: 1.2,
  };
  const asphalt = computeTireEmissionProfile(drift);
  const sand = computeTireEmissionProfile({ ...drift, surfaceType: 'sand' });
  const grass = computeTireEmissionProfile({ ...drift, surfaceType: 'grass' });
  const water = computeTireEmissionProfile({ ...drift, surfaceType: 'water' });

  assert.equal(sand.smokeColor, '#d6b47c');
  assert.equal(grass.smokeColor, '#86efac');
  assert.equal(water.smokeColor, '#7dd3fc');
  assert.equal(water.isWetSpray, true);
  assert.ok(sand.sparkIntensity < asphalt.sparkIntensity);
  assert.ok(grass.sparkIntensity < asphalt.sparkIntensity);
  assert.equal(sand.sparkIntensity, 0, 'Loose sand should suppress road sparks');
  assert.equal(grass.sparkIntensity, 0, 'Grass should suppress road sparks');
  assert.equal(water.sparkIntensity, 0);
});

test('Wall scrape produces strong sparks even without active drift input', () => {
  const scrape = computeTireEmissionProfile({
    ...BASE_TIRE_INPUT,
    speed: 30,
    wallScrapeTimer: 0.25,
    impactIntensity: 0.85,
  });
  assert.ok(scrape.sparkIntensity >= 0.8);
  assert.equal(scrape.sparkColor, '#fde047');
});
