import type { KartSurfaceType } from './types';

export interface WheelSuspensionInput {
  wheelIndex: number;
  wheelSpin: number;
  speed: number;
  surfaceType: KartSurfaceType;
  airborne: boolean;
  jumpVy: number;
  impactIntensity: number;
  impactStaggerTimer: number;
}

export interface WheelSuspensionPose {
  offsetY: number;
  camber: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function createWheelSuspensionPose(): WheelSuspensionPose {
  return { offsetY: 0, camber: 0 };
}

/**
 * Lightweight visual-only suspension response. Each wheel receives a distinct
 * phase so the kart reacts progressively to surface texture instead of moving
 * as one rigid block. The simulation's collision and jump physics remain the
 * source of truth for gameplay.
 */
export function computeWheelSuspensionPose(
  input: WheelSuspensionInput,
  out: WheelSuspensionPose = createWheelSuspensionPose(),
): WheelSuspensionPose {
  const speedBlend = clamp(Math.abs(input.speed) / 38, 0, 1);
  const surfaceAmplitude =
    input.surfaceType === 'grass' ? 0.082 :
    input.surfaceType === 'sand' ? 0.06 :
    input.surfaceType === 'water' ? 0.032 :
    0.022;
  const phase = input.wheelSpin * 0.34 + input.wheelIndex * Math.PI * 0.5;

  const roadTravel =
    Math.sin(phase) * surfaceAmplitude * speedBlend +
    Math.sin(phase * 1.73 + 0.8) * surfaceAmplitude * 0.28 * speedBlend;
  const impactEnvelope =
    clamp(input.impactIntensity, 0, 1) * clamp(input.impactStaggerTimer / 0.55, 0, 1);
  const impactTravel =
    Math.sin(input.wheelSpin * 0.72 + input.wheelIndex * Math.PI * 0.5) *
    impactEnvelope *
    0.052;
  const airExtension = input.airborne ? -0.045 : 0;
  const descentCompression = input.airborne
    ? clamp((-input.jumpVy - 1) / 14, 0, 1) * 0.048
    : 0;

  const sideSign = input.wheelIndex % 2 === 0 ? -1 : 1;
  const offsetY = clamp(
    roadTravel + impactTravel + airExtension + descentCompression,
    -0.11,
    0.09,
  );
  const camber = clamp(
    Math.sin(phase + 1.1) * surfaceAmplitude * speedBlend * 0.48 +
      sideSign * impactEnvelope * 0.032,
    -0.055,
    0.055,
  );

  out.offsetY = offsetY;
  out.camber = camber;
  return out;
}
