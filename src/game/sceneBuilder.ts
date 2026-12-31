import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { applyShallowWaterCaustics, type WaterCausticsController } from './waterCaustics';
import {
  buildRiverBedGeometry,
  buildRiverSurfaceGeometry,
  buildCoastalBeachGeometry,
  buildCoastalSeaGeometry,
  getCoastalShorelineX,
  getDistanceToRiverPath,
  getRiverChannelTerrainHeight,
  RIVER_CENTERLINE_POINTS,
  COASTAL_WATER_LEVEL,
  RIVER_TERRAIN_BANK_HALF_WIDTH,
} from './riverGeometry';
import { sampleTrackAtS } from './tracks';
import { buildBiomeSignatureScenery, getBiomeArtProfile } from './biomeScenery';
import { getSurfaceMaps, getTerrainMaps, getTrackSurfaceMaps, getWaterMaps } from './textures';
import {
  chooseTerrainLodTier,
  getTerrainLodSegments,
  getTerrainSurfaceBlend,
  sampleTrackAwareTerrainHeight,
  type TerrainLodTier,
} from './terrain';
import type { TrackDef, TunnelSectionDef } from './types';

export { createAllKartRigs, type KartRig } from './kartBuilder';

export interface TrackSceneObjects {
  group: THREE.Group;
  itemMeshes: THREE.Group[];
  guideArrowsGroup: THREE.Group;
  boostMaterials: THREE.MeshStandardMaterial[];
  hazardMeshes: THREE.Group[];
  waterMaterial: THREE.MeshStandardMaterial | null;
  updateWaterCaustics: (time: number) => void;
  coastalWater: Water | null;
  ferrisWheel: THREE.Group | null;
  deckMat: THREE.MeshPhysicalMaterial;
  skyDomeMat: THREE.MeshBasicMaterial;
  starMat: THREE.PointsMaterial | null;
  beamMat: THREE.MeshBasicMaterial | null;
  sunMat: THREE.MeshBasicMaterial | null;
  updateTerrainLod: (camera: THREE.Camera, secondaryCamera?: THREE.Camera) => void;
  dispose: () => void;
}

function pseudoRand(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
  return s - Math.floor(s);
}
// Low-resolution CC0 models from Poly Haven are loaded in the background and cached.
// If an external asset is unavailable, all handcrafted scenery remains as fallback.
const POLY_HAVEN_MODELS: Record<string, string> = {
  fern_02: 'https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/fern_02/fern_02_1k.gltf',
  anthurium_botany_01: 'https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/anthurium_botany_01/anthurium_botany_01_1k.gltf',
  boulder_01: 'https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/boulder_01/boulder_01_1k.gltf',
};
const polyHavenModelCache = new Map<string, Promise<THREE.Group | null>>();
const polyHavenLoader = new GLTFLoader();

function loadPolyHavenModel(assetId: string): Promise<THREE.Group | null> {
  const cached = polyHavenModelCache.get(assetId);
  if (cached) return cached;
  const url = POLY_HAVEN_MODELS[assetId];
  if (!url) return Promise.resolve(null);
  const pending = polyHavenLoader.loadAsync(url).then((gltf) => {
    const root = new THREE.Group();
    root.add(gltf.scene);
    root.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return root;
  }).catch((error: unknown) => {
    console.warn(`[TurboDash] Optional Poly Haven asset unavailable: ${assetId}`, error);
    return null;
  });
  polyHavenModelCache.set(assetId, pending);
  return pending;
}


function createBuildingTexture(maxAnisotropy: number, isNight: boolean, baseColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 256, 512);

  // Architectural floor cornices
  ctx.fillStyle = isNight ? 'rgba(148, 163, 184, 0.14)' : 'rgba(255, 255, 255, 0.22)';
  for (let y = 0; y < 512; y += 64) {
    ctx.fillRect(0, y, 256, 5);
  }

  // Stylized glass facade panels with sunlit gradient / night window lights
  const cols = 4;
  const rows = 8;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = 18 + c * 58;
      const wy = 16 + r * 62;
      const lit = isNight ? ((r * 2 + c * 3) % 3 !== 0) : false;
      if (isNight) {
        ctx.fillStyle = lit ? (r % 3 === 0 ? '#7dd3fc' : '#fde047') : '#0f172a';
      } else {
        const wGrad = ctx.createLinearGradient(wx, wy, wx, wy + 38);
        wGrad.addColorStop(0, '#e0f2fe');
        wGrad.addColorStop(1, '#38bdf8');
        ctx.fillStyle = wGrad;
      }
      ctx.fillRect(wx, wy, 40, 36);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(wx, wy, 40, 36);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createCheckerTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const size = 32;
  for (let y = 0; y < 128; y += size) {
    for (let x = 0; x < 256; x += size) {
      const dark = ((x / size) + (y / size)) % 2 === 0;
      ctx.fillStyle = dark ? '#0f172a' : '#ffffff';
      ctx.fillRect(x, y, size, size);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createGantrySignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#ff5a00';
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillRect(0, 114, 512, 14);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 italic 60px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TURBO PISTA', 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createBoostTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#041e42';
  ctx.fillRect(0, 0, 256, 512);

  for (let i = 0; i < 4; i++) {
    const cy = 90 + i * 115;
    ctx.fillStyle = i % 2 === 0 ? '#00f0ff' : '#fde047';
    ctx.beginPath();
    ctx.moveTo(28, cy + 50);
    ctx.lineTo(128, cy - 28);
    ctx.lineTo(228, cy + 50);
    ctx.lineTo(228, cy + 86);
    ctx.lineTo(128, cy + 12);
    ctx.lineTo(28, cy + 86);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createRampTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 512, 0, 0);
  g.addColorStop(0, '#ea580c');
  g.addColorStop(1, '#fbbf24');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 512);

  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 22, 512);
  ctx.fillRect(234, 0, 22, 512);

  for (let i = 0; i < 4; i++) {
    const cy = 95 + i * 115;
    ctx.fillStyle = i === 0 ? '#ffffff' : '#fef08a';
    ctx.beginPath();
    ctx.moveTo(36, cy + 55);
    ctx.lineTo(128, cy - 25);
    ctx.lineTo(220, cy + 55);
    ctx.lineTo(220, cy + 90);
    ctx.lineTo(128, cy + 14);
    ctx.lineTo(36, cy + 90);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createDayDomeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 1024);
  grad.addColorStop(0.0, '#1d7be5');
  grad.addColorStop(0.38, '#5bb7f7');
  grad.addColorStop(0.68, '#a5e1ff');
  grad.addColorStop(1.0, '#e6f7ff');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2048, 1024);

  // Soft puffy stylized coastal clouds across upper-mid sky
  ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
  for (let i = 0; i < 26; i++) {
    const cx = pseudoRand(i * 4 + 1) * 2048;
    const cy = 240 + pseudoRand(i * 4 + 2) * 260;
    const scale = 0.7 + pseudoRand(i * 4 + 3) * 1.1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 78 * scale, 22 * scale, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - 34 * scale, cy - 10 * scale, 40 * scale, 20 * scale, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 28 * scale, cy - 14 * scale, 46 * scale, 24 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNightDomeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 1024);
  grad.addColorStop(0.0, '#020512');
  grad.addColorStop(0.42, '#071234');
  grad.addColorStop(0.75, '#0f2356');
  grad.addColorStop(1.0, '#17306e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2048, 1024);

  // Aurora & Milky Way ribbons
  ctx.save();
  ctx.translate(1024, 430);
  ctx.rotate(-0.18);
  const mw = ctx.createLinearGradient(0, -170, 0, 170);
  mw.addColorStop(0, 'rgba(56, 189, 248, 0)');
  mw.addColorStop(0.35, 'rgba(56, 189, 248, 0.14)');
  mw.addColorStop(0.55, 'rgba(139, 92, 246, 0.22)');
  mw.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = mw;
  ctx.fillRect(-1200, -170, 2400, 340);
  ctx.restore();

  const starColors = ['#ffffff', '#bae6fd', '#fde68a', '#e0e7ff'];
  for (let i = 0; i < 1800; i++) {
    const x = pseudoRand(i * 3 + 1) * 2048;
    const y = pseudoRand(i * 3 + 2) * 680;
    const r = i % 17 === 0 ? 1.9 : i % 5 === 0 ? 1.25 : 0.75;
    ctx.fillStyle = starColors[i % starColors.length];
    ctx.globalAlpha = 0.55 + pseudoRand(i * 3 + 3) * 0.45;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildStarryNightSky(group: THREE.Group, disposables: Array<{ dispose: () => void }>) {
  const domeTex = createNightDomeTexture();
  const domeGeo = new THREE.SphereGeometry(295, 32, 20);
  const domeMat = new THREE.MeshBasicMaterial({
    map: domeTex,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(domeGeo, domeMat));
  disposables.push(domeTex, domeGeo, domeMat);

  const starCount = 850;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const palette = [
    new THREE.Color('#ffffff'),
    new THREE.Color('#bae6fd'),
    new THREE.Color('#fde68a'),
    new THREE.Color('#e0e7ff'),
  ];

  for (let i = 0; i < starCount; i++) {
    const theta = pseudoRand(i * 7 + 11) * Math.PI * 2;
    const elDeg = i % 4 === 0
      ? 24 + pseudoRand(i * 7 + 13) * 55
      : 1.5 + pseudoRand(i * 7 + 17) * 26;
    const el = THREE.MathUtils.degToRad(elDeg);
    const r = 232 + pseudoRand(i * 7 + 19) * 28;
    starPositions[i * 3] = r * Math.cos(el) * Math.cos(theta);
    starPositions[i * 3 + 1] = r * Math.sin(el);
    starPositions[i * 3 + 2] = r * Math.cos(el) * Math.sin(theta);

    const col = palette[i % palette.length];
    const bright = 0.78 + pseudoRand(i * 7 + 23) * 0.22;
    starColors[i * 3] = col.r * bright;
    starColors[i * 3 + 1] = col.g * bright;
    starColors[i * 3 + 2] = col.b * bright;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  const starMat = new THREE.PointsMaterial({
    size: 2.6,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 1,
    fog: false,
  });
  group.add(new THREE.Points(starGeo, starMat));
  disposables.push(starGeo, starMat);

  const gemCount = 340;
  const gemGeo = new THREE.OctahedronGeometry(1, 0);
  const gemMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const gemMesh = new THREE.InstancedMesh(gemGeo, gemMat, gemCount);
  const tmpDummy = new THREE.Object3D();
  for (let i = 0; i < gemCount; i++) {
    const theta = pseudoRand(i * 11 + 31) * Math.PI * 2;
    const el = THREE.MathUtils.degToRad(2.0 + pseudoRand(i * 11 + 37) * 28);
    const r = 224 + pseudoRand(i * 11 + 41) * 14;
    tmpDummy.position.set(
      r * Math.cos(el) * Math.cos(theta),
      r * Math.sin(el),
      r * Math.cos(el) * Math.sin(theta),
    );
    tmpDummy.rotation.set(i * 0.4, i * 0.7, 0);
    tmpDummy.scale.setScalar(0.38 + pseudoRand(i * 11 + 43) * 0.55);
    tmpDummy.updateMatrix();
    gemMesh.setMatrixAt(i, tmpDummy.matrix);
    gemMesh.setColorAt(i, palette[i % palette.length]);
  }
  gemMesh.instanceMatrix.needsUpdate = true;
  if (gemMesh.instanceColor) gemMesh.instanceColor.needsUpdate = true;
  gemMesh.computeBoundingSphere();
  group.add(gemMesh);
  disposables.push(gemGeo, gemMat);

  // 5 Glowing Constellations framed across the horizon sky
  const constellations: Array<{
    azDeg: number;
    elDeg: number;
    scale: number;
    nodes: Array<[number, number]>;
    edges: Array<[number, number]>;
    color: string;
  }> = [
    {
      azDeg: -98,
      elDeg: 9.0,
      scale: 5.0,
      color: '#7dd3fc',
      nodes: [
        [-3.2, 1.3], [-2.0, 1.6], [-0.9, 1.0], [0.2, 0.7],
        [0.4, -0.8], [1.9, -0.7], [2.2, 0.8],
      ],
      edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]],
    },
    {
      azDeg: -58,
      elDeg: 9.8,
      scale: 4.8,
      color: '#fde047',
      nodes: [
        [-2.4, 0.9], [-1.2, -0.8], [0, 0.5], [1.2, -0.9], [2.4, 0.8],
      ],
      edges: [[0, 1], [1, 2], [2, 3], [3, 4]],
    },
    {
      azDeg: 18,
      elDeg: 9.5,
      scale: 4.8,
      color: '#a5f3fc',
      nodes: [
        [-1.4, 1.9], [1.3, 1.7], [-0.6, 0.2], [0.0, 0.1], [0.6, 0.0],
        [-1.3, -1.7], [1.4, -1.8],
      ],
      edges: [[0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6], [0, 1], [5, 6]],
    },
    {
      azDeg: 112,
      elDeg: 9.2,
      scale: 4.6,
      color: '#f9a8d4',
      nodes: [
        [0, 1.9], [0, -1.9], [-1.3, 0.4], [1.3, 0.4],
      ],
      edges: [[0, 1], [2, 3], [0, 2], [2, 1], [1, 3], [3, 0]],
    },
    {
      azDeg: -152,
      elDeg: 9.5,
      scale: 4.8,
      color: '#ddd6fe',
      nodes: [
        [-2.2, 0.8], [-1.1, -0.6], [0, -1.1], [1.2, -0.5], [2.2, 0.9], [0, 1.4],
      ],
      edges: [[0, 1], [1, 2], [2, 3], [3, 4], [5, 0], [5, 4]],
    },
  ];

  const beamMatrices: THREE.Matrix4[] = [];
  const beamColors: THREE.Color[] = [];
  const nodeMatrices: THREE.Matrix4[] = [];
  const nodeColors: THREE.Color[] = [];
  const upAxis = new THREE.Vector3(0, 1, 0);
  const segDir = new THREE.Vector3();
  const segMid = new THREE.Vector3();
  const segQuat = new THREE.Quaternion();

  constellations.forEach((con) => {
    const az = THREE.MathUtils.degToRad(con.azDeg);
    const el = THREE.MathUtils.degToRad(con.elDeg);
    const R = 212;

    const center = new THREE.Vector3(
      R * Math.cos(el) * Math.cos(az),
      R * Math.sin(el),
      R * Math.cos(el) * Math.sin(az),
    );
    const forward = center.clone().normalize().negate();
    const right = new THREE.Vector3().crossVectors(forward, upAxis).normalize();
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();

    const worldNodes = con.nodes.map(([nx, ny]) =>
      center
        .clone()
        .addScaledVector(right, nx * con.scale)
        .addScaledVector(up, ny * con.scale),
    );

    const col = new THREE.Color(con.color);
    con.edges.forEach(([a, b]) => {
      const p0 = worldNodes[a];
      const p1 = worldNodes[b];
      segDir.subVectors(p1, p0);
      const len = segDir.length();
      if (len < 0.01) return;
      segMid.addVectors(p0, p1).multiplyScalar(0.5);
      segQuat.setFromUnitVectors(upAxis, segDir.clone().normalize());
      tmpDummy.position.copy(segMid);
      tmpDummy.quaternion.copy(segQuat);
      tmpDummy.scale.set(1, len, 1);
      tmpDummy.updateMatrix();
      beamMatrices.push(tmpDummy.matrix.clone());
      beamColors.push(col);
    });

    worldNodes.forEach((p) => {
      tmpDummy.position.copy(p);
      tmpDummy.quaternion.identity();
      tmpDummy.scale.setScalar(1.5);
      tmpDummy.updateMatrix();
      nodeMatrices.push(tmpDummy.matrix.clone());
      nodeColors.push(col);
    });
  });

  const beamGeo = new THREE.CylinderGeometry(0.32, 0.32, 1, 5);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
    fog: false,
  });
  const beamsMesh = new THREE.InstancedMesh(beamGeo, beamMat, beamMatrices.length);
  beamMatrices.forEach((mat, i) => {
    beamsMesh.setMatrixAt(i, mat);
    beamsMesh.setColorAt(i, beamColors[i]);
  });
  beamsMesh.instanceMatrix.needsUpdate = true;
  if (beamsMesh.instanceColor) beamsMesh.instanceColor.needsUpdate = true;
  beamsMesh.computeBoundingSphere();
  group.add(beamsMesh);
  disposables.push(beamGeo, beamMat);

  const starNodeGeo = new THREE.SphereGeometry(1, 8, 8);
  const starNodeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const starNodesMesh = new THREE.InstancedMesh(starNodeGeo, starNodeMat, nodeMatrices.length);
  nodeMatrices.forEach((mat, i) => {
    starNodesMesh.setMatrixAt(i, mat);
    starNodesMesh.setColorAt(i, nodeColors[i]);
  });
  starNodesMesh.instanceMatrix.needsUpdate = true;
  if (starNodesMesh.instanceColor) starNodesMesh.instanceColor.needsUpdate = true;
  starNodesMesh.computeBoundingSphere();
  group.add(starNodesMesh);
  disposables.push(starNodeGeo, starNodeMat);

  // Full Moon with soft outer glow
  const moonGeo = new THREE.SphereGeometry(11, 24, 20);
  const moonMat = new THREE.MeshBasicMaterial({ color: '#fef9c3', fog: false });
  const moonMesh = new THREE.Mesh(moonGeo, moonMat);
  moonMesh.position.set(140, 44, -172);
  group.add(moonMesh);

  const haloGeo = new THREE.SphereGeometry(17.5, 20, 16);
  const haloMat = new THREE.MeshBasicMaterial({
    color: '#fef08a',
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    fog: false,
  });
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.position.copy(moonMesh.position);
  group.add(haloMesh);
  disposables.push(moonGeo, moonMat, haloGeo, haloMat);

  return { skyDomeMat: domeMat, starMat, beamMat };
}

