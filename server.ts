import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  ClientWsMessage,
  NetKartState,
  OnlinePlayerInfo,
  OnlineRoomStatePayload,
  OnlineRoomSummary,
  ServerWsMessage,
  SharedTrackEntry,
} from './src/game/multiplayerTypes.ts';
import {
  createInitialRaceState,
  stepRaceSimulation,
  type PlayerSlotInput,
} from './src/game/physics.ts';
import { generateRandomTrackBlueprint } from './src/game/trackGenerator.ts';
import {
  buildCustomTrack,
  DEFAULT_ACCESSIBILITY,
  KART_PRESETS,
  TRACKS,
} from './src/game/tracks.ts';
import type {
  ChaosLevel,
  CustomTrackBlueprint,
  InputState,
  KartBodyStyle,
  KartPreset,
  RaceState,
  SpeedClass,
  TrackDef,
  TrackLengthPreset,
  WeatherMode,
} from './src/game/types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const MAX_ROOMS = 50;
const MAX_SHARED_TRACKS = 60;
const MAX_PLAYERS_PER_ROOM = 4;
const TICK_MS = 50; // 20Hz authoritative race simulation
const SHARED_TRACKS_FILE = '/tmp/turbopista-shared-tracks.json';

interface ConnectedClient {
  clientId: string;
  ws: WebSocket;
  roomCode: string | null;
}

interface RoomPlayerRuntime extends OnlinePlayerInfo {
  input: InputState;
  pendingJump: boolean;
  pendingItem: boolean;
  pendingRecovery: boolean;
  smartSteering: boolean;
  autoAccelerate: boolean;
  resumeToken: string;
  disconnectedAt: number | null;
}

interface OnlineRoom {
  code: string;
  status: 'lobby' | 'racing' | 'finished';
  hostClientId: string;
  trackId: string;
  customBlueprint: CustomTrackBlueprint | null;
  speedClass: SpeedClass;
  weatherMode: WeatherMode;
  players: RoomPlayerRuntime[];
  raceState: RaceState | null;
  lastTickMs: number;
  createdAt: number;
}

const clients = new Map<string, ConnectedClient>();
const rooms = new Map<string, OnlineRoom>();
const sharedTracks = new Map<string, SharedTrackEntry>();

function createEmptyInput(): InputState {
  return {
    steer: 0,
    throttle: false,
    brake: false,
    drift: false,
    useItemPressed: false,
    jumpPressed: false,
    recoverPressed: false,
  };
}

function sanitizeName(raw: unknown, fallback = 'Piloto'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 16);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (upper.length < 4 || upper.length > 8) return null;
  return upper;
}

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : fallback;
}

function sanitizeBodyStyle(raw: unknown, fallback: KartBodyStyle): KartBodyStyle {
  if (raw === 'formula' || raw === 'sport' || raw === 'buggy') return raw;
  return fallback;
}

function sanitizeSpeedClass(raw: unknown): SpeedClass {
  if (raw === '50cc' || raw === '100cc' || raw === '150cc') return raw;
  return '50cc';
}

function sanitizeWeatherMode(raw: unknown, fallback: WeatherMode = 'dynamic'): WeatherMode {
  if (raw === 'dynamic' || raw === 'sunny' || raw === 'rain' || raw === 'fog') return raw;
  return fallback;
}

function sanitizePreset(raw: unknown, fallbackIdx: number): KartPreset {
  const base = KART_PRESETS[fallbackIdx] ?? KART_PRESETS[0];
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  const numNum = typeof obj.number === 'string' ? obj.number.replace(/[^0-9]/g, '').slice(0, 2) : '';
  return {
    id: base.id,
    name: sanitizeName(obj.name, base.name),
    driverName: sanitizeName(obj.driverName, base.driverName),
    bodyColor: sanitizeHexColor(obj.bodyColor, base.bodyColor),
    accentColor: sanitizeHexColor(obj.accentColor, base.accentColor),
    helmetColor: sanitizeHexColor(obj.helmetColor, base.helmetColor),
    number: numNum.length > 0 ? numNum.padStart(2, '0') : base.number,
    bodyStyle: sanitizeBodyStyle(obj.bodyStyle, base.bodyStyle),
  };
}

