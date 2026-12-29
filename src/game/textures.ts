/**
 * Procedural PBR texture pipeline (Phase 0 + Phase 1 baseline).
 *
 * - Generates tileable albedo / normal / roughness maps at runtime with
 *   seamless procedural noise, so the game ships zero binary assets.
 * - Automatically overrides any channel with a real asset dropped into
 *   `src/assets/textures/<biome>/<kind>_{albedo,normal,roughness}.{webp,png,jpg}`.
 * - Caches everything per quality tier; call `disposeTextureCache()` on teardown.
 */
import * as THREE from 'three';
import type { TrackBiome } from './types';
import {
  buildHeightField,
  clamp01,
  fbm,
  hash2,
  heightFieldToGray,
  heightFieldToNormal,
  valueNoise,
  worley,
} from './textureNoise';

export type SurfaceKind = 'track' | 'terrain' | 'water' | 'sand' | 'island' | 'rock';

export interface PbrTextureOptions {
  anisotropy?: number;
  /** Lower resolutions for software GL / low-power devices. */
  lowQuality?: boolean;
}

export interface PbrTextureSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  /** Optional ambient-occlusion texture; requires a matching uv2 attribute. */
  aoMap?: THREE.Texture;
  normalScale: number;
  repeat: [number, number];
}

export interface KartMaps {
  carbon: PbrTextureSet;
  tireTread: {
    map: THREE.Texture;
    normalMap: THREE.Texture;
    roughnessMap: THREE.Texture;
    normalScale: number;
  };
  paintFlakeMap: THREE.Texture;
  paintFlakeNormal: THREE.Texture;
  paintRoughnessMap: THREE.Texture;
  suitFabric: {
    normalMap: THREE.Texture;
    roughnessMap: THREE.Texture;
    normalScale: number;
  };
}

// ---------------------------------------------------------------------------
// Asset override registry (Phase 0)
// ---------------------------------------------------------------------------

