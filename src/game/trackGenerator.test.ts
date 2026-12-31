import test from 'node:test';
import assert from 'node:assert/strict';
import { generateRandomTrackBlueprint } from './trackGenerator';
import { buildCustomTrack, buildTrackFromControlPoints } from './tracks';
import type { CustomTrackBlueprint, TrackBiome, TrackRouteStyle } from './types';

test('Epic generated circuits are larger and expose more control points than long circuits', () => {
  const long = generateRandomTrackBlueprint({
    seed: 442,
    lengthPreset: 'long',
    biome: 'coastal_day',
    routeStyle: 'classic',
  });
  const epic = generateRandomTrackBlueprint({
    seed: 442,
    lengthPreset: 'epic',
    biome: 'coastal_day',
    routeStyle: 'classic',
  });

  const longTrack = buildCustomTrack(long);
  const epicTrack = buildCustomTrack(epic);
  assert.equal(epic.points.length, 18);
  assert.ok(epicTrack.totalLength > longTrack.totalLength);
});

test('Route archetypes create the expected tunnel and mandatory-jump features', () => {
  const cases: Array<{
    style: TrackRouteStyle;
    expectsTunnel: boolean;
    expectsJump: boolean;
  }> = [
    { style: 'classic', expectsTunnel: false, expectsJump: false },
    { style: 'mountain', expectsTunnel: true, expectsJump: true },
    { style: 'spiral', expectsTunnel: false, expectsJump: true },
    { style: 'underground', expectsTunnel: true, expectsJump: true },
    { style: 'hybrid', expectsTunnel: true, expectsJump: true },
  ];

  for (const entry of cases) {
    const blueprint = generateRandomTrackBlueprint({
      seed: 77,
      lengthPreset: 'long',
      biome: 'volcanic_dusk',
      routeStyle: entry.style,
      chaosLevel: 'calm',
    });
    const track = buildCustomTrack(blueprint);
    assert.equal(track.routeStyle, entry.style);
    assert.equal((track.tunnels?.length ?? 0) > 0, entry.expectsTunnel);
    assert.equal((track.jumpGates?.length ?? 0) > 0, entry.expectsJump);

    for (const gate of track.jumpGates ?? []) {
      assert.ok(gate.gapEndS > gate.gapStartS);
      assert.ok(gate.width >= track.halfWidth * 2, 'Jump gate must cover the full drivable width');
      assert.ok(
        track.ramps.some((ramp) => ramp.id === `${gate.id}-takeoff`),
        `Mandatory gap ${gate.id} must have a paired take-off ramp`,
      );
    }
  }
});

test('All five biomes select matching landscape palettes and preserve the route style', () => {
  const biomes: TrackBiome[] = [
    'coastal_day',
    'starry_night',
    'volcanic_dusk',
    'alpine_snow',
    'tropical_dawn',
  ];
  const expectedLandscapes = [
    'coastal-river-valley',
    'starry-highlands',
    'volcanic-caldera',
    'alpine-snowfields',
    'tropical-jungle',
  ] as const;

  biomes.forEach((biome, index) => {
    const blueprint = generateRandomTrackBlueprint({
      seed: 500 + index,
      biome,
      routeStyle: 'hybrid',
      landscapeStyle: 'random',
    });
    const track = buildCustomTrack(blueprint);
    assert.equal(track.biome, biome);
    assert.ok(
      [expectedLandscapes[index], ...(
        biome === 'coastal_day' ? ['coastal-cliffs', 'green-meadow'] :
        biome === 'starry_night' ? ['crater-ridges', 'misty-highlands'] :
        biome === 'alpine_snow' ? ['misty-highlands', 'starry-highlands'] :
        biome === 'tropical_dawn' ? ['green-meadow', 'coastal-river-valley'] :
        ['crater-ridges']
      )].includes(track.landscapeStyle as never),
      `Expected a compatible landscape for ${biome}, got ${track.landscapeStyle}`,
    );
    assert.equal(track.routeStyle, 'hybrid');
  });
});


