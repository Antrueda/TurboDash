import { GEAR_SHIFT_DURATION } from './driverArmSystem.ts';
import { KART_PRESETS, sampleTrackAtS } from './tracks.ts';
import type {
  AccessibilitySettings,
  InputState,
  ItemType,
  KartPreset,
  KartSurfaceType,
  KartSimState,
  RaceState,
  SpeedClass,
  TrackDef,
  WeatherCondition,
  WeatherMode,
} from './types.ts';
import {
  getWeatherBannerText,
  getWeatherPhysics,
  resolveWeatherAtTime,
} from './weather.ts';
import {
  COASTAL_WATER_LEVEL,
  getCoastalSeaFade,
  getCoastalShorelineX,
  getRiverChannelTerrainHeight,
  getRiverSurfaceProfileAt,
  RIVER_WATER_LEVEL,
} from './riverGeometry';
import { sampleTrackAwareTerrainHeight } from './terrain';

export interface SpeedParams {
  maxSpeed: number;
  accel: number;
  boostBonus: number;
  aiBaseSpeed: number;
}

export const TRACK_RAIL_CLEARANCE = 0.98;
export const TERRAIN_DRIVE_LIMIT = 285;

export interface KartSurfaceSample {
  type: KartSurfaceType;
  depth: number;
  groundY: number;
}

/** Surface-dependent speed, acceleration, grip and rolling resistance. */
export function getKartSurfaceResponse(surface: KartSurfaceType, waterDepth = 0) {
  switch (surface) {
    case 'grass':
      return {
        topSpeedMultiplier: 0.74,
        accelerationMultiplier: 0.72,
        handlingMultiplier: 0.82,
        slipMultiplier: 1.22,
        coastDrag: 0.55,
      };
    case 'sand':
      return {
        topSpeedMultiplier: 0.6,
        accelerationMultiplier: 0.58,
        handlingMultiplier: 0.7,
        slipMultiplier: 1.48,
        coastDrag: 1.15,
      };
    case 'water': {
      const depth = Math.max(0, Math.min(2.6, waterDepth));
      return {
        topSpeedMultiplier: Math.max(0.38, 0.67 - depth * 0.12),
        accelerationMultiplier: Math.max(0.42, 0.62 - depth * 0.08),
        handlingMultiplier: 0.68,
        slipMultiplier: 1.7,
        coastDrag: 1.8 + depth * 0.8,
      };
    }
    default:
      return {
        topSpeedMultiplier: 1,
        accelerationMultiplier: 1,
        handlingMultiplier: 1,
        slipMultiplier: 1,
        coastDrag: 0,
      };
  }
}

/**
 * Samples the physical surface outside the guardrail. The track stays the
 * preferred driving surface; off-road height follows the same procedural
 * terrain and river channel as the rendered scenery.
 */
export function sampleKartSurface(
  track: TrackDef,
  worldX: number,
  worldZ: number,
  lateral: number,
  safeHalfWidth = track.halfWidth - 1.15,
): KartSurfaceSample {
  if (Math.abs(lateral) <= safeHalfWidth) {
    return { type: 'track', depth: 0, groundY: 0 };
  }

  const isNight = track.biome === 'starry_night';
  const landscapeStyle = track.landscapeStyle ?? (isNight ? 'misty-highlands' : 'green-meadow');
  const hasRiver = landscapeStyle === 'coastal-river-valley';
  const river = hasRiver ? getRiverSurfaceProfileAt(worldX, worldZ) : null;
  const isCoastal = !isNight && track.biome === 'coastal_day';
  const inSea =
    isCoastal &&
    getCoastalSeaFade(worldX, worldZ) >= 0.999 &&
    worldX <= 350 &&
    Math.abs(worldZ) <= 290;
  const inRiver = !!river && river.distance <= river.waterHalfWidth + 1.4;
  const onRiverBank = !!river && river.distance <= river.bankHalfWidth + 3.5;
  const shorelineDistance = worldX - getCoastalShorelineX(worldZ);
  const onBeach = isCoastal &&
    (landscapeStyle === 'coastal-river-valley' || landscapeStyle === 'coastal-cliffs') &&
    shorelineDistance >= -38 && shorelineDistance < 0;

  let type: KartSurfaceType = 'grass';
  let depth = 0;
  if (inRiver || inSea) {
    type = 'water';
    depth = inRiver ? river!.depth : 2.4;
  } else if (onRiverBank || onBeach) {
    type = 'sand';
  }

  const terrainOptions = {
    isNight,
    landscapeStyle,
    trackSamples: track.samples,
    trackHalfWidth: track.halfWidth,
  };
  let groundY = sampleTrackAwareTerrainHeight(worldX, worldZ, terrainOptions);
  if (river) {
    groundY = getRiverChannelTerrainHeight(groundY, worldX, river.distance, isNight, worldZ);
  }

  if (type === 'water') {
    // Kart wheels and lower chassis dip into the water, but the vehicle keeps
    // enough buoyancy to remain visible and controllable while crossing.
    const waterLevel = inRiver ? RIVER_WATER_LEVEL : COASTAL_WATER_LEVEL;
    groundY = waterLevel - Math.min(0.72, 0.18 + depth * 0.2);
  }

  // Avoid an accidental unbounded escape in the simulation's track-relative
  // coordinate frame; the edge is still terrain, not an invisible hard wall.
  if (Math.abs(worldX) > TERRAIN_DRIVE_LIMIT || Math.abs(worldZ) > TERRAIN_DRIVE_LIMIT) {
    type = 'grass';
    depth = 0;
    groundY = sampleTrackAwareTerrainHeight(worldX, worldZ, terrainOptions);
  }

  return { type, depth, groundY };
}

export function canKartCrossTrackRail(
  previousLateral: number,
  nextLateral: number,
  safeHalfWidth: number,
  jumpY: number,
): boolean {
  const crossedRight = previousLateral <= safeHalfWidth && nextLateral > safeHalfWidth;
  const crossedLeft = previousLateral >= -safeHalfWidth && nextLateral < -safeHalfWidth;
  return (crossedRight || crossedLeft) && jumpY >= TRACK_RAIL_CLEARANCE;
}

/**
 * Keeps steering responsive at low speed while reducing twitchiness at racing
 * speed. Smoothstep avoids a sudden handling change around the threshold.
 */
export function getSpeedSteeringMultiplier(speed: number): number {
  const t = Math.max(0, Math.min(1, (Math.abs(speed) - 12) / 32));
  const eased = t * t * (3 - 2 * t);
  return 1 - eased * 0.2;
}