const assetUrls = import.meta.glob('../assets/textures/**/*.{webp,png,jpg,jpeg}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

type TextureChannel = 'albedo' | 'normal' | 'roughness' | 'ao';

function findOverrideUrl(
  biome: TrackBiome,
  kind: SurfaceKind,
  channel: TextureChannel,
): string | null {
  const wantedStem = `${kind}_${channel}`;
  const biomeSegment = `/textures/${biome}/`;
  for (const [path, url] of Object.entries(assetUrls)) {
    if (!path.includes(biomeSegment)) continue;
    const file = path.split('/').pop() ?? '';
    const stem = file.replace(/\.(webp|png|jpe?g)$/i, '');
    if (stem === wantedStem) return url;
  }
  return null;
}

function loadOverride(url: string, isColor: boolean, anisotropy: number): THREE.Texture {
  const tex = new THREE.TextureLoader().load(url);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

// ---------------------------------------------------------------------------
// Low-level texture helpers
// ---------------------------------------------------------------------------

function makeDataTexture(
  pixels: Uint8Array,
  width: number,
  height: number,
  isColor: boolean,
  anisotropy: number,
  repeat: [number, number],
): THREE.DataTexture {
  const tex = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvasTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeat: [number, number],
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function applyRepeat(tex: THREE.Texture, repeat: [number, number]): void {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
}
  
function makePixelCanvasTexture(
  pixels: Uint8Array,
  width: number,
  height: number,
  isColor: boolean,
  anisotropy: number,
  repeat: [number, number],
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create kart texture canvas');
  const image = ctx.createImageData(width, height);
  image.data.set(pixels);
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat[0], repeat[1]);
  texture.anisotropy = anisotropy;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

// Poly Haven CC0 tire compound detail is an optional enhancement. The generated
// CanvasTextures above are immediately usable; successful downloads replace
// only their image, while a failed request leaves the local PBR fallback intact.
function loadOptionalPolyHavenMap(target: THREE.Texture, url: string): void {
  const loader = new THREE.TextureLoader();
  loader.load(
    url,
    (loaded) => {
      target.image = loaded.image;
      target.needsUpdate = true;
      loaded.dispose();
    },
    undefined,
    (error: unknown) => {
      console.warn('[TurboDash] Poly Haven texture unavailable; using procedural fallback.', error);
    },
  );
}


type RGB = [number, number, number];

function hexRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp01(t);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function writeRgb(data: Uint8Array | Uint8ClampedArray, offset: number, col: RGB): void {
  data[offset] = Math.round(clamp01(col[0] / 255) * 255);
  data[offset + 1] = Math.round(clamp01(col[1] / 255) * 255);
  data[offset + 2] = Math.round(clamp01(col[2] / 255) * 255);
  data[offset + 3] = 255;
}

// ---------------------------------------------------------------------------
// Caches
// ---------------------------------------------------------------------------

const surfaceCache = new Map<string, PbrTextureSet>();
const environmentCache = new Map<TrackBiome, THREE.Texture>();
const kartCache = new Map<string, KartMaps>();

export function disposeTextureCache(): void {
  surfaceCache.forEach((set) => {
    set.map.dispose();
    set.normalMap.dispose();
    set.roughnessMap.dispose();
    set.aoMap?.dispose();
  });
  surfaceCache.clear();
  environmentCache.forEach((tex) => tex.dispose());
  environmentCache.clear();
  kartCache.forEach((maps) => {
    maps.carbon.map.dispose();
    maps.carbon.normalMap.dispose();
    maps.carbon.roughnessMap.dispose();
    maps.tireTread.normalMap.dispose();
    maps.tireTread.roughnessMap.dispose();
    maps.paintFlakeNormal.dispose();
    maps.paintRoughnessMap.dispose();
    maps.suitFabric.normalMap.dispose();
    maps.suitFabric.roughnessMap.dispose();
  });
  kartCache.clear();
}

/** Number of cached texture sets; useful for diagnostics and tests. */
export function getTextureCacheStats(): { surfaces: number; environments: number; kart: number } {
  return { surfaces: surfaceCache.size, environments: environmentCache.size, kart: kartCache.size };
}

// ---------------------------------------------------------------------------
// Surface palettes / settings
// ---------------------------------------------------------------------------

interface SurfaceSpec {
  base: string;
  light: string;
  dark: string;
  accent?: string;
  /** Probability threshold for accent specks (higher = denser). */
  speckle?: number;
  seed: number;
  normalStrength: number;
  normalScale: number;
  roughness: [number, number];
  repeat: [number, number];
}

function getSurfaceSpec(kind: SurfaceKind, biome: TrackBiome): SurfaceSpec {
  const night = biome === 'starry_night';
  const volcanic = biome === 'volcanic_dusk';
  const snow = biome === 'alpine_snow';
  const tropical = biome === 'tropical_dawn';

  switch (kind) {
    case 'terrain':
      if (snow) return {
        base: '#b8cbd8', light: '#edf6fc', dark: '#647f91', accent: '#ffffff',
        speckle: 0.986, seed: 121, normalStrength: 8, normalScale: 1,
        roughness: [0.78, 0.98], repeat: [22, 22],
      };
      if (volcanic) return {
        base: '#493b3d', light: '#8a5145', dark: '#241f28', accent: '#fb923c',
        speckle: 0.986, seed: 131, normalStrength: 13, normalScale: 1,
        roughness: [0.88, 1.0], repeat: [22, 22],
      };
      if (tropical) return {
        base: '#236c43', light: '#65a34a', dark: '#12462f', accent: '#fbbf24',
        speckle: 0.982, seed: 137, normalStrength: 9, normalScale: 1,
        roughness: [0.84, 1.0], repeat: [22, 22],
      };
      return night
        ? {
            base: '#0f1b38', light: '#1e3a6e', dark: '#0a1226', accent: '#38bdf8',
            speckle: 0.972, seed: 41, normalStrength: 11, normalScale: 1,
            roughness: [0.86, 1.0], repeat: [22, 22],
          }
        : {
            base: '#4cb952', light: '#84cc16', dark: '#1e8a3c', accent: '#fde68a',
            speckle: 0.985, seed: 17, normalStrength: 10, normalScale: 1,
            roughness: [0.86, 1.0], repeat: [22, 22],
          };
    case 'water':
      if (snow) return {
        base: '#477c9c', light: '#c7e5f7', dark: '#1e4968',
        seed: 149, normalStrength: 10, normalScale: 0.9,
        roughness: [0.12, 0.28], repeat: [16, 16],
      };
      if (volcanic) return {
        base: '#4c3441', light: '#c05c38', dark: '#241b2b',
        seed: 151, normalStrength: 11, normalScale: 0.9,
        roughness: [0.18, 0.36], repeat: [16, 16],
      };
      if (tropical) return {
        base: '#087f8c', light: '#5eead4', dark: '#07566b',
        seed: 157, normalStrength: 9, normalScale: 0.85,
        roughness: [0.14, 0.3], repeat: [16, 16],
      };
      return night
        ? {
            base: '#08264c', light: '#1d4f8c', dark: '#04162e',
            seed: 73, normalStrength: 9, normalScale: 0.85,
            roughness: [0.2, 0.34], repeat: [16, 16],
          }
        : {
            base: '#0284c7', light: '#7dd3fc', dark: '#0b5f9e',
            seed: 53, normalStrength: 9, normalScale: 0.85,
            roughness: [0.16, 0.3], repeat: [16, 16],
          };
    case 'sand':
      return {
        base: volcanic ? '#8c5b45' : snow ? '#dbe7ed' : tropical ? '#e7c27a' : '#fde68a',
        light: volcanic ? '#c18a62' : snow ? '#ffffff' : tropical ? '#f7df9c' : '#fef3c7',
        dark: volcanic ? '#563e3a' : snow ? '#8ca5b3' : tropical ? '#b58d54' : '#e9c77a',
        seed: 61, normalStrength: 6, normalScale: 0.8,
        roughness: [0.9, 1.0], repeat: [2, 40],
      };
    case 'island':
      return {
        base: snow ? '#e2edf3' : volcanic ? '#3b353a' : tropical ? '#19734a' : '#16a34a',
        light: snow ? '#ffffff' : volcanic ? '#7c5145' : tropical ? '#4d9b48' : '#22c55e',
        dark: snow ? '#91a9b5' : volcanic ? '#211f29' : tropical ? '#0f5132' : '#0f7a37',
        seed: 83, normalStrength: 9, normalScale: 0.9,
        roughness: [0.86, 1.0], repeat: [3, 3],
      };
    case 'rock':
      if (snow) return {
        base: '#657d8c', light: '#c9d9e2', dark: '#344b5b', accent: '#ffffff',
        speckle: 0.994, seed: 163, normalStrength: 15, normalScale: 1.1,
        roughness: [0.82, 0.99], repeat: [8, 8],
      };
      if (volcanic) return {
        base: '#514045', light: '#a45f48', dark: '#241f27', accent: '#fb923c',
        speckle: 0.994, seed: 167, normalStrength: 17, normalScale: 1.1,
        roughness: [0.88, 1.0], repeat: [8, 8],
      };
      if (tropical) return {
        base: '#526b4c', light: '#9aa66b', dark: '#293e35', accent: '#65a30d',
        speckle: 0.994, seed: 173, normalStrength: 14, normalScale: 1.1,
        roughness: [0.84, 1.0], repeat: [8, 8],
      };
      return night
        ? {
            base: '#34415d', light: '#8290a8', dark: '#1a2439', accent: '#60a5fa',
            speckle: 0.994, seed: 97, normalStrength: 15, normalScale: 1.1,
            roughness: [0.82, 0.99], repeat: [8, 8],
          }
        : {
            base: '#6b716c', light: '#a2a08f', dark: '#414d4d', accent: '#d6c4a0',
            speckle: 0.994, seed: 107, normalStrength: 15, normalScale: 1.1,
            roughness: [0.84, 1.0], repeat: [8, 8],
          };
    case 'track':
    default:
      if (volcanic) return {
        base: '#612d35', light: '#c45a35', dark: '#2c202c', accent: '#fb923c',
        seed: 181, normalStrength: 15, normalScale: 0.95,
        roughness: [0.72, 0.94], repeat: [1, 1],
      };
      if (snow) return {
        base: '#82bcd5', light: '#e8f8ff', dark: '#376982', accent: '#ffffff',
        seed: 191, normalStrength: 10, normalScale: 0.82,
        roughness: [0.62, 0.9], repeat: [1, 1],
      };
      if (tropical) return {
        base: '#087c68', light: '#34d399', dark: '#064e49', accent: '#bef264',
        seed: 197, normalStrength: 11, normalScale: 0.86,
        roughness: [0.7, 0.94], repeat: [1, 1],
      };
      return night
        ? {
            base: '#16356c', light: '#38bdf8', dark: '#0b173b', accent: '#bae6fd',
            seed: 29, normalStrength: 12, normalScale: 0.9,
            roughness: [0.74, 0.96], repeat: [1, 1],
          }
        : {
            base: '#dc4405', light: '#ff781f', dark: '#9a3412', accent: '#ffb36b',
            seed: 23, normalStrength: 12, normalScale: 0.9,
            roughness: [0.8, 1.0], repeat: [1, 1],
          };
  }
}

// ---------------------------------------------------------------------------
// Track maps (preserve the U-across-width, V-along-track layout)
// ---------------------------------------------------------------------------

function buildTrackAlbedoCanvas(biome: TrackBiome, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const scale = size / 512;

  ctx.save();
  ctx.scale(scale, scale);

  // Each biome gets its own molded-plastic racing surface while retaining
  // the glossy toy-track finish and the same readable racing-line details.
  const trackPalette = biome === 'starry_night'
    ? { edge: '#10234f', mid: '#1e4a91', highlight: '#38bdf8' }
    : biome === 'volcanic_dusk'
      ? { edge: '#321f2a', mid: '#8b3d37', highlight: '#fb923c' }
      : biome === 'alpine_snow'
        ? { edge: '#548ba7', mid: '#b9e4f5', highlight: '#f8fdff' }
        : biome === 'tropical_dawn'
          ? { edge: '#07564f', mid: '#0f9b7a', highlight: '#6ee7b7' }
          : { edge: '#a83208', mid: '#ff6d1d', highlight: '#ffd19a' };
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, trackPalette.edge);
  grad.addColorStop(0.14, trackPalette.mid);
  grad.addColorStop(0.5, trackPalette.highlight);
  grad.addColorStop(0.86, trackPalette.mid);
  grad.addColorStop(1, trackPalette.edge);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle racing groove & carbon micro-lanes
  ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
  ctx.fillRect(110, 0, 88, 512);
  ctx.fillRect(314, 0, 88, 512);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  for (let x = 44; x < 470; x += 22) {
    ctx.fillRect(x, 0, 3, 512);
  }

  // Dual high-contrast white & sky-cyan outer rumble borders
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(14, 0, 12, 512);
  ctx.fillRect(486, 0, 12, 512);

  const rumbleAccent =
    biome === 'starry_night' || biome === 'alpine_snow'
      ? '#38bdf8'
      : biome === 'volcanic_dusk'
        ? '#fb923c'
        : biome === 'tropical_dawn'
          ? '#34d399'
          : '#0284c7';
  ctx.fillStyle = rumbleAccent;
  ctx.fillRect(28, 0, 11, 512);
  ctx.fillRect(473, 0, 11, 512);

  // Alternating amber/navy rumble blocks along the inside edge
  for (let y = 0; y < 512; y += 64) {
    ctx.fillStyle = (y / 64) % 2 === 0 ? '#fde047' : '#0f172a';
    ctx.fillRect(41, y, 7, 64);
    ctx.fillRect(464, y, 7, 64);
  }

  // Directional centerline chevrons
  ctx.fillStyle = 'rgba(255, 245, 200, 0.8)';
  for (let cy = 110; cy < 512; cy += 256) {
    ctx.beginPath();
    ctx.moveTo(234, cy + 44);
    ctx.lineTo(256, cy);
    ctx.lineTo(278, cy + 44);
    ctx.lineTo(278, cy + 68);
    ctx.lineTo(256, cy + 26);
    ctx.lineTo(234, cy + 68);
    ctx.closePath();
    ctx.fill();
  }

  // Molded track joint seam with metallic bevel highlight
  ctx.fillStyle = 'rgba(90, 20, 0, 0.36)';
  ctx.fillRect(0, 0, 512, 9);
  ctx.fillStyle = 'rgba(255, 210, 140, 0.32)';
  ctx.fillRect(0, 9, 512, 4);

  ctx.restore();

  // Seamless micro-grain modulation (keeps the layout but kills the flat look)
  const img = ctx.getImageData(0, 0, size, size);
  const px = img.data;
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const grain = fbm(u, v, { period: 14, octaves: 3, seed: 31 }) - 0.5;
      const lane = valueNoise(u * 0.5, v, 6, 47) - 0.5;
      const mult = 1 + grain * 0.16 + lane * 0.08;
      const o = (y * size + x) * 4;
      px[o] = Math.round(clamp01((px[o] * mult) / 255) * 255);
      px[o + 1] = Math.round(clamp01((px[o + 1] * mult) / 255) * 255);
      px[o + 2] = Math.round(clamp01((px[o + 2] * mult) / 255) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function buildTrackHeightField(biome: TrackBiome, size: number): Float32Array {
  const seed = biome === 'starry_night' ? 129 : 123;
  return buildHeightField(size, (u, v) => {
    const micro = fbm(u, v, { period: 26, octaves: 3, seed }) - 0.5;
    // Molded longitudinal micro-grooves across the running surface
    const grooveMask = u > 0.16 && u < 0.84 ? 1 : 0;
    const groove = Math.sin(u * Math.PI * 2 * 18) * grooveMask;
    // Raised amber/navy rumble strips at the inner edges
    const rumbleStrip = (u > 0.075 && u < 0.095) || (u > 0.905 && u < 0.925);
    const rumbleBlocks = Math.sin(v * Math.PI * 2 * 8) > 0 ? 1 : -1;
    // Molded joint seam every tile
    const seamDist = Math.min(v, 1 - v);
    const seam = 1 - smoothstep(0, 0.02, seamDist);
    // Subtle centerline chevron relief
    const chevronZone = Math.abs(u - 0.5) < 0.045 && Math.abs(((v + 0.5) % 0.5) - 0.25) < 0.12;
    return (
      0.5 +
      micro * 0.14 +
      groove * 0.02 +
      (rumbleStrip ? rumbleBlocks * 0.06 : 0) +
      (chevronZone ? 0.035 : 0) -
      seam * 0.18
    );
  });
}

function buildTrackRoughnessField(biome: TrackBiome, size: number): Float32Array {
  const spec = getSurfaceSpec('track', biome);
  const [lo, hi] = spec.roughness;
  return buildHeightField(size, (u, v) => {
    const worn = fbm(u, v, { period: 6, octaves: 4, seed: spec.seed + 3 });
    // Race line is polished (lower roughness), borders are more matte
    const raceLine = 1 - Math.abs(u - 0.5) * 2;
    const border = u < 0.12 || u > 0.88 ? -0.25 : 0;
    const t = clamp01(worn * 0.7 + raceLine * 0.25 + 0.15 + border * 0.4);
    return lo + (hi - lo) * t;
  });
}

function createTrackSet(biome: TrackBiome, opts: Required<PbrTextureOptions>): PbrTextureSet {
  const spec = getSurfaceSpec('track', biome);
  const size = opts.lowQuality ? 256 : 512;
  const repeat = spec.repeat;
  const anisotropy = opts.anisotropy;

  const albedoOverride = findOverrideUrl(biome, 'track', 'albedo');
  const map: THREE.Texture = albedoOverride
    ? loadOverride(albedoOverride, true, anisotropy)
    : makeCanvasTexture(buildTrackAlbedoCanvas(biome, size), anisotropy, repeat);

  const normalOverride = findOverrideUrl(biome, 'track', 'normal');
  const normalMap: THREE.Texture = normalOverride
    ? loadOverride(normalOverride, false, anisotropy)
    : makeDataTexture(
        heightFieldToNormal(size, size, buildTrackHeightField(biome, size), spec.normalStrength),
        size,
        size,
        false,
        anisotropy,
        repeat,
      );

  const roughnessOverride = findOverrideUrl(biome, 'track', 'roughness');
  const roughnessMap: THREE.Texture = roughnessOverride
    ? loadOverride(roughnessOverride, false, anisotropy)
    : makeDataTexture(
        heightFieldToGray(size, size, buildTrackRoughnessField(biome, size), 0, 1),
        size,
        size,
        false,
        anisotropy,
        repeat,
      );
  const aoOverride = findOverrideUrl(biome, 'track', 'ao');
  const aoMap = aoOverride ? loadOverride(aoOverride, false, anisotropy) : undefined;

  applyRepeat(map, repeat);
  applyRepeat(normalMap, repeat);
  applyRepeat(roughnessMap, repeat);
  if (aoMap) applyRepeat(aoMap, repeat);
  return { map, normalMap, roughnessMap, aoMap, normalScale: spec.normalScale, repeat };
}

// ---------------------------------------------------------------------------
// Organic surfaces: terrain, water, sand, island
// ---------------------------------------------------------------------------

function buildOrganicAlbedo(kind: SurfaceKind, biome: TrackBiome, size: number): Uint8Array {
  const spec = getSurfaceSpec(kind, biome);
  const base = hexRgb(spec.base);
  const light = hexRgb(spec.light);
  const dark = hexRgb(spec.dark);
  const accent = spec.accent ? hexRgb(spec.accent) : null;
  const data = new Uint8Array(size * size * 4);
  const isWater = kind === 'water';
  const isSand = kind === 'sand';

  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      let col: RGB;

      if (isWater) {
        const wave = buildWaterHeight(u, v, spec.seed);
        const crest = clamp01((wave - 0.52) * 3.4);
        const deep = fbm(u, v, { period: 3, octaves: 3, seed: spec.seed + 11 });
        col = mixRgb(dark, base, clamp01(0.35 + deep * 0.75));
        col = mixRgb(col, light, crest * 0.55);
      } else {
        const low = fbm(u, v, { period: 3, octaves: 3, seed: spec.seed });
        const mid = fbm(u, v, { period: 9, octaves: 3, seed: spec.seed + 5 });
        const grain = valueNoise(u, v, isSand ? 64 : 28, spec.seed + 13);
        const tLight = smoothstep(0.34, 0.74, low * 0.65 + mid * 0.35);
        const tDark = smoothstep(0.58, 0.2, low * 0.5 + mid * 0.5);
        col = mixRgb(base, light, tLight * (isSand ? 0.55 : 0.75));
        col = mixRgb(col, dark, tDark * 0.55);
        const grainMult = 0.94 + grain * 0.12;
        col = [col[0] * grainMult, col[1] * grainMult, col[2] * grainMult];

        if (accent && spec.speckle !== undefined) {
          const cellX = Math.floor(u * 64);
          const cellY = Math.floor(v * 64);
          if (hash2(cellX, cellY, spec.seed + 23) > spec.speckle) {
            col = mixRgb(col, accent, 0.82);
          }
        }
      }

      writeRgb(data, (y * size + x) * 4, col);
    }
  }
  return data;
}

function buildWaterHeight(u: number, v: number, seed: number): number {
  const a = Math.sin((u * 2 + v) * Math.PI * 2);
  const b = Math.sin((u * -3 + v * 4) * Math.PI * 2 + 1.3);
  const c = Math.sin((u * 5 + v * 2) * Math.PI * 2 + 2.1);
  const chop = fbm(u, v, { period: 8, octaves: 3, seed }) - 0.5;
  return 0.5 + a * 0.16 + b * 0.11 + c * 0.06 + chop * 0.24;
}

function buildOrganicHeight(kind: SurfaceKind, biome: TrackBiome, size: number): Float32Array {
  const spec = getSurfaceSpec(kind, biome);
  if (kind === 'water') {
    return buildHeightField(size, (u, v) => buildWaterHeight(u, v, spec.seed));
  }
  if (kind === 'sand') {
    // Wind ripples + soft dune swells
    return buildHeightField(size, (u, v) => {
      const ripple = Math.sin((u * 3 + v * 7) * Math.PI * 2);
      const swell = fbm(u, v, { period: 4, octaves: 3, seed: spec.seed });
      return 0.5 + ripple * 0.09 + (swell - 0.5) * 0.35;
    });
  }
  return buildHeightField(size, (u, v) => {
    const swell = fbm(u, v, { period: 8, octaves: 3, seed: spec.seed + 2 });
    const cell = worley(u, v, 14, spec.seed + 4);
    const clump = 1 - clamp01(cell.f1 * 2.2);
    return 0.5 + (swell - 0.5) * 0.45 + clump * 0.22;
  });
}

function buildOrganicRoughness(kind: SurfaceKind, biome: TrackBiome, size: number): Float32Array {
  const spec = getSurfaceSpec(kind, biome);
  const [lo, hi] = spec.roughness;
  return buildHeightField(size, (u, v) => {
    const variation = fbm(u, v, { period: 7, octaves: 3, seed: spec.seed + 31 });
    return lo + (hi - lo) * variation;
  });
}

function createOrganicSet(
  kind: SurfaceKind,
  biome: TrackBiome,
  opts: Required<PbrTextureOptions>,
): PbrTextureSet {
  const spec = getSurfaceSpec(kind, biome);
  const size = opts.lowQuality ? 128 : 256;
  const repeat = spec.repeat;
  const anisotropy = opts.anisotropy;

  const albedoOverride = findOverrideUrl(biome, kind, 'albedo');
  const map: THREE.Texture = albedoOverride
    ? loadOverride(albedoOverride, true, anisotropy)
    : makeDataTexture(
        buildOrganicAlbedo(kind, biome, size),
        size,
        size,
        true,
        anisotropy,
        repeat,
      );

  const normalOverride = findOverrideUrl(biome, kind, 'normal');
  const normalMap: THREE.Texture = normalOverride
    ? loadOverride(normalOverride, false, anisotropy)
    : makeDataTexture(
        heightFieldToNormal(size, size, buildOrganicHeight(kind, biome, size), spec.normalStrength),
        size,
        size,
        false,
        anisotropy,
        repeat,
      );

  const roughnessOverride = findOverrideUrl(biome, kind, 'roughness');
  const roughnessMap: THREE.Texture = roughnessOverride
    ? loadOverride(roughnessOverride, false, anisotropy)
    : makeDataTexture(
        heightFieldToGray(size, size, buildOrganicRoughness(kind, biome, size), 0, 1),
        size,
        size,
        false,
        anisotropy,
        repeat,
      );
  const aoOverride = findOverrideUrl(biome, kind, 'ao');
  const aoMap = aoOverride ? loadOverride(aoOverride, false, anisotropy) : undefined;

  applyRepeat(map, repeat);
  applyRepeat(normalMap, repeat);
  applyRepeat(roughnessMap, repeat);
  if (aoMap) applyRepeat(aoMap, repeat);
  return { map, normalMap, roughnessMap, aoMap, normalScale: spec.normalScale, repeat };
}

// ---------------------------------------------------------------------------
// Public surface accessors (Phase 0 registry + cache)
// ---------------------------------------------------------------------------

function normalizeOptions(opts: PbrTextureOptions | undefined): Required<PbrTextureOptions> {
  return { anisotropy: opts?.anisotropy ?? 4, lowQuality: opts?.lowQuality ?? false };
}

function getSurfaceSet(kind: SurfaceKind, biome: TrackBiome, opts?: PbrTextureOptions): PbrTextureSet {
  const n = normalizeOptions(opts);
  const key = `${kind}:${biome}:${n.lowQuality ? 'low' : 'high'}`;
  const cached = surfaceCache.get(key);
  if (cached) return cached;
  const set = kind === 'track' ? createTrackSet(biome, n) : createOrganicSet(kind, biome, n);
  surfaceCache.set(key, set);
  return set;
}

export function getTrackSurfaceMaps(
  biome: TrackBiome,
  opts?: PbrTextureOptions,
): PbrTextureSet {
  return getSurfaceSet('track', biome, opts);
}

export function getTerrainMaps(biome: TrackBiome, opts?: PbrTextureOptions): PbrTextureSet {
  return getSurfaceSet('terrain', biome, opts);
}

export function getWaterMaps(biome: TrackBiome, opts?: PbrTextureOptions): PbrTextureSet {
  return getSurfaceSet('water', biome, opts);
}

export function getSurfaceMaps(
  kind: SurfaceKind,
  biome: TrackBiome,
  opts?: PbrTextureOptions,
): PbrTextureSet {
  return getSurfaceSet(kind, biome, opts);
}

// ---------------------------------------------------------------------------
// Environment map (equirect sky used for reflections and sky dome)
// ---------------------------------------------------------------------------

const ENV_WIDTH = 1024;
const ENV_HEIGHT = 512;

function buildDayEnvironmentCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = ENV_WIDTH;
  canvas.height = ENV_HEIGHT;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(ENV_WIDTH, ENV_HEIGHT);
  const px = img.data;

  const zenith = hexRgb('#1d7be5');
  const midSky = hexRgb('#5bb7f7');
  const lowSky = hexRgb('#a5e1ff');
  const horizon = hexRgb('#e6f7ff');
  const groundNear = hexRgb('#cfefff');
  const groundMid = hexRgb('#2f96c8');
  const groundFar = hexRgb('#16506b');
  const sunColor = hexRgb('#fff8dc');
  const cloudColor: RGB = [255, 255, 255];
  const sunU = 0.72;
  const sunV = 0.26;

  for (let y = 0; y < ENV_HEIGHT; y++) {
    const v = (y + 0.5) / ENV_HEIGHT;
    for (let x = 0; x < ENV_WIDTH; x++) {
      const u = (x + 0.5) / ENV_WIDTH;
      let col: RGB;
      if (v < 0.5) {
        const t = v / 0.5;
        if (t < 0.45) col = mixRgb(zenith, midSky, t / 0.45);
        else if (t < 0.78) col = mixRgb(midSky, lowSky, (t - 0.45) / 0.33);
        else col = mixRgb(lowSky, horizon, (t - 0.78) / 0.22);

        // Seamless cloud band using tileable fbm in u and clamped v
        const cloudField = fbm(u, v * 1.7, { period: 4, octaves: 4, seed: 7 });
        const cloudMask =
          smoothstep(0.56, 0.74, cloudField) *
          smoothstep(0.05, 0.22, t) *
          (1 - smoothstep(0.86, 0.98, t));
        if (cloudMask > 0.01) col = mixRgb(col, cloudColor, cloudMask * 0.85);
      } else {
        const g = (v - 0.5) / 0.5;
        if (g < 0.25) col = mixRgb(groundNear, groundMid, g / 0.25);
        else if (g < 0.62) col = mixRgb(groundMid, groundFar, (g - 0.25) / 0.37);
        else col = mixRgb(groundFar, groundFar, 1);
      }

      // Sun disc + atmospheric halo
      let du = Math.abs(u - sunU);
      if (du > 0.5) du = 1 - du;
      const dv = v - sunV;
      const d = Math.hypot(du * 2, dv);
      const halo = Math.exp(-d * 14) * 0.55;
      if (halo > 0.004 && v < 0.55) col = mixRgb(col, sunColor, clamp01(halo));
      if (d < 0.022) col = mixRgb(col, [255, 255, 245], smoothstep(0.022, 0.01, d));

      writeRgb(px, (y * ENV_WIDTH + x) * 4, col);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function buildNightEnvironmentCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = ENV_WIDTH;
  canvas.height = ENV_HEIGHT;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(ENV_WIDTH, ENV_HEIGHT);
  const px = img.data;

  const zenith = hexRgb('#020512');
  const upper = hexRgb('#071234');
  const mid = hexRgb('#0f2356');
  const horizon = hexRgb('#17306e');
  const groundNear = hexRgb('#0b1a33');
  const groundFar = hexRgb('#030812');
  const moonColor = hexRgb('#fef9c3');
  const auroraColor = hexRgb('#38bdf8');
  const moonU = 0.27;
  const moonV = 0.2;

  for (let y = 0; y < ENV_HEIGHT; y++) {
    const v = (y + 0.5) / ENV_HEIGHT;
    for (let x = 0; x < ENV_WIDTH; x++) {
      const u = (x + 0.5) / ENV_WIDTH;
      let col: RGB;
      if (v < 0.5) {
        const t = v / 0.5;
        if (t < 0.42) col = mixRgb(zenith, upper, t / 0.42);
        else if (t < 0.75) col = mixRgb(upper, mid, (t - 0.42) / 0.33);
        else col = mixRgb(mid, horizon, (t - 0.75) / 0.25);

        // Milky way band
        const bandCenter = 0.3 + 0.08 * Math.sin(u * Math.PI * 2);
        const band = Math.exp(-Math.pow((t - bandCenter) / 0.16, 2));
        const nebula = fbm(u, v * 1.6, { period: 5, octaves: 4, seed: 13 });
        col = mixRgb(col, auroraColor, band * nebula * 0.35);

        // Sparse deterministic stars
        const star = hash2(x, y, 97);
        if (star > 0.9972) {
          const brightness = (star - 0.9972) / 0.0028;
          col = mixRgb(col, [255, 255, 255], clamp01(brightness * 1.1));
        }
      } else {
        const g = (v - 0.5) / 0.5;
        col = mixRgb(groundNear, groundFar, g);
      }

      // Moon disc + halo
      let du = Math.abs(u - moonU);
      if (du > 0.5) du = 1 - du;
      const dv = v - moonV;
      const d = Math.hypot(du * 2, dv);
      const halo = Math.exp(-d * 11) * 0.4;
      if (halo > 0.004) col = mixRgb(col, moonColor, clamp01(halo));
      if (d < 0.025) col = mixRgb(col, [255, 252, 230], smoothstep(0.025, 0.012, d));

      writeRgb(px, (y * ENV_WIDTH + x) * 4, col);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function getEnvironmentTexture(biome: TrackBiome): THREE.Texture {
  const cached = environmentCache.get(biome);
  if (cached) return cached;
  const canvas =
    biome === 'starry_night' ? buildNightEnvironmentCanvas() : buildDayEnvironmentCanvas();
  if (biome !== 'coastal_day' && biome !== 'starry_night') {
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const tint =
        biome === 'volcanic_dusk' ? 'rgba(157, 54, 37, 0.3)' :
        biome === 'alpine_snow' ? 'rgba(173, 211, 237, 0.32)' :
        'rgba(22, 125, 83, 0.24)';
      ctx.save();
      ctx.globalCompositeOperation = 'color';
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.name = `env-equirect-${biome}`;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  environmentCache.set(biome, tex);
  return tex;
}

// ---------------------------------------------------------------------------
// Kart / driver material textures (Phase 3 support)
// ---------------------------------------------------------------------------

function buildCarbonWeave(size: number): { albedo: Uint8Array; height: Float32Array } {
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const threads = 32;
  const threadPx = size / threads;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tx = Math.floor(x / threadPx);
      const ty = Math.floor(y / threadPx);
      const fx = (x % threadPx) / threadPx;
      const fy = (y % threadPx) / threadPx;
      const over = ((tx + ty) % 4) < 2;
      const crest = over ? Math.sin(fy * Math.PI) : Math.sin(fx * Math.PI);
      const h = 0.5 + (over ? crest : -crest) * 0.28;
      height[y * size + x] = clamp01(h);
      const shade = 0.72 + crest * 0.38 + (over ? 0.08 : -0.04);
      const grain = 0.94 + hash2(x, y, 5) * 0.12;
      const base = 34 * shade * grain;
      const o = (y * size + x) * 4;
      albedo[o] = Math.round(clamp01(base / 255) * 255);
      albedo[o + 1] = Math.round(clamp01((base * 1.06) / 255) * 255);
      albedo[o + 2] = Math.round(clamp01((base * 1.18) / 255) * 255);
      albedo[o + 3] = 255;
    }
  }
  return { albedo, height };
}

function buildCarbonRoughness(size: number): Float32Array {
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tx = Math.floor((x / size) * 32);
      const ty = Math.floor((y / size) * 32);
      const over = ((tx + ty) % 4) < 2;
      field[y * size + x] = over ? 0.62 : 0.78;
    }
  }
  return field;
}

function buildTireTreadMaps(size: number): {
  albedo: Uint8Array;
  height: Float32Array;
  roughness: Float32Array;
} {
  // 2:1 tile. Staggered chevron blocks, three drainage grooves and shoulder
  // sipes give the tyre a real racing-compound read instead of a flat black tube.
  const width = size;
  const heightPx = Math.max(8, Math.floor(size / 2));
  const albedo = new Uint8Array(width * heightPx * 4);
  const height = new Float32Array(width * heightPx);
  const roughness = new Float32Array(width * heightPx);

  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x / width) * 64;
      const v = (y / heightPx) * 32;
      const row = Math.floor(v / 8);
      const offset = row % 2 === 0 ? 0 : 16;
      const laneU = ((u + offset) % 32 + 32) % 32;
      const laneV = v % 8;
      const shoulder = laneV < 1.2 || laneV > 6.8;
      const centerGroove = laneU > 14.3 && laneU < 17.7;
      const outerGroove = (laneU > 2.0 && laneU < 3.2) || (laneU > 28.8 && laneU < 30.0);
      const blockA = laneU > 4.1 && laneU < 13.7 && laneV > 1.0 && laneV < 6.7;
      const blockB = laneU > 18.3 && laneU < 27.9 && laneV > 1.0 && laneV < 6.7;
      const siping = (Math.floor(u * 2.4 + row * 3) % 7 === 0) && (blockA || blockB);
      const grain = (hash2(x, y, 19) - 0.5) * 0.055;

      let h = 0.39 + grain;
      if (blockA || blockB) h = (siping ? 0.56 : 0.76) + grain;
      if (centerGroove || outerGroove) h = 0.17 + grain;
      if (shoulder) h = 0.32 + grain;
      height[y * width + x] = clamp01(h);

      const rough = shoulder ? 0.88 : blockA || blockB ? 0.82 : 0.95;
      roughness[y * width + x] = rough + grain * 0.25;

      const rubberBase = shoulder ? 33 : blockA || blockB ? 41 : 21;
      const wear = 0.88 + hash2(x, y, 37) * 0.16 + grain;
      const value = Math.max(8, Math.min(64, rubberBase * wear));
      const o = (y * width + x) * 4;
      albedo[o] = Math.round(value * 0.88);
      albedo[o + 1] = Math.round(value * 0.94);
      albedo[o + 2] = Math.round(value);
      albedo[o + 3] = 255;
    }
  }
  return { albedo, height, roughness };
}

