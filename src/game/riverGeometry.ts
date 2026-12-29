import * as THREE from 'three';

export const RIVER_WATER_HALF_WIDTH = 9.5;
export const RIVER_BANK_HALF_WIDTH = 48;
export const RIVER_TERRAIN_BANK_HALF_WIDTH = 56;
export const RIVER_BED_TARGET_Y = -2.25;
export const COASTAL_WATER_LEVEL = 0.085;
export const RIVER_WATER_LEVEL = COASTAL_WATER_LEVEL;
/** Water fades all the way to the outer edge of the carved terrain channel. */
export const RIVER_WATER_FADE_HALF_WIDTH = RIVER_TERRAIN_BANK_HALF_WIDTH;

export interface RiverPathPoint {
  x: number;
  z: number;
}

export const RIVER_CENTERLINE_POINTS: readonly RiverPathPoint[] = [
  { x: -170, z: -76 },
  { x: -150, z: -66 },
  { x: -120, z: -54 },
  { x: -90, z: -45 },
  { x: -5, z: 12 },
  { x: 75, z: 70 },
  { x: 150, z: 110 },
  { x: 225, z: 145 },
];

export interface RiverSurfaceProfile {
  distance: number;
  progress: number;
  waterHalfWidth: number;
  bankHalfWidth: number;
  depth: number;
}

const RIVER_COLLISION_SAMPLES: readonly RiverPathPoint[] = (() => {
  const curve = new THREE.CatmullRomCurve3(
    RIVER_CENTERLINE_POINTS.map((point) => new THREE.Vector3(point.x, 0, point.z)),
  );
  return curve.getSpacedPoints(192).map((point) => ({ x: point.x, z: point.z }));
})();

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

const COASTLINE_CONTROL_POINTS: readonly RiverPathPoint[] = [
  { x: 116, z: -290 },
  { x: 128, z: -220 },
  { x: 116, z: -150 },
  { x: 99, z: -80 },
  { x: 98, z: 0 },
  { x: 116, z: 80 },
  { x: 136, z: 150 },
  { x: 124, z: 220 },
  { x: 110, z: 290 },
];