export function getSpeedParams(speedClass: SpeedClass): SpeedParams {
  switch (speedClass) {
    case '50cc':
      return { maxSpeed: 33, accel: 27, boostBonus: 14, aiBaseSpeed: 30.5 };
    case '100cc':
      return { maxSpeed: 41, accel: 33, boostBonus: 16, aiBaseSpeed: 38.5 };
    case '150cc':
      return { maxSpeed: 49, accel: 39, boostBonus: 18, aiBaseSpeed: 46.5 };
  }
}

export interface HumanSlotDef {
  slot: number;
  presetIndex: number;
  name?: string;
}

export interface PlayerSlotInput {
  input: InputState;
  smartSteering?: boolean;
  autoAccelerate?: boolean;
}

export function createInitialRaceState(
  track: TrackDef,
  playerPresetOrSlots: number | HumanSlotDef[],
  presets: KartPreset[] = KART_PRESETS,
  weatherModeOverride?: WeatherMode,
): RaceState {
  const weatherMode: WeatherMode = weatherModeOverride ?? track.defaultWeather ?? 'dynamic';
  const initialWeather = resolveWeatherAtTime(weatherMode, track.id, 0, track.chaosLevel);
  const initialWeatherPhys = getWeatherPhysics(
    initialWeather.rainIntensity,
    initialWeather.fogIntensity,
  );
  const totalKarts = 4;
  const humanSlots: HumanSlotDef[] = Array.isArray(playerPresetOrSlots)
    ? playerPresetOrSlots.slice(0, totalKarts)
    : [{ slot: 0, presetIndex: playerPresetOrSlots }];

  const usedPresets = new Set<number>(humanSlots.map((h) => h.presetIndex));
  const aiPresets: number[] = [];
  for (let i = 0; i < presets.length; i++) {
    if (!usedPresets.has(i)) aiPresets.push(i);
  }

  const slotsOrder: Array<{ presetIdx: number; playerSlot: number | null; customName?: string }> = [];
  const aiNeeded = Math.max(0, totalKarts - humanSlots.length);
  for (let a = 0; a < aiNeeded; a++) {
    slotsOrder.push({
      presetIdx: aiPresets[a] ?? (a % presets.length),
      playerSlot: null,
    });
  }
  humanSlots.forEach((h) => {
    slotsOrder.push({
      presetIdx: h.presetIndex,
      playerSlot: h.slot,
      customName: h.name,
    });
  });

  const karts: KartSimState[] = [];
  for (let gridIdx = 0; gridIdx < slotsOrder.length; gridIdx++) {
    const entry = slotsOrder[gridIdx];
    const presetIdx = entry.presetIdx;
    const preset = presets[presetIdx] ?? presets[0];
    const isPlayer = entry.playerSlot !== null;
    const startS = 16 - gridIdx * 4.2;
    const startLat = gridIdx % 2 === 0 ? -2.3 : 2.3;
    const sample = sampleTrackAtS(track, startS);
    const displayName = entry.customName
      ? entry.customName
      : isPlayer
      ? humanSlots.length > 1
        ? `J${(entry.playerSlot ?? 0) + 1} · ${preset.driverName}`
        : `${preset.driverName} (Tú)`
      : preset.driverName;

    karts.push({
      id: isPlayer ? `player-${entry.playerSlot}` : `ai-${gridIdx}`,
      name: displayName,
      isPlayer,
      playerSlot: entry.playerSlot,
      presetIndex: presetIdx,
      s: startS,
      lastSafeS: startS,
      lastSafeLateral: startLat,
      recoveryPenaltyTimer: 0,
      lateral: startLat,
      heading: 0,
      speed: 0,
      jumpY: 0,
      jumpVy: 0,
      airborne: false,
      airTrickDone: false,
      lap: 1,
      maxProgress: startS / track.totalLength,
      finished: false,
      finishTime: 0,
      lapStartTime: 0,
      bestLapTime: null,
      rank: gridIdx + 1,
      boostTimer: 0,
      starTimer: 0,
      driftDir: 0,
      driftCharge: 0,
      visualTilt: 0,
      visualPitch: 0,
      visualSteer: 0,
      wheelSpin: 0,
      smartAssistActive: false,
      item: 'none',
      itemCharges: 0,
      aiLaneTarget: startLat,
      aiLaneTimer: 1 + gridIdx * 0.7,
      aiSkill: 0.96 + gridIdx * 0.03,
      worldX: sample.x + sample.rx * startLat,
      worldY: sample.y + sample.ry * startLat,
      worldZ: sample.z + sample.rz * startLat,
      boostCount: 0,
      hitSpinTimer: 0,
      hitSlowTimer: 0,
      hitSpinDir: 1,
      wallScrapeTimer: 0,
      impactStaggerTimer: 0,
      impactIntensity: 0,
      gear: 1,
      gearShiftTimer: 0,
      gearShiftDir: 1,
      impactSide: 0,
      surfaceType: 'track',
      waterDepth: 0,
      surfaceGroundY: sample.y + sample.ry * startLat,
    });
  }

  return {
    track,
    karts,
    itemBoxes: track.itemBoxes.map((b) => ({
      id: b.id,
      s: b.s,
      lateral: b.lateral,
      cooldown: 0,
    })),
    countdown: 3.0,
    raceTime: 0,
    finished: false,
    bannerText: '',
    bannerTimer: 0,
    weatherMode,
    weather: initialWeather.condition,
    rainIntensity: initialWeather.rainIntensity,
    fogIntensity: initialWeather.fogIntensity,
    gripFactor: initialWeatherPhys.gripFactor,
  };
}

function wrapDeltaS(a: number, b: number, len: number): number {
  let d = a - b;
  if (d > len * 0.5) d -= len;
  if (d < -len * 0.5) d += len;
  return d;
}

/**
 * Restores a kart a short distance behind its latest safe on-track checkpoint.
 * The low restart speed plus a temporary acceleration cap makes recovery a
 * tactical penalty rather than a free shortcut.
 */
