import type {
  CustomTrackBlueprint,
  InputState,
  ItemType,
  KartSurfaceType,
  KartPreset,
  SpeedClass,
  WeatherCondition,
  WeatherMode,
} from './types.ts';

export type OnlineRoomStatus = 'lobby' | 'racing' | 'finished';

export interface OnlinePlayerInfo {
  slot: number;
  clientId: string;
  name: string;
  presetIndex: number;
  preset: KartPreset;
  connected: boolean;
  isHost: boolean;
}

export interface OnlineRoomSummary {
  code: string;
  hostName: string;
  trackId: string;
  trackName: string;
  playerCount: number;
  maxPlayers: number;
  status: OnlineRoomStatus;
  speedClass: SpeedClass;
  weatherMode: WeatherMode;
}

export interface NetKartState {
  id: string;
  name: string;
  slot: number | null;
  presetIndex: number;
  s: number;
  lateral: number;
  heading: number;
  speed: number;
  jumpY: number;
  jumpVy: number;
  airborne: boolean;
  lap: number;
  finished: boolean;
  finishTime: number;
  bestLapTime: number | null;
  rank: number;
  boostTimer: number;
  starTimer: number;
  driftDir: number;
  driftCharge: number;
  visualTilt: number;
  visualPitch: number;
  visualSteer: number;
  wheelSpin: number;
  hitSpinTimer: number;
  hitSlowTimer: number;
  hitSpinDir: number;
  wallScrapeTimer: number;
  impactStaggerTimer: number;
  impactIntensity: number;
  gearShiftTimer: number;
  gearShiftDir: number;
  impactSide: number;
  smartAssistActive: boolean;
  item: ItemType;
  itemCharges: number;
  boostCount: number;
  surfaceType: KartSurfaceType;
  waterDepth: number;
  surfaceGroundY: number;
}

export interface OnlineRaceSnapshot {
  countdown: number;
  raceTime: number;
  finished: boolean;
  bannerText: string;
  weather: WeatherCondition;
  rainIntensity: number;
  fogIntensity: number;
  gripFactor: number;
  karts: NetKartState[];
  itemBoxCooldowns: number[];
}

export interface OnlineRoomStatePayload {
  code: string;
  status: OnlineRoomStatus;
  hostClientId: string;
  trackId: string;
  customBlueprint: CustomTrackBlueprint | null;
  speedClass: SpeedClass;
  weatherMode: WeatherMode;
  players: OnlinePlayerInfo[];
  race: OnlineRaceSnapshot | null;
}

export interface SharedTrackEntry {
  shareCode: string;
  blueprint: CustomTrackBlueprint;
  authorName: string;
  lengthMeters: number;
  createdAt: number;
}

export type ClientWsMessage =
  | { type: 'rooms:list' }
  | { type: 'tracks:list' }
  | {
      type: 'tracks:publish';
      blueprint: CustomTrackBlueprint;
      authorName: string;
    }
  | {
      type: 'room:create';
      name: string;
      presetIndex: number;
      preset: KartPreset;
      trackId: string;
      customBlueprint: CustomTrackBlueprint | null;
      speedClass: SpeedClass;
      weatherMode: WeatherMode;
    }
  | {
      type: 'room:join';
      code: string;
      name: string;
      presetIndex: number;
      preset: KartPreset;
    }
  | {
      type: 'room:resume';
      code: string;
      resumeToken: string;
    }
  | {
      type: 'room:update_settings';
      trackId?: string;
      customBlueprint?: CustomTrackBlueprint | null;
      speedClass?: SpeedClass;
      weatherMode?: WeatherMode;
    }
  | {
      type: 'room:update_player';
      name?: string;
      presetIndex?: number;
      preset?: KartPreset;
    }
  | { type: 'room:start' }
  | { type: 'room:restart' }
  | { type: 'room:leave' }
  | {
      type: 'race:input';
      input: InputState;
      smartSteering: boolean;
      autoAccelerate: boolean;
    };

export type ServerWsMessage =
  | { type: 'welcome'; clientId: string }
  | { type: 'rooms:list'; rooms: OnlineRoomSummary[] }
  | { type: 'tracks:list'; tracks: SharedTrackEntry[] }
  | { type: 'tracks:published'; entry: SharedTrackEntry }
  | {
      type: 'room:joined';
      room: OnlineRoomStatePayload;
      yourClientId: string;
      yourSlot: number;
      resumeToken: string;
    }
  | { type: 'room:state'; room: OnlineRoomStatePayload }
  | { type: 'room:left' }
  | { type: 'room:error'; message: string };
