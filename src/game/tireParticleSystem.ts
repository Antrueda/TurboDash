import type { KartSurfaceType } from './types';

export interface TireParticleInput {
  speed: number;
  visualSteer: number;
  heading: number;
  driftDir: number;
  driftCharge: number;
  airborne: boolean;
  gripFactor: number;
  rainIntensity: number;
  boostTimer: number;
  wallScrapeTimer: number;
  impactIntensity: number;
  surfaceType?: KartSurfaceType;
}

export interface TireEmissionProfile {
  slipAngle: number;
  speedFactor: number;
  smokeIntensity: number;
  sparkIntensity: number;
  smokeColor: string;
  sparkColor: string;
  smokeScale: number;
  isWetSpray: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function createTireEmissionProfile(): TireEmissionProfile {
  return {
    slipAngle: 0,
    speedFactor: 0,
    smokeIntensity: 0,
    sparkIntensity: 0,
    smokeColor: '#f1f5f9',
    sparkColor: '#fbbf24',
    smokeScale: 1,
    isWetSpray: false,
  };
}

export function computeTireEmissionProfile(
  input: TireParticleInput,
  out: TireEmissionProfile = createTireEmissionProfile(),
): TireEmissionProfile {
  const absSpeed = Math.abs(input.speed);
  const speedFactor = clamp((absSpeed - 12) / 28, 0, 1.25);
  out.speedFactor = speedFactor;

  if (input.airborne || speedFactor <= 0.01) {
    out.slipAngle = 0;
    out.smokeIntensity = 0;
    out.sparkIntensity = 0;
    out.smokeScale = 1;
    out.isWetSpray = false;
    return out;
  }

  // Combine steering load, drift state, and lateral body slip heading
  const steerNorm = clamp(Math.abs(input.visualSteer) / 0.52, 0, 1);
  const bodySlipNorm = clamp(Math.abs(input.heading) / 0.65, 0, 1);
  const driftBonus = input.driftDir !== 0 ? 0.52 + clamp(input.driftCharge * 0.24, 0, 0.45) : 0;

  // Lower surface friction (rain / slick deck) causes rear tires to break traction at shallower angles
  const frictionClamped = clamp(input.gripFactor, 0.45, 1.1);
  const lowFrictionSlipBoost = clamp(1.0 + (1.0 - frictionClamped) * 1.15, 0.9, 1.55);

  const rawSlip =
    (steerNorm * 0.55 + bodySlipNorm * 0.55 + driftBonus) * lowFrictionSlipBoost;
  const slipAngle = clamp(rawSlip, 0, 1);
  out.slipAngle = slipAngle;

  const surfaceType = input.surfaceType ?? 'track';
  const isTrack = surfaceType === 'track';
  const isWater = surfaceType === 'water';
  const isSand = surfaceType === 'sand';
  const isGrass = surfaceType === 'grass';
  const isWet = isWater || input.rainIntensity >= 0.35 || frictionClamped < 0.82;
  out.isWetSpray = isWet;

  // Each surface leaves a distinct trail: spray on water, dust on loose ground,
  // and denser rubber smoke on asphalt. Sparks are reserved for hard surfaces.
  const slipThreshold = isWater ? 0.16 : isSand ? 0.2 : isGrass ? 0.24 : isWet ? 0.22 : 0.32;
  const slipExcess = clamp((slipAngle - slipThreshold) / (1 - slipThreshold), 0, 1);
  const dryDensityBoost = isWater ? 0.9 : isSand ? 0.72 : isGrass ? 0.68 : isWet ? 0.78 : 0.85 + frictionClamped * 0.32;
  const boostMult = input.boostTimer > 0 ? 1.22 : 1.0;

  out.smokeIntensity = clamp(slipExcess * clamp(speedFactor, 0, 1) * dryDensityBoost * boostMult, 0, 1);
  out.smokeScale = 0.72 + out.smokeIntensity * 0.78 + (input.driftDir !== 0 ? 0.2 : 0);

  if (isWater) {
    out.smokeColor = '#7dd3fc';
  } else if (isSand) {
    out.smokeColor = '#d6b47c';
  } else if (isGrass) {
    out.smokeColor = '#86efac';
  } else if (isWet) {
    out.smokeColor = slipExcess > 0.65 ? '#e2e8f0' : '#bae6fd';
  } else if (input.driftCharge >= 1.4) {
    out.smokeColor = '#e2e8f0';
  } else {
    out.smokeColor = slipExcess > 0.6 ? '#cbd5e1' : '#f1f5f9';
  }

  // Sparks activate on active drift, extreme high-speed cornering on dry grip, or barrier scrapes
  const highSpeedDryGripLoad =
    isTrack && !isWet && slipAngle > 0.52 && speedFactor > 0.5
      ? (slipAngle - 0.52) * 0.65 * frictionClamped
      : 0;
  const driftSparkLoad =
    isTrack && input.driftDir !== 0 ? 0.22 + clamp(input.driftCharge * 0.26, 0, 0.52) : 0;
  const scrapeSparkLoad =
    input.wallScrapeTimer > 0 ? Math.max(0.45, input.impactIntensity) : 0;

  // Rain dampens road sparks during normal turns (barrier scrapes & hard drifts still spark)
  const wetSparkDamp = isWet ? 0.55 : 1.0;
  const surfaceSparkScale = isTrack ? 1 : isSand ? 0.18 : isGrass ? 0.1 : 0;
  const combinedSpark = Math.max(
    scrapeSparkLoad,
    (driftSparkLoad + highSpeedDryGripLoad) *
      clamp(speedFactor, 0.2, 1.1) *
      wetSparkDamp *
      surfaceSparkScale,
  );
  out.sparkIntensity = clamp(combinedSpark, 0, 1);

  if (scrapeSparkLoad >= combinedSpark && scrapeSparkLoad > 0) {
    out.sparkColor = '#fde047';
  } else if (input.driftCharge >= 1.5) {
    out.sparkColor = '#a855f7';
  } else if (input.driftCharge >= 0.75) {
    out.sparkColor = '#f97316';
  } else {
    out.sparkColor = '#fbbf24';
  }

  return out;
}
