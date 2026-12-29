import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCausticsDepthFactor,
  getShallowCausticsMask,
} from './waterCaustics';

test('caustics cover the shallow coastal strip', () => {
  assert.ok(getShallowCausticsMask(120, 0) > 0.9);
});

test('caustics form soft rings around both coastal islands', () => {
  assert.ok(getShallowCausticsMask(217, -55) > 0.9);
  assert.ok(getShallowCausticsMask(250, 62) > 0.9);
});

test('deep open water stays free of shallow caustic highlights', () => {
  assert.equal(getShallowCausticsMask(280, 260), 0);
});

test('caustics fade with height and remain strongest below the waterline', () => {
  assert.equal(getCausticsDepthFactor(-0.35), 1);
  assert.ok(getCausticsDepthFactor(0.05) > 0.5);
  assert.equal(getCausticsDepthFactor(0.2), 0);
});
