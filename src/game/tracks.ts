import * as THREE from 'three';
import type {
  AccessibilitySettings,
  BoostPadDef,
  ChaosLevel,
  CustomTrackBlueprint,
  HazardDef,
  ItemBoxDef,
  KartPreset,
  RampDef,
  TrackBiome,
  TerrainLandscapeStyle,
  TrackControlPoint,
  TrackDef,
  TrackPointSample,
  TrackRouteStyle,
  TunnelSectionDef,
  JumpGateDef,
  WeatherMode,
} from './types.ts';

export const DEFAULT_ACCESSIBILITY: AccessibilitySettings = {
  smartSteering: true,
  autoAccelerate: true,
  trackGuides: true,
  reducedCameraMotion: false,
  touchMode: 'buttons',
  speedClass: '50cc',
  cameraMode: 'chase',
};

export const KART_PRESETS: KartPreset[] = [
  {
    id: 'sonic-rayo',
    name: 'Rayo Azul',
    driverName: 'Leo',
    bodyColor: '#0088ff',
    accentColor: '#ffdd00',
    helmetColor: '#0055cc',
    number: '01',
    bodyStyle: 'formula',
  },
  {
    id: 'fuego-turbo',
    name: 'Llama Roja',
    driverName: 'Maya',
    bodyColor: '#ff3322',
    accentColor: '#ffffff',
    helmetColor: '#d91e18',
    number: '07',
    bodyStyle: 'sport',
  },
  {
    id: 'cometa-verde',
    name: 'Cometa',
    driverName: 'Toby',
    bodyColor: '#10b981',
    accentColor: '#fef08a',
    helmetColor: '#047857',
    number: '12',
    bodyStyle: 'buggy',
  },
  {
    id: 'estrella-dorada',
    name: 'Estrella',
    driverName: 'Sofi',
    bodyColor: '#f59e0b',
    accentColor: '#38bdf8',
    helmetColor: '#ec4899',
    number: '24',
    bodyStyle: 'sport',
  },
];

