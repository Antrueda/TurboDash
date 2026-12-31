import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CloudFog,
  CloudRain,
  Dices,
  Flame,
  Globe,
  Pencil,
  Play,
  Route,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User,
  Users,
} from 'lucide-react';
import type {
  OnlineRoomStatePayload,
  OnlineRoomSummary,
  SharedTrackEntry,
} from '../game/multiplayerTypes';
import type {
  AccessibilitySettings,
  CustomTrackBlueprint,
  KartPreset,
  PlayMode,
  TrackDef,
  WeatherMode,
} from '../game/types';
import { getChaosLabel, WEATHER_MODE_OPTIONS } from '../game/weather';
import { AccessibilityPanel } from './AccessibilityPanel';
import { OnlineLobbyPanel } from './OnlineLobbyPanel';

interface TitleOverlayProps {
  playMode: PlayMode;
  onChangePlayMode: (mode: PlayMode) => void;
  tracks: TrackDef[];
  selectedTrackId: string;
  onSelectTrack: (id: string) => void;
  selectedWeather: WeatherMode;
  onSelectWeather: (weather: WeatherMode) => void;
  kartPresets: KartPreset[];
  selectedPresetIndex: number;
  onSelectPreset: (idx: number) => void;
  player2PresetIndex: number;
  onSelectPlayer2Preset: (idx: number) => void;
  accessibility: AccessibilitySettings;
  onChangeAccessibility: (next: AccessibilitySettings) => void;
  onOpenTrackDesigner: () => void;
  onQuickRandomTrack: () => void;
  onOpenCharacterEditor: () => void;
  onStartRace: () => void;
  // Online lobby props
  onlineConnected: boolean;
  onlineName: string;
  onChangeOnlineName: (name: string) => void;
  onlineRooms: OnlineRoomSummary[];
  sharedTracks: SharedTrackEntry[];
  onlineRoom: OnlineRoomStatePayload | null;
  onlineClientId: string | null;
  onlineError: string | null;
  publishNotice: string | null;
  selectedCustomBlueprint: CustomTrackBlueprint | null;
  canSaveRoomTrack: boolean;
  onRefreshRooms: () => void;
  onCreateOnlineRoom: () => void;
  onJoinOnlineRoom: (code: string) => void;
  onLeaveOnlineRoom: () => void;
  onStartOnlineRace: () => void;
  onPublishSelectedTrack: () => void;
  onImportSharedTrack: (entry: SharedTrackEntry, applyToRoom?: boolean) => void;
  onSaveRoomTrack: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  playMode,
  onChangePlayMode,
  tracks,
  selectedTrackId,
  onSelectTrack,
  selectedWeather,
  onSelectWeather,
  kartPresets,
  selectedPresetIndex,
  onSelectPreset,
  player2PresetIndex,
  onSelectPlayer2Preset,
  accessibility,
  onChangeAccessibility,
  onOpenTrackDesigner,
  onQuickRandomTrack,
  onOpenCharacterEditor,
  onStartRace,
  onlineConnected,
  onlineName,
  onChangeOnlineName,
  onlineRooms,
  sharedTracks,
  onlineRoom,
  onlineClientId,
  onlineError,
  publishNotice,
  selectedCustomBlueprint,
  canSaveRoomTrack,
  onRefreshRooms,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onLeaveOnlineRoom,
  onStartOnlineRace,
  onPublishSelectedTrack,
  onImportSharedTrack,
  onSaveRoomTrack,
}) => {
  const [showAccessibility, setShowAccessibility] = useState(false);

  const inOnlineRoom = playMode === 'online' && onlineRoom !== null;
  const isOnlineHost = Boolean(
    onlineRoom && onlineClientId && onlineRoom.hostClientId === onlineClientId,
  );
  const effectiveTrackId =
    inOnlineRoom && onlineRoom ? onlineRoom.trackId : selectedTrackId;
  const effectiveWeather =
    inOnlineRoom && onlineRoom ? onlineRoom.weatherMode : selectedWeather;

  const activeTrack = tracks.find((t) => t.id === effectiveTrackId) ?? tracks[0];
  const isNightSky = activeTrack?.biome === 'starry_night';

  const activeAssists: string[] = [];
  if (accessibility.smartSteering) activeAssists.push('Volante Inteligente');
  if (accessibility.autoAccelerate) activeAssists.push('Auto-Aceleración');
  activeAssists.push(accessibility.speedClass);

  return (
    <div data-testid="title-overlay" className="fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-8 pointer-events-none">
      <div className="w-full max-w-xl pointer-events-auto space-y-3.5 max-h-[calc(100dvh-8rem)] overflow-y-auto overscroll-contain pr-0.5 pb-1">
        {/* Custom Inline SVG Arcade Racing Emblem */}
        <div className="inline-block">
          <svg
            viewBox="0 0 420 96"
            className="w-64 sm:w-96 h-auto drop-shadow-[0_6px_0_rgba(15,23,42,0.85)]"
            aria-label="Turbo Pista"
            role="img"
          >
            <polygon
              points="18,12 406,4 390,82 6,90"
              fill="#0f172a"
              stroke="#ff5a00"
              strokeWidth="5"
            />
            <polygon points="24,18 396,10 388,36 16,44" fill="#ff5a00" />
            <polygon points="15,47 386,39 382,74 12,82" fill="#0284c7" />
            <rect x="26" y="20" width="12" height="10" fill="#ffffff" />
            <rect x="38" y="30" width="12" height="10" fill="#ffffff" />
            <text
              x="212"
              y="58"
              textAnchor="middle"
              fill="#ffffff"
              fontFamily="Archivo, sans-serif"
              fontWeight="900"
              fontStyle="italic"
              fontSize="44"
              letterSpacing="2"
              stroke="#0f172a"
              strokeWidth="7"
              paintOrder="stroke fill"
            >
              TURBO PISTA
            </text>
          </svg>
          <p
            className={`mt-1 text-sm sm:text-base font-extrabold ${
              isNightSky
                ? 'text-amber-100 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]'
                : 'text-slate-900'
            }`}
          >
            Cinco biomas · Selva, caldera, nieve, costa y noche estelar
          </p>
          <p className="mt-1 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-400">
            Assets CC0 de Poly Haven
          </p>
        </div>

        {/* Main Setup Panel */}
        <div className="bg-slate-950/92 border-2 border-slate-700/80 rounded-2xl p-4 sm:p-5 shadow-2xl space-y-3.5">
          {/* Play Mode Segmented Switch */}
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Modo de Juego
            </div>
            <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label="Modo de juego">
              {(
                [
                  { id: 'solo', label: '1 Jugador', Icon: User },
                  { id: 'local', label: '2P Local', Icon: Users },
                  { id: 'online', label: 'Online', Icon: Globe },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = playMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onChangePlayMode(id)}
                    className={`py-2 px-2.5 rounded-xl border-2 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                      active
                        ? 'bg-sky-600 border-white text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Track Selection */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
              <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                1. Elige tu pista ({tracks.length})
              </div>
              <div className="flex items-center gap-1.5">
                {selectedCustomBlueprint && (
                  <button
                    type="button"
                    onClick={onPublishSelectedTrack}
                    disabled={inOnlineRoom && !isOnlineHost}
                    title="Compartir pista en línea"
                    className="px-2 py-1.5 rounded-lg bg-sky-900 hover:bg-sky-800 disabled:opacity-45 border border-sky-400/60 text-sky-200 text-xs font-bold inline-flex items-center gap-1 transition-colors"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Compartir</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="quick-random-track"
                  onClick={onQuickRandomTrack}
                  disabled={inOnlineRoom && !isOnlineHost}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-45 border border-amber-400/70 text-amber-200 text-xs font-bold inline-flex items-center gap-1 transition-colors"
                >
                  <Dices className="w-3.5 h-3.5" />
                  <span>Aleatoria</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenTrackDesigner}
                  disabled={inOnlineRoom && !isOnlineHost}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 border border-amber-400/60 text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <Route className="w-3.5 h-3.5" />
                  <span>Crear Pista</span>
                </button>
              </div>
            </div>
            <div
              data-testid="track-list-grid"
              className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-0.5"
            >
              {tracks.map((track) => {
                const active = track.id === effectiveTrackId;
                const chaos = track.chaosLevel ?? 'calm';
                return (
                  <button
                    key={track.id}
                    type="button"
                    data-track-id={track.id}
                    disabled={inOnlineRoom && !isOnlineHost}
                    onClick={() => onSelectTrack(track.id)}
                    className={`px-3 py-2 rounded-xl border-2 text-left transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                      active
                        ? 'bg-orange-600 border-amber-300 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="font-display font-extrabold text-sm leading-tight truncate">
                        {track.name}
                      </div>
                      {chaos !== 'calm' && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-black shrink-0 inline-flex items-center gap-0.5 ${
                            chaos === 'extreme'
                              ? 'bg-rose-950/90 text-rose-200 border border-rose-400/60'
                              : 'bg-amber-950/90 text-amber-200 border border-amber-400/60'
                          }`}
                        >
                          <Flame className="w-2.5 h-2.5" />
                          <span>{getChaosLabel(chaos)}</span>
                        </span>
                      )}
                    </div>
                    <div
                      className={`text-[11px] mt-0.5 leading-snug truncate ${
                        active ? 'text-orange-100' : 'text-slate-400'
                      }`}
                    >
                      {track.subtitle}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <span className="rounded bg-slate-950/70 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-cyan-200">
                        {track.biome === 'coastal_day' ? 'Costa' :
                          track.biome === 'starry_night' ? 'Noche estelar' :
                          track.biome === 'volcanic_dusk' ? 'Volcánico' :
                          track.biome === 'alpine_snow' ? 'Alpino' : 'Tropical'}
                      </span>
                      <span className="rounded bg-slate-950/70 px-1.5 py-0.5 text-[9px] font-bold text-violet-200">
                        {track.routeStyle === 'mountain' ? 'Montaña' :
                          track.routeStyle === 'spiral' ? 'Espiral' :
                          track.routeStyle === 'underground' ? 'Subterráneo' :
                          track.routeStyle === 'hybrid' ? 'Híbrido' : 'Clásico'}
                      </span>
                      {(track.tunnels?.length ?? 0) > 0 && (
                        <span className="rounded bg-violet-950/80 px-1.5 py-0.5 text-[9px] font-bold text-violet-200">
                          {track.tunnels?.length} túnel(es)
                        </span>
                      )}
                      {(track.jumpGates?.length ?? 0) > 0 && (
                        <span className="rounded bg-rose-950/80 px-1.5 py-0.5 text-[9px] font-bold text-rose-200">
                          {track.jumpGates?.length} salto(s)
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Weather Condition Selector */}
            <div className="mt-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Clima y adherencia
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {WEATHER_MODE_OPTIONS.map((wOpt) => {
                  const active = wOpt.id === effectiveWeather;
                  const WIcon =
                    wOpt.id === 'rain'
                      ? CloudRain
                      : wOpt.id === 'fog'
                      ? CloudFog
                      : wOpt.id === 'sunny'
                      ? Sun
                      : Sparkles;
                  return (
                    <button
                      key={wOpt.id}
                      type="button"
                      data-weather={wOpt.id}
                      disabled={inOnlineRoom && !isOnlineHost}
                      onClick={() => onSelectWeather(wOpt.id)}
                      className={`px-2.5 py-1.5 rounded-xl border text-left transition-colors disabled:opacity-60 flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                        active
                          ? 'bg-sky-700 border-white text-white'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <WIcon className="w-4 h-4 shrink-0 text-amber-300" />
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold leading-tight truncate">
                          {wOpt.label}
                        </div>
                        <div className="text-[10px] text-slate-300 leading-tight truncate">
                          {wOpt.shortDesc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Kart / Racer Selection */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="text-xs font-bold uppercase tracking-wider text-sky-400">
                {playMode === 'local' ? '2. Jugador 1 (WASD)' : '2. Elige tu piloto'}
              </div>
              <button
                type="button"
                onClick={onOpenCharacterEditor}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-sky-400/60 text-sky-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Editar Piloto</span>
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {kartPresets.map((preset, idx) => {
                const active = idx === selectedPresetIndex;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`kart-preset-${preset.id}`}
                    data-kart-body-style={preset.bodyStyle}
                    onClick={() => onSelectPreset(idx)}
                    className={`px-2.5 py-2 rounded-xl border-2 flex items-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                      active
                        ? 'bg-sky-700 border-white text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-slate-500'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-5 h-5 rounded-md shrink-0 border border-white/50"
                      style={{ backgroundColor: preset.bodyColor }}
                    />
                    <div className="min-w-0 text-left">
                      <div className="text-xs font-extrabold truncate">{preset.driverName}</div>
                      <div className="text-[11px] text-slate-300 truncate">{preset.name}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {playMode === 'local' && (
              <div className="mt-2.5 pt-2.5 border-t border-slate-800">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-300 mb-1.5">
                  Jugador 2 (Flechas)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {kartPresets.map((preset, idx) => {
                    const active = idx === player2PresetIndex;
                    return (
                      <button
                        key={`p2-${preset.id}`}
                        type="button"
                        onClick={() => onSelectPlayer2Preset(idx)}
                        className={`px-2.5 py-2 rounded-xl border-2 flex items-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                          active
                            ? 'bg-amber-600 border-white text-white'
                            : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-slate-500'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="w-5 h-5 rounded-md shrink-0 border border-white/50"
                          style={{ backgroundColor: preset.bodyColor }}
                        />
                        <div className="min-w-0 text-left">
                          <div className="text-xs font-extrabold truncate">{preset.driverName}</div>
                          <div className="text-[11px] text-slate-200 truncate">{preset.name}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {playMode === 'online' && (
            <OnlineLobbyPanel
              connected={onlineConnected}
              playerName={onlineName}
              onChangePlayerName={onChangeOnlineName}
              rooms={onlineRooms}
              sharedTracks={sharedTracks}
              currentRoom={onlineRoom}
              myClientId={onlineClientId}
              errorMessage={onlineError}
              publishNotice={publishNotice}
              tracks={tracks}
              selectedCustomBlueprint={selectedCustomBlueprint}
              canSaveRoomTrack={canSaveRoomTrack}
              onRefreshRooms={onRefreshRooms}
              onCreateRoom={onCreateOnlineRoom}
              onJoinRoom={onJoinOnlineRoom}
              onLeaveRoom={onLeaveOnlineRoom}
              onStartOnlineRace={onStartOnlineRace}
              onPublishSelectedTrack={onPublishSelectedTrack}
              onImportSharedTrack={onImportSharedTrack}
              onSaveRoomTrack={onSaveRoomTrack}
            />
          )}

          {/* Accessibility Quick Toggle & Drawer */}
          <div className="border-t border-slate-800 pt-2.5">
            <button
              type="button"
              onClick={() => setShowAccessibility((v) => !v)}
              aria-expanded={showAccessibility}
              className="w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-left transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <SlidersHorizontal className="w-4 h-4 text-sky-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white leading-tight">
                    Accesibilidad y Ayudas
                  </div>
                  <div className="text-xs text-slate-300 truncate">
                    {activeAssists.join(' · ')}
                  </div>
                </div>
              </div>
              {showAccessibility ? (
                <ChevronUp className="w-4 h-4 text-slate-300 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-300 shrink-0" />
              )}
            </button>

            {showAccessibility && (
              <div className="mt-2.5 max-h-56 overflow-y-auto pr-1">
                <AccessibilityPanel
                  settings={accessibility}
                  onChange={onChangeAccessibility}
                  compact
                />
              </div>
            )}
          </div>

          {/* Primary Start CTA (Solo & Local 2P) */}
          {playMode !== 'online' && (
            <button
              type="button"
              data-testid="start-race"
              data-start="true"
              onClick={onStartRace}
              className="sticky bottom-0 z-10 w-full py-3.5 px-6 rounded-xl bg-orange-500 hover:bg-orange-400 active:translate-y-0.5 text-white font-display font-black text-lg tracking-wide flex items-center justify-center gap-2.5 shadow-[0_4px_0_#9a3412,0_-12px_24px_rgba(2,6,23,0.85)] transition-all focus-visible:outline-2 focus-visible:outline-white"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>{playMode === 'local' ? '¡CORRER 2 JUGADORES!' : '¡A CORRER!'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Flat borderless inline control hint */}
      <div
        className={`pointer-events-none text-xs sm:text-sm font-bold self-start ${
          isNightSky
            ? 'text-slate-100 [text-shadow:0_2px_6px_rgba(0,0,0,0.95)]'
            : 'text-slate-900'
        }`}
      >
        {playMode === 'local'
          ? 'J1 (Izq): WASD · E: Saltar · Espacio: Objeto  |  J2 (Der): Flechas · K: Saltar · L: Objeto'
          : 'Táctil: Botones o deslizar · Teclado: Flechas / WASD · Espacio: Objeto · J: Saltar · P: Pausa'}
      </div>
    </div>
  );
};