function sanitizeChaosLevel(raw: unknown, fallback: ChaosLevel = 'calm'): ChaosLevel {
  if (raw === 'calm' || raw === 'lively' || raw === 'extreme') return raw;
  return fallback;
}

function sanitizeLengthPreset(raw: unknown): TrackLengthPreset | undefined {
  if (raw === 'short' || raw === 'medium' || raw === 'long' || raw === 'epic') return raw;
  return undefined;
}

function sanitizeShareCode(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const upper = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return upper.length >= 4 ? upper : undefined;
}

function sanitizeBlueprint(raw: unknown): CustomTrackBlueprint | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.points) || obj.points.length < 6 || obj.points.length > 20) {
    return null;
  }
  const points = obj.points
    .map((pt) => {
      if (!pt || typeof pt !== 'object') return null;
      const p = pt as Record<string, unknown>;
      if (!Array.isArray(p.pos) || p.pos.length !== 3) return null;
      const x = Number(p.pos[0]);
      const y = Number(p.pos[1]);
      const z = Number(p.pos[2]);
      const bankDeg = Number(p.bankDeg ?? 0);
      if (![x, y, z, bankDeg].every(Number.isFinite)) return null;
      return {
        pos: [
          Math.max(-220, Math.min(220, x)),
          Math.max(0.8, Math.min(40, y)),
          Math.max(-220, Math.min(220, z)),
        ] as [number, number, number],
        bankDeg: Math.max(-35, Math.min(35, bankDeg)),
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  if (points.length < 6) return null;

  const sanitizeFracs = (arr: unknown): number[] =>
    Array.isArray(arr)
      ? arr
          .map(Number)
          .filter((n) => Number.isFinite(n) && n >= 0 && n <= 1)
          .slice(0, 10)
      : [];

  return {
    id: typeof obj.id === 'string' ? obj.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'custom-online' : 'custom-online',
    name: sanitizeName(obj.name, 'Pista Personalizada'),
    biome:
      obj.biome === 'starry_night' ||
      obj.biome === 'volcanic_dusk' ||
      obj.biome === 'alpine_snow' ||
      obj.biome === 'tropical_dawn'
        ? obj.biome
        : 'coastal_day',
    weather: sanitizeWeatherMode(obj.weather, 'dynamic'),
    chaosLevel: sanitizeChaosLevel(obj.chaosLevel, 'calm'),
    lengthPreset: sanitizeLengthPreset(obj.lengthPreset),
    landscapeStyle:
      obj.landscapeStyle === 'coastal-river-valley' ||
      obj.landscapeStyle === 'coastal-cliffs' ||
      obj.landscapeStyle === 'green-meadow' ||
      obj.landscapeStyle === 'starry-highlands' ||
      obj.landscapeStyle === 'crater-ridges' ||
      obj.landscapeStyle === 'misty-highlands' ||
      obj.landscapeStyle === 'volcanic-caldera' ||
      obj.landscapeStyle === 'alpine-snowfields' ||
      obj.landscapeStyle === 'tropical-jungle'
        ? obj.landscapeStyle
        : undefined,
    routeStyle:
      obj.routeStyle === 'classic' ||
      obj.routeStyle === 'mountain' ||
      obj.routeStyle === 'spiral' ||
      obj.routeStyle === 'underground' ||
      obj.routeStyle === 'hybrid'
        ? obj.routeStyle
        : 'classic',
    tunnelFractions: sanitizeFracs(obj.tunnelFractions).slice(0, 4),
    jumpFractions: sanitizeFracs(obj.jumpFractions).slice(0, 6),
    authorName: typeof obj.authorName === 'string' ? sanitizeName(obj.authorName, 'Anónimo') : undefined,
    shareCode: sanitizeShareCode(obj.shareCode),
    points,
    rampFractions: sanitizeFracs(obj.rampFractions),
    boostFractions: sanitizeFracs(obj.boostFractions),
  };
}

function sanitizeInput(raw: unknown): InputState {
  if (!raw || typeof raw !== 'object') return createEmptyInput();
  const obj = raw as Record<string, unknown>;
  const steerRaw = Number(obj.steer ?? 0);
  return {
    steer: Number.isFinite(steerRaw) ? Math.max(-1, Math.min(1, steerRaw)) : 0,
    throttle: Boolean(obj.throttle),
    brake: Boolean(obj.brake),
    drift: Boolean(obj.drift),
    useItemPressed: Boolean(obj.useItemPressed),
    jumpPressed: Boolean(obj.jumpPressed),
    recoverPressed: Boolean(obj.recoverPressed),
  };
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(5);
    for (let i = 0; i < 5; i++) {
      code += chars[bytes[i] % chars.length];
    }
    if (!rooms.has(code)) return code;
  }
  return `T${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

function generateTrackShareCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = 'P';
    const bytes = crypto.randomBytes(4);
    for (let i = 0; i < 4; i++) {
      code += chars[bytes[i] % chars.length];
    }
    if (!sharedTracks.has(code)) return code;
  }
  return `P${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

function getSharedTracksList(): SharedTrackEntry[] {
  return Array.from(sharedTracks.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_SHARED_TRACKS);
}

function persistSharedTracks(): void {
  try {
    const payload = JSON.stringify(getSharedTracksList());
    fs.writeFileSync(SHARED_TRACKS_FILE, payload, 'utf8');
  } catch {
    // Non-fatal in ephemeral containers
  }
}

function loadOrSeedSharedTracks(): void {
  try {
    if (fs.existsSync(SHARED_TRACKS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SHARED_TRACKS_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          const code = sanitizeShareCode(obj.shareCode);
          const bp = sanitizeBlueprint(obj.blueprint);
          if (!code || !bp) continue;
          const lengthMeters = Math.round(buildCustomTrack(bp).totalLength);
          sharedTracks.set(code, {
            shareCode: code,
            blueprint: { ...bp, shareCode: code },
            authorName: sanitizeName(obj.authorName, bp.authorName ?? 'Piloto'),
            lengthMeters,
            createdAt: Number(obj.createdAt) || Date.now(),
          });
        }
      }
    }
  } catch {
    // Ignore corrupt cache and re-seed below
  }

  if (sharedTracks.size === 0) {
    const samples: Array<{ code: string; bp: CustomTrackBlueprint; author: string; offset: number }> = [
      {
        code: 'P7K2M',
        author: 'Club Turbo',
        offset: 120_000,
        bp: generateRandomTrackBlueprint({
          seed: 4201,
          lengthPreset: 'medium',
          biome: 'coastal_day',
          weather: 'dynamic',
          chaosLevel: 'lively',
          name: 'Bahía Turbo Comunidad',
          authorName: 'Club Turbo',
        }),
      },
      {
        code: 'P9X4R',
        author: 'Estela',
        offset: 60_000,
        bp: generateRandomTrackBlueprint({
          seed: 8819,
          lengthPreset: 'long',
          biome: 'starry_night',
          weather: 'dynamic',
          chaosLevel: 'extreme',
          name: 'Órbita Caos 99',
          authorName: 'Estela',
        }),
      },
    ];
    for (const s of samples) {
      const bp: CustomTrackBlueprint = {
        ...s.bp,
        id: `shared-${s.code.toLowerCase()}`,
        shareCode: s.code,
      };
      sharedTracks.set(s.code, {
        shareCode: s.code,
        blueprint: bp,
        authorName: s.author,
        lengthMeters: Math.round(buildCustomTrack(bp).totalLength),
        createdAt: Date.now() - s.offset,
      });
    }
    persistSharedTracks();
  }
}

loadOrSeedSharedTracks();

function resolveRoomTrack(room: OnlineRoom): TrackDef {
  if (room.customBlueprint && room.trackId === room.customBlueprint.id) {
    return buildCustomTrack(room.customBlueprint);
  }
  return TRACKS.find((t) => t.id === room.trackId) ?? TRACKS[0];
}

function serializeRoom(room: OnlineRoom): OnlineRoomStatePayload {
  const race = room.raceState
    ? {
        countdown: Number(room.raceState.countdown.toFixed(2)),
        raceTime: Number(room.raceState.raceTime.toFixed(2)),
        finished: room.raceState.finished,
        bannerText: room.raceState.bannerText,
        weather: room.raceState.weather,
        rainIntensity: Number(room.raceState.rainIntensity.toFixed(2)),
        fogIntensity: Number(room.raceState.fogIntensity.toFixed(2)),
        gripFactor: Number(room.raceState.gripFactor.toFixed(2)),
        itemBoxCooldowns: room.raceState.itemBoxes.map((b) => Number(b.cooldown.toFixed(2))),
        karts: room.raceState.karts.map(
          (k): NetKartState => ({
            id: k.id,
            name: k.name,
            slot: k.playerSlot,
            presetIndex: k.presetIndex,
            s: Number(k.s.toFixed(3)),
            lateral: Number(k.lateral.toFixed(3)),
            heading: Number(k.heading.toFixed(3)),
            speed: Number(k.speed.toFixed(2)),
            jumpY: Number(k.jumpY.toFixed(3)),
            jumpVy: Number(k.jumpVy.toFixed(2)),
            airborne: k.airborne,
            lap: k.lap,
            finished: k.finished,
            finishTime: Number(k.finishTime.toFixed(2)),
            bestLapTime: k.bestLapTime !== null ? Number(k.bestLapTime.toFixed(2)) : null,
            rank: k.rank,
            boostTimer: Number(k.boostTimer.toFixed(2)),
            starTimer: Number(k.starTimer.toFixed(2)),
            driftDir: k.driftDir,
            driftCharge: Number(k.driftCharge.toFixed(2)),
            visualTilt: Number(k.visualTilt.toFixed(3)),
            visualPitch: Number(k.visualPitch.toFixed(3)),
            visualSteer: Number(k.visualSteer.toFixed(3)),
            wheelSpin: Number(k.wheelSpin.toFixed(3)),
            smartAssistActive: k.smartAssistActive,
            item: k.item,
            itemCharges: k.itemCharges,
            boostCount: k.boostCount,
            surfaceType: k.surfaceType,
            waterDepth: Number(k.waterDepth.toFixed(3)),
            surfaceGroundY: Number(k.surfaceGroundY.toFixed(3)),
            hitSpinTimer: Number(k.hitSpinTimer.toFixed(2)),
            hitSlowTimer: Number(k.hitSlowTimer.toFixed(2)),
            hitSpinDir: k.hitSpinDir,
            wallScrapeTimer: Number(k.wallScrapeTimer.toFixed(2)),
            impactStaggerTimer: Number(k.impactStaggerTimer.toFixed(2)),
            impactIntensity: Number(k.impactIntensity.toFixed(2)),
            gearShiftTimer: Number(k.gearShiftTimer.toFixed(2)),
            gearShiftDir: k.gearShiftDir,
            impactSide: k.impactSide,
          }),
        ),
      }
    : null;

  return {
    code: room.code,
    status: room.status,
    hostClientId: room.hostClientId,
    trackId: room.trackId,
    customBlueprint: room.customBlueprint,
    speedClass: room.speedClass,
    weatherMode: room.weatherMode,
    players: room.players.map((p) => ({
      slot: p.slot,
      clientId: p.clientId,
      name: p.name,
      presetIndex: p.presetIndex,
      preset: p.preset,
      connected: p.connected,
      isHost: p.clientId === room.hostClientId,
    })),
    race,
  };
}

function getPublicRoomsList(): OnlineRoomSummary[] {
  const list: OnlineRoomSummary[] = [];
  for (const room of rooms.values()) {
    const host = room.players.find((p) => p.clientId === room.hostClientId) ?? room.players[0];
    const track = resolveRoomTrack(room);
    list.push({
      code: room.code,
      hostName: host?.name ?? 'Anfitrión',
      trackId: track.id,
      trackName: track.name,
      playerCount: room.players.filter((p) => p.connected).length,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      status: room.status,
      speedClass: room.speedClass,
      weatherMode: room.weatherMode,
    });
  }
  return list.slice(0, 20);
}

function sendToClient(client: ConnectedClient, msg: ServerWsMessage) {
  if (client.ws.readyState === WebSocket.OPEN) {
    client.ws.send(JSON.stringify(msg));
  }
}

function broadcastRoomState(room: OnlineRoom) {
  const payload = serializeRoom(room);
  const msg: ServerWsMessage = { type: 'room:state', room: payload };
  const raw = JSON.stringify(msg);
  for (const p of room.players) {
    const c = clients.get(p.clientId);
    if (c && c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(raw);
    }
  }
}

function broadcastRoomsListToLobbyWatchers() {
  const msg: ServerWsMessage = { type: 'rooms:list', rooms: getPublicRoomsList() };
  const raw = JSON.stringify(msg);
  for (const client of clients.values()) {
    if (!client.roomCode && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(raw);
    }
  }
}

function broadcastSharedTracksToAll() {
  const msg: ServerWsMessage = { type: 'tracks:list', tracks: getSharedTracksList() };
  const raw = JSON.stringify(msg);
  for (const client of clients.values()) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(raw);
    }
  }
}

