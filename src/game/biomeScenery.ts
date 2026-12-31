import * as THREE from 'three';
import { getCoastalShorelineX } from './riverGeometry';
import type { TrackBiome } from './types';

export interface BiomeArtProfile {
  label: string;
  terrainTint: string;
  rockTint: string;
  foliage: readonly string[];
  accent: string;
  emissive: string;
  landmark: string;
  detailDensity: number;
}

export const BIOME_ART_PROFILES: Record<TrackBiome, BiomeArtProfile> = {
  coastal_day: {
    label: 'Costa diurna',
    terrainTint: '#fff8eb',
    rockTint: '#8b9998',
    foliage: ['#2f8b59', '#55a968', '#9acb72'],
    accent: '#ff9a45',
    emissive: '#ffe18a',
    landmark: 'buoys-and-reef',
    detailDensity: 1,
  },
  starry_night: {
    label: 'Noche estelar',
    terrainTint: '#e9f0ff',
    rockTint: '#66779d',
    foliage: ['#244b60', '#32627a', '#4a6e91'],
    accent: '#66d9ff',
    emissive: '#5b9dff',
    landmark: 'astral-monoliths',
    detailDensity: 0.88,
  },
  volcanic_dusk: {
    label: 'Volcánico',
    terrainTint: '#ffece3',
    rockTint: '#57434a',
    foliage: ['#473b3d', '#67464a', '#87534a'],
    accent: '#ff8b3d',
    emissive: '#ff4f1f',
    landmark: 'magma-fissures',
    detailDensity: 0.9,
  },
  alpine_snow: {
    label: 'Alpino',
    terrainTint: '#f3fbff',
    rockTint: '#829baa',
    foliage: ['#31596b', '#477286', '#6c94a4'],
    accent: '#8be4ff',
    emissive: '#bcefff',
    landmark: 'glacier-spires',
    detailDensity: 0.92,
  },
  tropical_dawn: {
    label: 'Selva tropical',
    terrainTint: '#f0ffe8',
    rockTint: '#63795a',
    foliage: ['#17633d', '#23834b', '#49a85e', '#91bf59'],
    accent: '#f4c95d',
    emissive: '#baf56b',
    landmark: 'broadleaf-canopy',
    detailDensity: 1,
  },
};

export function getBiomeArtProfile(biome: TrackBiome): BiomeArtProfile {
  return BIOME_ART_PROFILES[biome];
}

export interface BiomeSceneryBudget {
  signatureProps: number;
  secondaryProps: number;
  castsShadows: boolean;
}

export function getBiomeSceneryBudget(
  biome: TrackBiome,
  reducedQuality: boolean,
): BiomeSceneryBudget {
  const density = BIOME_ART_PROFILES[biome].detailDensity;
  const scale = reducedQuality ? 0.42 : 1;
  return {
    signatureProps: Math.max(4, Math.round(28 * density * scale)),
    secondaryProps: Math.max(3, Math.round(18 * density * scale)),
    castsShadows: !reducedQuality,
  };
}

export interface BiomeSceneryOptions {
  biome: TrackBiome;
  group: THREE.Group;
  maxTrackExtent: number;
  trackHalfWidth: number;
  isClearOfTrack: (x: number, z: number, minClearance: number) => boolean;
  terrainHeightAt: (x: number, z: number) => number;
  reducedQuality: boolean;
}

function pseudoRand(seed: number): number {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
  return value - Math.floor(value);
}

function makeScatterPoints(
  count: number,
  seed: number,
  maxTrackExtent: number,
  trackHalfWidth: number,
  isClearOfTrack: BiomeSceneryOptions['isClearOfTrack'],
): Array<{ x: number; z: number; scale: number; yaw: number }> {
  const entries: Array<{ x: number; z: number; scale: number; yaw: number }> = [];
  for (let index = 0; index < count * 5 && entries.length < count; index++) {
    const angle = (index + seed * 0.13) * 2.399963;
    const radius = maxTrackExtent + 20 + (index % 6) * 11;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (!isClearOfTrack(x, z, trackHalfWidth + 14)) continue;
    entries.push({
      x,
      z,
      scale: 0.78 + pseudoRand(seed + index * 19) * 0.58,
      yaw: pseudoRand(seed + index * 11) * Math.PI * 2,
    });
  }
  return entries;
}

