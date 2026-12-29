import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHeightField,
  fbm,
  hash2,
  heightFieldToGray,
  heightFieldToNormal,
  valueNoise,
  worley,
} from './textureNoise.ts';

function decodeNormal(data: Uint8Array, index: number): [number, number, number] {
  const o = index * 4;
  return [(data[o] / 255) * 2 - 1, (data[o + 1] / 255) * 2 - 1, (data[o + 2] / 255) * 2 - 1];
}

test('hash2 is deterministic and stays inside [0, 1)', () => {
  const a = hash2(12, -7, 3);
  assert.equal(a, hash2(12, -7, 3));
  assert.ok(a >= 0 && a < 1);
  assert.notEqual(hash2(1, 2, 3), hash2(1, 2, 4));
  for (let i = 0; i < 50; i++) {
    const v = hash2(i, i * 7 + 1, 99);
    assert.ok(v >= 0 && v < 1);
  }
});

test('valueNoise tiles along both axes', () => {
  const period = 8;
  for (let k = 0; k < 12; k++) {
    const u = k / 12;
    const v = k / 7;
    assert.ok(Math.abs(valueNoise(0, v, period, 5) - valueNoise(1, v, period, 5)) < 1e-9);
    assert.ok(Math.abs(valueNoise(u, 0, period, 5) - valueNoise(u, 1, period, 5)) < 1e-9);
  }
  const n = valueNoise(0.23, 0.71, period, 5);
  assert.ok(n >= 0 && n <= 1);
});

test('fbm is deterministic, bounded and tileable', () => {
  const opts = { period: 6, octaves: 4, seed: 11 };
  const a = fbm(0.31, 0.77, opts);
  assert.equal(a, fbm(0.31, 0.77, opts));
  assert.ok(a >= 0 && a <= 1);
  assert.ok(Math.abs(fbm(0, 0.42, opts) - fbm(1, 0.42, opts)) < 1e-9);
  assert.ok(Math.abs(fbm(0.42, 0, opts) - fbm(0.42, 1, opts)) < 1e-9);
  // A flat-signal safety check: fbm must produce variation, not a constant.
  assert.notEqual(fbm(0.1, 0.1, opts), fbm(0.35, 0.62, opts));
});

test('worley tiles and orders f1 <= f2', () => {
  for (let k = 0; k < 20; k++) {
    const u = (k * 0.137) % 1;
    const v = (k * 0.291) % 1;
    const cell = worley(u, v, 5, 3);
    assert.ok(cell.f1 >= 0 && cell.f1 <= cell.f2);
    assert.ok(cell.f2 < 2);
  }
  const atZero = worley(0, 0.3, 5, 3);
  const atOne = worley(1, 0.3, 5, 3);
  assert.ok(Math.abs(atZero.f1 - atOne.f1) < 1e-9);
});

test('buildHeightField samples the wrapped tile domain', () => {
  const field = buildHeightField(16, (u, v) => fbm(u, v, { period: 4, octaves: 2, seed: 2 }));
  assert.equal(field.length, 256);
  for (const h of field) {
    assert.ok(h >= 0 && h <= 1);
  }
  // Periodic signal sampled on a tile grid: first and last columns are not identical,
  // but sampling at u=0 and u=1 must agree.
  const a = fbm(0, 0.25, { period: 4, octaves: 2, seed: 2 });
  const b = fbm(1, 0.25, { period: 4, octaves: 2, seed: 2 });
  assert.ok(Math.abs(a - b) < 1e-9);
});

test('heightFieldToNormal produces flat normals for a flat field', () => {
  const size = 8;
  const flat = new Float32Array(size * size).fill(0.5);
  const data = heightFieldToNormal(size, size, flat, 8);
  assert.equal(data.length, size * size * 4);
  for (let i = 0; i < size * size; i++) {
    assert.equal(data[i * 4], 128);
    assert.equal(data[i * 4 + 1], 128);
    assert.equal(data[i * 4 + 2], 255);
    assert.equal(data[i * 4 + 3], 255);
  }
});

