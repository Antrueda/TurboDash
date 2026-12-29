/**
 * Pure, DOM-free, tileable procedural noise helpers used by the procedural
 * PBR texture pipeline (`textures.ts`). Kept free of Three.js and browser APIs
 * so node:test can exercise the math directly.
 */

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function wrapIndex(index: number, period: number): number {
  const m = index % period;
  return m < 0 ? m + period : m;
}

/** Deterministic integer hash → [0, 1). */
export function hash2(ix: number, iy: number, seed = 0): number {
  let h =
    Math.imul(ix | 0, 374761393) +
    Math.imul(iy | 0, 668265263) +
    Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Tileable value noise. `u`/`v` are in tile space (0..1 repeats);
 * `period` is the number of lattice cells per tile (integer ≥ 1).
 */
export function valueNoise(u: number, v: number, period: number, seed = 0): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const xa = wrapIndex(x0, period);
  const xb = wrapIndex(x0 + 1, period);
  const ya = wrapIndex(y0, period);
  const yb = wrapIndex(y0 + 1, period);

  const n00 = hash2(xa, ya, seed);
  const n10 = hash2(xb, ya, seed);
  const n01 = hash2(xa, yb, seed);
  const n11 = hash2(xb, yb, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

export interface FbmOptions {
  period: number;
  octaves?: number;
  seed?: number;
  lacunarity?: number;
  gain?: number;
}

/** Tileable fractal Brownian motion, normalized to [0, 1]. */
export function fbm(u: number, v: number, opts: FbmOptions): number {
  const octaves = Math.max(1, Math.floor(opts.octaves ?? 4));
  const lacunarity = opts.lacunarity ?? 2;
  const gain = opts.gain ?? 0.5;
  const seed = opts.seed ?? 0;

  let amplitude = 1;
  let sum = 0;
  let total = 0;
  let period = opts.period;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(u, v, Math.max(1, Math.round(period)), seed + o * 101) * amplitude;
    total += amplitude;
    amplitude *= gain;
    period *= lacunarity;
  }
  return sum / total;
}

export interface WorleyCell {
  f1: number;
  f2: number;
}

/** Tileable cellular (Worley) noise. Returns the two closest feature distances. */
export function worley(u: number, v: number, period: number, seed = 0): WorleyCell {
  const x = u * period;
  const y = v * period;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let f1 = Infinity;
  let f2 = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const gx = cx + dx;
      const gy = cy + dy;
      const wx = wrapIndex(gx, period);
      const wy = wrapIndex(gy, period);
      const jitterX = hash2(wx, wy, seed);
      const jitterY = hash2(wx, wy, seed + 7919);
      const px = gx + jitterX;
      const py = gy + jitterY;
      const d = Math.hypot(px - x, py - y);
      if (d < f1) {
        f2 = f1;
        f1 = d;
      } else if (d < f2) {
        f2 = d;
      }
    }
  }
  return { f1, f2 };
}

/** Sample a periodic height field (row-major, y * size + x) at pixel centers. */
export function buildHeightField(
  size: number,
  sample: (u: number, v: number) => number,
): Float32Array {
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      field[y * size + x] = clamp01(sample(u, v));
    }
  }
  return field;
}

/**
 * Convert a height field (row-major, `heightPx` rows of `width` samples) into
 * tangent-space normal map RGBA8 pixels. Neighbours wrap around both axes so
 * the resulting texture is seamless; supports non-square fields (2:1 tread).
 */
export function heightFieldToNormal(
  width: number,
  heightPx: number,
  height: Float32Array | Uint8Array,
  strength: number,
): Uint8Array {
  const data = new Uint8Array(width * heightPx * 4);
  for (let y = 0; y < heightPx; y++) {
    const yUp = wrapIndex(y - 1, heightPx);
    const yDown = wrapIndex(y + 1, heightPx);
    for (let x = 0; x < width; x++) {
      const xLeft = wrapIndex(x - 1, width);
      const xRight = wrapIndex(x + 1, width);
      const hL = height[y * width + xLeft];
      const hR = height[y * width + xRight];
      const hU = height[yUp * width + x];
      const hD = height[yDown * width + x];

      const nx = (hL - hR) * strength;
      const ny = (hU - hD) * strength;
      const invLen = 1 / Math.hypot(nx, ny, 1);
      const o = (y * width + x) * 4;
      data[o] = Math.round(clamp01(nx * invLen * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round(clamp01(ny * invLen * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round(clamp01(invLen * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  }
  return data;
}

/** Remap a height field (row-major, `width` × `heightPx`) into opaque grayscale RGBA8 pixels. */
export function heightFieldToGray(
  width: number,
  heightPx: number,
  height: Float32Array | Uint8Array,
  min = 0,
  max = 1,
): Uint8Array {
  const data = new Uint8Array(width * heightPx * 4);
  const span = max - min || 1;
  for (let i = 0; i < width * heightPx; i++) {
    const value = Math.round(clamp01((height[i] - min) / span) * 255);
    data[i * 4] = value;
    data[i * 4 + 1] = value;
    data[i * 4 + 2] = value;
    data[i * 4 + 3] = 255;
  }
  return data;
}
