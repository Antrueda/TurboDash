import React, { useState } from 'react';
import {
  ArrowRight,
  BookmarkPlus,
  Check,
  Copy,
  Crown,
  Download,
  Globe,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  Share2,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  OnlineRoomStatePayload,
  OnlineRoomSummary,
  SharedTrackEntry,
} from '../game/multiplayerTypes';
import type { CustomTrackBlueprint, TrackDef } from '../game/types';
import { getChaosLabel, WEATHER_MODE_OPTIONS } from '../game/weather';

interface OnlineLobbyPanelProps {
  connected: boolean;
  playerName: string;
  onChangePlayerName: (name: string) => void;
  rooms: OnlineRoomSummary[];
  sharedTracks: SharedTrackEntry[];
  currentRoom: OnlineRoomStatePayload | null;
  myClientId: string | null;
  errorMessage: string | null;
  publishNotice: string | null;
  tracks: TrackDef[];
  selectedCustomBlueprint: CustomTrackBlueprint | null;
  canSaveRoomTrack: boolean;
  onRefreshRooms: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onStartOnlineRace: () => void;
  onPublishSelectedTrack: () => void;
  onImportSharedTrack: (entry: SharedTrackEntry, applyToRoom?: boolean) => void;
  onSaveRoomTrack: () => void;
}