export function buildTrackFromControlPoints(params: {
  id: string;
  name: string;
  subtitle: string;
  biome: TrackBiome;
  landscapeStyle?: TerrainLandscapeStyle;
  routeStyle?: TrackRouteStyle;
  tunnelFractions?: number[];
  jumpFractions?: number[];
  defaultWeather?: WeatherMode;
  chaosLevel?: ChaosLevel;
  isCustom?: boolean;
  authorName?: string;
  shareCode?: string;
  totalLaps: number;
  halfWidth: number;
  points: TrackControlPoint[];
  boostFractions: Array<{ t: number; lateral: number }>;
  rampFractions: Array<{ t: number; lateral: number; height?: number }>;
  itemClusters: Array<{ t: number; count: number }>;
  hazardFractions?: Array<{ t: number; lateral: number }>;
  skyColor: string;
  fogColor: string;
  accentHex: string;
}): TrackDef {
  const vectors = params.points.map((p) => new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]));
  const curve = new THREE.CatmullRomCurve3(vectors, true, 'catmullrom', 0.45);
  const totalLength = curve.getLength();
  // Keep the ribbon dense on longer circuits without creating an unbounded
  // physics/geometry workload on mobile devices.
  const sampleCount = THREE.MathUtils.clamp(Math.ceil(totalLength / 2), 360, 720);
  // Three.js computes a closed, parallel-transport frame field. Unlike a
  // world-up cross product, it remains well-defined through steep crests,
  // near-vertical sections and loop-like track segments.
  const trackFrames = curve.computeFrenetFrames(sampleCount, true);

  const bankAtT = (t: number): number => {
    const n = params.points.length;
    const scaled = ((t % 1) + 1) % 1 * n;
    const idx0 = Math.floor(scaled) % n;
    const idx1 = (idx0 + 1) % n;
    const frac = scaled - Math.floor(scaled);
    const smoothFrac = frac * frac * (3 - 2 * frac);
    const deg = THREE.MathUtils.lerp(params.points[idx0].bankDeg, params.points[idx1].bankDeg, smoothFrac);
    return THREE.MathUtils.degToRad(deg);
  };

  const samples: TrackPointSample[] = [];

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    const pos = curve.getPointAt(t);
    const tan = trackFrames.tangents[i].clone().normalize();
    const flatRight = trackFrames.binormals[i].clone().normalize();
    const baseUp = trackFrames.normals[i].clone().normalize();

    const bankRad = bankAtT(t);
    const right = flatRight.clone().applyAxisAngle(tan, bankRad).normalize();
    const up = baseUp.clone().applyAxisAngle(tan, bankRad).normalize();

    const tPrev = ((i - 2 + sampleCount) % sampleCount) / sampleCount;
    const tNext = ((i + 2) % sampleCount) / sampleCount;
    const tanPrev = curve.getTangentAt(tPrev);
    const tanNext = curve.getTangentAt(tNext);
    const dTan = new THREE.Vector3().subVectors(tanNext, tanPrev);
    const curvature = dTan.dot(flatRight);

    samples.push({
      s: t * totalLength,
      t,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      tx: tan.x,
      ty: tan.y,
      tz: tan.z,
      rx: right.x,
      ry: right.y,
      rz: right.z,
      ux: up.x,
      uy: up.y,
      uz: up.z,
      bankRad,
      curvature,
    });
  }

  const boostPads: BoostPadDef[] = params.boostFractions.map((b, idx) => ({
    id: `${params.id}-boost-${idx}`,
    s: (((b.t % 1) + 1) % 1) * totalLength,
    lateral: b.lateral,
    width: 3.4,
    length: 7.5,
  }));

  const ramps: RampDef[] = params.rampFractions.map((r, idx) => ({
    id: `${params.id}-ramp-${idx}`,
    s: (((r.t % 1) + 1) % 1) * totalLength,
    lateral: r.lateral,
    width: 4.8,
    length: 8.5,
    height: r.height ?? 1.55,
  }));

  // Mandatory jump gaps are paired with a take-off ramp far enough ahead
  // for both human and AI karts to become airborne before reaching the gap.
  const jumpGates: JumpGateDef[] = (params.jumpFractions ?? []).map((fraction, idx) => {
    const s = THREE.MathUtils.clamp(fraction, 0.06, 0.94) * totalLength;
    return {
      id: `${params.id}-jump-${idx}`,
      s,
      gapStartS: Math.max(0, s - 3.2),
      gapEndS: Math.min(totalLength - 1, s + 9.5),
      lateral: 0,
      // The hole spans the whole track deck, so every legal racing line must trigger the gate.
      width: params.halfWidth * 2.2,
    };
  });
  const mandatoryRamps: RampDef[] = jumpGates.map((gate) => ({
    id: `${gate.id}-takeoff`,
    s: Math.max(0, gate.s - 7.2),
    lateral: 0,
    width: Math.min(7.8, params.halfWidth * 1.1),
    length: 10.5,
    height: 2.6,
  }));
  // Remove ordinary ramps that overlap the take-off approach. Otherwise
  // multiple ramps can lift the kart at different points inside one gap.
  const approachRamps = ramps.filter((ramp) =>
    !jumpGates.some((gate) => {
      const direct = Math.abs(ramp.s - gate.s);
      const circular = Math.min(direct, totalLength - direct);
      return circular < 18;
    }),
  );
  ramps.splice(0, ramps.length, ...approachRamps, ...mandatoryRamps);

  const tunnels: TunnelSectionDef[] = (params.tunnelFractions ?? []).map((fraction, idx) => {
    const sectionLength = Math.min(54, Math.max(34, totalLength * 0.075));
    const startS = THREE.MathUtils.clamp(fraction, 0.04, 0.92) * (totalLength - sectionLength);
    return {
      id: `${params.id}-tunnel-${idx}`,
      startS,
      endS: startS + sectionLength,
      halfWidth: params.halfWidth + 3.2,
      height: 5.8,
      mountainRadius: 42,
    };
  });

  const itemBoxes: ItemBoxDef[] = [];
  params.itemClusters.forEach((cluster, cIdx) => {
    const s = (((cluster.t % 1) + 1) % 1) * totalLength;
    // Keep item boxes grouped well inside the drivable width (never protruding off track)
    const span = Math.min(params.halfWidth * 0.5, 4.2);
    for (let k = 0; k < cluster.count; k++) {
      const ratio = cluster.count === 1 ? 0 : (k / (cluster.count - 1)) * 2 - 1;
      itemBoxes.push({
        id: `${params.id}-item-${cIdx}-${k}`,
        s,
        lateral: ratio * span,
      });
    }
  });

  const chaosLevel: ChaosLevel = params.chaosLevel ?? 'calm';
  const defaultHazardCount = chaosLevel === 'extreme' ? 6 : chaosLevel === 'lively' ? 3 : 0;
  const hazardDefs: HazardDef[] = (
    params.hazardFractions ??
    Array.from({ length: defaultHazardCount }, (_, idx) => ({
      t: 0.19 + (idx / Math.max(1, defaultHazardCount)) * 0.72,
      lateral: idx % 2 === 0 ? -2.9 : 2.9,
    }))
  ).map((h, idx) => ({
    id: `${params.id}-hazard-${idx}`,
    s: (((h.t % 1) + 1) % 1) * totalLength,
    lateral: h.lateral,
    radius: 0.95,
  }));

  return {
    id: params.id,
    name: params.name,
    subtitle: params.subtitle,
    biome: params.biome,
    landscapeStyle: params.landscapeStyle,
    routeStyle: params.routeStyle ?? 'classic',
    tunnels,
    jumpGates,
    defaultWeather: params.defaultWeather ?? 'dynamic',
    chaosLevel,
    isCustom: params.isCustom,
    authorName: params.authorName,
    shareCode: params.shareCode,
    totalLaps: params.totalLaps,
    halfWidth: params.halfWidth,
    totalLength,
    samples,
    boostPads,
    ramps,
    itemBoxes,
    hazards: hazardDefs,
    skyColor: params.skyColor,
    fogColor: params.fogColor,
    accentHex: params.accentHex,
  };
}

