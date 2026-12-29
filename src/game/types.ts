export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';
export type PlayMode = 'solo' | 'local' | 'online';

export type TouchControlMode = 'buttons' | 'swipe';
export type SpeedClass = '50cc' | '100cc' | '150cc';
export type ItemType = 'none' | 'turbo' | 'triple_boost' | 'star';
export type TrackBiome =
  | 'coastal_day'
  | 'starry_night'
  | 'volcanic_dusk'
  | 'alpine_snow'
  | 'tropical_dawn';
export type TrackRouteStyle = 'classic' | 'mountain' | 'spiral' | 'underground' | 'hybrid';
export type TerrainLandscapeStyle =
  | 'coastal-river-valley'
  | 'coastal-cliffs'
  | 'green-meadow'
  | 'starry-highlands'
  | 'crater-ridges'
  | 'misty-highlands'
  | 'volcanic-caldera'
  | 'alpine-snowfields'
  | 'tropical-jungle';
export type KartBodyStyle = 'formula' | 'sport' | 'buggy';
export type WeatherCondition = 'sunny' | 'rain' | 'fog';
export type WeatherMode = WeatherCondition | 'dynamic';
export type ChaosLevel = 'calm' | 'lively' | 'extreme';
export type TrackLengthPreset = 'short' | 'medium' | 'long' | 'epic';
export type CameraMode = 'chase' | 'first_person';
export type KartSurfaceType = 'track' | 'grass' | 'sand' | 'water';

export interface AccessibilitySettings {
  smartSteering: boolean;      // Volante Inteligente (MK8 style edge/turn assist)
  autoAccelerate: boolean;     // Auto-Aceleración (no need to hold gas)
  trackGuides: boolean;        // Flechas guía luminosas en pista
  reducedCameraMotion: boolean;// Cámara estable (menos inclinación y sacudida)
  touchMode: TouchControlMode; // Botones grandes vs. Deslizar con 1 dedo
  speedClass: SpeedClass;      // 50cc (Fácil), 100cc (Medio), 150cc (Rápido)
  cameraMode: CameraMode;      // 'chase' (3ra persona) o 'first_person' (cabina)
}

export interface KartPreset {
  id: string;
  name: string;
  driverName: string;
  bodyColor: string;
  accentColor: string;
  helmetColor: string;
  number: string;
  bodyStyle: KartBodyStyle;
}

export interface TrackControlPoint {
  pos: [number, number, number];
  bankDeg: number;
}

export interface CustomTrackBlueprint {
  id: string;
  name: string;
  biome: TrackBiome;
  weather?: WeatherMode;
  chaosLevel?: ChaosLevel;
  lengthPreset?: TrackLengthPreset;
  landscapeStyle?: TerrainLandscapeStyle;
  routeStyle?: TrackRouteStyle;
  tunnelFractions?: number[];
  jumpFractions?: number[];
  authorName?: string;
  shareCode?: string;
  points: TrackControlPoint[];
  rampFractions: number[];
  boostFractions: number[];
}

export interface TrackPointSample {
  s: number;
  t: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  ry: number;
  rz: number;
  ux: number;
  uy: number;
  uz: number;
  bankRad: number;
  curvature: number;
}

export interface BoostPadDef {
  id: string;
  s: number;
  lateral: number;
  width: number;
  length: number;
}

export interface RampDef {
  id: string;
  s: number;
  lateral: number;
  width: number;
  length: number;
  height: number;
}

export interface ItemBoxDef {
  id: string;
  s: number;
  lateral: number;
}

export interface HazardDef {
  id: string;
  s: number;
  lateral: number;
  radius: number;
}

export interface TunnelSectionDef {
  id: string;
  startS: number;
  endS: number;
  halfWidth: number;
  height: number;
  mountainRadius: number;
}

export interface JumpGateDef {
  id: string;
  s: number;
  gapStartS: number;
  gapEndS: number;
  lateral: number;
  width: number;
}

export interface TrackDef {
  id: string;
  name: string;
  subtitle: string;
  biome: TrackBiome;
  landscapeStyle?: TerrainLandscapeStyle;
  routeStyle?: TrackRouteStyle;
  tunnels?: TunnelSectionDef[];
  jumpGates?: JumpGateDef[];
  defaultWeather: WeatherMode;
  chaosLevel: ChaosLevel;
  isCustom?: boolean;
  authorName?: string;
  shareCode?: string;
  totalLaps: number;
  halfWidth: number;
  totalLength: number;
  samples: TrackPointSample[];
  boostPads: BoostPadDef[];
  ramps: RampDef[];
  itemBoxes: ItemBoxDef[];
  hazards: HazardDef[];
  skyColor: string;
  fogColor: string;
  accentHex: string;
}