export const OnlineLobbyPanel: React.FC<OnlineLobbyPanelProps> = ({
  connected,
  playerName,
  onChangePlayerName,
  rooms,
  sharedTracks,
  currentRoom,
  myClientId,
  errorMessage,
  publishNotice,
  tracks,
  selectedCustomBlueprint,
  canSaveRoomTrack,
  onRefreshRooms,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onStartOnlineRace,
  onPublishSelectedTrack,
  onImportSharedTrack,
  onSaveRoomTrack,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [trackCodeInput, setTrackCodeInput] = useState('');
  const [trackCodeError, setTrackCodeError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const isHost = Boolean(currentRoom && myClientId && currentRoom.hostClientId === myClientId);
  const roomTrackName =
    currentRoom?.customBlueprint && currentRoom.trackId === currentRoom.customBlueprint.id
      ? currentRoom.customBlueprint.name
      : tracks.find((t) => t.id === currentRoom?.trackId)?.name ?? 'Pista Naranja Gigante';
  const roomWeatherLabel =
    WEATHER_MODE_OPTIONS.find((w) => w.id === currentRoom?.weatherMode)?.label ?? 'Dinámico';

  const handleCopyInvite = async () => {
    if (!currentRoom) return;
    const url = new URL(window.location.href);
    url.searchParams.set('room', currentRoom.code);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleImportByCode = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = trackCodeInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 4) return;
    const match = sharedTracks.find((t) => t.shareCode === cleaned);
    if (!match) {
      setTrackCodeError(`No se encontró pista con código ${cleaned}`);
      return;
    }
    setTrackCodeError(null);
    setTrackCodeInput('');
    onImportSharedTrack(match, Boolean(currentRoom && isHost));
  };

  if (currentRoom) {
    return (
      <div className="bg-slate-900/95 border border-sky-500/50 rounded-xl p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-sky-400">
              Sala Online Activa
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <span
                data-testid="online-room-code"
                className="font-mono-num font-black text-xl tracking-widest text-white"
              >
                {currentRoom.code}
              </span>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold text-slate-200 inline-flex items-center gap-1 transition-colors"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'Enlace copiado' : 'Copiar enlace'}</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onLeaveRoom}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 border border-slate-700 hover:border-rose-500/60 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Salir</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs text-slate-300 bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-1.5">
          <span className="truncate">
            Pista: <strong className="text-white">{roomTrackName}</strong>
          </span>
          <span className="font-mono-num text-amber-300 font-bold shrink-0">
            {roomWeatherLabel} · {currentRoom.speedClass}
          </span>
        </div>

        {/* Share / Save custom track actions inside room */}
        {(canSaveRoomTrack || (isHost && selectedCustomBlueprint)) && (
          <div className="flex flex-wrap gap-1.5">
            {canSaveRoomTrack && (
              <button
                type="button"
                onClick={onSaveRoomTrack}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>Guardar pista recibida</span>
              </button>
            )}
            {isHost && selectedCustomBlueprint && (
              <button
                type="button"
                onClick={onPublishSelectedTrack}
                className="px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Compartir pista con comunidad</span>
              </button>
            )}
          </div>
        )}

        {publishNotice && (
          <div className="text-xs font-bold text-emerald-300 bg-emerald-950/70 border border-emerald-500/60 rounded-lg px-3 py-1.5">
            {publishNotice}
          </div>
        )}

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Corredores ({currentRoom.players.length}/4 humanos · el resto será IA)
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {[0, 1, 2, 3].map((slotIdx) => {
              const p = currentRoom.players.find((pl) => pl.slot === slotIdx);
              if (!p) {
                return (
                  <div
                    key={slotIdx}
                    className="px-2.5 py-1.5 rounded-lg border border-dashed border-slate-700 text-xs text-slate-500 flex items-center justify-between"
                  >
                    <span>Ranura {slotIdx + 1}</span>
                    <span>IA Bot</span>
                  </div>
                );
              }
              const isMe = p.clientId === myClientId;
              return (
                <div
                  key={p.clientId}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center justify-between gap-1.5 ${
                    isMe
                      ? 'bg-sky-950/80 border-sky-400 text-white font-bold'
                      : 'bg-slate-950/80 border-slate-700 text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-3 h-3 rounded-sm shrink-0 border border-white/50"
                      style={{ backgroundColor: p.preset.bodyColor }}
                    />
                    <span className="truncate">
                      {p.name}
                      {isMe ? ' (Tú)' : ''}
                    </span>
                  </div>
                  {p.isHost && <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                </div>
              );
            })}
          </div>
        </div>

        {isHost && sharedTracks.length > 0 && (
          <div className="space-y-1 pt-1 border-t border-slate-800">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Usar pista compartida en esta sala
            </div>
            <div className="max-h-20 overflow-y-auto space-y-1 pr-0.5">
              {sharedTracks.slice(0, 6).map((entry) => (
                <div
                  key={entry.shareCode}
                  className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-950/80 border border-slate-800 text-[11px]"
                >
                  <span className="truncate text-slate-200">
                    <strong className="font-mono-num text-amber-300 mr-1">{entry.shareCode}</strong>
                    {entry.blueprint.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => onImportSharedTrack(entry, true)}
                    className="px-2 py-0.5 rounded bg-sky-700 hover:bg-sky-600 text-white font-bold shrink-0"
                  >
                    Cargar
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {errorMessage && (
          <div className="text-xs font-bold text-rose-300 bg-rose-950/70 border border-rose-500/60 rounded-lg px-3 py-1.5">
            {errorMessage}
          </div>
        )}

        {isHost ? (
          <button
            type="button"
            data-start="true"
            onClick={onStartOnlineRace}
            className="w-full py-3 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:translate-y-0.5 text-slate-950 font-display font-black text-base tracking-wide flex items-center justify-center gap-2 shadow-[0_3px_0_#065f46] transition-all"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>¡INICIAR CARRERA ONLINE!</span>
          </button>
        ) : (
          <div className="w-full py-2.5 px-4 rounded-xl bg-slate-950 border border-slate-700 text-center text-xs font-bold text-sky-300">
            Esperando a que el anfitrión inicie la carrera...
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-slate-900/95 border border-slate-700 rounded-xl p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          {connected ? (
            <>
              <Wifi className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-300">Servidor en línea</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-amber-300">Conectando...</span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onRefreshRooms}
          aria-label="Actualizar salas y pistas"
          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold text-slate-200 inline-flex items-center gap-1"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Actualizar</span>
        </button>
      </div>

      {/* Player Nickname */}
      <div>
        <label
          htmlFor="online-player-name"
          className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1"
        >
          Tu nombre en línea
        </label>
        <input
          id="online-player-name"
          type="text"
          maxLength={16}
          value={playerName}
          onChange={(e) => onChangePlayerName(e.target.value)}
          placeholder="Ej. Leo"
          className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-sm font-bold text-white focus:outline-none focus:border-sky-400"
        />
      </div>

      {/* Create or Join by Code */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onCreateRoom}
          className="py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-display font-black text-sm flex items-center justify-center gap-1.5 shadow-[0_3px_0_#075985] transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>Crear Sala</span>
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (joinCode.trim().length >= 4) {
              onJoinRoom(joinCode.trim().toUpperCase());
            }
          }}
          className="flex items-center gap-1.5"
        >
          <input
            type="text"
            aria-label="Código de sala"
            maxLength={8}
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            placeholder="CÓDIGO"
            className="w-full min-w-0 px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-mono-num font-bold tracking-wider text-white uppercase focus:outline-none focus:border-amber-400"
          />
          <button
            type="submit"
            disabled={joinCode.trim().length < 4}
            className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-xs inline-flex items-center gap-1 shrink-0"
          >
            <span>Entrar</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>

      {errorMessage && (
        <div className="text-xs font-bold text-rose-300 bg-rose-950/70 border border-rose-500/60 rounded-lg px-3 py-1.5">
          {errorMessage}
        </div>
      )}

      {publishNotice && (
        <div
          data-testid="publish-notice"
          className="text-xs font-bold text-emerald-300 bg-emerald-950/70 border border-emerald-500/60 rounded-lg px-3 py-1.5"
        >
          {publishNotice}
        </div>
      )}

      {/* Open Public Rooms */}
      <div className="space-y-1">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
          <Users className="w-3.5 h-3.5" />
          <span>Salas disponibles ({rooms.length})</span>
        </div>
        {rooms.length === 0 ? (
          <div className="text-xs text-slate-400 bg-slate-950/60 border border-slate-800 rounded-lg px-3 py-2">
            No hay salas abiertas todavía. ¡Crea una y comparte el código o el enlace!
          </div>
        ) : (
          <div className="max-h-24 overflow-y-auto space-y-1 pr-0.5">
            {rooms.map((r) => (
              <div
                key={r.code}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-slate-800 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-white truncate">
                    <span className="font-mono-num text-amber-300 mr-1.5">{r.code}</span>
                    {r.hostName}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {r.trackName} · {WEATHER_MODE_OPTIONS.find((w) => w.id === r.weatherMode)?.label ?? 'Dinámico'} · {r.playerCount}/{r.maxPlayers} · {r.speedClass}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={r.status !== 'lobby' || r.playerCount >= r.maxPlayers}
                  onClick={() => onJoinRoom(r.code)}
                  className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-[11px] shrink-0"
                >
                  {r.status === 'lobby' ? 'Unirse' : 'En curso'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Community Shared Tracks Gallery */}
      <div className="space-y-1.5 pt-2 border-t border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
            <Globe className="w-3.5 h-3.5" />
            <span>Pistas Compartidas Online ({sharedTracks.length})</span>
          </div>
          {selectedCustomBlueprint && (
            <button
              type="button"
              data-testid="publish-selected-track"
              onClick={onPublishSelectedTrack}
              className="px-2 py-1 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-[11px] font-bold inline-flex items-center gap-1"
            >
              <Share2 className="w-3 h-3" />
              <span>Compartir pista actual</span>
            </button>
          )}
        </div>

        <form onSubmit={handleImportByCode} className="flex items-center gap-1.5">
          <input
            type="text"
            aria-label="Código de pista compartida"
            maxLength={8}
            value={trackCodeInput}
            onChange={(e) => {
              setTrackCodeError(null);
              setTrackCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
            }}
            placeholder="CÓDIGO DE PISTA (EJ. P7K2M)"
            className="w-full min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono-num font-bold tracking-wider text-white uppercase focus:outline-none focus:border-sky-400"
          />
          <button
            type="submit"
            disabled={trackCodeInput.trim().length < 4}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-bold text-xs inline-flex items-center gap-1 shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Importar</span>
          </button>
        </form>

        {trackCodeError && (
          <div className="text-[11px] font-bold text-rose-300">{trackCodeError}</div>
        )}

        <div
          data-testid="shared-tracks-list"
          className="max-h-28 overflow-y-auto space-y-1 pr-0.5"
        >
          {sharedTracks.length === 0 ? (
            <div className="text-xs text-slate-400 bg-slate-950/60 border border-slate-800 rounded-lg px-3 py-2">
              Aún no hay pistas compartidas. ¡Crea una en el diseñador y publícala aquí!
            </div>
          ) : (
            sharedTracks.map((entry) => {
              const chaosText = getChaosLabel(entry.blueprint.chaosLevel ?? 'calm');
              const weatherText =
                WEATHER_MODE_OPTIONS.find((w) => w.id === (entry.blueprint.weather ?? 'dynamic'))
                  ?.label ?? 'Dinámico';
              return (
                <div
                  key={entry.shareCode}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/85 border border-slate-800 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-white truncate">
                      <span className="font-mono-num text-sky-300 mr-1.5">{entry.shareCode}</span>
                      {entry.blueprint.name}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      Por {entry.authorName} · {entry.lengthMeters} m · {weatherText} · {chaosText}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onImportSharedTrack(entry, false)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-sky-600 border border-slate-600 hover:border-sky-400 text-white font-bold text-[11px] inline-flex items-center gap-1 shrink-0 transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    <span>Importar</span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