const VALID_TRACK_BIOMES: readonly TrackBiome[] = [
  'coastal_day', 'starry_night', 'volcanic_dusk', 'alpine_snow', 'tropical_dawn',
];
const VALID_ROUTE_STYLES: readonly TrackRouteStyle[] = [
  'classic', 'mountain', 'spiral', 'underground', 'hybrid',
];
const VALID_LANDSCAPES: readonly TerrainLandscapeStyle[] = [
  'coastal-river-valley', 'coastal-cliffs', 'green-meadow', 'starry-highlands',
  'crater-ridges', 'misty-highlands', 'volcanic-caldera', 'alpine-snowfields',
  'tropical-jungle',
];

function finiteFractions(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is number =>
        typeof entry === 'number' && Number.isFinite(entry) && entry >= 0 && entry <= 1,
      )
    : [];
}

function isValidControlPoint(value: unknown): value is TrackControlPoint {
  if (!value || typeof value !== 'object') return false;
  const point = value as TrackControlPoint;
  return Array.isArray(point.pos) &&
    point.pos.length === 3 &&
    point.pos.every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate)) &&
    typeof point.bankDeg === 'number' &&
    Number.isFinite(point.bankDeg);
}

export function buildCustomTrack(blueprint: CustomTrackBlueprint): TrackDef {
  // Browser storage and shared-track payloads can outlive the schema that
  // created them. Normalize optional/legacy fields before building geometry.
  const raw = blueprint as CustomTrackBlueprint;
  const biome: TrackBiome = VALID_TRACK_BIOMES.includes(raw?.biome) ? raw.biome : 'coastal_day';
  const chaosLevel: ChaosLevel =
    raw?.chaosLevel === 'lively' || raw?.chaosLevel === 'extreme' ? raw.chaosLevel : 'calm';
  const routeStyle: TrackRouteStyle = VALID_ROUTE_STYLES.includes(raw?.routeStyle as TrackRouteStyle)
    ? raw.routeStyle as TrackRouteStyle
    : 'classic';
  const landscapeStyle = VALID_LANDSCAPES.includes(raw?.landscapeStyle as TerrainLandscapeStyle)
    ? raw.landscapeStyle as TerrainLandscapeStyle
    : undefined;
  const safePoints = Array.isArray(raw?.points)
    ? raw.points.filter(isValidControlPoint)
    : [];
  const pointsToBuild =
    safePoints.length >= 6 ? safePoints : CUSTOM_TRACK_TEMPLATES[0].blueprint.points;
  const boostFractions = finiteFractions(raw?.boostFractions);
  const rampFractions = finiteFractions(raw?.rampFractions);

  const clusterFracs =
    chaosLevel === 'extreme'
      ? [0.12, 0.28, 0.44, 0.6, 0.76, 0.9]
      : chaosLevel === 'lively'
        ? [0.13, 0.31, 0.5, 0.69, 0.87]
        : [0.14, 0.36, 0.58, 0.8];

  const biomeVisuals: Record<TrackBiome, {
    subtitle: string;
    landscapeStyle: TerrainLandscapeStyle;
    skyColor: string;
    fogColor: string;
    accentHex: string;
  }> = {
    coastal_day: {
      subtitle: 'Costa',
      landscapeStyle: landscapeStyle ??
        (chaosLevel === 'extreme' ? 'coastal-cliffs' : 'green-meadow'),
      skyColor: '#cdeeff', fogColor: '#d9f2ff', accentHex: '#ff5a00',
    },
    starry_night: {
      subtitle: 'Nocturno',
      landscapeStyle: landscapeStyle ??
        (chaosLevel === 'extreme' ? 'crater-ridges' : 'misty-highlands'),
      skyColor: '#060a1d', fogColor: '#0b1230', accentHex: '#38bdf8',
    },
    volcanic_dusk: {
      subtitle: 'Volcánico',
      landscapeStyle: landscapeStyle ?? 'volcanic-caldera',
      skyColor: '#2b1827', fogColor: '#572c37', accentHex: '#fb923c',
    },
    alpine_snow: {
      subtitle: 'Alpino',
      landscapeStyle: landscapeStyle ?? 'alpine-snowfields',
      skyColor: '#b9d8e9', fogColor: '#dbeaf2', accentHex: '#38bdf8',
    },
    tropical_dawn: {
      subtitle: 'Tropical',
      landscapeStyle: landscapeStyle ?? 'tropical-jungle',
      skyColor: '#91d8c2', fogColor: '#c3ead3', accentHex: '#10b981',
    },
  };
  const visuals = biomeVisuals[biome] ?? biomeVisuals.coastal_day;
  

  return buildTrackFromControlPoints({
    id: blueprint.id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 32) : 'Mi Circuito Turbo',
    subtitle: `${visuals.subtitle} · ${routeStyle === 'underground' ? 'Subterráneo' : routeStyle === 'spiral' ? 'Espiral' : routeStyle === 'mountain' ? 'Montaña' : routeStyle === 'hybrid' ? 'Ruta mixta' : 'Clásico'} · ${chaosLevel === 'extreme' ? 'Caos Total' : chaosLevel === 'lively' ? 'Circuito Vivo' : 'Clásico'}${blueprint.authorName ? ` · por ${blueprint.authorName}` : ''}`,
    biome,
    landscapeStyle: visuals.landscapeStyle,
    routeStyle,
    tunnelFractions: finiteFractions(raw.tunnelFractions),
    jumpFractions: finiteFractions(raw.jumpFractions),
    defaultWeather: blueprint.weather ?? 'dynamic',
    chaosLevel,
    isCustom: true,
    authorName: typeof raw.authorName === 'string' ? raw.authorName.slice(0, 24) : undefined,
    shareCode: typeof raw.shareCode === 'string' ? raw.shareCode.slice(0, 16) : undefined,
    totalLaps: 3,
    halfWidth: 8.5,
    points: pointsToBuild,
    boostFractions: boostFractions.map((t, idx) => ({
      t,
      lateral: idx % 2 === 0 ? 0 : 1.6,
    })),
    rampFractions: rampFractions.map((t) => ({
      t,
      lateral: 0,
      height: chaosLevel === 'extreme' ? 1.85 : 1.65,
    })),
    itemClusters: clusterFracs.map((t) => ({ t, count: 3 })),
    skyColor: visuals.skyColor,
    fogColor: visuals.fogColor,
    accentHex: visuals.accentHex,
  });
}

