import type {
  ChaosLevel,
  CustomTrackBlueprint,
  TrackBiome,
  TrackControlPoint,
  TrackLengthPreset,
  WeatherMode,
} from './types.ts';

export interface RandomTrackOptions {
  lengthPreset?: TrackLengthPreset;
  biome?: TrackBiome | 'random';
  weather?: WeatherMode | 'random';
  chaosLevel?: ChaosLevel | 'random';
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

export function generateRandomTrackBlueprint(
  options: RandomTrackOptions = {},
): CustomTrackBlueprint {
  const seed =
    options.seed ?? Math.floor(Date.now() % 1000000) + Math.floor(Math.random() * 9999);
  const rand = createPrng(seed);

  const lengthPreset: TrackLengthPreset = options.lengthPreset ?? 'medium';
  const biome: TrackBiome =
    options.biome && options.biome !== 'random'
      ? options.biome
      : rand() < 0.5
      ? 'coastal_day'
      : 'starry_night';

  const chaosLevel: ChaosLevel =
    options.chaosLevel && options.chaosLevel !== 'random'
      ? options.chaosLevel
      : (['calm', 'lively', 'extreme'] as const)[Math.floor(rand() * 3)];

  const weather: WeatherMode =
    options.weather && options.weather !== 'random'
      ? options.weather
      : chaosLevel === 'extreme'
      ? rand() < 0.65
        ? 'dynamic'
        : 'rain'
      : (['dynamic', 'sunny', 'rain', 'fog'] as const)[Math.floor(rand() * 4)];

  const pointCount = lengthPreset === 'short' ? 8 : lengthPreset === 'long' ? 12 : 10;
  const baseRadiusX = lengthPreset === 'short' ? 54 : lengthPreset === 'long' ? 98 : 76;
  const baseRadiusZ = lengthPreset === 'short' ? 42 : lengthPreset === 'long' ? 78 : 58;

  const amp2 = chaosLevel === 'extreme' ? 0.34 : chaosLevel === 'lively' ? 0.24 : 0.14;
  const amp3 = chaosLevel === 'extreme' ? 0.22 : chaosLevel === 'lively' ? 0.14 : 0.06;
  const phase2 = rand() * Math.PI * 2;
  const phase3 = rand() * Math.PI * 2;
  const elevPhase = rand() * Math.PI * 2;
  const elevAmp = chaosLevel === 'extreme' ? 7.8 : chaosLevel === 'lively' ? 5.2 : 2.6;
  const baseElev = chaosLevel === 'extreme' ? 11.5 : chaosLevel === 'lively' ? 9.0 : 6.8;

  const points: TrackControlPoint[] = [];
  for (let i = 0; i < pointCount; i++) {
    const theta = (i / pointCount) * Math.PI * 2;
    const radialWave =
      1 + amp2 * Math.sin(2 * theta + phase2) + amp3 * Math.cos(3 * theta + phase3);
    const rx = Math.max(-108, Math.min(108, Math.cos(theta) * baseRadiusX * radialWave));
    const rz = Math.max(-88, Math.min(88, Math.sin(theta) * baseRadiusZ * radialWave));

    // Keep start/finish straight smoothly elevated around theta=0
    const yWave = Math.sin(2 * theta + elevPhase) + 0.45 * Math.cos(3 * theta - elevPhase);
    const y = Math.max(4.2, Math.min(22, Number((baseElev + yWave * elevAmp).toFixed(1))));

    const curvatureHint = -amp2 * 2 * Math.sin(2 * theta + phase2) - amp3 * 3 * Math.cos(3 * theta + phase3);
    const maxBank = chaosLevel === 'extreme' ? 20 : chaosLevel === 'lively' ? 15 : 10;
    const bankDeg = Math.round(Math.max(-maxBank, Math.min(maxBank, curvatureHint * 24)));

    points.push({
      pos: [Math.round(rx), y, Math.round(rz)],
      bankDeg: i === 0 ? 0 : bankDeg,
    });
  }

  const rampCount =
    (lengthPreset === 'short' ? 2 : lengthPreset === 'long' ? 4 : 3) +
    (chaosLevel === 'extreme' ? 2 : chaosLevel === 'lively' ? 1 : 0);
  const boostCount =
    (lengthPreset === 'short' ? 3 : lengthPreset === 'long' ? 6 : 4) +
    (chaosLevel === 'extreme' ? 2 : chaosLevel === 'lively' ? 1 : 0);

  const rampFractions = Array.from({ length: rampCount }, (_, idx) =>
    Number((0.12 + (idx / rampCount) * 0.78).toFixed(2)),
  );
  const boostFractions = Array.from({ length: boostCount }, (_, idx) =>
    Number((0.06 + (idx / boostCount) * 0.88).toFixed(2)),
  );

  const prefixPool = biome === 'starry_night' ? NAME_PREFIXES_NIGHT : NAME_PREFIXES_DAY;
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
    authorName: options.authorName,
    points,
    rampFractions,
    boostFractions,
  };
}