export function getCoastalShorelineX(worldZ: number): number {
  const points = COASTLINE_CONTROL_POINTS;
  const z = Math.max(points[0].z, Math.min(points[points.length - 1].z, worldZ));
  let index = 0;
  while (index < points.length - 2 && z > points[index + 1].z) index += 1;

  const p0 = points[Math.max(0, index - 1)];
  const p1 = points[index];
  const p2 = points[index + 1];
  const p3 = points[Math.min(points.length - 1, index + 2)];
  const t = (z - p1.z) / Math.max(1e-6, p2.z - p1.z);
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    2 * p1.x +
    (-p0.x + p2.x) * t +
    (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
    (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3
  );
}

/** Smooth terrain flattening from coast-side land into the sea plane. */
export function getCoastalSeaFade(worldX: number, worldZ: number): number {
  const shorelineX = getCoastalShorelineX(worldZ);
  return smoothstep(shorelineX - 20, shorelineX, worldX);
}

/**
 * Builds a sand strip on the land side of the same curved coastline used by
 * the sea. The callback lets the beach follow the procedural terrain instead
 * of hovering as a flat rectangle above it.
 */
export function buildCoastalBeachGeometry(
  sampleTerrainHeight: (x: number, z: number) => number,
  width = 40,
  segmentsAcross = 8,
  segmentsAlong = 96,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const rows = segmentsAlong + 1;
  const columns = segmentsAcross + 1;

  for (let row = 0; row < rows; row++) {
    const z = -290 + (row / segmentsAlong) * 580;
    const shorelineX = getCoastalShorelineX(z);
    for (let column = 0; column < columns; column++) {
      const across = column / segmentsAcross;
      const x = shorelineX - width + across * width;
      const y = sampleTerrainHeight(x, z) + 0.035;
      positions.push(x, y, z);
      uvs.push(across, row / segmentsAlong);
    }
  }

  for (let row = 0; row < segmentsAlong; row++) {
    for (let column = 0; column < segmentsAcross; column++) {
      const a = row * columns + column;
      const b = a + 1;
      const d = (row + 1) * columns + column;
      const c = d + 1;
      // Winding keeps the visible top face oriented upward.
      indices.push(a, c, b, a, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** A tessellated ocean sheet with a meandering shoreline instead of a rectangle. */
export function buildCoastalSeaGeometry(
  segmentsX = 64,
  segmentsZ = 96,
): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(250, 580, segmentsX, segmentsZ);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const localX = positions.getX(i);
    const worldZ = -positions.getY(i);
    const across = clamp01((localX + 125) / 250);
    const shorelineOffset = getCoastalShorelineX(worldZ) - 100;
    const shoreWeight = (1 - across) * (1 - across);
    positions.setX(i, localX + shorelineOffset * shoreWeight);
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export function getRiverChannelInfluence(
  distance: number,
  waterHalfWidth = RIVER_WATER_HALF_WIDTH,
  bankHalfWidth = RIVER_TERRAIN_BANK_HALF_WIDTH,
): number {
  if (!Number.isFinite(distance)) return 0;
  const d = Math.max(0, distance);
  if (d <= waterHalfWidth) return 1;
  if (d >= bankHalfWidth) return 0;
  return 1 - smoothstep(waterHalfWidth, bankHalfWidth, d);
}

/** Carves a deeper, smoothly sloped valley into the terrain around the river. */
export function getRiverChannelTerrainHeight(
  baseHeight: number,
  worldX: number,
  distance: number,
  isNight = false,
  worldZ = 0,
): number {
  const shoreX = getCoastalShorelineX(worldZ);
  const coastFade = isNight
    ? 1 - smoothstep(185, 225, worldX)
    : 1 - smoothstep(shoreX, shoreX + 70, worldX);
  const influence = getRiverChannelInfluence(distance) * coastFade;
  return THREE.MathUtils.lerp(baseHeight, RIVER_BED_TARGET_Y, influence);
}

/**
 * Water height is derived from the exact channel height used by the terrain.
 * It stays level in the deep centre, then sinks toward the sloped banks until
 * it meets the terrain instead of hovering above it.
 */
export function getRiverWaterSurfaceHeight(
  baseHeight: number,
  worldX: number,
  distance: number,
  isNight = false,
  worldZ = 0,
): number {
  const bedHeight = getRiverChannelTerrainHeight(baseHeight, worldX, distance, isNight, worldZ);
  const channelInfluence =
    getRiverChannelInfluence(distance) * getRiverCoastFade(worldX, isNight, worldZ);
  const waterDepth = Math.max(0, RIVER_WATER_LEVEL - RIVER_BED_TARGET_Y) * channelInfluence;
  return bedHeight + waterDepth;
}

/** Distance to a sampled polyline in the X/Z plane. */
export function getDistanceToRiverPath(
  x: number,
  z: number,
  points: readonly RiverPathPoint[],
): number {
  if (points.length < 2) return Infinity;
  let minDistanceSq = Infinity;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq > 1e-8
      ? clamp01(((x - a.x) * dx + (z - a.z) * dz) / lengthSq)
      : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const qx = x - px;
    const qz = z - pz;
    minDistanceSq = Math.min(minDistanceSq, qx * qx + qz * qz);
  }

  return Math.sqrt(minDistanceSq);
}


/**
 * Returns the closest position on the curved river, including the local
 * water/bank widths and the depth implied by the carved channel.
 */
export function getRiverSurfaceProfileAt(x: number, z: number): RiverSurfaceProfile {
  let nearestDistanceSq = Infinity;
  let nearestProgress = 0;

  for (let i = 0; i < RIVER_COLLISION_SAMPLES.length - 1; i++) {
    const a = RIVER_COLLISION_SAMPLES[i];
    const b = RIVER_COLLISION_SAMPLES[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq > 1e-8
      ? clamp01(((x - a.x) * dx + (z - a.z) * dz) / lengthSq)
      : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const qx = x - px;
    const qz = z - pz;
    const distanceSq = qx * qx + qz * qz;
    if (distanceSq < nearestDistanceSq) {
      nearestDistanceSq = distanceSq;
      nearestProgress = (i + t) / (RIVER_COLLISION_SAMPLES.length - 1);
    }
  }

  const distance = Math.sqrt(nearestDistanceSq);
  const widthScale = getRiverWidthScale(nearestProgress);
  const waterHalfWidth = RIVER_WATER_HALF_WIDTH * widthScale;
  const bankHalfWidth = RIVER_BANK_HALF_WIDTH * widthScale;
  const depth = Math.max(0, RIVER_WATER_LEVEL - RIVER_BED_TARGET_Y)
    * getRiverChannelInfluence(
      distance,
      waterHalfWidth,
      RIVER_TERRAIN_BANK_HALF_WIDTH * widthScale,
    );

  return { distance, progress: nearestProgress, waterHalfWidth, bankHalfWidth, depth };
}
export function getRiverSourceOpacity(progress: number): number {
  return smoothstep(0, 0.02, progress);
}

export function getRiverMouthOpacity(progress: number, isNight = false): number {
  return 1 - smoothstep(isNight ? 0.9 : 0.78, 1, progress);
}

export function getRiverCoastFade(worldX: number, isNight = false, worldZ = 0): number {
  if (isNight) return 1 - smoothstep(185, 225, worldX);
  const shoreX = getCoastalShorelineX(worldZ);
  return 1 - smoothstep(shoreX, shoreX + 42, worldX);
}

export function getRiverWidthScale(progress: number): number {
  const sourcePool = 1 + 0.28 * (1 - smoothstep(0, 0.075, progress));
  const coastalMouth = 0.72 * smoothstep(0.58, 0.9, progress);
  return sourcePool + coastalMouth;
}

function getRiverVertexOpacity(progress: number, isNight: boolean): number {
  return getRiverSourceOpacity(progress) * getRiverMouthOpacity(progress, isNight);
}

function addQuadIndices(indices: number[], row: number, column: number, columns: number): void {
  const a = row * columns + column;
  const b = a + columns;
  const c = b + 1;
  const d = a + 1;
  indices.push(a, c, b, a, d, c);
}

/**
 * Builds a shallow sandy channel that follows the river and matches the
 * sculpted terrain profile. Alpha fades both ends into the surrounding scene.
 */
export function buildRiverBedGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  baseHeightAt: (x: number, z: number) => number,
  segments = 160,
  isNight = false,
): THREE.BufferGeometry {
  const path = curve.getSpacedPoints(segments);
  const rowOffsets = [-1, -0.88, -0.75, -0.6, -0.45, -0.3, -0.15, 0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.88, 1];
  const columns = rowOffsets.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let travelled = 0;

  for (let i = 0; i < path.length; i++) {
    const point = path[i];
    if (i > 0) travelled += point.distanceTo(path[i - 1]);
    const tangent = curve.getTangentAt(i / segments).normalize();
    const sideX = -tangent.z;
    const sideZ = tangent.x;
    const widthScale = getRiverWidthScale(i / segments);
    const opacity = getRiverVertexOpacity(i / segments, isNight);

    for (let column = 0; column < columns; column++) {
      const offset = rowOffsets[column] * RIVER_BANK_HALF_WIDTH * widthScale;
      const x = point.x + sideX * offset;
      const z = point.z + sideZ * offset;
      const distance = Math.abs(offset);
      const baseY = baseHeightAt(x, z);
      const channelY = getRiverChannelTerrainHeight(baseY, x, distance, isNight, z);

      positions.push(x, channelY + 0.018, z);
      uvs.push(travelled / 24, column / (columns - 1));
      const bankEdgeFade = 1 - smoothstep(34, RIVER_BANK_HALF_WIDTH, distance);
      const coastFade = getRiverCoastFade(x, isNight, z);
      colors.push(1, 1, 1, opacity * bankEdgeFade * coastFade);
    }
  }

  for (let row = 0; row < path.length - 1; row++) {
    for (let column = 0; column < columns - 1; column++) {
      addQuadIndices(indices, row, column, columns);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Builds a water surface that follows the carved river channel. The mesh
 * extends to the terrain banks, but alpha and height both fade into the
 * sloping ground so no flat water sheet floats above the landscape.
 */
export function buildRiverSurfaceGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  segments = 160,
  isNight = false,
  baseHeightAt: (x: number, z: number) => number = () => 0,
): THREE.BufferGeometry {
  const path = curve.getSpacedPoints(segments);
  const crossSection = [-1, -0.88, -0.75, -0.6, -0.45, -0.3, -0.15, 0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.88, 1];
  const columns = crossSection.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let travelled = 0;

  const deepColor = new THREE.Color(isNight ? '#062b4b' : '#075078');
  const shallowColor = new THREE.Color(isNight ? '#236584' : '#38a9bd');

  for (let i = 0; i < path.length; i++) {
    const point = path[i];
    if (i > 0) travelled += point.distanceTo(path[i - 1]);
    const tangent = curve.getTangentAt(i / segments).normalize();
    const sideX = -tangent.z;
    const sideZ = tangent.x;
    const progress = i / segments;
    const halfWidth = RIVER_WATER_HALF_WIDTH * getRiverWidthScale(progress);
    const endOpacity = getRiverSourceOpacity(progress)
      * (isNight ? getRiverMouthOpacity(progress, true) : getRiverCoastFade(point.x, false, point.z));

    for (let column = 0; column < columns; column++) {
      const lateral = crossSection[column];
      const offset = lateral * RIVER_TERRAIN_BANK_HALF_WIDTH;
      const x = point.x + sideX * offset;
      const z = point.z + sideZ * offset;
      const distance = Math.abs(offset);
      const baseY = baseHeightAt(x, z);
      const waterY = getRiverWaterSurfaceHeight(baseY, x, distance, isNight, z);
      const channelInfluence =
        getRiverChannelInfluence(distance) * getRiverCoastFade(x, isNight, z);
      const widthScale = getRiverWidthScale(progress);
      const fadeWidth = RIVER_WATER_FADE_HALF_WIDTH;
      const innerWaterWidth = RIVER_WATER_HALF_WIDTH * widthScale;
      const shorelineFade = 1 - smoothstep(innerWaterWidth, fadeWidth, distance);
      const edgeAmount = smoothstep(0.12, 0.85, Math.abs(lateral));
      const vertexColor = deepColor.clone().lerp(shallowColor, edgeAmount);

      positions.push(x, waterY, z);
      uvs.push(travelled / 24, (lateral + 1) * 0.5);
      colors.push(
        vertexColor.r,
        vertexColor.g,
        vertexColor.b,
        endOpacity * channelInfluence * shorelineFade,
      );
    }
  }

  for (let row = 0; row < path.length - 1; row++) {
    for (let column = 0; column < columns - 1; column++) {
      addQuadIndices(indices, row, column, columns);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