export const CUSTOM_TRACK_TEMPLATES: Array<{ label: string; blueprint: CustomTrackBlueprint }> = [
  {
    label: 'Óvalo',
    blueprint: {
      id: 'custom-track',
      name: 'Óvalo Personalizado',
      biome: 'coastal_day',
      weather: 'dynamic',
      chaosLevel: 'calm',
      points: [
        { pos: [0, 4.5, 52], bankDeg: 0 },
        { pos: [58, 5.5, 52], bankDeg: 0 },
        { pos: [92, 9.0, 12], bankDeg: -16 },
        { pos: [78, 12.0, -45], bankDeg: -16 },
        { pos: [0, 11.0, -56], bankDeg: 0 },
        { pos: [-78, 8.0, -42], bankDeg: 14 },
        { pos: [-92, 5.5, 14], bankDeg: 14 },
        { pos: [-48, 4.5, 52], bankDeg: 0 },
      ],
      rampFractions: [0.22, 0.68],
      boostFractions: [0.09, 0.48, 0.85],
    },
  },
  {
    label: 'En S',
    blueprint: {
      id: 'custom-track',
      name: 'Serpiente Estelar',
      biome: 'starry_night',
      weather: 'rain',
      chaosLevel: 'lively',
      points: [
        { pos: [0, 5.0, 56], bankDeg: 0 },
        { pos: [52, 7.0, 56], bankDeg: 0 },
        { pos: [88, 13.0, 18], bankDeg: -16 },
        { pos: [54, 15.0, -24], bankDeg: 12 },
        { pos: [76, 17.0, -68], bankDeg: -14 },
        { pos: [-8, 13.0, -72], bankDeg: 10 },
        { pos: [-74, 8.0, -34], bankDeg: 16 },
        { pos: [-82, 6.0, 26], bankDeg: 14 },
        { pos: [-42, 5.0, 56], bankDeg: 0 },
      ],
      rampFractions: [0.18, 0.52, 0.82],
      boostFractions: [0.1, 0.36, 0.66, 0.91],
    },
  },
];