function addColoredInstances(
  group: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  entries: Array<{
    position: THREE.Vector3;
    rotation?: THREE.Euler;
    scale: THREE.Vector3;
    color?: string;
  }>,
  castShadow: boolean,
  disposables: Array<{ dispose: () => void }>,
): void {
  if (entries.length === 0) {
    geometry.dispose();
    material.dispose();
    return;
  }
  const mesh = new THREE.InstancedMesh(geometry, material, entries.length);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  entries.forEach((entry, index) => {
    dummy.position.copy(entry.position);
    dummy.rotation.copy(entry.rotation ?? new THREE.Euler());
    dummy.scale.copy(entry.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
    if (entry.color) mesh.setColorAt(index, color.set(entry.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  group.add(mesh);
  disposables.push(geometry, material);
}

export function buildBiomeSignatureScenery(
  options: BiomeSceneryOptions,
): Array<{ dispose: () => void }> {
  const {
    biome,
    group,
    maxTrackExtent,
    trackHalfWidth,
    isClearOfTrack,
    terrainHeightAt,
    reducedQuality,
  } = options;
  const profile = BIOME_ART_PROFILES[biome];
  const budget = getBiomeSceneryBudget(biome, reducedQuality);
  const disposables: Array<{ dispose: () => void }> = [];
  const scatter = (count: number, seed: number) =>
    makeScatterPoints(count, seed, maxTrackExtent, trackHalfWidth, isClearOfTrack);

  if (biome === 'coastal_day') {
    // Navigation buoys sit beyond the shoreline; they are scenery only and
    // deliberately never enter the road's collision or surface registries.
    const entries: Array<{ position: THREE.Vector3; scale: THREE.Vector3; rotation: THREE.Euler; color: string }> = [];
    for (let index = 0; index < budget.signatureProps; index++) {
      const z = -175 + index * (350 / Math.max(1, budget.signatureProps - 1));
      const x = getCoastalShorelineX(z) + 12 + (index % 3) * 7;
      const dx = Math.max(trackHalfWidth + 38, 42);
      if (!isClearOfTrack(x, z, dx)) continue;
      entries.push({
        position: new THREE.Vector3(x, 1.15, z),
        scale: new THREE.Vector3(0.7, 1.5 + (index % 3) * 0.2, 0.7),
        rotation: new THREE.Euler(0, index * 0.7, 0),
        color: index % 2 === 0 ? '#f8f4e7' : '#ff8b45',
      });
    }
    const buoyGeo = new THREE.CylinderGeometry(0.48, 0.72, 1, 8);
    const buoyMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.48,
      metalness: 0.08,
      vertexColors: true,
    });
    addColoredInstances(group, buoyGeo, buoyMat, entries, false, disposables);

    const capEntries = entries.map((entry, index) => ({
      position: entry.position.clone().add(new THREE.Vector3(0, 1.08, 0)),
      scale: new THREE.Vector3(0.6, 0.4, 0.6),
      rotation: entry.rotation,
      color: index % 2 === 0 ? profile.accent : '#e8f8ff',
    }));
    const capGeo = new THREE.SphereGeometry(0.7, 8, 6);
    const capMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.28,
      metalness: 0.12,
      vertexColors: true,
      emissive: '#182b35',
      emissiveIntensity: 0.12,
    });
    addColoredInstances(group, capGeo, capMat, capEntries, false, disposables);
  } else if (biome === 'starry_night') {
    const points = scatter(budget.signatureProps, 503);
    const entries = points.map((point, index) => ({
      position: new THREE.Vector3(
        point.x,
        terrainHeightAt(point.x, point.z) + 3.4 * point.scale,
        point.z,
      ),
      rotation: new THREE.Euler(0.04 * (index % 3), point.yaw, 0.06 * (index % 2)),
      scale: new THREE.Vector3(1.2 * point.scale, (4.5 + (index % 4) * 1.2) * point.scale, 1.2 * point.scale),
      color: profile.foliage[index % profile.foliage.length],
    }));
    const monolithGeo = new THREE.DodecahedronGeometry(1, 0);
    const monolithMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0.34,
      metalness: 0.26,
      clearcoat: 0.72,
      vertexColors: true,
      emissive: profile.emissive,
      emissiveIntensity: 0.24,
    });
    addColoredInstances(group, monolithGeo, monolithMat, entries, budget.castsShadows, disposables);

    const haloEntries = points.filter((_, index) => index % 2 === 0).map((point, index) => ({
      position: new THREE.Vector3(point.x, terrainHeightAt(point.x, point.z) + 5.5 * point.scale, point.z),
      rotation: new THREE.Euler(Math.PI / 2, point.yaw, 0.35),
      scale: new THREE.Vector3(1.35 * point.scale, 1.35 * point.scale, 1),
      color: index % 2 === 0 ? profile.accent : '#c5a4ff',
    }));
    const haloGeo = new THREE.TorusGeometry(1, 0.07, 6, 16);
    const haloMat = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true });
    addColoredInstances(group, haloGeo, haloMat, haloEntries, false, disposables);
  } else if (biome === 'volcanic_dusk') {
    const points = scatter(budget.signatureProps, 809);
    const rockEntries = points.map((point, index) => ({
      position: new THREE.Vector3(point.x, terrainHeightAt(point.x, point.z) + 1.2 * point.scale, point.z),
      rotation: new THREE.Euler(point.yaw * 0.16, point.yaw, point.yaw * 0.12),
      scale: new THREE.Vector3(
        (1.7 + (index % 4) * 0.55) * point.scale,
        (1.2 + (index % 5) * 0.7) * point.scale,
        (1.5 + (index % 3) * 0.55) * point.scale,
      ),
      color: profile.foliage[index % profile.foliage.length],
    }));
    const rockGeo = new THREE.IcosahedronGeometry(1, 1);
    const rockMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.94,
      metalness: 0.08,
      vertexColors: true,
    });
    addColoredInstances(group, rockGeo, rockMat, rockEntries, budget.castsShadows, disposables);

    // Short glowing fissures read as hot ground detail from the racing camera.
    const fissureEntries = points.slice(0, budget.secondaryProps).map((point, index) => ({
      position: new THREE.Vector3(
        point.x,
        terrainHeightAt(point.x, point.z) + 0.14,
        point.z,
      ),
      rotation: new THREE.Euler(0, point.yaw, 0),
      scale: new THREE.Vector3(1.1 + (index % 4) * 0.62, 1, 0.16 + (index % 2) * 0.08),
      color: index % 3 === 0 ? '#ffba55' : profile.accent,
    }));
    const fissureGeo = new THREE.BoxGeometry(1, 0.09, 0.2);
    const fissureMat = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true });
    addColoredInstances(group, fissureGeo, fissureMat, fissureEntries, false, disposables);
  } else if (biome === 'alpine_snow') {
    const points = scatter(budget.signatureProps, 907);
    const iceEntries = points.map((point, index) => ({
      position: new THREE.Vector3(point.x, terrainHeightAt(point.x, point.z) + 2.8 * point.scale, point.z),
      rotation: new THREE.Euler(0.08 * (index % 3), point.yaw, 0.06 * (index % 2)),
      scale: new THREE.Vector3(
        1.0 * point.scale,
        (3.8 + (index % 5) * 1.2) * point.scale,
        0.9 * point.scale,
      ),
      color: index % 3 === 0 ? '#d9f6ff' : profile.accent,
    }));
    const iceGeo = new THREE.OctahedronGeometry(1, 0);
    const iceMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0.12,
      metalness: 0.16,
      clearcoat: 1,
      transparent: true,
      opacity: 0.78,
      vertexColors: true,
      emissive: '#2b91c2',
      emissiveIntensity: 0.1,
    });
    addColoredInstances(group, iceGeo, iceMat, iceEntries, budget.castsShadows, disposables);

    const driftEntries = points.slice(0, budget.secondaryProps).map((point, index) => ({
      position: new THREE.Vector3(point.x, terrainHeightAt(point.x, point.z) + 0.65, point.z),
      rotation: new THREE.Euler(0, point.yaw, 0),
      scale: new THREE.Vector3(3.2 * point.scale, 0.75 * point.scale, 2.4 * point.scale),
      color: index % 2 === 0 ? '#f4fbff' : '#d6eaf4',
    }));
    const driftGeo = new THREE.SphereGeometry(1, 9, 6);
    const driftMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.98,
      vertexColors: true,
    });
    addColoredInstances(group, driftGeo, driftMat, driftEntries, false, disposables);
  } else {
    const points = scatter(budget.signatureProps, 1009);
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.bezierCurveTo(-0.65, 0.45, -0.85, 1.35, 0, 2.1);
    leafShape.bezierCurveTo(0.85, 1.35, 0.65, 0.45, 0, 0);
    const leafGeo = new THREE.ShapeGeometry(leafShape, 10);
    const leafMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.82,
      side: THREE.DoubleSide,
      vertexColors: true,
    });
    const leafEntries: Array<{
      position: THREE.Vector3;
      rotation: THREE.Euler;
      scale: THREE.Vector3;
      color?: string;
    }> = [];
    points.forEach((point, index) => {
      const groundY = terrainHeightAt(point.x, point.z);
      for (let leafIndex = 0; leafIndex < 3; leafIndex++) {
        const angle = (leafIndex / 3) * Math.PI * 2 + point.yaw;
        leafEntries.push({
          position: new THREE.Vector3(
            point.x + Math.cos(angle) * 1.3,
            groundY + 0.6 + leafIndex * 0.22,
            point.z + Math.sin(angle) * 1.3,
          ),
          rotation: new THREE.Euler(
            -0.32 + (leafIndex % 2) * 0.3,
            -angle + Math.PI * 0.5,
            (leafIndex - 1) * 0.18,
          ),
          scale: new THREE.Vector3(0.75 * point.scale, 0.82 * point.scale, 1),
          color: profile.foliage[(index + leafIndex) % profile.foliage.length],
        });
      }
    });
    addColoredInstances(group, leafGeo, leafMat, leafEntries, budget.castsShadows, disposables);

    const flowerPoints = points.slice(0, budget.secondaryProps);
    const flowerEntries = flowerPoints.map((point, index) => ({
      position: new THREE.Vector3(point.x, terrainHeightAt(point.x, point.z) + 0.85, point.z),
      rotation: new THREE.Euler(0, point.yaw, 0),
      scale: new THREE.Vector3(0.32 * point.scale, 0.75 * point.scale, 0.32 * point.scale),
      color: index % 2 === 0 ? profile.accent : '#f27f91',
    }));
    const flowerGeo = new THREE.ConeGeometry(1, 1.8, 6);
    const flowerMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.58,
      vertexColors: true,
    });
    addColoredInstances(group, flowerGeo, flowerMat, flowerEntries, false, disposables);
  }

  return disposables;
}