function buildDayCoastalSky(group: THREE.Group, disposables: Array<{ dispose: () => void }>) {
  const domeTex = createDayDomeTexture();
  const domeGeo = new THREE.SphereGeometry(300, 32, 20);
  const domeMat = new THREE.MeshBasicMaterial({
    map: domeTex,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(domeGeo, domeMat));
  disposables.push(domeTex, domeGeo, domeMat);

  // Warm stylized sun disc + soft halo
  const sunGeo = new THREE.SphereGeometry(12, 20, 16);
  const sunMat = new THREE.MeshBasicMaterial({ color: '#fef08a', fog: false });
  const sunMesh = new THREE.Mesh(sunGeo, sunMat);
  sunMesh.position.set(-145, 58, -175);
  group.add(sunMesh);

  const sunHaloGeo = new THREE.SphereGeometry(20, 20, 16);
  const sunHaloMat = new THREE.MeshBasicMaterial({
    color: '#fde047',
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    fog: false,
  });
  const sunHalo = new THREE.Mesh(sunHaloGeo, sunHaloMat);
  sunHalo.position.copy(sunMesh.position);
  group.add(sunHalo);
  disposables.push(sunGeo, sunMat, sunHaloGeo, sunHaloMat);

  return { skyDomeMat: domeMat, sunMat };
}

function smoothstepRange(edge0: number, edge1: number, value: number): number {
  const t = THREE.MathUtils.clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function buildBiomeScenery(
  track: TrackDef,
  group: THREE.Group,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  isTouchDevice: boolean,
  disposables: Array<{ dispose: () => void }>,
): {
  waterMat: THREE.MeshStandardMaterial | null;
  coastalWater: Water | null;
  ferrisWheel: THREE.Group | null;
  skyDomeMat: THREE.MeshBasicMaterial;
  starMat: THREE.PointsMaterial | null;
  beamMat: THREE.MeshBasicMaterial | null;
  sunMat: THREE.MeshBasicMaterial | null;
  updateTerrainLod: (camera: THREE.Camera, secondaryCamera?: THREE.Camera) => void;
  updateWaterCaustics: (time: number) => void;
} {
  const isNight = track.biome === 'starry_night';
  const biomeArt = getBiomeArtProfile(track.biome);
  const samples = track.samples;
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const pbrOpts = { anisotropy: maxAnisotropy, lowQuality: isSoftwareGl };
  const reducedPropBudget = isSoftwareGl || isTouchDevice;
  const waterCausticsControllers: WaterCausticsController[] = [];

  const landscapeStyle = track.landscapeStyle ?? (isNight ? 'misty-highlands' : 'green-meadow');
  const hasRiverChannel = landscapeStyle === 'coastal-river-valley';
  const hasCoastline = track.biome === 'coastal_day';
  const tunnels: TunnelSectionDef[] = track.tunnels ?? [];
  const maxTrackExtent = samples.reduce(
    (max, sample) => Math.max(max, Math.abs(sample.x), Math.abs(sample.z)),
    0,
  );
  const terrainSize = Math.max(580, Math.ceil((maxTrackExtent + 125) / 40) * 80);
  const tunnelSampleCache: Array<{
    sample: (typeof samples)[number];
    tunnel: TunnelSectionDef;
  }> = [];
  for (const tunnel of tunnels) {
    const sampleStep = isSoftwareGl ? 5.5 : 3.5;
    for (let s = tunnel.startS; s <= tunnel.endS; s += sampleStep) {
      tunnelSampleCache.push({ sample: sampleTrackAtS(track, s), tunnel });
    }
    tunnelSampleCache.push({ sample: sampleTrackAtS(track, tunnel.endS), tunnel });
  }

  const nearestTunnelSample = (x: number, z: number) => {
    let nearest: (typeof tunnelSampleCache)[number] | null = null;
    let nearestDistance = Infinity;
    for (const entry of tunnelSampleCache) {
      const dx = entry.sample.x - x;
      const dz = entry.sample.z - z;
      const distance = Math.hypot(dx, dz);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = entry;
      }
    }
    return nearest ? { ...nearest, distance: nearestDistance } : null;
  };
  const isTunnelVoid = (x: number, z: number): boolean => {
    const nearest = nearestTunnelSample(x, z);
    return Boolean(nearest && nearest.distance < nearest.tunnel.halfWidth + 3.4);
  };

  // The river is a defining feature of Pista Naranja, not a generic prop
  // repeated across every coastal and night circuit.
  const riverCurve = new THREE.CatmullRomCurve3(
    RIVER_CENTERLINE_POINTS.map((point) => new THREE.Vector3(point.x, 0, point.z)),
  );
  const riverPathSamples = hasRiverChannel ? riverCurve.getSpacedPoints(128) : [];
  const tunnelAwareTrackSamples = tunnels.length > 0
    ? samples.filter((sample) =>
        !tunnels.some((tunnel) => sample.s >= tunnel.startS && sample.s <= tunnel.endS),
      )
    : samples;
  const terrainOptions = {
    isNight,
    landscapeStyle,
    trackSamples: tunnelAwareTrackSamples,
    trackHalfWidth: track.halfWidth,
    mapSize: terrainSize,
  };
  const baseTerrainHeightAt = (x: number, z: number): number =>
    sampleTrackAwareTerrainHeight(x, z, terrainOptions);
  const terrainHeightAt = (x: number, z: number): number => {
    const baseHeight = sampleTrackAwareTerrainHeight(x, z, terrainOptions);
    let height = baseHeight;
    const nearest = nearestTunnelSample(x, z);
    if (nearest) {
      const hillBlend =
        1 - smoothstepRange(
          nearest.tunnel.halfWidth + 2,
          nearest.tunnel.mountainRadius,
          nearest.distance,
        );
      const mountainCrest =
        nearest.sample.y + nearest.tunnel.height + 8.5;
      height += Math.max(0, mountainCrest - height) * hillBlend;
    }
    if (hasRiverChannel) {
      const riverDistance = getDistanceToRiverPath(x, z, riverPathSamples);
      height = getRiverChannelTerrainHeight(height, x, riverDistance, isNight, z);
    }
    return height;
  };

  const isClearOfTrack = (x: number, z: number, minClearance: number): boolean => {
    const cSq = minClearance * minClearance;
    for (let i = 0; i < samples.length; i += 4) {
      const s = samples[i];
      const dx = s.x - x;
      const dz = s.z - z;
      if (dx * dx + dz * dz < cSq) return false;
    }
    return true;
  };
  const addPolyHavenScatter = (assetId: string, count: number, targetHeight: number, seed: number) => {
    const placements: Array<{ x: number; z: number; yaw: number; scale: number }> = [];
    for (let idx = 0; idx < count * 3 && placements.length < count; idx++) {
      const angle = (idx + seed * 0.13) * 2.399963;
      const radius = maxTrackExtent + 28 + (idx % 4) * 13;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (!isClearOfTrack(x, z, track.halfWidth + 16)) continue;
      placements.push({
        x, z,
        yaw: pseudoRand(seed + idx * 11) * Math.PI * 2,
        scale: 0.82 + pseudoRand(seed + idx * 19) * 0.42,
      });
    }
    if (placements.length === 0) return;
    void loadPolyHavenModel(assetId).then((template) => {
      if (!template || group.userData.turboDisposed) return;
      placements.forEach((placement) => {
        const model = template.clone(true);
        model.position.set(0, 0, 0);
        model.rotation.set(0, placement.yaw, 0);
        model.scale.setScalar(1);
        model.updateMatrixWorld(true);
        const sourceBounds = new THREE.Box3().setFromObject(model);
        const sourceSize = sourceBounds.getSize(new THREE.Vector3());
        const scale = (targetHeight * placement.scale) / Math.max(sourceSize.y, 0.001);
        model.scale.setScalar(scale);
        model.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(model);
        model.position.set(placement.x, terrainHeightAt(placement.x, placement.z) - bounds.min.y, placement.z);
        model.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            object.castShadow = !isSoftwareGl;
            object.receiveShadow = true;
          }
        });
        group.add(model);
      });
    });
  };

  let skyDomeMat: THREE.MeshBasicMaterial;
  let starMat: THREE.PointsMaterial | null = null;
  let beamMat: THREE.MeshBasicMaterial | null = null;
  let sunMat: THREE.MeshBasicMaterial | null = null;

  if (isNight) {
    const nightSky = buildStarryNightSky(group, disposables);
    skyDomeMat = nightSky.skyDomeMat;
    starMat = nightSky.starMat;
    beamMat = nightSky.beamMat;
  } else {
    const daySky = buildDayCoastalSky(group, disposables);
    skyDomeMat = daySky.skyDomeMat;
    sunMat = daySky.sunMat;
  }

  // 1. Camera-adaptive terrain sectors. Each sector keeps high/medium/low
  // geometry variants; the nearest camera chooses which one is rendered.
  // During local split-screen both cameras contribute to the nearest distance.
  const terrainSet = getTerrainMaps(track.biome, pbrOpts);
  const sectorCount = 4;
  const sectorSize = terrainSize / sectorCount;
  const sectorHalf = sectorSize * 0.5;
  const terrainRockSet = getSurfaceMaps('rock', track.biome, pbrOpts);
  const terrainBankSet = getSurfaceMaps('sand', track.biome, pbrOpts);
  const terrainMat = new THREE.MeshStandardMaterial({
    color: biomeArt.terrainTint,
    map: terrainSet.map,
    normalMap: terrainSet.normalMap,
    roughnessMap: terrainSet.roughnessMap,
    aoMap: terrainSet.aoMap,
    aoMapIntensity: terrainSet.aoMap ? 0.72 : 1,
    normalScale: new THREE.Vector2(terrainSet.normalScale, terrainSet.normalScale),
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
  });

  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTerrainRockMap = { value: terrainRockSet.map };
    shader.uniforms.uTerrainBankMap = { value: terrainBankSet.map };
    shader.uniforms.uTerrainRockRoughness = { value: terrainRockSet.roughnessMap };
    shader.uniforms.uTerrainBankRoughness = { value: terrainBankSet.roughnessMap };

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
attribute vec2 terrainBlend;
varying vec2 vTurboTerrainBlend;
varying vec3 vTurboTerrainWorldPosition;
varying vec3 vTurboTerrainWorldNormal;`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
vTurboTerrainBlend = terrainBlend;
vTurboTerrainWorldPosition = worldPosition.xyz;
vTurboTerrainWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
uniform sampler2D uTerrainRockMap;
uniform sampler2D uTerrainBankMap;
uniform sampler2D uTerrainRockRoughness;
uniform sampler2D uTerrainBankRoughness;
varying vec2 vTurboTerrainBlend;
varying vec3 vTurboTerrainWorldPosition;
varying vec3 vTurboTerrainWorldNormal;`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
vec2 turboTerrainUv = vTurboTerrainWorldPosition.xz * 0.038;
vec3 turboRockColor = pow( texture2D( uTerrainRockMap, turboTerrainUv ).rgb, vec3( 2.2 ) );
vec3 turboBankColor = pow( texture2D( uTerrainBankMap, turboTerrainUv * 0.72 ).rgb, vec3( 2.2 ) );
float turboSteepness = 1.0 - clamp( vTurboTerrainWorldNormal.y, 0.0, 1.0 );
float turboRockMask = max( vTurboTerrainBlend.x, smoothstep( 0.24, 0.58, turboSteepness ) * 0.82 );
float turboBankMask = vTurboTerrainBlend.y * 0.78;
diffuseColor.rgb = mix( diffuseColor.rgb, turboRockColor, clamp( turboRockMask, 0.0, 0.82 ) );
diffuseColor.rgb = mix( diffuseColor.rgb, turboBankColor, clamp( turboBankMask, 0.0, 0.78 ) );`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
float turboRockRoughness = texture2D( uTerrainRockRoughness, turboTerrainUv ).g;
float turboBankRoughness = texture2D( uTerrainBankRoughness, turboTerrainUv * 0.72 ).g;
float turboSurfaceBlend = clamp( max( turboRockMask, turboBankMask ), 0.0, 0.9 );
roughnessFactor = mix( roughnessFactor, mix( turboRockRoughness, turboBankRoughness, turboBankMask ), turboSurfaceBlend );`,
    );
  };
  terrainMat.customProgramCacheKey = () => 'turbodash-terrain-layers-v1';
  terrainMat.needsUpdate = true;

  interface TerrainSectorRuntime {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    hasRiverChannel: boolean;
    currentTier: TerrainLodTier;
    meshes: Partial<Record<TerrainLodTier, THREE.Mesh>>;
  }
  const terrainSectors: TerrainSectorRuntime[] = [];

  const buildTerrainSector = (
    centerX: number,
    centerZ: number,
    segments: number,
  ): THREE.BufferGeometry => {
    const geometry = new THREE.BufferGeometry();
    const positions: number[] = [];
    const uvs: number[] = [];
    const terrainBlends: number[] = [];
    const indices: number[] = [];
    const rowSize = segments + 1;
    const skirtDepth = 8;

    const addVertex = (worldX: number, worldZ: number, y: number): number => {
      const index = positions.length / 3;
      positions.push(worldX - centerX, y, worldZ - centerZ);
      // Preserve one continuous texture scale across sector boundaries.
      uvs.push(
        (worldX + terrainSize * 0.5) / terrainSize,
        (terrainSize * 0.5 - worldZ) / terrainSize,
      );
      terrainBlends.push(0, 0);
      return index;
    };

    for (let zIndex = 0; zIndex <= segments; zIndex++) {
      const localZ = -sectorHalf + (zIndex / segments) * sectorSize;
      const worldZ = centerZ + localZ;
      for (let xIndex = 0; xIndex <= segments; xIndex++) {
        const localX = -sectorHalf + (xIndex / segments) * sectorSize;
        const worldX = centerX + localX;
        const height = terrainHeightAt(worldX, worldZ);
        addVertex(worldX, worldZ, height);
      }
    }

    for (let zIndex = 0; zIndex < segments; zIndex++) {
      for (let xIndex = 0; xIndex < segments; xIndex++) {
        const cellX = centerX + (-sectorHalf + ((xIndex + 0.5) / segments) * sectorSize);
        const cellZ = centerZ + (-sectorHalf + ((zIndex + 0.5) / segments) * sectorSize);
        if (isTunnelVoid(cellX, cellZ)) continue;
        const a = zIndex * rowSize + xIndex;
        const b = (zIndex + 1) * rowSize + xIndex;
        const c = b + 1;
        const d = a + 1;
        // Winding produces upward-facing triangles in world space.
        indices.push(a, b, c, a, c, d);
      }
    }

    const addSkirt = (edgeIndices: number[], reverse: boolean) => {
      // Duplicate the upper edge so wall normals remain independent from the
      // terrain surface normals at the same positions.
      const upperIndices = edgeIndices.map((topIndex) => {
        const source = topIndex * 3;
        const uvSource = topIndex * 2;
        const upper = positions.length / 3;
        positions.push(positions[source], positions[source + 1], positions[source + 2]);
        uvs.push(uvs[uvSource], uvs[uvSource + 1]);
        terrainBlends.push(terrainBlends[topIndex * 2], terrainBlends[topIndex * 2 + 1]);
        return upper;
      });
      const lowerIndices = upperIndices.map((upperIndex) => {
        const source = upperIndex * 3;
        const uvSource = upperIndex * 2;
        const lower = positions.length / 3;
        positions.push(positions[source], positions[source + 1] - skirtDepth, positions[source + 2]);
        uvs.push(uvs[uvSource], uvs[uvSource + 1]);
        terrainBlends.push(terrainBlends[upperIndex * 2], terrainBlends[upperIndex * 2 + 1]);
        return lower;
      });
      for (let i = 0; i < edgeIndices.length - 1; i++) {
        const topA = upperIndices[i];
        const topB = upperIndices[i + 1];
        const lowA = lowerIndices[i];
        const lowB = lowerIndices[i + 1];
        if (reverse) indices.push(topA, lowA, topB, topB, lowA, lowB);
        else indices.push(topA, topB, lowB, topA, lowB, lowA);
      }
    };

    // Skirts mask small interpolation gaps between adjacent LOD resolutions.
    addSkirt(Array.from({ length: rowSize }, (_, i) => i), false); // north
    addSkirt(Array.from({ length: rowSize }, (_, i) => segments * rowSize + i), true); // south
    addSkirt(Array.from({ length: rowSize }, (_, i) => i * rowSize), true); // west
    addSkirt(Array.from({ length: rowSize }, (_, i) => i * rowSize + segments), false); // east

    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('uv2', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    // The same finite differences drive both smooth normals and material
    // masks, keeping rock and damp-soil transitions consistent across LODs.
    const normalValues = geometry.attributes.normal;
    const normalStep = 1.5;
    const normal = new THREE.Vector3();
    for (let zIndex = 0; zIndex <= segments; zIndex++) {
      const worldZ = centerZ - sectorHalf + (zIndex / segments) * sectorSize;
      for (let xIndex = 0; xIndex <= segments; xIndex++) {
        const worldX = centerX - sectorHalf + (xIndex / segments) * sectorSize;
        const left = terrainHeightAt(worldX - normalStep, worldZ);
        const right = terrainHeightAt(worldX + normalStep, worldZ);
        const north = terrainHeightAt(worldX, worldZ - normalStep);
        const south = terrainHeightAt(worldX, worldZ + normalStep);
        normal.set(left - right, normalStep * 2, north - south).normalize();
        const vertexIndex = zIndex * rowSize + xIndex;
        normalValues.setXYZ(vertexIndex, normal.x, normal.y, normal.z);

        const slope = Math.hypot(right - left, south - north) / (normalStep * 2);
        const riverDistance = hasRiverChannel
          ? getDistanceToRiverPath(worldX, worldZ, riverPathSamples)
          : Infinity;
        const blend = getTerrainSurfaceBlend(slope, riverDistance, hasRiverChannel);
        const shoreDistance = worldX - getCoastalShorelineX(worldZ);
        const beachBand =
          hasCoastline
            ? smoothstepRange(-42, -28, shoreDistance) *
              (1 - smoothstepRange(-14, -2, shoreDistance))
            : 0;
        terrainBlends[vertexIndex * 2] = blend.rock;
        terrainBlends[vertexIndex * 2 + 1] = Math.max(blend.dampBank, beachBand);
      }
    }
    normalValues.needsUpdate = true;
    geometry.setAttribute('terrainBlend', new THREE.Float32BufferAttribute(terrainBlends, 2));
    geometry.computeBoundingSphere();
    return geometry;
  };

  for (let sectorZ = 0; sectorZ < sectorCount; sectorZ++) {
    for (let sectorX = 0; sectorX < sectorCount; sectorX++) {
      const centerX = -terrainSize * 0.5 + (sectorX + 0.5) * sectorSize;
      const centerZ = -terrainSize * 0.5 + (sectorZ + 0.5) * sectorSize;
      const minX = centerX - sectorHalf;
      const maxX = centerX + sectorHalf;
      const minZ = centerZ - sectorHalf;
      const maxZ = centerZ + sectorHalf;
      const sectorHasRiverChannel = hasRiverChannel && riverPathSamples.some((point) => {
        const dx = Math.max(minX - point.x, 0, point.x - maxX);
        const dz = Math.max(minZ - point.z, 0, point.z - maxZ);
        return Math.hypot(dx, dz) <= RIVER_TERRAIN_BANK_HALF_WIDTH + 4;
      });
      const meshes: Partial<Record<TerrainLodTier, THREE.Mesh>> = {};
      const initialTier: TerrainLodTier = 'medium';
      const tiers: TerrainLodTier[] = ['high', 'medium', 'low'];

      for (const tier of tiers) {
        const geometry = buildTerrainSector(centerX, centerZ, getTerrainLodSegments(tier, isSoftwareGl));
        const mesh = new THREE.Mesh(geometry, terrainMat);
        mesh.position.set(centerX, 0, centerZ);
        mesh.receiveShadow = true;
        mesh.visible = tier === initialTier;
        group.add(mesh);
        meshes[tier] = mesh;
        disposables.push(geometry);
      }

      terrainSectors.push({ minX, maxX, minZ, maxZ, hasRiverChannel: sectorHasRiverChannel, currentTier: initialTier, meshes });
    }
  }
  // The terrain surface is opened above each tunnel route. A separate
  // one-sided mountain cap closes that opening from above, while the arched
  // interior shell remains visible from the racing line below the cap.
  if (tunnels.length > 0) {
    const capPositions: number[] = [];
    const capUvs: number[] = [];
    const capIndices: number[] = [];
    const capBlends: number[] = [];
    const capRows: Array<{ sample: (typeof samples)[number]; tunnel: TunnelSectionDef }> = [];
    for (const tunnel of tunnels) {
      const count = Math.max(12, Math.ceil((tunnel.endS - tunnel.startS) / (isSoftwareGl ? 5 : 3.5)));
      for (let i = 0; i <= count; i++) {
        const s = tunnel.startS + ((tunnel.endS - tunnel.startS) * i) / count;
        capRows.push({ sample: sampleTrackAtS(track, s), tunnel });
      }
    }
    const capColumns = 8;
    const capRowSize = capColumns + 1;
    capRows.forEach(({ sample, tunnel }) => {
      const roofHalfWidth = tunnel.halfWidth + 3.4;
      const roofHeight = sample.y + tunnel.height + 8.5;
      for (let column = 0; column <= capColumns; column++) {
        const lateral = -roofHalfWidth + (column / capColumns) * roofHalfWidth * 2;
        const x = sample.x + sample.rx * lateral;
        const z = sample.z + sample.rz * lateral;
        capPositions.push(x, roofHeight, z);
        capUvs.push((x + terrainSize * 0.5) / terrainSize, (terrainSize * 0.5 - z) / terrainSize);
        capBlends.push(0.18, 0);
      }
    });
    for (let row = 0; row < capRows.length - 1; row++) {
      for (let column = 0; column < capColumns; column++) {
        const a = row * capRowSize + column;
        const b = (row + 1) * capRowSize + column;
        const cc = b + 1;
        const d = a + 1;
        // Reversed winding keeps the mountain cap visible from above only.
        capIndices.push(a, cc, b, a, d, cc);
      }
    }
    const capGeo = new THREE.BufferGeometry();
    capGeo.setAttribute('position', new THREE.Float32BufferAttribute(capPositions, 3));
    capGeo.setAttribute('uv', new THREE.Float32BufferAttribute(capUvs, 2));
    capGeo.setAttribute('uv2', new THREE.Float32BufferAttribute(capUvs, 2));
    capGeo.setAttribute('terrainBlend', new THREE.Float32BufferAttribute(capBlends, 2));
    capGeo.setIndex(capIndices);
    capGeo.computeVertexNormals();
    const capMesh = new THREE.Mesh(capGeo, terrainMat);
    capMesh.receiveShadow = true;
    capMesh.castShadow = !isSoftwareGl;
    group.add(capMesh);
    disposables.push(capGeo);

    const tunnelInteriorMat = new THREE.MeshStandardMaterial({
      color: track.biome === 'volcanic_dusk' ? '#4a3034' :
        track.biome === 'alpine_snow' ? '#596d7b' : '#263344',
      emissive: track.biome === 'volcanic_dusk' ? '#3a1714' : '#0a1726',
      emissiveIntensity: 0.26,
      roughness: 0.92,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const tunnelRibMat = new THREE.MeshBasicMaterial({ color: track.accentHex });
    disposables.push(tunnelInteriorMat, tunnelRibMat);

    for (const tunnel of tunnels) {
      const longitudinalSegments = Math.max(14, Math.ceil((tunnel.endS - tunnel.startS) / 3.2));
      const angularSegments = 20;
      const positions: number[] = [];
      const indices: number[] = [];
      for (let row = 0; row <= longitudinalSegments; row++) {
        const s = tunnel.startS + ((tunnel.endS - tunnel.startS) * row) / longitudinalSegments;
        const sample = sampleTrackAtS(track, s);
        for (let column = 0; column <= angularSegments; column++) {
          const angle = (column / angularSegments) * Math.PI;
          const lateral = Math.cos(angle) * (tunnel.halfWidth + 0.25);
          const height = Math.sin(angle) * tunnel.height;
          positions.push(
            sample.x + sample.rx * lateral,
            sample.y + height,
            sample.z + sample.rz * lateral,
          );
        }
      }
      const rowSize = angularSegments + 1;
      for (let row = 0; row < longitudinalSegments; row++) {
        for (let column = 0; column < angularSegments; column++) {
          const a = row * rowSize + column;
          const b = (row + 1) * rowSize + column;
          const cc = b + 1;
          const d = a + 1;
          indices.push(a, b, cc, a, cc, d);
        }
      }
      const tunnelGeo = new THREE.BufferGeometry();
      tunnelGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      tunnelGeo.setIndex(indices);
      tunnelGeo.computeVertexNormals();
      const tunnelMesh = new THREE.Mesh(tunnelGeo, tunnelInteriorMat);
      tunnelMesh.receiveShadow = true;
      tunnelMesh.castShadow = !isSoftwareGl;
      group.add(tunnelMesh);
      disposables.push(tunnelGeo);

      // A subtle neon ceiling strip helps the player read tunnel depth.
      const lampGeo = new THREE.BoxGeometry(0.34, 0.16, tunnel.halfWidth * 1.45);
      const lampMat = new THREE.MeshBasicMaterial({ color: track.accentHex });
      disposables.push(lampGeo, lampMat);
      for (let s = tunnel.startS + 8; s < tunnel.endS; s += 12) {
        const sample = sampleTrackAtS(track, s);
        const lamp = new THREE.Mesh(lampGeo, lampMat);
        lamp.position.set(sample.x, sample.y + tunnel.height - 0.45, sample.z);
        lamp.rotation.y = Math.atan2(sample.tx, sample.tz);
        group.add(lamp);
      }
    }
  }
  disposables.push(terrainMat);

  const updateTerrainLod = (camera: THREE.Camera, secondaryCamera?: THREE.Camera) => {
    const cameraA = camera.position;
    const cameraB = secondaryCamera?.position;
    for (const sector of terrainSectors) {
      const dxA = Math.max(sector.minX - cameraA.x, 0, cameraA.x - sector.maxX);
      const dzA = Math.max(sector.minZ - cameraA.z, 0, cameraA.z - sector.maxZ);
      const primaryDistance = Math.hypot(dxA, dzA);
      let nearestDistance = primaryDistance;
      if (cameraB) {
        const dxB = Math.max(sector.minX - cameraB.x, 0, cameraB.x - sector.maxX);
        const dzB = Math.max(sector.minZ - cameraB.z, 0, cameraB.z - sector.maxZ);
        nearestDistance = Math.min(nearestDistance, Math.hypot(dxB, dzB));
      }
      const selectedTier = chooseTerrainLodTier(nearestDistance, sector.currentTier);
      // Keep the river valley at least medium detail, even when it is far
      // from both cameras, so its banks do not collapse into large triangles.
      const nextTier = sector.hasRiverChannel && selectedTier === 'low' ? 'medium' : selectedTier;
      if (nextTier === sector.currentTier) continue;
      const previousMesh = sector.meshes[sector.currentTier];
      const nextMesh = sector.meshes[nextTier];
      if (!nextMesh) continue;
      if (previousMesh) previousMesh.visible = false;
      nextMesh.visible = true;
      sector.currentTier = nextTier;
    }
  };

  // 2. Flowing River & Coastal Sea + Tropical Islands & Lighthouse
  const waterSet = getWaterMaps(track.biome, pbrOpts);

  // Keep a lightweight PBR water material for the coastal fallback; the
  // curved river geometry is only present on the coastal-river-valley track.
  const riverNormalMap = waterSet.normalMap.clone();
  riverNormalMap.repeat.set(1, 1);
  const waterMat = new THREE.MeshStandardMaterial({
    normalMap: riverNormalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    // Vertex colors describe the shallow-to-deep water gradient.
    color: '#ffffff',
    roughness: 0.48,
    metalness: isNight ? 0.12 : 0.04,
    emissive: isNight ? '#073c68' : '#07506b',
    emissiveIntensity: isNight ? 0.1 : 0.02,
    vertexColors: true,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
    // Keep the river surface one-sided so a camera below water does not see
    // a full-screen sheet from the underside.
    side: THREE.FrontSide,
  });

  if (hasRiverChannel) {
    const riverBedSet = getSurfaceMaps('sand', track.biome, pbrOpts);
    const riverBedMap = riverBedSet.map.clone();
    const riverBedNormalMap = riverBedSet.normalMap.clone();
    const riverBedRoughnessMap = riverBedSet.roughnessMap.clone();
    riverBedMap.repeat.set(1, 1);
    riverBedNormalMap.repeat.set(1, 1);
    riverBedRoughnessMap.repeat.set(1, 1);

    const riverBedGeo = buildRiverBedGeometry(
      riverCurve,
      baseTerrainHeightAt,
      isSoftwareGl ? 144 : 208,
      isNight,
    );
    const riverBedMat = new THREE.MeshStandardMaterial({
      map: riverBedMap,
      normalMap: riverBedNormalMap,
      roughnessMap: riverBedRoughnessMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      color: isNight ? '#6b88a2' : '#d3c18c',
      roughness: 0.96,
      metalness: 0,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const riverBedMesh = new THREE.Mesh(riverBedGeo, riverBedMat);
    riverBedMesh.renderOrder = 1;
    riverBedMesh.receiveShadow = true;
    group.add(riverBedMesh);
    disposables.push(riverBedGeo, riverBedMap, riverBedNormalMap, riverBedRoughnessMap, riverBedMat);

    const riverGeo = buildRiverSurfaceGeometry(
      riverCurve,
      isSoftwareGl ? 144 : 208,
      isNight,
      baseTerrainHeightAt,
    );
    const riverMesh = new THREE.Mesh(riverGeo, waterMat);
    riverMesh.renderOrder = 2;
    riverMesh.receiveShadow = true;
    group.add(riverMesh);
    disposables.push(riverGeo);
  }
  disposables.push(riverNormalMap, waterMat);

  let coastalWater: Water | null = null;
  if (hasCoastline) {
    const sandSet = getSurfaceMaps('sand', track.biome, pbrOpts);
    const islandSet = getSurfaceMaps('island', track.biome, pbrOpts);
    const seaGeo = buildCoastalSeaGeometry(isTouchDevice ? 40 : 72, isTouchDevice ? 60 : 96);
    if (!isSoftwareGl) {
      // Water's built-in mirror camera recalculates the planar reflection
      // before each view render, so P1 and P2 receive their own reflection.
      const reflectionResolution = isTouchDevice ? 128 : 256;
      coastalWater = new Water(seaGeo, {
        textureWidth: reflectionResolution,
        textureHeight: reflectionResolution,
        clipBias: 0.003,
        alpha: 0.84,
        waterNormals: waterSet.normalMap,
        sunDirection: new THREE.Vector3(-145, 58, -175).normalize(),
        sunColor: '#fff3d6',
        waterColor: '#087cae',
        distortionScale: isTouchDevice ? 3.0 : 4.2,
        // Render the water surface from above; inspection cameras below the
        // sea level should see the underwater scene, not the underside as a
        // translucent blue ceiling.
        side: THREE.FrontSide,
        fog: true,
      });
      coastalWater.rotation.x = -Math.PI / 2;
      coastalWater.position.set(225, COASTAL_WATER_LEVEL, 0);
      coastalWater.receiveShadow = true;
      const waterShader = coastalWater.material as THREE.ShaderMaterial;
      if (waterShader.uniforms.size) waterShader.uniforms.size.value = 0.9;
      if (waterShader.uniforms.alpha) waterShader.uniforms.alpha.value = 0.84;
      waterShader.transparent = true;
      waterShader.depthWrite = false;

      // Water performs an internal render for every active camera. Preserve
      // the caller viewport/scissor around that pass so P1/P2 stay isolated.
      const renderWaterReflection = coastalWater.onBeforeRender.bind(coastalWater);
      coastalWater.onBeforeRender = (renderer, renderScene, renderCamera, geometry, material, renderGroup) => {
        const viewport = renderer.getViewport(new THREE.Vector4());
        const scissor = renderer.getScissor(new THREE.Vector4());
        const scissorTest = renderer.getScissorTest();
        renderer.setScissorTest(false);
        renderWaterReflection(renderer, renderScene, renderCamera, geometry, material, renderGroup);
        renderer.setViewport(viewport);
        renderer.setScissor(scissor);
        renderer.setScissorTest(scissorTest);
      };

      group.add(coastalWater);
      disposables.push(coastalWater);
    } else {
      // Preserve a lightweight translucent sea on software renderers.
      seaGeo.rotateX(-Math.PI / 2);
      const fallbackSeaMat = waterMat.clone();
      fallbackSeaMat.color.set('#087cae');
      fallbackSeaMat.transparent = true;
      fallbackSeaMat.opacity = 0.84;
      fallbackSeaMat.depthWrite = false;
      const seaMesh = new THREE.Mesh(seaGeo, fallbackSeaMat);
      seaMesh.position.set(225, COASTAL_WATER_LEVEL, 0);
      group.add(seaMesh);
      disposables.push(fallbackSeaMat);
    }
    disposables.push(seaGeo);

    // A shallow sand seabed lets the coastal water reveal depth and gives
    // the caustics a receiving surface below the transparent water plane.
    const seaBedGeo = buildCoastalSeaGeometry(isTouchDevice ? 40 : 72, isTouchDevice ? 60 : 96);
    seaBedGeo.rotateX(-Math.PI / 2);
    const seaBedMat = new THREE.MeshStandardMaterial({
      map: sandSet.map,
      normalMap: sandSet.normalMap,
      roughnessMap: sandSet.roughnessMap,
      normalScale: new THREE.Vector2(sandSet.normalScale, sandSet.normalScale),
      color: '#a69a73',
      roughness: 1,
      metalness: 0,
    });
    waterCausticsControllers.push(
      applyShallowWaterCaustics(seaBedMat, isTouchDevice ? 0.62 : 0.78),
    );
    const seaBedMesh = new THREE.Mesh(seaBedGeo, seaBedMat);
    seaBedMesh.position.set(225, -0.42, 0);
    seaBedMesh.receiveShadow = true;
    group.add(seaBedMesh);
    disposables.push(seaBedGeo, seaBedMat);

    const beachGeo = buildCoastalBeachGeometry(
      (x, z) => terrainHeightAt(x, z),
      40,
      isTouchDevice ? 5 : 8,
      isTouchDevice ? 60 : 96,
    );
    const beachMat = new THREE.MeshStandardMaterial({
      map: sandSet.map,
      normalMap: sandSet.normalMap,
      roughnessMap: sandSet.roughnessMap,
      normalScale: new THREE.Vector2(sandSet.normalScale, sandSet.normalScale),
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
    });
    waterCausticsControllers.push(
      applyShallowWaterCaustics(beachMat, isTouchDevice ? 0.48 : 0.62),
    );
    const beachMesh = new THREE.Mesh(beachGeo, beachMat);
    // The beach vertices are already in world X/Z and conform to terrain height.
    beachMesh.position.set(0, 0, 0);
    beachMesh.receiveShadow = true;
    group.add(beachMesh);
    disposables.push(beachGeo, beachMat);

    // Coastal Islands & Red/White Striped Lighthouse in the Bay
    const islandGeo = new THREE.ConeGeometry(26, 14, 10);
    const islandMat = new THREE.MeshStandardMaterial({
      map: islandSet.map,
      normalMap: islandSet.normalMap,
      roughnessMap: islandSet.roughnessMap,
      normalScale: new THREE.Vector2(islandSet.normalScale, islandSet.normalScale),
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
    });
    const sandBaseMat = new THREE.MeshStandardMaterial({
      map: sandSet.map,
      normalMap: sandSet.normalMap,
      roughnessMap: sandSet.roughnessMap,
      normalScale: new THREE.Vector2(sandSet.normalScale, sandSet.normalScale),
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
    });
    const sandBaseGeo = new THREE.CylinderGeometry(28, 32, 2.4, 12);

    [
      { x: 175, z: -55, s: 1.0 },
      { x: 205, z: 62, s: 1.35 },
    ].forEach((isl) => {
      const base = new THREE.Mesh(sandBaseGeo, sandBaseMat);
      base.position.set(isl.x, 0.8, isl.z);
      base.scale.setScalar(isl.s);
      const peak = new THREE.Mesh(islandGeo, islandMat);
      peak.position.set(isl.x, 7.2 * isl.s, isl.z);
      peak.scale.setScalar(isl.s);
      group.add(base, peak);
    });
    disposables.push(islandGeo, islandMat, sandBaseMat, sandBaseGeo);

    // Striped Coastal Lighthouse on northern island
    const lhWhiteMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.45 });
    const lhRedMat = new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.45 });
    const lhGlowMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
    const lhGroup = new THREE.Group();
    lhGroup.position.set(175, 13.5, -55);
    const lhBase = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, 5.5, 12), lhWhiteMat);
    lhBase.position.y = 2.75;
    const lhMid = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.2, 5.0, 12), lhRedMat);
    lhMid.position.y = 8.0;
    const lhTop = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 4.0, 12), lhWhiteMat);
    lhTop.position.y = 12.5;
    const lhLamp = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2.2, 12), lhGlowMat);
    lhLamp.position.y = 15.6;
    const lhCap = new THREE.Mesh(new THREE.ConeGeometry(2.0, 2.4, 12), lhRedMat);
    lhCap.position.y = 17.9;
    lhGroup.add(lhBase, lhMid, lhTop, lhLamp, lhCap);
    group.add(lhGroup);
    disposables.push(
      lhWhiteMat,
      lhRedMat,
      lhGlowMat,
      lhBase.geometry,
      lhMid.geometry,
      lhTop.geometry,
      lhLamp.geometry,
      lhCap.geometry,
    );
  }

  // 3. Multi-Tier Stylized Pines + Coastal Palm Trees / Night Bioluminescent Crystals
  const treeCandidates: Array<{ x: number; z: number; scale: number; tint: string }> = [];
  const pinePalette = isNight
    ? ['#0f3d3e', '#134e4a', '#1e3a5f']
    : track.biome === 'alpine_snow'
      ? ['#1e3a5f', '#36566c', '#4b687b']
      : track.biome === 'tropical_dawn'
        ? ['#0f6a43', '#15803d', '#22a45e', '#166534']
        : ['#15803d', '#16a34a', '#22c55e', '#166534'];

  for (let i = 0; i < 165; i++) {
    const angle = i * 2.39996;
    const radius = 26 + Math.sqrt(i) * 14.5;
    const tx = Math.cos(angle) * radius;
    const tz = Math.sin(angle) * radius;
    if (track.biome === 'volcanic_dusk' || track.biome === 'coastal_day' || track.biome === 'tropical_dawn' || track.biome === 'alpine_snow') continue;
    if (!isClearOfTrack(tx, tz, track.halfWidth + 8.5)) continue;
    const distRiverApprox = Math.abs((tz - 0.55 * tx) - 10);
    if (distRiverApprox < 16) continue;

    treeCandidates.push({
      x: tx,
      z: tz,
      scale: 0.8 + ((i * 19) % 10) * 0.06,
      tint: pinePalette[i % pinePalette.length],
    });
  }

  if (treeCandidates.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.42, 0.68, 3.4, 8);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.9 });
    const crown1Geo = new THREE.ConeGeometry(2.8, 4.8, 9);
    const crown2Geo = new THREE.ConeGeometry(2.2, 4.2, 9);
    const crown3Geo = new THREE.ConeGeometry(1.5, 3.4, 9);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCandidates.length);
    const crowns1 = new THREE.InstancedMesh(crown1Geo, crownMat, treeCandidates.length);
    const crowns2 = new THREE.InstancedMesh(crown2Geo, crownMat, treeCandidates.length);
    const crowns3 = new THREE.InstancedMesh(crown3Geo, crownMat, treeCandidates.length);

    treeCandidates.forEach((t, idx) => {
      dummy.rotation.set(0, idx * 0.7, 0);
      dummy.scale.setScalar(t.scale);

      dummy.position.set(t.x, 1.7 * t.scale, t.z);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(t.x, 4.4 * t.scale, t.z);
      dummy.updateMatrix();
      crowns1.setMatrixAt(idx, dummy.matrix);
      crowns1.setColorAt(idx, tmpColor.set(t.tint));

      dummy.position.set(t.x, 6.8 * t.scale, t.z);
      dummy.updateMatrix();
      crowns2.setMatrixAt(idx, dummy.matrix);
      crowns2.setColorAt(idx, tmpColor.set(t.tint));

      dummy.position.set(t.x, 9.0 * t.scale, t.z);
      dummy.updateMatrix();
      crowns3.setMatrixAt(idx, dummy.matrix);
      crowns3.setColorAt(idx, tmpColor.set(t.tint));
    });

    [trunks, crowns1, crowns2, crowns3].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
      m.castShadow = !isSoftwareGl;
      m.receiveShadow = true;
      group.add(m);
    });
    disposables.push(trunkGeo, trunkMat, crown1Geo, crown2Geo, crown3Geo, crownMat);
  }

  // 3b. Trackside illuminated markers: clearer road edges and stronger night-racing depth.
  if (track.biome === 'tropical_dawn') {
    const canopyGeo = new THREE.SphereGeometry(1, 9, 7);
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#1b7548', roughness: 0.88, vertexColors: true });
    const canopyCount = isSoftwareGl ? 14 : 32;
    const canopy = new THREE.InstancedMesh(canopyGeo, canopyMat, canopyCount);
    const canopyColors = ['#145c3a', '#237d4a', '#328d50', '#0d5135'];
    for (let idx = 0; idx < canopyCount; idx++) {
      const angle = idx * 2.399963;
      const radius = maxTrackExtent + 26 + (idx % 5) * 11;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const groundY = terrainHeightAt(x, z);
      dummy.position.set(x, groundY + 12 + (idx % 4) * 2.2, z);
      dummy.rotation.set((idx % 3 - 1) * 0.08, idx * 0.71, idx % 2 ? 0.08 : -0.08);
      dummy.scale.set(7 + (idx % 3), 2.2 + (idx % 2), 5.5 + (idx % 4) * 0.4);
      dummy.updateMatrix();
      canopy.setMatrixAt(idx, dummy.matrix);
      canopy.setColorAt(idx, tmpColor.set(canopyColors[idx % canopyColors.length]));
    }
    canopy.instanceMatrix.needsUpdate = true;
    if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
    canopy.computeBoundingSphere();
    canopy.castShadow = !isSoftwareGl;
    group.add(canopy);
    disposables.push(canopyGeo, canopyMat);
  }
  // Instanced meshes keep the extra scenery inexpensive on mobile GPUs.
  const markerCount = Math.min(56, Math.floor(samples.length / 7));
  const markerGeo = new THREE.CylinderGeometry(0.16, 0.23, 1.35, 6);
  const markerMat = new THREE.MeshStandardMaterial({
    color: biomeArt.rockTint,
    roughness: 0.72,
    metalness: 0.12,
  });
  const markerGlowGeo = new THREE.SphereGeometry(0.24, 8, 6);
  const markerGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: biomeArt.emissive,
    emissiveIntensity: isNight ? 1.8 : 0.72,
    roughness: 0.35,
  });
  const roadsidePosts = new THREE.InstancedMesh(markerGeo, markerMat, markerCount * 2);
  const roadsideLights = new THREE.InstancedMesh(markerGlowGeo, markerGlowMat, markerCount * 2);
  for (let i = 0; i < markerCount; i++) {
    const sample = samples[Math.floor((i / markerCount) * samples.length)];
    for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
      const side = sideIndex === 0 ? -1 : 1;
      const idx = i * 2 + sideIndex;
      const lateral = side * (track.halfWidth + 2.15);
      const x = sample.x + sample.rx * lateral;
      const y = sample.y + sample.ry * lateral;
      const z = sample.z + sample.rz * lateral;
      dummy.position.set(x, y + 0.68, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      roadsidePosts.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(x, y + 1.42, z);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      roadsideLights.setMatrixAt(idx, dummy.matrix);
    }
  }
  roadsidePosts.instanceMatrix.needsUpdate = true;
  roadsideLights.instanceMatrix.needsUpdate = true;
  roadsidePosts.castShadow = !isSoftwareGl;
  roadsidePosts.receiveShadow = true;
  roadsideLights.frustumCulled = false;
  group.add(roadsidePosts, roadsideLights);
  disposables.push(markerGeo, markerMat, markerGlowGeo, markerGlowMat);

  // Biome-specific scenery silhouettes, instanced to keep draw calls low.
  // Selected Poly Haven CC0 assets add real scanned forms without blocking the renderer.
  if (track.biome === 'tropical_dawn') {
    addPolyHavenScatter('fern_02', reducedPropBudget ? 2 : 7, 3.1, 313);
    addPolyHavenScatter('anthurium_botany_01', reducedPropBudget ? 2 : 5, 2.3, 317);
  } else if (track.biome === 'volcanic_dusk') {
    addPolyHavenScatter('boulder_01', reducedPropBudget ? 1 : 2, 6.5, 809);
  } else if (track.biome === 'alpine_snow') {
    addPolyHavenScatter('boulder_01', reducedPropBudget ? 1 : 2, 5.2, 907);
  } else if (track.biome === 'coastal_day') {
    addPolyHavenScatter('boulder_01', reducedPropBudget ? 1 : 2, 4.2, 211);
  }
  if (track.biome === 'coastal_day' || track.biome === 'tropical_dawn') {
    const palmEntries: Array<{ x: number; z: number; lean: number }> = [];
    const count = track.biome === 'tropical_dawn' ? 34 : 18;
    for (let idx = 0; idx < count; idx++) {
      const angle = idx * 2.399963;
      const radius = 145 + (idx % 5) * 24;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (!isClearOfTrack(x, z, track.halfWidth + 10)) continue;
      palmEntries.push({ x, z, lean: (idx % 2 === 0 ? 1 : -1) * 0.12 });
    }
    if (palmEntries.length > 0) {
      const trunkGeo = new THREE.CylinderGeometry(0.35, 0.55, 8.5, 8);
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.85 });
      const frondGeo = new THREE.ConeGeometry(1.1, 4.8, 5);
      frondGeo.rotateX(Math.PI * 0.42);
      const frondMat = new THREE.MeshStandardMaterial({
        color: track.biome === 'tropical_dawn' ? '#16834b' : '#22c55e',
        roughness: 0.65,
      });
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmEntries.length);
      const fronds = new THREE.InstancedMesh(frondGeo, frondMat, palmEntries.length * 5);
      let frondIndex = 0;
      palmEntries.forEach((entry, idx) => {
        const groundY = terrainHeightAt(entry.x, entry.z);
        dummy.position.set(entry.x, groundY + 4.2, entry.z);
        dummy.rotation.set(0, 0, entry.lean);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);
        for (let f = 0; f < 5; f++) {
          const angle = (f / 5) * Math.PI * 2;
          dummy.position.set(entry.x + Math.cos(angle) * 1.8, groundY + 8.2, entry.z + Math.sin(angle) * 1.8);
          dummy.rotation.set(0, -angle + Math.PI / 2, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          fronds.setMatrixAt(frondIndex++, dummy.matrix);
        }
      });
      [trunks, fronds].forEach((mesh) => {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = true;
        group.add(mesh);
      });
      disposables.push(trunkGeo, trunkMat, frondGeo, frondMat);
    }
  } else if (track.biome === 'alpine_snow') {
    const treeEntries: Array<{ x: number; z: number; height: number }> = [];
    for (let idx = 0; idx < 64; idx++) {
      const angle = idx * 2.399963;
      const radius = 150 + (idx % 8) * 17;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (!isClearOfTrack(x, z, track.halfWidth + 12)) continue;
      treeEntries.push({ x, z, height: 6 + (idx % 5) * 1.4 });
    }
    if (treeEntries.length > 0) {
      const trunkGeo = new THREE.CylinderGeometry(0.28, 0.48, 1, 7);
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#634a3d', roughness: 0.9 });
      const pineGeo = new THREE.ConeGeometry(1, 1, 7);
      const pineMat = new THREE.MeshStandardMaterial({ color: '#28536a', roughness: 0.88 });
      const snowMat = new THREE.MeshStandardMaterial({ color: '#e7f4fb', roughness: 0.82 });
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeEntries.length);
      const pines = new THREE.InstancedMesh(pineGeo, pineMat, treeEntries.length);
      const snowCaps = new THREE.InstancedMesh(pineGeo, snowMat, treeEntries.length);
      treeEntries.forEach((entry, idx) => {
        const groundY = terrainHeightAt(entry.x, entry.z);
        dummy.position.set(entry.x, groundY + entry.height * 0.22, entry.z);
        dummy.scale.set(1, entry.height * 0.44, 1);
        dummy.rotation.set(0, idx * 0.37, 0);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);
        dummy.position.set(entry.x, groundY + entry.height * 0.53, entry.z);
        dummy.scale.set(2.2, entry.height * 0.78, 2.2);
        dummy.updateMatrix();
        pines.setMatrixAt(idx, dummy.matrix);
        dummy.position.y = groundY + entry.height * 0.68;
        dummy.scale.set(1.55, entry.height * 0.55, 1.55);
        dummy.updateMatrix();
        snowCaps.setMatrixAt(idx, dummy.matrix);
      });
      [trunks, pines, snowCaps].forEach((mesh) => {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = true;
        group.add(mesh);
      });
      disposables.push(trunkGeo, trunkMat, pineGeo, pineMat, snowMat);
    }
  } else if (track.biome === 'volcanic_dusk') {
    const basaltEntries: Array<{ x: number; z: number; height: number; radius: number }> = [];
    for (let idx = 0; idx < 58; idx++) {
      const angle = idx * 2.399963;
      const radius = 152 + (idx % 7) * 19;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (!isClearOfTrack(x, z, track.halfWidth + 13)) continue;
      basaltEntries.push({
        x, z,
        height: 7 + (idx % 6) * 2.2,
        radius: 1.4 + (idx % 3) * 0.35,
      });
    }
    if (basaltEntries.length > 0) {
      const basaltGeo = new THREE.CylinderGeometry(0.42, 1, 1, 6);
      const basaltMat = new THREE.MeshStandardMaterial({ color: '#594047', roughness: 0.94, metalness: 0.08 });
      const glowGeo = new THREE.ConeGeometry(0.34, 1, 6);
      const glowMat = new THREE.MeshBasicMaterial({ color: '#f97316' });
      const basalt = new THREE.InstancedMesh(basaltGeo, basaltMat, basaltEntries.length);
      const glow = new THREE.InstancedMesh(glowGeo, glowMat, basaltEntries.length);
      basaltEntries.forEach((entry, idx) => {
        const groundY = terrainHeightAt(entry.x, entry.z);
        dummy.position.set(entry.x, groundY + entry.height * 0.5, entry.z);
        dummy.scale.set(entry.radius, entry.height, entry.radius);
        dummy.rotation.set(0, idx * 0.83, 0);
        dummy.updateMatrix();
        basalt.setMatrixAt(idx, dummy.matrix);
        dummy.position.y = groundY + entry.height * 0.92;
        dummy.scale.set(entry.radius * 0.22, entry.height * 0.12, entry.radius * 0.22);
        dummy.updateMatrix();
        glow.setMatrixAt(idx, dummy.matrix);
      });
      [basalt, glow].forEach((mesh) => {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.castShadow = !isSoftwareGl;
        group.add(mesh);
      });
      disposables.push(basaltGeo, basaltMat, glowGeo, glowMat);
    }
  } else {
    // Glowing Starlight Crystals around the night open field.
    const crystalCoords: Array<[number, number, number, string]> = [];
    const crystalPalette = ['#38bdf8', '#a78bfa', '#22d3ee', '#f472b6'];
    for (let idx = 0; idx < 42; idx++) {
      const angle = idx * 2.17;
      const radius = 36 + Math.sqrt(idx) * 17;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (!isClearOfTrack(x, z, track.halfWidth + 8)) continue;
      if (Math.abs((z - 0.55 * x) - 10) < 16) continue;
      crystalCoords.push([x, z, 1 + (idx % 4) * 0.45, crystalPalette[idx % crystalPalette.length]]);
    }
    if (crystalCoords.length > 0) {
      const crystalGeo = new THREE.ConeGeometry(0.95, 4.2, 6);
      const crystalMat = new THREE.MeshStandardMaterial({
        color: 0xffffff, emissive: '#38bdf8', emissiveIntensity: 0.65,
        roughness: 0.2, metalness: 0.3,
      });
      const crystals = new THREE.InstancedMesh(crystalGeo, crystalMat, crystalCoords.length);
      crystalCoords.forEach(([x, z, scale, color], idx) => {
        const groundY = terrainHeightAt(x, z);
        dummy.position.set(x, groundY + 2 * scale, z);
        dummy.rotation.set(0.08 * ((idx % 3) - 1), idx * 0.9, 0.08 * ((idx % 2) - 0.5));
        dummy.scale.set(scale, scale, scale);
        dummy.updateMatrix();
        crystals.setMatrixAt(idx, dummy.matrix);
        crystals.setColorAt(idx, tmpColor.set(color));
      });
      crystals.instanceMatrix.needsUpdate = true;
      if (crystals.instanceColor) crystals.instanceColor.needsUpdate = true;
      crystals.computeBoundingSphere();
      group.add(crystals);
      disposables.push(crystalGeo, crystalMat);
    }
  }

  // 4. Stepped Multi-Tier City Towers & Astronomical Observatories
  const buildingSpecs: Array<{
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    color: string;
    observatory?: boolean;
  }> = isNight
    ? [
        { x: -128, z: -85, w: 16, h: 22, d: 16, color: '#1e293b', observatory: true },
        { x: 122, z: -88, w: 18, h: 28, d: 18, color: '#334155', observatory: true },
        { x: -125, z: 75, w: 16, h: 28, d: 16, color: '#1e293b' },
        { x: 125, z: 76, w: 18, h: 24, d: 16, color: '#312e81' },
        { x: 0, z: -115, w: 24, h: 32, d: 18, color: '#1e293b' },
      ]
    : track.biome === 'coastal_day'
      ? [
          { x: -130, z: -85, w: 18, h: 30, d: 18, color: '#ef4444' },
          { x: -108, z: -96, w: 14, h: 20, d: 14, color: '#f59e0b' },
          { x: -132, z: 70, w: 20, h: 36, d: 18, color: '#3b82f6' },
          { x: -108, z: 86, w: 14, h: 20, d: 14, color: '#ec4899' },
          { x: 0, z: -108, w: 26, h: 28, d: 16, color: '#0ea5e9' },
          { x: 64, z: -96, w: 16, h: 24, d: 16, color: '#10b981' },
        ]
