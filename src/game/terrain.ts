/**
 * Deterministic procedural height field for decorative perimeter terrain.
 *
 * The playable road remains a separate mesh. This module only raises the
 * surrounding landscape and keeps a safe, flat corridor around each track.
 */
import * as THREE from 'three';
import { fbm, valueNoise } from './textureNoise';
import { getCoastalSeaFade, getCoastalShorelineX } from './riverGeometry';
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
  if (!options.isNight && getCoastalSeaFade(x, z) >= 0.999) return 0;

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
  // Denser foreground topology reduces the broad triangular facets visible
  // around the road while retaining two cheaper variants for distant sectors.
  const fullQualitySegments = tier === 'high' ? 32 : tier === 'medium' ? 16 : 8;
  return lowQuality
    ? Math.max(4, Math.floor(fullQualitySegments / 2))
    : fullQualitySegments;
}


export interface TerrainRoadSample {
  x: number;
  y: number;
  z: number;
  ry?: number;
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
  isCoastal: boolean;
  cliffAmplitude: number;
  craterDepth: number;
}

const LANDSCAPE_PROFILES: Record<TerrainLandscapeStyle, TerrainLandscapeProfile> = {
  'coastal-river-valley': {
    seed: 211, baseHeight: 1.0, broadAmplitude: 4.8, middleAmplitude: 2.25,
    detailAmplitude: 0.6, ridgeAmplitude: 1.05, trackClearance: 0.8,
    trackBlendDistance: 22, isCoastal: true,
    cliffAmplitude: 0, craterDepth: 0,
  },
  'coastal-cliffs': {
    seed: 307, baseHeight: 1.2, broadAmplitude: 6.4, middleAmplitude: 3.1,
    detailAmplitude: 0.65, ridgeAmplitude: 2.8, trackClearance: 0.9,
    trackBlendDistance: 22, isCoastal: true,
    cliffAmplitude: 4.8, craterDepth: 0,
  },
  'green-meadow': {
    seed: 401, baseHeight: 1.15, broadAmplitude: 3.9, middleAmplitude: 1.65,
    detailAmplitude: 0.55, ridgeAmplitude: 0.7, trackClearance: 0.7,
    trackBlendDistance: 18, isCoastal: true,
    cliffAmplitude: 0, craterDepth: 0,
  },
  'starry-highlands': {
    seed: 503, baseHeight: 2.1, broadAmplitude: 7.4, middleAmplitude: 4.0,
    detailAmplitude: 0.7, ridgeAmplitude: 4.1, trackClearance: 0.9,
    trackBlendDistance: 22, isCoastal: false,
    cliffAmplitude: 0, craterDepth: 0,
  },
  'crater-ridges': {
    seed: 601, baseHeight: 1.1, broadAmplitude: 5.4, middleAmplitude: 4.4,
    detailAmplitude: 0.7, ridgeAmplitude: 4.7, trackClearance: 0.9,
    trackBlendDistance: 20, isCoastal: false,
    cliffAmplitude: 0, craterDepth: 3.5,
  },
  'misty-highlands': {
    seed: 701, baseHeight: 2.4, broadAmplitude: 8.2, middleAmplitude: 4.2,
    detailAmplitude: 0.65, ridgeAmplitude: 5.0, trackClearance: 0.9,
    trackBlendDistance: 22, isCoastal: false,
    cliffAmplitude: 0, craterDepth: 0,
  },
  'volcanic-caldera': {
    seed: 809, baseHeight: 2.6, broadAmplitude: 9.2, middleAmplitude: 6.5,
    detailAmplitude: 0.8, ridgeAmplitude: 7.2, trackClearance: 1.0,
    trackBlendDistance: 24, isCoastal: false,
    cliffAmplitude: 0, craterDepth: 7.2,
  },
  'alpine-snowfields': {
    seed: 907, baseHeight: 8.5, broadAmplitude: 13.5, middleAmplitude: 7.2,
    detailAmplitude: 0.55, ridgeAmplitude: 8.4, trackClearance: 1.0,
    trackBlendDistance: 26, isCoastal: false,
    cliffAmplitude: 0, craterDepth: 0,
  },
  'tropical-jungle': {
    seed: 1009, baseHeight: 1.5, broadAmplitude: 5.8, middleAmplitude: 2.7,
    detailAmplitude: 0.8, ridgeAmplitude: 1.4, trackClearance: 0.85,
    trackBlendDistance: 23, isCoastal: false,
    cliffAmplitude: 1.2, craterDepth: 0,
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
    const cliffBand = Math.exp(-Math.pow((x - (getCoastalShorelineX(z) - 13)) / 17, 2));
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

const TERRAIN_TRACK_DECK_THICKNESS = 0.68;
const TERRAIN_TRACK_SHOULDER_MARGIN = 2.25;

/**
 * Cuts only terrain that would intrude into the underside of a road deck.
 * Elevated bridges keep the natural ground below them; ground-level track
 * receives a small safety gap and a smooth transition into the landscape.
 */
export function constrainTerrainBelowTrack(
  baseHeight: number,
  distanceToTrackCenter: number,
  roadCenterY: number,
  roadRightY: number,
  trackHalfWidth: number,
  clearance = 0.8,
  blendDistance = 18,
): number {
  const protectedEdge = Math.max(0, trackHalfWidth) + TERRAIN_TRACK_SHOULDER_MARGIN;
  const distanceOutsideEdge = Math.max(0, distanceToTrackCenter - protectedEdge);
  const influence = 1 - smoothstep01(distanceOutsideEdge / Math.max(1, blendDistance));
  if (influence <= 0) return baseHeight;

  // Track banking changes the height of the outer deck edges. Use the lower
  // edge so the terrain cannot cut through a banked road or its underside.
  const lowestRoadEdge = roadCenterY - Math.abs(roadRightY) * Math.max(0, trackHalfWidth);
  const deckBottom = lowestRoadEdge - TERRAIN_TRACK_DECK_THICKNESS;
  const safeGroundHeight = deckBottom - Math.max(0, clearance);
  const cutHeight = Math.min(baseHeight, safeGroundHeight);

  return THREE.MathUtils.lerp(baseHeight, cutHeight, influence);
}

/**
 * Generates a distinct landscape for each circuit. Nearby road segments act
 * as a one-sided clearance constraint: the terrain may be cut down, but it is
 * never lifted toward a bridge or allowed to rise through the deck.
 */
export function sampleTrackAwareTerrainHeight(
  x: number,
  z: number,
  options: TrackAwareTerrainOptions,
): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;

  const profile = LANDSCAPE_PROFILES[options.landscapeStyle];
  const mapSize = Math.max(1, options.mapSize ?? DEFAULT_MAP_SIZE);
  const baseHeight = sampleBaseLandscapeNoise(x, z, profile, mapSize);
  let height = baseHeight;

  const samples = options.trackSamples;
  if (samples.length > 0) {
    // Search short line segments, not isolated points. This avoids gaps
    // between the sampled road centreline and the terrain clearance envelope.
    const stride = Math.max(1, Math.ceil(samples.length / 180));
    const maxInfluenceDistance = options.trackHalfWidth + TERRAIN_TRACK_SHOULDER_MARGIN + profile.trackBlendDistance;
    const maxInfluenceDistanceSq = maxInfluenceDistance * maxInfluenceDistance;

    for (let i = 0; i < samples.length; i += stride) {
      const a = samples[i];
      const b = samples[(i + stride) % samples.length];
      const segmentX = b.x - a.x;
      const segmentZ = b.z - a.z;
      const segmentLengthSq = segmentX * segmentX + segmentZ * segmentZ;
      const t = segmentLengthSq > 1e-8
        ? clamp01(((x - a.x) * segmentX + (z - a.z) * segmentZ) / segmentLengthSq)
        : 0;
      const closestX = a.x + segmentX * t;
      const closestZ = a.z + segmentZ * t;
      const dx = x - closestX;
      const dz = z - closestZ;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq > maxInfluenceDistanceSq) continue;

      const roadY = THREE.MathUtils.lerp(a.y, b.y, t);
      const roadRightY = THREE.MathUtils.lerp(a.ry ?? 0, b.ry ?? 0, t);
      height = constrainTerrainBelowTrack(
        height,
        Math.sqrt(distanceSq),
        roadY,
        roadRightY,
        options.trackHalfWidth,
        profile.trackClearance,
        profile.trackBlendDistance,
      );
    }
  }

  if (profile.isCoastal && !options.isNight) {
    // The land falls to sea level along a curved coast shared with the water mesh.
    height *= 1 - getCoastalSeaFade(x, z);
  }

  return height;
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
