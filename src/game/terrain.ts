/**
 * Deterministic procedural height field for decorative perimeter terrain.
 *
 * The playable road remains a separate mesh. This module only raises the
 * surrounding landscape and keeps a safe, flat corridor around each track.
 */
import * as THREE from 'three';
import { fbm, valueNoise } from './textureNoise';
import type { TerrainLandscapeStyle } from './types';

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
  return d < 140 ? 'high' : d < 350 ? 'medium' : 'low';
}

/** Geometry resolution per tier; software rendering receives a smaller cap. */
export function getTerrainLodSegments(tier: TerrainLodTier, lowQuality = false): number {
  const fullQualitySegments = tier === 'high' ? 24 : tier === 'medium' ? 12 : 6;
  return lowQuality
    ? Math.max(4, Math.floor(fullQualitySegments / 2))
    : fullQualitySegments;
}


export interface TerrainRoadSample {
  x: number;
  y: number;
  z: number;
}

export interface TrackAwareTerrainOptions {
  isNight: boolean;
  landscapeStyle: TerrainLandscapeStyle;
  trackSamples: readonly TerrainRoadSample[];
  trackHalfWidth: number;
  mapSize?: number;
}

interface TerrainLandscapeProfile {
  seed: number;
  baseHeight: number;
  broadAmplitude: number;
  middleAmplitude: number;
  detailAmplitude: number;
  ridgeAmplitude: number;
  trackClearance: number;
  trackBlendDistance: number;
  maxTrackGroundHeight: number;
  isCoastal: boolean;
  shoreStart: number;
  shoreEnd: number;
  cliffAmplitude: number;
  craterDepth: number;
}

const LANDSCAPE_PROFILES: Record<TerrainLandscapeStyle, TerrainLandscapeProfile> = {
  'coastal-river-valley': {
    seed: 211, baseHeight: 0.8, broadAmplitude: 3.2, middleAmplitude: 1.4,
    detailAmplitude: 0.45, ridgeAmplitude: 0.55, trackClearance: 2.7,
    trackBlendDistance: 48, maxTrackGroundHeight: 13, isCoastal: true,
    shoreStart: 84, shoreEnd: 105, cliffAmplitude: 0, craterDepth: 0,
  },
  'coastal-cliffs': {
    seed: 307, baseHeight: 1.2, broadAmplitude: 6.4, middleAmplitude: 3.1,
    detailAmplitude: 0.65, ridgeAmplitude: 2.8, trackClearance: 4.1,
    trackBlendDistance: 58, maxTrackGroundHeight: 16, isCoastal: true,
    shoreStart: 88, shoreEnd: 106, cliffAmplitude: 4.8, craterDepth: 0,
  },
  'green-meadow': {
    seed: 401, baseHeight: 1.15, broadAmplitude: 3.9, middleAmplitude: 1.65,
    detailAmplitude: 0.55, ridgeAmplitude: 0.7, trackClearance: 1.9,
    trackBlendDistance: 44, maxTrackGroundHeight: 11, isCoastal: true,
    shoreStart: 84, shoreEnd: 105, cliffAmplitude: 0, craterDepth: 0,
  },
  'starry-highlands': {
    seed: 503, baseHeight: 2.1, broadAmplitude: 7.4, middleAmplitude: 4.0,
    detailAmplitude: 0.7, ridgeAmplitude: 4.1, trackClearance: 3.8,
    trackBlendDistance: 62, maxTrackGroundHeight: 18, isCoastal: false,
    shoreStart: 0, shoreEnd: 0, cliffAmplitude: 0, craterDepth: 0,
  },
  'crater-ridges': {
    seed: 601, baseHeight: 1.1, broadAmplitude: 5.4, middleAmplitude: 4.4,
    detailAmplitude: 0.7, ridgeAmplitude: 4.7, trackClearance: 4.2,
    trackBlendDistance: 58, maxTrackGroundHeight: 18, isCoastal: false,
    shoreStart: 0, shoreEnd: 0, cliffAmplitude: 0, craterDepth: 3.5,
  },
  'misty-highlands': {
    seed: 701, baseHeight: 2.4, broadAmplitude: 8.2, middleAmplitude: 4.2,
    detailAmplitude: 0.65, ridgeAmplitude: 5.0, trackClearance: 4.0,
    trackBlendDistance: 66, maxTrackGroundHeight: 20, isCoastal: false,
    shoreStart: 0, shoreEnd: 0, cliffAmplitude: 0, craterDepth: 0,
  },
};