export function restoreKartAtLastSafePoint(
  kart: KartSimState,
  track: TrackDef,
  safeHalfWidth = track.halfWidth - 1.15,
  penaltySeconds = 3.2,
): void {
  const recoveryS =
    ((kart.lastSafeS - 3.5) % track.totalLength + track.totalLength) % track.totalLength;
  const recoveryLateral = Math.max(
    -safeHalfWidth * 0.42,
    Math.min(safeHalfWidth * 0.42, kart.lastSafeLateral),
  );
  const sample = sampleTrackAtS(track, recoveryS);

  kart.s = recoveryS;
  kart.lateral = recoveryLateral;
  kart.heading = 0;
  kart.speed = Math.min(6, Math.max(3.5, Math.abs(kart.speed) * 0.2));
  kart.jumpY = 0;
  kart.jumpVy = 0;
  kart.airborne = false;
  kart.airTrickDone = false;
  kart.surfaceType = 'track';
  kart.waterDepth = 0;
  kart.surfaceGroundY = sample.y + sample.ry * recoveryLateral;
  kart.worldX = sample.x + sample.rx * recoveryLateral;
  kart.worldY = kart.surfaceGroundY;
  kart.worldZ = sample.z + sample.rz * recoveryLateral;
  kart.driftDir = 0;
  kart.driftCharge = 0;
  kart.boostTimer = 0;
  kart.hitSpinTimer = 0;
  kart.hitSlowTimer = 0;
  kart.wallScrapeTimer = 0;
  kart.impactStaggerTimer = 0;
  kart.impactIntensity = 0;
  kart.impactSide = 0;
  kart.recoveryPenaltyTimer = Math.max(kart.recoveryPenaltyTimer, penaltySeconds);
}

function rollRandomItem(rank: number): { item: ItemType; charges: number } {
  const r = Math.random();
  if (rank >= 3) {
    if (r < 0.4) return { item: 'star', charges: 1 };
    if (r < 0.75) return { item: 'triple_boost', charges: 3 };
    return { item: 'turbo', charges: 1 };
  }
  if (r < 0.2) return { item: 'star', charges: 1 };
  if (r < 0.55) return { item: 'triple_boost', charges: 3 };
  return { item: 'turbo', charges: 1 };
}

export function triggerKartItem(kart: KartSimState): { activated: ItemType | null } {
  if (kart.item === 'none' || kart.itemCharges <= 0) {
    return { activated: null };
  }
  const used = kart.item;
  if (used === 'turbo') {
    kart.boostTimer = Math.max(kart.boostTimer, 2.2);
    kart.boostCount += 1;
    kart.itemCharges -= 1;
    kart.gearShiftDir = 1;
    kart.gearShiftTimer = GEAR_SHIFT_DURATION;
  } else if (used === 'triple_boost') {
    kart.boostTimer = Math.max(kart.boostTimer, 1.35);
    kart.boostCount += 1;
    kart.itemCharges -= 1;
    kart.gearShiftDir = 1;
    kart.gearShiftTimer = GEAR_SHIFT_DURATION;
  } else if (used === 'star') {
    kart.starTimer = Math.max(kart.starTimer, 5.0);
    kart.boostTimer = Math.max(kart.boostTimer, 5.0);
    kart.boostCount += 1;
    kart.itemCharges -= 1;
    kart.gearShiftDir = 1;
    kart.gearShiftTimer = GEAR_SHIFT_DURATION;
  }
  if (kart.itemCharges <= 0) {
    kart.item = 'none';
    kart.itemCharges = 0;
  }
  return { activated: used };
}

/**
 * Speed-weighted chassis roll for balanced arcade handling. Steering leans the
 * body into cornering load while drift charge adds a restrained rear-weight
 * transfer. The body stays calm at low speed and while airborne.
 */
export function getKartVisualTiltTarget(
  steerInput: number,
  speed: number,
  driftDir: number,
  driftCharge: number,
  airborne = false,
): number {
  if (airborne) return 0;
  const speedBlend = Math.max(0, Math.min(1, Math.abs(speed) / 38));
  const steer = Math.max(-1, Math.min(1, steerInput));
  const driftBlend = Math.max(0, Math.min(1, driftCharge / 2));
  const steeringLean = -steer * 0.13 * speedBlend;
  const driftLean = -Math.sign(driftDir) * (0.045 + driftBlend * 0.055) * speedBlend;
  const tilt = Math.max(-0.2, Math.min(0.2, steeringLean + driftLean));
  // Normalize negative zero so deterministic pose tests and downstream UI
  // receive one canonical neutral value.
  return tilt === 0 ? 0 : tilt;
}

export interface StepEvents {
  playerBoosted: boolean;
  playerJumped: boolean;
  playerLanded: boolean;
  playerLandingImpact: number;
  playerHitHazard: boolean;
  playerHitWall: number;
  playerRecovered: boolean;
  playerMissedJump: boolean;
  playerSurfaceChanged: KartSurfaceType | null;
  playerPickedItem: ItemType | null;
  playerUsedItem: ItemType | null;
  playerLapCompleted: number | null;
  playerFinished: boolean;
  countdownTick: number | null;
  weatherChanged: WeatherCondition | null;
}

function isSingleInput(
  val: InputState | Record<number, PlayerSlotInput>,
): val is InputState {
  return 'steer' in val && 'throttle' in val;
}