test('heightFieldToNormal encodes unit normals with positive Z for a ripple field', () => {
  const size = 16;
  const field = buildHeightField(size, (u, v) => 0.5 + 0.25 * Math.sin(u * Math.PI * 2) * Math.cos(v * Math.PI * 2));
  const data = heightFieldToNormal(size, size, field, 12);
  let varied = false;
  for (let i = 0; i < size * size; i++) {
    const [nx, ny, nz] = decodeNormal(data, i);
    const len = Math.hypot(nx, ny, nz);
    assert.ok(Math.abs(len - 1) < 0.02, `normal length ${len}`);
    assert.ok(nz > 0, 'tangent-space normals must point out of the surface');
    if (data[i * 4] !== 128 || data[i * 4 + 1] !== 128) varied = true;
  }
  assert.ok(varied, 'ripple field must perturb normals');
});

test('heightFieldToNormal wraps at tile borders consistently', () => {
  const size = 16;
  const periodic = (u: number, v: number) => 0.5 + 0.3 * Math.sin(u * Math.PI * 2) * Math.sin(v * Math.PI * 2);
  const field = buildHeightField(size, periodic);
  const data = heightFieldToNormal(size, size, field, 10);
  // Explicit wrapped gradient at (0, 0) equals the one encoded from wrapped neighbours.
  const hL = field[0 * size + (size - 1)];
  const hR = field[0 * size + 1];
  const hU = field[(size - 1) * size + 0];
  const hD = field[1 * size + 0];
  const rawNx = (hL - hR) * 10;
  const rawNy = (hU - hD) * 10;
  const len = Math.hypot(rawNx, rawNy, 1);
  const [nx, ny] = decodeNormal(data, 0);
  assert.ok(Math.abs(nx - rawNx / len) < 0.03, `edge nx mismatch: ${nx} vs ${rawNx / len}`);
  assert.ok(Math.abs(ny - rawNy / len) < 0.03, `edge ny mismatch: ${ny} vs ${rawNy / len}`);
  // Edges must not be encoded as flat just because the pixel sits on the border.
  assert.notEqual(data[2], 255);
});

test('heightFieldToGray remaps the height range into 0..255', () => {
  const size = 4;
  const field = new Float32Array(size * size);
  for (let i = 0; i < field.length; i++) field[i] = i / (field.length - 1);
  const data = heightFieldToGray(size, size, field, 0, 1);
  assert.equal(data.length, size * size * 4);
  assert.equal(data[0], 0);
  assert.equal(data[(field.length - 1) * 4], 255);
  assert.equal(data[3], 255);
  assert.equal(data[0], data[1]);
  assert.equal(data[1], data[2]);
});

test('heightFieldToNormal supports non-square fields (2:1 tire tread)', () => {
  const width = 32;
  const heightPx = 16;
  const field = new Float32Array(width * heightPx);
  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const v = (y + 0.5) / heightPx;
      field[y * width + x] = 0.38 + 0.34 * Math.abs(Math.sin(u * Math.PI * 4)) * Math.abs(Math.sin(v * Math.PI));
    }
  }
  const data = heightFieldToNormal(width, heightPx, field, 10);
  assert.equal(data.length, width * heightPx * 4);
  for (let i = 0; i < width * heightPx; i++) {
    const [nx, ny, nz] = decodeNormal(data, i);
    assert.ok(nx !== 0 || ny !== 0 || nz !== 0, `pixel ${i} must not be black`);
    assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 0.03, `pixel ${i} must be unit length`);
    assert.ok(nz > 0, 'tangent-space normals must point out of the surface');
  }
  // Wrapped borders must be encoded from real neighbours, not left as default zeros.
  assert.notEqual(data[2], 255);
  assert.notEqual(data[((heightPx - 1) * width) * 4 + 2], 255);
});

test('heightFieldToGray supports non-square fields', () => {
  const width = 16;
  const heightPx = 8;
  const field = new Float32Array(width * heightPx).fill(0.75);
  const data = heightFieldToGray(width, heightPx, field, 0, 1);
  assert.equal(data.length, width * heightPx * 4);
  const expected = Math.round(0.75 * 255);
  assert.equal(data[0], expected);
  assert.equal(data[(width * heightPx - 1) * 4], expected);
  assert.equal(data[(width * heightPx - 1) * 4 + 3], 255);
});