function sampleBaseLandscapeNoise(
  x: number,
  z: number,
  profile: TerrainLandscapeProfile,
  mapSize: number,
): number {
  const u = x / mapSize + 0.5;
  const v = z / mapSize + 0.5;
  const warpX = (valueNoise(u, v, 5, profile.seed + 1) - 0.5) * 0.08;
  const warpZ = (valueNoise(u, v, 5, profile.seed + 2) - 0.5) * 0.08;
  const px = u + warpX;
  const pz = v + warpZ;

  const broad = fbm(px, pz, { period: 3, octaves: 4, seed: profile.seed });
  const middle = fbm(px, pz, { period: 9, octaves: 3, seed: profile.seed + 17 });
  const detail = fbm(px, pz, { period: 25, octaves: 2, seed: profile.seed + 37 });
  const ridgeNoise = fbm(px, pz, { period: 4, octaves: 3, seed: profile.seed + 59 });
  const ridge = 1 - Math.abs(ridgeNoise * 2 - 1);

  let height =
    profile.baseHeight +
    (broad - 0.5) * profile.broadAmplitude +
    (middle - 0.5) * profile.middleAmplitude +
    (detail - 0.5) * profile.detailAmplitude +
    (ridge - 0.35) * profile.ridgeAmplitude;

  if (profile.cliffAmplitude > 0) {
    const cliffBand = Math.exp(-Math.pow((x - (profile.shoreStart - 13)) / 17, 2));
    const cliffNoise = 0.55 + middle * 0.9 + ridge * 0.45;
    height += cliffBand * profile.cliffAmplitude * cliffNoise;
  }

  if (profile.craterDepth > 0) {
    const craterA = Math.hypot(x + 62, z - 12);
    const craterB = Math.hypot(x - 48, z + 58);
    const bowlA = 1 - smoothstep01((craterA - 8) / 38);
    const bowlB = 1 - smoothstep01((craterB - 10) / 31);
    const rimA = Math.exp(-Math.pow((craterA - 27) / 5.5, 2));
    const rimB = Math.exp(-Math.pow((craterB - 24) / 5, 2));
    height -= Math.max(bowlA, bowlB) * profile.craterDepth;
    height += Math.max(rimA, rimB) * profile.craterDepth * 0.8;
  }

  return Math.max(0.25, height);
}

/**
 * Creates a distinct landscape for each circuit and blends its height field
 * toward the road elevation nearby. The result supports the track visually
 * while preserving a configurable clearance beneath the racing surface.
 */
export function sampleTrackAwareTerrainHeight(
  x: number,
  z: number,
  options: TrackAwareTerrainOptions,
): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;

  const profile = LANDSCAPE_PROFILES[options.landscapeStyle];
  const mapSize = Math.max(1, options.mapSize ?? DEFAULT_MAP_SIZE);
  let height = sampleBaseLandscapeNoise(x, z, profile, mapSize);

  if (options.trackSamples.length > 0) {
    let nearestDistanceSq = Infinity;
    let nearestRoadY = 0;
    const stride = Math.max(1, Math.ceil(options.trackSamples.length / 180));

    for (let i = 0; i < options.trackSamples.length; i += stride) {
      const sample = options.trackSamples[i];
      const dx = x - sample.x;
      const dz = z - sample.z;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq < nearestDistanceSq) {
        nearestDistanceSq = distanceSq;
        nearestRoadY = sample.y;
      }
    }

    const distanceToRoad = Math.sqrt(nearestDistanceSq);
    const blend = 1 - smoothstep01(
      (distanceToRoad - (options.trackHalfWidth + 2)) / profile.trackBlendDistance,
    );
    const supportHeight = Math.min(
      profile.maxTrackGroundHeight,
      Math.max(0.25, nearestRoadY - profile.trackClearance),
    );
    height = THREE.MathUtils.lerp(height, supportHeight, blend);
  }

  if (profile.isCoastal && !options.isNight) {
    const shoreMask = 1 - smoothstep01((x - profile.shoreStart) / (profile.shoreEnd - profile.shoreStart));
    height *= shoreMask;
  }

  return Math.max(0, height);
}

export interface TerrainSurfaceBlend {
  rock: number;
  dampBank: number;
}

/** Material masks for rocky inclines and damp soil beside the river. */
export function getTerrainSurfaceBlend(
  slope: number,
  distanceToRiver = Infinity,
  hasRiver = false,
): TerrainSurfaceBlend {
  const rock = smoothstep01((Math.max(0, slope) - 0.22) / (0.72 - 0.22));
  const dampBank = hasRiver
    ? smoothstep01((distanceToRiver - 9) / 9) *
      (1 - smoothstep01((distanceToRiver - 31) / 25))
    : 0;
  return { rock: clamp01(rock), dampBank: clamp01(dampBank) };
}