: [];

  const roofMat = new THREE.MeshStandardMaterial({
    color: isNight ? '#38bdf8' : '#f8fafc',
    roughness: 0.35,
    metalness: 0.35,
  });
  const spireMat = new THREE.MeshStandardMaterial({
    color: isNight ? '#22d3ee' : '#ff5a00',
    emissive: isNight ? '#06b6d4' : '#000000',
    emissiveIntensity: isNight ? 0.8 : 0,
    roughness: 0.25,
  });
  disposables.push(roofMat, spireMat);

  buildingSpecs.forEach((b) => {
    if (!isClearOfTrack(b.x, b.z, track.halfWidth + 12)) return;
    const tex = createBuildingTexture(maxAnisotropy, isNight, b.color);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      color: 0xffffff,
      roughness: 0.55,
      emissive: isNight ? '#1e293b' : '#000000',
      emissiveIntensity: isNight ? 0.55 : 0,
    });

    // Lower podium tier + main tower + upper setback crown
    const bGeo = new THREE.BoxGeometry(b.w, b.h, b.d);
    const mesh = new THREE.Mesh(bGeo, mat);
    mesh.position.set(b.x, b.h * 0.5, b.z);
    mesh.castShadow = !isSoftwareGl;
    mesh.receiveShadow = true;
    group.add(mesh);

    const podiumGeo = new THREE.BoxGeometry(b.w + 3.2, 4.5, b.d + 3.2);
    const podium = new THREE.Mesh(podiumGeo, roofMat);
    podium.position.set(b.x, 2.25, b.z);
    group.add(podium);
    disposables.push(tex, mat, bGeo, podiumGeo);

    if (b.observatory) {
      const domeGeo = new THREE.SphereGeometry(b.w * 0.45, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
      const dome = new THREE.Mesh(domeGeo, roofMat);
      dome.position.set(b.x, b.h, b.z);
      // Telescope optical barrel angled toward the constellations
      const scopeGeo = new THREE.CylinderGeometry(1.1, 1.4, b.w * 0.72, 12);
      const scope = new THREE.Mesh(scopeGeo, spireMat);
      scope.position.set(b.x, b.h + b.w * 0.28, b.z - b.w * 0.22);
      scope.rotation.x = -0.85;
      group.add(dome, scope);
      disposables.push(domeGeo, scopeGeo);
    } else {
      const crownGeo = new THREE.BoxGeometry(b.w * 0.74, 4.2, b.d * 0.74);
      const crown = new THREE.Mesh(crownGeo, mat);
      crown.position.set(b.x, b.h + 2.1, b.z);
      const capGeo = new THREE.BoxGeometry(b.w + 1.4, 1.2, b.d + 1.4);
      const cap = new THREE.Mesh(capGeo, roofMat);
      cap.position.set(b.x, b.h + 0.6, b.z);
      const spireGeo = new THREE.CylinderGeometry(0.25, 0.6, 8.5, 8);
      const spire = new THREE.Mesh(spireGeo, spireMat);
      spire.position.set(b.x, b.h + 8.2, b.z);
      group.add(crown, cap, spire);
      disposables.push(crownGeo, capGeo, spireGeo);
    }
  });

  // Coastal Ferris Wheel Landmark on the day horizon
  let ferrisWheel: THREE.Group | null = null;
  if (track.biome === 'coastal_day' && isClearOfTrack(-126, 10, track.halfWidth + 14)) {
    const fwBaseMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.4, metalness: 0.3 });
    const fwRimMat = new THREE.MeshStandardMaterial({ color: '#ff5a00', roughness: 0.3 });
    const fwCarMat = new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.3 });

    const standGroup = new THREE.Group();
    standGroup.position.set(-126, 0, 10);
    const legGeo = new THREE.CylinderGeometry(0.65, 0.95, 24, 8);
    const leg1 = new THREE.Mesh(legGeo, fwBaseMat);
    leg1.position.set(0, 11, -5.5);
    leg1.rotation.x = 0.24;
    const leg2 = new THREE.Mesh(legGeo, fwBaseMat);
    leg2.position.set(0, 11, 5.5);
    leg2.rotation.x = -0.24;
    standGroup.add(leg1, leg2);

    const wheel = new THREE.Group();
    wheel.position.set(0, 22, 0);
    ferrisWheel = wheel;
    const rimGeo = new THREE.TorusGeometry(16, 0.75, 10, 32);
    rimGeo.rotateY(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, fwRimMat);
    wheel.add(rim);

    const spokeGeo = new THREE.CylinderGeometry(0.22, 0.22, 32, 6);
    spokeGeo.rotateX(Math.PI / 2);
    const carGeo = new THREE.BoxGeometry(2.2, 2.2, 2.2);
    const spokesMesh = new THREE.InstancedMesh(spokeGeo, fwBaseMat, 4);
    const carMeshes = [
      new THREE.InstancedMesh(carGeo, fwCarMat, 4),
      new THREE.InstancedMesh(carGeo, fwRimMat, 4),
    ];
    const carCounts = [0, 0];
    const fwDummy = new THREE.Object3D();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      if (i < 4) {
        fwDummy.position.set(0, 0, 0);
        fwDummy.rotation.set(a, 0, 0);
        fwDummy.scale.set(1, 1, 1);
        fwDummy.updateMatrix();
        spokesMesh.setMatrixAt(i, fwDummy.matrix);
      }
      const slot = i % 2;
      fwDummy.position.set(0, Math.sin(a) * 16, Math.cos(a) * 16);
      fwDummy.rotation.set(0, 0, 0);
      fwDummy.scale.set(1, 1, 1);
      fwDummy.updateMatrix();
      carMeshes[slot].setMatrixAt(carCounts[slot]++, fwDummy.matrix);
    }
    [spokesMesh, ...carMeshes].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
      m.castShadow = !isSoftwareGl;
      wheel.add(m);
    });
    standGroup.add(ferrisWheel);
    group.add(standGroup);
    disposables.push(fwBaseMat, fwRimMat, fwCarMat, legGeo, rimGeo, spokeGeo, carGeo);
  }

  // 5. Giant Hot Wheels Mega Stunt Arches with Checkered & Neon Trim
  const archRingGeo = new THREE.TorusGeometry(22, 1.5, 14, 48, Math.PI);
  const archTrimGeo = new THREE.TorusGeometry(23.6, 0.42, 8, 48, Math.PI);
  const archBiomeColor =
    track.biome === 'starry_night' ? '#3455a4' :
      track.biome === 'volcanic_dusk' ? '#692f34' :
      track.biome === 'alpine_snow' ? '#a6d6e9' :
      track.biome === 'tropical_dawn' ? '#167b50' : '#ff5a00';
  const archRingMat = new THREE.MeshPhysicalMaterial({
    color: archBiomeColor,
    roughness: 0.26,
    metalness: 0.14,
    clearcoat: 0.8,
    emissive: isNight ? '#9a3412' : '#000000',
    emissiveIntensity: isNight ? 0.45 : 0,
  });
  const archTrimMat = new THREE.MeshBasicMaterial({
    color: track.biome === 'volcanic_dusk' ? '#fb923c' :
      track.biome === 'alpine_snow' ? '#ffffff' :
      track.biome === 'tropical_dawn' ? '#a3e635' :
      isNight ? '#38bdf8' : '#fde047',
  });

  const arch1 = new THREE.Group();
  arch1.add(new THREE.Mesh(archRingGeo, archRingMat), new THREE.Mesh(archTrimGeo, archTrimMat));
  arch1.position.set(-45, 0, -108);

  const arch2 = new THREE.Group();
  arch2.add(new THREE.Mesh(archRingGeo, archRingMat), new THREE.Mesh(archTrimGeo, archTrimMat));
  arch2.position.set(-125, 0, -5);
  arch2.rotation.y = Math.PI / 2;

  group.add(arch1, arch2);
  disposables.push(archRingGeo, archTrimGeo, archRingMat, archTrimMat);

  const updateWaterCaustics = (time: number) => {
    waterCausticsControllers.forEach((controller) => controller.setTime(time));
  };
  if (track.biome === 'tropical_dawn') {
    // Broken jungle temple fragments, not another city skyline.
    const stoneMat = new THREE.MeshStandardMaterial({
      color: '#657a52', roughness: 0.97, metalness: 0,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: '#356b45', roughness: 1,
    });
    const pillarGeo = new THREE.BoxGeometry(2.6, 9, 2.8);
    const lintelGeo = new THREE.BoxGeometry(13, 2.6, 3.4);
    const fallenGeo = new THREE.BoxGeometry(7.5, 1.8, 2.4);
    for (let idx = 0; idx < 4; idx++) {
      const angle = idx * (Math.PI * 2 / 4) + 0.45;
      const radius = maxTrackExtent + 36 + (idx % 2) * 15;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (!isClearOfTrack(x, z, track.halfWidth + 19)) continue;
      const baseY = terrainHeightAt(x, z);
      const rotation = -angle + Math.PI * 0.5;
      const left = new THREE.Mesh(pillarGeo, stoneMat);
      const right = new THREE.Mesh(pillarGeo, stoneMat);
      left.position.set(x - 4.8, baseY + 4.5, z);
      right.position.set(x + 4.8, baseY + 4.5, z);
      left.rotation.y = rotation;
      right.rotation.y = rotation;
      const lintel = new THREE.Mesh(lintelGeo, stoneMat);
      lintel.position.set(x, baseY + 9.7, z);
      lintel.rotation.y = rotation;
      const fallen = new THREE.Mesh(fallenGeo, mossMat);
      fallen.position.set(x + (idx % 2 ? 3.4 : -3.4), baseY + 0.95, z + 5.1);
      fallen.rotation.set(0.15, rotation + 0.32, 0.2);
      group.add(left, right, lintel, fallen);
    }
    disposables.push(stoneMat, mossMat, pillarGeo, lintelGeo, fallenGeo);
  }

  if (track.biome === 'volcanic_dusk' && track.routeStyle !== 'spiral' &&
      isClearOfTrack(0, 0, track.halfWidth + 28)) {
    const baseY = terrainHeightAt(0, 0);
    const volcanoMat = new THREE.MeshStandardMaterial({ color: '#30242d', roughness: 0.96, metalness: 0.08 });
    const rimMat = new THREE.MeshStandardMaterial({ color: '#733d3b', roughness: 0.9, emissive: '#4b1716', emissiveIntensity: 0.22 });
    const lavaMat = new THREE.MeshBasicMaterial({ color: '#ff6a22', toneMapped: false });
    const wallGeo = new THREE.CylinderGeometry(13, 43, 50, 18, 1, true);
    const wall = new THREE.Mesh(wallGeo, volcanoMat);
    wall.position.set(0, baseY + 25, 0);
    wall.castShadow = !isSoftwareGl;
    wall.receiveShadow = true;
    const rimGeo = new THREE.TorusGeometry(13, 2.3, 8, 32);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, baseY + 50, 0);
    const lavaGeo = new THREE.CircleGeometry(10.8, 32);
    const lava = new THREE.Mesh(lavaGeo, lavaMat);
    lava.rotation.x = -Math.PI / 2;
    lava.position.set(0, baseY + 48.8, 0);
    group.add(wall, rim, lava);
    disposables.push(volcanoMat, rimMat, lavaMat, wallGeo, rimGeo, lavaGeo);
  }

  if (track.biome === 'alpine_snow') {
    const peakGeo = new THREE.ConeGeometry(1, 1, 7);
    const peakMat = new THREE.MeshStandardMaterial({ color: '#5a7181', roughness: 0.95 });
    const snowMat = new THREE.MeshStandardMaterial({ color: '#f3fbff', roughness: 0.86, emissive: '#cceeff', emissiveIntensity: 0.05 });
    for (let idx = 0; idx < 9; idx++) {
      const angle = idx * 2.399963;
      const radius = maxTrackExtent + 32 + (idx % 4) * 13;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (!isClearOfTrack(x, z, track.halfWidth + 15)) continue;
      const baseY = terrainHeightAt(x, z);
      const height = 30 + (idx % 4) * 12;
      const width = 15 + (idx % 3) * 5;
      const peak = new THREE.Mesh(peakGeo, peakMat);
      peak.position.set(x, baseY + height * 0.5, z);
      peak.scale.set(width, height, width);
      peak.rotation.y = idx * 0.6;
      const cap = new THREE.Mesh(peakGeo, snowMat);
      cap.position.set(x, baseY + height * 0.83, z);
      cap.scale.set(width * 0.74, height * 0.46, width * 0.74);
      cap.rotation.y = idx * 0.6;
      peak.castShadow = !isSoftwareGl;
      cap.castShadow = !isSoftwareGl;
      group.add(peak, cap);
    }
    disposables.push(peakGeo, peakMat, snowMat);
    const iceGeo = new THREE.OctahedronGeometry(1, 0);
    const iceMat = new THREE.MeshPhysicalMaterial({ color: '#bdefff', roughness: 0.12, metalness: 0.18, transparent: true, opacity: 0.72, clearcoat: 1, emissive: '#4aa8ce', emissiveIntensity: 0.16 });
    for (let idx = 0; idx < 18; idx++) {
      const angle = idx * 2.399963;
      const radius = maxTrackExtent + 15 + (idx % 5) * 9;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (!isClearOfTrack(x, z, track.halfWidth + 13)) continue;
      const size = 1.4 + (idx % 4) * 0.55;
      const crystal = new THREE.Mesh(iceGeo, iceMat);
      crystal.position.set(x, terrainHeightAt(x, z) + size * 1.3, z);
      crystal.scale.set(size * 0.72, size * 1.8, size * 0.72);
      crystal.rotation.y = idx * 0.8;
      group.add(crystal);
    }
    disposables.push(iceGeo, iceMat);
  }

  if (track.biome === 'starry_night') {
    const planetGeo = new THREE.SphereGeometry(20, 24, 18);
    const planetMat = new THREE.MeshStandardMaterial({ color: '#443f83', roughness: 0.86, metalness: 0.06, emissive: '#251e62', emissiveIntensity: 0.38 });
    const planet = new THREE.Mesh(planetGeo, planetMat);
    planet.position.set(-maxTrackExtent * 0.66, 78, -maxTrackExtent * 0.48);
    const orbitGeo = new THREE.TorusGeometry(27, 0.8, 8, 64);
    const orbitMat = new THREE.MeshBasicMaterial({ color: '#60a5fa', transparent: true, opacity: 0.72 });
    const orbit = new THREE.Mesh(orbitGeo, orbitMat);
    orbit.position.copy(planet.position);
    orbit.rotation.set(0.32, 0.1, 0.55);
    group.add(planet, orbit);
    disposables.push(planetGeo, planetMat, orbitGeo, orbitMat);
  }

  // A shared biome art profile drives the signature dressing layer. All
  // additional props are instanced, kept outside the road clearance envelope
  // and deliberately excluded from collision/physics data.
  disposables.push(...buildBiomeSignatureScenery({
    biome: track.biome,
    group,
    maxTrackExtent,
    trackHalfWidth: track.halfWidth,
    isClearOfTrack,
    terrainHeightAt,
    reducedQuality: reducedPropBudget,
  }));

  return { waterMat, coastalWater, ferrisWheel, skyDomeMat, starMat, beamMat, sunMat, updateTerrainLod, updateWaterCaustics };
}