function startRoomRace(room: OnlineRoom) {
  const track = resolveRoomTrack(room);
  // Build slot-indexed preset array so each player's custom kart style is distinct
  const slotPresets: KartPreset[] = KART_PRESETS.map((p) => ({ ...p }));
  room.players.forEach((p) => {
    slotPresets[p.slot] = { ...p.preset };
    p.pendingItem = false;
    p.pendingJump = false;
    p.pendingRecovery = false;
    p.input = createEmptyInput();
  });

  const humanSlots = room.players.map((p) => ({
    slot: p.slot,
    presetIndex: p.slot,
    name: p.name,
  }));

  room.raceState = createInitialRaceState(track, humanSlots, slotPresets, room.weatherMode);
  room.status = 'racing';
  room.lastTickMs = Date.now();
  broadcastRoomState(room);
  broadcastRoomsListToLobbyWatchers();
}

function removeClientFromCurrentRoom(client: ConnectedClient, explicitLeave: boolean) {
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  client.roomCode = null;
  if (!room) return;

  const playerIdx = room.players.findIndex((p) => p.clientId === client.clientId);
  if (playerIdx === -1) return;

  if (explicitLeave) {
    room.players.splice(playerIdx, 1);
    if (room.players.length === 0) {
      rooms.delete(room.code);
    } else {
      if (room.hostClientId === client.clientId) {
        const nextConnected = room.players.find((p) => p.connected) ?? room.players[0];
        room.hostClientId = nextConnected.clientId;
        nextConnected.isHost = true;
      }
      broadcastRoomState(room);
    }
  } else {
    // Keep the slot briefly so a dropped WebSocket can resume the same racer.
    const player = room.players[playerIdx];
    player.connected = false;
    player.disconnectedAt = Date.now();
    player.input = createEmptyInput();
    player.pendingJump = false;
    player.pendingItem = false;
    player.pendingRecovery = false;
    if (room.hostClientId === client.clientId) {
      const nextConnected = room.players.find((p) => p.connected);
      if (nextConnected) {
        room.hostClientId = nextConnected.clientId;
        nextConnected.isHost = true;
      }
    }
    broadcastRoomState(room);
  }
  broadcastRoomsListToLobbyWatchers();
}

