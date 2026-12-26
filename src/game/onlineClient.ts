import type {
  ClientWsMessage,
  OnlineRoomStatePayload,
  OnlineRoomSummary,
  ServerWsMessage,
  SharedTrackEntry,
} from './multiplayerTypes';
import type { CustomTrackBlueprint, InputState, KartPreset, SpeedClass, WeatherMode } from './types';

export interface OnlineClientCallbacks {
  onConnectionChange?: (connected: boolean) => void;
  onRoomsList?: (rooms: OnlineRoomSummary[]) => void;
  onSharedTracksList?: (tracks: SharedTrackEntry[]) => void;
  onTrackPublished?: (entry: SharedTrackEntry) => void;
  onJoined?: (room: OnlineRoomStatePayload, clientId: string, slot: number) => void;
  onRoomState?: (room: OnlineRoomStatePayload) => void;
  onLeft?: () => void;
  onError?: (message: string) => void;
}

class OnlineRaceClient {
  private ws: WebSocket | null = null;
  private callbacks: OnlineClientCallbacks = {};
  private reconnectTimer: number | null = null;
  private shouldKeepConnected = false;
  private pendingQueue: ClientWsMessage[] = [];
  public clientId: string | null = null;

  setCallbacks(cb: OnlineClientCallbacks) {
    this.callbacks = cb;
  }

  connect() {
    this.shouldKeepConnected = true;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/race`);
    this.ws = ws;

    ws.onopen = () => {
      this.callbacks.onConnectionChange?.(true);
      while (this.pendingQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
        const msg = this.pendingQueue.shift()!;
        ws.send(JSON.stringify(msg));
      }
      this.send({ type: 'rooms:list' });
      this.send({ type: 'tracks:list' });
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerWsMessage;
        switch (msg.type) {
          case 'welcome':
            this.clientId = msg.clientId;
            break;
          case 'rooms:list':
            this.callbacks.onRoomsList?.(msg.rooms);
            break;
          case 'tracks:list':
            this.callbacks.onSharedTracksList?.(msg.tracks);
            break;
          case 'tracks:published':
            this.callbacks.onTrackPublished?.(msg.entry);
            break;
          case 'room:joined':
            this.clientId = msg.yourClientId;
            this.callbacks.onJoined?.(msg.room, msg.yourClientId, msg.yourSlot);
            break;
          case 'room:state':
            this.callbacks.onRoomState?.(msg.room);
            break;
          case 'room:left':
            this.callbacks.onLeft?.();
            break;
          case 'room:error':
            this.callbacks.onError?.(msg.message);
            break;
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      this.ws = null;
      this.callbacks.onConnectionChange?.(false);
      if (this.shouldKeepConnected && this.reconnectTimer === null) {
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          if (this.shouldKeepConnected) this.connect();
        }, 1500);
      }
    };
  }

  disconnect() {
    this.shouldKeepConnected = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.pendingQueue = [];
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private send(msg: ClientWsMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else {
      if (msg.type !== 'race:input') {
        this.pendingQueue.push(msg);
      }
      this.connect();
    }
  }

  requestRooms() {
    this.send({ type: 'rooms:list' });
  }

  requestSharedTracks() {
    this.send({ type: 'tracks:list' });
  }

  publishTrack(blueprint: CustomTrackBlueprint, authorName: string) {
    this.send({ type: 'tracks:publish', blueprint, authorName });
  }

  createRoom(params: {
    name: string;
    presetIndex: number;
    preset: KartPreset;
    trackId: string;
    customBlueprint: CustomTrackBlueprint | null;
    speedClass: SpeedClass;
    weatherMode: WeatherMode;
  }) {
    this.send({ type: 'room:create', ...params });
  }

  joinRoom(params: {
    code: string;
    name: string;
    presetIndex: number;
    preset: KartPreset;
  }) {
    this.send({ type: 'room:join', ...params });
  }

  updateSettings(params: {
    trackId?: string;
    customBlueprint?: CustomTrackBlueprint | null;
    speedClass?: SpeedClass;
    weatherMode?: WeatherMode;
  }) {
    this.send({ type: 'room:update_settings', ...params });
  }

  updatePlayer(params: { name?: string; presetIndex?: number; preset?: KartPreset }) {
    this.send({ type: 'room:update_player', ...params });
  }

  startRace() {
    this.send({ type: 'room:start' });
  }

  restartRace() {
    this.send({ type: 'room:restart' });
  }

  leaveRoom() {
    this.send({ type: 'room:leave' });
  }

  sendInput(input: InputState, smartSteering: boolean, autoAccelerate: boolean) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'race:input',
          input,
          smartSteering,
          autoAccelerate,
        } satisfies ClientWsMessage),
      );
    }
  }
}

export const onlineClient = new OnlineRaceClient();
