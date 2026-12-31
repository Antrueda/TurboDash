import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { arcadeAudio } from '../game/audio';
import {
  computeDriverArmPose,
  createDriverArmPose,
  type Vec3Tuple,
} from '../game/driverArmSystem';
import type { OnlineRoomStatePayload } from '../game/multiplayerTypes';
import {
  createInitialRaceState,
  type HumanSlotDef,
  stepRaceSimulation,
} from '../game/physics';
import {
  computeTireEmissionProfile,
  createTireEmissionProfile,
} from '../game/tireParticleSystem';
import {
  computeWheelSuspensionPose,
  createWheelSuspensionPose,
  type WheelSuspensionInput,
} from '../game/vehicleDynamics';
import {
  computeKartLightingFeedback,
  createKartLightingFeedback,
  type KartLightingInput,
} from '../game/racingFeedback';
import {
  buildTrackAndEnvironment,
  createAllKartRigs,
  KartRig,
  TrackSceneObjects,
} from '../game/sceneBuilder';
import { getEnvironmentTexture } from '../game/textures';
import { sampleTrackAtS } from '../game/tracks';
import {
  AccessibilitySettings,
  GamePhase,
  HudSnapshot,
  InputState,
  KartPreset,
  ItemType,
  KartSimState,
  KartSurfaceType,
  PlayerHudSummary,
  PlayMode,
  TrackDef,
  WeatherMode,
} from '../game/types';
import { getWeatherPhysics, resolveWeatherAtTime } from '../game/weather';

interface RaceCanvasProps {
  phase: GamePhase;
  playMode: PlayMode;
  tracks: TrackDef[];
  trackId: string;
  trackVersion: number;
  weatherMode: WeatherMode;
  kartPresets: KartPreset[];
  presetVersion: number;
  playerPresetIndex: number;
  player2PresetIndex: number;
  raceRunId: number;
  accessibility: AccessibilitySettings;
  freeCameraMode: boolean;
  inputRef: React.MutableRefObject<InputState>;
  input2Ref: React.MutableRefObject<InputState>;
  onlineRoomRef: React.MutableRefObject<OnlineRoomStatePayload | null>;
  onlineSlot: number | null;
  onSendOnlineInput: (
    input: InputState,
    smartSteering: boolean,
    autoAccelerate: boolean,
  ) => void;
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onFinishRace: (snapshot: HudSnapshot) => void;
}

// Pre-allocated scratch objects (zero GC inside render loop)
const _vX = new THREE.Vector3();
const _vY = new THREE.Vector3();
const _vZ = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _localQuat = new THREE.Quaternion();
const _yAxis = new THREE.Vector3(0, 1, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);
const _armDir = new THREE.Vector3();
const _armPose = createDriverArmPose();
const _tireProfile = createTireEmissionProfile();
const _wheelSuspensionInput: WheelSuspensionInput = {
  wheelIndex: 0,
  wheelSpin: 0,
  speed: 0,
  surfaceType: 'track',
  airborne: false,
  jumpVy: 0,
  impactIntensity: 0,
  impactStaggerTimer: 0,
};
const _wheelSuspensionPose = createWheelSuspensionPose();
const _kartLightingInput: KartLightingInput = {
  speed: 0,
  braking: false,
  boostTimer: 0,
  gearShiftTimer: 0,
  driftDir: 0,
  driftCharge: 0,
  impactIntensity: 0,
  impactStaggerTimer: 0,
  wallScrapeTimer: 0,
};
const _kartLightingFeedback = createKartLightingFeedback();
const _sparkVelDir = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _camCurrentPos = new THREE.Vector3(0, 14, 70);
const _camCurrentLook = new THREE.Vector3(0, 5, 48);
const _cam2TargetPos = new THREE.Vector3();
const _cam2TargetLook = new THREE.Vector3();
const _cam2CurrentPos = new THREE.Vector3(0, 14, 70);
const _cam2CurrentLook = new THREE.Vector3(0, 5, 48);
const _dummy = new THREE.Object3D();
const _smokeDummy = new THREE.Object3D();
const _rainDummy = new THREE.Object3D();
const _color = new THREE.Color();
const _bgColor = new THREE.Color();
const _fogColor = new THREE.Color();
const _domeTint = new THREE.Color();
const _hemiSky = new THREE.Color();
const _hemiGround = new THREE.Color();
const _sunColor = new THREE.Color();
const _deckTint = new THREE.Color();
const _cWhite = new THREE.Color('#ffffff');
const _cWetDeck = new THREE.Color('#cbd5e1');
const _cDaySkySun = new THREE.Color('#cdeeff');
const _cDaySkyRain = new THREE.Color('#64748b');
const _cDaySkyFog = new THREE.Color('#cbd5e1');
const _cDayFogSun = new THREE.Color('#d9f2ff');
const _cDayFogRain = new THREE.Color('#70849c');
const _cDayFogMist = new THREE.Color('#d6e1eb');
const _cDayDomeRain = new THREE.Color('#7a8ea8');
const _cDayDomeFog = new THREE.Color('#c2cedb');
const _cNightSkySun = new THREE.Color('#060a1d');
const _cNightSkyRain = new THREE.Color('#091326');
const _cNightSkyFog = new THREE.Color('#1c2a44');
const _cNightFogSun = new THREE.Color('#0b1230');
const _cNightFogRain = new THREE.Color('#111f3b');
const _cNightFogMist = new THREE.Color('#253654');
const _cNightDomeRain = new THREE.Color('#5a6f94');
const _cNightDomeFog = new THREE.Color('#607496');
const _cHemiDaySun = new THREE.Color('#b8e6ff');
const _cHemiDayRain = new THREE.Color('#94a3b8');
const _cHemiNightSun = new THREE.Color('#60a5fa');
const _cHemiNightRain = new THREE.Color('#64748b');
const _cSunWarm = new THREE.Color('#fff6e5');
const _cSunOvercast = new THREE.Color('#cbd5e1');
const _cMoonClear = new THREE.Color('#dbeafe');
const _cMoonOvercast = new THREE.Color('#94a3b8');

function wrapDeltaS(a: number, b: number, len: number): number {
  let d = a - b;
  if (d > len * 0.5) d -= len;
  if (d < -len * 0.5) d += len;
  return d;
}

/**
 * Scene pass for the post-processing composer that mirrors the direct render
 * path: single full viewport on `camera`, or two scissored halves (camera /
 * camera2) for local split-screen. Writes into the composer's read buffer so
 * bloom and the final OutputPass can consume it in HDR.
 */
class SplitSceneRenderPass extends Pass {
  readonly isRenderPass = true;

  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;
  private readonly camera2: THREE.Camera;
  private readonly shouldSplit: () => boolean;
  private readonly getViewSize: () => { width: number; height: number };
  private readonly savedViewport = new THREE.Vector4();
  private readonly savedScissor = new THREE.Vector4();

  constructor(
    scene: THREE.Scene,
    camera: THREE.Camera,
    camera2: THREE.Camera,
    shouldSplit: () => boolean,
    getViewSize: () => { width: number; height: number },
  ) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.camera2 = camera2;
    this.shouldSplit = shouldSplit;
    this.getViewSize = getViewSize;
    this.clear = true;
    this.needsSwap = false;
  }

  render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;

    const { width: logicalW } = this.getViewSize();
    const rtW = readBuffer.width;
    const rtH = readBuffer.height;
    const scaleX = rtW / Math.max(1, logicalW);

    renderer.getViewport(this.savedViewport);
    renderer.getScissor(this.savedScissor);
    const savedScissorTest = renderer.getScissorTest();

    renderer.setRenderTarget(readBuffer);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, rtW, rtH);
    if (this.clear) {
      renderer.clear(renderer.autoClearColor, renderer.autoClearDepth, renderer.autoClearStencil);
    }

    if (this.shouldSplit()) {
      const halfLogical = Math.max(1, Math.floor(logicalW / 2));
      const leftPx = Math.min(rtW, Math.max(1, Math.round(halfLogical * scaleX)));
      const rightPx = Math.max(1, rtW - leftPx);
      renderer.setScissorTest(true);
      renderer.setViewport(0, 0, leftPx, rtH);
      renderer.setScissor(0, 0, leftPx, rtH);
      renderer.render(this.scene, this.camera);

      renderer.setViewport(leftPx, 0, rightPx, rtH);
      renderer.setScissor(leftPx, 0, rightPx, rtH);
      renderer.render(this.scene, this.camera2);
    } else {
      renderer.setViewport(0, 0, rtW, rtH);
      renderer.render(this.scene, this.camera);
    }

    renderer.setScissorTest(savedScissorTest);
    renderer.setScissor(this.savedScissor);
    renderer.setViewport(this.savedViewport);
    renderer.autoClear = oldAutoClear;
  }
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  color: string;
  streak: boolean;
}

interface SmokeSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseScale: number;
  color: string;
}

const MAX_PARTICLES = 240;
const MAX_SMOKE = 180;
const MAX_RAIN_DROPS = 220;

