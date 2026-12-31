import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canKartCrossTrackRail,
  createInitialRaceState,
  getKartSurfaceResponse,
  getKartVisualTiltTarget,
  getSpeedSteeringMultiplier,
  restoreKartAtLastSafePoint,
  sampleKartSurface,
  stepRaceSimulation,
  triggerKartItem,
} from './physics';
import { generateRandomTrackBlueprint } from './trackGenerator';
import {
  buildCustomTrack,
  CUSTOM_TRACK_TEMPLATES,
  DEFAULT_ACCESSIBILITY,
  TRACKS,
} from './tracks';
import { InputState } from './types';
import { resolveWeatherAtTime } from './weather';

const IDLE_INPUT: InputState = {
  steer: 0,
  throttle: false,
  brake: false,
  drift: false,
  useItemPressed: false,
  jumpPressed: false,
};

test('Chassis roll builds with speed and drift load, then settles when airborne', () => {
  const stationary = getKartVisualTiltTarget(1, 0, 0, 0);
  const fastTurn = getKartVisualTiltTarget(1, 38, 0, 0);
  const fastDrift = getKartVisualTiltTarget(1, 38, 1, 2);
  const counterSteer = getKartVisualTiltTarget(-0.5, 38, 1, 2);

  assert.equal(stationary, 0);
  assert.ok(fastTurn < -0.1, 'High-speed cornering should create visible body roll');
  assert.ok(fastDrift < fastTurn, 'Drift load should add a controlled chassis lean');
  assert.ok(counterSteer > fastDrift, 'Counter-steering should reduce drift-side lean');
  assert.equal(getKartVisualTiltTarget(1, 38, 1, 2, true), 0);
  assert.ok(Math.abs(fastDrift) <= 0.2, 'Body roll should remain within a comfortable limit');
});

test('Steering remains agile at low speed and settles progressively at high speed', () => {
  assert.equal(getSpeedSteeringMultiplier(0), 1);
  assert.ok(getSpeedSteeringMultiplier(12) > getSpeedSteeringMultiplier(28));
  assert.ok(getSpeedSteeringMultiplier(28) > getSpeedSteeringMultiplier(44));
  assert.equal(getSpeedSteeringMultiplier(60), 0.8);
  assert.equal(getSpeedSteeringMultiplier(-60), 0.8);
});

test('race countdown advances on the minimum positive simulation timestep', () => {
  const state = createInitialRaceState(TRACKS[0], 0);
  const initialCountdown = state.countdown;

  for (let index = 0; index < 3_100; index++) {
    stepRaceSimulation(state, IDLE_INPUT, DEFAULT_ACCESSIBILITY, 0.001);
  }

  assert.ok(state.countdown < initialCountdown);
  assert.equal(state.countdown, 0);
  assert.ok(state.bannerTimer > 0, 'The start banner should activate when countdown reaches zero');
});

test('Auto-Accelerate + Smart Steering drives safely without user input', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;

  const settings = {
    ...DEFAULT_ACCESSIBILITY,
    smartSteering: true,
    autoAccelerate: true,
  };

  for (let i = 0; i < 150; i++) {
    stepRaceSimulation(state, IDLE_INPUT, settings, 1 / 30);
  }

  const player = state.karts.find((k) => k.isPlayer)!;
  assert.ok(player.speed > 20, `Expected player to accelerate above 20 m/s, got ${player.speed}`);
  assert.ok(
    Math.abs(player.lateral) <= track.halfWidth - 1.1,
    `Expected player lateral (${player.lateral}) to stay safely inside track bounds`,
  );
  assert.ok(player.s > 40, `Expected player to advance forward along track, got s=${player.s}`);
});

test('Smart Steering actively guides kart away from track rail edge', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;

  const player = state.karts.find((k) => k.isPlayer)!;
  player.lateral = track.halfWidth - 1.25;
  player.heading = 0.45;
  player.speed = 30;

  const settings = {
    ...DEFAULT_ACCESSIBILITY,
    smartSteering: true,
    autoAccelerate: true,
  };

  stepRaceSimulation(state, IDLE_INPUT, settings, 0.04);

  assert.equal(player.smartAssistActive, true);
  assert.ok(player.heading < 0.45, 'Expected Smart Steering to pull heading inward away from rail');
});

test('Manual mode without Auto-Accelerate stays stationary when throttle is not pressed', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;

  const settings = {
    ...DEFAULT_ACCESSIBILITY,
    smartSteering: false,
    autoAccelerate: false,
  };

  for (let i = 0; i < 30; i++) {
    stepRaceSimulation(state, IDLE_INPUT, settings, 1 / 30);
  }

  const player = state.karts.find((k) => k.isPlayer)!;
  assert.equal(player.speed, 0);
});

