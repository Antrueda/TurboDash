import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseTerrainLodTier,
  constrainTerrainBelowTrack,
  getTerrainLodSegments,
  getTerrainProtectedRadius,
  getTerrainSurfaceBlend,
  samplePerimeterTerrainHeight,
  sampleTrackAwareTerrainHeight,
} from './terrain';

test('terrain protection includes the full track width and an edge margin', () => {
  const radius = getTerrainProtectedRadius(
    [{ x: 80, z: 100 }, { x: -120, z: 0 }],
    9,
  );

  assert.ok(radius >= 147, `Expected protected radius to cover the outer track, got ${radius}`);
});

test('terrain protection keeps the legacy minimum for compact tracks', () => {
  const radius = getTerrainProtectedRadius(
    [{ x: 30, z: 40 }, { x: -45, z: 20 }],
    8,
  );

  assert.equal(radius, 135);
});

test('perimeter terrain stays flat inside the protected driving area', () => {
  const height = samplePerimeterTerrainHeight(80, 70, {
    isNight: true,
    protectedRadius: 135,
  });

  assert.equal(height, 0);
});

test('daytime coastal sea stays level', () => {
  const height = samplePerimeterTerrainHeight(180, 40, {
    isNight: false,
    protectedRadius: 135,
  });

  assert.equal(height, 0);
});

test('outer terrain has deterministic, bounded rolling elevation', () => {
  const options = { isNight: true, protectedRadius: 135 };
  const first = samplePerimeterTerrainHeight(-220, 110, options);
  const second = samplePerimeterTerrainHeight(-220, 110, options);

  assert.equal(first, second);
  assert.ok(first > 0, `Expected raised perimeter terrain, got ${first}`);
  assert.ok(first < 48, `Expected bounded terrain height, got ${first}`);
});

test('day and night biomes use stable but distinct terrain shapes', () => {
  const point = { x: -230, z: 95 };
  const day = samplePerimeterTerrainHeight(point.x, point.z, {
    isNight: false,
    protectedRadius: 135,
  });
  const night = samplePerimeterTerrainHeight(point.x, point.z, {
    isNight: true,
    protectedRadius: 135,
  });

  assert.ok(day >= 0 && night >= 0);
  assert.notEqual(day, night);
});


test('camera distance selects high, medium and low terrain tiers', () => {
  assert.equal(chooseTerrainLodTier(100), 'high');
  assert.equal(chooseTerrainLodTier(250), 'medium');
  assert.equal(chooseTerrainLodTier(420), 'low');
});

test('terrain LOD hysteresis avoids rapid changes near tier boundaries', () => {
  assert.equal(chooseTerrainLodTier(205, 'high'), 'high');
  assert.equal(chooseTerrainLodTier(230, 'high'), 'medium');
  assert.equal(chooseTerrainLodTier(330, 'low'), 'medium');
  assert.equal(chooseTerrainLodTier(120, 'low'), 'high');
});

test('software-compatible terrain uses reduced geometry for every tier', () => {
  assert.equal(getTerrainLodSegments('high'), 24);
  assert.equal(getTerrainLodSegments('medium'), 12);
  assert.equal(getTerrainLodSegments('low'), 6);
  assert.equal(getTerrainLodSegments('high', true), 12);
  assert.equal(getTerrainLodSegments('medium', true), 6);
  assert.equal(getTerrainLodSegments('low', true), 4);
});


test('terrain is cut below the underside of a banked road deck', () => {
  const trackHalfWidth = 8.5;
  const roadY = 8;
  const roadRightY = 0.2;
  const deckBottom = roadY - Math.abs(roadRightY) * trackHalfWidth - 0.68;
  const clearance = 0.75;

  const height = constrainTerrainBelowTrack(
    12,
    0,
    roadY,
    roadRightY,
    trackHalfWidth,
    clearance,
    18,
  );

  assert.ok(height <= deckBottom - clearance + 1e-6);
});

test('terrain clearance fades outside the track shoulder without a hard trench edge', () => {
  const center = constrainTerrainBelowTrack(12, 0, 8, 0, 8.5, 0.8, 18);
  const shoulder = constrainTerrainBelowTrack(12, 19.75, 8, 0, 8.5, 0.8, 18);
  const outside = constrainTerrainBelowTrack(12, 40, 8, 0, 8.5, 0.8, 18);

  assert.ok(center < shoulder);
  assert.ok(shoulder < 12);
  assert.equal(outside, 12);
});