export function sampleTrackAtS(track: TrackDef, sInput: number): TrackPointSample {
  const len = track.totalLength;
  const s = ((sInput % len) + len) % len;
  const n = track.samples.length;
  const exactIdx = (s / len) * n;
  const i0 = Math.floor(exactIdx) % n;
  const i1 = (i0 + 1) % n;
  const alpha = exactIdx - Math.floor(exactIdx);

  const a = track.samples[i0];
  const b = track.samples[i1];

  const lerp = (v0: number, v1: number) => v0 + (v1 - v0) * alpha;

  let tx = lerp(a.tx, b.tx);
  let ty = lerp(a.ty, b.ty);
  let tz = lerp(a.tz, b.tz);
  const tLen = Math.hypot(tx, ty, tz) || 1;
  tx /= tLen;
  ty /= tLen;
  tz /= tLen;

  let rx = lerp(a.rx, b.rx);
  let ry = lerp(a.ry, b.ry);
  let rz = lerp(a.rz, b.rz);
  const rLen = Math.hypot(rx, ry, rz) || 1;
  rx /= rLen;
  ry /= rLen;
  rz /= rLen;

  let ux = lerp(a.ux, b.ux);
  let uy = lerp(a.uy, b.uy);
  let uz = lerp(a.uz, b.uz);
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;

  return {
    s,
    t: s / len,
    x: lerp(a.x, b.x),
    y: lerp(a.y, b.y),
    z: lerp(a.z, b.z),
    tx,
    ty,
    tz,
    rx,
    ry,
    rz,
    ux,
    uy,
    uz,
    bankRad: lerp(a.bankRad, b.bankRad),
    curvature: lerp(a.curvature, b.curvature),
  };
}