test('Boost pad increases player speed and increments boost count', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;

  const player = state.karts.find((k) => k.isPlayer)!;
  const pad = track.boostPads[0];
  player.s = pad.s;
  player.lateral = pad.lateral;
  player.speed = 30;

  const events = stepRaceSimulation(
    state,
    { ...IDLE_INPUT, throttle: true },
    DEFAULT_ACCESSIBILITY,
    0.04,
  );

  assert.equal(events.playerBoosted, true);
  assert.ok(player.boostTimer > 0.9);
  assert.equal(player.boostCount, 1);
});

test('Landing events expose normalized impact strength for visual feedback', () => {
  const track = TRACKS[0];
  const ramp = track.ramps[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;
  const player = state.karts.find((k) => k.isPlayer)!;
  player.s = ramp.s + ramp.length * 0.35;
  player.lateral = ramp.lateral;
  player.speed = 32;

  stepRaceSimulation(state, IDLE_INPUT, DEFAULT_ACCESSIBILITY, 0.04);
  let landed = false;
  let landingImpact = 0;
  for (let i = 0; i < 60 && !landed; i++) {
    const events = stepRaceSimulation(state, IDLE_INPUT, DEFAULT_ACCESSIBILITY, 1 / 30);
    landed = events.playerLanded;
    landingImpact = events.playerLandingImpact;
  }

  assert.equal(landed, true);
  assert.ok(landingImpact > 0 && landingImpact <= 1);
});

test('Jump ramp launches kart airborne and gravity lands it back on track', () => {
  const track = TRACKS[0];
  const ramp = track.ramps[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;

  const player = state.karts.find((k) => k.isPlayer)!;
  player.s = ramp.s + ramp.length * 0.35; // near launch lip
  player.lateral = ramp.lateral;
  player.speed = 32;

  const launchEvents = stepRaceSimulation(state, IDLE_INPUT, DEFAULT_ACCESSIBILITY, 0.04);
  assert.equal(launchEvents.playerJumped, true);
  assert.equal(player.airborne, true);
  assert.ok(player.jumpVy > 9);

  // Advance until kart lands back on the track
  let maxHeight = 0;
  for (let i = 0; i < 60; i++) {
    stepRaceSimulation(state, IDLE_INPUT, DEFAULT_ACCESSIBILITY, 1 / 30);
    if (player.jumpY > maxHeight) maxHeight = player.jumpY;
  }
  assert.ok(maxHeight > 1.8, `Expected kart to jump high above ramp, maxHeight=${maxHeight}`);
  assert.equal(player.airborne, false);
  assert.equal(player.jumpY, 0);
});

test('Manual hop button launches grounded kart upward', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;

  const player = state.karts.find((k) => k.isPlayer)!;
  player.speed = 25;

  const events = stepRaceSimulation(
    state,
    { ...IDLE_INPUT, jumpPressed: true },
    DEFAULT_ACCESSIBILITY,
    0.04,
  );

  assert.equal(events.playerJumped, true);
  assert.equal(player.airborne, true);
  assert.ok(player.jumpY > 0);
});

test('Custom track builder creates valid closed circuit with biome and ramps', () => {
  const template = CUSTOM_TRACK_TEMPLATES[1].blueprint;
  const custom = buildCustomTrack({ ...template, name: 'Noche Turbo' });
  assert.equal(custom.name, 'Noche Turbo');
  assert.equal(custom.biome, 'starry_night');
  assert.ok(custom.totalLength > 300);
  assert.equal(custom.ramps.length, template.rampFractions.length);
  assert.equal(custom.samples.length, 360);
});

test('Item activation consumes charges and grants boost/star effect', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  const player = state.karts.find((k) => k.isPlayer)!;

  player.item = 'triple_boost';
  player.itemCharges = 3;

  const first = triggerKartItem(player);
  assert.equal(first.activated, 'triple_boost');
  assert.equal(player.itemCharges, 2);
  assert.equal(player.item, 'triple_boost');
  assert.ok(player.boostTimer > 1.0);

  triggerKartItem(player);
  triggerKartItem(player);
  assert.equal(player.itemCharges, 0);
  assert.equal(player.item, 'none');
});