export function buildTrackAndEnvironment(
  track: TrackDef,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  isTouchDevice = false,
): TrackSceneObjects {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const {
    waterMat: waterMaterial,
    coastalWater,
    ferrisWheel,
    skyDomeMat,
    starMat,
    beamMat,
    sunMat,
    updateTerrainLod,
    updateWaterCaustics,
  } = buildBiomeScenery(
    track,
    group,
    maxAnisotropy,
    isSoftwareGl,
    isTouchDevice,
    disposables,
  );

  // 2. Molded Hot Wheels Orange Track Deck
  const samples = track.samples;
  const n = samples.length;
  const hw = track.halfWidth;
  const deckThick = 0.68;

  const deckPositions: number[] = [];
  const deckNormals: number[] = [];
  const deckUvs: number[] = [];
  const deckIndices: number[] = [];
  const jumpGates = track.jumpGates ?? [];
  const isJumpGapSegment = (s: number): boolean =>
    jumpGates.some((gate) => s >= gate.gapStartS && s <= gate.gapEndS);

  // Spiral circuits wrap around a substantial landmark so the elevation
  // changes read as a real structure rather than a floating ribbon.
  if (track.routeStyle === 'spiral') {
    const minTrackY = Math.min(...samples.map((sample) => sample.y));
    const maxTrackY = Math.max(...samples.map((sample) => sample.y));
    const towerBase = minTrackY - 5;
    const towerTop = maxTrackY + 17;
    const towerHeight = towerTop - towerBase;
    const tower = new THREE.Group();
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: track.biome === 'volcanic_dusk' ? '#4b3032' :
        track.biome === 'alpine_snow' ? '#7b94a5' : '#26364e',
      roughness: 0.38,
      metalness: 0.48,
      clearcoat: 0.8,
      emissive: track.biome === 'volcanic_dusk' ? '#5c241d' : '#0b2945',
      emissiveIntensity: 0.22,
    });
    const ringMat = new THREE.MeshStandardMaterial({
      color: track.accentHex,
      emissive: track.accentHex,
      emissiveIntensity: 0.85,
      metalness: 0.35,
      roughness: 0.24,
    });
    const coreGeo = new THREE.CylinderGeometry(10.5, 15.5, towerHeight, 24, 2, false);
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.y = towerBase + towerHeight * 0.5;
    core.castShadow = !isSoftwareGl;
    core.receiveShadow = true;
    tower.add(core);
    const ringGeo = new THREE.TorusGeometry(13.2, 0.48, 8, 48);
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = towerBase + towerHeight * (0.24 + i * 0.19);
      tower.add(ring);
    }
    const beaconGeo = new THREE.ConeGeometry(5.2, 8.5, 12);
    const beacon = new THREE.Mesh(beaconGeo, ringMat);
    beacon.position.y = towerTop + 4;
    tower.add(beacon);
    group.add(tower);
    disposables.push(coreGeo, coreMat, ringGeo, beaconGeo, ringMat);
  }

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const vCoord = (i / n) * (track.totalLength / 10);

    deckPositions.push(s.x - s.rx * hw, s.y - s.ry * hw, s.z - s.rz * hw);
    deckNormals.push(s.ux, s.uy, s.uz);
    deckUvs.push(0, vCoord);

    deckPositions.push(s.x + s.rx * hw, s.y + s.ry * hw, s.z + s.rz * hw);
    deckNormals.push(s.ux, s.uy, s.uz);
    deckUvs.push(1, vCoord);

    deckPositions.push(
      s.x + s.rx * hw - s.ux * deckThick,
      s.y + s.ry * hw - s.uy * deckThick,
      s.z + s.rz * hw - s.uz * deckThick,
    );
    deckNormals.push(-s.ux, -s.uy, -s.uz);
    deckUvs.push(1, vCoord);

    deckPositions.push(
      s.x - s.rx * hw - s.ux * deckThick,
      s.y - s.ry * hw - s.uy * deckThick,
      s.z - s.rz * hw - s.uz * deckThick,
    );
    deckNormals.push(-s.ux, -s.uy, -s.uz);
    deckUvs.push(0, vCoord);
  }

  for (let i = 0; i < n; i++) {
    if (isJumpGapSegment(samples[i].s)) continue;
    const a = i * 4;
    const b = (i + 1) * 4;
    deckIndices.push(a + 0, a + 1, b + 1, a + 0, b + 1, b + 0);
    deckIndices.push(a + 3, b + 3, b + 2, a + 3, b + 2, a + 2);
    deckIndices.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1);
    deckIndices.push(a + 3, a + 0, b + 0, a + 3, b + 0, b + 3);
  }

  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPositions, 3));
  deckGeo.setAttribute('normal', new THREE.Float32BufferAttribute(deckNormals, 3));
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUvs, 2));
  // three.js samples aoMap from uv2; mirror the deck UVs for Poly Haven AO maps.
  deckGeo.setAttribute('uv2', deckGeo.attributes.uv.clone());
  deckGeo.setIndex(deckIndices);
  deckGeo.computeVertexNormals();

  // Cached PBR track set: deck UV layout (U across width, V every 10 units) is unchanged.
  const trackSet = getTrackSurfaceMaps(track.biome, {
    anisotropy: maxAnisotropy,
    lowQuality: isSoftwareGl,
  });
  disposables.push(deckGeo);

  const deckMat = new THREE.MeshPhysicalMaterial({
    map: trackSet.map,
    normalMap: trackSet.normalMap,
    roughnessMap: trackSet.roughnessMap,
    aoMap: trackSet.aoMap,
    aoMapIntensity: trackSet.aoMap ? 0.72 : 1,
    normalScale: new THREE.Vector2(trackSet.normalScale, trackSet.normalScale),
    color: 0xffffff,
    roughness: 1,
    metalness: 0.25,
    clearcoat: 0.35,
    clearcoatRoughness: 0.25,
    envMapIntensity: 0.9,
  });
  disposables.push(deckMat);

  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.receiveShadow = true;
  deckMesh.castShadow = !isSoftwareGl;
  group.add(deckMesh);

  // 3. Raised Blue Guardrails + Glowing Top Neon Piping
  const railHeight = 0.88;
  const railThick = 0.48;
  const railMat = new THREE.MeshPhysicalMaterial({
    color: track.accentHex,
    roughness: 0.22,
    metalness: 0.14,
    clearcoat: 0.78,
    emissive: track.biome === 'starry_night' || track.biome === 'volcanic_dusk'
      ? track.accentHex
      : '#000000',
    emissiveIntensity: track.biome === 'starry_night' || track.biome === 'volcanic_dusk' ? 0.28 : 0,
  });
  const neonPipeMat = new THREE.MeshBasicMaterial({
    color: track.accentHex,
  });
  disposables.push(railMat, neonPipeMat);

  [-1, 1].forEach((side) => {
    const rPos: number[] = [];
    const rIdx: number[] = [];
    const pipeRuns: THREE.Vector3[][] = [];
    let activePipeRun: THREE.Vector3[] = [];
    const innerOff = side * (hw - 0.15);
    const outerOff = side * (hw + railThick);
    const midOff = (innerOff + outerOff) * 0.5;

    for (let i = 0; i <= n; i++) {
      const s = samples[i % n];
      const inGap = i < n && isJumpGapSegment(s.s);
      const v0x = s.x + s.rx * innerOff;
      const v0y = s.y + s.ry * innerOff;
      const v0z = s.z + s.rz * innerOff;
      const v1x = s.x + s.rx * outerOff;
      const v1y = s.y + s.ry * outerOff;
      const v1z = s.z + s.rz * outerOff;

      rPos.push(v0x, v0y, v0z);
      rPos.push(v1x, v1y, v1z);
      rPos.push(v1x + s.ux * railHeight, v1y + s.uy * railHeight, v1z + s.uz * railHeight);
      rPos.push(v0x + s.ux * railHeight, v0y + s.uy * railHeight, v0z + s.uz * railHeight);

      if (inGap) {
        if (activePipeRun.length > 1) pipeRuns.push(activePipeRun);
        activePipeRun = [];
      } else if (i < n && i % 2 === 0) {
        activePipeRun.push(
          new THREE.Vector3(
            s.x + s.rx * midOff + s.ux * (railHeight + 0.08),
            s.y + s.ry * midOff + s.uy * (railHeight + 0.08),
            s.z + s.rz * midOff + s.uz * (railHeight + 0.08),
          ),
        );
      }
    }
    if (activePipeRun.length > 1) pipeRuns.push(activePipeRun);

    for (let i = 0; i < n; i++) {
      if (isJumpGapSegment(samples[i].s)) continue;
      const a = i * 4;
      const b = (i + 1) * 4;
      rIdx.push(a + 3, a + 2, b + 2, a + 3, b + 2, b + 3);
      if (side > 0) {
        rIdx.push(a + 0, a + 3, b + 3, a + 0, b + 3, b + 0);
        rIdx.push(a + 2, a + 1, b + 1, a + 2, b + 1, b + 2);
      } else {
        rIdx.push(a + 3, a + 0, b + 0, a + 3, b + 0, b + 3);
        rIdx.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1);
      }
    }

    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
    rGeo.setIndex(rIdx);
    rGeo.computeVertexNormals();
    const rMesh = new THREE.Mesh(rGeo, railMat);
    rMesh.castShadow = !isSoftwareGl;
    rMesh.receiveShadow = true;
    group.add(rMesh);
    disposables.push(rGeo);

    for (const pipeRun of pipeRuns) {
      const pipeCurve = new THREE.CatmullRomCurve3(pipeRun, false, 'centripetal', 0.35);
      const pipeGeo = new THREE.TubeGeometry(pipeCurve, Math.max(8, pipeRun.length * 3), 0.11, 5, false);
      const pipeMesh = new THREE.Mesh(pipeGeo, neonPipeMat);
      group.add(pipeMesh);
      disposables.push(pipeGeo);
    }
  });

  // 4. Sculpted U-Cradle Track Clips & Tapered Viaduct Support Pylons
  const cradleShape = new THREE.Shape();
  const cw = hw + 0.85;
  cradleShape.moveTo(-cw, 1.15);
  cradleShape.lineTo(-cw + 0.45, 1.15);
  cradleShape.lineTo(-cw + 0.45, -0.35);
  cradleShape.lineTo(cw - 0.45, -0.35);
  cradleShape.lineTo(cw - 0.45, 1.15);
  cradleShape.lineTo(cw, 1.15);
  cradleShape.lineTo(cw, -0.82);
  cradleShape.lineTo(-cw, -0.82);
  cradleShape.closePath();

  const clipGeo = new THREE.ExtrudeGeometry(cradleShape, {
    depth: 0.72,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
  });
  clipGeo.translate(0, 0, -0.36);
  const clipMat = new THREE.MeshStandardMaterial({
    color: '#0f4c9c',
    roughness: 0.36,
    metalness: 0.28,
  });
  const clipStep = 6;
  const clipSamples = samples.filter((sample, idx) =>
    idx % clipStep === 0 && !isJumpGapSegment(sample.s),
  );
  const clipCount = clipSamples.length;
  const clipsMesh = new THREE.InstancedMesh(clipGeo, clipMat, clipCount);
  const dummy = new THREE.Object3D();
  const basisMat = new THREE.Matrix4();
  const vX = new THREE.Vector3();
  const vY = new THREE.Vector3();
  const vZ = new THREE.Vector3();

  for (let c = 0; c < clipCount; c++) {
    const s = clipSamples[c];
    vX.set(-s.rx, -s.ry, -s.rz);
    vY.set(s.ux, s.uy, s.uz);
    vZ.set(s.tx, s.ty, s.tz);
    basisMat.makeBasis(vX, vY, vZ);
    dummy.position.set(s.x - s.ux * 0.25, s.y - s.uy * 0.25, s.z - s.uz * 0.25);
    dummy.quaternion.setFromRotationMatrix(basisMat);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    clipsMesh.setMatrixAt(c, dummy.matrix);
  }
  clipsMesh.instanceMatrix.needsUpdate = true;
  clipsMesh.computeBoundingSphere();
  group.add(clipsMesh);
  disposables.push(clipGeo, clipMat);

  const pillarGeo = new THREE.CylinderGeometry(0.62, 1.05, 1, 8);
  const pillarMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    roughness: 0.45,
    metalness: 0.45,
  });
  const pillarCapGeo = new THREE.BoxGeometry(hw * 1.4, 0.65, 1.5);
  const pillarEntries: Array<{ x: number; y: number; z: number; rx: number; rz: number; tx: number; tz: number }> = [];
  const pillarStep = 14;
  for (let i = 0; i < n; i += pillarStep) {
    const s = samples[i];
    if (isJumpGapSegment(s.s)) continue;
    let blockedByLowerDeck = false;
    for (let j = 0; j < n; j += 3) {
      const other = samples[j];
      const dx = other.x - s.x;
      const dz = other.z - s.z;
      if (dx * dx + dz * dz < (hw + 2.5) * (hw + 2.5) && other.y < s.y - 2.0) {
        blockedByLowerDeck = true;
        break;
      }
    }
    if (!blockedByLowerDeck && s.y > 1.5) {
      pillarEntries.push({ x: s.x, y: s.y - 0.5, z: s.z, rx: s.rx, rz: s.rz, tx: s.tx, tz: s.tz });
    }
  }
  if (pillarEntries.length > 0) {
    const pillarsMesh = new THREE.InstancedMesh(pillarGeo, pillarMat, pillarEntries.length);
    const capsMesh = new THREE.InstancedMesh(pillarCapGeo, clipMat, pillarEntries.length);
    pillarEntries.forEach((p, idx) => {
      dummy.position.set(p.x, p.y * 0.5, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, p.y, 1);
      dummy.updateMatrix();
      pillarsMesh.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, p.y - 0.25, p.z);
      dummy.rotation.set(0, Math.atan2(-p.rx, -p.rz), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      capsMesh.setMatrixAt(idx, dummy.matrix);
    });
    [pillarsMesh, capsMesh].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
      m.castShadow = !isSoftwareGl;
      group.add(m);
    });
  }
  disposables.push(pillarGeo, pillarMat, pillarCapGeo);

  // 5. Grand Race Gantry Arch with Signal Lights & "TURBO PISTA" Crown
  const startS = 20;
  const startSample = sampleTrackAtS(track, startS);
  const gantry = new THREE.Group();
  gantry.position.set(startSample.x, startSample.y, startSample.z);
  vX.set(-startSample.rx, -startSample.ry, -startSample.rz);
  vY.set(startSample.ux, startSample.uy, startSample.uz);
  vZ.set(startSample.tx, startSample.ty, startSample.tz);
  basisMat.makeBasis(vX, vY, vZ);
  gantry.quaternion.setFromRotationMatrix(basisMat);

  const checkerTex = createCheckerTexture(maxAnisotropy);
  const signTex = createGantrySignTexture(maxAnisotropy);
  disposables.push(checkerTex, signTex);

  const postMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4, metalness: 0.5 });
  const bannerMat = new THREE.MeshStandardMaterial({ map: checkerTex, color: 0xffffff, roughness: 0.35 });
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex,
    color: 0xffffff,
    emissive: '#ff5a00',
    emissiveIntensity: 0.25,
    roughness: 0.3,
  });
  const lightRedMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
  const lightGreenMat = new THREE.MeshBasicMaterial({ color: '#22c55e' });

  const postGeo = new THREE.BoxGeometry(0.95, 7.8, 1.1);
  const leftPost = new THREE.Mesh(postGeo, postMat);
  leftPost.position.set(-(hw + 0.75), 3.9, 0);
  leftPost.rotation.z = -0.06;
  const rightPost = new THREE.Mesh(postGeo, postMat);
  rightPost.position.set(hw + 0.75, 3.9, 0);
  rightPost.rotation.z = 0.06;

  const bannerGeo = new THREE.BoxGeometry(hw * 2 + 2.2, 1.6, 0.85);
  const bannerMesh = new THREE.Mesh(bannerGeo, bannerMat);
  bannerMesh.position.set(0, 6.2, 0);

  const signGeo = new THREE.BoxGeometry(hw * 1.45, 1.65, 1.05);
  const signMesh = new THREE.Mesh(signGeo, signMat);
  signMesh.position.set(0, 7.9, 0);

  // 5 Race Gantry Light Pods below banner (instanced per lens color)
  const podGeo = new THREE.SphereGeometry(0.24, 10, 8);
  const redPods = new THREE.InstancedMesh(podGeo, lightRedMat, 4);
  const greenPods = new THREE.InstancedMesh(podGeo, lightGreenMat, 1);
  const podDummy = new THREE.Object3D();
  for (let i = 0; i < 5; i++) {
    podDummy.position.set(-2.2 + i * 1.1, 5.2, 0.45);
    podDummy.updateMatrix();
    if (i === 4) {
      greenPods.setMatrixAt(0, podDummy.matrix);
    } else {
      redPods.setMatrixAt(i, podDummy.matrix);
    }
  }
  [redPods, greenPods].forEach((m) => {
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    gantry.add(m);
  });

  const lineStripGeo = new THREE.PlaneGeometry(hw * 1.9, 2.2);
  lineStripGeo.rotateX(-Math.PI / 2);
  const lineStripMat = new THREE.MeshStandardMaterial({
    map: checkerTex,
    color: 0xffffff,
    roughness: 0.5,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const lineStrip = new THREE.Mesh(lineStripGeo, lineStripMat);
  lineStrip.position.set(0, 0.03, 0);

  gantry.add(leftPost, rightPost, bannerMesh, signMesh, lineStrip);
  group.add(gantry);
  disposables.push(
    postMat,
    bannerMat,
    signMat,
    lightRedMat,
    lightGreenMat,
    postGeo,
    bannerGeo,
    signGeo,
    podGeo,
    lineStripGeo,
    lineStripMat,
  );

  // 6. Glowing Boost Pads + Futuristic Neon-Cyan Speed Gates
  const boostTex = createBoostTexture(maxAnisotropy);
  disposables.push(boostTex);
  const boostMaterials: THREE.MeshStandardMaterial[] = [];
  const boostGeo = new THREE.PlaneGeometry(3.4, 7.5);
  boostGeo.rotateX(-Math.PI / 2);
  boostGeo.rotateY(Math.PI);
  const gateArcGeo = new THREE.TorusGeometry(2.35, 0.14, 8, 20, Math.PI);
  const gateMat = new THREE.MeshBasicMaterial({ color: '#00f0ff' });
  disposables.push(boostGeo, gateArcGeo, gateMat);

  const gateArcMatrices: THREE.Matrix4[] = [];
  const gateDummy = new THREE.Object3D();
  track.boostPads.forEach((pad) => {
    const s = sampleTrackAtS(track, pad.s);
    const padTex = boostTex.clone();
    padTex.needsUpdate = true;
    const padMat = new THREE.MeshStandardMaterial({
      map: padTex,
      emissiveMap: padTex,
      emissive: new THREE.Color('#22d3ee'),
      emissiveIntensity: 0.95,
      roughness: 0.25,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    boostMaterials.push(padMat);
    disposables.push(padTex, padMat);

    const padGroup = new THREE.Group();
    const padMesh = new THREE.Mesh(boostGeo, padMat);
    padGroup.add(padMesh);

    vX.set(-s.rx, -s.ry, -s.rz);
    vY.set(s.ux, s.uy, s.uz);
    vZ.set(s.tx, s.ty, s.tz);
    basisMat.makeBasis(vX, vY, vZ);
    padGroup.quaternion.setFromRotationMatrix(basisMat);
    padGroup.position.set(
      s.x + s.rx * pad.lateral + s.ux * 0.04,
      s.y + s.ry * pad.lateral + s.uy * 0.04,
      s.z + s.rz * pad.lateral + s.uz * 0.04,
    );
    group.add(padGroup);

    // Gate arc sits 0.2u above the pad along the track up vector; bake it into
    // a world-space basis matrix so all gate arcs share one InstancedMesh.
    gateDummy.position.set(
      padGroup.position.x + s.ux * 0.2,
      padGroup.position.y + s.uy * 0.2,
      padGroup.position.z + s.uz * 0.2,
    );
    gateDummy.quaternion.copy(padGroup.quaternion);
    gateDummy.updateMatrix();
    gateArcMatrices.push(gateDummy.matrix.clone());
  });
  if (gateArcMatrices.length > 0) {
    const gateArcs = new THREE.InstancedMesh(gateArcGeo, gateMat, gateArcMatrices.length);
    gateArcMatrices.forEach((mat, idx) => gateArcs.setMatrixAt(idx, mat));
    gateArcs.instanceMatrix.needsUpdate = true;
    gateArcs.computeBoundingSphere();
    group.add(gateArcs);
  }

  // 7. Jump Ramps (Hot Wheels Wedge Launch Ramps)
  const rampTex = createRampTexture(maxAnisotropy);
  disposables.push(rampTex);
  const rampMat = new THREE.MeshStandardMaterial({
    map: rampTex,
    color: 0xffffff,
    emissive: '#f59e0b',
    emissiveIntensity: 0.35,
    roughness: 0.28,
  });
  disposables.push(rampMat);

  track.ramps.forEach((ramp) => {
    const s = sampleTrackAtS(track, ramp.s);
    const hwR = ramp.width * 0.5;
    const hlR = ramp.length * 0.5;
    const hR = ramp.height;
    const wedgeShape = new THREE.Shape();
    wedgeShape.moveTo(-hlR, 0);
    wedgeShape.lineTo(hlR, 0);
    wedgeShape.lineTo(hlR, hR);
    wedgeShape.closePath();

    const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, {
      depth: ramp.width,
      bevelEnabled: false,
    });
    wedgeGeo.translate(0, 0, -hwR);
    wedgeGeo.rotateY(-Math.PI / 2);
    wedgeGeo.computeVertexNormals();
    disposables.push(wedgeGeo);

    const rampMesh = new THREE.Mesh(wedgeGeo, rampMat);
    const slopeLen = Math.hypot(ramp.length, hR);
    const slopeAngle = Math.atan2(hR, ramp.length);
    const topGeo = new THREE.PlaneGeometry(ramp.width * 0.96, slopeLen);
    topGeo.rotateZ(Math.PI);
    topGeo.rotateX(-Math.PI / 2 - slopeAngle);
    const topMat = new THREE.MeshStandardMaterial({
      map: rampTex,
      emissiveMap: rampTex,
      emissive: '#fbbf24',
      emissiveIntensity: 0.48,
      roughness: 0.22,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.position.set(0, hR * 0.5 + 0.04, 0);
    disposables.push(topGeo, topMat);

    const rampGroup = new THREE.Group();
    rampGroup.add(rampMesh, topMesh);
    vX.set(-s.rx, -s.ry, -s.rz);
    vY.set(s.ux, s.uy, s.uz);
    vZ.set(s.tx, s.ty, s.tz);
    basisMat.makeBasis(vX, vY, vZ);
    rampGroup.quaternion.setFromRotationMatrix(basisMat);
    rampGroup.position.set(
      s.x + s.rx * ramp.lateral + s.ux * 0.02,
      s.y + s.ry * ramp.lateral + s.uy * 0.02,
      s.z + s.rz * ramp.lateral + s.uz * 0.02,
    );
    group.add(rampGroup);
  });

  // 8. Mystery Item Boxes
  const itemMeshes: THREE.Group[] = [];
  const outerBoxGeo = new THREE.BoxGeometry(1.55, 1.55, 1.55);
  const innerCoreGeo = new THREE.OctahedronGeometry(0.6, 0);
  const outerBoxMat = new THREE.MeshPhysicalMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.35,
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.72,
  });
  const innerCoreMat = new THREE.MeshStandardMaterial({
    color: '#fde047',
    emissive: '#f59e0b',
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  disposables.push(outerBoxGeo, innerCoreGeo, outerBoxMat, innerCoreMat);

  track.itemBoxes.forEach((b) => {
    const s = sampleTrackAtS(track, b.s);
    const holder = new THREE.Group();
    const outer = new THREE.Mesh(outerBoxGeo, outerBoxMat);
    const inner = new THREE.Mesh(innerCoreGeo, innerCoreMat);
    holder.add(outer, inner);
    holder.position.set(
      s.x + s.rx * b.lateral + s.ux * 1.45,
      s.y + s.ry * b.lateral + s.uy * 1.45,
      s.z + s.rz * b.lateral + s.uz * 1.45,
    );
    group.add(holder);
    itemMeshes.push(holder);
  });

  // 8b. Chaos Bumper Hazards (lively/extreme tracks)
  const hazardMeshes: THREE.Group[] = [];
  if (track.hazards.length > 0) {
    const hzBaseGeo = new THREE.CylinderGeometry(0.88, 1.0, 0.45, 14);
    const hzRingGeo = new THREE.TorusGeometry(0.78, 0.14, 8, 16);
    hzRingGeo.rotateX(Math.PI / 2);
    const hzConeGeo = new THREE.ConeGeometry(0.56, 1.2, 12);
    const hzBaseMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.4,
      metalness: 0.5,
    });
    const hzRingMat = new THREE.MeshStandardMaterial({
      color: '#ff2d55',
      emissive: '#f97316',
      emissiveIntensity: 0.95,
      roughness: 0.25,
    });
    const hzConeMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      emissive: '#ea580c',
      emissiveIntensity: 0.4,
      roughness: 0.3,
    });
    disposables.push(hzBaseGeo, hzRingGeo, hzConeGeo, hzBaseMat, hzRingMat, hzConeMat);

    track.hazards.forEach((hz) => {
      const s = sampleTrackAtS(track, hz.s);
      const hzGroup = new THREE.Group();
      const base = new THREE.Mesh(hzBaseGeo, hzBaseMat);
      base.position.y = 0.22;
      const ring = new THREE.Mesh(hzRingGeo, hzRingMat);
      ring.position.y = 0.72;
      const cone = new THREE.Mesh(hzConeGeo, hzConeMat);
      cone.position.y = 0.95;
      hzGroup.add(base, ring, cone);

      vX.set(-s.rx, -s.ry, -s.rz);
      vY.set(s.ux, s.uy, s.uz);
      vZ.set(s.tx, s.ty, s.tz);
      basisMat.makeBasis(vX, vY, vZ);
      hzGroup.quaternion.setFromRotationMatrix(basisMat);
      hzGroup.position.set(
        s.x + s.rx * hz.lateral + s.ux * 0.03,
        s.y + s.ry * hz.lateral + s.uy * 0.03,
        s.z + s.rz * hz.lateral + s.uz * 0.03,
      );
      group.add(hzGroup);
      hazardMeshes.push(hzGroup);
    });
  }

  // 9. Accessibility Track Guide Chevrons
  const guideArrowsGroup = new THREE.Group();
  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(0, 0.9);
  arrowShape.lineTo(0.85, -0.35);
  arrowShape.lineTo(0.38, -0.35);
  arrowShape.lineTo(0, 0.2);
  arrowShape.lineTo(-0.38, -0.35);
  arrowShape.lineTo(-0.85, -0.35);
  arrowShape.closePath();

  const arrowGeo = new THREE.ShapeGeometry(arrowShape);
  arrowGeo.rotateX(-Math.PI / 2);
  const arrowMat = new THREE.MeshBasicMaterial({
    color: '#fef08a',
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const arrowStep = 10;
  const arrowCount = Math.floor(n / arrowStep);
  const arrowsInstanced = new THREE.InstancedMesh(arrowGeo, arrowMat, arrowCount);
  for (let a = 0; a < arrowCount; a++) {
    const s = samples[a * arrowStep];
    vX.set(s.rx, s.ry, s.rz);
    vY.set(s.ux, s.uy, s.uz);
    vZ.set(-s.tx, -s.ty, -s.tz);
    basisMat.makeBasis(vX, vY, vZ);
    dummy.position.set(s.x + s.ux * 0.06, s.y + s.uy * 0.06, s.z + s.uz * 0.06);
    dummy.quaternion.setFromRotationMatrix(basisMat);
    dummy.scale.set(1.25, 1, 1.25);
    dummy.updateMatrix();
    arrowsInstanced.setMatrixAt(a, dummy.matrix);
  }
  arrowsInstanced.instanceMatrix.needsUpdate = true;
  arrowsInstanced.computeBoundingSphere();
  guideArrowsGroup.add(arrowsInstanced);
  group.add(guideArrowsGroup);
  disposables.push(arrowGeo, arrowMat);

  return {
    group,
    itemMeshes,
    guideArrowsGroup,
    boostMaterials,
    hazardMeshes,
    waterMaterial,
    coastalWater,
    ferrisWheel,
    deckMat,
    skyDomeMat,
    starMat,
    beamMat,
    sunMat,
    updateTerrainLod,
    updateWaterCaustics,
    dispose: () => {
      group.userData.turboDisposed = true;
      disposables.forEach((d) => d.dispose());
    },
  };
}
