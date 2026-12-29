import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyShallowWaterCaustics } from './waterCaustics';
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


test('caustics material injects world-space shader code and updates its time uniform', () => {
  const material = new THREE.MeshStandardMaterial();
  const controller = applyShallowWaterCaustics(material, 0.5);
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\nvoid main() {\n#include <project_vertex>\n}',
    fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n}',
  } as Parameters<typeof material.onBeforeCompile>[0];

  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  controller.setTime(3.25);

  assert.match(shader.vertexShader, /vTurboCausticsWorldPosition/);
  assert.match(shader.fragmentShader, /turboCausticsRidges/);
  assert.match(shader.fragmentShader, /diffuseColor\.rgb \+=/);
  assert.equal(shader.uniforms.uTurboCausticsTime?.value, 3.25);
  assert.equal(shader.uniforms.uTurboCausticsIntensity?.value, 0.5);
  material.dispose();
});
