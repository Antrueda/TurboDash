import * as THREE from 'three';

export interface WaterCausticsController {
  setTime: (time: number) => void;
}

const CAUSTICS_GLSL = /* glsl */ `
float turboCausticsRidges(vec2 worldXZ, float timeValue) {
  vec2 p = worldXZ * 0.105;
  p += vec2(
    sin(p.y * 1.55 + timeValue * 0.92),
    cos(p.x * 1.38 - timeValue * 0.78)
  ) * 0.24;

  float waveA = 1.0 - abs(sin(p.x * 5.4 + sin(p.y * 4.1 + timeValue)));
  float waveB = 1.0 - abs(sin(p.y * 5.8 - sin(p.x * 4.4 - timeValue * 0.83)));
  float fineA = pow(max(waveA, 0.0), 13.0);
  float fineB = pow(max(waveB, 0.0), 13.0);
  float crossings = pow(max(waveA, 0.0), 5.0) * pow(max(waveB, 0.0), 5.0);
  return clamp(max(fineA, fineB) * 0.78 + crossings * 0.22, 0.0, 1.0);
}

float turboCausticsShallowMask(vec2 worldXZ) {
  float shoreline = smoothstep(98.0, 112.0, worldXZ.x)
    * (1.0 - smoothstep(140.0, 160.0, worldXZ.x));

  float islandA = length(worldXZ - vec2(175.0, -55.0));
  float islandB = length(worldXZ - vec2(205.0, 62.0));
  float ringA = smoothstep(27.0, 34.0, islandA)
    * (1.0 - smoothstep(47.0, 58.0, islandA));
  float ringB = smoothstep(36.0, 44.0, islandB)
    * (1.0 - smoothstep(62.0, 74.0, islandB));

  return clamp(max(shoreline, max(ringA, ringB)), 0.0, 1.0);
}
`;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** CPU reference for tests and tuning; the rendered effect runs in the GPU shader. */
export function getShallowCausticsMask(x: number, z: number): number {
  const shoreline = smoothstep(98, 112, x) * (1 - smoothstep(140, 160, x));
  const islandA = Math.hypot(x - 175, z + 55);
  const islandB = Math.hypot(x - 205, z - 62);
  const ringA = smoothstep(27, 34, islandA) * (1 - smoothstep(47, 58, islandA));
  const ringB = smoothstep(36, 44, islandB) * (1 - smoothstep(62, 74, islandB));
  return clamp01(Math.max(shoreline, ringA, ringB));
}

export function getCausticsDepthFactor(worldY: number): number {
  return 1 - smoothstep(0, 0.13, worldY);
}

/**
 * Adds lightweight animated caustic highlights to an existing PBR seabed or
 * shallow-sand material, preserving its base texture, roughness and lighting.
 */
export function applyShallowWaterCaustics(
  material: THREE.MeshStandardMaterial,
  intensity: number,
): WaterCausticsController {
  const timeUniform = { value: 0 };
  const intensityUniform = { value: Math.max(0, intensity) };

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTurboCausticsTime = timeUniform;
    shader.uniforms.uTurboCausticsIntensity = intensityUniform;

    const vertexCommon = `#include <common>
varying vec3 vTurboCausticsWorldPosition;`;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', vertexCommon);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
vTurboCausticsWorldPosition = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`,
    );

    const fragmentCommon = `#include <common>
varying vec3 vTurboCausticsWorldPosition;
uniform float uTurboCausticsTime;
uniform float uTurboCausticsIntensity;
${CAUSTICS_GLSL}`;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', fragmentCommon);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
float turboCausticsDepth = 1.0 - smoothstep( 0.0, 0.13, vTurboCausticsWorldPosition.y );
float turboCausticsMask = turboCausticsShallowMask( vTurboCausticsWorldPosition.xz );
float turboCausticsLight = turboCausticsRidges( vTurboCausticsWorldPosition.xz, uTurboCausticsTime );
diffuseColor.rgb += vec3( 0.28, 0.78, 0.96 )
  * turboCausticsLight
  * turboCausticsMask
  * turboCausticsDepth
  * uTurboCausticsIntensity;`,
    );
  };

  const previousCacheKey = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${previousCacheKey()}|turbodash-shallow-caustics-v1`;
  material.needsUpdate = true;

  return {
    setTime: (time) => {
      timeUniform.value = Number.isFinite(time) ? time : 0;
    },
  };
}
