import type {
  ChaosLevel,
  CustomTrackBlueprint,
  TrackBiome,
  TrackControlPoint,
  TrackLengthPreset,
  TrackRouteStyle,
  TerrainLandscapeStyle,
  WeatherMode,
} from './types.ts';

export interface RandomTrackOptions {
  lengthPreset?: TrackLengthPreset;
  biome?: TrackBiome | 'random';
  weather?: WeatherMode | 'random';
  chaosLevel?: ChaosLevel | 'random';
  landscapeStyle?: TerrainLandscapeStyle | 'random';
  routeStyle?: TrackRouteStyle | 'random';
  name?: string;
  authorName?: string;
  seed?: number;
}

function createPrng(seedInput: number): () => number {
  let state = (Math.floor(seedInput) >>> 0) || 1337;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const NAME_PREFIXES_DAY = [
  'Costa Turbo',
  'Bahía Naranja',
  'Sprint Solar',
  'Ruta Relámpago',
  'Mirador Azul',
];

const NAME_PREFIXES_NIGHT = [
  'Órbita Estelar',
  'Nebulosa',
  'Cometa Nocturno',
  'Rampa Cósmica',
  'Galaxia Drift',
];

const NAME_SUFFIXES_CHAOS: Record<ChaosLevel, string[]> = {
  calm: ['Clásica', 'Suave', 'Brisa'],
  lively: ['Vértigo', 'Tornado', 'Impulso'],
  extreme: ['Caos', 'Huracán', 'Furia'],
};

const ROUTE_STYLES: TrackRouteStyle[] = [
  'classic',
  'mountain',
  'spiral',
  'underground',
  'hybrid',
];

const LANDSCAPES_BY_BIOME: Record<TrackBiome, TerrainLandscapeStyle[]> = {
  coastal_day: ['coastal-river-valley', 'coastal-cliffs', 'green-meadow'],
  starry_night: ['starry-highlands', 'crater-ridges', 'misty-highlands'],
  volcanic_dusk: ['volcanic-caldera', 'crater-ridges'],
  alpine_snow: ['alpine-snowfields', 'misty-highlands', 'starry-highlands'],
  tropical_dawn: ['tropical-jungle', 'green-meadow', 'coastal-river-valley'],
};

const BIOME_PREFIXES: Record<TrackBiome, string[]> = {
  coastal_day: NAME_PREFIXES_DAY,
  starry_night: NAME_PREFIXES_NIGHT,
  volcanic_dusk: ['Caldera Turbo', 'Cumbre Carmesí', 'Lava Drift', 'Cráter Relámpago'],
  alpine_snow: ['Cumbre Helada', 'Glaciar Veloz', 'Paso Boreal', 'Nieve Extrema'],
  tropical_dawn: ['Selva Solar', 'Isla Esmeralda', 'Trópico Turbo', 'Bahía Salvaje'],
};

export function generateRandomTrackBlueprint(
  options: RandomTrackOptions = {},
): CustomTrackBlueprint {
  const seed =
    options.seed ?? Math.floor(Date.now() % 1000000) + Math.floor(Math.random() * 9999);
  const rand = createPrng(seed);

  const lengthPreset: TrackLengthPreset = options.lengthPreset ?? 'medium';
  const biomePool: TrackBiome[] = [
    'coastal_day',
    'starry_night',
    'volcanic_dusk',
    'alpine_snow',
    'tropical_dawn',
  ];
  const biome: TrackBiome =
    options.biome && options.biome !== 'random'
      ? options.biome
      : biomePool[Math.floor(rand() * biomePool.length)];

  const chaosLevel: ChaosLevel =
    options.chaosLevel && options.chaosLevel !== 'random'
      ? options.chaosLevel
      : (['calm', 'lively', 'extreme'] as const)[Math.floor(rand() * 3)];

  const routeStyle: TrackRouteStyle =
    options.routeStyle && options.routeStyle !== 'random'
      ? options.routeStyle
      : ROUTE_STYLES[Math.floor(rand() * ROUTE_STYLES.length)];
  const landscapePool = LANDSCAPES_BY_BIOME[biome];
  const landscapeStyle: TerrainLandscapeStyle =
    options.landscapeStyle && options.landscapeStyle !== 'random'
      ? options.landscapeStyle
      : landscapePool[Math.floor(rand() * landscapePool.length)];

  const weather: WeatherMode =
    options.weather && options.weather !== 'random'
      ? options.weather
      : chaosLevel === 'extreme'
        ? rand() < 0.65
          ? 'dynamic'
          : 'rain'
        : (['dynamic', 'sunny', 'rain', 'fog'] as const)[Math.floor(rand() * 4)];

  const pointCount =
    lengthPreset === 'short' ? 8 :
    lengthPreset === 'long' ? 14 :
    lengthPreset === 'epic' ? 18 : 10;
  const baseRadiusX =
    lengthPreset === 'short' ? 64 :
    lengthPreset === 'long' ? 132 :
    lengthPreset === 'epic' ? 166 : 92;
  const baseRadiusZ =
    lengthPreset === 'short' ? 50 :
    lengthPreset === 'long' ? 100 :
    lengthPreset === 'epic' ? 126 : 70;

  const amp2 = chaosLevel === 'extreme' ? 0.34 : chaosLevel === 'lively' ? 0.24 : 0.14;
  const amp3 = chaosLevel === 'extreme' ? 0.22 : chaosLevel === 'lively' ? 0.14 : 0.06;
  const phase2 = rand() * Math.PI * 2;
  const phase3 = rand() * Math.PI * 2;
  const elevPhase = rand() * Math.PI * 2;
  const elevAmp =
    routeStyle === 'mountain' || routeStyle === 'hybrid'
      ? chaosLevel === 'extreme' ? 13.5 : 10.5
      : chaosLevel === 'extreme' ? 7.8 : chaosLevel === 'lively' ? 5.2 : 2.6;
  const baseElev = biome === 'alpine_snow' ? 12 : biome === 'volcanic_dusk' ? 10 : 6.8;

  const points: TrackControlPoint[] = [];
  const spiralStartRadius = baseRadiusX * 0.78;
  const spiralInnerRadius = Math.max(48, baseRadiusX * 0.46);
  for (let i = 0; i < pointCount; i++) {
    const progress = i / pointCount;
    const theta = (routeStyle === 'spiral' ? 4 : 1) * Math.PI * 2 * progress;
    const radialWave =
      1 + amp2 * Math.sin(2 * (progress * Math.PI * 2) + phase2) +
      amp3 * Math.cos(3 * (progress * Math.PI * 2) + phase3);

    let rx: number;
    let rz: number;
    let y: number;
    if (routeStyle === 'spiral') {
      // Two connected helices: climb one turn around a central structure,
      // crest above the tower, then descend on the outer return spiral.
      const spiralProgress = progress * 2;
      const radius =
        spiralProgress <= 1
          ? spiralStartRadius - (spiralStartRadius - spiralInnerRadius) * spiralProgress
          : spiralInnerRadius + (spiralStartRadius - spiralInnerRadius) * (spiralProgress - 1);
      rx = Math.cos(theta) * radius;
      rz = Math.sin(theta) * radius * (baseRadiusZ / baseRadiusX);
      y = baseElev + 13.5 * Math.sin(progress * Math.PI) +
        Math.sin(theta * 0.5 + elevPhase) * 1.2;
    } else {
      const cosTheta = Math.cos(theta);
      const sinTheta = Math.sin(theta);
      const archetypeWave =
        routeStyle === 'mountain'
          ? 1 + 0.19 * Math.sin(3 * theta + phase3) + 0.08 * Math.cos(5 * theta + phase2)
          : routeStyle === 'hybrid'
            ? 1 + 0.24 * Math.cos(3 * theta + phase2) + 0.12 * Math.sin(5 * theta + phase3)
            : 1;
      const routeRadius = radialWave * archetypeWave;

      if (routeStyle === 'underground') {
        // A super-elliptic loop creates long underground straights and broad,
        // squared-off bends instead of another circular circuit.
        rx = Math.sign(cosTheta) * Math.pow(Math.abs(cosTheta), 0.56) * baseRadiusX * routeRadius;
        rz = Math.sign(sinTheta) * Math.pow(Math.abs(sinTheta), 0.56) * baseRadiusZ * routeRadius;
      } else {
        rx = cosTheta * baseRadiusX * routeRadius;
        rz = sinTheta * baseRadiusZ * routeRadius;
        if (routeStyle === 'mountain') {
          // Alternating shoulders make the mountain route climb and turn through
          // several distinct ridgelines rather than follow a smooth oval.
          rz *= 1 + 0.13 * Math.cos(2 * theta + phase2);
        } else if (routeStyle === 'hybrid') {
          // Offset chicanes form an asymmetric route with visible S-shaped sections.
          rx += 18 * Math.sin(2 * theta + phase3);
          rz += 13 * Math.sin(3 * theta + phase2);
        }
      }

      rx = Math.max(-250, Math.min(250, rx));
      rz = Math.max(-220, Math.min(220, rz));
      const yWave = Math.sin(2 * theta + elevPhase) + 0.45 * Math.cos(3 * theta - elevPhase);
      const mountainLift =
        routeStyle === 'mountain' || routeStyle === 'hybrid'
          ? 3.6 * (0.5 + 0.5 * Math.sin(theta * 1.5 + phase3))
          : 0;
      const undergroundLift = routeStyle === 'underground' ? 2.8 * Math.sin(3 * theta + phase2) : 0;
      y = baseElev + yWave * elevAmp + mountainLift + undergroundLift;
    }

    y = Math.max(3.8, Math.min(34, Number(y.toFixed(1))));
    const curvatureHint =
      -amp2 * 2 * Math.sin(2 * theta + phase2) -
      amp3 * 3 * Math.cos(3 * theta + phase3);
    const maxBank = chaosLevel === 'extreme' ? 22 : chaosLevel === 'lively' ? 16 : 11;
    const bankDeg = Math.round(Math.max(-maxBank, Math.min(maxBank, curvatureHint * 24)));

    points.push({
      pos: [Math.round(rx), y, Math.round(rz)],
      bankDeg: i === 0 ? 0 : bankDeg,
    });
  }

  const rampCount =
    (lengthPreset === 'short' ? 2 : lengthPreset === 'epic' ? 7 : lengthPreset === 'long' ? 5 : 3) +
    (chaosLevel === 'extreme' ? 2 : chaosLevel === 'lively' ? 1 : 0);
  const boostCount =
    (lengthPreset === 'short' ? 3 : lengthPreset === 'epic' ? 10 : lengthPreset === 'long' ? 7 : 4) +
    (chaosLevel === 'extreme' ? 2 : chaosLevel === 'lively' ? 1 : 0);

  const rampFractions = Array.from({ length: rampCount }, (_, idx) =>
    Number((0.1 + (idx / rampCount) * 0.8).toFixed(2)),
  );
  const boostFractions = Array.from({ length: boostCount }, (_, idx) =>
    Number((0.05 + (idx / boostCount) * 0.9).toFixed(2)),
  );

  const tunnelFractions =
    routeStyle === 'underground'
      ? [0.24, 0.66]
      : routeStyle === 'hybrid'
        ? [0.34]
        : routeStyle === 'mountain'
          ? [0.52]
          : [];
  const jumpFractions =
    routeStyle === 'mountain'
      ? [0.28, 0.72]
      : routeStyle === 'spiral'
        ? [0.55]
        : routeStyle === 'underground'
          ? [0.44]
          : routeStyle === 'hybrid'
            ? [0.18, 0.62]
            : chaosLevel === 'extreme' && rand() > 0.5
              ? [0.48]
              : [];

  const prefixPool = BIOME_PREFIXES[biome];
  const suffixPool = NAME_SUFFIXES_CHAOS[chaosLevel];
  const autoName =
    options.name?.trim() ||
    `${prefixPool[Math.floor(rand() * prefixPool.length)]} ${suffixPool[Math.floor(rand() * suffixPool.length)]} ${Math.floor(10 + rand() * 89)}`;

  return {
    id: `custom-${seed.toString(36)}`,
    name: autoName.slice(0, 24),
    biome,
    weather,
    chaosLevel,
    lengthPreset,
    landscapeStyle,
    routeStyle,
    tunnelFractions,
    jumpFractions,
    authorName: options.authorName,
    points,
    rampFractions,
    boostFractions,
  };
}