function buildFlakeField(size: number): Float32Array {
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      field[y * size + x] = clamp01(
        0.5 + (hash2(x, y, 131) - 0.5) * 0.9 + (hash2(x, y, 67) - 0.5) * 0.25,
      );
    }
  }
  return field;
}

function buildPaintFlakeAlbedo(size: number): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const coarse = hash2(Math.floor(x / 2), Math.floor(y / 2), 241);
      const fine = hash2(x, y, 251);
      const sparkle = coarse > 0.989 ? 1 : coarse > 0.965 ? 0.45 : 0;
      const value = Math.round(224 + fine * 18 + sparkle * 13);
      const o = (y * size + x) * 4;
      data[o] = value;
      data[o + 1] = value;
      data[o + 2] = Math.min(255, value + 2);
      data[o + 3] = 255;
    }
  }
  return data;
}

function buildPaintRoughnessField(size: number): Float32Array {
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const flake = hash2(x, y, 173);
      const micro = hash2(x, y, 179);
      const broad = fbm(x / size, y / size, { period: 4, octaves: 2, seed: 263 });
      field[y * size + x] = clamp01(0.62 + flake * 0.14 + micro * 0.06 + broad * 0.12);
    }
  }
  return field;
}

function buildFabricField(size: number): { height: Float32Array; roughness: Float32Array } {
  const height = new Float32Array(size * size);
  const roughness = new Float32Array(size * size);
  const threads = 24;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = ((x % (size / threads)) / (size / threads)) * Math.PI;
      const fy = ((y % (size / threads)) / (size / threads)) * Math.PI;
      const warp = Math.sin(fx) * 0.5 + Math.sin(fy) * 0.5;
      const grain = (hash2(x, y, 211) - 0.5) * 0.1;
      height[y * size + x] = clamp01(0.5 + warp * 0.16 + grain);
      roughness[y * size + x] = clamp01(0.86 + grain * 0.5);
    }
  }
  return { height, roughness };
}

