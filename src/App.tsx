import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CharacterEditorModal } from './components/CharacterEditorModal';
import { RaceCanvas } from './components/RaceCanvas';
import { RaceHud } from './components/RaceHud';
import { RaceModals } from './components/RaceModals';
import { TitleOverlay } from './components/TitleOverlay';
import { TrackDesignerModal } from './components/TrackDesignerModal';
import { arcadeAudio } from './game/audio';
import type {
  OnlineRoomStatePayload,
  OnlineRoomSummary,
  SharedTrackEntry,
} from './game/multiplayerTypes';
import { onlineClient } from './game/onlineClient';
import { generateRandomTrackBlueprint } from './game/trackGenerator';
import {
  buildCustomTrack,
  CUSTOM_TRACK_TEMPLATES,
  DEFAULT_ACCESSIBILITY,
  KART_PRESETS,
  TRACKS,
} from './game/tracks';
import {
  AccessibilitySettings,
  CustomTrackBlueprint,
  GamePhase,
  HudSnapshot,
  InputState,
  KartPreset,
  PlayMode,
  WeatherMode,
} from './game/types';

const DEFAULT_TRACK = TRACKS.find((track) => track.id === 'caldera-roja') ?? TRACKS[0];

const ACCESSIBILITY_STORAGE_KEY = 'turbopista_accessibility_v1';
const PRESETS_STORAGE_KEY = 'turbopista_presets_v1';
const CUSTOM_TRACK_LEGACY_KEY = 'turbopista_custom_track_v1';
const CUSTOM_TRACKS_STORAGE_KEY = 'turbopista_custom_tracks_v2';
const ONLINE_NAME_STORAGE_KEY = 'turbopista_online_name_v1';

function loadAccessibility(): AccessibilitySettings {
  try {
    const raw = window.localStorage.getItem(ACCESSIBILITY_STORAGE_KEY);
    if (!raw) return DEFAULT_ACCESSIBILITY;
    return { ...DEFAULT_ACCESSIBILITY, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_ACCESSIBILITY;
  }
}

function loadKartPresets(): KartPreset[] {
  try {
    const raw = window.localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return KART_PRESETS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== KART_PRESETS.length) {
      return KART_PRESETS;
    }
    return KART_PRESETS.map((base, idx) => ({ ...base, ...parsed[idx] }));
  } catch {
    return KART_PRESETS;
  }
}

function isValidBlueprint(bp: unknown): bp is CustomTrackBlueprint {
  return Boolean(
    bp &&
      typeof bp === 'object' &&
      typeof (bp as CustomTrackBlueprint).id === 'string' &&
      Array.isArray((bp as CustomTrackBlueprint).points) &&
      (bp as CustomTrackBlueprint).points.length >= 6 &&
      (bp as CustomTrackBlueprint).points.length <= 20,
  );
}

function loadCustomBlueprints(): CustomTrackBlueprint[] {
  try {
    const rawV2 = window.localStorage.getItem(CUSTOM_TRACKS_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      if (Array.isArray(parsed)) {
        return parsed.filter(isValidBlueprint).slice(0, 12);
      }
    }
    const rawV1 = window.localStorage.getItem(CUSTOM_TRACK_LEGACY_KEY);
    if (rawV1) {
      const parsedV1 = JSON.parse(rawV1);
      if (isValidBlueprint(parsedV1)) {
        return [parsedV1];
      }
    }
    return [];
  } catch {
    return [];
  }
}

function persistCustomBlueprints(list: CustomTrackBlueprint[]): void {
  try {
    window.localStorage.setItem(CUSTOM_TRACKS_STORAGE_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // Ignore storage quota errors
  }
}

function loadOnlineName(fallback: string): string {
  try {
    const saved = window.localStorage.getItem(ONLINE_NAME_STORAGE_KEY);
    if (saved && saved.trim().length > 0) return saved.trim().slice(0, 16);
    return fallback;
  } catch {
    return fallback;
  }
}

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  playMode: 'solo',
  countdown: 3,
  raceTime: 0,
  lap: 1,
  totalLaps: 3,
  rank: 4,
  totalKarts: 4,
  speedKmh: 0,
  item: 'none',
  itemCharges: 0,
  smartAssistActive: false,
  isBoosting: false,
  isStarred: false,
  isAirborne: false,
  driftCharge: 0,
  bestLapTime: null,
  finishTime: null,
  boostCount: 0,
  bannerText: '',
  weatherMode: 'dynamic',
  weather: 'sunny',
  gripFactor: 1,
  surfaceType: 'track',
  canRecover: false,
  standings: [],
  minimapKarts: [],
};