export const TRACKS: TrackDef[] = [
  buildTrackFromControlPoints({
    id: 'pista-naranja',
    landscapeStyle: 'coastal-river-valley',
    name: 'Pista Naranja Gigante',
    subtitle: 'Costa soleada, ciudad, río y clima cambiante',
    biome: 'coastal_day',
    defaultWeather: 'dynamic',
    totalLaps: 3,
    halfWidth: 8.4,
    skyColor: '#cdeeff',
    fogColor: '#d9f2ff',
    accentHex: '#ff5a00',
    points: [
      { pos: [0, 4.2, 48], bankDeg: 0 },
      { pos: [48, 4.2, 48], bankDeg: 0 },
      { pos: [88, 6.0, 22], bankDeg: -16 },
      { pos: [82, 11.5, -34], bankDeg: -18 },
      { pos: [34, 14.0, -56], bankDeg: -8 },
      { pos: [0, 14.5, -18], bankDeg: 0 },
      { pos: [-16, 13.5, 22], bankDeg: 10 },
      { pos: [-66, 9.5, 28], bankDeg: 18 },
      { pos: [-92, 6.0, -18], bankDeg: 16 },
      { pos: [-64, 4.2, -56], bankDeg: 10 },
      { pos: [-16, 4.2, -22], bankDeg: 0 },
      { pos: [-34, 4.2, 34], bankDeg: 8 },
    ],
    boostFractions: [
      { t: 0.08, lateral: 0 },
      { t: 0.25, lateral: -2.2 },
      { t: 0.43, lateral: 0 },
      { t: 0.62, lateral: 2.0 },
      { t: 0.81, lateral: 0 },
      { t: 0.93, lateral: -1.8 },
    ],
    rampFractions: [
      { t: 0.17, lateral: 0, height: 1.55 },
      { t: 0.49, lateral: 0, height: 1.65 },
      { t: 0.86, lateral: 0, height: 1.55 },
    ],
    itemClusters: [
      { t: 0.13, count: 3 },
      { t: 0.31, count: 3 },
      { t: 0.5, count: 3 },
      { t: 0.68, count: 3 },
      { t: 0.85, count: 3 },
    ],
  }),
  buildTrackFromControlPoints({
    id: 'rampa-estelar',
    landscapeStyle: 'starry-highlands',
    routeStyle: 'mountain',
    jumpFractions: [0.29, 0.74],
    name: 'Rampa Estelar',
    subtitle: 'Constelaciones, niebla mística y grandes saltos',
    biome: 'starry_night',
    defaultWeather: 'fog',
    chaosLevel: 'lively',
    totalLaps: 3,
    halfWidth: 8.6,
    skyColor: '#060a1d',
    fogColor: '#0b1230',
    accentHex: '#38bdf8',
    points: [
      { pos: [0, 5.0, 56], bankDeg: 0 },
      { pos: [54, 7.5, 56], bankDeg: 0 },
      { pos: [96, 16.5, 24], bankDeg: -18 },
      { pos: [88, 22.0, -34], bankDeg: -20 },
      { pos: [38, 19.0, -72], bankDeg: -12 },
      { pos: [-18, 11.0, -64], bankDeg: 14 },
      { pos: [-68, 5.0, -34], bankDeg: 18 },
      { pos: [-86, 8.0, 22], bankDeg: 15 },
      { pos: [-48, 11.5, 62], bankDeg: 10 },
      { pos: [-22, 6.5, 56], bankDeg: 0 },
    ],
    boostFractions: [
      { t: 0.06, lateral: 0 },
      { t: 0.21, lateral: 1.8 },
      { t: 0.39, lateral: 0 },
      { t: 0.54, lateral: -2.0 },
      { t: 0.72, lateral: 0 },
      { t: 0.89, lateral: 1.5 },
    ],
    rampFractions: [
      { t: 0.11, lateral: 0, height: 1.75 },
      { t: 0.31, lateral: 0, height: 1.8 },
      { t: 0.58, lateral: 0, height: 1.7 },
      { t: 0.79, lateral: 0, height: 1.75 },
    ],
    itemClusters: [
      { t: 0.13, count: 3 },
      { t: 0.31, count: 3 },
      { t: 0.5, count: 3 },
      { t: 0.69, count: 3 },
      { t: 0.86, count: 3 },
    ],
  }),
  buildTrackFromControlPoints({
    id: 'tormenta-costera',
    landscapeStyle: 'coastal-cliffs',
    name: 'Tormenta Costera',
    subtitle: 'Lluvia intensa, asfalto brillante y curvas peraltadas',
    biome: 'coastal_day',
    defaultWeather: 'rain',
    chaosLevel: 'lively',
    totalLaps: 3,
    halfWidth: 8.5,
    skyColor: '#cdeeff',
    fogColor: '#d9f2ff',
    accentHex: '#0ea5e9',
    points: [
      { pos: [0, 4.4, 58], bankDeg: 0 },
      { pos: [62, 5.5, 58], bankDeg: 0 },
      { pos: [104, 11.0, 26], bankDeg: -18 },
      { pos: [92, 16.5, -38], bankDeg: -16 },
      { pos: [40, 12.0, -76], bankDeg: -10 },
      { pos: [-16, 17.5, -52], bankDeg: 14 },
      { pos: [-72, 14.0, -68], bankDeg: 16 },
      { pos: [-102, 7.0, -14], bankDeg: 18 },
      { pos: [-84, 5.0, 42], bankDeg: 12 },
      { pos: [-38, 4.4, 58], bankDeg: 0 },
    ],
    boostFractions: [
      { t: 0.09, lateral: 0 },
      { t: 0.27, lateral: -1.8 },
      { t: 0.48, lateral: 1.8 },
      { t: 0.68, lateral: 0 },
      { t: 0.87, lateral: -1.5 },
    ],
    rampFractions: [
      { t: 0.18, lateral: 0, height: 1.7 },
      { t: 0.56, lateral: 0, height: 1.8 },
      { t: 0.82, lateral: 0, height: 1.65 },
    ],
    itemClusters: [
      { t: 0.14, count: 3 },
      { t: 0.41, count: 3 },
      { t: 0.63, count: 3 },
      { t: 0.9, count: 3 },
    ],
  }),
  buildTrackFromControlPoints({
    id: 'caos-espiral',
    landscapeStyle: 'crater-ridges',
    name: 'Caos Espiral',
    subtitle: 'Clima veloz, saltos extremos y obstáculos de rebote',
    biome: 'starry_night',
    defaultWeather: 'dynamic',
    chaosLevel: 'extreme',
    totalLaps: 3,
    halfWidth: 8.8,
    skyColor: '#060a1d',
    fogColor: '#0b1230',
    accentHex: '#f97316',
    points: [
      { pos: [0, 5.2, 62], bankDeg: 0 },
      { pos: [56, 8.0, 62], bankDeg: 0 },
      { pos: [98, 19.0, 22], bankDeg: -22 },
      { pos: [54, 15.0, -18], bankDeg: 14 },
      { pos: [88, 22.0, -68], bankDeg: -18 },
      { pos: [12, 17.0, -82], bankDeg: -10 },
      { pos: [-56, 9.0, -56], bankDeg: 18 },
      { pos: [-96, 15.5, -10], bankDeg: 20 },
      { pos: [-62, 18.0, 44], bankDeg: 14 },
      { pos: [-32, 7.5, 62], bankDeg: 0 },
    ],
    boostFractions: [
      { t: 0.07, lateral: 0 },
      { t: 0.22, lateral: 1.7 },
      { t: 0.37, lateral: -1.7 },
      { t: 0.53, lateral: 0 },
      { t: 0.7, lateral: 1.8 },
      { t: 0.86, lateral: 0 },
    ],
    rampFractions: [
      { t: 0.13, lateral: 0, height: 1.9 },
      { t: 0.31, lateral: 0, height: 1.85 },
      { t: 0.49, lateral: 0, height: 1.9 },
      { t: 0.67, lateral: 0, height: 1.8 },
      { t: 0.89, lateral: 0, height: 1.75 },
    ],
    itemClusters: [
      { t: 0.11, count: 3 },
      { t: 0.33, count: 3 },
      { t: 0.55, count: 3 },
      { t: 0.76, count: 3 },
      { t: 0.92, count: 3 },
    ],
  }),
  buildTrackFromControlPoints({
    id: 'circuito-relampago',
    landscapeStyle: 'green-meadow',
    name: 'Circuito Relámpago',
    subtitle: 'Pista corta de alta velocidad ideal para duelos rápidos',
    biome: 'coastal_day',
    defaultWeather: 'sunny',
    chaosLevel: 'calm',
    totalLaps: 4,
    halfWidth: 8.2,
    skyColor: '#cdeeff',
    fogColor: '#d9f2ff',
    accentHex: '#eab308',
    points: [
      { pos: [0, 4.2, 42], bankDeg: 0 },
      { pos: [46, 4.5, 42], bankDeg: 0 },
      { pos: [66, 7.5, 6], bankDeg: -16 },
      { pos: [48, 9.5, -36], bankDeg: -14 },
      { pos: [0, 7.0, -40], bankDeg: 0 },
      { pos: [-52, 8.5, -32], bankDeg: 14 },
      { pos: [-66, 6.0, 8], bankDeg: 16 },
      { pos: [-40, 4.2, 42], bankDeg: 0 },
    ],
    boostFractions: [
      { t: 0.08, lateral: 0 },
      { t: 0.42, lateral: 1.5 },
      { t: 0.74, lateral: -1.5 },
    ],
    rampFractions: [
      { t: 0.25, lateral: 0, height: 1.5 },
      { t: 0.62, lateral: 0, height: 1.55 },
    ],
    itemClusters: [
      { t: 0.16, count: 3 },
      { t: 0.39, count: 3 },
      { t: 0.63, count: 3 },
      { t: 0.85, count: 3 },
    ],
  }),
  buildTrackFromControlPoints({
    id: 'nebulosa-bruma',
    landscapeStyle: 'misty-highlands',
    routeStyle: 'underground',
    tunnelFractions: [0.42, 0.76],
    jumpFractions: [0.6],
    name: 'Nebulosa Bruma',
    subtitle: 'Montaña nocturna entre niebla espesa y turbos encadenados',
    biome: 'starry_night',
    defaultWeather: 'fog',
    chaosLevel: 'extreme',
    totalLaps: 3,
    halfWidth: 8.6,
    skyColor: '#060a1d',
    fogColor: '#0b1230',
    accentHex: '#a855f7',
    points: [
      { pos: [0, 5.0, 68], bankDeg: 0 },
      { pos: [64, 7.0, 68], bankDeg: 0 },
      { pos: [106, 15.0, 28], bankDeg: -18 },
      { pos: [94, 21.0, -46], bankDeg: -18 },
      { pos: [28, 22.0, -84], bankDeg: -10 },
      { pos: [-42, 16.5, -78], bankDeg: 14 },
      { pos: [-96, 11.0, -34], bankDeg: 18 },
      { pos: [-102, 7.5, 28], bankDeg: 16 },
      { pos: [-56, 6.0, 68], bankDeg: 8 },
    ],
    boostFractions: [
      { t: 0.08, lateral: 0 },
      { t: 0.2, lateral: -1.8 },
      { t: 0.36, lateral: 1.8 },
      { t: 0.55, lateral: 0 },
      { t: 0.72, lateral: -1.8 },
      { t: 0.88, lateral: 0 },
    ],
    rampFractions: [
      { t: 0.15, lateral: 0, height: 1.8 },
      { t: 0.44, lateral: 0, height: 1.85 },
      { t: 0.65, lateral: 0, height: 1.75 },
      { t: 0.82, lateral: 0, height: 1.8 },
    ],
    itemClusters: [
      { t: 0.12, count: 3 },
      { t: 0.32, count: 3 },
      { t: 0.58, count: 3 },
      { t: 0.79, count: 3 },
    ],

  }),
  buildTrackFromControlPoints({
    id: 'caldera-roja',
    name: 'Caldera Roja',
    subtitle: 'Cañones volcánicos, túneles de roca y saltos sobre lava',
    biome: 'volcanic_dusk',
    landscapeStyle: 'volcanic-caldera',
    routeStyle: 'hybrid',
    tunnelFractions: [0.3, 0.69],
    jumpFractions: [0.48],
    defaultWeather: 'dynamic',
    chaosLevel: 'extreme',
    totalLaps: 3,
    halfWidth: 9.2,
    skyColor: '#2b1827',
    fogColor: '#572c37',
    accentHex: '#fb923c',
    points: [
      { pos: [0, 7, 92], bankDeg: 0 },
      { pos: [72, 9, 104], bankDeg: -8 },
      { pos: [132, 17, 64], bankDeg: -20 },
      { pos: [154, 25, 2], bankDeg: -22 },
      { pos: [112, 31, -72], bankDeg: -14 },
      { pos: [38, 25, -118], bankDeg: 10 },
      { pos: [-42, 17, -132], bankDeg: 16 },
      { pos: [-118, 13, -88], bankDeg: 20 },
      { pos: [-146, 9, -18], bankDeg: 16 },
      { pos: [-104, 7, 58], bankDeg: 8 },
      { pos: [-42, 7, 96], bankDeg: 0 },
    ],
    boostFractions: [
      { t: 0.08, lateral: 0 }, { t: 0.22, lateral: -2 },
      { t: 0.39, lateral: 1.8 }, { t: 0.58, lateral: 0 },
      { t: 0.77, lateral: -1.8 }, { t: 0.91, lateral: 0 },
    ],
    rampFractions: [
      { t: 0.15, lateral: 0, height: 1.8 },
      { t: 0.48, lateral: 0, height: 1.9 },
      { t: 0.83, lateral: 0, height: 1.75 },
    ],
    itemClusters: [
      { t: 0.13, count: 3 }, { t: 0.34, count: 3 },
      { t: 0.58, count: 3 }, { t: 0.82, count: 3 },
    ],
  }),
  buildTrackFromControlPoints({
    id: 'cumbre-boreal',
    name: 'Cumbre Boreal',
    subtitle: 'Picos nevados, puentes helados y saltos entre acantilados',
    biome: 'alpine_snow',
    landscapeStyle: 'alpine-snowfields',
    routeStyle: 'mountain',
    tunnelFractions: [0.54],
    jumpFractions: [0.28, 0.76],
    defaultWeather: 'fog',
    chaosLevel: 'lively',
    totalLaps: 3,
    halfWidth: 9,
    skyColor: '#b9d8e9',
    fogColor: '#dbeaf2',
    accentHex: '#38bdf8',
    points: [
      { pos: [0, 12, 108], bankDeg: 0 },
      { pos: [76, 16, 112], bankDeg: -10 },
      { pos: [142, 26, 66], bankDeg: -18 },
      { pos: [164, 34, -6], bankDeg: -22 },
      { pos: [116, 29, -88], bankDeg: -12 },
      { pos: [36, 21, -132], bankDeg: 10 },
      { pos: [-54, 18, -138], bankDeg: 18 },
      { pos: [-136, 26, -86], bankDeg: 20 },
      { pos: [-158, 32, -8], bankDeg: 16 },
      { pos: [-108, 20, 76], bankDeg: 8 },
      { pos: [-28, 12, 116], bankDeg: 0 },
    ],
    boostFractions: [
      { t: 0.1, lateral: 0 }, { t: 0.3, lateral: 1.8 },
      { t: 0.51, lateral: 0 }, { t: 0.73, lateral: -1.8 },
      { t: 0.9, lateral: 0 },
    ],
    rampFractions: [
      { t: 0.17, lateral: 0, height: 1.8 },
      { t: 0.46, lateral: 0, height: 1.85 },
      { t: 0.86, lateral: 0, height: 1.9 },
    ],
    itemClusters: [
      { t: 0.13, count: 3 }, { t: 0.37, count: 3 },
      { t: 0.62, count: 3 }, { t: 0.86, count: 3 },
    ],
  }),
  buildTrackFromControlPoints({
    id: 'espiral-esmeralda',
    name: 'Espiral Esmeralda',
    subtitle: 'Selva tropical y una ascensión alrededor de la torre central',
    biome: 'tropical_dawn',
    landscapeStyle: 'tropical-jungle',
    routeStyle: 'spiral',
    jumpFractions: [0.56],
    defaultWeather: 'dynamic',
    chaosLevel: 'lively',
    totalLaps: 3,
    halfWidth: 8.8,
    skyColor: '#91d8c2',
    fogColor: '#c3ead3',
    accentHex: '#10b981',
    points: [
      { pos: [110, 7, 0], bankDeg: 0 },
      { pos: [50, 10.5, 87], bankDeg: -10 },
      { pos: [-46, 13.8, 80], bankDeg: -16 },
      { pos: [-82, 16.6, 0], bankDeg: -18 },
      { pos: [-37, 19.2, -64], bankDeg: -10 },
      { pos: [32, 20.5, -56], bankDeg: 8 },
      { pos: [55, 20.5, 0], bankDeg: 14 },
      { pos: [32, 20.5, 56], bankDeg: 12 },
      { pos: [-37, 19.2, 64], bankDeg: 0 },
      { pos: [-82, 16.6, 0], bankDeg: -12 },
      { pos: [-46, 13.8, -80], bankDeg: -16 },
      { pos: [50, 10.5, -87], bankDeg: -8 },
    ],
    boostFractions: [
      { t: 0.08, lateral: 0 }, { t: 0.24, lateral: -1.8 },
      { t: 0.43, lateral: 1.8 }, { t: 0.67, lateral: 0 },
      { t: 0.87, lateral: -1.5 },
    ],
    rampFractions: [
      { t: 0.19, lateral: 0, height: 1.6 },
      { t: 0.56, lateral: 0, height: 1.8 },
      { t: 0.81, lateral: 0, height: 1.65 },
    ],
    itemClusters: [
      { t: 0.15, count: 3 }, { t: 0.38, count: 3 },
      { t: 0.63, count: 3 }, { t: 0.85, count: 3 },
    ],
  }),
];