test('Lap counter advances after passing checkpoint and finishes race on lap 3', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;

  const player = state.karts.find((k) => k.isPlayer)!;
  player.lap = 3;
  player.maxProgress = 0.85;
  player.s = track.totalLength - 0.5;
  player.heading = 0;
  player.speed = 40;

  const events = stepRaceSimulation(
    state,
    IDLE_INPUT,
    DEFAULT_ACCESSIBILITY,
    0.04,
  );

  assert.equal(events.playerFinished, true);
  assert.equal(player.finished, true);
  assert.equal(state.finished, true);
});

test('Multi-player simulation drives two human slots independently', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, [
    { slot: 0, presetIndex: 0, name: 'J1 Leo' },
    { slot: 1, presetIndex: 1, name: 'J2 Maya' },
  ]);
  state.countdown = 0;

  const p1 = state.karts.find((k) => k.playerSlot === 0)!;
  const p2 = state.karts.find((k) => k.playerSlot === 1)!;
  assert.ok(p1 && p2);
  assert.equal(state.karts.filter((k) => k.isPlayer).length, 2);
  assert.equal(state.karts.filter((k) => !k.isPlayer).length, 2);
  p1.lateral = 0;
  p2.lateral = 0;

  for (let i = 0; i < 20; i++) {
    stepRaceSimulation(
      state,
      {
        0: { input: { ...IDLE_INPUT, steer: -1 }, smartSteering: false },
        1: { input: { ...IDLE_INPUT, steer: 1, jumpPressed: i === 15 }, smartSteering: false },
      },
      DEFAULT_ACCESSIBILITY,
      1 / 30,
    );
  }

  assert.ok(p1.heading < -0.1, 'P1 steered left');
  assert.ok(p2.heading > 0.1, 'P2 steered right');
  assert.ok(p2.jumpY > 0 || p2.airborne || p2.jumpVy !== 0, 'P2 jumped independently');
});

test('Multi-player race only finishes when all human players cross finish line', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, [
    { slot: 0, presetIndex: 0 },
    { slot: 1, presetIndex: 1 },
  ]);
  state.countdown = 0;

  const p1 = state.karts.find((k) => k.playerSlot === 0)!;
  const p2 = state.karts.find((k) => k.playerSlot === 1)!;
  p1.lap = 3;
  p1.maxProgress = 0.85;
  p1.s = track.totalLength - 0.5;
  p1.speed = 40;

  stepRaceSimulation(
    state,
    {
      0: { input: IDLE_INPUT },
      1: { input: IDLE_INPUT },
    },
    DEFAULT_ACCESSIBILITY,
    0.04,
  );

  assert.equal(p1.finished, true);
  assert.equal(p2.finished, false);
  assert.equal(state.finished, false);

  p2.lap = 3;
  p2.maxProgress = 0.85;
  p2.s = track.totalLength - 0.5;
  p2.speed = 40;

  stepRaceSimulation(
    state,
    {
      0: { input: IDLE_INPUT },
      1: { input: IDLE_INPUT },
    },
    DEFAULT_ACCESSIBILITY,
    0.04,
  );

  assert.equal(p2.finished, true);
  assert.equal(state.finished, true);
});

test('Dynamic weather cycles through conditions smoothly over race time', () => {
  const w0 = resolveWeatherAtTime('dynamic', 'pista-naranja', 2);
  const w1 = resolveWeatherAtTime('dynamic', 'pista-naranja', 22);
  const w2 = resolveWeatherAtTime('dynamic', 'pista-naranja', 40);

  assert.equal(w0.condition, 'sunny');
  assert.equal(w0.rainIntensity, 0);
  assert.equal(w1.condition, 'rain');
  assert.equal(w1.rainIntensity, 1);
  assert.equal(w2.condition, 'fog');
  assert.equal(w2.fogIntensity, 1);

  const staticRain = resolveWeatherAtTime('rain', 'pista-naranja', 5);
  assert.equal(staticRain.condition, 'rain');
  assert.equal(staticRain.rainIntensity, 1);
});

