import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  getDistanceToRiverPath,
  getCoastalSeaFade,
  getCoastalShorelineX,
  buildCoastalBeachGeometry,
  buildCoastalSeaGeometry,
  getRiverChannelInfluence,
  getRiverChannelTerrainHeight,
  getRiverCoastFade,
  getRiverMouthOpacity,
  getRiverWidthScale,
  getRiverSurfaceProfileAt,
  getRiverWaterSurfaceHeight,
  buildRiverBedGeometry,
  buildRiverSurfaceGeometry,
  COASTAL_WATER_LEVEL,
  RIVER_BED_TARGET_Y,
  RIVER_WATER_LEVEL,
} from './riverGeometry';

const path = [
  { x: -10, z: 0 },
  { x: 0, z: 0 },
  { x: 10, z: 0 },
];

test('river channel has a depressed bed and smooth outer banks', () => {
  assert.equal(getRiverChannelInfluence(0), 1);
  assert.ok(getRiverChannelInfluence(16) > 0);
  assert.ok(getRiverChannelInfluence(30) > 0);
  assert.ok(getRiverChannelInfluence(50) > 0);
  assert.equal(getRiverChannelInfluence(60), 0);
  assert.equal(getRiverChannelTerrainHeight(0, 0, 0), RIVER_BED_TARGET_Y);
  assert.ok(getRiverChannelTerrainHeight(0, 0, 16) < 0);
});

test('river channel blends back into the daytime coast', () => {
  const inland = getRiverChannelTerrainHeight(0, 40, 0, false);
  const shoreline = getRiverChannelTerrainHeight(0, 105, 0, false);
  const sea = getRiverChannelTerrainHeight(0, 180, 0, false);

  assert.equal(inland, RIVER_BED_TARGET_Y);
  assert.ok(shoreline > RIVER_BED_TARGET_Y);
  assert.equal(sea, 0);
});

test('night river channel fades near the outer edge instead of the daytime shore', () => {
  assert.equal(getRiverChannelTerrainHeight(0, 100, 0, true), RIVER_BED_TARGET_Y);
  assert.equal(getRiverChannelTerrainHeight(0, 280, 0, true), 0);
});

test('river polyline distance is measured in the XZ plane', () => {
  assert.equal(getDistanceToRiverPath(0, 5, path), 5);
  assert.equal(getDistanceToRiverPath(15, 0, path), 5);
});

test('river source pool and coastal mouth have gradual width profiles', () => {
  assert.ok(getRiverWidthScale(0) > getRiverWidthScale(0.2));
  assert.ok(getRiverWidthScale(0.95) > getRiverWidthScale(0.2));
  assert.equal(getRiverMouthOpacity(0.5), 1);
  assert.equal(getRiverMouthOpacity(1), 0);
});

test('river channel geometry builders return indexed buffer geometry', () => {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-20, 0, 0),
    new THREE.Vector3(0, 0, 10),
    new THREE.Vector3(20, 0, 0),
  ]);
  const bed = buildRiverBedGeometry(curve, () => 3, 16);
  const surface = buildRiverSurfaceGeometry(curve, 16, false, () => 3);

  assert.ok(bed.index && bed.attributes.position.count > 0);
  assert.equal(bed.attributes.color.itemSize, 4);
  assert.ok(surface.index && surface.attributes.position.count > 0);
  assert.equal(surface.attributes.color.itemSize, 4);
  assert.equal(surface.attributes.position.count, 17 * 15);
  const waterColors = surface.attributes.color;
  assert.ok(waterColors.getX(7) < waterColors.getX(0), 'The river centre should be darker than its shallow edges');

  const middleRow = 8;
  const centerVertex = middleRow * 15 + 7;
  const bankVertex = middleRow * 15;
  const surfacePositions = surface.attributes.position;
  assert.ok(Math.abs(surfacePositions.getY(centerVertex) - RIVER_WATER_LEVEL) < 1e-5);
  assert.ok(Math.abs(surfacePositions.getY(bankVertex) - 3) < 1e-5);
  assert.ok(waterColors.getW(centerVertex) > waterColors.getW(bankVertex));

  const bedNormals = bed.attributes.normal;
  const surfaceNormals = surface.attributes.normal;
  assert.ok(bedNormals.getY(0) > 0.9);
  assert.ok(surfaceNormals.getY(centerVertex) > 0.9);

  bed.dispose();
  surface.dispose();
});


