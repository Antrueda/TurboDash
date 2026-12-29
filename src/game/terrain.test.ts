import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseTerrainLodTier,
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


test('track-aware terrain rises close to the road while preserving clearance', () => {
  const height = sampleTrackAwareTerrainHeight(0, 0, {
    isNight: false,
    landscapeStyle: 'green-meadow',
    trackSamples: [{ x: 0, y: 8, z: 0 }],
    trackHalfWidth: 8.5,
  });

  assert.ok(Math.abs(height - 6.1) < 0.001);
  assert.ok(height < 8 - 1.8, 'Terrain must remain below the road surface');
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
