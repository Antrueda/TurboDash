export interface KartLightingInput {
  speed: number;
  braking: boolean;
  boostTimer: number;
  gearShiftTimer: number;
  driftDir: number;
  driftCharge: number;
  impactIntensity: number;
  impactStaggerTimer: number;
  wallScrapeTimer: number;
}

export interface KartLightingFeedback {
  brakeLightIntensity: number;
  dashIntensity: number;
  impactGlowIntensity: number;
  driftGlowIntensity: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function createKartLightingFeedback(): KartLightingFeedback {
  return {
    brakeLightIntensity: 0.52,
    dashIntensity: 0.82,
    impactGlowIntensity: 0,
    driftGlowIntensity: 0,
  };
}

/**
 * Converts race state into subtle, bounded material-light cues.
 * This is visual feedback only; it never changes handling or race physics.
 * An output object can be reused by the render loop to avoid per-frame garbage.
 */
export function computeKartLightingFeedback(
  input: KartLightingInput,
  out: KartLightingFeedback = createKartLightingFeedback(),
): KartLightingFeedback {
  const speedBlend = clamp(Math.abs(input.speed) / 48, 0, 1);
  const boostBlend = clamp(input.boostTimer / 1.15, 0, 1);
  const shiftBlend = clamp(input.gearShiftTimer / 0.28, 0, 1);
  const driftBlend =
    input.driftDir === 0 ? 0 : clamp(input.driftCharge / 1.8, 0, 1);

  const impactFromStagger =
    clamp(input.impactIntensity, 0, 1) *
    clamp(input.impactStaggerTimer / 0.55, 0, 1);
  const impactFromScrape = clamp(input.wallScrapeTimer / 0.2, 0, 1) * 0.68;
  const impactBlend = Math.max(impactFromStagger, impactFromScrape);

  out.brakeLightIntensity = input.braking
    ? 1.5 + speedBlend * 0.95
    : 0.52;
  out.dashIntensity = clamp(
    0.82 +
      boostBlend * 0.24 +
      driftBlend * 0.2 +
      shiftBlend * 0.1 +
      impactBlend * 0.16,
    0.72,
    1.45,
  );
  out.impactGlowIntensity = impactBlend * 0.32;
  out.driftGlowIntensity = driftBlend * 0.12;

  return out;
}