function createKartMaps(opts: Required<PbrTextureOptions>): KartMaps {
  const anisotropy = opts.anisotropy;
  const size = opts.lowQuality ? 64 : 256;

  const carbon = buildCarbonWeave(size);
  const carbonRepeat: [number, number] = [8, 8];
  const carbonSet: PbrTextureSet = {
    map: makeDataTexture(carbon.albedo, size, size, true, anisotropy, carbonRepeat),
    normalMap: makeDataTexture(
      heightFieldToNormal(size, size, carbon.height, 9),
      size,
      size,
      false,
      anisotropy,
      carbonRepeat,
    ),
    roughnessMap: makeDataTexture(
      heightFieldToGray(size, size, buildCarbonRoughness(size), 0, 1),
      size,
      size,
      false,
      anisotropy,
      carbonRepeat,
    ),
    normalScale: 0.85,
    repeat: carbonRepeat,
  };

  const treadSize = size * 2;
  const tread = buildTireTreadMaps(treadSize);
  const treadRepeat: [number, number] = [4, 1];
  const treadMap = makePixelCanvasTexture(
    tread.albedo,
    treadSize,
    treadSize / 2,
    true,
    anisotropy,
    treadRepeat,
  );
  const treadNormal = makePixelCanvasTexture(
    heightFieldToNormal(treadSize, treadSize / 2, tread.height, 11),
    treadSize,
    treadSize / 2,
    false,
    anisotropy,
    treadRepeat,
  );
  const treadRoughness = makePixelCanvasTexture(
    heightFieldToGray(treadSize, treadSize / 2, tread.roughness, 0, 1),
    treadSize,
    treadSize / 2,
    false,
    anisotropy,
    treadRepeat,
  );

  // Poly Haven's Rubberized Track maps (CC0, 1K) add scanned micro-grain to
  // the tyre tread. The local albedo/normal/roughness maps remain the fallback.
  loadOptionalPolyHavenMap(
    treadMap,
    'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/rubberized_track/rubberized_track_diff_1k.jpg',
  );
  loadOptionalPolyHavenMap(
    treadNormal,
    'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/rubberized_track/rubberized_track_nor_gl_1k.jpg',
  );
  loadOptionalPolyHavenMap(
    treadRoughness,
    'https://dl.polyhaven.org/file/ph-assets/Textures/png/1k/rubberized_track/rubberized_track_rough_1k.png',
  );

  const flakeSize = opts.lowQuality ? 64 : 192;
  const flakeRepeat: [number, number] = [8, 8];
  const paintFlakeMap = makeDataTexture(
    buildPaintFlakeAlbedo(flakeSize),
    flakeSize,
    flakeSize,
    true,
    anisotropy,
    flakeRepeat,
  );
  const paintFlakeNormal = makeDataTexture(
    heightFieldToNormal(flakeSize, flakeSize, buildFlakeField(flakeSize), 1.4),
    flakeSize,
    flakeSize,
    false,
    anisotropy,
    flakeRepeat,
  );
  const paintRoughnessMap = makeDataTexture(
    heightFieldToGray(flakeSize, flakeSize, buildPaintRoughnessField(flakeSize), 0, 1),
    flakeSize,
    flakeSize,
    false,
    anisotropy,
    flakeRepeat,
  );

  const fabric = buildFabricField(size);
  const fabricRepeat: [number, number] = [6, 6];
  const suitFabric = {
    normalMap: makeDataTexture(
      heightFieldToNormal(size, size, fabric.height, 4),
      size,
      size,
      false,
      anisotropy,
      fabricRepeat,
    ),
    roughnessMap: makeDataTexture(
      heightFieldToGray(size, size, fabric.roughness, 0, 1),
      size,
      size,
      false,
      anisotropy,
      fabricRepeat,
    ),
    normalScale: 0.7,
  };

  return {
    carbon: carbonSet,
    tireTread: { map: treadMap, normalMap: treadNormal, roughnessMap: treadRoughness, normalScale: 1.15 },
    paintFlakeMap,
    paintFlakeNormal,
    paintRoughnessMap,
    suitFabric,
  };
}

export function getKartMaps(opts?: PbrTextureOptions): KartMaps {
  const n = normalizeOptions(opts);
  const key = n.lowQuality ? 'low' : 'high';
  const cached = kartCache.get(key);
  if (cached) return cached;
  const maps = createKartMaps(n);
  kartCache.set(key, maps);
  return maps;
}