test('river and coastal sea share a single surface elevation', () => {
  assert.equal(RIVER_WATER_LEVEL, COASTAL_WATER_LEVEL);
  assert.equal(COASTAL_WATER_LEVEL, 0.085);
  assert.ok(RIVER_WATER_LEVEL - RIVER_BED_TARGET_Y > 2.3, 'The river bed should have a clearly visible depth');
});

test('river surface and sandy bed fade into the coastal sea', () => {
  assert.equal(getRiverCoastFade(80), 1);
  assert.ok(getRiverCoastFade(112) > 0 && getRiverCoastFade(112) < 1);
  assert.equal(getRiverCoastFade(140), 0);
});


test('river surface profile reports deep water at the center and shallower water at its banks', () => {
  const center = getRiverSurfaceProfileAt(-90, -45);
  const bank = getRiverSurfaceProfileAt(-90, -14);

  assert.ok(center.distance < 2);
  assert.ok(center.depth > 2.0);
  assert.ok(center.waterHalfWidth > 9);
  assert.ok(bank.distance > center.distance);
  assert.ok(bank.depth < center.depth);
});

test('river water surface follows the carved bed and meets terrain at the bank', () => {
  const center = getRiverWaterSurfaceHeight(3, 0, 0, false, 0);
  const middleBank = getRiverWaterSurfaceHeight(3, 0, 28, false, 0);
  const outerBank = getRiverWaterSurfaceHeight(3, 0, 56, false, 0);

  assert.ok(Math.abs(center - RIVER_WATER_LEVEL) < 1e-5);
  assert.ok(middleBank > center && middleBank < 3);
  assert.equal(outerBank, 3);
});


test('coastline curves around the bay and the sea mesh starts at that shared shoreline', () => {
  const northShore = getCoastalShorelineX(-220);
  const centralShore = getCoastalShorelineX(0);
  const southShore = getCoastalShorelineX(150);

  assert.ok(northShore > centralShore + 20);
  assert.ok(southShore > centralShore + 20);
  assert.equal(getCoastalSeaFade(centralShore - 22, 0), 0);
  assert.equal(getCoastalSeaFade(centralShore, 0), 1);

  const sea = buildCoastalSeaGeometry(8, 12);
  const positions = sea.attributes.position;
  assert.ok(Math.abs(positions.getX(0) + 225 - getCoastalShorelineX(-290)) < 0.01);
  assert.ok(Math.abs(positions.getX(8) + 225 - 350) < 0.01);

  // Every sea vertex must remain on the ocean side of the curved shoreline.
  for (let i = 0; i < positions.count; i++) {
    const worldX = positions.getX(i) + 225;
    const worldZ = -positions.getY(i);
    assert.ok(
      worldX >= getCoastalShorelineX(worldZ) - 0.02,
      `Sea mesh crossed onto land at x=${worldX}, z=${worldZ}`,
    );
  }
  sea.dispose();

  const beach = buildCoastalBeachGeometry((x, z) => x * 0.002 + z * 0.001, 40, 4, 12);
  const beachPositions = beach.attributes.position;
  const beachColumns = 5;
  for (let row = 0; row <= 12; row++) {
    const z = -290 + (row / 12) * 580;
    const first = row * beachColumns;
    const last = first + beachColumns - 1;
    assert.ok(
      Math.abs(beachPositions.getX(first) - (getCoastalShorelineX(z) - 40)) < 0.02,
    );
    assert.ok(Math.abs(beachPositions.getX(last) - getCoastalShorelineX(z)) < 0.02);
    const shorelineX = getCoastalShorelineX(z);
    const expectedBeachHeight = shorelineX * 0.002 + z * 0.001 + 0.035;
    assert.ok(Math.abs(beachPositions.getY(last) - expectedBeachHeight) < 0.001);
  }
  assert.ok(beach.index && beach.attributes.position.count === 13 * 5);
  assert.ok(beach.attributes.normal.getY(0) > 0.9, 'The beach surface should face upward');
  beach.dispose();
});