test('Legacy or incomplete saved blueprints fall back safely instead of crashing startup', () => {
  const current = generateRandomTrackBlueprint({
    seed: 911,
    biome: 'tropical_dawn',
    routeStyle: 'spiral',
  });
  const legacy = {
    ...current,
    name: undefined,
    biome: 'old_biome',
    routeStyle: 'unknown_route',
    landscapeStyle: 'unknown_landscape',
    rampFractions: undefined,
    boostFractions: undefined,
    tunnelFractions: [0.25, Number.NaN, 1.5],
    jumpFractions: undefined,
  } as unknown as CustomTrackBlueprint;

  const track = buildCustomTrack(legacy);
  assert.equal(track.name, 'Mi Circuito Turbo');
  assert.equal(track.biome, 'coastal_day');
  assert.equal(track.routeStyle, 'classic');
  assert.equal(track.tunnels?.length, 1);
  assert.equal(track.jumpGates?.length, 0);
  assert.ok(track.samples.length > 0);
});

test('Each route archetype generates a visibly different plan-view layout', () => {
  const styles: TrackRouteStyle[] = ['classic', 'mountain', 'spiral', 'underground', 'hybrid'];
  const blueprints = styles.map((routeStyle) => generateRandomTrackBlueprint({
    seed: 8675309,
    lengthPreset: 'epic',
    biome: 'alpine_snow',
    routeStyle,
    chaosLevel: 'lively',
  }));

  for (let i = 0; i < blueprints.length; i++) {
    for (let j = i + 1; j < blueprints.length; j++) {
      assert.notDeepEqual(
        blueprints[i].points.map((point) => point.pos.map((value, axis) => axis === 1 ? 0 : value)),
        blueprints[j].points.map((point) => point.pos.map((value, axis) => axis === 1 ? 0 : value)),
        `Route styles ${styles[i]} and ${styles[j]} should not share the same map geometry`,
      );
    }
  }
});

test('Seeded track generation is deterministic across biome, route, and obstacle layout', () => {
  const options = {
    seed: 20261229,
    lengthPreset: 'epic' as const,
    biome: 'alpine_snow' as const,
    routeStyle: 'underground' as const,
    chaosLevel: 'lively' as const,
    weather: 'dynamic' as const,
  };
  assert.deepEqual(
    generateRandomTrackBlueprint(options),
    generateRandomTrackBlueprint(options),
  );
});

test('Steep track sections keep a continuous orthonormal road frame', () => {
  const track = buildTrackFromControlPoints({
    id: 'test-steep-frame',
    name: 'Steep Frame Regression',
    subtitle: 'Test',
    biome: 'alpine_snow',
    routeStyle: 'spiral',
    totalLaps: 1,
    halfWidth: 8.5,
    points: [
      { pos: [0, 4, 30], bankDeg: 0 },
      { pos: [0, 30, 29], bankDeg: 12 },
      { pos: [2, 46, 5], bankDeg: 18 },
      { pos: [0, 30, -29], bankDeg: 12 },
      { pos: [-2, 4, -30], bankDeg: -8 },
      { pos: [-1, -14, 0], bankDeg: -12 },
    ],
    boostFractions: [],
    rampFractions: [],
    itemClusters: [],
    skyColor: '#b9d8e9',
    fogColor: '#dbeaf2',
    accentHex: '#38bdf8',
  });

  let minimumAdjacentRightDot = 1;
  for (let i = 0; i < track.samples.length; i++) {
    const sample = track.samples[i];
    const next = track.samples[(i + 1) % track.samples.length];
    const tangent = [sample.tx, sample.ty, sample.tz];
    const right = [sample.rx, sample.ry, sample.rz];
    const up = [sample.ux, sample.uy, sample.uz];
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const length = (v: number[]) => Math.hypot(v[0], v[1], v[2]);

    assert.ok(tangent.every(Number.isFinite));
    assert.ok(right.every(Number.isFinite));
    assert.ok(up.every(Number.isFinite));
    assert.ok(Math.abs(length(tangent) - 1) < 1e-4);
    assert.ok(Math.abs(length(right) - 1) < 1e-4);
    assert.ok(Math.abs(length(up) - 1) < 1e-4);
    assert.ok(Math.abs(dot(tangent, right)) < 1e-4);
    assert.ok(Math.abs(dot(tangent, up)) < 1e-4);
    assert.ok(Math.abs(dot(right, up)) < 1e-4);

    const nextRight = [next.rx, next.ry, next.rz];
    minimumAdjacentRightDot = Math.min(minimumAdjacentRightDot, dot(right, nextRight));
  }

  assert.ok(
    minimumAdjacentRightDot > 0.25,
    `Expected no sudden lateral-frame flip, minimum adjacent dot was ${minimumAdjacentRightDot}`,
  );
});
