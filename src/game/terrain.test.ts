import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getTerrainLodSegments,
  getTerrainProtectedRadius,
  samplePerimeterTerrainHeight,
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


test('terrain sectors use more geometry near the hill transition band', () => {
  assert.equal(getTerrainLodSegments(170, 250, 180), 24);
  assert.equal(getTerrainLodSegments(260, 340, 135), 12);
  assert.equal(getTerrainLodSegments(410, 460, 135), 6);
});

test('low-quality terrain sectors reduce geometry density', () => {
  assert.equal(getTerrainLodSegments(170, 250, 180, true), 12);
  assert.equal(getTerrainLodSegments(410, 460, 135, true), 4);
});


test('fully protected flat sectors use the lowest geometry tier', () => {
  assert.equal(getTerrainLodSegments(80, 120, 135), 6);
});
