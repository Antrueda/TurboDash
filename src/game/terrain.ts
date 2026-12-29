/**
 * Deterministic procedural height field for decorative perimeter terrain.
 *
 * The playable road remains a separate mesh. This module only raises the
 * surrounding landscape and keeps a safe, flat corridor around each track.
 */
import { fbm, valueNoise } from './textureNoise';

export interface TerrainTrackSample {
  x: number;
  z: number;
}

export interface PerimeterTerrainOptions {
  isNight: boolean;
  protectedRadius: number;
  mapSize?: number;
  blendDistance?: number;
}

const DEFAULT_MAP_SIZE = 580;
const DEFAULT_BLEND_DISTANCE = 130;
const BASE_PROTECTED_RADIUS = 135;
const TRACK_EDGE_MARGIN = 18;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep01(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

/**
 * Find a radius that leaves the full track and an additional visual margin
 * on level ground. The legacy 135-unit minimum is kept for existing scenery.
 */
export function getTerrainProtectedRadius(
  samples: readonly TerrainTrackSample[],
  halfWidth: number,
  baseRadius = BASE_PROTECTED_RADIUS,
): number {
  let furthestTrackPoint = 0;
  for (const sample of samples) {
    if (!Number.isFinite(sample.x) || !Number.isFinite(sample.z)) continue;
    furthestTrackPoint = Math.max(furthestTrackPoint, Math.hypot(sample.x, sample.z));
  }

  return Math.max(
    baseRadius,
    furthestTrackPoint + Math.max(0, halfWidth) + TRACK_EDGE_MARGIN,
  );
}

/**
 * Sample the decorative terrain elevation at world-space X/Z coordinates.
 * The eastern coastal sea remains level in daytime, as in the previous scene.
 */
export function samplePerimeterTerrainHeight(
  x: number,
  z: number,
  options: PerimeterTerrainOptions,
): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
  if (!options.isNight && x > 102) return 0;

  const mapSize = Math.max(1, options.mapSize ?? DEFAULT_MAP_SIZE);
  const protectedRadius = Math.max(0, options.protectedRadius);
  const blendDistance = Math.max(1, options.blendDistance ?? DEFAULT_BLEND_DISTANCE);
  const distance = Math.hypot(x, z);

  if (distance <= protectedRadius) return 0;

  // A smooth transition prevents a visible ridge or a sudden slope beside
  // the road. Once outside the transition, the procedural landforms reach
  // their full height.
  const transition = smoothstep01((distance - protectedRadius) / blendDistance);
  if (transition <= 0) return 0;

  const u = clamp01(x / mapSize + 0.5);
  const v = clamp01(z / mapSize + 0.5);
  const seed = options.isNight ? 129 : 123;

  // Domain warping breaks up obvious grid-like noise patterns and produces
  // broader, more natural hill and valley shapes.
  const warpX = (valueNoise(u, v, 4, seed + 1) - 0.5) * 0.12;
  const warpZ = (valueNoise(u, v, 4, seed + 2) - 0.5) * 0.12;
  const warpedU = u + warpX;
  const warpedV = v + warpZ;

  const broadHills = fbm(warpedU, warpedV, {
    period: 4,
    octaves: 4,
    seed,
  });
  const middleRidges = fbm(warpedU, warpedV, {
    period: 11,
    octaves: 3,
    seed: seed + 31,
  });
  const fineVariation = fbm(warpedU, warpedV, {
    period: 25,
    octaves: 2,
    seed: seed + 67,
  });
  const ridgeShape = 1 - Math.abs(
    fbm(warpedU, warpedV, { period: 3, octaves: 3, seed: seed + 97 }) * 2 - 1,
  );

  const landformHeight =
    5 +
    broadHills * 23 +
    middleRidges * 8 +
    fineVariation * 2 +
    ridgeShape * 8;

  return Math.max(0, landformHeight) * transition;
}


export type TerrainLodTier = 'high' | 'medium' | 'low';

/**
 * Select a sector LOD from the nearest active camera. Separate enter/leave
 * thresholds provide hysteresis so the mesh does not flicker between tiers.
 */
export function chooseTerrainLodTier(
  distance: number,
  currentTier?: TerrainLodTier,
): TerrainLodTier {
  if (!Number.isFinite(distance)) return 'low';
  const d = Math.max(0, distance);

  if (!currentTier) {
    return d <= 160 ? 'high' : d <= 330 ? 'medium' : 'low';
  }

  if (currentTier === 'high') {
    return d > 220 ? (d > 390 ? 'low' : 'medium') : 'high';
  }
  if (currentTier === 'medium') {
    return d < 140 ? 'high' : d > 390 ? 'low' : 'medium';
  }
  return d < 140 ? 'high' : d < 330 ? 'medium' : 'low';
}

/** Geometry resolution per tier; software rendering receives a smaller cap. */
export function getTerrainLodSegments(tier: TerrainLodTier, lowQuality = false): number {
  const fullQualitySegments = tier === 'high' ? 24 : tier === 'medium' ? 12 : 6;
  return lowQuality
    ? Math.max(4, Math.floor(fullQualitySegments / 2))
    : fullQualitySegments;
}