export const RaceCanvas: React.FC<RaceCanvasProps> = ({
  phase,
  playMode,
  tracks,
  trackId,
  trackVersion,
  weatherMode,
  kartPresets,
  presetVersion,
  playerPresetIndex,
  player2PresetIndex,
  raceRunId,
  accessibility,
  freeCameraMode,
  inputRef,
  input2Ref,
  onlineRoomRef,
  onlineSlot,
  onSendOnlineInput,
  onHudUpdate,
  onFinishRace,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);

  const phaseRef = useRef(phase);
  const playModeRef = useRef(playMode);
  const tracksRef = useRef(tracks);
  const trackIdRef = useRef(trackId);
  const trackVerRef = useRef(trackVersion);
  const weatherModeRef = useRef(weatherMode);
  const presetsRef = useRef(kartPresets);
  const presetVerRef = useRef(presetVersion);
  const presetIdxRef = useRef(playerPresetIndex);
  const preset2IdxRef = useRef(player2PresetIndex);
  const runIdRef = useRef(raceRunId);
  const accessRef = useRef(accessibility);
  const freeCameraModeRef = useRef(freeCameraMode);
  const onlineSlotRef = useRef(onlineSlot);
  const onSendOnlineInputRef = useRef(onSendOnlineInput);
  const onHudRef = useRef(onHudUpdate);
  const onFinishRef = useRef(onFinishRace);

  phaseRef.current = phase;
  playModeRef.current = playMode;
  tracksRef.current = tracks;
  trackIdRef.current = trackId;
  trackVerRef.current = trackVersion;
  weatherModeRef.current = weatherMode;
  presetsRef.current = kartPresets;
  presetVerRef.current = presetVersion;
  presetIdxRef.current = playerPresetIndex;
  preset2IdxRef.current = player2PresetIndex;
  runIdRef.current = raceRunId;
  accessRef.current = accessibility;
  freeCameraModeRef.current = freeCameraMode;
  onlineSlotRef.current = onlineSlot;
  onSendOnlineInputRef.current = onSendOnlineInput;
  onHudRef.current = onHudUpdate;
  onFinishRef.current = onFinishRace;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    // Cap render resolution slightly lower on touch devices to preserve frame
    // pacing on high-DPI phones and tablets without changing desktop quality.
    const isTouchDevice = window.matchMedia('(pointer: coarse)').matches;
    const pixelRatioCap = isTouchDevice ? 1.5 : 2;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, pixelRatioCap),
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = isSoftwareGl ? THREE.PCFSoftShadowMap : THREE.VSMShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(64, 1, 0.1, 600);
    const camera2 = new THREE.PerspectiveCamera(64, 1, 0.1, 600);
    const freeCameraPosition = new THREE.Vector3();
    const freeCameraForward = new THREE.Vector3();
    const freeCameraRight = new THREE.Vector3();
    const freeCameraKeys = new Set<string>();
    let freeCameraWasActive = false;
    let freeCameraYaw = 0;
    let freeCameraPitch = 0;
    let freeCameraDragging = false;
    let freeCameraPointerX = 0;
    let freeCameraPointerY = 0;
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    const hemiLight = new THREE.HemisphereLight('#b8e6ff', '#cbd5e1', 0.85);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#fff6e5', 1.75);
    sunLight.position.set(70, 120, 65);
    sunLight.castShadow = !isSoftwareGl;
    if (isSoftwareGl) {
      sunLight.shadow.mapSize.set(1024, 1024);
    } else {
      sunLight.shadow.mapSize.set(2048, 2048);
      sunLight.shadow.radius = 3;
      sunLight.shadow.blurSamples = 12;
    }
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 320;
    const d = 115;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    // VSM blurs the shadow map, so it prefers a zero bias with a small normal bias.
    sunLight.shadow.bias = isSoftwareGl ? -0.0005 : 0;
    sunLight.shadow.normalBias = isSoftwareGl ? 0.02 : 0.03;
    scene.add(sunLight);

    // Build Kart Rigs dynamically so Character Editor updates apply live
    let kartRigMap = new Map<number, KartRig>();
    let disposeKartBase: (() => void) | null = null;
    let activeHudPresets: KartPreset[] = presetsRef.current;
    let lastRigSignature = '';

    function computeRigSignature(presets: KartPreset[]): string {
      return presets
        .map(
          (p) =>
            `${p.bodyColor}|${p.accentColor}|${p.helmetColor}|${p.number}|${p.bodyStyle}|${p.driverName}`,
        )
        .join(';');
    }

    function rebuildKartRigs(presets: KartPreset[]) {
      const sig = computeRigSignature(presets);
      if (sig === lastRigSignature && kartRigMap.size > 0) return;
      lastRigSignature = sig;
      activeHudPresets = presets;
      kartRigMap.forEach((rig) => scene.remove(rig.root));
      if (disposeKartBase) disposeKartBase();
      const built = createAllKartRigs(presets, {
        anisotropy: maxAnisotropy,
        lowQuality: isSoftwareGl,
      });
      kartRigMap = built.rigs;
      disposeKartBase = built.dispose;
      kartRigMap.forEach((rig) => scene.add(rig.root));
    }

    rebuildKartRigs(presetsRef.current);

    // Pooled InstancedMesh particles (boost bursts & velocity-streaked sparks)
    const particleGeo = new THREE.SphereGeometry(0.22, 6, 6);
    const particleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const particleMesh = new THREE.InstancedMesh(particleGeo, particleMat, MAX_PARTICLES);
    particleMesh.frustumCulled = false;
    particleMesh.setColorAt(0, _color.set('#ffffff'));
    scene.add(particleMesh);
    const particles: ParticleSlot[] = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: -50,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.4,
      color: '#38bdf8',
      streak: false,
    }));
    let particleCursor = 0;
    const boostTrailCooldowns = new Map<string, number>();
    const surfaceTrailCooldowns = new Map<string, number>();
    const itemVisualStates = new Map<string, { item: ItemType; charges: number }>();
    const activeItemVisuals = new Map<string, ItemType>();
    let itemVisualsPrimed = false;

    function spawnParticle(
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      color: string,
      maxLife = 0.38,
      streak = false,
    ) {
      const p = particles[particleCursor];
      particleCursor = (particleCursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.life = maxLife;
      p.maxLife = maxLife;
      p.color = color;
      p.streak = streak;
    }

    function spawnSurfaceEntryEffect(kart: KartSimState, surface: KartSurfaceType) {
      if (surface === 'track') return;
      const count = surface === 'water' ? 18 : surface === 'sand' ? 10 : 7;
      const color = surface === 'water' ? '#7dd3fc' : surface === 'sand' ? '#d6b47c' : '#86efac';
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const speed = surface === 'water' ? 2.2 + Math.random() * 3.8 : 1.2 + Math.random() * 2.6;
        spawnParticle(
          kart.worldX + Math.cos(angle) * 0.55,
          kart.worldY + 0.12,
          kart.worldZ + Math.sin(angle) * 0.55,
          Math.cos(angle) * speed,
          surface === 'water' ? 2.4 + Math.random() * 3.2 : 0.8 + Math.random() * 1.8,
          Math.sin(angle) * speed,
          color,
          surface === 'water' ? 0.58 : 0.38,
        );
      }
    }

    // Pooled InstancedMesh volumetric tire smoke & wet spray puffs
    const smokeGeo = new THREE.SphereGeometry(0.36, 7, 6);
    const smokeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE);
    smokeMesh.frustumCulled = false;
    smokeMesh.setColorAt(0, _color.set('#ffffff'));
    scene.add(smokeMesh);
    const smokes: SmokeSlot[] = Array.from({ length: MAX_SMOKE }, () => ({
      active: false,
      x: 0,
      y: -50,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.55,
      baseScale: 1,
      color: '#f1f5f9',
    }));
    let smokeCursor = 0;

    function spawnSmoke(
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      color: string,
      baseScale = 1,
      maxLife = 0.55,
    ) {
      const s = smokes[smokeCursor];
      smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
      s.active = true;
      s.x = x;
      s.y = y;
      s.z = z;
      s.vx = vx;
      s.vy = vy;
      s.vz = vz;
      s.life = maxLife;
      s.maxLife = maxLife;
      s.baseScale = baseScale;
      s.color = color;
    }

    function spawnImpactBurst(
      x: number,
      y: number,
      z: number,
      intensity: number,
      color: string,
    ) {
      const strength = Math.min(1, Math.max(0.2, intensity));
      spawnSmoke(
        x,
        y,
        z,
        (Math.random() - 0.5) * 1.8,
        0.75 + strength * 1.45,
        (Math.random() - 0.5) * 1.8,
        color,
        0.62 + strength * 0.42,
        0.42 + strength * 0.12,
      );
      const sparkCount = 5 + Math.round(strength * 5);
      for (let i = 0; i < sparkCount; i++) {
        spawnParticle(
          x + (Math.random() - 0.5) * 0.55,
          y + (Math.random() - 0.5) * 0.35,
          z + (Math.random() - 0.5) * 0.55,
          (Math.random() - 0.5) * (5 + strength * 3),
          1.8 + Math.random() * (2.4 + strength * 2),
          (Math.random() - 0.5) * (5 + strength * 3),
          i % 3 === 0 ? '#ffffff' : color,
          0.2 + strength * 0.1,
          true,
        );
      }
    }

    function spawnItemBurst(kart: KartSimState, item: ItemType, action: 'pickup' | 'use') {
      if (item === 'none') return;
      const sample = sampleTrackAtS(activeTrack, kart.s);
      const palette =
        item === 'turbo'
          ? ['#38bdf8', '#e0f2fe', '#0ea5e9']
          : item === 'triple_boost'
            ? ['#fb923c', '#facc15', '#fff7ed']
            : ['#facc15', '#f472b6', '#a78bfa'];

      if (action === 'pickup') {
        spawnSmoke(kart.worldX, kart.worldY + 0.65, kart.worldZ, 0, 0.9, 0, palette[0], 0.72, 0.42);
        for (let i = 0; i < 12; i++) {
          const angle = (i / 12) * Math.PI * 2;
          const speed = 2.5 + Math.random() * 2.1;
          spawnParticle(
            kart.worldX + Math.cos(angle) * 0.22,
            kart.worldY + 0.7,
            kart.worldZ + Math.sin(angle) * 0.22,
            Math.cos(angle) * speed,
            1.5 + Math.random() * 2.2,
            Math.sin(angle) * speed,
            palette[i % palette.length],
            0.32 + Math.random() * 0.08,
            i % 3 === 0,
          );
        }
        return;
      }

      if (item === 'turbo') {
        // A concentrated cyan burst that stretches backward with the kart's motion.
        for (let i = 0; i < 14; i++) {
          const side = (Math.random() - 0.5) * 1.35;
          const trailSpeed = 4.5 + Math.random() * 4.2;
          spawnParticle(
            kart.worldX - sample.tx * 1.05 + sample.rx * side,
            kart.worldY + 0.35 + Math.random() * 0.55,
            kart.worldZ - sample.tz * 1.05 + sample.rz * side,
            -sample.tx * trailSpeed + sample.rx * (Math.random() - 0.5) * 2.4,
            0.7 + Math.random() * 1.7,
            -sample.tz * trailSpeed + sample.rz * (Math.random() - 0.5) * 2.4,
            palette[i % palette.length],
            0.24 + Math.random() * 0.08,
            true,
          );
        }
      } else if (item === 'triple_boost') {
        // Three separate exhaust pulses make each remaining charge visually distinct.
        for (let pulse = 0; pulse < 3; pulse++) {
          const sideOffset = (pulse - 1) * 0.72;
          for (let i = 0; i < 5; i++) {
            const side = sideOffset + (Math.random() - 0.5) * 0.34;
            const trailSpeed = 3.5 + Math.random() * 4.5;
            spawnParticle(
              kart.worldX - sample.tx * (0.9 + pulse * 0.22) + sample.rx * side,
              kart.worldY + 0.32 + Math.random() * 0.4,
              kart.worldZ - sample.tz * (0.9 + pulse * 0.22) + sample.rz * side,
              -sample.tx * trailSpeed + sample.rx * (Math.random() - 0.5) * 1.6,
              0.9 + Math.random() * 1.7,
              -sample.tz * trailSpeed + sample.rz * (Math.random() - 0.5) * 1.6,
              palette[(pulse + i) % palette.length],
              0.25 + Math.random() * 0.07,
              true,
            );
          }
        }
        spawnSmoke(
          kart.worldX - sample.tx * 0.8,
          kart.worldY + 0.35,
          kart.worldZ - sample.tz * 0.8,
          0,
          0.65,
          0,
          palette[0],
          0.66,
          0.38,
        );
      } else {
        // Star activation radiates a bright, multicolour halo around the kart.
        spawnSmoke(kart.worldX, kart.worldY + 0.75, kart.worldZ, 0, 1.2, 0, palette[0], 1.05, 0.5);
        for (let i = 0; i < 22; i++) {
          const angle = (i / 22) * Math.PI * 2;
          const speed = 3.2 + Math.random() * 3.4;
          spawnParticle(
            kart.worldX + Math.cos(angle) * 0.45,
            kart.worldY + 0.75 + (Math.random() - 0.5) * 0.55,
            kart.worldZ + Math.sin(angle) * 0.45,
            Math.cos(angle) * speed,
            1.4 + Math.random() * 3.2,
            Math.sin(angle) * speed,
            palette[i % palette.length],
            0.35 + Math.random() * 0.1,
            true,
          );
        }
      }
    }

    function updateItemVisualEffects() {
      if (!itemVisualsPrimed) {
        itemVisualStates.clear();
        for (const kart of raceState.karts) {
          itemVisualStates.set(kart.id, { item: kart.item, charges: kart.itemCharges });
        }
        itemVisualsPrimed = true;
        return;
      }

      for (const kart of raceState.karts) {
        const previous = itemVisualStates.get(kart.id);
        if (previous) {
          const itemChanged = previous.item !== kart.item;
          const chargeConsumed =
            previous.item !== 'none' && kart.itemCharges < previous.charges;

          if (previous.item !== 'none' && (itemChanged || chargeConsumed)) {
            spawnItemBurst(kart, previous.item, 'use');
            activeItemVisuals.set(kart.id, previous.item);
          }
          if (kart.item !== 'none' && itemChanged) {
            spawnItemBurst(kart, kart.item, 'pickup');
          }
        }
        if (kart.boostTimer <= 0 && kart.starTimer <= 0) {
          activeItemVisuals.delete(kart.id);
        }
        itemVisualStates.set(kart.id, { item: kart.item, charges: kart.itemCharges });
      }
    }

    // Pooled InstancedMesh 3D rain streaks
    const rainGeo = new THREE.BoxGeometry(0.036, 1.65, 0.036);
    const rainMat = new THREE.MeshBasicMaterial({
      color: '#cbeafe',
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, MAX_RAIN_DROPS);
    rainMesh.frustumCulled = false;
    rainMesh.visible = false;
    scene.add(rainMesh);
    const rainOffsets = Array.from({ length: MAX_RAIN_DROPS }, (_, i) => ({
      ox: ((Math.sin(i * 19.17) * 0.5 + 0.5) * 2 - 1) * 24,
      oy: ((Math.sin(i * 41.31) * 0.5 + 0.5)) * 22,
      oz: ((Math.sin(i * 73.13) * 0.5 + 0.5) * 2 - 1) * 24,
      speed: 38 + (i % 7) * 2.4,
    }));

    const resolveActiveTrack = (): TrackDef =>
      tracksRef.current.find((t) => t.id === trackIdRef.current) ?? tracksRef.current[0];

    let activeTrack = resolveActiveTrack();
    let trackScene: TrackSceneObjects | null = null;

    const sceneFog = new THREE.Fog(activeTrack.fogColor, 130, 380);
    scene.fog = sceneFog;
    scene.background = new THREE.Color(activeTrack.skyColor);

    function applyWeatherAtmosphere(
      track: TrackDef,
      rainIntensity: number,
      fogIntensity: number,
    ) {
      const isNight = track.biome === 'starry_night';
      const rain = Math.max(0, Math.min(1, rainIntensity));
      const mist = Math.max(0, Math.min(1, fogIntensity - rain * 0.28));

      if (isNight) {
        _bgColor.copy(_cNightSkySun).lerp(_cNightSkyRain, rain).lerp(_cNightSkyFog, mist);
        _fogColor.copy(_cNightFogSun).lerp(_cNightFogRain, rain).lerp(_cNightFogMist, mist);
        _domeTint.copy(_cWhite).lerp(_cNightDomeRain, rain).lerp(_cNightDomeFog, mist);
        _hemiSky.copy(_cHemiNightSun).lerp(_cHemiNightRain, Math.max(rain, mist));
        _sunColor.copy(_cMoonClear).lerp(_cMoonOvercast, Math.max(rain, mist));
        hemiLight.groundColor.set('#1e293b');
        hemiLight.intensity = 0.72 - rain * 0.14 + mist * 0.08;
        sunLight.intensity = 1.15 - rain * 0.42 - mist * 0.3;
        sceneFog.near = 150 - rain * 112 - mist * 140;
        sceneFog.far = 420 - rain * 225 - mist * 315;
      } else if (track.biome === 'volcanic_dusk') {
        _bgColor.set('#482432').lerp(_cNightSkyRain, rain * 0.38).lerp(_color.set('#6e4550'), mist * 0.5);
        _fogColor.set('#935248').lerp(_color.set('#493743'), rain * 0.55).lerp(_color.set('#b16d60'), mist * 0.32);
        _domeTint.set('#d17b55').lerp(_color.set('#7c4b53'), rain * 0.5).lerp(_color.set('#d5a08d'), mist * 0.45);
        _hemiSky.set('#f0a078').lerp(_color.set('#9a6570'), Math.max(rain, mist));
        _sunColor.set('#ff9a58').lerp(_color.set('#b77963'), Math.max(rain, mist));
        hemiLight.groundColor.set('#3f3038');
        hemiLight.intensity = 0.78 - rain * 0.18 + mist * 0.04;
        sunLight.intensity = 1.42 - rain * 0.48 - mist * 0.34;
        sceneFog.near = 112 - rain * 55 - mist * 65;
        sceneFog.far = 330 - rain * 120 - mist * 145;
      } else if (track.biome === 'alpine_snow') {
        _bgColor.set('#b9d8e9').lerp(_color.set('#829eaf'), rain * 0.45).lerp(_color.set('#dbeaf2'), mist * 0.55);
        _fogColor.set('#dbeaf2').lerp(_color.set('#8ca7b7'), rain * 0.5).lerp(_color.set('#e9f3f8'), mist * 0.35);
        _domeTint.set('#e7f5fc').lerp(_color.set('#9fb8c8'), rain * 0.35).lerp(_color.set('#ffffff'), mist * 0.2);
        _hemiSky.set('#dceefa').lerp(_color.set('#94afc0'), Math.max(rain, mist));
        _sunColor.set('#e7f5ff').lerp(_color.set('#aabfcb'), Math.max(rain, mist));
        hemiLight.groundColor.set('#647b8b');
        hemiLight.intensity = 0.96 - rain * 0.18 + mist * 0.02;
        sunLight.intensity = 1.68 - rain * 0.52 - mist * 0.34;
        sceneFog.near = 118 - rain * 72 - mist * 88;
        sceneFog.far = 365 - rain * 145 - mist * 175;
      } else if (track.biome === 'tropical_dawn') {
        _bgColor.set('#91d8c2').lerp(_color.set('#557d83'), rain * 0.42).lerp(_color.set('#c3ead3'), mist * 0.48);
        _fogColor.set('#c3ead3').lerp(_color.set('#648b8a'), rain * 0.48).lerp(_color.set('#d8f0df'), mist * 0.32);
        _domeTint.set('#b9efd6').lerp(_color.set('#648b91'), rain * 0.4).lerp(_color.set('#e0f3d9'), mist * 0.38);
        _hemiSky.set('#b8e9d4').lerp(_color.set('#739c97'), Math.max(rain, mist));
        _sunColor.set('#f8d99a').lerp(_color.set('#9ab4ad'), Math.max(rain, mist));
        hemiLight.groundColor.set('#245c43');
        hemiLight.intensity = 0.92 - rain * 0.22 + mist * 0.04;
        sunLight.intensity = 1.62 - rain * 0.7 - mist * 0.45;
        sceneFog.near = 120 - rain * 74 - mist * 95;
        sceneFog.far = 360 - rain * 150 - mist * 185;
      } else {
        _bgColor.copy(_cDaySkySun).lerp(_cDaySkyRain, rain).lerp(_cDaySkyFog, mist);
        _fogColor.copy(_cDayFogSun).lerp(_cDayFogRain, rain).lerp(_cDayFogMist, mist);
        _domeTint.copy(_cWhite).lerp(_cDayDomeRain, rain).lerp(_cDayDomeFog, mist);
        _hemiSky.copy(_cHemiDaySun).lerp(_cHemiDayRain, Math.max(rain, mist));
        _sunColor.copy(_cSunWarm).lerp(_cSunOvercast, Math.max(rain, mist));
        hemiLight.groundColor.set('#cbd5e1');
        hemiLight.intensity = 0.85 - rain * 0.22 + mist * 0.08;
        sunLight.intensity = 1.75 - rain * 0.92 - mist * 0.75;
        sceneFog.near = 130 - rain * 90 - mist * 120;
        sceneFog.far = 380 - rain * 185 - mist * 282;
      }

      sceneFog.near = Math.max(8, sceneFog.near);
      sceneFog.far = Math.max(82, sceneFog.far);
      sceneFog.color.copy(_fogColor);
      if (scene.background instanceof THREE.Color) {
        scene.background.copy(_bgColor);
      }
      hemiLight.color.copy(_hemiSky);
      sunLight.color.copy(_sunColor);

      if (trackScene) {
        trackScene.skyDomeMat.color.copy(_domeTint);
        trackScene.deckMat.roughness = 0.25 - 0.17 * rain;
        trackScene.deckMat.clearcoat = 0.72 + 0.28 * rain;
        trackScene.deckMat.clearcoatRoughness = 0.16 - 0.11 * rain;
        _deckTint.copy(_cWhite).lerp(_cWetDeck, rain * 0.85);
        trackScene.deckMat.color.copy(_deckTint);

        if (trackScene.starMat) {
          trackScene.starMat.opacity = Math.max(0.22, 1 - rain * 0.68 - mist * 0.55);
        }
        if (trackScene.beamMat) {
          trackScene.beamMat.opacity = Math.max(0.18, 0.85 - rain * 0.55 - mist * 0.45);
        }
        if (trackScene.sunMat) {
          trackScene.sunMat.color.copy(_cSunWarm).lerp(_cDaySkyFog, Math.max(rain, mist) * 0.75);
        }
      }
    }

    function rebuildTrackScene(track: TrackDef) {
      if (trackScene) {
        scene.remove(trackScene.group);
        trackScene.dispose();
      }
      trackScene = buildTrackAndEnvironment(track, maxAnisotropy, isSoftwareGl, isTouchDevice);
      scene.add(trackScene.group);
      // Lower sun / moon angles create readable long shadows and stronger surface relief.
      // Keep the shadow camera centred on the course origin for both biomes.
      const isNight = track.biome === 'starry_night';
      // Expand the shadow frustum with epic circuits so distant course sections
      // keep readable contact shadows instead of falling outside the light camera.
      const trackExtent = track.samples.reduce(
        (extent, sample) => Math.max(extent, Math.abs(sample.x), Math.abs(sample.z)),
        0,
      );
      const shadowExtent = Math.max(115, trackExtent + 42);
      const shadowCamera = sunLight.shadow.camera as THREE.OrthographicCamera;
      shadowCamera.left = -shadowExtent;
      shadowCamera.right = shadowExtent;
      shadowCamera.top = shadowExtent;
      shadowCamera.bottom = -shadowExtent;
      shadowCamera.updateProjectionMatrix();

      // Match the light source to the visible sun / moon placed by sceneBuilder.
      const dusk = track.biome === 'volcanic_dusk';
      const snow = track.biome === 'alpine_snow';
      sunLight.position.set(
        isNight ? 140 : dusk ? -175 : snow ? -90 : -145,
        isNight ? 44 : dusk ? 28 : snow ? 96 : 58,
        isNight ? -175 : dusk ? -118 : snow ? -145 : -175,
      );
      sunLight.target.position.set(0, 0, 0);
      sunLight.target.updateMatrixWorld();
      sunLight.shadow.needsUpdate = true;
      // Biome-specific equirect procedural sky; three converts it to PMREM automatically.
      scene.environment = getEnvironmentTexture(track.biome);
      scene.environmentIntensity =
        track.biome === 'starry_night' ? 0.55 :
        track.biome === 'alpine_snow' ? 0.96 :
        track.biome === 'volcanic_dusk' ? 0.78 : 0.88;
    }

    rebuildTrackScene(activeTrack);

    function createStateForMode() {
      const mode = playModeRef.current;
      const basePresets = presetsRef.current;
      const selectedWeather = weatherModeRef.current;
      if (mode === 'local') {
        const p1Idx = presetIdxRef.current;
        const p2Idx =
          preset2IdxRef.current === p1Idx
            ? (p1Idx + 1) % basePresets.length
            : preset2IdxRef.current;
        rebuildKartRigs(basePresets);
        const slots: HumanSlotDef[] = [
          { slot: 0, presetIndex: p1Idx },
          { slot: 1, presetIndex: p2Idx },
        ];
        return createInitialRaceState(activeTrack, slots, basePresets, selectedWeather);
      }
      if (mode === 'online' && onlineRoomRef.current && onlineRoomRef.current.players.length > 0) {
        const slotPresets = basePresets.map((p) => ({ ...p }));
        onlineRoomRef.current.players.forEach((p) => {
          slotPresets[p.slot] = { ...p.preset };
        });
        rebuildKartRigs(slotPresets);
        const slots: HumanSlotDef[] = onlineRoomRef.current.players.map((p) => ({
          slot: p.slot,
          presetIndex: p.slot,
          name: p.name,
        }));
        return createInitialRaceState(
          activeTrack,
          slots,
          slotPresets,
          onlineRoomRef.current.weatherMode ?? selectedWeather,
        );
      }
      rebuildKartRigs(basePresets);
      return createInitialRaceState(activeTrack, presetIdxRef.current, basePresets, selectedWeather);
    }

    let raceState = createStateForMode();
    applyWeatherAtmosphere(activeTrack, raceState.rainIntensity, raceState.fogIntensity);

    function getPrimaryKart() {
      if (playModeRef.current === 'online' && onlineSlotRef.current !== null) {
        return (
          raceState.karts.find((k) => k.playerSlot === onlineSlotRef.current) ??
          raceState.karts.find((k) => k.isPlayer) ??
          raceState.karts[0]
        );
      }
      return (
        raceState.karts.find((k) => k.playerSlot === 0) ??
        raceState.karts.find((k) => k.isPlayer) ??
        raceState.karts[0]
      );
    }

    function resetCameraAnchors() {
      const p1 = getPrimaryKart();
      const s1 = sampleTrackAtS(activeTrack, p1.s);
      _camCurrentPos.set(
        p1.worldX - s1.tx * 8.8 + s1.ux * 4.2,
        p1.worldY - s1.ty * 8.8 + s1.uy * 4.2,
        p1.worldZ - s1.tz * 8.8 + s1.uz * 4.2,
      );
      _camCurrentLook.set(
        p1.worldX + s1.tx * 9.5 + s1.ux * 1.1,
        p1.worldY + s1.ty * 9.5 + s1.uy * 1.1,
        p1.worldZ + s1.tz * 9.5 + s1.uz * 1.1,
      );
      camera.position.copy(_camCurrentPos);
      camera.lookAt(_camCurrentLook);

      const p2 = raceState.karts.find((k) => k.playerSlot === 1) ?? p1;
      const s2 = sampleTrackAtS(activeTrack, p2.s);
      _cam2CurrentPos.set(
        p2.worldX - s2.tx * 8.8 + s2.ux * 4.2,
        p2.worldY - s2.ty * 8.8 + s2.uy * 4.2,
        p2.worldZ - s2.tz * 8.8 + s2.uz * 4.2,
      );
      _cam2CurrentLook.set(
        p2.worldX + s2.tx * 9.5 + s2.ux * 1.1,
        p2.worldY + s2.ty * 9.5 + s2.uy * 1.1,
        p2.worldZ + s2.tz * 9.5 + s2.uz * 1.1,
      );
      camera2.position.copy(_cam2CurrentPos);
      camera2.lookAt(_cam2CurrentLook);
    }

    resetCameraAnchors();

    let lastTrackId = activeTrack.id;
    let lastTrackVersion = trackVerRef.current;
    let lastWeatherMode: WeatherMode = weatherModeRef.current;
    let lastPresetVer = presetVerRef.current;
    let lastPresetIdx = presetIdxRef.current;
    let lastPreset2Idx = preset2IdxRef.current;
    let lastPlayMode: PlayMode = playModeRef.current;
    let lastRunId = runIdRef.current;
    let lastPhase: GamePhase = phaseRef.current;
    let finishReported = false;
    let inputSendTimer = 0;

    // Online local-player SFX edge detectors
    let prevOnlineCountdownInt = 3;
    let prevOnlineBoostTimer = 0;
    let prevOnlineAirborne = false;
    let prevOnlineItem = 'none';
    let prevOnlineSurface: KartSurfaceType = 'track';
    let prevOnlineLap = 1;
    let prevOnlineStaggerTimer = 0;

    let viewW = container.clientWidth || window.innerWidth;
    let viewH = container.clientHeight || window.innerHeight;
    let lastSplitActive = false;
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let outputPass: OutputPass | null = null;
    let scenePass: SplitSceneRenderPass | null = null;

    const updateCameraAspects = (isSplit: boolean) => {
      if (isSplit) {
        const halfW = Math.max(1, Math.floor(viewW / 2));
        const rightW = Math.max(1, viewW - halfW);
        camera.aspect = halfW / Math.max(1, viewH);
        camera.updateProjectionMatrix();
        camera2.aspect = rightW / Math.max(1, viewH);
        camera2.updateProjectionMatrix();
      } else {
        camera.aspect = viewW / Math.max(1, viewH);
        camera.updateProjectionMatrix();
      }
      lastSplitActive = isSplit;
    };

    const handleResize = () => {
      viewW = container.clientWidth || window.innerWidth;
      viewH = container.clientHeight || window.innerHeight;
      updateCameraAspects(playModeRef.current === 'local' && phaseRef.current !== 'title');
      renderer.setSize(viewW, viewH, false);
      if (composer) composer.setSize(viewW, viewH);
    };
    handleResize();
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(viewW, viewH);
      scenePass = new SplitSceneRenderPass(
        scene,
        camera,
        camera2,
        () => playModeRef.current === 'local' && phaseRef.current !== 'title',
        () => ({ width: viewW, height: viewH }),
      );
      composer.addPass(scenePass);
      bloomPass = new UnrealBloomPass(new THREE.Vector2(viewW, viewH), 0.36, 0.42, 0.74);
      composer.addPass(bloomPass);
      outputPass = new OutputPass();
      composer.addPass(outputPass);
    }
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(container);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let hudTimer = 0;
    let animClock = 0;

    const freeCameraMovementCodes = new Set([
      'KeyW', 'KeyA', 'KeyS', 'KeyD',
      'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
      'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight',
    ]);
    const onFreeCameraKeyDown = (event: KeyboardEvent) => {
      if (!freeCameraModeRef.current || !freeCameraMovementCodes.has(event.code)) return;
      event.preventDefault();
      freeCameraKeys.add(event.code);
    };
    const onFreeCameraKeyUp = (event: KeyboardEvent) => {
      freeCameraKeys.delete(event.code);
    };
    const onFreeCameraPointerDown = (event: PointerEvent) => {
      if (!freeCameraModeRef.current || event.button !== 0) return;
      freeCameraDragging = true;
      freeCameraPointerX = event.clientX;
      freeCameraPointerY = event.clientY;
      renderer.domElement.setPointerCapture(event.pointerId);
      event.preventDefault();
    };
    const onFreeCameraPointerMove = (event: PointerEvent) => {
      if (!freeCameraModeRef.current || !freeCameraDragging) return;
      const dx = event.clientX - freeCameraPointerX;
      const dy = event.clientY - freeCameraPointerY;
      freeCameraPointerX = event.clientX;
      freeCameraPointerY = event.clientY;
      freeCameraYaw -= dx * 0.0032;
      freeCameraPitch = THREE.MathUtils.clamp(freeCameraPitch - dy * 0.0032, -1.48, 1.48);
      event.preventDefault();
    };
    const onFreeCameraPointerUp = (event: PointerEvent) => {
      freeCameraDragging = false;
      if (renderer.domElement.hasPointerCapture(event.pointerId)) {
        renderer.domElement.releasePointerCapture(event.pointerId);
      }
    };
    const onFreeCameraWheel = (event: WheelEvent) => {
      if (!freeCameraModeRef.current) return;
      const forward = Math.cos(freeCameraPitch);
      freeCameraPosition.x += Math.sin(freeCameraYaw) * forward * Math.sign(event.deltaY) * 2.4;
      freeCameraPosition.y += Math.sin(freeCameraPitch) * Math.sign(event.deltaY) * 2.4;
      freeCameraPosition.z -= Math.cos(freeCameraYaw) * forward * Math.sign(event.deltaY) * 2.4;
      event.preventDefault();
    };
    const onFreeCameraContextMenu = (event: MouseEvent) => {
      if (freeCameraModeRef.current) event.preventDefault();
    };
    const onFreeCameraBlur = () => {
      freeCameraKeys.clear();
      freeCameraDragging = false;
    };
    window.addEventListener('keydown', onFreeCameraKeyDown, { passive: false });
    window.addEventListener('keyup', onFreeCameraKeyUp);
    renderer.domElement.addEventListener('pointerdown', onFreeCameraPointerDown);
    renderer.domElement.addEventListener('pointermove', onFreeCameraPointerMove);
    renderer.domElement.addEventListener('pointerup', onFreeCameraPointerUp);
    renderer.domElement.addEventListener('pointercancel', onFreeCameraPointerUp);
    renderer.domElement.addEventListener('wheel', onFreeCameraWheel, { passive: false });
    renderer.domElement.addEventListener('contextmenu', onFreeCameraContextMenu);


    function buildHudSnapshot(): HudSnapshot {
      const player = getPrimaryKart();
      const p2Kart =
        playModeRef.current === 'local'
          ? raceState.karts.find((k) => k.playerSlot === 1)
          : undefined;
      const palette = activeHudPresets;
      const standings = [...raceState.karts]
        .sort((a, b) => a.rank - b.rank)
        .map((k) => ({
          id: k.id,
          name: k.name,
          rank: k.rank,
          isPlayer: k.isPlayer,
          playerSlot: k.playerSlot,
          finishTime: k.finishTime,
          color: (palette[k.presetIndex] ?? palette[0]).bodyColor,
        }));

      const p2Summary: PlayerHudSummary | undefined = p2Kart
        ? {
            name: p2Kart.name,
            surfaceType: p2Kart.surfaceType,
            canRecover: p2Kart.surfaceType !== 'track' ||
              Math.abs(p2Kart.lateral) > raceState.track.halfWidth - 0.75,
            lap: p2Kart.lap,
            rank: p2Kart.rank,
            speedKmh: Math.round(Math.abs(p2Kart.speed) * 3.1),
            item: p2Kart.item,
            itemCharges: p2Kart.itemCharges,
            smartAssistActive: p2Kart.smartAssistActive,
            isBoosting: p2Kart.boostTimer > 0,
            isStarred: p2Kart.starTimer > 0,
            isAirborne: p2Kart.airborne,
            driftCharge: p2Kart.driftCharge,
            bestLapTime: p2Kart.bestLapTime,
            finishTime: p2Kart.finished ? p2Kart.finishTime : null,
            boostCount: p2Kart.boostCount,
            finished: p2Kart.finished,
          }
        : undefined;

      return {
        phase: phaseRef.current,
        playMode: playModeRef.current,
        countdown: raceState.countdown,
        raceTime: raceState.raceTime,
        lap: player.lap,
        totalLaps: raceState.track.totalLaps,
        rank: player.rank,
        totalKarts: raceState.karts.length,
        speedKmh: Math.round(Math.abs(player.speed) * 3.1),
        item: player.item,
        itemCharges: player.itemCharges,
        smartAssistActive: player.smartAssistActive,
        isBoosting: player.boostTimer > 0,
        isStarred: player.starTimer > 0,
        isAirborne: player.airborne,
        driftCharge: player.driftCharge,
        bestLapTime: player.bestLapTime,
        finishTime: player.finished ? player.finishTime : null,
        boostCount: player.boostCount,
        bannerText: raceState.bannerText,
        weatherMode: raceState.weatherMode,
        weather: raceState.weather,
        gripFactor: raceState.gripFactor,
        surfaceType: player.surfaceType,
        canRecover: player.surfaceType !== 'track' ||
          Math.abs(player.lateral) > raceState.track.halfWidth - 0.75,
        p2: p2Summary,
        standings,
        minimapKarts: raceState.karts.map((k) => ({
          id: k.id,
          x: k.worldX,
          z: k.worldZ,
          isPlayer: k.isPlayer,
          playerSlot: k.playerSlot,
          color: (palette[k.presetIndex] ?? palette[0]).bodyColor,
        })),
      };
    }

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function updateFollowCamera(
      cam: THREE.PerspectiveCamera,
      curPos: THREE.Vector3,
      curLook: THREE.Vector3,
      tgtPos: THREE.Vector3,
      tgtLook: THREE.Vector3,
      kart: (typeof raceState.karts)[number],
      currentPhase: GamePhase,
      currentSettings: AccessibilitySettings,
      dt: number,
    ) {
      const pSample = sampleTrackAtS(activeTrack, kart.s);
      const isFirstPerson =
        currentSettings.cameraMode === 'first_person' && currentPhase !== 'gameover';
      const driftBlend = THREE.MathUtils.clamp(kart.driftCharge / 2, 0, 1);

      if (currentPhase === 'gameover') {
        const backDist = 11.5;
        const heightDist = 5.2;
        const orbit = animClock * 0.65;
        cam.up.set(0, 1, 0);
        tgtPos.set(
          kart.worldX + Math.cos(orbit) * backDist,
          kart.worldY + heightDist,
          kart.worldZ + Math.sin(orbit) * backDist,
        );
        tgtLook.set(kart.worldX, kart.worldY + 1.2, kart.worldZ);
      } else if (isFirstPerson) {
        const sinH = Math.sin(kart.heading);
        const cosH = Math.cos(kart.heading);
        const dirX = pSample.tx * cosH + pSample.rx * sinH;
        const dirY = pSample.ty * cosH + pSample.ry * sinH;
        const dirZ = pSample.tz * cosH + pSample.rz * sinH;
        const pitchLift = -kart.visualPitch * 0.55;
        const eyeHeight = 1.33;
        const eyeBack = 0.37;

        cam.up.set(pSample.ux, pSample.uy, pSample.uz);
        tgtPos.set(
          kart.worldX - dirX * eyeBack + pSample.ux * eyeHeight,
          kart.worldY - dirY * eyeBack + pSample.uy * eyeHeight,
          kart.worldZ - dirZ * eyeBack + pSample.uz * eyeHeight,
        );
        tgtLook.set(
          kart.worldX + dirX * 15.0 + pSample.ux * (0.36 + pitchLift),
          kart.worldY + dirY * 15.0 + pSample.uy * (0.36 + pitchLift),
          kart.worldZ + dirZ * 15.0 + pSample.uz * (0.36 + pitchLift),
        );
      } else {
        // Give the chase camera a little more breathing room as speed rises.
        const speedBlend = THREE.MathUtils.clamp(Math.abs(kart.speed) / 48, 0, 1);
        const backDist = 8.8 + speedBlend * 0.85;
        const heightDist = 4.2 + speedBlend * 0.28;
        const sinH = Math.sin(kart.heading);
        const cosH = Math.cos(kart.heading);
        const dirX = pSample.tx * cosH + pSample.rx * sinH;
        const dirY = pSample.ty * cosH + pSample.ry * sinH;
        const dirZ = pSample.tz * cosH + pSample.rz * sinH;

        // A restrained roll makes cornering weight visible without causing
        // motion sickness; reduced-camera-motion also softens the effect.
        const cameraMotionScale = currentSettings.reducedCameraMotion ? 0.22 : 1;
        // Keep the exit of a committed drift visible by looking into the slide.
        const driftCameraOffset = kart.driftDir * driftBlend * 0.58 * cameraMotionScale;
        const cameraRoll = THREE.MathUtils.clamp(
          kart.visualTilt * (currentSettings.reducedCameraMotion ? 0.035 : 0.14),
          -0.04,
          0.04,
        );
        cam.up
          .set(0, 1, 0)
          .addScaledVector(_vX.set(pSample.rx, pSample.ry, pSample.rz), -cameraRoll)
          .normalize();
        tgtPos.set(
          kart.worldX - dirX * backDist - pSample.rx * driftCameraOffset * 0.32 + pSample.ux * heightDist,
          kart.worldY - dirY * backDist - pSample.ry * driftCameraOffset * 0.32 + pSample.uy * heightDist,
          kart.worldZ - dirZ * backDist - pSample.rz * driftCameraOffset * 0.32 + pSample.uz * heightDist,
        );
        tgtLook.set(
          kart.worldX + dirX * (9.5 + speedBlend * 2.5) + pSample.rx * driftCameraOffset * 0.82 + pSample.ux * 1.4,
          kart.worldY + dirY * (9.5 + speedBlend * 2.5) + pSample.ry * driftCameraOffset * 0.82 + pSample.uy * 1.4,
          kart.worldZ + dirZ * (9.5 + speedBlend * 2.5) + pSample.rz * driftCameraOffset * 0.82 + pSample.uz * 1.4,
        );
      }

      const camDamp = isSoftwareGl || isFirstPerson ? 1 : 1 - Math.exp(-8.5 * dt);
      curPos.lerp(tgtPos, camDamp);
      curLook.lerp(tgtLook, camDamp);
      cam.position.copy(curPos);

      // Screen-shake & camera-stagger on wall, hazard, or kart collisions (1st & 3rd person)
      const rawStagger =
        kart.impactStaggerTimer > 0
          ? Math.min(1, kart.impactStaggerTimer / 0.45) * Math.max(0.28, kart.impactIntensity)
          : kart.wallScrapeTimer > 0
          ? Math.min(1, kart.wallScrapeTimer / 0.22) * 0.45
          : kart.hitSlowTimer > 0
          ? Math.min(1, kart.hitSlowTimer / 0.6) * 0.55
          : 0;
      const shakeScale = currentSettings.reducedCameraMotion ? 0.2 : 1.0;
      const stagger = currentPhase !== 'gameover' ? rawStagger * shakeScale : 0;

      if (stagger > 0.005) {
        const shakeR =
          (Math.sin(animClock * 68) * 0.65 + Math.cos(animClock * 113) * 0.35) *
          (isFirstPerson ? 0.085 : 0.34) *
          stagger;
        const shakeU =
          (Math.cos(animClock * 82) * 0.6 + Math.sin(animClock * 47) * 0.4) *
          (isFirstPerson ? 0.055 : 0.22) *
          stagger;
        const lateralJolt = -kart.impactSide * stagger * (isFirstPerson ? 0.055 : 0.42);
        const totalR = shakeR + lateralJolt;
        const camRoll =
          (kart.impactSide * 0.055 + Math.sin(animClock * 54) * 0.03) * stagger;

        cam.position.x += pSample.rx * totalR + pSample.ux * shakeU;
        cam.position.y += pSample.ry * totalR + pSample.uy * shakeU;
        cam.position.z += pSample.rz * totalR + pSample.uz * shakeU;

        _vZ.copy(curLook).addScaledVector(
          _vX.set(pSample.rx, pSample.ry, pSample.rz),
          totalR * 0.45,
        );
        _vZ.addScaledVector(_vY.set(pSample.ux, pSample.uy, pSample.uz), shakeU * 0.45);
        cam.up.addScaledVector(_vX, camRoll).normalize();
        cam.lookAt(_vZ);
      } else {
        cam.lookAt(curLook);
      }

      const baseFov = isFirstPerson ? 77 : 62;
      const staggerFovDip = -3.8 * stagger;
      const targetFov = currentSettings.reducedCameraMotion
        ? baseFov + staggerFovDip * 0.35
: baseFov +
          Math.min(
            13.5,
            (Math.abs(kart.speed) / 50) * 8 +
              (kart.boostTimer > 0 ? 4 : 0) +
              (kart.driftDir !== 0 ? driftBlend * 1.5 : 0),
          ) +
          staggerFovDip;
      if (Math.abs(cam.fov - targetFov) > 0.1) {
        cam.fov += (targetFov - cam.fov) * Math.min(1, 10 * dt);
        cam.updateProjectionMatrix();
      }
    }

    function syncOnlineRaceState(dt: number, currentPhase: GamePhase) {
      const room = onlineRoomRef.current;
      const netRace = room?.race;
      if (!room || !netRace) return;

      const slotPresets = presetsRef.current.map((p) => ({ ...p }));
      room.players.forEach((p) => {
        slotPresets[p.slot] = { ...p.preset };
      });
      rebuildKartRigs(slotPresets);

      const needRebuildKarts =
        raceState.karts.length !== netRace.karts.length ||
        netRace.karts.some((nk, idx) => raceState.karts[idx]?.id !== nk.id);

      if (needRebuildKarts) {
        raceState = createStateForMode();
        itemVisualStates.clear();
        activeItemVisuals.clear();
        itemVisualsPrimed = false;
      }

      const blend = isSoftwareGl ? 1 : Math.min(1, 14 * dt);
      const len = activeTrack.totalLength;

      netRace.karts.forEach((nk, idx) => {
        const k = raceState.karts[idx];
        if (!k) return;
        const ds = wrapDeltaS(nk.s, k.s, len);
        if (Math.abs(ds) > 14) {
          k.s = nk.s;
          k.lateral = nk.lateral;
          k.jumpY = nk.jumpY;
        } else {
          k.s = (((k.s + ds * blend) % len) + len) % len;
          k.lateral += (nk.lateral - k.lateral) * blend;
          k.jumpY += (nk.jumpY - k.jumpY) * blend;
        }
        k.heading += (nk.heading - k.heading) * blend;
        k.visualTilt += (nk.visualTilt - k.visualTilt) * blend;
        k.visualPitch += (nk.visualPitch - k.visualPitch) * blend;
        k.visualSteer += (nk.visualSteer - k.visualSteer) * blend;

        k.name = nk.name;
        k.playerSlot = nk.slot;
        k.isPlayer = nk.slot !== null;
        k.presetIndex = nk.presetIndex;
        k.speed = nk.speed;
        k.jumpVy = nk.jumpVy;
        k.airborne = nk.airborne;
        k.lap = nk.lap;
        k.finished = nk.finished;
        k.finishTime = nk.finishTime;
        k.bestLapTime = nk.bestLapTime;
        k.rank = nk.rank;
        k.boostTimer = nk.boostTimer;
        k.starTimer = nk.starTimer;
        k.driftDir = nk.driftDir;
        k.driftCharge = nk.driftCharge;
        k.smartAssistActive = nk.smartAssistActive;
        k.item = nk.item;
        k.itemCharges = nk.itemCharges;
        k.boostCount = nk.boostCount;
        k.hitSpinTimer = nk.hitSpinTimer ?? 0;
        k.hitSlowTimer = nk.hitSlowTimer ?? 0;
        k.hitSpinDir = nk.hitSpinDir ?? 1;
        k.wallScrapeTimer = nk.wallScrapeTimer ?? 0;
        k.impactStaggerTimer = nk.impactStaggerTimer ?? 0;
        k.impactIntensity = nk.impactIntensity ?? 0;
        k.gearShiftTimer = nk.gearShiftTimer ?? 0;
        k.gearShiftDir = nk.gearShiftDir ?? 1;
        k.impactSide = nk.impactSide ?? 0;
        const nextSurfaceType = nk.surfaceType ?? 'track';
        const nextWaterDepth = nk.waterDepth ?? 0;
        const nextSurfaceGroundY = Number.isFinite(nk.surfaceGroundY)
          ? nk.surfaceGroundY
          : sampleTrackAtS(activeTrack, k.s).y;
        if (nextSurfaceType !== k.surfaceType) {
          k.surfaceType = nextSurfaceType;
          k.waterDepth = nextWaterDepth;
          k.surfaceGroundY = nextSurfaceGroundY;
        } else {
          k.waterDepth += (nextWaterDepth - k.waterDepth) * blend;
          k.surfaceGroundY += (nextSurfaceGroundY - k.surfaceGroundY) * blend;
        }
        k.wheelSpin += k.speed * dt * 1.15;

        const samp = sampleTrackAtS(activeTrack, k.s);
        k.worldX = samp.x + samp.rx * k.lateral + (k.surfaceType === 'track' ? samp.ux * k.jumpY : 0);
        k.worldY = k.surfaceGroundY + k.jumpY;
        k.worldZ = samp.z + samp.rz * k.lateral + (k.surfaceType === 'track' ? samp.uz * k.jumpY : 0);
      });

      raceState.countdown = netRace.countdown;
      raceState.raceTime = netRace.raceTime;
      raceState.finished = netRace.finished;
      raceState.bannerText = netRace.bannerText;
      raceState.weatherMode = room.weatherMode;
      raceState.weather = netRace.weather;
      raceState.rainIntensity = netRace.rainIntensity;
      raceState.fogIntensity = netRace.fogIntensity;
      raceState.gripFactor = netRace.gripFactor;
      netRace.itemBoxCooldowns.forEach((cd, idx) => {
        if (raceState.itemBoxes[idx]) raceState.itemBoxes[idx].cooldown = cd;
      });

      if (currentPhase === 'playing') {
        const cdInt = Math.ceil(netRace.countdown);
        if (cdInt !== prevOnlineCountdownInt) {
          arcadeAudio.playCountdown(cdInt);
          prevOnlineCountdownInt = cdInt;
        }

        const localKart = getPrimaryKart();
        if (localKart.surfaceType !== prevOnlineSurface) {
          spawnSurfaceEntryEffect(localKart, localKart.surfaceType);
          prevOnlineSurface = localKart.surfaceType;
        }
        if (localKart.airborne && !prevOnlineAirborne) {
          arcadeAudio.playJump();
        } else if (!localKart.airborne && prevOnlineAirborne) {
          arcadeAudio.playLand();
          for (let k = 0; k < 8; k++) {
            spawnParticle(
              localKart.worldX + (Math.random() - 0.5) * 1.6,
              localKart.worldY + 0.25,
              localKart.worldZ + (Math.random() - 0.5) * 1.6,
              (Math.random() - 0.5) * 6,
              2 + Math.random() * 2.5,
              (Math.random() - 0.5) * 6,
              '#fbbf24',
              0.35,
            );
          }
        }
        prevOnlineAirborne = localKart.airborne;

        if (localKart.boostTimer > prevOnlineBoostTimer + 0.3) {
          arcadeAudio.playBoost();
        }
        prevOnlineBoostTimer = localKart.boostTimer;

        if (localKart.item !== 'none' && prevOnlineItem === 'none') {
          arcadeAudio.playPickup();
        }
        prevOnlineItem = localKart.item;

        if (localKart.lap > prevOnlineLap) {
          arcadeAudio.playLap();
        }
        prevOnlineLap = localKart.lap;

        if (localKart.impactStaggerTimer > prevOnlineStaggerTimer + 0.08) {
          const intensity = Math.max(0.25, localKart.impactIntensity);
          arcadeAudio.playWallImpact(intensity);
          const lSamp = sampleTrackAtS(activeTrack, localKart.s);
          const sideDir = localKart.impactSide || 1;
          spawnImpactBurst(
            localKart.worldX + lSamp.rx * sideDir * 0.9,
            localKart.worldY + 0.45,
            localKart.worldZ + lSamp.rz * sideDir * 0.9,
            intensity,
            '#fbbf24',
          );
        }
        prevOnlineStaggerTimer = localKart.impactStaggerTimer;
      }

      if (netRace.finished && !finishReported) {
        finishReported = true;
        arcadeAudio.playFinish();
        arcadeAudio.stopEngine();
        onFinishRef.current(buildHudSnapshot());
      }
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
      animClock += dt;

      const currentPhase = phaseRef.current;
      const currentSettings = accessRef.current;
      const mode = playModeRef.current;

      if (presetVerRef.current !== lastPresetVer) {
        lastPresetVer = presetVerRef.current;
        if (mode !== 'online') {
          rebuildKartRigs(presetsRef.current);
        }
      }

      if (trackIdRef.current !== lastTrackId || trackVerRef.current !== lastTrackVersion) {
        lastTrackId = trackIdRef.current;
        lastTrackVersion = trackVerRef.current;
        activeTrack = resolveActiveTrack();
        rebuildTrackScene(activeTrack);
        raceState = createStateForMode();
        itemVisualStates.clear();
        activeItemVisuals.clear();
        itemVisualsPrimed = false;
        applyWeatherAtmosphere(activeTrack, raceState.rainIntensity, raceState.fogIntensity);
        finishReported = false;
        resetCameraAnchors();
      }

      if (weatherModeRef.current !== lastWeatherMode) {
        lastWeatherMode = weatherModeRef.current;
        if (currentPhase === 'title') {
          raceState.weatherMode = weatherModeRef.current;
          const rw = resolveWeatherAtTime(
            raceState.weatherMode,
            activeTrack.id,
            0,
            activeTrack.chaosLevel,
          );
          raceState.weather = rw.condition;
          raceState.rainIntensity = rw.rainIntensity;
          raceState.fogIntensity = rw.fogIntensity;
          raceState.gripFactor = getWeatherPhysics(rw.rainIntensity, rw.fogIntensity).gripFactor;
          applyWeatherAtmosphere(activeTrack, raceState.rainIntensity, raceState.fogIntensity);
        }
      }

      if (
        presetIdxRef.current !== lastPresetIdx ||
        preset2IdxRef.current !== lastPreset2Idx ||
        mode !== lastPlayMode ||
        runIdRef.current !== lastRunId
      ) {
        lastPresetIdx = presetIdxRef.current;
        lastPreset2Idx = preset2IdxRef.current;
        lastPlayMode = mode;
        lastRunId = runIdRef.current;
        raceState = createStateForMode();
        itemVisualStates.clear();
        activeItemVisuals.clear();
        itemVisualsPrimed = false;
        applyWeatherAtmosphere(activeTrack, raceState.rainIntensity, raceState.fogIntensity);
        finishReported = false;
        prevOnlineCountdownInt = 3;
        prevOnlineBoostTimer = 0;
        prevOnlineAirborne = false;
        prevOnlineItem = 'none';
        prevOnlineSurface = 'track';
        prevOnlineLap = 1;
        resetCameraAnchors();
      }

      const shouldSplit = mode === 'local' && currentPhase !== 'title';
      if (shouldSplit !== lastSplitActive) {
        updateCameraAspects(shouldSplit);
      }

      if (currentPhase !== lastPhase) {
        if (currentPhase === 'playing') {
          arcadeAudio.startEngine();
        } else {
          arcadeAudio.stopEngine();
        }
        lastPhase = currentPhase;
      }

      if (trackScene) {
        trackScene.guideArrowsGroup.visible = currentSettings.trackGuides;
        trackScene.boostMaterials.forEach((mat) => {
          if (mat.map) {
            mat.map.offset.y = (mat.map.offset.y - dt * 1.8) % 1;
          }
        });
        if (trackScene.waterMaterial) {
          const waterMap = trackScene.waterMaterial.map;
          if (waterMap) {
            // River ribbon U follows the channel; keep only a tiny cross-channel drift on V.
            waterMap.offset.x = (waterMap.offset.x + dt * 0.024) % 1;
            waterMap.offset.y = (waterMap.offset.y + dt * 0.003) % 1;
          }
          const waterNormalMap = trackScene.waterMaterial.normalMap;
          if (waterNormalMap) {
            waterNormalMap.offset.x = (waterNormalMap.offset.x + dt * 0.03) % 1;
            waterNormalMap.offset.y = (waterNormalMap.offset.y + dt * 0.006) % 1;
          }
        }
        if (trackScene.coastalWater) {
          const waterShader = trackScene.coastalWater.material as THREE.ShaderMaterial;
          const timeUniform = waterShader.uniforms.time;
          if (timeUniform) timeUniform.value += dt * 0.22;
        }
        trackScene.updateWaterCaustics(animClock);
        if (trackScene.ferrisWheel) {
          trackScene.ferrisWheel.rotation.x += dt * 0.25;
        }
        trackScene.itemMeshes.forEach((mesh, idx) => {
          const runtime = raceState.itemBoxes[idx];
          if (runtime) {
            mesh.visible = runtime.cooldown <= 0;
          }
          if (mesh.visible) {
            mesh.rotation.y += dt * 1.9;
            mesh.children[1].rotation.x += dt * 2.4;
          }
        });
        trackScene.hazardMeshes.forEach((hzMesh, idx) => {
          hzMesh.rotateY(dt * (idx % 2 === 0 ? 3.2 : -3.2));
        });
      }

      if (mode === 'online' && onlineRoomRef.current?.race && currentPhase !== 'title') {
        if (currentPhase === 'playing') {
          inputSendTimer += dt;
          if (
            inputSendTimer >= 0.05 ||
            inputRef.current.jumpPressed ||
            inputRef.current.useItemPressed ||
            inputRef.current.recoverPressed
          ) {
            inputSendTimer = 0;
            onSendOnlineInputRef.current(
              { ...inputRef.current },
              currentSettings.smartSteering,
              currentSettings.autoAccelerate,
            );
            inputRef.current.useItemPressed = false;
            inputRef.current.jumpPressed = false;
            inputRef.current.recoverPressed = false;
          }
        } else if (currentPhase === 'paused') {
          inputSendTimer += dt;
          if (inputSendTimer >= 0.1) {
            inputSendTimer = 0;
            onSendOnlineInputRef.current(
              {
                steer: 0,
                throttle: false,
                brake: false,
                drift: false,
                useItemPressed: false,
                jumpPressed: false,
              },
              currentSettings.smartSteering,
              currentSettings.autoAccelerate,
            );
          }
        }
        syncOnlineRaceState(dt, currentPhase);
      } else if (currentPhase === 'title') {
        stepRaceSimulation(raceState, inputRef.current, currentSettings, dt, true);
      } else if (currentPhase === 'playing' && freeCameraModeRef.current) {
        // Freeze local race simulation while the player inspects the scenery.
        inputRef.current.useItemPressed = false;
        inputRef.current.jumpPressed = false;
        input2Ref.current.useItemPressed = false;
        input2Ref.current.jumpPressed = false;
      } else if (currentPhase === 'playing') {
        const simInput =
          mode === 'local'
            ? { 0: { input: inputRef.current }, 1: { input: input2Ref.current } }
            : inputRef.current;

        // Use the same bounded, positive simulation step as the render loop.
        // Passing rawDt directly can be zero at timer-resolution boundaries and
        // leave the pre-race countdown stuck even while frames continue rendering.
        const events = stepRaceSimulation(
          raceState,
          simInput,
          currentSettings,
          dt,
          false,
        );
        inputRef.current.useItemPressed = false;
        inputRef.current.jumpPressed = false;
        input2Ref.current.useItemPressed = false;
        input2Ref.current.jumpPressed = false;

        if (events.countdownTick !== null) {
          arcadeAudio.playCountdown(events.countdownTick);
        }
        if (events.playerJumped) {
          arcadeAudio.playJump();
        }
        if (events.playerLanded) {
          arcadeAudio.playLand();
          const p = getPrimaryKart();
          if (p) {
            const landingStrength = events.playerLandingImpact;
            const landingParticles = 6 + Math.round(landingStrength * 10);
            for (let k = 0; k < landingParticles; k++) {
              const spread = 1.2 + landingStrength * 0.9;
              spawnParticle(
                p.worldX + (Math.random() - 0.5) * spread,
                p.worldY + 0.22,
                p.worldZ + (Math.random() - 0.5) * spread,
                (Math.random() - 0.5) * (4 + landingStrength * 4),
                1.4 + Math.random() * (1.4 + landingStrength * 2),
                (Math.random() - 0.5) * (4 + landingStrength * 4),
                landingStrength > 0.65 ? '#fbbf24' : '#cbd5e1',
                0.28 + landingStrength * 0.18,
              );
            }
          }
        }
        if (events.playerBoosted) {
          arcadeAudio.playBoost();
        }
        if (events.playerPickedItem) {
          arcadeAudio.playPickup();
        }
        if (events.playerLapCompleted !== null) {
          arcadeAudio.playLap();
        }
        if (events.weatherChanged !== null) {
          arcadeAudio.playWeatherChange(events.weatherChanged === 'rain');
        }
        if (events.playerSurfaceChanged) {
          const kart = getPrimaryKart();
          spawnSurfaceEntryEffect(kart, events.playerSurfaceChanged);
        }
        if (events.playerHitHazard) {
          arcadeAudio.playHazardBump();
          const p = getPrimaryKart();
          if (p) {
            spawnImpactBurst(
              p.worldX,
              p.worldY + 0.6,
              p.worldZ,
              p.impactIntensity,
              '#fb7185',
            );
          }
        }
        if (events.playerHitWall > 0) {
          arcadeAudio.playWallImpact(events.playerHitWall);
          const p = getPrimaryKart();
          if (p) {
            const pSamp = sampleTrackAtS(activeTrack, p.s);
            const sideDir = p.impactSide || 1;
            spawnImpactBurst(
              p.worldX + pSamp.rx * sideDir * 0.9,
              p.worldY + 0.45,
              p.worldZ + pSamp.rz * sideDir * 0.9,
              events.playerHitWall,
              '#fbbf24',
            );
          }
        }
        if (raceState.finished && !finishReported) {
          finishReported = true;
          arcadeAudio.playFinish();
          arcadeAudio.stopEngine();
          onFinishRef.current(buildHudSnapshot());
        }
      } else if (currentPhase === 'gameover') {
        stepRaceSimulation(raceState, inputRef.current, currentSettings, dt, true);
      }

      if (currentPhase === 'playing') {
        updateItemVisualEffects();
      }

      applyWeatherAtmosphere(activeTrack, raceState.rainIntensity, raceState.fogIntensity);
      if (activeTrack.chaosLevel === 'extreme' && raceState.rainIntensity > 0.55) {
        const flashPhase = (animClock * 1.7) % 7.5;
        if (flashPhase > 7.25) {
          sunLight.intensity += 2.1;
        }
      }

      const playerKart = getPrimaryKart();
      if (currentPhase === 'playing') {
        arcadeAudio.updateEngine(Math.abs(playerKart.speed) * 3.1, raceState.countdown <= 0);
      }

      syncKartTransforms(true);

      // Continuous surface feedback: twin spray from water, small sand plumes,
      // and light grass dust. Cooldowns are per kart and reuse the particle pool.
      for (const kart of raceState.karts) {
        const cooldown = Math.max(0, (surfaceTrailCooldowns.get(kart.id) ?? 0) - dt);
        const canEmitSurfaceTrail =
          currentPhase === 'playing' &&
          !kart.finished &&
          !kart.airborne &&
          kart.surfaceType !== 'track' &&
          Math.abs(kart.speed) > 5 &&
          cooldown <= 0;

        if (!canEmitSurfaceTrail) {
          surfaceTrailCooldowns.set(kart.id, cooldown);
          continue;
        }

        const sample = sampleTrackAtS(activeTrack, kart.s);
        const sideX = sample.rx;
        const sideZ = sample.rz;
        const interval = kart.surfaceType === 'water' ? 0.095 : kart.surfaceType === 'sand' ? 0.16 : 0.22;
        surfaceTrailCooldowns.set(kart.id, interval);

        const sprayColor =
          kart.surfaceType === 'water' ? '#7dd3fc' :
          kart.surfaceType === 'sand' ? '#d6b47c' : '#86efac';
        const puffY = kart.surfaceType === 'water'
          ? Math.max(kart.worldY + 0.25, 0.19)
          : kart.worldY + 0.12;
        const count = kart.surfaceType === 'water' ? 2 : 1;

        for (let puff = 0; puff < count; puff++) {
          const side = puff === 0 ? -1 : 1;
          const speed = kart.surfaceType === 'water' ? 2.4 + Math.random() * 2.6 : 0.7 + Math.random() * 1.5;
          spawnParticle(
            kart.worldX - sample.tx * 0.75 + sideX * side * 0.62,
            puffY,
            kart.worldZ - sample.tz * 0.75 + sideZ * side * 0.62,
            -sample.tx * speed * 0.35 + sideX * side * speed * 0.5,
            kart.surfaceType === 'water' ? 2.0 + Math.random() * 2.6 : 0.8 + Math.random() * 1.2,
            -sample.tz * speed * 0.35 + sideZ * side * speed * 0.5,
            sprayColor,
            kart.surfaceType === 'water' ? 0.34 : 0.28,
          );
        }
      }

      // Short pooled streaks behind every boosting kart add speed feedback without
      // creating scene objects or allocating geometry during the frame loop.
      for (const kart of raceState.karts) {
        const cooldown = Math.max(0, (boostTrailCooldowns.get(kart.id) ?? 0) - dt);
        if (
          currentPhase === 'playing' &&
          !kart.finished &&
          kart.boostTimer > 0.04 &&
          Math.abs(kart.speed) > 8 &&
          cooldown <= 0
        ) {
          boostTrailCooldowns.set(kart.id, 0.055);
          const trackSample = sampleTrackAtS(activeTrack, kart.s);
          const spread = (Math.random() - 0.5) * 0.62;
          const trailX = kart.worldX - trackSample.tx * 1.25 + trackSample.rx * spread;
          const trailY = kart.worldY - trackSample.ty * 1.25 + 0.3 + Math.random() * 0.28;
          const trailZ = kart.worldZ - trackSample.tz * 1.25 + trackSample.rz * spread;
          const trailSpeed = 3.2 + Math.min(4.8, Math.abs(kart.speed) * 0.13);
          spawnParticle(
            trailX,
            trailY,
            trailZ,
            -trackSample.tx * trailSpeed + trackSample.rx * (Math.random() - 0.5) * 1.8,
            0.7 + Math.random() * 1.5,
            -trackSample.tz * trailSpeed + trackSample.rz * (Math.random() - 0.5) * 1.8,
            kart.starTimer > 0 ? '#facc15' : kart.isPlayer ? '#38bdf8' : '#fb923c',
            0.2 + Math.random() * 0.08,
            true,
          );
        } else {
          boostTrailCooldowns.set(kart.id, cooldown);
        }
      }

      // Update 3D Rain Streaks InstancedMesh around active camera look target(s)
      if (raceState.rainIntensity > 0.03) {
        rainMesh.visible = true;
        rainMat.opacity = Math.min(0.75, raceState.rainIntensity * 0.72);
        const activeCount = Math.max(24, Math.round(MAX_RAIN_DROPS * raceState.rainIntensity));
        for (let i = 0; i < MAX_RAIN_DROPS; i++) {
          if (i >= activeCount) {
            _rainDummy.position.set(0, -150, 0);
            _rainDummy.scale.setScalar(0.001);
            _rainDummy.updateMatrix();
            rainMesh.setMatrixAt(i, _rainDummy.matrix);
            continue;
          }
          const ro = rainOffsets[i];
          const center = shouldSplit && i % 2 === 1 ? _cam2CurrentLook : _camCurrentLook;
          const fallY = ((ro.oy - animClock * ro.speed) % 22 + 22) % 22 - 4;
          const driftX = ((ro.ox - animClock * 5.2) % 48 + 48) % 48 - 24;
          _rainDummy.position.set(center.x + driftX, center.y + fallY, center.z + ro.oz);
          _rainDummy.rotation.set(0, 0, -0.14);
          _rainDummy.scale.set(1, 0.7 + raceState.rainIntensity * 0.5, 1);
          _rainDummy.updateMatrix();
          rainMesh.setMatrixAt(i, _rainDummy.matrix);
        }
        rainMesh.instanceMatrix.needsUpdate = true;
      } else {
        rainMesh.visible = false;
      }

      for (let i = 0; i < MAX_PARTICLES; i++) {
        const p = particles[i];
        if (!p.active) {
          _dummy.position.set(0, -100, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          particleMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        p.life -= dt;
        if (p.life <= 0) {
          p.active = false;
          _dummy.position.set(0, -100, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          particleMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        if (p.streak) {
          p.vy -= 14.5 * dt;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const lifeFrac = p.life / p.maxLife;
        _dummy.position.set(p.x, p.y, p.z);
        if (p.streak) {
          _sparkVelDir.set(p.vx, p.vy, p.vz);
          const vLen = _sparkVelDir.length();
          if (vLen > 0.1) {
            _sparkVelDir.divideScalar(vLen);
            _dummy.quaternion.setFromUnitVectors(_zAxis, _sparkVelDir);
          } else {
            _dummy.quaternion.identity();
          }
          const s = Math.max(0.24, lifeFrac);
          _dummy.scale.set(0.42 * s, 0.42 * s, (1.25 + Math.min(1.8, vLen * 0.08)) * s);
        } else {
          _dummy.quaternion.identity();
          _dummy.scale.setScalar(lifeFrac * 1.1);
        }
        _dummy.updateMatrix();
        particleMesh.setMatrixAt(i, _dummy.matrix);
        particleMesh.setColorAt(i, _color.set(p.color));
      }
      particleMesh.instanceMatrix.needsUpdate = true;
      if (particleMesh.instanceColor) particleMesh.instanceColor.needsUpdate = true;

      const smokeDrag = Math.exp(-2.6 * dt);
      for (let i = 0; i < MAX_SMOKE; i++) {
        const sm = smokes[i];
        if (!sm.active) {
          _smokeDummy.position.set(0, -100, 0);
          _smokeDummy.scale.setScalar(0.001);
          _smokeDummy.updateMatrix();
          smokeMesh.setMatrixAt(i, _smokeDummy.matrix);
          continue;
        }
        sm.life -= dt;
        if (sm.life <= 0) {
          sm.active = false;
          _smokeDummy.position.set(0, -100, 0);
          _smokeDummy.scale.setScalar(0.001);
          _smokeDummy.updateMatrix();
          smokeMesh.setMatrixAt(i, _smokeDummy.matrix);
          continue;
        }
        sm.vx *= smokeDrag;
        sm.vz *= smokeDrag;
        sm.vy += 1.35 * dt;
        sm.x += sm.vx * dt;
        sm.y += sm.vy * dt;
        sm.z += sm.vz * dt;
        const age = 1 - sm.life / sm.maxLife;
        const fadeOut = age > 0.72 ? Math.max(0.05, (1 - age) / 0.28) : 1;
        const scale = sm.baseScale * (0.62 + age * 1.65) * fadeOut;
        _smokeDummy.position.set(sm.x, sm.y, sm.z);
        _smokeDummy.scale.setScalar(scale);
        _smokeDummy.updateMatrix();
        smokeMesh.setMatrixAt(i, _smokeDummy.matrix);
        smokeMesh.setColorAt(i, _color.set(sm.color));
      }
      smokeMesh.instanceMatrix.needsUpdate = true;
      if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;

      if (currentPhase === 'title') {
        const leadKart = raceState.karts[0];
        const angle = animClock * 0.22;
        const radius = 34;
        _camTargetPos.set(
          leadKart.worldX + Math.cos(angle) * radius,
          leadKart.worldY + 12.5,
          leadKart.worldZ + Math.sin(angle) * radius,
        );
        _camTargetLook.set(leadKart.worldX, leadKart.worldY + 7.2, leadKart.worldZ);
        const damp = 1 - Math.exp(-3.5 * dt);
        _camCurrentPos.lerp(_camTargetPos, damp);
        _camCurrentLook.lerp(_camTargetLook, damp);
        camera.position.copy(_camCurrentPos);
        camera.lookAt(_camCurrentLook);
      } else if (currentPhase === 'playing' && freeCameraModeRef.current) {
        if (!freeCameraWasActive) {
          freeCameraPosition.copy(camera.position);
          camera.getWorldDirection(freeCameraForward);
          freeCameraYaw = Math.atan2(freeCameraForward.x, -freeCameraForward.z);
          freeCameraPitch = Math.asin(THREE.MathUtils.clamp(freeCameraForward.y, -1, 1));
          freeCameraKeys.clear();
          freeCameraWasActive = true;
        }

        const delta = Math.min(dt, 0.05);
        const fastMultiplier =
          freeCameraKeys.has('ShiftLeft') || freeCameraKeys.has('ShiftRight') ? 3.5 : 1;
        const moveStep = 34 * fastMultiplier * delta;
        const forwardInput =
          Number(freeCameraKeys.has('KeyW') || freeCameraKeys.has('ArrowUp')) -
          Number(freeCameraKeys.has('KeyS') || freeCameraKeys.has('ArrowDown'));
        const rightInput =
          Number(freeCameraKeys.has('KeyD') || freeCameraKeys.has('ArrowRight')) -
          Number(freeCameraKeys.has('KeyA') || freeCameraKeys.has('ArrowLeft'));
        const verticalInput =
          Number(freeCameraKeys.has('KeyE')) - Number(freeCameraKeys.has('KeyQ'));
        const horizontalLength = Math.hypot(forwardInput, rightInput) || 1;
        const moveScale = moveStep / Math.max(1, horizontalLength);

        const cosPitch = Math.cos(freeCameraPitch);
        freeCameraForward.set(
          Math.sin(freeCameraYaw) * cosPitch,
          Math.sin(freeCameraPitch),
          -Math.cos(freeCameraYaw) * cosPitch,
        );
        freeCameraRight.set(Math.cos(freeCameraYaw), 0, Math.sin(freeCameraYaw));
        freeCameraPosition.addScaledVector(freeCameraForward, forwardInput * moveScale);
        freeCameraPosition.addScaledVector(freeCameraRight, rightInput * moveScale);
        freeCameraPosition.y += verticalInput * moveStep;

        camera.position.copy(freeCameraPosition);
        camera.up.set(0, 1, 0);
        camera.rotation.order = 'YXZ';
        camera.rotation.set(freeCameraPitch, freeCameraYaw, 0, 'YXZ');
      } else {
        if (freeCameraWasActive) {
          camera.getWorldDirection(freeCameraForward);
          _camCurrentPos.copy(camera.position);
          _camCurrentLook.copy(camera.position).addScaledVector(freeCameraForward, 12);
          freeCameraKeys.clear();
          freeCameraWasActive = false;
        }
        updateFollowCamera(
          camera,
          _camCurrentPos,
          _camCurrentLook,
          _camTargetPos,
          _camTargetLook,
          playerKart,
          currentPhase,
          currentSettings,
          dt,
        );

        if (shouldSplit) {
          const p2Kart = raceState.karts.find((k) => k.playerSlot === 1) ?? playerKart;
          updateFollowCamera(
            camera2,
            _cam2CurrentPos,
            _cam2CurrentLook,
            _cam2TargetPos,
            _cam2TargetLook,
            p2Kart,
            currentPhase,
            currentSettings,
            dt,
          );
        }
      }

      // Keep terrain detail around both local split-screen cameras; visibility
      // changes only when a sector crosses an LOD threshold.
      trackScene?.updateTerrainLod(camera, shouldSplit ? camera2 : undefined);

      if (bloomPass) {
        // Use the strongest active human-player effect so split-screen P2 also
        // gets the correct response without adding another post-processing pass.
        let speedGlow = 0;
        let boostGlow = 0;
        let itemGlow = 0;
        for (const kart of raceState.karts) {
          if (!kart.isPlayer) continue;
          speedGlow = Math.max(speedGlow, Math.min(1, Math.abs(kart.speed) / 45) * 0.1);
          if (kart.boostTimer > 0) boostGlow = Math.max(boostGlow, 0.18);
          const activeItem = activeItemVisuals.get(kart.id);
          if (kart.starTimer > 0 || activeItem === 'star') {
            itemGlow = Math.max(itemGlow, 0.16);
          } else if (activeItem === 'triple_boost') {
            itemGlow = Math.max(itemGlow, 0.08);
          }
        }
        const targetBloom = Math.min(0.68, 0.24 + speedGlow + boostGlow + itemGlow);
        bloomPass.strength = THREE.MathUtils.damp(bloomPass.strength, targetBloom, 5, dt);
      }

      if (composer) {
        composer.render(dt);
      } else if (shouldSplit) {
        const halfW = Math.max(1, Math.floor(viewW / 2));
        const rightW = Math.max(1, viewW - halfW);
        renderer.setScissorTest(true);
        renderer.setViewport(0, 0, halfW, viewH);
        renderer.setScissor(0, 0, halfW, viewH);
        renderer.render(scene, camera);

        renderer.setViewport(halfW, 0, rightW, viewH);
        renderer.setScissor(halfW, 0, rightW, viewH);
        renderer.render(scene, camera2);
      } else {
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, viewW, viewH);
        renderer.render(scene, camera);
      }

      hudTimer += dt;
      if (hudTimer >= 0.08) {
        hudTimer = 0;
        onHudRef.current(buildHudSnapshot());
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    function syncKartTransforms(spawnParticles: boolean) {
      const currentSettings = accessRef.current;
      const currentPhase = phaseRef.current;
      const hideDriverForFirstPerson =
        currentSettings.cameraMode === 'first_person' &&
        currentPhase !== 'title' &&
        currentPhase !== 'gameover';
      const primaryId = getPrimaryKart().id;
      const splitActive = playModeRef.current === 'local' && currentPhase !== 'title';
      const p2Id = splitActive ? raceState.karts.find((k) => k.playerSlot === 1)?.id : undefined;

      raceState.karts.forEach((kart) => {
        const rig = kartRigMap.get(kart.presetIndex);
        if (!rig) return;

        const isFpViewKart =
          hideDriverForFirstPerson && (kart.id === primaryId || (splitActive && kart.id === p2Id));
        rig.driverGroup.visible = !isFpViewKart;

        const sample = sampleTrackAtS(activeTrack, kart.s);
        rig.root.position.set(kart.worldX, kart.worldY, kart.worldZ);

        // Keep the soft contact shadow projected onto the road instead of
        // letting it float with the chassis during jumps.
        const jumpHeight = Math.max(0, kart.jumpY);
        const shadowSpread = 1 + Math.min(0.65, jumpHeight * 0.16);
        rig.contactShadow.position.y = 0.04 - jumpHeight;
        rig.contactShadow.scale.set(shadowSpread, 1, shadowSpread);
        const contactShadowMat = rig.contactShadow.material;
        if (contactShadowMat instanceof THREE.MeshBasicMaterial) {
          contactShadowMat.opacity = Math.max(0.12, 0.52 - jumpHeight * 0.09);
        }

        _vX.set(-sample.rx, -sample.ry, -sample.rz);
        _vY.set(sample.ux, sample.uy, sample.uz);
        _vZ.set(sample.tx, sample.ty, sample.tz);
        _mat4.makeBasis(_vX, _vY, _vZ);
        _quat.setFromRotationMatrix(_mat4);

        _localQuat.setFromAxisAngle(_yAxis, -kart.heading);
        _quat.multiply(_localQuat);
        rig.root.quaternion.copy(_quat);

        const spinProgress =
          kart.hitSpinTimer > 0 ? Math.max(0, Math.min(1, (0.85 - kart.hitSpinTimer) / 0.85)) : 0;
        const spinYaw =
          kart.hitSpinTimer > 0 && !isFpViewKart
            ? kart.hitSpinDir * spinProgress * Math.PI * 2
            : 0;
        const hitWobble = kart.hitSpinTimer > 0 ? Math.sin(kart.hitSpinTimer * 24) * 0.14 : 0;
        const scrapeWobble = kart.wallScrapeTimer > 0 ? Math.sin(animClock * 55) * 0.05 : 0;

        rig.bodyGroup.rotation.y = kart.driftDir * 0.22 + spinYaw;
        rig.bodyGroup.rotation.z = kart.visualTilt + hitWobble + scrapeWobble;
        rig.bodyGroup.rotation.x = kart.visualPitch;

        rig.frontWheels.forEach((fw) => {
          fw.rotation.y = -kart.visualSteer;
        });
        const wheelAngle =
          kart.visualSteer * 1.45 +
          (kart.hitSpinTimer > 0 ? Math.sin(kart.hitSpinTimer * 28) * 0.55 : 0);
        const wheelY =
          rig.wheelBaseY +
          (kart.airborne ? -0.02 : 0) +
          (kart.wallScrapeTimer > 0 ? Math.sin(animClock * 55) * 0.015 : 0);
        rig.steeringWheel.rotation.z = wheelAngle;
        rig.steeringWheel.position.y = wheelY;
        rig.allWheels.forEach((w) => {
          w.rotation.x = kart.wheelSpin;
        });
        // Four independent wheel pivots add subtle surface chatter, airborne
        // droop and collision travel without creating render-loop allocations.
        for (let wheelIndex = 0; wheelIndex < rig.wheelPivots.length; wheelIndex++) {
          const pivot = rig.wheelPivots[wheelIndex];
          _wheelSuspensionInput.wheelIndex = wheelIndex;
          _wheelSuspensionInput.wheelSpin = kart.wheelSpin;
          _wheelSuspensionInput.speed = kart.speed;
          _wheelSuspensionInput.surfaceType = kart.surfaceType;
          _wheelSuspensionInput.airborne = kart.airborne;
          _wheelSuspensionInput.jumpVy = kart.jumpVy;
          _wheelSuspensionInput.impactIntensity = kart.impactIntensity;
          _wheelSuspensionInput.impactStaggerTimer = kart.impactStaggerTimer;
          const suspension = computeWheelSuspensionPose(
            _wheelSuspensionInput,
            _wheelSuspensionPose,
          );
          pivot.position.y = rig.wheelRestY[wheelIndex] + suspension.offsetY;
          pivot.rotation.z = suspension.camber;
        }

        const kartInput =
          kart.playerSlot === 0
            ? inputRef.current
            : kart.playerSlot === 1
              ? input2Ref.current
              : null;
        const isBraking = kartInput?.brake ?? false;
        const isAccelerating = kartInput
          ? currentSettings.autoAccelerate ? !kartInput.brake : kartInput.throttle
          : false;

        // Articulated Driver Arm, Shoulder, Gear-Shift & Impact Kinematics
        computeDriverArmPose(
          {
            wheelAngle,
            wheelY,
            wheelZ: rig.wheelCenterZ,
            wheelTiltX: 0.36,
            wheelRadius: 0.175,
            visualSteer: kart.visualSteer,
            speed: kart.speed,
            driftDir: kart.driftDir,
            driftCharge: kart.driftCharge,
            braking: isBraking,
            accelerating: isAccelerating,
            gearShiftTimer: kart.gearShiftTimer,
            gearShiftDir: kart.gearShiftDir,
            hitSpinTimer: kart.hitSpinTimer,
            wallScrapeTimer: kart.wallScrapeTimer,
            impactStaggerTimer: kart.impactStaggerTimer,
            impactIntensity: kart.impactIntensity,
            impactSide: kart.impactSide,
            airborne: kart.airborne,
            jumpVy: kart.jumpVy,
            animClock,
            shoulderBaseLeft: rig.shoulderPosLeft,
            shoulderBaseRight: rig.shoulderPosRight,
            shifterPos: rig.shifterPos,
          },
          _armPose,
        );

        rig.leftShoulderMesh.position.set(
          _armPose.leftShoulder.x,
          _armPose.leftShoulder.y,
          _armPose.leftShoulder.z,
        );
        rig.leftShoulderMesh.rotation.z = _armPose.leftShoulderRoll;
        rig.rightShoulderMesh.position.set(
          _armPose.rightShoulder.x,
          _armPose.rightShoulder.y,
          _armPose.rightShoulder.z,
        );
        rig.rightShoulderMesh.rotation.z = _armPose.rightShoulderRoll;

        rig.leftElbowMesh.position.set(
          _armPose.leftElbow.x,
          _armPose.leftElbow.y,
          _armPose.leftElbow.z,
        );
        rig.rightElbowMesh.position.set(
          _armPose.rightElbow.x,
          _armPose.rightElbow.y,
          _armPose.rightElbow.z,
        );

        const placeLimbSegment = (mesh: THREE.Mesh, from: Vec3Tuple, to: Vec3Tuple) => {
          _armDir.set(to.x - from.x, to.y - from.y, to.z - from.z);
          const dist = Math.max(0.05, _armDir.length());
          _armDir.divideScalar(dist);
          mesh.position.set((from.x + to.x) * 0.5, (from.y + to.y) * 0.5, (from.z + to.z) * 0.5);
          mesh.quaternion.setFromUnitVectors(_yAxis, _armDir);
          mesh.scale.set(1, Math.max(0.04, dist - 0.03), 1);
        };
        placeLimbSegment(rig.leftUpperArm, _armPose.leftShoulder, _armPose.leftElbow);
        placeLimbSegment(rig.leftForearm, _armPose.leftElbow, _armPose.leftHand);
        placeLimbSegment(rig.rightUpperArm, _armPose.rightShoulder, _armPose.rightElbow);
        placeLimbSegment(rig.rightForearm, _armPose.rightElbow, _armPose.rightHand);

        rig.leftHand.position.set(_armPose.leftHand.x, _armPose.leftHand.y, _armPose.leftHand.z);
        _armDir.set(
          _armPose.leftHand.x - _armPose.leftElbow.x,
          _armPose.leftHand.y - _armPose.leftElbow.y,
          _armPose.leftHand.z - _armPose.leftElbow.z,
        ).normalize();
        rig.leftHand.quaternion.setFromUnitVectors(_zAxis, _armDir);

        rig.rightHand.position.set(
          _armPose.rightHand.x,
          _armPose.rightHand.y,
          _armPose.rightHand.z,
        );
        _armDir.set(
          _armPose.rightHand.x - _armPose.rightElbow.x,
          _armPose.rightHand.y - _armPose.rightElbow.y,
          _armPose.rightHand.z - _armPose.rightElbow.z,
        ).normalize();
        rig.rightHand.quaternion.setFromUnitVectors(_zAxis, _armDir);

        rig.shifterLever.rotation.x = _armPose.shifterPitch;
        rig.shifterKnobMat.emissiveIntensity =
          kart.gearShiftTimer > 0 ? 1.45 : kart.boostTimer > 0 ? 0.85 : 0.25;

        _kartLightingInput.speed = kart.speed;
        _kartLightingInput.braking = isBraking;
        _kartLightingInput.boostTimer = kart.boostTimer;
        _kartLightingInput.gearShiftTimer = kart.gearShiftTimer;
        _kartLightingInput.driftDir = kart.driftDir;
        _kartLightingInput.driftCharge = kart.driftCharge;
        _kartLightingInput.impactIntensity = kart.impactIntensity;
        _kartLightingInput.impactStaggerTimer = kart.impactStaggerTimer;
        _kartLightingInput.wallScrapeTimer = kart.wallScrapeTimer;
        computeKartLightingFeedback(_kartLightingInput, _kartLightingFeedback);

        const activeItemVisual = activeItemVisuals.get(kart.id);
        const boostColor =
          kart.starTimer > 0 || activeItemVisual === 'star'
            ? '#facc15'
            : activeItemVisual === 'triple_boost'
              ? '#fb923c'
              : '#38bdf8';
        rig.dashGlowMat.color
          .set(
            kart.hitSlowTimer > 0 || kart.wallScrapeTimer > 0
              ? '#fb7185'
              : kart.boostTimer > 0
                ? boostColor
                : kart.driftDir !== 0
                  ? '#f97316'
                  : '#22c55e',
          )
          .multiplyScalar(_kartLightingFeedback.dashIntensity);

        rig.brakeMat.emissiveIntensity = _kartLightingFeedback.brakeLightIntensity;

        if (kart.isPlayer && currentSettings.smartSteering) {
          rig.antennaTipMat.color.set(kart.smartAssistActive ? '#fde047' : '#38bdf8');
          rig.antennaTipMat.emissive.set(kart.smartAssistActive ? '#f59e0b' : '#0284c7');
          rig.antennaTipMat.emissiveIntensity = kart.smartAssistActive ? 1.8 : 0.7;
        } else {
          rig.antennaTipMat.emissiveIntensity = 0.1;
        }

        const boosting = kart.boostTimer > 0;
        const starActive = kart.starTimer > 0;
        const tripleBoostActive = boosting && activeItemVisual === 'triple_boost';
        const flameColor = starActive
          ? '#fde047'
          : tripleBoostActive
            ? '#fb923c'
            : '#38bdf8';
        const flameMaterial = rig.flameLeft.material;
        if (flameMaterial instanceof THREE.MeshBasicMaterial) {
          flameMaterial.color.set(flameColor);
          flameMaterial.opacity = starActive ? 1 : tripleBoostActive ? 0.96 : 0.9;
        }
        rig.flameLeft.visible = boosting;
        rig.flameRight.visible = boosting;
        if (boosting) {
          const flicker = 0.88 + Math.sin(animClock * (starActive ? 32 : 40)) * 0.24;
          const baseFlameLength = tripleBoostActive ? 1.2 : starActive ? 1.14 : 1;
          const speedStretch =
            THREE.MathUtils.clamp((Math.abs(kart.speed) - 24) / 36, 0, 1) * 0.28;
          const shiftPulse = kart.gearShiftTimer > 0 ? 0.08 : 0;
          const flameLength = baseFlameLength + speedStretch + shiftPulse;
          rig.flameLeft.scale.set(1, flicker, flameLength);
          rig.flameRight.scale.set(1, flicker, flameLength);
          if (spawnParticles && Math.random() < 0.6) {
            spawnParticle(
              kart.worldX - sample.tx * 1.4,
              kart.worldY + 0.6,
              kart.worldZ - sample.tz * 1.4,
              (Math.random() - 0.5) * 3,
              1 + Math.random() * 2,
              (Math.random() - 0.5) * 3,
              '#38bdf8',
              0.32,
            );
          }
        }

        // Dynamic Rear Tire Smoke & Sparks based on drift angle, speed, and track surface friction
        if (spawnParticles) {
          computeTireEmissionProfile(
            {
              speed: kart.speed,
              visualSteer: kart.visualSteer,
              heading: kart.heading,
              driftDir: kart.driftDir,
              driftCharge: kart.driftCharge,
              airborne: kart.airborne,
              gripFactor: raceState.gripFactor,
              rainIntensity: raceState.rainIntensity,
              boostTimer: kart.boostTimer,
              wallScrapeTimer: kart.wallScrapeTimer,
              impactIntensity: kart.impactIntensity,
              surfaceType: kart.surfaceType,
            },
            _tireProfile,
          );

          if (_tireProfile.smokeIntensity > 0.04 || _tireProfile.sparkIntensity > 0.04) {
            const sinH = Math.sin(kart.heading);
            const cosH = Math.cos(kart.heading);
            const fwdX = sample.tx * cosH + sample.rx * sinH;
            const fwdY = sample.ty * cosH + sample.ry * sinH;
            const fwdZ = sample.tz * cosH + sample.rz * sinH;
            const sideX = sample.rx * cosH - sample.tx * sinH;
            const sideY = sample.ry * cosH - sample.ty * sinH;
            const sideZ = sample.rz * cosH - sample.tz * sinH;

            if (_tireProfile.smokeIntensity > 0.04 && Math.random() < 0.45 + _tireProfile.smokeIntensity * 0.55) {
              const dualWheel = _tireProfile.smokeIntensity > 0.35;
              const startSide = dualWheel ? -1 : Math.random() < 0.5 ? -1 : 1;
              const endSide = dualWheel ? 1 : startSide;
              const smokeWakeFwd = kart.speed * 0.22 - 2.2;
              for (let ws = startSide; ws <= endSide; ws += 2) {
                const wheelSide = ws * 1.02;
                const wx = kart.worldX - fwdX * 0.94 + sideX * wheelSide + sample.ux * 0.26;
                const wy = kart.worldY - fwdY * 0.94 + sideY * wheelSide + sample.uy * 0.26;
                const wz = kart.worldZ - fwdZ * 0.94 + sideZ * wheelSide + sample.uz * 0.26;
                spawnSmoke(
                  wx,
                  wy,
                  wz,
                  fwdX * smokeWakeFwd + sideX * wheelSide * 0.9 + (Math.random() - 0.5) * 1.4,
                  0.85 + Math.random() * 1.25,
                  fwdZ * smokeWakeFwd + sideZ * wheelSide * 0.9 + (Math.random() - 0.5) * 1.4,
                  _tireProfile.smokeColor,
                  _tireProfile.smokeScale,
                  _tireProfile.isWetSpray ? 0.4 : 0.62,
                );
              }
            }

            if (_tireProfile.sparkIntensity > 0.05 && Math.random() < 0.42 + _tireProfile.sparkIntensity * 0.58) {
              const isWallScrape = kart.wallScrapeTimer > 0 && kart.impactSide !== 0;
              const sparkSide = isWallScrape
                ? kart.impactSide * 0.98
                : kart.driftDir !== 0
                ? -kart.driftDir * 0.98
                : Math.random() < 0.5
                ? -0.98
                : 0.98;
              const sparkCount =
                _tireProfile.sparkIntensity > 0.72 ? 3 : _tireProfile.sparkIntensity > 0.35 ? 2 : 1;
              const sparkWakeFwd = kart.speed * 0.46 - 3.6;
              for (let sp = 0; sp < sparkCount; sp++) {
                const sx =
                  kart.worldX -
                  fwdX * (isWallScrape ? 0.35 : 0.94) +
                  sideX * sparkSide +
                  sample.ux * (0.28 + Math.random() * 0.14);
                const sy =
                  kart.worldY -
                  fwdY * (isWallScrape ? 0.35 : 0.94) +
                  sideY * sparkSide +
                  sample.uy * (0.28 + Math.random() * 0.14);
                const sz =
                  kart.worldZ -
                  fwdZ * (isWallScrape ? 0.35 : 0.94) +
                  sideZ * sparkSide +
                  sample.uz * (0.28 + Math.random() * 0.14);
                const ejectOut =
                  (isWallScrape ? -1 : 1) *
                  sparkSide *
                  (2.2 + _tireProfile.sparkIntensity * 3.8 + Math.random() * 1.8);
                spawnParticle(
                  sx,
                  sy,
                  sz,
                  fwdX * sparkWakeFwd + sideX * ejectOut + (Math.random() - 0.5) * 2.8,
                  2.6 + Math.random() * 4.2,
                  fwdZ * sparkWakeFwd + sideZ * ejectOut + (Math.random() - 0.5) * 2.8,
                  _tireProfile.sparkColor,
                  0.28 + _tireProfile.sparkIntensity * 0.14,
                  true,
                );
              }
            }
          }
        }

        rig.starHalo.visible = starActive || tripleBoostActive;
        const auraMaterial = rig.starHalo.material;
        if (starActive) {
          rig.starHalo.rotation.z = animClock * 4;
          const pulse = 1.02 + Math.sin(animClock * 10) * 0.08;
          rig.starHalo.scale.setScalar(pulse);
          if (auraMaterial instanceof THREE.MeshBasicMaterial) {
            auraMaterial.color.setHSL((animClock * 0.32) % 1, 0.95, 0.62);
            auraMaterial.opacity = 0.86;
          }
          rig.paintMat.emissive.setHSL((animClock * 1.8) % 1, 0.9, 0.35);
          rig.paintMat.emissiveIntensity = 0.72;
        } else if (tripleBoostActive) {
          rig.starHalo.rotation.z = -animClock * 2.8;
          const pulse = 1.0 + Math.sin(animClock * 18) * 0.1;
          rig.starHalo.scale.setScalar(pulse);
          if (auraMaterial instanceof THREE.MeshBasicMaterial) {
            auraMaterial.color.set('#fb923c');
            auraMaterial.opacity = 0.76;
          }
          rig.paintMat.emissive.set('#c2410c');
          rig.paintMat.emissiveIntensity = 0.5;
        } else {
          rig.starHalo.scale.setScalar(1);
          if (auraMaterial instanceof THREE.MeshBasicMaterial) {
            auraMaterial.color.set('#fde047');
            auraMaterial.opacity = 0.88;
          }
          if (_kartLightingFeedback.impactGlowIntensity > 0.025) {
            rig.paintMat.emissive.set('#fb7185');
            rig.paintMat.emissiveIntensity = _kartLightingFeedback.impactGlowIntensity;
          } else if (_kartLightingFeedback.driftGlowIntensity > 0.025) {
            rig.paintMat.emissive.set('#f97316');
            rig.paintMat.emissiveIntensity = _kartLightingFeedback.driftGlowIntensity;
          } else {
            rig.paintMat.emissive.setHex(0x000000);
            rig.paintMat.emissiveIntensity = 0;
          }
        }
      });
    }

    syncKartTransforms(false);
    onHudRef.current(buildHudSnapshot());
    if (isSoftwareGl) {
      renderer.render(scene, camera);
      lastTime = performance.now();
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      arcadeAudio.stopEngine();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      window.removeEventListener('keydown', onFreeCameraKeyDown);
      window.removeEventListener('keyup', onFreeCameraKeyUp);
      renderer.domElement.removeEventListener('pointerdown', onFreeCameraPointerDown);
      renderer.domElement.removeEventListener('pointermove', onFreeCameraPointerMove);
      renderer.domElement.removeEventListener('pointerup', onFreeCameraPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onFreeCameraPointerUp);
      renderer.domElement.removeEventListener('wheel', onFreeCameraWheel);
      renderer.domElement.removeEventListener('contextmenu', onFreeCameraContextMenu);
      window.removeEventListener('blur', onFreeCameraBlur);
      document.removeEventListener('visibilitychange', onFreeCameraBlur);
      freeCameraKeys.clear();
      if (trackScene) trackScene.dispose();
      if (disposeKartBase) disposeKartBase();
      rainGeo.dispose();
      rainMat.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      smokeGeo.dispose();
      smokeMat.dispose();
      // Cached biome environment textures are shared; only drop the reference.
      scene.environment = null;
      composer?.dispose();
      bloomPass?.dispose();
      outputPass?.dispose();
      scenePass?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      data-testid="race-canvas-container"
      className="fixed inset-0 w-full h-full overflow-hidden"
    />
  );
};
