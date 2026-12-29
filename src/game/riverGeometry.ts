import * as THREE from 'three';

export const RIVER_WATER_HALF_WIDTH = 9.5;
export const RIVER_BANK_HALF_WIDTH = 48;
export const RIVER_TERRAIN_BANK_HALF_WIDTH = 56;
export const RIVER_BED_TARGET_Y = -2.25;
export const COASTAL_WATER_LEVEL = 0.085;
export const RIVER_WATER_LEVEL = COASTAL_WATER_LEVEL;

export interface RiverPathPoint {
  x: number;
  z: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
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
): number {
  const coastFade = isNight
    ? 1 - smoothstep(185, 225, worldX)
    : 1 - smoothstep(88, 118, worldX);
  const influence = getRiverChannelInfluence(distance) * coastFade;
  return THREE.MathUtils.lerp(baseHeight, RIVER_BED_TARGET_Y, influence);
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

export function getRiverSourceOpacity(progress: number): number {
  return smoothstep(0, 0.02, progress);
}

export function getRiverMouthOpacity(progress: number, isNight = false): number {
  return 1 - smoothstep(isNight ? 0.9 : 0.78, 1, progress);
}

export function getRiverCoastFade(worldX: number, isNight = false): number {
  return isNight
    ? 1 - smoothstep(185, 225, worldX)
    : 1 - smoothstep(92, 132, worldX);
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
      const channelY = getRiverChannelTerrainHeight(baseY, x, distance, isNight);

      positions.push(x, channelY + 0.018, z);
      uvs.push(travelled / 24, column / (columns - 1));
      const bankEdgeFade = 1 - smoothstep(34, RIVER_BANK_HALF_WIDTH, distance);
      const coastFade = getRiverCoastFade(x, isNight);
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

/** Builds a horizontal river ribbon with shallow-to-deep color and alpha variation. */
export function buildRiverSurfaceGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  segments = 160,
  isNight = false,
): THREE.BufferGeometry {
  const path = curve.getSpacedPoints(segments);
  const crossSection = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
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
      * (isNight ? getRiverMouthOpacity(progress, true) : getRiverCoastFade(point.x, false));

    for (let column = 0; column < columns; column++) {
      const lateral = crossSection[column];
      const edgeAmount = smoothstep(0.22, 1, Math.abs(lateral));
      const vertexColor = deepColor.clone().lerp(shallowColor, edgeAmount);
      const edgeFade = 1 - 0.18 * smoothstep(0.78, 1, Math.abs(lateral));
      positions.push(
        point.x + sideX * halfWidth * lateral,
        RIVER_WATER_LEVEL,
        point.z + sideZ * halfWidth * lateral,
      );
      uvs.push(travelled / 24, (lateral + 1) * 0.5);
      colors.push(
        vertexColor.r,
        vertexColor.g,
        vertexColor.b,
        endOpacity * edgeFade,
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