export function stepRaceSimulation(
  state: RaceState,
  playerInputOrMap: InputState | Record<number, PlayerSlotInput>,
  settings: AccessibilitySettings,
  dtRaw: number,
  ambientDemo = false,
): StepEvents {
  const dt = Math.min(Math.max(dtRaw, 0), 0.05);
  const events: StepEvents = {
    playerBoosted: false,
    playerJumped: false,
    playerLanded: false,
    playerLandingImpact: 0,
    playerHitHazard: false,
    playerHitWall: 0,
    playerRecovered: false,
    playerMissedJump: false,
    playerSurfaceChanged: null,
    playerPickedItem: null,
    playerUsedItem: null,
    playerLapCompleted: null,
    playerFinished: false,
    countdownTick: null,
    weatherChanged: null,
  };

  if (dt <= 0) return events;

  const inputMap: Record<number, PlayerSlotInput> = isSingleInput(playerInputOrMap)
    ? { 0: { input: playerInputOrMap } }
    : playerInputOrMap;

  const track = state.track;
  const speedParams = getSpeedParams(settings.speedClass);
  const safeHalfWidth = track.halfWidth - 1.15;

  if (state.bannerTimer > 0) {
    state.bannerTimer = Math.max(0, state.bannerTimer - dt);
    if (state.bannerTimer === 0) state.bannerText = '';
  }

  if (!ambientDemo && state.countdown > 0) {
    const countdownDt = Math.min(Math.max(dtRaw, 0), 0.25);
    const prevInt = Math.ceil(state.countdown);
    state.countdown = Math.max(0, state.countdown - countdownDt);
    const nextInt = Math.ceil(state.countdown);
    if (nextInt !== prevInt) {
      events.countdownTick = nextInt;
      if (nextInt === 0) {
        state.bannerText = '¡YA!';
        state.bannerTimer = 1.1;
      }
    }
    for (const kart of state.karts) {
      const sample = sampleTrackAtS(track, kart.s);
      kart.worldX = sample.x + sample.rx * kart.lateral;
      kart.worldY = sample.y + sample.ry * kart.lateral;
      kart.worldZ = sample.z + sample.rz * kart.lateral;
    }
    return events;
  }

  if (!ambientDemo) {
    state.raceTime += dt;
  }

  const resolvedWeather = resolveWeatherAtTime(
    state.weatherMode,
    track.id,
    ambientDemo ? 0 : state.raceTime,
    track.chaosLevel,
  );
  if (!ambientDemo && resolvedWeather.condition !== state.weather && state.raceTime > 1.0) {
    events.weatherChanged = resolvedWeather.condition;
    if (state.bannerTimer <= 0) {
      state.bannerText = getWeatherBannerText(resolvedWeather.condition);
      state.bannerTimer = 2.4;
    }
  }
  state.weather = resolvedWeather.condition;
  state.rainIntensity = resolvedWeather.rainIntensity;
  state.fogIntensity = resolvedWeather.fogIntensity;
  const weatherPhys = getWeatherPhysics(state.rainIntensity, state.fogIntensity);
  state.gripFactor = weatherPhys.gripFactor;

  for (const box of state.itemBoxes) {
    if (box.cooldown > 0) {
      box.cooldown = Math.max(0, box.cooldown - dt);
    }
  }

  const primaryPlayer =
    state.karts.find((k) => k.playerSlot === 0) ?? state.karts.find((k) => k.isPlayer);

  if (!ambientDemo) {
    for (const kart of state.karts) {
      if (kart.playerSlot === null || kart.finished) continue;
      const slotEntry = inputMap[kart.playerSlot];
      if (slotEntry?.input.useItemPressed) {
        const { activated } = triggerKartItem(kart);
        if (activated && kart === primaryPlayer) {
          events.playerUsedItem = activated;
          events.playerBoosted = true;
        }
      }
    }
  }

  for (const kart of state.karts) {
    const sample = sampleTrackAtS(track, kart.s);
    const surfaceResponse = getKartSurfaceResponse(kart.surfaceType, kart.waterDepth);
    const previousSurfaceType = kart.surfaceType;

    let steerInput = 0;
    let throttleOn = false;
    let brakeOn = false;
    let driftHeld = false;
    let jumpTrigger = false;

    const slotEntry = kart.playerSlot !== null ? inputMap[kart.playerSlot] : undefined;
    const useAiDriver = ambientDemo || !kart.isPlayer || kart.finished || !slotEntry;
    const recoverTrigger = !useAiDriver && Boolean(slotEntry?.input.recoverPressed);
    if (slotEntry?.input.recoverPressed) slotEntry.input.recoverPressed = false;

    const outsideTrack =
      kart.surfaceType !== 'track' ||
      Math.abs(kart.lateral) > safeHalfWidth + 0.35;
    if (!ambientDemo && recoverTrigger && outsideTrack) {
      restoreKartAtLastSafePoint(kart, track, safeHalfWidth);
      if (kart === primaryPlayer) events.playerRecovered = true;
      state.bannerText = '¡REUBICADO! · ACELERACIÓN REDUCIDA';
      state.bannerTimer = 2.0;
    }
    const kartSmartSteering = slotEntry?.smartSteering ?? settings.smartSteering;
    const kartAutoAccel = slotEntry?.autoAccelerate ?? settings.autoAccelerate;

    if (!useAiDriver && slotEntry) {
      const pIn = slotEntry.input;
      steerInput = Math.max(-1, Math.min(1, pIn.steer));
      throttleOn = kartAutoAccel ? !pIn.brake : pIn.throttle;
      brakeOn = pIn.brake;
      driftHeld = pIn.drift;
      jumpTrigger = pIn.jumpPressed;
    } else {
      kart.aiLaneTimer -= dt;
      if (kart.aiLaneTimer <= 0) {
        kart.aiLaneTimer = 1.8 + Math.random() * 2.2;
        kart.aiLaneTarget = (Math.random() * 2 - 1) * (safeHalfWidth * 0.65);
      }
      const lookSample = sampleTrackAtS(track, (kart.s + 14) % track.totalLength);
      const lookKappa = (lookSample.curvature * 90) / Math.max(100, track.totalLength);
      const lateralError = kart.aiLaneTarget - kart.lateral;
      const desiredHeading = Math.max(-0.52, Math.min(0.52, lateralError * 0.16));
      const headingErr = desiredHeading - kart.heading;
      const curveFeedforward = lookKappa * kart.speed * 0.52;
      steerInput = Math.max(-1, Math.min(1, headingErr * 2.6 + curveFeedforward));
      throttleOn = true;

      if (!ambientDemo && kart.item !== 'none' && Math.random() < dt * 0.45) {
        triggerKartItem(kart);
      }
    }

    // Manual Jump / Hop & Mid-air Trick
    if (jumpTrigger) {
      if (!kart.airborne && kart.jumpY <= 0.05) {
        kart.jumpVy = 7.4;
        kart.airborne = true;
        kart.airTrickDone = false;
        if (kart.isPlayer && !ambientDemo) events.playerJumped = true;
      } else if (kart.airborne && kart.jumpY > 0.7 && !kart.airTrickDone) {
        kart.airTrickDone = true;
        kart.boostTimer = Math.max(kart.boostTimer, 1.0);
        kart.boostCount += 1;
        if (kart.isPlayer && !ambientDemo) events.playerBoosted = true;
      }
    }

    // Drift & Mini-Turbo mechanics (only while grounded)
    if (!useAiDriver && kart.surfaceType === 'track' && !kart.airborne && driftHeld && kart.speed > speedParams.maxSpeed * 0.45 && Math.abs(steerInput) > 0.15) {
      if (kart.driftDir === 0) {
        kart.driftDir = steerInput > 0 ? 1 : -1;
      }
      kart.driftCharge = Math.min(
        2.0,
        kart.driftCharge + dt * 1.15 * weatherPhys.driftChargeMult,
      );
    } else if (!kart.airborne) {
      if (kart.driftDir !== 0 && kart.driftCharge >= 0.75) {
        kart.boostTimer = Math.max(kart.boostTimer, kart.driftCharge >= 1.6 ? 1.4 : 0.85);
        kart.boostCount += 1;
        if (kart.isPlayer) events.playerBoosted = true;
      }
      kart.driftDir = 0;
      kart.driftCharge = 0;
    }

    if (kart.recoveryPenaltyTimer > 0) {
      kart.recoveryPenaltyTimer = Math.max(0, kart.recoveryPenaltyTimer - dt);
    }
    if (kart.boostTimer > 0) kart.boostTimer = Math.max(0, kart.boostTimer - dt);
    if (kart.starTimer > 0) kart.starTimer = Math.max(0, kart.starTimer - dt);
    if (kart.hitSpinTimer > 0) kart.hitSpinTimer = Math.max(0, kart.hitSpinTimer - dt);
    if (kart.hitSlowTimer > 0) kart.hitSlowTimer = Math.max(0, kart.hitSlowTimer - dt);
    if (kart.wallScrapeTimer > 0) kart.wallScrapeTimer = Math.max(0, kart.wallScrapeTimer - dt);
    if (kart.impactStaggerTimer > 0) {
      kart.impactStaggerTimer = Math.max(0, kart.impactStaggerTimer - dt);
      if (kart.impactStaggerTimer === 0) {
        kart.impactIntensity = 0;
      } else {
        kart.impactIntensity = Math.max(0, kart.impactIntensity * Math.exp(-2.4 * dt));
      }
    }
    if (kart.gearShiftTimer > 0) kart.gearShiftTimer = Math.max(0, kart.gearShiftTimer - dt);
    if (kart.hitSpinTimer <= 0 && kart.wallScrapeTimer <= 0 && kart.impactStaggerTimer <= 0) {
      kart.impactSide = 0;
    }

    let topSpeed = kart.isPlayer
      ? speedParams.maxSpeed
      : speedParams.aiBaseSpeed * kart.aiSkill;

    if (!kart.isPlayer && primaryPlayer && !ambientDemo) {
      const playerTotal = (primaryPlayer.lap - 1) * track.totalLength + primaryPlayer.s;
      const aiTotal = (kart.lap - 1) * track.totalLength + kart.s;
      const gap = playerTotal - aiTotal;
      if (gap > 24) topSpeed *= 1.11;
      else if (gap < -50) topSpeed *= 0.93;
    }

    if (ambientDemo) topSpeed = 28;
    if (kart.boostTimer > 0) topSpeed += speedParams.boostBonus;
    const recoveryScale = kart.recoveryPenaltyTimer > 0 ? 0.42 : 1;
    topSpeed *= surfaceResponse.topSpeedMultiplier *
      (kart.recoveryPenaltyTimer > 0 ? 0.78 : 1);
    const surfaceAcceleration =
      weatherPhys.accelMult * surfaceResponse.accelerationMultiplier * recoveryScale;

    if (kart.hitSlowTimer > 0 && kart.starTimer <= 0) {
      // Progressive deceleration curve instead of stopping the kart cold
      const hitFloor = Math.max(10, topSpeed * 0.45);
      if (kart.speed > hitFloor) {
        kart.speed = Math.max(hitFloor, kart.speed * Math.exp(-1.75 * dt));
      } else if (throttleOn) {
        kart.speed = Math.min(topSpeed, kart.speed + speedParams.accel * 0.4 * surfaceAcceleration * dt);
      }
    } else if (kart.boostTimer > 0) {
      if (kart.speed < topSpeed) {
        kart.speed = Math.min(
          topSpeed,
          kart.speed + speedParams.accel * 2.2 * surfaceResponse.accelerationMultiplier * recoveryScale * dt,
        );
      } else {
        // Preserve momentum when a kart enters sand or water during a boost;
        // surface drag bleeds excess speed gradually instead of hard-clamping.
        kart.speed = Math.max(
          topSpeed,
          kart.speed * Math.exp(-Math.max(0.35, surfaceResponse.coastDrag * 0.38) * dt),
        );
      }
    } else if (throttleOn) {
      if (kart.speed < topSpeed) {
        kart.speed = Math.min(
          topSpeed,
          kart.speed + speedParams.accel * surfaceAcceleration * dt,
        );
      } else {
        kart.speed = Math.max(topSpeed, kart.speed - speedParams.accel * 0.65 * dt);
      }
    } else if (brakeOn) {
      kart.speed = Math.max(
        -8,
        kart.speed - speedParams.accel * 1.6 * weatherPhys.brakeMult * dt,
      );
    } else {
      kart.speed *= Math.exp(-(1.8 * weatherPhys.brakeMult + surfaceResponse.coastDrag) * dt);
      if (Math.abs(kart.speed) < 0.05) kart.speed = 0;
    }

    // Automatic 5-speed gear state with hysteresis for crisp shift animations
    const speedRatio = Math.abs(kart.speed) / Math.max(1, speedParams.maxSpeed);
    const upThresholds = [0, 0.22, 0.44, 0.68, 0.9];
    let targetGear = kart.gear;
    if (kart.gear < 5 && speedRatio >= upThresholds[kart.gear]) {
      targetGear = kart.gear + 1;
    } else if (kart.gear > 1 && speedRatio < upThresholds[kart.gear - 1] - 0.06) {
      targetGear = kart.gear - 1;
    }
    if (targetGear !== kart.gear) {
      kart.gearShiftDir = targetGear > kart.gear ? 1 : -1;
      kart.gear = targetGear;
      if (!ambientDemo && kart.gearShiftTimer <= 0.08 && Math.abs(kart.speed) > 4) {
        kart.gearShiftTimer = GEAR_SHIFT_DURATION;
      }
    }

    const turnRate =
      (kart.driftDir !== 0 ? 2.45 : 1.95) *
      (0.82 + 0.18 * weatherPhys.gripFactor) *
      surfaceResponse.handlingMultiplier *
      getSpeedSteeringMultiplier(kart.speed);
    const speedFactor = Math.min(1, Math.abs(kart.speed) / 10);
    const effectiveTurn =
      kart.driftDir !== 0
        ? (kart.driftDir * 0.65 + steerInput * 0.55) * turnRate
        : steerInput * turnRate;

    kart.heading += effectiveTurn * speedFactor * dt;

    // True world-space straight-line inertia: as the track curves by kappa*ds,
    // an unsteered kart keeps going straight in world space and drifts outward!
    const kappa = (sample.curvature * 90) / Math.max(100, track.totalLength);
    const trackTurnAngle = Math.cos(kart.heading) * kart.speed * dt * kappa;
    kart.heading -= trackTurnAngle * 0.92;

    kart.smartAssistActive = false;
    if (!useAiDriver && kartSmartSteering && kart.surfaceType === 'track' && kart.jumpY < TRACK_RAIL_CLEARANCE) {
      const edgeRatio = Math.abs(kart.lateral) / safeHalfWidth;
      const nearEdge = edgeRatio > 0.8;
      const pushingOut =
        (kart.lateral > 0 && kart.heading > 0.03) ||
        (kart.lateral < 0 && kart.heading < -0.03);

      // Only assist right near the outer guard rail when actively drifting off-track
      if (nearEdge && pushingOut) {
        kart.smartAssistActive = true;
        const inwardTargetHeading = Math.max(-0.34, Math.min(0.34, -kart.lateral * 0.06));
        kart.heading += (inwardTargetHeading - kart.heading) * Math.min(1, 4.6 * dt);
      }
    }

    const maxHeading = kartSmartSteering && !useAiDriver ? 0.96 : 1.15;
    kart.heading = Math.max(-maxHeading, Math.min(maxHeading, kart.heading));

    const ds = Math.cos(kart.heading) * kart.speed * dt;
    // Wet / low-grip track induces outward lateral slide under cornering load
    const cornerLoad = !kart.airborne ? steerInput + kart.driftDir * 0.65 : 0;
    const assistSlipScale = kartSmartSteering && !useAiDriver ? 0.45 : 1.0;
    const wetSlipLat =
      -cornerLoad *
      weatherPhys.lateralSlip *
      surfaceResponse.slipMultiplier *
      speedFactor *
      assistSlipScale *
      6.5 *
      dt;
    const dLat = Math.sin(kart.heading) * kart.speed * dt + wetSlipLat;

    const prevS = kart.s;
    const previousLateral = kart.lateral;
    kart.s = ((kart.s + ds) % track.totalLength + track.totalLength) % track.totalLength;
    kart.lateral += dLat;

    // Guardrails remain solid unless a kart clears their top during a jump.
    // Once outside, the kart can travel over the terrain instead of snapping
    // back to the track-relative safe width every frame.
    const canLeaveTrack = canKartCrossTrackRail(
      previousLateral,
      kart.lateral,
      safeHalfWidth,
      kart.jumpY,
    );
    const attemptedRightExit = previousLateral <= safeHalfWidth && kart.lateral > safeHalfWidth;
    const attemptedLeftExit = previousLateral >= -safeHalfWidth && kart.lateral < -safeHalfWidth;
    const hitRightWall = attemptedRightExit && !canLeaveTrack;
    const hitLeftWall = attemptedLeftExit && !canLeaveTrack;
    if (hitRightWall || hitLeftWall) {
      kart.lateral = hitRightWall ? safeHalfWidth : -safeHalfWidth;
      const wallSign = hitRightWall ? 1 : -1;
      const intoWallHeading = wallSign * kart.heading;

      if (intoWallHeading > 0.04 && kart.speed > 5) {
        const sinAngle = Math.sin(Math.min(Math.PI * 0.48, intoWallHeading));
        const speedNorm = Math.min(1.4, Math.max(0.25, Math.abs(kart.speed) / 36));
        const impactStrength = Math.min(
          1,
          Math.max(0.08, sinAngle * 1.15 * (0.45 + 0.55 * speedNorm)),
        );

        if (kart.wallScrapeTimer <= 0.08) {
          const penaltyFraction = Math.min(
            0.42,
            0.035 + sinAngle * 0.34 * (0.55 + 0.45 * speedNorm),
          );
          const minRollingSpeed = Math.min(kart.speed, Math.max(12, kart.speed * 0.52));
          kart.speed = Math.max(minRollingSpeed, kart.speed * (1 - penaltyFraction));

          if (kart === primaryPlayer && !ambientDemo) {
            events.playerHitWall = Math.max(events.playerHitWall, impactStrength);
          }
        }

        kart.wallScrapeTimer = Math.max(kart.wallScrapeTimer, 0.16 + impactStrength * 0.2);
        kart.impactStaggerTimer = Math.max(kart.impactStaggerTimer, 0.22 + impactStrength * 0.36);
        kart.impactIntensity = Math.max(kart.impactIntensity, impactStrength);
        kart.impactSide = wallSign;

        const deflect = Math.min(0.22, 0.04 + sinAngle * 0.16);
        kart.heading =
          wallSign > 0
            ? Math.min(kart.heading * 0.38, 0.05) - deflect
            : Math.max(kart.heading * 0.38, -0.05) + deflect;
      }

      kart.speed *= Math.exp(-(0.45 + 0.9 * Math.abs(kart.heading)) * dt);
    }

    // Jump Ramps & Vertical Gravity Physics
    let rampFloorY = 0;
    let onRampSlope = false;
    for (const ramp of kart.surfaceType === 'track' ? track.ramps : []) {
      const prevRelS = wrapDeltaS(prevS, ramp.s, track.totalLength);
      const relS = wrapDeltaS(kart.s, ramp.s, track.totalLength);
      const halfLen = ramp.length * 0.5;
      const distLat = Math.abs(kart.lateral - ramp.lateral);
      const inWidth = distLat <= ramp.width * 0.58;
      const onRampNow = Math.abs(relS) <= halfLen && inWidth;
      const crossedLip =
        inWidth && prevRelS >= -halfLen && prevRelS <= halfLen && relS > halfLen && relS < halfLen + 3.5;

      if (onRampNow) {
        const progress = (relS + halfLen) / ramp.length;
        rampFloorY = Math.max(rampFloorY, progress * ramp.height);
        onRampSlope = true;

        if (progress > 0.72 && kart.speed > 12 && kart.jumpVy < 6.0) {
          kart.jumpVy = Math.max(10.5, kart.speed * 0.36);
          kart.airborne = true;
          kart.airTrickDone = false;
          if (kart.isPlayer && !ambientDemo) {
            events.playerJumped = true;
            events.playerBoosted = true;
          }
          kart.boostTimer = Math.max(kart.boostTimer, 0.75);
        }
      } else if (crossedLip && !kart.airborne && kart.speed > 12) {
        kart.jumpY = Math.max(kart.jumpY, ramp.height);
        kart.jumpVy = Math.max(10.5, kart.speed * 0.36);
        kart.airborne = true;
        kart.airTrickDone = false;
        if (kart.isPlayer && !ambientDemo) {
          events.playerJumped = true;
          events.playerBoosted = true;
        }
        kart.boostTimer = Math.max(kart.boostTimer, 0.75);
      }
    }

    if (kart.airborne || kart.jumpY > rampFloorY) {
      kart.jumpVy -= 26.0 * dt;
      kart.jumpY += kart.jumpVy * dt;
      if (kart.jumpY <= rampFloorY) {
        kart.jumpY = rampFloorY;
        if (kart.airborne && kart.jumpVy < -4.0 && kart.isPlayer && !ambientDemo) {
          events.playerLanded = true;
          events.playerLandingImpact = Math.max(0, Math.min(1, (-kart.jumpVy - 4) / 12));
        }
        kart.jumpVy = 0;
        kart.airborne = false;
        kart.airTrickDone = false;
      }
    } else {
      kart.jumpY = rampFloorY;
    }

    let missedMandatoryJump = false;
    for (const gate of track.jumpGates ?? []) {
      // A jump is only complete after the kart clears the far edge of the
      // physical gap while still airborne with meaningful vertical clearance.
      const previousExitDelta = wrapDeltaS(prevS, gate.gapEndS, track.totalLength);
      const currentExitDelta = wrapDeltaS(kart.s, gate.gapEndS, track.totalLength);
      const crossedGapExit = previousExitDelta < 0 && currentExitDelta >= 0;
      const withinGapWidth = Math.abs(kart.lateral - gate.lateral) <= gate.width * 0.5;
      const clearedGap =
        kart.airborne && kart.jumpY >= 0.85 && kart.jumpVy > -12;
      if (crossedGapExit && withinGapWidth && !clearedGap) {
        restoreKartAtLastSafePoint(kart, track, safeHalfWidth, 3.8);
        missedMandatoryJump = true;
        if (kart === primaryPlayer) {
          events.playerMissedJump = true;
          events.playerRecovered = true;
        }
        if (kart.isPlayer && !ambientDemo) {
          state.bannerText = '¡SALTO FALLIDO! · PENALIZACIÓN';
          state.bannerTimer = 2.3;
        }
        break;
      }
    }

    // Visual pitch (nose-up on ramp or upward jump, gently nose-down on fall)
    const targetPitch = onRampSlope
      ? -0.22
      : kart.airborne
      ? Math.max(-0.34, Math.min(0.28, -kart.jumpVy * 0.025))
      : 0;
    kart.visualPitch += (targetPitch - kart.visualPitch) * Math.min(1, 10 * dt);

    kart.wheelSpin += kart.speed * dt * 1.15;
    const assistVisualTurn =
      kart.smartAssistActive && Math.abs(steerInput) < 0.1
        ? Math.max(-0.45, Math.min(0.45, -kart.lateral * 0.08 - sample.curvature * 14))
        : 0;
    const targetSteer = Math.max(-0.52, Math.min(0.52, steerInput * 0.5 + assistVisualTurn));
    kart.visualSteer += (targetSteer - kart.visualSteer) * Math.min(1, 12 * dt);
    const targetTilt = getKartVisualTiltTarget(
      steerInput,
      kart.speed,
      kart.driftDir,
      kart.driftCharge,
      kart.airborne,
    );
    kart.visualTilt += (targetTilt - kart.visualTilt) * Math.min(1, 8 * dt);

    // Check boost pads (only when close to track surface)
    if (kart.surfaceType === 'track' && kart.jumpY < 0.75) {
      for (const pad of track.boostPads) {
        const distS = Math.abs(wrapDeltaS(kart.s, pad.s, track.totalLength));
        const distLat = Math.abs(kart.lateral - pad.lateral);
        if (distS < pad.length * 0.5 && distLat < pad.width * 0.55) {
          if (kart.boostTimer < 0.7) {
            kart.boostCount += 1;
            kart.gearShiftDir = 1;
            kart.gearShiftTimer = GEAR_SHIFT_DURATION;
            if (kart.isPlayer && !ambientDemo) {
              events.playerBoosted = true;
            }
          }
          kart.boostTimer = Math.max(kart.boostTimer, 1.15);
        }
      }
    }

    // Check chaos hazard bumpers (progressive spin-out + slowdown instead of instant stop)
    if (!ambientDemo && !kart.finished && kart.surfaceType === 'track' && kart.jumpY < 1.35 && track.hazards.length > 0) {
      for (const hz of track.hazards) {
        const distS = Math.abs(wrapDeltaS(kart.s, hz.s, track.totalLength));
        const dLat = kart.lateral - hz.lateral;
        const distLat = Math.abs(dLat);
        if (distS < hz.radius + 0.8 && distLat < hz.radius + 0.8) {
          if (kart.starTimer <= 0 && kart.hitSpinTimer <= 0.15) {
            const pushDir = dLat >= 0 ? 1 : -1;
            kart.lateral = Math.max(
              -safeHalfWidth,
              Math.min(safeHalfWidth, hz.lateral + pushDir * (hz.radius + 1.15)),
            );
            kart.hitSpinTimer = 0.85;
            kart.hitSlowTimer = 0.8;
            kart.hitSpinDir = pushDir;
            kart.impactSide = -pushDir;
            kart.impactStaggerTimer = Math.max(kart.impactStaggerTimer, 0.55);
            kart.impactIntensity = Math.max(kart.impactIntensity, 0.85);
            if (!kart.airborne) {
              kart.jumpVy = 3.4;
              kart.airborne = true;
            }
            if (kart === primaryPlayer) {
              events.playerHitHazard = true;
            }
          }
        }
      }
    }

    // Check item boxes
    if (!ambientDemo && !kart.finished && kart.surfaceType === 'track' && kart.jumpY < 2.2) {
      for (const box of state.itemBoxes) {
        if (box.cooldown > 0) continue;
        const distS = Math.abs(wrapDeltaS(kart.s, box.s, track.totalLength));
        const distLat = Math.abs(kart.lateral - box.lateral);
        if (distS < 2.2 && distLat < 2.1) {
          box.cooldown = 4.0;
          if (kart.item === 'none') {
            const rolled = rollRandomItem(kart.rank);
            kart.item = rolled.item;
            kart.itemCharges = rolled.charges;
            if (kart.isPlayer) {
              events.playerPickedItem = rolled.item;
            }
          }
        }
      }
    }

    // Lap progression tracking
    if (!ambientDemo && !kart.finished && !missedMandatoryJump) {
      const progress = kart.s / track.totalLength;
      if (progress > kart.maxProgress && progress - kart.maxProgress < 0.35) {
        kart.maxProgress = progress;
      }
      const crossedLine = prevS > track.totalLength * 0.75 && kart.s < track.totalLength * 0.25;
      if (crossedLine && kart.maxProgress >= 0.65) {
        const lapTime = state.raceTime - kart.lapStartTime;
        if (kart.bestLapTime === null || lapTime < kart.bestLapTime) {
          kart.bestLapTime = lapTime;
        }
        kart.lapStartTime = state.raceTime;
        kart.maxProgress = progress;

        if (kart.lap >= track.totalLaps) {
          kart.finished = true;
          kart.finishTime = state.raceTime;
          const allHumansFinished = state.karts
            .filter((k) => k.isPlayer)
            .every((k) => k.finished);
          if (allHumansFinished) {
            state.finished = true;
          }
          if (kart === primaryPlayer) {
            events.playerFinished = true;
          } else if (kart.isPlayer && !state.finished) {
            state.bannerText = `¡${kart.name} cruzó la meta!`;
            state.bannerTimer = 2.0;
          }
        } else {
          kart.lap += 1;
          if (kart === primaryPlayer) {
            events.playerLapCompleted = kart.lap;
            state.bannerText =
              kart.lap === track.totalLaps ? '¡ÚLTIMA VUELTA!' : `VUELTA ${kart.lap} / ${track.totalLaps}`;
            state.bannerTimer = 2.0;
          }
        }
      }
    }

    // Re-evaluate ground contact after movement. On transition between the
    // track and terrain, preserve the kart's world height and convert jumpY
    // to the new local ground reference so it falls naturally onto the bank.
    const updatedSample = sampleTrackAtS(track, kart.s);
    const trackGroundY = updatedSample.y + updatedSample.ry * kart.lateral;
    const worldX = updatedSample.x + updatedSample.rx * kart.lateral;
    const worldZ = updatedSample.z + updatedSample.rz * kart.lateral;
    const offroadSurface = sampleKartSurface(track, worldX, worldZ, kart.lateral, safeHalfWidth);
    const nextSurfaceType = offroadSurface.type;
    const nextGroundY = nextSurfaceType === 'track' ? trackGroundY : offroadSurface.groundY;
    const previousGroundY = previousSurfaceType === 'track' ? trackGroundY : kart.surfaceGroundY;
    const currentWorldHeight = previousGroundY + kart.jumpY;
    kart.jumpY = Math.max(0, currentWorldHeight - nextGroundY);
    if (kart.jumpY <= 0.02 && !onRampSlope) {
      kart.jumpY = 0;
      if (kart.jumpVy < 0) kart.jumpVy = 0;
      kart.airborne = false;
    }
    kart.surfaceType = nextSurfaceType;
    kart.waterDepth = offroadSurface.depth;
    kart.surfaceGroundY = nextGroundY;
    kart.worldX = worldX + updatedSample.ux * (nextSurfaceType === 'track' ? kart.jumpY : 0);
    kart.worldY = nextGroundY + kart.jumpY;
    kart.worldZ = worldZ + updatedSample.uz * (nextSurfaceType === 'track' ? kart.jumpY : 0);

    if (nextSurfaceType === 'track' && !kart.airborne &&
      Math.abs(kart.lateral) < safeHalfWidth * 0.78 &&
      kart.hitSpinTimer <= 0 && kart.wallScrapeTimer <= 0 &&
      kart.recoveryPenaltyTimer <= 0.25 &&
      Math.abs(wrapDeltaS(kart.s, kart.lastSafeS, track.totalLength)) >= 9) {
      kart.lastSafeS = kart.s;
      kart.lastSafeLateral = kart.lateral;
    }

    if (kart === primaryPlayer && !ambientDemo && nextSurfaceType !== previousSurfaceType) {
      events.playerSurfaceChanged = nextSurfaceType;
    }
  }

  // Gentle kart-to-kart separation
  for (let i = 0; i < state.karts.length; i++) {
    for (let j = i + 1; j < state.karts.length; j++) {
      const a = state.karts[i];
      const b = state.karts[j];
      if (Math.abs(a.jumpY - b.jumpY) > 1.8) continue;
      const ds = wrapDeltaS(a.s, b.s, track.totalLength);
      const dLat = a.lateral - b.lateral;
      const distSq = ds * ds + dLat * dLat;
      const minDist = 2.3;
      if (distSq > 0.0001 && distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        const push = (minDist - dist) * 0.5;
        const nLat = dLat / dist;
        a.lateral = Math.max(-safeHalfWidth, Math.min(safeHalfWidth, a.lateral + nLat * push));
        b.lateral = Math.max(-safeHalfWidth, Math.min(safeHalfWidth, b.lateral - nLat * push));

        if (Math.abs(nLat) > 0.35 && Math.abs(a.speed - b.speed) > 3) {
          a.wallScrapeTimer = Math.max(a.wallScrapeTimer, 0.14);
          a.impactSide = nLat >= 0 ? -1 : 1;
          a.impactStaggerTimer = Math.max(a.impactStaggerTimer, 0.22);
          a.impactIntensity = Math.max(a.impactIntensity, 0.4);
          b.wallScrapeTimer = Math.max(b.wallScrapeTimer, 0.14);
          b.impactSide = nLat >= 0 ? 1 : -1;
          b.impactStaggerTimer = Math.max(b.impactStaggerTimer, 0.22);
          b.impactIntensity = Math.max(b.impactIntensity, 0.4);
        }
        if (a.starTimer > 0 && b.starTimer === 0 && b.hitSpinTimer <= 0.15) {
          b.hitSpinTimer = 0.7;
          b.hitSlowTimer = 0.7;
          b.hitSpinDir = nLat >= 0 ? -1 : 1;
          b.impactSide = nLat >= 0 ? 1 : -1;
          b.impactStaggerTimer = Math.max(b.impactStaggerTimer, 0.5);
          b.impactIntensity = Math.max(b.impactIntensity, 0.8);
        }
        if (b.starTimer > 0 && a.starTimer === 0 && a.hitSpinTimer <= 0.15) {
          a.hitSpinTimer = 0.7;
          a.hitSlowTimer = 0.7;
          a.hitSpinDir = nLat >= 0 ? 1 : -1;
          a.impactSide = nLat >= 0 ? -1 : 1;
          a.impactStaggerTimer = Math.max(a.impactStaggerTimer, 0.5);
          a.impactIntensity = Math.max(a.impactIntensity, 0.8);
        }
      }
    }
  }

  const sorted = [...state.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    const scoreA = a.lap * track.totalLength + a.s;
    const scoreB = b.lap * track.totalLength + b.s;
    return scoreB - scoreA;
  });
  sorted.forEach((k, idx) => {
    k.rank = idx + 1;
  });

  return events;
}