test('Rain reduces surface grip, braking traction, and tightens drift charge vs sunny track', () => {
  const track = TRACKS[0];
  const sunnyState = createInitialRaceState(track, 0, undefined, 'sunny');
  const rainState = createInitialRaceState(track, 0, undefined, 'rain');
  sunnyState.countdown = 0;
  rainState.countdown = 0;

  assert.equal(sunnyState.gripFactor, 1);
  assert.ok(rainState.gripFactor < 0.76, `Expected wet grip < 0.76, got ${rainState.gripFactor}`);

  const pSun = sunnyState.karts.find((k) => k.isPlayer)!;
  const pRain = rainState.karts.find((k) => k.isPlayer)!;
  pSun.speed = 32;
  pRain.speed = 32;

  const settings = {
    ...DEFAULT_ACCESSIBILITY,
    smartSteering: false,
    autoAccelerate: false,
  };

  for (let i = 0; i < 12; i++) {
    stepRaceSimulation(sunnyState, { ...IDLE_INPUT, brake: true }, settings, 1 / 30);
    stepRaceSimulation(rainState, { ...IDLE_INPUT, brake: true }, settings, 1 / 30);
  }

  assert.ok(
    pRain.speed > pSun.speed,
    `Expected longer braking distance in rain (rain=${pRain.speed}, sun=${pSun.speed})`,
  );

  // Drift charge builds faster on slick wet track
  pSun.speed = 30;
  pRain.speed = 30;
  for (let i = 0; i < 10; i++) {
    stepRaceSimulation(sunnyState, { ...IDLE_INPUT, throttle: true, drift: true, steer: 1 }, settings, 1 / 30);
    stepRaceSimulation(rainState, { ...IDLE_INPUT, throttle: true, drift: true, steer: 1 }, settings, 1 / 30);
  }
  assert.ok(
    pRain.driftCharge > pSun.driftCharge,
    `Expected faster drift charge on wet surface (rain=${pRain.driftCharge}, sun=${pSun.driftCharge})`,
  );
});

test('Dynamic weather transition mid-race emits weatherChanged event and banner', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0, undefined, 'dynamic');
  state.countdown = 0;
  state.raceTime = 17.98;
  state.weather = 'sunny';

  const events = stepRaceSimulation(state, IDLE_INPUT, DEFAULT_ACCESSIBILITY, 0.04);
  assert.equal(events.weatherChanged, 'rain');
  assert.equal(state.weather, 'rain');
  assert.ok(state.bannerText.length > 0, 'Expected weather banner text on transition');
});

test('Built-in tracks include at least 6 tracks with expected chaos hazard counts', () => {
  assert.ok(TRACKS.length >= 6, `Expected >= 6 built-in tracks, got ${TRACKS.length}`);
  for (const track of TRACKS) {
    assert.ok(track.totalLength > 350, `Expected ${track.id} length > 350`);
    const chaos = track.chaosLevel ?? 'calm';
    const expectedHazards = chaos === 'extreme' ? 6 : chaos === 'lively' ? 3 : 0;
    assert.equal(
      track.hazards.length,
      expectedHazards,
      `Expected ${expectedHazards} hazards for ${track.id} (${chaos})`,
    );
  }
});

test('Procedural random track generator respects length, biome, weather, and chaos level', () => {
  const shortBp = generateRandomTrackBlueprint({
    seed: 101,
    lengthPreset: 'short',
    biome: 'coastal_day',
    weather: 'sunny',
    chaosLevel: 'calm',
  });
  const longBp = generateRandomTrackBlueprint({
    seed: 101,
    lengthPreset: 'long',
    biome: 'starry_night',
    weather: 'rain',
    chaosLevel: 'extreme',
  });

  const shortTrack = buildCustomTrack(shortBp);
  const longTrack = buildCustomTrack(longBp);

  assert.ok(longTrack.totalLength > shortTrack.totalLength, 'Long preset should generate longer circuit than short');
  assert.equal(shortTrack.biome, 'coastal_day');
  assert.equal(longTrack.biome, 'starry_night');
  assert.equal(shortTrack.hazards.length, 0);
  assert.equal(longTrack.hazards.length, 6);

  // Extreme chaos cycles weather faster than calm (phaseDuration 9s vs 18s)
  const calmAt10s = resolveWeatherAtTime('dynamic', 'custom-chaos', 10, 'calm');
  const extremeAt10s = resolveWeatherAtTime('dynamic', 'custom-chaos', 10, 'extreme');
  assert.notEqual(calmAt10s.condition, extremeAt10s.condition);
});