export default function App() {
  const urlParams = useMemo(() => {
    if (typeof window === 'undefined') return { autostart: false, roomCode: null as string | null };
    const sp = new URLSearchParams(window.location.search);
    const rawRoom = sp.get('room')?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || '';
    return {
      autostart: sp.get('autostart') === '1',
      roomCode: rawRoom.length >= 4 && rawRoom.length <= 8 ? rawRoom : null,
    };
  }, []);

  const [playMode, setPlayMode] = useState<PlayMode>(urlParams.roomCode ? 'online' : 'solo');
  const [phase, setPhase] = useState<GamePhase>(
    urlParams.autostart && !urlParams.roomCode ? 'playing' : 'title',
  );
  const [selectedTrackId, setSelectedTrackId] = useState<string>(DEFAULT_TRACK.id);
  const [selectedWeather, setSelectedWeather] = useState<WeatherMode>(DEFAULT_TRACK.defaultWeather);
  const [selectedPresetIndex, setSelectedPresetIndex] = useState<number>(0);
  const [player2PresetIndex, setPlayer2PresetIndex] = useState<number>(1);
  const [kartPresets, setKartPresets] = useState<KartPreset[]>(loadKartPresets);
  const [presetVersion, setPresetVersion] = useState<number>(1);
  const [customBlueprints, setCustomBlueprints] = useState<CustomTrackBlueprint[]>(
    loadCustomBlueprints,
  );
  const [roomCustomBlueprint, setRoomCustomBlueprint] = useState<CustomTrackBlueprint | null>(null);
  const [trackVersion, setTrackVersion] = useState<number>(1);
  const [showCharacterEditor, setShowCharacterEditor] = useState<boolean>(false);
  const [showTrackDesigner, setShowTrackDesigner] = useState<boolean>(false);
  const [raceRunId, setRaceRunId] = useState<number>(1);
  const [accessibility, setAccessibility] = useState<AccessibilitySettings>(loadAccessibility);
  const [muted, setMuted] = useState<boolean>(false);
  const [freeCameraMode, setFreeCameraMode] = useState<boolean>(false);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);

  // Online multiplayer state
  const [onlineConnected, setOnlineConnected] = useState<boolean>(false);
  const [onlineName, setOnlineName] = useState<string>(() =>
    loadOnlineName(KART_PRESETS[0].driverName),
  );
  const [onlineRooms, setOnlineRooms] = useState<OnlineRoomSummary[]>([]);
  const [sharedTracks, setSharedTracks] = useState<SharedTrackEntry[]>([]);
  const [onlineRoom, setOnlineRoom] = useState<OnlineRoomStatePayload | null>(null);
  const [onlineClientId, setOnlineClientId] = useState<string | null>(null);
  const [onlineSlot, setOnlineSlot] = useState<number | null>(null);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [publishNotice, setPublishNotice] = useState<string | null>(null);

  const onlineRoomRef = useRef<OnlineRoomStatePayload | null>(null);
  const pendingRoomJoinRef = useRef<string | null>(urlParams.roomCode);
  const phaseRef = useRef<GamePhase>(phase);
  const playModeRef = useRef<PlayMode>(playMode);
  const customBpsRef = useRef<CustomTrackBlueprint[]>(customBlueprints);
  const roomCustomBpIdRef = useRef<string | null>(roomCustomBlueprint?.id ?? null);
  const prevOnlineStatusRef = useRef<string | null>(null);
  const prevOnlineRaceTimeRef = useRef<number>(0);

  phaseRef.current = phase;
  playModeRef.current = playMode;
  customBpsRef.current = customBlueprints;
  roomCustomBpIdRef.current = roomCustomBlueprint?.id ?? null;

  const isOnlineHost = Boolean(
    onlineRoom && onlineClientId && onlineRoom.hostClientId === onlineClientId,
  );

  const tracks = useMemo(() => {
    const builtCustom = customBlueprints.map(buildCustomTrack);
    if (
      roomCustomBlueprint &&
      !customBlueprints.some((bp) => bp.id === roomCustomBlueprint.id)
    ) {
      return [...TRACKS, ...builtCustom, buildCustomTrack(roomCustomBlueprint)];
    }
    return [...TRACKS, ...builtCustom];
  }, [customBlueprints, roomCustomBlueprint]);

  const selectedCustomBlueprint = useMemo(() => {
    const targetId =
      playMode === 'online' && onlineRoom ? onlineRoom.trackId : selectedTrackId;
    const localMatch = customBlueprints.find((bp) => bp.id === targetId);
    if (localMatch) return localMatch;
    if (roomCustomBlueprint && roomCustomBlueprint.id === targetId) {
      return roomCustomBlueprint;
    }
    return null;
  }, [playMode, onlineRoom, selectedTrackId, customBlueprints, roomCustomBlueprint]);

  const canSaveRoomTrack = Boolean(
    onlineRoom?.customBlueprint &&
      !customBlueprints.some((bp) => bp.id === onlineRoom.customBlueprint!.id),
  );

  const inputRef = useRef<InputState>({
    steer: 0,
    throttle: false,
    brake: false,
    drift: false,
    useItemPressed: false,
    jumpPressed: false,
    recoverPressed: false,
  });

  const input2Ref = useRef<InputState>({
    steer: 0,
    throttle: false,
    brake: false,
    drift: false,
    useItemPressed: false,
    jumpPressed: false,
    recoverPressed: false,
  });

  const keysHeldRef = useRef<Set<string>>(new Set());

  const activeTrack = useMemo(
    () => tracks.find((t) => t.id === selectedTrackId) ?? tracks[0],
    [tracks, selectedTrackId],
  );

  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  const clearInputs = useCallback(() => {
    keysHeldRef.current.clear();
    inputRef.current.steer = 0;
    inputRef.current.throttle = false;
    inputRef.current.brake = false;
    inputRef.current.drift = false;
    inputRef.current.useItemPressed = false;
    inputRef.current.jumpPressed = false;
    inputRef.current.recoverPressed = false;
    input2Ref.current.steer = 0;
    input2Ref.current.throttle = false;
    input2Ref.current.brake = false;
    input2Ref.current.drift = false;
    input2Ref.current.useItemPressed = false;
    input2Ref.current.jumpPressed = false;
    input2Ref.current.recoverPressed = false;
  }, []);

  // Online WebSocket lifecycle
  useEffect(() => {
    onlineClient.setCallbacks({
      onConnectionChange: (connected) => {
        setOnlineConnected(connected);
        if (connected && pendingRoomJoinRef.current) {
          const code = pendingRoomJoinRef.current;
          pendingRoomJoinRef.current = null;
          // A saved session takes priority over a fresh deep-link join.
          if (onlineClient.hasResumeSessionFor(code)) return;
          const preset = kartPresets[selectedPresetIndex] ?? kartPresets[0];
          onlineClient.joinRoom({
            code,
            name: onlineName,
            presetIndex: selectedPresetIndex,
            preset,
          });
        }
      },
      onRoomsList: (rooms) => {
        setOnlineRooms(rooms);
      },
      onSharedTracksList: (list) => {
        setSharedTracks(list);
      },
      onTrackPublished: (entry) => {
        setPublishNotice(
          `¡Pista "${entry.blueprint.name}" publicada! Código: ${entry.shareCode}`,
        );
        window.setTimeout(() => setPublishNotice(null), 6000);
      },
      onJoined: (room, clientId, slot) => {
        setOnlineError(null);
        setOnlineClientId(clientId);
        setOnlineSlot(slot);
        onlineRoomRef.current = room;
        setOnlineRoom(room);
        prevOnlineStatusRef.current = room.status;
        prevOnlineRaceTimeRef.current = room.race?.raceTime ?? 0;

        if (
          room.customBlueprint &&
          !customBpsRef.current.some((bp) => bp.id === room.customBlueprint!.id) &&
          room.customBlueprint.id !== roomCustomBpIdRef.current
        ) {
          setRoomCustomBlueprint(room.customBlueprint);
          setTrackVersion((v) => v + 1);
        }
        setSelectedTrackId(room.trackId);
        setSelectedWeather(room.weatherMode);
      },
      onRoomState: (room) => {
        setOnlineError(null);
        onlineRoomRef.current = room;
        setOnlineRoom(room);

        if (
          room.customBlueprint &&
          !customBpsRef.current.some((bp) => bp.id === room.customBlueprint!.id) &&
          room.customBlueprint.id !== roomCustomBpIdRef.current
        ) {
          setRoomCustomBlueprint(room.customBlueprint);
          setTrackVersion((v) => v + 1);
        }
        setSelectedTrackId(room.trackId);
        setSelectedWeather(room.weatherMode);

        const prevStatus = prevOnlineStatusRef.current;
        const prevTime = prevOnlineRaceTimeRef.current;
        const nextTime = room.race?.raceTime ?? 0;

        if (room.status === 'racing') {
          const restarted = prevStatus === 'racing' && nextTime + 0.5 < prevTime;
          if (prevStatus !== 'racing' || restarted || phaseRef.current === 'title') {
            clearInputs();
            arcadeAudio.unlock();
            setRaceRunId((id) => id + 1);
            document.body.dataset.state = 'playing';
            setPhase('playing');
          }
        }

        prevOnlineStatusRef.current = room.status;
        prevOnlineRaceTimeRef.current = nextTime;
      },
      onLeft: () => {
        onlineRoomRef.current = null;
        setOnlineRoom(null);
        setOnlineSlot(null);
        setRoomCustomBlueprint(null);
        prevOnlineStatusRef.current = null;
        prevOnlineRaceTimeRef.current = 0;
        if (phaseRef.current !== 'title') {
          clearInputs();
          arcadeAudio.stopEngine();
          document.body.dataset.state = 'title';
          setPhase('title');
        }
      },
      onError: (message) => {
        setOnlineError(message);
      },
    });
    // Re-bind only on mount; initial auto-join uses latest state inside onConnectionChange if pending
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearInputs]);

  useEffect(() => {
    if (playMode === 'online') {
      onlineClient.connect();
    }
  }, [playMode]);

  const handleChangePlayMode = useCallback(
    (nextMode: PlayMode) => {
      if (nextMode === playMode) return;
      if (playMode === 'online' && onlineRoomRef.current) {
        onlineClient.leaveRoom();
        onlineRoomRef.current = null;
        setOnlineRoom(null);
        setOnlineSlot(null);
        setOnlineError(null);
      }
      setPlayMode(nextMode);
      if (nextMode === 'online') {
        onlineClient.connect();
        onlineClient.requestRooms();
        onlineClient.requestSharedTracks();
      }
    },
    [playMode],
  );

  const handleChangeOnlineName = useCallback(
    (name: string) => {
      const cleaned = name.slice(0, 16);
      setOnlineName(cleaned);
      try {
        window.localStorage.setItem(ONLINE_NAME_STORAGE_KEY, cleaned);
      } catch {
        // Ignore storage errors
      }
      if (onlineRoomRef.current && onlineRoomRef.current.status === 'lobby') {
        onlineClient.updatePlayer({ name: cleaned });
      }
    },
    [],
  );

  const handleChangeAccessibility = useCallback((next: AccessibilitySettings) => {
    setAccessibility(next);
    try {
      window.localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
    if (
      playModeRef.current === 'online' &&
      onlineRoomRef.current &&
      onlineRoomRef.current.status === 'lobby' &&
      onlineRoomRef.current.hostClientId === onlineClient.clientId
    ) {
      onlineClient.updateSettings({ speedClass: next.speedClass });
    }
  }, []);

  const handleSelectTrack = useCallback(
    (trackId: string) => {
      setSelectedTrackId(trackId);
      const nextTrack = tracks.find((t) => t.id === trackId);
      const nextWeather = nextTrack?.defaultWeather ?? 'dynamic';
      setSelectedWeather(nextWeather);
      if (
        playMode === 'online' &&
        onlineRoomRef.current &&
        onlineRoomRef.current.status === 'lobby' &&
        isOnlineHost
      ) {
        const bp =
          customBlueprints.find((b) => b.id === trackId) ??
          (roomCustomBlueprint?.id === trackId ? roomCustomBlueprint : null);
        onlineClient.updateSettings({
          trackId,
          customBlueprint: bp,
          weatherMode: nextWeather,
        });
      }
    },
    [playMode, isOnlineHost, customBlueprints, roomCustomBlueprint, tracks],
  );

  const handleSelectWeather = useCallback(
    (weatherMode: WeatherMode) => {
      setSelectedWeather(weatherMode);
      if (
        playMode === 'online' &&
        onlineRoomRef.current &&
        onlineRoomRef.current.status === 'lobby' &&
        isOnlineHost
      ) {
        onlineClient.updateSettings({ weatherMode });
      }
    },
    [playMode, isOnlineHost],
  );

  const handleSelectPreset = useCallback(
    (idx: number) => {
      setSelectedPresetIndex(idx);
      if (playMode === 'local' && idx === player2PresetIndex) {
        setPlayer2PresetIndex(selectedPresetIndex);
      }
      if (
        playMode === 'online' &&
        onlineRoomRef.current &&
        onlineRoomRef.current.status === 'lobby'
      ) {
        onlineClient.updatePlayer({
          presetIndex: idx,
          preset: kartPresets[idx],
        });
      }
    },
    [playMode, player2PresetIndex, selectedPresetIndex, kartPresets],
  );

  const handleSelectPlayer2Preset = useCallback(
    (idx: number) => {
      if (idx === selectedPresetIndex) {
        setSelectedPresetIndex(player2PresetIndex);
      }
      setPlayer2PresetIndex(idx);
    },
    [selectedPresetIndex, player2PresetIndex],
  );

  const handleSaveCharacter = useCallback(
    (updated: KartPreset) => {
      setKartPresets((prev) => {
        const next = prev.map((p, idx) => (idx === selectedPresetIndex ? updated : p));
        try {
          window.localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
      setPresetVersion((v) => v + 1);
      setShowCharacterEditor(false);
      if (
        playMode === 'online' &&
        onlineRoomRef.current &&
        onlineRoomRef.current.status === 'lobby'
      ) {
        onlineClient.updatePlayer({
          presetIndex: selectedPresetIndex,
          preset: updated,
        });
      }
    },
    [selectedPresetIndex, playMode],
  );

  const upsertCustomBlueprint = useCallback((blueprint: CustomTrackBlueprint) => {
    setCustomBlueprints((prev) => {
      const filtered = prev.filter((item) => item.id !== blueprint.id);
      const next = [blueprint, ...filtered].slice(0, 12);
      persistCustomBlueprints(next);
      return next;
    });
  }, []);

  const handleSaveCustomTrack = useCallback(
    (blueprint: CustomTrackBlueprint) => {
      upsertCustomBlueprint(blueprint);
      setTrackVersion((v) => v + 1);
      setSelectedTrackId(blueprint.id);
      const nextWeather = blueprint.weather ?? 'dynamic';
      setSelectedWeather(nextWeather);
      setShowTrackDesigner(false);

      if (
        playMode === 'online' &&
        onlineRoomRef.current &&
        onlineRoomRef.current.status === 'lobby' &&
        isOnlineHost
      ) {
        onlineClient.updateSettings({
          trackId: blueprint.id,
          customBlueprint: blueprint,
          weatherMode: nextWeather,
        });
      }
    },
    [playMode, isOnlineHost, upsertCustomBlueprint],
  );

  const handleSaveAndShareCustomTrack = useCallback(
    (blueprint: CustomTrackBlueprint) => {
      handleSaveCustomTrack(blueprint);
      const author = onlineName.trim() || kartPresets[selectedPresetIndex]?.driverName || 'Piloto';
      onlineClient.connect();
      onlineClient.publishTrack(blueprint, author);
      setPlayMode('online');
    },
    [handleSaveCustomTrack, onlineName, kartPresets, selectedPresetIndex],
  );

  const handleQuickRandomTrack = useCallback(() => {
    const author = onlineName.trim() || kartPresets[selectedPresetIndex]?.driverName || 'Piloto';
    const generated = generateRandomTrackBlueprint({
      biome: 'random',
      weather: 'random',
      chaosLevel: 'random',
      landscapeStyle: 'random',
      routeStyle: 'random',
      lengthPreset: (['short', 'medium', 'long', 'epic'] as const)[Math.floor(Math.random() * 4)],
      authorName: author,
    });
    handleSaveCustomTrack(generated);
  }, [onlineName, kartPresets, selectedPresetIndex, handleSaveCustomTrack]);

  const handlePublishSelectedTrack = useCallback(() => {
    if (!selectedCustomBlueprint) return;
    const author = onlineName.trim() || kartPresets[selectedPresetIndex]?.driverName || 'Piloto';
    onlineClient.publishTrack(selectedCustomBlueprint, author);
  }, [selectedCustomBlueprint, onlineName, kartPresets, selectedPresetIndex]);

  const handleImportSharedTrack = useCallback(
    (entry: SharedTrackEntry, applyToRoom = false) => {
      const imported: CustomTrackBlueprint = {
        ...entry.blueprint,
        id: entry.blueprint.id || `shared-${entry.shareCode.toLowerCase()}`,
        shareCode: entry.shareCode,
        authorName: entry.authorName,
      };
      upsertCustomBlueprint(imported);
      setTrackVersion((v) => v + 1);
      setSelectedTrackId(imported.id);
      const nextWeather = imported.weather ?? 'dynamic';
      setSelectedWeather(nextWeather);
      setPublishNotice(`Pista "${imported.name}" (${entry.shareCode}) importada a tus pistas`);
      window.setTimeout(() => setPublishNotice(null), 5000);

      if (
        applyToRoom &&
        onlineRoomRef.current &&
        onlineRoomRef.current.status === 'lobby' &&
        isOnlineHost
      ) {
        onlineClient.updateSettings({
          trackId: imported.id,
          customBlueprint: imported,
          weatherMode: nextWeather,
        });
      }
    },
    [upsertCustomBlueprint, isOnlineHost],
  );

  const handleSaveRoomTrack = useCallback(() => {
    const roomBp = onlineRoomRef.current?.customBlueprint;
    if (!roomBp) return;
    upsertCustomBlueprint(roomBp);
    setPublishNotice(`Pista "${roomBp.name}" guardada en tu colección`);
    window.setTimeout(() => setPublishNotice(null), 4000);
  }, [upsertCustomBlueprint]);

  const handleCreateOnlineRoom = useCallback(() => {
    setOnlineError(null);
    const preset = kartPresets[selectedPresetIndex] ?? kartPresets[0];
    const bp =
      customBlueprints.find((b) => b.id === selectedTrackId) ??
      (roomCustomBlueprint?.id === selectedTrackId ? roomCustomBlueprint : null);
    onlineClient.createRoom({
      name: onlineName.trim() || preset.driverName,
      presetIndex: selectedPresetIndex,
      preset,
      trackId: selectedTrackId,
      customBlueprint: bp,
      speedClass: accessibility.speedClass,
      weatherMode: selectedWeather,
    });
  }, [
    kartPresets,
    selectedPresetIndex,
    onlineName,
    selectedTrackId,
    customBlueprints,
    roomCustomBlueprint,
    accessibility.speedClass,
    selectedWeather,
  ]);

  const handleJoinOnlineRoom = useCallback(
    (code: string) => {
      setOnlineError(null);
      const preset = kartPresets[selectedPresetIndex] ?? kartPresets[0];
      onlineClient.joinRoom({
        code,
        name: onlineName.trim() || preset.driverName,
        presetIndex: selectedPresetIndex,
        preset,
      });
    },
    [kartPresets, selectedPresetIndex, onlineName],
  );

  const handleLeaveOnlineRoom = useCallback(() => {
    setOnlineError(null);
    onlineClient.leaveRoom();
    onlineRoomRef.current = null;
    setOnlineRoom(null);
    setOnlineSlot(null);
  }, []);

  const handleStartOnlineRace = useCallback(() => {
    arcadeAudio.unlock();
    onlineClient.startRace();
  }, []);

  const handleSendOnlineInput = useCallback(
    (input: InputState, smartSteering: boolean, autoAccelerate: boolean) => {
      onlineClient.sendInput(input, smartSteering, autoAccelerate);
    },
    [],
  );

  const startRace = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    clearInputs();
    arcadeAudio.unlock();
    setRaceRunId((id) => id + 1);
    document.body.dataset.state = 'playing';
    setPhase('playing');
  }, [clearInputs]);

  const restartRace = useCallback(() => {
    setFreeCameraMode(false);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (playMode === 'online') {
      if (isOnlineHost) {
        clearInputs();
        arcadeAudio.unlock();
        onlineClient.restartRace();
      }
      return;
    }
    clearInputs();
    arcadeAudio.unlock();
    setRaceRunId((id) => id + 1);
    document.body.dataset.state = 'playing';
    setPhase('playing');
  }, [clearInputs, playMode, isOnlineHost]);

  const pauseRace = useCallback(() => {
    setFreeCameraMode(false);
    clearInputs();
    arcadeAudio.stopEngine();
    document.body.dataset.state = 'paused';
    setPhase('paused');
  }, [clearInputs]);

  const resumeRace = useCallback(() => {
    setFreeCameraMode(false);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    clearInputs();
    document.body.dataset.state = 'playing';
    setPhase('playing');
  }, [clearInputs]);

  const backToTitle = useCallback(() => {
    setFreeCameraMode(false);
    clearInputs();
    arcadeAudio.stopEngine();
    if (playMode === 'online' && onlineRoomRef.current) {
      onlineClient.leaveRoom();
      onlineRoomRef.current = null;
      setOnlineRoom(null);
      setOnlineSlot(null);
    }
    document.body.dataset.state = 'title';
    setPhase('title');
  }, [clearInputs, playMode]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      arcadeAudio.setMuted(next);
      return next;
    });
  }, []);

  const toggleFreeCameraMode = useCallback(() => {
    clearInputs();
    setFreeCameraMode((prev) => !prev);
  }, [clearInputs]);

  const toggleCameraMode = useCallback(() => {
    setAccessibility((prev) => {
      const next: AccessibilitySettings = {
        ...prev,
        cameraMode: prev.cameraMode === 'first_person' ? 'chase' : 'first_person',
      };
      try {
        localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleFinishRace = useCallback(
    (finalSnapshot: HudSnapshot) => {
      setFreeCameraMode(false);
      clearInputs();
      setHud(finalSnapshot);
      document.body.dataset.state = 'gameover';
      setPhase('gameover');
    },
    [clearInputs],
  );

  // Keyboard + standard Gamepad API input. Gamepads are polled because browsers
  // do not emit reliable change events for analog axes and trigger buttons.
  useEffect(() => {
    const previousButtons: boolean[][] = [[], []];
    const readGamepad = (index: number): Gamepad | null => {
      if (typeof navigator.getGamepads !== 'function') return null;
      return navigator.getGamepads()[index] ?? null;
    };
    const axisValue = (value: number | undefined) => {
      const raw = Number.isFinite(value) ? value ?? 0 : 0;
      const deadzone = 0.16;
      if (Math.abs(raw) <= deadzone) return 0;
      return Math.sign(raw) * ((Math.abs(raw) - deadzone) / (1 - deadzone));
    };
    const buttonDown = (pad: Gamepad, index: number) =>
      Boolean(pad.buttons[index]?.pressed || (pad.buttons[index]?.value ?? 0) > 0.55);

    const syncKeysToInput = () => {
      const held = keysHeldRef.current;
      const p1Pad = readGamepad(0);
      const p2Pad = playMode === 'local' ? readGamepad(1) : null;
      const p1Left = playMode === 'local' ? held.has('KeyA') : held.has('ArrowLeft') || held.has('KeyA');
      const p1Right = playMode === 'local' ? held.has('KeyD') : held.has('ArrowRight') || held.has('KeyD');
      const p1KeyboardSteer = (p1Right ? 1 : 0) - (p1Left ? 1 : 0);
      inputRef.current.steer = p1Pad && Math.abs(axisValue(p1Pad.axes[0])) > 0
        ? axisValue(p1Pad.axes[0]) : p1KeyboardSteer;
      inputRef.current.throttle = held.has('KeyW') || (playMode !== 'local' && held.has('ArrowUp')) || Boolean(p1Pad && (buttonDown(p1Pad, 0) || (p1Pad.buttons[7]?.value ?? 0) > 0.2));
      inputRef.current.brake = held.has('KeyS') || (playMode !== 'local' && held.has('ArrowDown')) || Boolean(p1Pad && (buttonDown(p1Pad, 1) || (p1Pad.buttons[6]?.value ?? 0) > 0.2));
      inputRef.current.drift = held.has('ShiftLeft') || (playMode !== 'local' && held.has('ShiftRight')) || Boolean(p1Pad && buttonDown(p1Pad, 4));

      if (p1Pad) {
        const item = buttonDown(p1Pad, 2);
        const jump = buttonDown(p1Pad, 3);
        if (item && !previousButtons[0][2]) inputRef.current.useItemPressed = true;
        if (jump && !previousButtons[0][3]) inputRef.current.jumpPressed = true;
        previousButtons[0][2] = item;
        previousButtons[0][3] = jump;
      } else {
        previousButtons[0][2] = false;
        previousButtons[0][3] = false;
      }

      if (playMode === 'local') {
        const p2Left = held.has('ArrowLeft');
        const p2Right = held.has('ArrowRight');
        const p2KeyboardSteer = (p2Right ? 1 : 0) - (p2Left ? 1 : 0);
        input2Ref.current.steer = p2Pad && Math.abs(axisValue(p2Pad.axes[0])) > 0
          ? axisValue(p2Pad.axes[0]) : p2KeyboardSteer;
        input2Ref.current.throttle = held.has('ArrowUp') || Boolean(p2Pad && (buttonDown(p2Pad, 0) || (p2Pad.buttons[7]?.value ?? 0) > 0.2));
        input2Ref.current.brake = held.has('ArrowDown') || Boolean(p2Pad && (buttonDown(p2Pad, 1) || (p2Pad.buttons[6]?.value ?? 0) > 0.2));
        input2Ref.current.drift = held.has('ShiftRight') || Boolean(p2Pad && buttonDown(p2Pad, 4));
        if (p2Pad) {
          const item = buttonDown(p2Pad, 2);
          const jump = buttonDown(p2Pad, 3);
          if (item && !previousButtons[1][2]) input2Ref.current.useItemPressed = true;
          if (jump && !previousButtons[1][3]) input2Ref.current.jumpPressed = true;
          previousButtons[1][2] = item;
          previousButtons[1][3] = jump;
        } else {
          previousButtons[1][2] = false;
          previousButtons[1][3] = false;
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (showCharacterEditor || showTrackDesigner) {
        if (e.code === 'Escape') {
          setShowCharacterEditor(false);
          setShowTrackDesigner(false);
        }
        return;
      }

      if (phase === 'title') {
        if (playMode !== 'online' && (e.code === 'Enter' || e.code === 'Space')) {
          e.preventDefault();
          startRace();
        }
        return;
      }

      if (freeCameraMode) {
        if ((e.code === 'Escape' || e.code === 'KeyF') && !e.repeat) {
          e.preventDefault();
          setFreeCameraMode(false);
          clearInputs();
        } else if (
          e.code.startsWith('Arrow') ||
          ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'].includes(e.code)
        ) {
          e.preventDefault();
        }
        return;
      }

      if (e.code === 'KeyF' && !e.repeat && phase === 'playing') {
        e.preventDefault();
        toggleFreeCameraMode();
        return;
      }

      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (!e.repeat) {
          e.preventDefault();
          if (phase === 'playing') pauseRace();
          else if (phase === 'paused') resumeRace();
        }
        return;
      }

      if (e.code === 'KeyM' && !e.repeat) {
        toggleMute();
        return;
      }

      if ((e.code === 'KeyC' || e.code === 'KeyV') && !e.repeat && phase === 'playing') {
        toggleCameraMode();
        return;
      }

      if (
        e.code === 'KeyR' &&
        !e.repeat &&
        (phase === 'playing' || phase === 'paused') &&
        (playMode !== 'online' || isOnlineHost)
      ) {
        restartRace();
        return;
      }

      if (phase !== 'playing') return;

      if (
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }

      if (playMode === 'local') {
        if (e.code === 'Space' && !e.repeat) {
          inputRef.current.useItemPressed = true;
        }
        if (e.code === 'KeyE' && !e.repeat) {
          inputRef.current.jumpPressed = true;
        }
        if (e.code === 'KeyL' && !e.repeat) {
          input2Ref.current.useItemPressed = true;
        }
        if (e.code === 'KeyK' && !e.repeat) {
          input2Ref.current.jumpPressed = true;
        }
      } else {
        if (e.code === 'Space' && !e.repeat) {
          inputRef.current.useItemPressed = true;
        }
        if ((e.code === 'KeyJ' || e.code === 'KeyE') && !e.repeat) {
          inputRef.current.jumpPressed = true;
        }
      }

      keysHeldRef.current.add(e.code);
      syncKeysToInput();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysHeldRef.current.delete(e.code);
      syncKeysToInput();
    };

    const onBlurOrHidden = () => {
      clearInputs();
    };

    let pollFrame = 0;
    let active = true;
    let hadConnectedGamepad = false;
    const pollGamepads = () => {
      if (!active) return;
      const pads = typeof navigator.getGamepads === 'function'
        ? navigator.getGamepads()
        : [];
      const hasConnectedGamepad = Array.from(pads).some((pad) => pad !== null);
      // Do not overwrite touch steering every frame on devices without a gamepad.
      // After a pad disconnects, sync once to release any stale analog/button state.
      if (phase === 'playing' && (hasConnectedGamepad || hadConnectedGamepad)) {
        syncKeysToInput();
      }
      hadConnectedGamepad = hasConnectedGamepad;
      pollFrame = window.requestAnimationFrame(pollGamepads);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlurOrHidden);
    document.addEventListener('visibilitychange', onBlurOrHidden);
    pollFrame = window.requestAnimationFrame(pollGamepads);

    return () => {
      active = false;
      window.cancelAnimationFrame(pollFrame);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlurOrHidden);
      document.removeEventListener('visibilitychange', onBlurOrHidden);
    };
  }, [
    phase,
    playMode,
    isOnlineHost,
    showCharacterEditor,
    showTrackDesigner,
    startRace,
    pauseRace,
    resumeRace,
    restartRace,
    toggleMute,
    toggleCameraMode,
    toggleFreeCameraMode,
    freeCameraMode,
    clearInputs,
  ]);

  return (
    <main className="relative w-full h-full overflow-hidden bg-slate-950">
      <RaceCanvas
        phase={phase}
        playMode={playMode}
        tracks={tracks}
        trackId={selectedTrackId}
        trackVersion={trackVersion}
        weatherMode={selectedWeather}
        kartPresets={kartPresets}
        presetVersion={presetVersion}
        playerPresetIndex={selectedPresetIndex}
        player2PresetIndex={player2PresetIndex}
        raceRunId={raceRunId}
        accessibility={accessibility}
        freeCameraMode={freeCameraMode}
        inputRef={inputRef}
        input2Ref={input2Ref}
        onlineRoomRef={onlineRoomRef}
        onlineSlot={onlineSlot}
        onSendOnlineInput={handleSendOnlineInput}
        onHudUpdate={setHud}
        onFinishRace={handleFinishRace}
      />

      {phase === 'title' && (
        <TitleOverlay
          playMode={playMode}
          onChangePlayMode={handleChangePlayMode}
          tracks={tracks}
          selectedTrackId={selectedTrackId}
          onSelectTrack={handleSelectTrack}
          selectedWeather={selectedWeather}
          onSelectWeather={handleSelectWeather}
          kartPresets={kartPresets}
          selectedPresetIndex={selectedPresetIndex}
          onSelectPreset={handleSelectPreset}
          player2PresetIndex={player2PresetIndex}
          onSelectPlayer2Preset={handleSelectPlayer2Preset}
          accessibility={accessibility}
          onChangeAccessibility={handleChangeAccessibility}
          onOpenTrackDesigner={() => setShowTrackDesigner(true)}
          onQuickRandomTrack={handleQuickRandomTrack}
          onOpenCharacterEditor={() => setShowCharacterEditor(true)}
          onStartRace={startRace}
          onlineConnected={onlineConnected}
          onlineName={onlineName}
          onChangeOnlineName={handleChangeOnlineName}
          onlineRooms={onlineRooms}
          sharedTracks={sharedTracks}
          onlineRoom={onlineRoom}
          onlineClientId={onlineClientId}
          onlineError={onlineError}
          publishNotice={publishNotice}
          selectedCustomBlueprint={selectedCustomBlueprint}
          canSaveRoomTrack={canSaveRoomTrack}
          onRefreshRooms={() => {
            onlineClient.requestRooms();
            onlineClient.requestSharedTracks();
          }}
          onCreateOnlineRoom={handleCreateOnlineRoom}
          onJoinOnlineRoom={handleJoinOnlineRoom}
          onLeaveOnlineRoom={handleLeaveOnlineRoom}
          onStartOnlineRace={handleStartOnlineRace}
          onPublishSelectedTrack={handlePublishSelectedTrack}
          onImportSharedTrack={handleImportSharedTrack}
          onSaveRoomTrack={handleSaveRoomTrack}
        />
      )}

      {phase === 'title' && showCharacterEditor && (
        <CharacterEditorModal
          preset={kartPresets[selectedPresetIndex] ?? kartPresets[0]}
          onSave={handleSaveCharacter}
          onClose={() => setShowCharacterEditor(false)}
        />
      )}

      {phase === 'title' && showTrackDesigner && (
        <TrackDesignerModal
          initialBlueprint={
            selectedCustomBlueprint ?? customBlueprints[0] ?? CUSTOM_TRACK_TEMPLATES[0].blueprint
          }
          authorName={onlineName.trim() || kartPresets[selectedPresetIndex]?.driverName}
          onSave={handleSaveCustomTrack}
          onSaveAndShare={handleSaveAndShareCustomTrack}
          onClose={() => setShowTrackDesigner(false)}
        />
      )}

      {phase === 'playing' && (
        <RaceHud
          hud={hud}
          track={activeTrack}
          accessibility={accessibility}
          muted={muted}
          freeCameraMode={freeCameraMode}
          inputRef={inputRef}
          input2Ref={input2Ref}
          onlineRoomCode={playMode === 'online' ? onlineRoom?.code ?? null : null}
          canRestart={playMode !== 'online' || isOnlineHost}
          onToggleMute={toggleMute}
          onToggleCamera={toggleCameraMode}
          onToggleFreeCamera={toggleFreeCameraMode}
          onPause={pauseRace}
          onRestart={restartRace}
        />
      )}

      {(phase === 'paused' || phase === 'gameover') && (
        <RaceModals
          phase={phase}
          playMode={playMode}
          hud={hud}
          accessibility={accessibility}
          isOnlineHost={isOnlineHost}
          onlineRoomCode={playMode === 'online' ? onlineRoom?.code ?? null : null}
          onChangeAccessibility={handleChangeAccessibility}
          onResume={resumeRace}
          onRestart={restartRace}
          onBackToTitle={backToTitle}
        />
      )}
    </main>
  );
}