test('elevated bridge keeps the natural terrain below it instead of lifting the ground', () => {
  const naturalGround = 3.2;
  const bridgeGround = constrainTerrainBelowTrack(
    naturalGround,
    0,
    24,
    0.08,
    8.5,
    0.8,
    18,
  );

  assert.equal(bridgeGround, naturalGround);
});

test('track-aware terrain respects deck clearance on the sampled road centreline', () => {
  const trackHalfWidth = 8.5;
  const roadY = 8;
  const roadRightY = 0.2;
  const deckBottom = roadY - Math.abs(roadRightY) * trackHalfWidth - 0.68;
  const height = sampleTrackAwareTerrainHeight(0, 0, {
    isNight: false,
    landscapeStyle: 'green-meadow',
    trackSamples: [{ x: 0, y: roadY, z: 0, ry: roadRightY }],
    trackHalfWidth,
  });

  assert.ok(height <= deckBottom - 0.7 + 1e-6);
});

test('terrain may dip below sea-level when needed to clear a strongly banked road edge', () => {
  const trackHalfWidth = 8.5;
  const roadY = 4.2;
  const roadRightY = 0.38;
  const deckBottom = roadY - Math.abs(roadRightY) * trackHalfWidth - 0.68;
  const height = sampleTrackAwareTerrainHeight(0, 0, {
    isNight: false,
    landscapeStyle: 'green-meadow',
    trackSamples: [{ x: 0, y: roadY, z: 0, ry: roadRightY }],
    trackHalfWidth,
  });

  assert.ok(height < 0);
  assert.ok(height <= deckBottom - 0.7 + 1e-6);
});

test('landscape profiles produce visibly different terrain elevations', () => {
  const common = {
    isNight: true,
    trackSamples: [],
    trackHalfWidth: 8.5,
  };
  const meadow = sampleTrackAwareTerrainHeight(42, -28, {
    ...common,
    landscapeStyle: 'green-meadow',
  });
  const highlands = sampleTrackAwareTerrainHeight(42, -28, {
    ...common,
    landscapeStyle: 'misty-highlands',
  });
  const craters = sampleTrackAwareTerrainHeight(42, -28, {
    ...common,
    landscapeStyle: 'crater-ridges',
  });

  assert.notEqual(meadow, highlands);
  assert.notEqual(highlands, craters);
});

test('coastal terrain fades to sea level while inland terrain keeps relief', () => {
  const options = {
    isNight: false,
    landscapeStyle: 'coastal-cliffs' as const,
    trackSamples: [],
    trackHalfWidth: 8.5,
  };

  assert.ok(sampleTrackAwareTerrainHeight(45, 20, options) > 0);
  assert.equal(sampleTrackAwareTerrainHeight(110, 20, options), 0);
});

test('terrain blends rocky slopes and damp river banks independently', () => {
  const flat = getTerrainSurfaceBlend(0.08, 18, true);
  const steep = getTerrainSurfaceBlend(0.9, 18, true);
  const dry = getTerrainSurfaceBlend(0.9, 80, true);

  assert.equal(flat.rock, 0);
  assert.ok(steep.rock > 0.9);
  assert.ok(steep.dampBank > 0.9);
  assert.equal(dry.dampBank, 0);
});


test('coastal terrain reaches sea level along a curved shoreline instead of a straight X boundary', () => {
  const options = {
    isNight: false,
    landscapeStyle: 'coastal-river-valley' as const,
    trackSamples: [],
    trackHalfWidth: 8.5,
  };
  const centralShore = sampleTrackAwareTerrainHeight(98, 0, options);
  const northernInland = sampleTrackAwareTerrainHeight(112, -220, options);
  const northernSea = sampleTrackAwareTerrainHeight(129, -220, options);

  assert.equal(centralShore, 0);
  assert.ok(northernInland > 0);
  assert.equal(northernSea, 0);
});


test('new volcanic, alpine and tropical landscapes are deterministic and bounded', () => {
  const styles = [
    'volcanic-caldera',
    'alpine-snowfields',
    'tropical-jungle',
  ] as const;

  for (const landscapeStyle of styles) {
    const options = {
      isNight: false,
      landscapeStyle,
      trackSamples: [],
      trackHalfWidth: 9,
    };
    const first = sampleTrackAwareTerrainHeight(64, -42, options);
    const second = sampleTrackAwareTerrainHeight(64, -42, options);

    assert.equal(first, second, `${landscapeStyle} should be deterministic`);
    assert.ok(Number.isFinite(first), `${landscapeStyle} should return a finite height`);
    assert.ok(first > -12 && first < 60, `${landscapeStyle} should stay within safe height bounds`);
  }
});
