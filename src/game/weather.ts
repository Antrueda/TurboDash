import type { ChaosLevel, WeatherCondition, WeatherMode } from './types.ts';

export interface WeatherOptionMeta {
  id: WeatherMode;
  label: string;
  shortDesc: string;
}

export const WEATHER_MODE_OPTIONS: WeatherOptionMeta[] = [
  { id: 'dynamic', label: 'Dinámico', shortDesc: 'Cambia en carrera' },
  { id: 'sunny', label: 'Soleado', shortDesc: 'Agarre 100%' },
  { id: 'rain', label: 'Lluvia', shortDesc: 'Pista húmeda' },
  { id: 'fog', label: 'Niebla', shortDesc: 'Visibilidad baja' },
];

export interface ChaosOptionMeta {
  id: ChaosLevel;
  label: string;
  shortDesc: string;
}

export const CHAOS_LEVEL_OPTIONS: ChaosOptionMeta[] = [
  { id: 'calm', label: 'Tranquilo', shortDesc: 'Pista limpia' },
  { id: 'lively', label: 'Vivo', shortDesc: 'Clima ágil + obstáculos' },
  { id: 'extreme', label: 'Caos Total', shortDesc: 'Tormenta + rebotes' },
];

export function getChaosLabel(level: ChaosLevel): string {
  if (level === 'extreme') return 'Caos Total';
  if (level === 'lively') return 'Vivo';
  return 'Tranquilo';
}

export interface ResolvedWeather {
  condition: WeatherCondition;
  rainIntensity: number;
  fogIntensity: number;
}

export interface WeatherPhysicsParams {
  gripFactor: number;
  accelMult: number;
  brakeMult: number;
  driftChargeMult: number;
  lateralSlip: number;
}

const DYNAMIC_SEQUENCES: Record<string, WeatherCondition[]> = {
  'pista-naranja': ['sunny', 'rain', 'fog'],
  'rampa-estelar': ['fog', 'sunny', 'rain'],
};

function hashTrackSequence(trackId: string): WeatherCondition[] {
  if (DYNAMIC_SEQUENCES[trackId]) return DYNAMIC_SEQUENCES[trackId];
  let sum = 0;
  for (let i = 0; i < trackId.length; i++) {
    sum += trackId.charCodeAt(i);
  }
  const base: WeatherCondition[] = ['sunny', 'rain', 'fog'];
  const shift = sum % base.length;
  return [base[shift], base[(shift + 1) % 3], base[(shift + 2) % 3]];
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(v: number): number {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

function targetIntensities(cond: WeatherCondition): { rain: number; fog: number } {
  if (cond === 'rain') return { rain: 1, fog: 0.28 };
  if (cond === 'fog') return { rain: 0, fog: 1 };
  return { rain: 0, fog: 0 };
}

export function resolveWeatherAtTime(
  mode: WeatherMode,
  trackId: string,
  raceTime: number,
  chaosLevel: ChaosLevel = 'calm',
): ResolvedWeather {
  if (mode === 'sunny') {
    return { condition: 'sunny', rainIntensity: 0, fogIntensity: 0 };
  }
  if (mode === 'rain') {
    return { condition: 'rain', rainIntensity: 1, fogIntensity: 0.28 };
  }
  if (mode === 'fog') {
    return { condition: 'fog', rainIntensity: 0, fogIntensity: 1 };
  }

  const seq = hashTrackSequence(trackId);
  const phaseDuration = chaosLevel === 'extreme' ? 9 : chaosLevel === 'lively' ? 13 : 18;
  const blendWindow = chaosLevel === 'extreme' ? 2.4 : 3.5;
  const safeTime = Math.max(0, raceTime);
  const totalPhaseIdx = Math.floor(safeTime / phaseDuration);
  const phaseTime = safeTime - totalPhaseIdx * phaseDuration;

  const currCond = seq[totalPhaseIdx % seq.length];
  const prevCond = seq[(totalPhaseIdx + seq.length - 1) % seq.length];

  const currTarget = targetIntensities(currCond);
  if (totalPhaseIdx === 0 || phaseTime >= blendWindow) {
    return {
      condition: currCond,
      rainIntensity: currTarget.rain,
      fogIntensity: currTarget.fog,
    };
  }

  const prevTarget = targetIntensities(prevCond);
  const alpha = smoothstep(phaseTime / blendWindow);
  return {
    condition: currCond,
    rainIntensity: prevTarget.rain + (currTarget.rain - prevTarget.rain) * alpha,
    fogIntensity: prevTarget.fog + (currTarget.fog - prevTarget.fog) * alpha,
  };
}

export function getWeatherPhysics(
  rainIntensity: number,
  fogIntensity: number,
): WeatherPhysicsParams {
  const r = clamp01(rainIntensity);
  const f = clamp01(fogIntensity);
  // Rain cuts tire grip to 0.72; pure fog cuts grip modestly to 0.88
  const fogOnlyPenalty = Math.max(0, f - r * 0.28) * 0.12;
  const gripFactor = clamp01(1 - r * 0.28 - fogOnlyPenalty);

  return {
    gripFactor,
    accelMult: 0.78 + 0.22 * gripFactor,
    brakeMult: 0.52 + 0.48 * gripFactor,
    driftChargeMult: 1 + (1 - gripFactor) * 0.9,
    lateralSlip: (1 - gripFactor) * 1.15,
  };
}

export function getWeatherLabel(condition: WeatherCondition): string {
  switch (condition) {
    case 'rain':
      return 'Lluvia';
    case 'fog':
      return 'Niebla';
    case 'sunny':
      return 'Soleado';
  }
}

export function getWeatherBannerText(condition: WeatherCondition): string {
  switch (condition) {
    case 'rain':
      return '¡Lluvia en pista! · Asfalto resbaladizo';
    case 'fog':
      return '¡Banco de niebla! · Baja visibilidad';
    case 'sunny':
      return '¡Cielo despejado! · Máximo agarre';
  }
}