test('Chaos bumper hazard triggers spin-out and progressive slowdown, while Star ignores slowdown', () => {
  const chaosTrack = TRACKS.find((t) => (t.hazards?.length ?? 0) > 0)!;
  assert.ok(chaosTrack, 'Expected a built-in track with hazards');
  const hazard = chaosTrack.hazards[0];

  const state = createInitialRaceState(chaosTrack, 0);
  state.countdown = 0;
  const player = state.karts.find((k) => k.isPlayer)!;
  player.s = hazard.s;
  player.lateral = hazard.lateral;
  player.speed = 36;
  player.starTimer = 0;

  const hitEvents = stepRaceSimulation(state, IDLE_INPUT, DEFAULT_ACCESSIBILITY, 0.04);
  assert.equal(hitEvents.playerHitHazard, true);
  assert.ok(player.hitSpinTimer > 0.7, 'Expected spin-out animation timer on impact');
  assert.ok(player.hitSlowTimer > 0.7, 'Expected progressive slowdown timer on impact');
  // Must NOT stop cold on frame 1
  assert.ok(player.speed > 30, `Expected gradual slowdown on frame 1, got speed=${player.speed}`);

  // Over ~0.6s, speed bleeds progressively instead of staying capped or stopping to zero
  for (let i = 0; i < 18; i++) {
    stepRaceSimulation(state, { ...IDLE_INPUT, throttle: true }, DEFAULT_ACCESSIBILITY, 1 / 30);
  }
  assert.ok(
    player.speed < 28 && player.speed >= 12,
    `Expected progressive deceleration to moderate speed, got speed=${player.speed}`,
  );

  // With Star active, no spin or slowdown should occur
  player.hitSpinTimer = 0;
  player.hitSlowTimer = 0;
  player.s = hazard.s;
  player.lateral = hazard.lateral;
  player.speed = 40;
  player.starTimer = 4;
  const starEvents = stepRaceSimulation(state, IDLE_INPUT, DEFAULT_ACCESSIBILITY, 0.04);
  assert.equal(starEvents.playerHitHazard, false);
  assert.equal(player.hitSpinTimer, 0);
  assert.ok(player.speed >= 38);
});

test('Wider tracks keep all item boxes well inside track boundaries', () => {
  for (const track of TRACKS) {
    assert.ok(track.halfWidth >= 8.2, `Expected wider track halfWidth >= 8.2 for ${track.id}, got ${track.halfWidth}`);
    for (const box of track.itemBoxes) {
      assert.ok(
        Math.abs(box.lateral) <= track.halfWidth - 1.5,
        `Item box ${box.id} at lateral=${box.lateral} is too close to edge of ${track.id} (halfWidth=${track.halfWidth})`,
      );
    }
  }
  const gen = buildCustomTrack(
    generateRandomTrackBlueprint({ seed: 77, lengthPreset: 'medium', biome: 'starry_night', weather: 'sunny', chaosLevel: 'lively' }),
  );
  assert.ok(gen.halfWidth >= 8.2);
  for (const box of gen.itemBoxes) {
    assert.ok(Math.abs(box.lateral) <= gen.halfWidth - 1.5);
  }
});

test('Wall grazing preserves forward momentum instead of killing speed', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;

  const player = state.karts.find((k) => k.isPlayer)!;
  player.lateral = track.halfWidth - 1.15;
  player.heading = 0.35;
  player.speed = 34;

  const settings = {
    ...DEFAULT_ACCESSIBILITY,
    smartSteering: false,
    autoAccelerate: true,
  };

  for (let i = 0; i < 10; i++) {
    stepRaceSimulation(state, { ...IDLE_INPUT, steer: 0.5 }, settings, 1 / 30);
  }

  assert.ok(
    player.speed > 26,
    `Expected wall grazing to preserve >75% momentum, got speed=${player.speed}`,
  );
  assert.ok(player.wallScrapeTimer > 0 || Math.abs(player.heading) < 0.25);
});

test('Smart steering stays inactive mid-track so sharp corners feel manual', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;

  const player = state.karts.find((k) => k.isPlayer)!;
  player.lateral = (track.halfWidth - 1.15) * 0.65;
  player.heading = 0.4;
  player.speed = 32;

  stepRaceSimulation(
    state,
    { ...IDLE_INPUT, throttle: true, steer: 0.6 },
    { ...DEFAULT_ACCESSIBILITY, smartSteering: true },
    0.04,
  );

  assert.equal(player.smartAssistActive, false);
});

test('Unsteered kart drifts outward on curves instead of auto-following the track centerline', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;

  const player = state.karts.find((k) => k.isPlayer)!;
  // Find a curved segment along track
  const curvedSample = track.samples.find((s) => Math.abs(s.curvature) > 0.08)!;
  assert.ok(curvedSample, 'Expected curved sample on track');
  player.s = curvedSample.s;
  player.lateral = 0;
  player.heading = 0;
  player.speed = 33;

  const settings = {
    ...DEFAULT_ACCESSIBILITY,
    smartSteering: false,
    autoAccelerate: true,
  };

  for (let i = 0; i < 25; i++) {
    stepRaceSimulation(state, IDLE_INPUT, settings, 1 / 30);
  }

  assert.ok(
    Math.abs(player.lateral) > 2.5,
    `Expected unsteered kart to drift toward outside of corner, got lateral=${player.lateral}`,
  );
});