export interface InputState {
  steer: number;          // -1 (left) to +1 (right)
  throttle: boolean;
  brake: boolean;
  drift: boolean;
  useItemPressed: boolean; // edge trigger
  jumpPressed: boolean;    // edge trigger
  recoverPressed?: boolean; // one-shot recovery request
}

export interface KartSimState {
  id: string;
  name: string;
  isPlayer: boolean;
  playerSlot: number | null; // 0 = P1/primary, 1..3 = local P2 or online players, null = AI
  presetIndex: number;
  s: number;             // distance along track [0, totalLength)
  lastSafeS: number;
  lastSafeLateral: number;
  recoveryPenaltyTimer: number;
  lateral: number;       // [-halfWidth, halfWidth]
  heading: number;       // radians relative to track tangent (+ = right)
  speed: number;         // m/s
  jumpY: number;         // vertical height above track surface (ramps & hops)
  jumpVy: number;        // vertical velocity
  airborne: boolean;
  airTrickDone: boolean;
  lap: number;           // 1-based current lap
  maxProgress: number;   // monotonic progress for lap anti-cheat
  finished: boolean;
  finishTime: number;
  lapStartTime: number;
  bestLapTime: number | null;
  rank: number;          // 1..4
  boostTimer: number;
  starTimer: number;
  driftDir: number;      // -1, 0, 1
  driftCharge: number;   // 0..2
  visualTilt: number;    // lean/roll visual
  visualPitch: number;   // nose-up pitch on jumps
  visualSteer: number;   // front wheel angle
  wheelSpin: number;
  hitSpinTimer: number;  // progressive spin-out animation timer on trap/star hit
  hitSlowTimer: number;  // progressive deceleration timer after collision
  hitSpinDir: number;    // +1 or -1 spin direction
  wallScrapeTimer: number;
  impactStaggerTimer: number; // decaying stagger timer for camera/cockpit impact shake
  impactIntensity: number;    // 0..1 normalized collision energy
  gear: number;          // 1..5 current automatic transmission gear
  gearShiftTimer: number;// animation timer for gear shift lever + arm reach
  gearShiftDir: number;  // +1 upshift, -1 downshift
  impactSide: number;    // -1 left side impact, +1 right side impact, 0 neutral
  smartAssistActive: boolean;
  item: ItemType;
  itemCharges: number;
  aiLaneTarget: number;
  aiLaneTimer: number;
  aiSkill: number;
  // World coordinates updated every frame for rendering & minimap
  worldX: number;
  worldY: number;
  worldZ: number;
  boostCount: number;
  surfaceType: KartSurfaceType;
  waterDepth: number;
  surfaceGroundY: number;
}

export interface ItemBoxRuntime {
  id: string;
  s: number;
  lateral: number;
  cooldown: number; // 0 = active, >0 = respawning
}

export interface RaceState {
  track: TrackDef;
  karts: KartSimState[];
  itemBoxes: ItemBoxRuntime[];
  countdown: number;     // 3 -> 0; <= 0 means GO!
  raceTime: number;
  finished: boolean;
  bannerText: string;
  bannerTimer: number;
  weatherMode: WeatherMode;
  weather: WeatherCondition;
  rainIntensity: number;
  fogIntensity: number;
  gripFactor: number;
}

export interface PlayerHudSummary {
  name: string;
  surfaceType: KartSurfaceType;
  canRecover: boolean;
  lap: number;
  rank: number;
  speedKmh: number;
  item: ItemType;
  itemCharges: number;
  smartAssistActive: boolean;
  isBoosting: boolean;
  isStarred: boolean;
  isAirborne: boolean;
  driftCharge: number;
  bestLapTime: number | null;
  finishTime: number | null;
  boostCount: number;
  finished: boolean;
}

export interface HudSnapshot {
  phase: GamePhase;
  playMode: PlayMode;
  countdown: number;
  raceTime: number;
  lap: number;
  totalLaps: number;
  rank: number;
  totalKarts: number;
  speedKmh: number;
  item: ItemType;
  itemCharges: number;
  smartAssistActive: boolean;
  isBoosting: boolean;
  isStarred: boolean;
  isAirborne: boolean;
  driftCharge: number;
  bestLapTime: number | null;
  finishTime: number | null;
  boostCount: number;
  bannerText: string;
  weatherMode: WeatherMode;
  weather: WeatherCondition;
  gripFactor: number;
  surfaceType: KartSurfaceType;
  canRecover: boolean;
  p2?: PlayerHudSummary;
  standings: Array<{
    id: string;
    name: string;
    rank: number;
    isPlayer: boolean;
    playerSlot: number | null;
    finishTime: number;
    color: string;
  }>;
  minimapKarts: Array<{
    id: string;
    x: number;
    z: number;
    isPlayer: boolean;
    playerSlot: number | null;
    color: string;
  }>;
}