// Authoritative 20Hz room tick loop
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.status !== 'racing' || !room.raceState) continue;
    const dt = Math.min(0.1, Math.max(0.01, (now - room.lastTickMs) / 1000));
    room.lastTickMs = now;

    const inputMap: Record<number, PlayerSlotInput> = {};
    for (const p of room.players) {
      if (!p.connected) continue;
      inputMap[p.slot] = {
        input: {
          ...p.input,
          useItemPressed: p.pendingItem,
          jumpPressed: p.pendingJump,
          recoverPressed: p.pendingRecovery,
        },
        smartSteering: p.smartSteering,
        autoAccelerate: p.autoAccelerate,
      };
      p.pendingItem = false;
      p.pendingJump = false;
      p.pendingRecovery = false;
    }

    stepRaceSimulation(
      room.raceState,
      inputMap,
      { ...DEFAULT_ACCESSIBILITY, speedClass: room.speedClass },
      dt,
      false,
    );

    if (room.raceState.finished) {
      room.status = 'finished';
      broadcastRoomsListToLobbyWatchers();
    }
    broadcastRoomState(room);
  }
}, TICK_MS);

// Expire disconnected players after a short reconnect window and remove stale rooms.
setInterval(() => {
  const now = Date.now();
  const roomCutoff = now - 45 * 60 * 1000;
  for (const [code, room] of rooms.entries()) {
    room.players = room.players.filter(
      (player) => player.connected || player.disconnectedAt === null || now - player.disconnectedAt < 90_000,
    );
    const anyConnected = room.players.some((player) => player.connected);
    if (
      room.players.length === 0 ||
      (!anyConnected && room.createdAt < roomCutoff) ||
      (room.createdAt < roomCutoff && room.status === 'lobby')
    ) {
      rooms.delete(code);
    } else if (room.hostClientId && !room.players.some((player) => player.clientId === room.hostClientId && player.connected)) {
      const nextHost = room.players.find((player) => player.connected);
      if (nextHost) {
        room.hostClientId = nextHost.clientId;
        nextHost.isHost = true;
      }
    }
  }
}, 15_000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: getPublicRoomsList() });
  });

  app.get('/api/shared-tracks', (_req, res) => {
    res.json({ tracks: getSharedTracksList() });
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws/race',
    maxPayload: 24 * 1024,
  });

  wss.on('connection', (ws) => {
    const clientId = crypto.randomUUID();
    const client: ConnectedClient = { clientId, ws, roomCode: null };
    clients.set(clientId, client);

    sendToClient(client, { type: 'welcome', clientId });
    sendToClient(client, { type: 'rooms:list', rooms: getPublicRoomsList() });
    sendToClient(client, { type: 'tracks:list', tracks: getSharedTracksList() });

    ws.on('message', (rawBuf) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(rawBuf.toString('utf8')) as ClientWsMessage;
      } catch {
        sendToClient(client, { type: 'room:error', message: 'Mensaje inválido' });
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'rooms:list': {
          sendToClient(client, { type: 'rooms:list', rooms: getPublicRoomsList() });
          break;
        }
        case 'tracks:list': {
          sendToClient(client, { type: 'tracks:list', tracks: getSharedTracksList() });
          break;
        }
        case 'tracks:publish': {
          const cleanBp = sanitizeBlueprint(msg.blueprint);
          if (!cleanBp) {
            sendToClient(client, { type: 'room:error', message: 'La pista no es válida para compartir.' });
            return;
          }
          const authorName = sanitizeName(msg.authorName, cleanBp.authorName ?? 'Piloto');
          const shareCode = generateTrackShareCode();
          const finalBp: CustomTrackBlueprint = {
            ...cleanBp,
            id: `shared-${shareCode.toLowerCase()}`,
            authorName,
            shareCode,
          };
          const built = buildCustomTrack(finalBp);
          const entry: SharedTrackEntry = {
            shareCode,
            blueprint: finalBp,
            authorName,
            lengthMeters: Math.round(built.totalLength),
            createdAt: Date.now(),
          };
          sharedTracks.set(shareCode, entry);
          if (sharedTracks.size > MAX_SHARED_TRACKS) {
            const oldest = Array.from(sharedTracks.values()).sort((a, b) => a.createdAt - b.createdAt)[0];
            if (oldest) sharedTracks.delete(oldest.shareCode);
          }
          persistSharedTracks();
          sendToClient(client, { type: 'tracks:published', entry });
          broadcastSharedTracksToAll();
          break;
        }
        case 'room:create': {
          if (rooms.size >= MAX_ROOMS) {
            sendToClient(client, { type: 'room:error', message: 'Límite de salas alcanzado, intenta en un momento.' });
            return;
          }
          removeClientFromCurrentRoom(client, true);
          const code = generateRoomCode();
          const presetIdx = Math.max(0, Math.min(KART_PRESETS.length - 1, Number(msg.presetIndex) || 0));
          const preset = sanitizePreset(msg.preset, presetIdx);
          const name = sanitizeName(msg.name, preset.driverName);
          const customBlueprint = sanitizeBlueprint(msg.customBlueprint);
          const trackId =
            typeof msg.trackId === 'string' &&
            (TRACKS.some((t) => t.id === msg.trackId) || (customBlueprint && customBlueprint.id === msg.trackId))
              ? msg.trackId
              : TRACKS[0].id;

          const player: RoomPlayerRuntime = {
            slot: 0,
            clientId,
            name,
            presetIndex: presetIdx,
            preset,
            connected: true,
            isHost: true,
            input: createEmptyInput(),
            pendingJump: false,
            pendingItem: false,
            pendingRecovery: false,
            smartSteering: true,
            autoAccelerate: true,
            resumeToken: crypto.randomUUID(),
            disconnectedAt: null,
          };

          const resolvedTrack =
            (customBlueprint && customBlueprint.id === trackId
              ? buildCustomTrack(customBlueprint)
              : TRACKS.find((t) => t.id === trackId)) ?? TRACKS[0];

          const room: OnlineRoom = {
            code,
            status: 'lobby',
            hostClientId: clientId,
            trackId,
            customBlueprint,
            speedClass: sanitizeSpeedClass(msg.speedClass),
            weatherMode: sanitizeWeatherMode(msg.weatherMode, resolvedTrack.defaultWeather),
            players: [player],
            raceState: null,
            lastTickMs: Date.now(),
            createdAt: Date.now(),
          };

          rooms.set(code, room);
          client.roomCode = code;
          sendToClient(client, {
            type: 'room:joined',
            room: serializeRoom(room),
            yourClientId: clientId,
            yourSlot: 0,
            resumeToken: player.resumeToken,
          });
          broadcastRoomsListToLobbyWatchers();
          break;
        }
        case 'room:join': {
          const code = sanitizeRoomCode(msg.code);
          if (!code) {
            sendToClient(client, { type: 'room:error', message: 'Código de sala inválido.' });
            return;
          }
          const room = rooms.get(code);
          if (!room) {
            sendToClient(client, { type: 'room:error', message: `No se encontró la sala ${code}.` });
            return;
          }
          if (room.status !== 'lobby') {
            sendToClient(client, { type: 'room:error', message: 'La carrera ya está en curso en esa sala.' });
            return;
          }
          if (room.players.length >= MAX_PLAYERS_PER_ROOM) {
            sendToClient(client, { type: 'room:error', message: 'La sala está llena (máx. 4 jugadores).' });
            return;
          }
          removeClientFromCurrentRoom(client, true);

          const takenSlots = new Set(room.players.map((p) => p.slot));
          let freeSlot = 0;
          while (takenSlots.has(freeSlot) && freeSlot < MAX_PLAYERS_PER_ROOM) freeSlot++;

          const presetIdx = Math.max(0, Math.min(KART_PRESETS.length - 1, Number(msg.presetIndex) || freeSlot));
          const preset = sanitizePreset(msg.preset, presetIdx);
          const name = sanitizeName(msg.name, preset.driverName);

          const player: RoomPlayerRuntime = {
            slot: freeSlot,
            clientId,
            name,
            presetIndex: presetIdx,
            preset,
            connected: true,
            isHost: false,
            input: createEmptyInput(),
            pendingJump: false,
            pendingItem: false,
            pendingRecovery: false,
            smartSteering: true,
            autoAccelerate: true,
            resumeToken: crypto.randomUUID(),
            disconnectedAt: null,
          };

          room.players.push(player);
          client.roomCode = code;
          sendToClient(client, {
            type: 'room:joined',
            room: serializeRoom(room),
            yourClientId: clientId,
            yourSlot: freeSlot,
            resumeToken: player.resumeToken,
          });
          broadcastRoomState(room);
          broadcastRoomsListToLobbyWatchers();
          break;
        }
        case 'room:resume': {
          const code = sanitizeRoomCode(msg.code);
          const token = typeof msg.resumeToken === 'string' ? msg.resumeToken : '';
          if (!code || token.length < 20 || token.length > 128) {
            sendToClient(client, { type: 'room:error', message: 'No se pudo recuperar la sesión de carrera.' });
            return;
          }
          const room = rooms.get(code);
          const player = room?.players.find((entry) => entry.resumeToken === token);
          if (!room || !player) {
            sendToClient(client, { type: 'room:error', message: 'La sesión de carrera ya no está disponible.' });
            return;
          }
          player.clientId = clientId;
          player.connected = true;
          player.disconnectedAt = null;
          player.input = createEmptyInput();
          player.pendingJump = false;
          player.pendingItem = false;
          client.roomCode = code;
          if (!room.players.some((entry) => entry.connected && entry.clientId === room.hostClientId)) {
            room.hostClientId = clientId;
            player.isHost = true;
          }
          sendToClient(client, {
            type: 'room:joined',
            room: serializeRoom(room),
            yourClientId: clientId,
            yourSlot: player.slot,
            resumeToken: player.resumeToken,
          });
          broadcastRoomState(room);
          broadcastRoomsListToLobbyWatchers();
          break;
        }
        case 'room:update_settings': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.hostClientId !== clientId || room.status !== 'lobby') return;

          if (msg.customBlueprint !== undefined) {
            room.customBlueprint = sanitizeBlueprint(msg.customBlueprint);
          }
          if (typeof msg.trackId === 'string') {
            const validBuiltIn = TRACKS.some((t) => t.id === msg.trackId);
            const validCustom = room.customBlueprint && room.customBlueprint.id === msg.trackId;
            if (validBuiltIn || validCustom) room.trackId = msg.trackId;
          }
          if (msg.speedClass !== undefined) {
            room.speedClass = sanitizeSpeedClass(msg.speedClass);
          }
          if (msg.weatherMode !== undefined) {
            room.weatherMode = sanitizeWeatherMode(msg.weatherMode, room.weatherMode);
          }
          broadcastRoomState(room);
          broadcastRoomsListToLobbyWatchers();
          break;
        }
        case 'room:update_player': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.status !== 'lobby') return;
          const player = room.players.find((p) => p.clientId === clientId);
          if (!player) return;

          if (msg.presetIndex !== undefined) {
            player.presetIndex = Math.max(0, Math.min(KART_PRESETS.length - 1, Number(msg.presetIndex) || 0));
          }
          if (msg.preset !== undefined) {
            player.preset = sanitizePreset(msg.preset, player.presetIndex);
          }
          if (msg.name !== undefined) {
            player.name = sanitizeName(msg.name, player.preset.driverName);
          }
          broadcastRoomState(room);
          break;
        }
        case 'room:start':
        case 'room:restart': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.hostClientId !== clientId) return;
          startRoomRace(room);
          break;
        }
        case 'room:leave': {
          removeClientFromCurrentRoom(client, true);
          sendToClient(client, { type: 'room:left' });
          break;
        }
        case 'race:input': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.status !== 'racing') return;
          const player = room.players.find((p) => p.clientId === clientId);
          if (!player) return;
          const clean = sanitizeInput(msg.input);
          player.input = clean;
          player.smartSteering = Boolean(msg.smartSteering);
          player.autoAccelerate = Boolean(msg.autoAccelerate);
          if (clean.jumpPressed) player.pendingJump = true;
          if (clean.useItemPressed) player.pendingItem = true;
          if (clean.recoverPressed) player.pendingRecovery = true;
          break;
        }
      }
    });

    ws.on('close', () => {
      removeClientFromCurrentRoom(client, false);
      clients.delete(clientId);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Turbo Pista server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