test('Wall collision applies angle-scaled momentum penalty and impact stagger without hard stop', () => {
  const track = TRACKS[0];
  const shallowState = createInitialRaceState(track, 0);
  const steepState = createInitialRaceState(track, 0);
  shallowState.countdown = 0;
  steepState.countdown = 0;

  const shallowPlayer = shallowState.karts.find((k) => k.isPlayer)!;
  const steepPlayer = steepState.karts.find((k) => k.isPlayer)!;

  shallowPlayer.lateral = track.halfWidth - 1.15;
  shallowPlayer.heading = 0.14;
  shallowPlayer.speed = 36;

  steepPlayer.lateral = track.halfWidth - 1.15;
  steepPlayer.heading = 0.85;
  steepPlayer.speed = 36;

  const settings = { ...DEFAULT_ACCESSIBILITY, smartSteering: false, autoAccelerate: false };
  const shallowEvents = stepRaceSimulation(shallowState, IDLE_INPUT, settings, 0.04);
  const steepEvents = stepRaceSimulation(steepState, IDLE_INPUT, settings, 0.04);

  assert.ok(steepPlayer.speed < shallowPlayer.speed, 'Steep wall hit should penalize speed more than shallow graze');
  assert.ok(steepPlayer.speed >= 18, `Momentum penalty should never hard-stop kart, got ${steepPlayer.speed}`);
  assert.ok(steepPlayer.impactStaggerTimer > shallowPlayer.impactStaggerTimer);
  assert.ok(steepPlayer.impactIntensity > shallowPlayer.impactIntensity);
  assert.ok(steepEvents.playerHitWall > shallowEvents.playerHitWall);
  // Verify speed-scaled momentum penalty: faster wall collision loses more speed proportionally
  const fastState = createInitialRaceState(track, 0);
  const slowState = createInitialRaceState(track, 0);
  fastState.countdown = 0;
  slowState.countdown = 0;
  const fastPlayer = fastState.karts.find((k) => k.isPlayer)!;
  const slowPlayer = slowState.karts.find((k) => k.isPlayer)!;
  fastPlayer.lateral = track.halfWidth - 1.15;
  fastPlayer.heading = 0.6;
  fastPlayer.speed = 46;
  slowPlayer.lateral = track.halfWidth - 1.15;
  slowPlayer.heading = 0.6;
  slowPlayer.speed = 20;
  stepRaceSimulation(fastState, IDLE_INPUT, settings, 0.04);
  stepRaceSimulation(slowState, IDLE_INPUT, settings, 0.04);
  const fastLossRatio = (46 - fastPlayer.speed) / 46;
  const slowLossRatio = (20 - slowPlayer.speed) / 20;
  assert.ok(
    fastLossRatio > slowLossRatio,
    `Expected faster impact to lose greater speed ratio (${fastLossRatio.toFixed(3)} vs ${slowLossRatio.toFixed(3)})`,
  );
});

test('Upshifting gears and boost pads trigger driver gearShiftTimer animation', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;

  const player = state.karts.find((k) => k.isPlayer)!;
  player.speed = 6.5;
  player.gear = 1;
  player.gearShiftTimer = 0;

  // Accelerate across Gear 2 speedRatio threshold (0.22 * 38 = 8.36 m/s)
  for (let i = 0; i < 4; i++) {
    stepRaceSimulation(state, { ...IDLE_INPUT, throttle: true }, DEFAULT_ACCESSIBILITY, 0.04);
  }
  assert.ok(player.speed >= 9);
  assert.equal(player.gear, 2);
  assert.ok(player.gearShiftTimer > 0.1, 'Expected upshift to trigger gearShiftTimer');
});

