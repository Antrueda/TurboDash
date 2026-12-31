import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOME_ART_PROFILES, getBiomeArtProfile, getBiomeSceneryBudget } from './biomeScenery';
import type { TrackBiome } from './types';

const BIOMES: readonly TrackBiome[] = [
  'coastal_day',
  'starry_night',
  'volcanic_dusk',
  'alpine_snow',
  'tropical_dawn',
];

test('every playable biome has a complete and distinct art profile', () => {
  const labels = new Set<string>();
  const landmarks = new Set<string>();
  const terrainTints = new Set<string>();
  const accents = new Set<string>();

  for (const biome of BIOMES) {
    const profile = getBiomeArtProfile(biome);
    assert.ok(profile.label.length > 0);
    assert.ok(profile.landmark.length > 0);
    assert.match(profile.terrainTint, /^#[0-9a-f]{6}$/i);
    assert.match(profile.rockTint, /^#[0-9a-f]{6}$/i);
    assert.match(profile.accent, /^#[0-9a-f]{6}$/i);
    assert.match(profile.emissive, /^#[0-9a-f]{6}$/i);
    assert.ok(profile.foliage.length >= 3);
    assert.ok(profile.detailDensity > 0 && profile.detailDensity <= 1);
    labels.add(profile.label);
    landmarks.add(profile.landmark);
    terrainTints.add(profile.terrainTint);
    accents.add(profile.accent);
  }

  assert.equal(Object.keys(BIOME_ART_PROFILES).length, BIOMES.length);
  assert.equal(labels.size, BIOMES.length, 'biome names should be unique');
  assert.equal(landmarks.size, BIOMES.length, 'signature landmark types should be unique');
  assert.equal(terrainTints.size, BIOMES.length, 'terrain tints should be unique');
  assert.equal(accents.size, BIOMES.length, 'accent colors should be unique');
});

test('biome scenery budgets stay deterministic and adapt to reduced hardware', () => {
  for (const biome of BIOMES) {
    const full = getBiomeSceneryBudget(biome, false);
    const reduced = getBiomeSceneryBudget(biome, true);

    assert.deepEqual(full, getBiomeSceneryBudget(biome, false));
    assert.ok(full.signatureProps >= reduced.signatureProps);
    assert.ok(full.secondaryProps >= reduced.secondaryProps);
    assert.ok(full.signatureProps >= 4);
    assert.ok(full.secondaryProps >= 3);
    assert.equal(full.castsShadows, true);
    assert.equal(reduced.castsShadows, false);
    assert.ok(Number.isFinite(full.signatureProps));
    assert.ok(Number.isFinite(reduced.secondaryProps));
  }
});