test('Drift release awards a mini-turbo only after the charge threshold', () => {
  const track = {
    ...TRACKS[0],
    halfWidth: 100,
    ramps: [],
    hazards: [],
    boostPads: [],
    itemBoxes: [],
  };
  const settings = {
    ...DEFAULT_ACCESSIBILITY,
    smartSteering: false,
    autoAccelerate: false,
  };

  const chargedState = createInitialRaceState(track, 0);
  chargedState.countdown = 0;
  const chargedPlayer = chargedState.karts.find((kart) => kart.isPlayer)!;
  chargedPlayer.speed = 30;

  for (let i = 0; i < 20; i++) {
    stepRaceSimulation(
      chargedState,
      { ...IDLE_INPUT, throttle: true, steer: 1, drift: true },
      settings,
      0.05,
    );
  }

  assert.ok(chargedPlayer.driftCharge >= 0.75);
  const releaseEvents = stepRaceSimulation(chargedState, IDLE_INPUT, settings, 0.05);
  assert.equal(releaseEvents.playerBoosted, true);
  assert.ok(chargedPlayer.boostTimer > 0.7);

  const shortState = createInitialRaceState(track, 0);
  shortState.countdown = 0;
  const shortPlayer = shortState.karts.find((kart) => kart.isPlayer)!;
  shortPlayer.speed = 30;

  for (let i = 0; i < 5; i++) {
    stepRaceSimulation(
      shortState,
      { ...IDLE_INPUT, throttle: true, steer: 1, drift: true },
      settings,
      0.05,
    );
  }

  const shortRelease = stepRaceSimulation(shortState, IDLE_INPUT, settings, 0.05);
  assert.equal(shortRelease.playerBoosted, false);
  assert.equal(shortPlayer.boostTimer, 0);
});


test('guardrails only allow an exit when the kart clears the rail during a jump', () => {
  assert.equal(canKartCrossTrackRail(7.1, 7.6, 7.25, 0.97), false);
  assert.equal(canKartCrossTrackRail(7.1, 7.6, 7.25, 0.98), true);
  assert.equal(canKartCrossTrackRail(7.6, 8.0, 7.25, 1.4), false);
});

test('grass, sand and water apply progressively stronger driving penalties', () => {
  const trackSurface = getKartSurfaceResponse('track');
  const grass = getKartSurfaceResponse('grass');
  const sand = getKartSurfaceResponse('sand');
  const shallowWater = getKartSurfaceResponse('water', 0.4);
  const deepWater = getKartSurfaceResponse('water', 2.3);

  assert.equal(trackSurface.topSpeedMultiplier, 1);
  assert.ok(grass.topSpeedMultiplier < trackSurface.topSpeedMultiplier);
  assert.ok(sand.topSpeedMultiplier < grass.topSpeedMultiplier);
  assert.ok(deepWater.topSpeedMultiplier < shallowWater.topSpeedMultiplier);
  assert.ok(deepWater.coastDrag > shallowWater.coastDrag);
});

test('Pista Naranja off-road sampling distinguishes river water, sandy banks and grass', () => {
  const track = TRACKS[0];
  const water = sampleKartSurface(track, -90, -45, track.halfWidth + 2);
  const sand = sampleKartSurface(track, -90, -14, track.halfWidth + 2);
  const grass = sampleKartSurface(track, -230, 210, track.halfWidth + 2);

  assert.equal(water.type, 'water');
  assert.ok(water.depth > 2.0);
  assert.equal(sand.type, 'sand');
  assert.equal(grass.type, 'grass');
});

test('a kart outside the guardrail adopts terrain height and surface state', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;
  const player = state.karts.find((kart) => kart.isPlayer)!;
  player.lateral = track.halfWidth + 1.4;
  player.speed = 20;

  stepRaceSimulation(state, IDLE_INPUT, DEFAULT_ACCESSIBILITY, 1 / 60);

  assert.ok(
    player.surfaceType === 'grass' ||
      player.surfaceType === 'sand' ||
      player.surfaceType === 'water',
    'An off-track kart should adopt one of the sampled terrain surfaces',
  );
  assert.notEqual(player.surfaceType, 'track');
  assert.ok(Number.isFinite(player.surfaceGroundY));
  assert.ok(Math.abs(player.worldY - (player.surfaceGroundY + player.jumpY)) < 0.001);
});

test('boost momentum is reduced gradually when the kart enters deep water', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;
  const player = state.karts.find((kart) => kart.isPlayer)!;
  player.lateral = track.halfWidth + 1.4;
  player.surfaceType = 'water';
  player.waterDepth = 2.3;
  player.surfaceGroundY = -0.5;
  player.speed = 34;
  player.boostTimer = 1.2;

  stepRaceSimulation(
    state,
    { ...IDLE_INPUT, throttle: true },
    { ...DEFAULT_ACCESSIBILITY, autoAccelerate: false },
    0.05,
  );

  assert.ok(player.speed > 26, `Expected off-road boost momentum to bleed gradually, got ${player.speed}`);
});


test('Recovery returns an off-track kart to its safe checkpoint with a temporary acceleration penalty', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;
  const player = state.karts.find((kart) => kart.playerSlot === 0)!;
  player.lastSafeS = 74;
  player.lastSafeLateral = 1.2;
  player.s = 118;
  player.lateral = track.halfWidth + 4;
  player.surfaceType = 'grass';
  player.speed = 28;

  const events = stepRaceSimulation(
    state,
    { ...IDLE_INPUT, recoverPressed: true },
    DEFAULT_ACCESSIBILITY,
    0.04,
  );

  assert.equal(events.playerRecovered, true);
  assert.ok(Math.abs(player.s - 70.5) < 3, 'Kart should return just behind the safe checkpoint');
  assert.ok(Math.abs(player.lateral) < track.halfWidth - 1.15);
  assert.ok(player.recoveryPenaltyTimer > 3);
  assert.ok(player.speed < 10, 'Recovery should impose a clear restart speed loss');
  assert.equal(player.surfaceType, 'track');
});

test('Recovery helper clears airborne and drift states without granting a turbo shortcut', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  const player = state.karts.find((kart) => kart.playerSlot === 0)!;
  player.lastSafeS = 95;
  player.lastSafeLateral = -2;
  player.speed = 42;
  player.airborne = true;
  player.jumpY = 4;
  player.jumpVy = 8;
  player.driftDir = 1;
  player.driftCharge = 1.8;
  player.boostTimer = 0.7;

  restoreKartAtLastSafePoint(player, track);

  assert.equal(player.airborne, false);
  assert.equal(player.jumpY, 0);
  assert.equal(player.jumpVy, 0);
  assert.equal(player.driftDir, 0);
  assert.equal(player.driftCharge, 0);
  assert.equal(player.boostTimer, 0);
  assert.ok(player.speed <= 6);
  assert.ok(player.recoveryPenaltyTimer >= 3.2);
});

test('Missing a mandatory jump gap triggers automatic recovery with a stronger penalty', () => {
  const blueprint = generateRandomTrackBlueprint({
    seed: 9182,
    lengthPreset: 'long',
    biome: 'alpine_snow',
    routeStyle: 'underground',
    chaosLevel: 'calm',
  });
  const track = buildCustomTrack({ ...blueprint, jumpFractions: [0.42] });
  const gate = track.jumpGates![0];
  assert.ok(track.ramps.some((ramp) => ramp.id === `${gate.id}-takeoff`));
  assert.equal(
    track.ramps.some((ramp) => ramp.id !== `${gate.id}-takeoff` &&
      Math.abs(ramp.s - gate.s) < 18),
    false,
    'Ordinary ramps must not overlap the mandatory jump approach',
  );

  // Deliberately remove the launch ramp to simulate a missed compulsory jump.
  track.ramps = [];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;
  const player = state.karts.find((kart) => kart.playerSlot === 0)!;
  player.s = gate.gapEndS - 0.7;
  player.lastSafeS = gate.s - 28;
  player.lastSafeLateral = 0;
  player.speed = 32;
  player.airborne = false;
  player.jumpY = 0;
  player.jumpVy = 0;

  const events = stepRaceSimulation(state, IDLE_INPUT, DEFAULT_ACCESSIBILITY, 0.05);

  assert.equal(events.playerMissedJump, true);
  assert.equal(events.playerRecovered, true);
  assert.ok(player.recoveryPenaltyTimer > 3.5);
  assert.ok(Math.abs(player.s - (gate.s - 31.5)) < 4);
});


test('built-in route variety includes volcanic tunnels, alpine jumps and a tropical spiral landmark', () => {
  const caldera = TRACKS.find((track) => track.id === 'caldera-roja');
  const alpine = TRACKS.find((track) => track.id === 'cumbre-boreal');
  const spiral = TRACKS.find((track) => track.id === 'espiral-esmeralda');

  assert.ok(caldera);
  assert.equal(caldera.biome, 'volcanic_dusk');
  assert.equal(caldera.routeStyle, 'hybrid');
  assert.ok((caldera.tunnels?.length ?? 0) > 0);
  assert.ok((caldera.jumpGates?.length ?? 0) > 0);

  assert.ok(alpine);
  assert.equal(alpine.biome, 'alpine_snow');
  assert.equal(alpine.routeStyle, 'mountain');
  assert.ok((alpine.jumpGates?.length ?? 0) >= 2);

  assert.ok(spiral);
  assert.equal(spiral.biome, 'tropical_dawn');
  assert.equal(spiral.routeStyle, 'spiral');
});
