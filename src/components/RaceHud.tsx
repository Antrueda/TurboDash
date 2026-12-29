import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Zap,
  Star,
  Flame,
  ShieldCheck,
  Sun,
  CloudRain,
  CloudFog,
  Camera,
} from 'lucide-react';
import {
  AccessibilitySettings,
  HudSnapshot,
  InputState,
  ItemType,
  TrackDef,
} from '../game/types';
import { getWeatherLabel } from '../game/weather';

interface RaceHudProps {
  hud: HudSnapshot;
  track: TrackDef;
  accessibility: AccessibilitySettings;
  muted: boolean;
  freeCameraMode: boolean;
  inputRef: React.MutableRefObject<InputState>;
  input2Ref?: React.MutableRefObject<InputState>;
  onlineRoomCode?: string | null;
  canRestart?: boolean;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onToggleFreeCamera: () => void;
  onPause: () => void;
  onRestart: () => void;
}

export function formatRaceTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
}

function getItemLabel(item: ItemType, charges: number): string {
  if (item === 'turbo') return 'Cohete Turbo';
  if (item === 'triple_boost') return `Triple Impulso (${charges})`;
  if (item === 'star') return 'Estrella';
  return 'Sin objeto';
}

export const RaceHud: React.FC<RaceHudProps> = ({
  hud,
  track,
  accessibility,
  muted,
  freeCameraMode,
  inputRef,
  input2Ref,
  onlineRoomCode,
  canRestart = true,
  onToggleMute,
  onToggleCamera,
  onToggleFreeCamera,
  onPause,
  onRestart,
}) => {
  const [swipeNorm, setSwipeNorm] = useState(0);
  const swipeOriginX = useRef<number | null>(null);

  const minimap = useMemo(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const s of track.samples) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
    }
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = 96 / Math.max(spanX, spanZ);
    const offsetX = (120 - spanX * scale) * 0.5 - minX * scale;
    const offsetY = (120 - spanZ * scale) * 0.5 - minZ * scale;

    const points = track.samples
      .filter((_, idx) => idx % 4 === 0)
      .map((s) => `${(s.x * scale + offsetX).toFixed(1)},${(s.z * scale + offsetY).toFixed(1)}`)
      .join(' ');

    return { points, scale, offsetX, offsetY };
  }, [track]);

  const setSteerLeft = (down: boolean) => {
    if (down) {
      inputRef.current.steer = -1;
    } else if (inputRef.current.steer < 0) {
      inputRef.current.steer = 0;
    }
  };

  const setSteerRight = (down: boolean) => {
    if (down) {
      inputRef.current.steer = 1;
    } else if (inputRef.current.steer > 0) {
      inputRef.current.steer = 0;
    }
  };

  const triggerItem = () => {
    inputRef.current.useItemPressed = true;
  };

  const triggerJump = () => {
    inputRef.current.jumpPressed = true;
  };

  const triggerRecovery = () => {
    inputRef.current.recoverPressed = true;
  };

  const triggerP2Recovery = () => {
    if (input2Ref) input2Ref.current.recoverPressed = true;
  };

  const handleSwipeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    swipeOriginX.current = e.clientX;
    setSwipeNorm(0);
  };

  const handleSwipeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (swipeOriginX.current === null) return;
    const dx = e.clientX - swipeOriginX.current;
    const norm = Math.max(-1, Math.min(1, dx / 75));
    inputRef.current.steer = norm;
    setSwipeNorm(norm);
  };

  const handleSwipeUp = () => {
    swipeOriginX.current = null;
    inputRef.current.steer = 0;
    setSwipeNorm(0);
  };

  const countdownDisplay =
    hud.countdown > 0 ? Math.ceil(hud.countdown).toString() : null;

  const WeatherIcon =
    hud.weather === 'rain' ? CloudRain : hud.weather === 'fog' ? CloudFog : Sun;
  const weatherLabel = getWeatherLabel(hud.weather);
  const gripPct = Math.round(hud.gripFactor * 100);
  const surfaceLabel =
    hud.surfaceType === 'water' ? 'AGUA' :
    hud.surfaceType === 'sand' ? 'ARENA' :
    hud.surfaceType === 'grass' ? 'HIERBA' : 'PISTA';
  const surfaceTextClass =
    hud.surfaceType === 'water' ? 'text-sky-300' :
    hud.surfaceType === 'sand' ? 'text-amber-200' :
    hud.surfaceType === 'grass' ? 'text-lime-300' : 'text-emerald-300';
  const weatherTextClass =
    hud.weather === 'rain'
      ? 'text-sky-300'
      : hud.weather === 'fog'
      ? 'text-slate-300'
      : 'text-amber-300';

  if (hud.playMode === 'local' && hud.p2) {
    const p2 = hud.p2;
    const setP2SteerLeft = (down: boolean) => {
      if (!input2Ref) return;
      if (down) input2Ref.current.steer = -1;
      else if (input2Ref.current.steer < 0) input2Ref.current.steer = 0;
    };
    const setP2SteerRight = (down: boolean) => {
      if (!input2Ref) return;
      if (down) input2Ref.current.steer = 1;
      else if (input2Ref.current.steer > 0) input2Ref.current.steer = 0;
    };

    return (
      <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-2.5 sm:p-4">
        {(hud.canRecover || p2.canRecover) && (
          <div className="fixed bottom-28 inset-x-0 flex items-center justify-between px-3 sm:px-6 pointer-events-none">
            {hud.canRecover ? (
              <button
                type="button"
                aria-label="Jugador 1 reubicar en la pista"
                onClick={triggerRecovery}
                className="pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border-2 border-amber-300 bg-amber-500 px-3 py-2 text-[10px] sm:text-xs font-black text-slate-950 shadow-xl"
              >
                <RotateCcw className="w-4 h-4" />
                J1 REUBICAR
              </button>
            ) : <span />}
            {p2.canRecover && input2Ref && (
              <button
                type="button"
                aria-label="Jugador 2 reubicar en la pista"
                onClick={triggerP2Recovery}
                className="pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border-2 border-amber-300 bg-amber-500 px-3 py-2 text-[10px] sm:text-xs font-black text-slate-950 shadow-xl"
              >
                <RotateCcw className="w-4 h-4" />
                J2 REUBICAR
              </button>
            )}
          </div>
        )}
        {freeCameraMode && (
          <div className="fixed top-3 left-1/2 -translate-x-1/2 max-w-[min(92vw,620px)] rounded-xl border border-sky-300/40 bg-slate-950/90 px-3 py-2 text-center text-[10px] sm:text-xs font-semibold text-white shadow-xl pointer-events-none">
            CÁMARA LIBRE · WASD/Flechas mover · Q/E altura · Mayús rápido · Arrastra para mirar · Rueda acercar · F/Esc salir
          </div>
        )}
        {/* Crisp Vertical Split-Screen Divider */}
        <div
          aria-hidden="true"
          className="fixed inset-y-0 left-1/2 -translate-x-1/2 w-1 bg-slate-950/90 border-x border-white/25 pointer-events-none"
        />

        {/* Top Row: P1 HUD (Left) | Controls + Minimap (Center) | P2 HUD (Right) */}
        <div className="relative flex items-start justify-between gap-2">
          {/* Player 1 HUD */}
          <div className="bg-slate-950/85 border-2 border-sky-400/70 rounded-2xl px-3 py-2 shadow-lg">
            <div className="flex items-center gap-2 mb-1">
              <span className="px-1.5 py-0.5 rounded bg-sky-500 text-slate-950 font-black text-[10px]">
                J1
              </span>
              <span className="text-xs font-bold text-white truncate max-w-28">{hud.standings.find((s) => s.playerSlot === 0)?.name ?? 'Jugador 1'}</span>
            </div>
            <div className="flex items-baseline gap-3">
              <div data-testid="hud-rank" className="font-display font-black text-2xl sm:text-3xl leading-none text-white tabular-nums">
                {hud.rank}º<span className="text-sm text-slate-300 font-bold">/{hud.totalKarts}</span>
              </div>
              <div data-testid="hud-lap" className="font-display font-black text-lg sm:text-2xl leading-none text-sky-300 tabular-nums">
                V{hud.lap}<span className="text-xs text-slate-300 font-bold">/{hud.totalLaps}</span>
              </div>
              <div data-testid="hud-speed" className="font-mono-num text-xs sm:text-sm font-bold text-amber-300">
                {hud.speedKmh} km/h
              </div>
              <span data-testid="hud-surface" className={`text-[9px] sm:text-[10px] font-black ${surfaceTextClass}`}>{surfaceLabel}</span>
            </div>
            <div
              role="progressbar"
              aria-label="Carga de derrape del jugador 1"
              aria-valuemin={0}
              aria-valuemax={2}
              aria-valuenow={Number(hud.driftCharge.toFixed(2))}
              className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-700"
            >
              <div
                className="h-full rounded-full bg-sky-400 transition-[width] duration-100"
                style={{ width: `${Math.min(100, Math.max(0, (hud.driftCharge / 2) * 100))}%` }}
              />
            </div>
          </div>

          {/* Center Controls + Live Weather Pill */}
          <div className="flex flex-col items-center gap-1 pointer-events-auto">
            <div className="flex items-center gap-1.5 bg-slate-950/85 border border-slate-700 rounded-xl p-1 shadow-lg">
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-free-camera-btn"
                title="Activar cámara libre (F)"
                aria-pressed={freeCameraMode}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleFreeCamera();
                }}
                className={`h-9 px-2 rounded-lg font-bold text-[11px] flex items-center gap-1 transition-colors ${freeCameraMode ? 'bg-amber-400 text-slate-950' : 'hover:bg-slate-800 text-white'}`}
              >
                <Camera className="w-4 h-4" />
                <span>{freeCameraMode ? 'Salir' : 'Libre'}</span>
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="toggle-camera-btn"
                title="Cambiar cámara (C)"
                aria-label={
                  accessibility.cameraMode === 'first_person'
                    ? 'Cambiar a tercera persona'
                    : 'Cambiar a primera persona'
                }
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleCamera();
                }}
                className={`h-9 px-2 rounded-lg font-bold text-[11px] flex items-center gap-1 transition-colors ${
                  accessibility.cameraMode === 'first_person'
                    ? 'bg-sky-500 text-slate-950'
                    : 'hover:bg-slate-800 text-white'
                }`}
              >
                <Camera className="w-4 h-4" />
                <span>{accessibility.cameraMode === 'first_person' ? '1ª' : '3ª'}</span>
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMute();
                }}
                className="w-9 h-9 rounded-lg hover:bg-slate-800 text-white flex items-center justify-center"
              >
                {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label="Reiniciar carrera"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onRestart();
                }}
                className="w-9 h-9 rounded-lg hover:bg-slate-800 text-white flex items-center justify-center"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label="Pausa"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onPause();
                }}
                className="h-9 px-2.5 rounded-lg hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1"
              >
                <Pause className="w-4 h-4" />
                <span className="hidden sm:inline">Pausa</span>
              </button>
            </div>
            <div
              data-testid="hud-weather"
              className={`px-2.5 py-0.5 rounded-lg bg-slate-950/85 border border-slate-700 text-[11px] font-bold inline-flex items-center gap-1.5 ${weatherTextClass}`}
            >
              <WeatherIcon className="w-3.5 h-3.5 shrink-0" />
              <span>
                {weatherLabel} · {gripPct}%
              </span>
            </div>
          </div>

          {/* Player 2 HUD */}
          <div className="bg-slate-950/85 border-2 border-amber-400/70 rounded-2xl px-3 py-2 shadow-lg text-right">
            <div className="flex items-center justify-end gap-2 mb-1">
              <span className="text-xs font-bold text-white truncate max-w-28">{p2.name}</span>
              <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-black text-[10px]">
                J2
              </span>
            </div>
            <div className="flex items-baseline justify-end gap-3">
              <div className="font-mono-num text-xs sm:text-sm font-bold text-amber-300">
                {p2.speedKmh} km/h
              </div>
              <span data-testid="hud-surface-p2" className={`text-[9px] sm:text-[10px] font-black ${p2.surfaceType === 'water' ? 'text-sky-300' : p2.surfaceType === 'sand' ? 'text-amber-200' : p2.surfaceType === 'grass' ? 'text-lime-300' : 'text-emerald-300'}`}>
                {p2.surfaceType === 'water' ? 'AGUA' : p2.surfaceType === 'sand' ? 'ARENA' : p2.surfaceType === 'grass' ? 'HIERBA' : 'PISTA'}
              </span>
              <div className="font-display font-black text-lg sm:text-2xl leading-none text-amber-300 tabular-nums">
                V{p2.lap}<span className="text-xs text-slate-300 font-bold">/{hud.totalLaps}</span>
              </div>
              <div data-testid="hud-rank-p2" className="font-display font-black text-2xl sm:text-3xl leading-none text-white tabular-nums">
                {p2.rank}º<span className="text-sm text-slate-300 font-bold">/{hud.totalKarts}</span>
              </div>
            </div>
            <div
              role="progressbar"
              aria-label="Carga de derrape del jugador 2"
              aria-valuemin={0}
              aria-valuemax={2}
              aria-valuenow={Number(p2.driftCharge.toFixed(2))}
              className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-700"
            >
              <div
                className="h-full rounded-full bg-amber-400 transition-[width] duration-100"
                style={{ width: `${Math.min(100, Math.max(0, (p2.driftCharge / 2) * 100))}%` }}
              />
            </div>
          </div>
        </div>

        {/* Center Countdown */}
        <div className="flex items-center justify-center">
          {countdownDisplay && (
            <div
              data-testid="countdown-banner"
              className="font-display font-black text-7xl sm:text-8xl text-amber-300 hud-text-stroke"
            >
              {countdownDisplay}
            </div>
          )}
          {!countdownDisplay && hud.bannerText && (
            <div className="font-display font-black text-2xl sm:text-4xl text-white bg-orange-600/95 border-2 border-amber-300 px-5 py-2 rounded-2xl shadow-xl">
              {hud.bannerText}
            </div>
          )}
        </div>

        {/* Bottom Split Touch Controls: P1 Left | P2 Right */}
        <div className="flex items-end justify-between gap-2">
          {/* P1 Controls (Left half) */}
          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              aria-label="J1 Girar izquierda"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setSteerLeft(true);
              }}
              onPointerUp={() => setSteerLeft(false)}
              onPointerCancel={() => setSteerLeft(false)}
                onLostPointerCapture={() => setSteerLeft(false)}
              className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl bg-slate-950/85 active:bg-sky-600 border-2 border-sky-400/70 text-white flex flex-col items-center justify-center shadow-lg touch-none"
            >
              <ArrowLeft className="w-5 h-5" />
              <span className="text-[10px] font-bold">A</span>
            </button>
            <button
              type="button"
              aria-label="J1 Girar derecha"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setSteerRight(true);
              }}
              onPointerUp={() => setSteerRight(false)}
              onPointerCancel={() => setSteerRight(false)}
                onLostPointerCapture={() => setSteerRight(false)}
              className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl bg-slate-950/85 active:bg-sky-600 border-2 border-sky-400/70 text-white flex flex-col items-center justify-center shadow-lg touch-none"
            >
              <ArrowRight className="w-5 h-5" />
              <span className="text-[10px] font-bold">D</span>
            </button>
            {!accessibility.autoAccelerate && (
              <button
                type="button"
                aria-label="J1 Acelerar"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  inputRef.current.throttle = true;
                }}
                onPointerUp={() => { inputRef.current.throttle = false; }}
                onPointerCancel={() => { inputRef.current.throttle = false; }}
                onLostPointerCapture={() => { inputRef.current.throttle = false; }}
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-emerald-600 active:bg-emerald-500 border-2 border-emerald-300 text-white text-[10px] font-black shadow-lg touch-none"
              >
                GAS
              </button>
            )}
            <button
              type="button"
              aria-label="J1 Frenar"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                inputRef.current.brake = true;
              }}
              onPointerUp={() => { inputRef.current.brake = false; }}
              onPointerCancel={() => { inputRef.current.brake = false; }}
              onLostPointerCapture={() => { inputRef.current.brake = false; }}
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-slate-900 active:bg-rose-600 border-2 border-slate-500 text-white text-[10px] font-bold shadow-lg touch-none"
            >
              Freno
            </button>
            <button
              type="button"
              aria-label="J1 Saltar"
              onPointerDown={(e) => {
                e.preventDefault();
                triggerJump();
              }}
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-sky-600/90 active:bg-sky-500 border-2 border-sky-300 text-white font-bold text-[10px] flex flex-col items-center justify-center shadow-lg touch-none"
            >
              <ArrowUp className="w-4 h-4" />
              <span>E</span>
            </button>
            <button
              type="button"
              aria-label="J1 Usar objeto"
              onClick={triggerItem}
              disabled={hud.item === 'none'}
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl border-2 flex flex-col items-center justify-center shadow-lg ${
                hud.item !== 'none'
                  ? 'bg-amber-500 border-white text-slate-950'
                  : 'bg-slate-950/75 border-slate-700 text-slate-400'
              }`}
            >
              <Zap className="w-4 h-4 fill-current" />
              <span className="text-[10px] font-bold">Obj</span>
            </button>
          </div>

          {/* P2 Controls (Right half) */}
          <div className="flex items-center gap-1.5 pointer-events-auto">
            {!accessibility.autoAccelerate && (
              <button
                type="button"
                aria-label="J2 Acelerar"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  if (input2Ref) input2Ref.current.throttle = true;
                }}
                onPointerUp={() => { if (input2Ref) input2Ref.current.throttle = false; }}
                onPointerCancel={() => { if (input2Ref) input2Ref.current.throttle = false; }}
                onLostPointerCapture={() => { if (input2Ref) input2Ref.current.throttle = false; }}
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-emerald-600 active:bg-emerald-500 border-2 border-emerald-300 text-white text-[10px] font-black shadow-lg touch-none"
              >
                GAS
              </button>
            )}
            <button
              type="button"
              aria-label="J2 Frenar"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                if (input2Ref) input2Ref.current.brake = true;
              }}
              onPointerUp={() => { if (input2Ref) input2Ref.current.brake = false; }}
              onPointerCancel={() => { if (input2Ref) input2Ref.current.brake = false; }}
              onLostPointerCapture={() => { if (input2Ref) input2Ref.current.brake = false; }}
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-slate-900 active:bg-rose-600 border-2 border-slate-500 text-white text-[10px] font-bold shadow-lg touch-none"
            >
              Freno
            </button>
            <button
              type="button"
              aria-label="J2 Usar objeto"
              onClick={() => {
                if (input2Ref) input2Ref.current.useItemPressed = true;
              }}
              disabled={p2.item === 'none'}
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl border-2 flex flex-col items-center justify-center shadow-lg ${
                p2.item !== 'none'
                  ? 'bg-amber-500 border-white text-slate-950'
                  : 'bg-slate-950/75 border-slate-700 text-slate-400'
              }`}
            >
              <Zap className="w-4 h-4 fill-current" />
              <span className="text-[10px] font-bold">Obj</span>
            </button>
            <button
              type="button"
              aria-label="J2 Saltar"
              onPointerDown={(e) => {
                e.preventDefault();
                if (input2Ref) input2Ref.current.jumpPressed = true;
              }}
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-amber-600/90 active:bg-amber-500 border-2 border-amber-300 text-white font-bold text-[10px] flex flex-col items-center justify-center shadow-lg touch-none"
            >
              <ArrowUp className="w-4 h-4" />
              <span>K</span>
            </button>
            <button
              type="button"
              aria-label="J2 Girar izquierda"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setP2SteerLeft(true);
              }}
              onPointerUp={() => setP2SteerLeft(false)}
              onPointerCancel={() => setP2SteerLeft(false)}
                onLostPointerCapture={() => setP2SteerLeft(false)}
              className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl bg-slate-950/85 active:bg-amber-600 border-2 border-amber-400/70 text-white flex flex-col items-center justify-center shadow-lg touch-none"
            >
              <ArrowLeft className="w-5 h-5" />
              <span className="text-[10px] font-bold">Izq</span>
            </button>
            <button
              type="button"
              aria-label="J2 Girar derecha"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setP2SteerRight(true);
              }}
              onPointerUp={() => setP2SteerRight(false)}
              onPointerCancel={() => setP2SteerRight(false)}
                onLostPointerCapture={() => setP2SteerRight(false)}
              className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl bg-slate-950/85 active:bg-amber-600 border-2 border-amber-400/70 text-white flex flex-col items-center justify-center shadow-lg touch-none"
            >
              <ArrowRight className="w-5 h-5" />
              <span className="text-[10px] font-bold">Der</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-5">
      {hud.canRecover && (
        <button
          type="button"
          aria-label="Reubicar kart en la pista con penalización de aceleración"
          onClick={triggerRecovery}
          className="fixed bottom-28 left-1/2 -translate-x-1/2 pointer-events-auto inline-flex items-center gap-2 rounded-xl border-2 border-amber-300 bg-amber-500/95 px-4 py-2.5 text-xs sm:text-sm font-black text-slate-950 shadow-xl"
        >
          <RotateCcw className="w-4 h-4" />
          REUBICAR · - ACELERACIÓN
        </button>
      )}
      {freeCameraMode && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 max-w-[min(92vw,620px)] rounded-xl border border-sky-300/40 bg-slate-950/90 px-3 py-2 text-center text-[10px] sm:text-xs font-semibold text-white shadow-xl pointer-events-none">
          CÁMARA LIBRE · WASD/Flechas mover · Q/E altura · Mayús rápido · Arrastra para mirar · Rueda acercar · F/Esc salir
        </div>
      )}
      {/* Top Perimeter Row */}
      <div className="flex items-start justify-between gap-2 sm:gap-3">
        {/* Top-Left: Position, Lap, Time & Speed */}
        <div className="bg-slate-950/80 border border-slate-700/80 rounded-2xl px-3 py-2 sm:px-4 sm:py-2.5 shadow-lg">
          <div className="flex items-baseline gap-3 sm:gap-4">
            <div>
              <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-400">
                Posición
              </div>
              <div
                data-testid="hud-rank"
                className="font-display font-black text-2xl sm:text-4xl leading-none text-white tabular-nums hud-text-stroke"
              >
                {hud.rank}º
                <span className="text-sm sm:text-lg text-slate-300 font-bold">
                  /{hud.totalKarts}
                </span>
              </div>
            </div>

            <div className="border-l border-slate-700 pl-3 sm:pl-4">
              <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-sky-400">
                Vuelta
              </div>
              <div
                data-testid="hud-lap"
                className="font-display font-black text-xl sm:text-3xl leading-none text-white tabular-nums"
              >
                {hud.lap}
                <span className="text-xs sm:text-base text-slate-300 font-bold">
                  /{hud.totalLaps}
                </span>
              </div>
            </div>

            <div className="hidden sm:block border-l border-slate-700 pl-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                Tiempo
              </div>
              <div className="font-mono-num text-xl font-bold text-white leading-none">
                {formatRaceTime(hud.raceTime)}
              </div>
            </div>
          </div>

          <div className="mt-1.5 pt-1.5 border-t border-slate-800 flex items-center gap-2 sm:gap-3 text-[11px] sm:text-xs font-semibold text-slate-200 tabular-nums whitespace-nowrap">
            <span data-testid="hud-speed" className="font-mono-num text-amber-300 font-bold">
              {hud.speedKmh} km/h
            </span>
            <span data-testid="hud-surface" className={`font-black ${surfaceTextClass}`}>{surfaceLabel}</span>
            {accessibility.smartSteering && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className={`inline-flex items-center gap-1 ${hud.smartAssistActive ? 'text-amber-300 font-bold' : 'text-sky-300'}`}>
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">{hud.smartAssistActive ? 'Guía!' : 'Volante'}</span>
                  <span className="hidden sm:inline">{hud.smartAssistActive ? 'Asistencia activa' : 'Volante Inteligente'}</span>
                </span>
              </>
            )}
            {accessibility.autoAccelerate && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-emerald-300">Auto</span>
              </>
            )}
            {hud.isAirborne && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-amber-300 font-bold">¡Salto!</span>
              </>
            )}
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span
              data-testid="hud-weather"
              className={`inline-flex items-center gap-1 font-bold ${weatherTextClass}`}
            >
              <WeatherIcon className="w-3.5 h-3.5 shrink-0" />
              <span>
                {weatherLabel}
                {hud.gripFactor < 0.99 ? ` · Agarre ${gripPct}%` : ''}
              </span>
            </span>
            {onlineRoomCode && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-sky-300 font-mono-num font-bold">Sala {onlineRoomCode}</span>
              </>
            )}
          </div>
          <div
            role="progressbar"
            aria-label="Carga de derrape"
            aria-valuemin={0}
            aria-valuemax={2}
            aria-valuenow={Number(hud.driftCharge.toFixed(2))}
            className="mt-1.5 h-1.5 w-40 max-w-full overflow-hidden rounded-full bg-slate-700"
          >
            <div
              className="h-full rounded-full bg-sky-400 transition-[width] duration-100"
              style={{ width: `${Math.min(100, Math.max(0, (hud.driftCharge / 2) * 100))}%` }}
            />
          </div>
        </div>

        {/* Top-Right: Utility Controls + Minimap */}
        <div className="flex flex-col items-end gap-2 shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              data-testid="toggle-free-camera-btn"
              title="Activar cámara libre (F)"
              aria-pressed={freeCameraMode}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleFreeCamera();
              }}
              className={`h-10 sm:h-11 px-2.5 sm:px-3 rounded-xl border font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md transition-colors ${freeCameraMode ? 'bg-amber-400 border-amber-300 text-slate-950' : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700 text-white'}`}
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>{freeCameraMode ? 'Salir' : 'Cámara libre'}</span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              data-testid="toggle-camera-btn"
              title="Cambiar cámara (C)"
              aria-label={
                accessibility.cameraMode === 'first_person'
                  ? 'Cambiar a tercera persona'
                  : 'Cambiar a primera persona'
              }
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleCamera();
              }}
              className={`h-10 sm:h-11 px-2.5 sm:px-3 rounded-xl border font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                accessibility.cameraMode === 'first_person'
                  ? 'bg-sky-500 border-sky-300 text-slate-950'
                  : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700 text-white'
              }`}
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>{accessibility.cameraMode === 'first_person' ? '1ª' : '3ª'}</span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-slate-950/85 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center shadow-md transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              {muted ? <VolumeX className="w-4 h-4 sm:w-5 sm:h-5 text-rose-400" /> : <Volume2 className="w-4 h-4 sm:w-5 sm:h-5" />}
            </button>
            {canRestart && (
              <button
                type="button"
                tabIndex={-1}
                aria-label="Reiniciar carrera"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onRestart();
                }}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-slate-950/85 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center shadow-md transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              aria-label="Pausa"
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              className="w-10 h-10 sm:w-auto sm:h-11 sm:px-3.5 rounded-xl bg-slate-950/85 hover:bg-slate-800 border border-slate-700 text-white font-bold text-sm flex items-center justify-center gap-1.5 shadow-md transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              <Pause className="w-4 h-4" />
              <span className="hidden sm:inline">Pausa</span>
            </button>
          </div>

          {/* Live Track Minimap */}
          <div className="hidden sm:block bg-slate-950/75 border border-slate-700/80 rounded-2xl p-1.5 shadow-lg">
            <svg viewBox="0 0 120 120" className="w-24 h-24" aria-hidden="true">
              <polygon
                points={minimap.points}
                fill="none"
                stroke="#ff5a00"
                strokeWidth="7"
                strokeLinejoin="round"
              />
              <polygon
                points={minimap.points}
                fill="none"
                stroke="#ffffff"
                strokeWidth="1.5"
                strokeDasharray="3 3"
                strokeLinejoin="round"
              />
              {hud.minimapKarts.map((k) => {
                const cx = k.x * minimap.scale + minimap.offsetX;
                const cy = k.z * minimap.scale + minimap.offsetY;
                return (
                  <circle
                    key={k.id}
                    cx={cx}
                    cy={cy}
                    r={k.isPlayer ? 5.5 : 4}
                    fill={k.color}
                    stroke="#ffffff"
                    strokeWidth={k.isPlayer ? 2 : 1}
                  />
                );
              })}
            </svg>
          </div>
        </div>
      </div>

      {/* Center Countdown or Lap Banner */}
      <div className="flex items-center justify-center">
        {countdownDisplay && (
          <div
            data-testid="countdown-banner"
            className="font-display font-black text-7xl sm:text-8xl text-amber-300 hud-text-stroke"
          >
            {countdownDisplay}
          </div>
        )}
        {!countdownDisplay && hud.bannerText && (
          <div className="font-display font-black text-3xl sm:text-5xl text-white bg-orange-600/95 border-2 border-amber-300 px-6 py-2 rounded-2xl shadow-xl">
            {hud.bannerText}
          </div>
        )}
      </div>

      {/* Bottom Touch Controls Area */}
      <div className="flex items-end justify-between gap-2 sm:gap-3">
        {accessibility.touchMode === 'buttons' ? (
          <>
            {/* Left / Right Large Touch Steering Pads */}
            <div className="flex items-center gap-2 sm:gap-3 pointer-events-auto">
              <button
                type="button"
                aria-label="Girar izquierda"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setSteerLeft(true);
                }}
                onPointerUp={() => setSteerLeft(false)}
                onPointerCancel={() => setSteerLeft(false)}
                onLostPointerCapture={() => setSteerLeft(false)}
                className="w-16 h-16 sm:w-24 sm:h-24 rounded-2xl bg-slate-950/80 active:bg-sky-600 border-2 border-slate-500/80 text-white flex flex-col items-center justify-center shadow-xl touch-none"
              >
                <ArrowLeft className="w-7 h-7 sm:w-9 sm:h-9" />
                <span className="text-[10px] sm:text-[11px] font-bold mt-0.5">Izq</span>
              </button>

              <button
                type="button"
                aria-label="Girar derecha"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setSteerRight(true);
                }}
                onPointerUp={() => setSteerRight(false)}
                onPointerCancel={() => setSteerRight(false)}
                onLostPointerCapture={() => setSteerRight(false)}
                className="w-16 h-16 sm:w-24 sm:h-24 rounded-2xl bg-slate-950/80 active:bg-sky-600 border-2 border-slate-500/80 text-white flex flex-col items-center justify-center shadow-xl touch-none"
              >
                <ArrowRight className="w-7 h-7 sm:w-9 sm:h-9" />
                <span className="text-[10px] sm:text-[11px] font-bold mt-0.5">Der</span>
              </button>
            </div>

            {/* Right Action Cluster: stacks 2x2 on narrow mobile so zero buttons clip, 1x4 on sm+ */}
            <div className="flex flex-col items-end gap-1.5 sm:flex-row sm:items-end sm:gap-2.5 pointer-events-auto">
              {/* Secondary row on mobile: Saltar + Derrape */}
              <div className="flex items-end gap-1.5 sm:gap-2.5">
                <button
                  type="button"
                  aria-label="Saltar"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    triggerJump();
                  }}
                  className="w-14 h-12 sm:w-18 sm:h-18 rounded-2xl bg-sky-600/90 active:bg-sky-500 border-2 border-sky-300 text-white font-bold text-[11px] sm:text-xs flex flex-col items-center justify-center shadow-xl touch-none"
                >
                  <ArrowUp className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span>Saltar</span>
                </button>

                <button
                  type="button"
                  aria-label="Derrapar"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    inputRef.current.drift = true;
                  }}
                  onPointerUp={() => {
                    inputRef.current.drift = false;
                  }}
                  onPointerCancel={() => {
                    inputRef.current.drift = false;
                  }}
                  className="w-14 h-12 sm:w-18 sm:h-18 rounded-2xl bg-slate-950/80 active:bg-purple-600 border-2 border-slate-500/80 text-white font-bold text-[11px] sm:text-xs flex items-center justify-center shadow-xl touch-none"
                >
                  Derrape
                </button>
              </div>

              {/* Primary row on mobile: Objeto + Gas/Freno */}
              <div className="flex items-end gap-1.5 sm:gap-2.5">
                <button
                  type="button"
                  aria-label={`Usar objeto: ${getItemLabel(hud.item, hud.itemCharges)}`}
                  onClick={triggerItem}
                  disabled={hud.item === 'none'}
                  className={`w-15 h-14 sm:w-22 sm:h-22 rounded-2xl border-2 flex flex-col items-center justify-center shadow-xl transition-transform active:scale-95 ${
                    hud.item !== 'none'
                      ? 'bg-amber-500 border-white text-slate-950'
                      : 'bg-slate-950/75 border-slate-700 text-slate-400'
                  }`}
                >
                  {hud.item === 'star' ? (
                    <Star className="w-5 h-5 sm:w-8 sm:h-8 fill-current" />
                  ) : hud.item === 'triple_boost' ? (
                    <Flame className="w-5 h-5 sm:w-8 sm:h-8 fill-current" />
                  ) : (
                    <Zap className="w-5 h-5 sm:w-8 sm:h-8 fill-current" />
                  )}
                  <span className="text-[10px] sm:text-[11px] font-extrabold mt-0.5 whitespace-nowrap">
                    {hud.item === 'none'
                      ? 'Objeto'
                      : hud.itemCharges > 1
                      ? `Turbo x${hud.itemCharges}`
                      : '¡Usar!'}
                  </span>
                </button>

                {!accessibility.autoAccelerate && (
                  <button
                    type="button"
                    aria-label="Acelerar"
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      inputRef.current.throttle = true;
                    }}
                    onPointerUp={() => {
                      inputRef.current.throttle = false;
                    }}
                    onPointerCancel={() => {
                      inputRef.current.throttle = false;
                    }}
                    onLostPointerCapture={() => {
                      inputRef.current.throttle = false;
                    }}
                    className="w-15 h-16 sm:w-20 sm:h-24 rounded-2xl bg-emerald-600 active:bg-emerald-500 border-2 border-emerald-300 text-white font-display font-black text-xs sm:text-sm flex items-center justify-center shadow-xl touch-none"
                  >
                    GAS
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Frenar"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    inputRef.current.brake = true;
                  }}
                  onPointerUp={() => {
                    inputRef.current.brake = false;
                  }}
                  onPointerCancel={() => {
                    inputRef.current.brake = false;
                  }}
                  onLostPointerCapture={() => {
                    inputRef.current.brake = false;
                  }}
                  className="w-15 h-14 sm:w-18 sm:h-18 rounded-2xl bg-slate-950/80 active:bg-rose-600 border-2 border-slate-500/80 text-white font-bold text-[11px] sm:text-xs flex items-center justify-center shadow-xl touch-none"
                >
                  Freno
                </button>
              </div>
            </div>
          </>
        ) : (
          /* 1-Finger Swipe Steering Mode */
          <div className="w-full flex items-end justify-between gap-2 sm:gap-3 pointer-events-auto">
            <div
              onPointerDown={handleSwipeDown}
              onPointerMove={handleSwipeMove}
              onPointerUp={handleSwipeUp}
              onPointerCancel={handleSwipeUp}
              onLostPointerCapture={handleSwipeUp}
              role="slider"
              aria-label="Desliza izquierda o derecha para conducir"
              aria-valuemin={-100}
              aria-valuemax={100}
              aria-valuenow={Math.round(swipeNorm * 100)}
              className="relative flex-1 min-w-0 max-w-sm h-16 sm:h-20 rounded-2xl bg-slate-950/85 border-2 border-sky-400/70 flex items-center justify-center overflow-hidden shadow-xl touch-none"
            >
              <div className="text-xs font-bold text-slate-300 pointer-events-none">
                Desliza aquí con 1 dedo
              </div>
              <div
                aria-hidden="true"
                className="absolute w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-sky-500 border-2 border-white shadow-md pointer-events-none transition-transform duration-75"
                style={{
                  transform: `translateX(${swipeNorm * 95}px)`,
                }}
              />
            </div>

            <div className="flex items-end gap-1.5 sm:gap-2 shrink-0">
              {!accessibility.autoAccelerate && (
                <button
                  type="button"
                  aria-label="Acelerar"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    inputRef.current.throttle = true;
                  }}
                  onPointerUp={() => { inputRef.current.throttle = false; }}
                  onPointerCancel={() => { inputRef.current.throttle = false; }}
                  onLostPointerCapture={() => { inputRef.current.throttle = false; }}
                  className="w-14 h-16 sm:w-18 sm:h-20 rounded-2xl bg-emerald-600 active:bg-emerald-500 border-2 border-emerald-300 text-white font-display font-black text-xs flex items-center justify-center shadow-xl touch-none"
                >
                  GAS
                </button>
              )}
              <button
                type="button"
                aria-label="Frenar"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  inputRef.current.brake = true;
                }}
                onPointerUp={() => { inputRef.current.brake = false; }}
                onPointerCancel={() => { inputRef.current.brake = false; }}
                onLostPointerCapture={() => { inputRef.current.brake = false; }}
                className="w-14 h-16 sm:w-18 sm:h-20 rounded-2xl bg-slate-950/80 active:bg-rose-600 border-2 border-slate-500/80 text-white font-bold text-xs flex items-center justify-center shadow-xl touch-none"
              >
                Freno
              </button>
              <button
                type="button"
                aria-label="Saltar"
                onPointerDown={(e) => {
                  e.preventDefault();
                  triggerJump();
                }}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-sky-600/90 active:bg-sky-500 border-2 border-sky-300 text-white font-bold text-[11px] sm:text-xs flex flex-col items-center justify-center shadow-xl touch-none"
              >
                <ArrowUp className="w-6 h-6 sm:w-7 sm:h-7" />
                <span className="mt-0.5">Saltar</span>
              </button>

              <button
                type="button"
                aria-label="Derrapar"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  inputRef.current.drift = true;
                }}
                onPointerUp={() => { inputRef.current.drift = false; }}
                onPointerCancel={() => { inputRef.current.drift = false; }}
                onLostPointerCapture={() => { inputRef.current.drift = false; }}
                className="w-14 h-16 sm:w-18 sm:h-20 rounded-2xl bg-slate-950/80 active:bg-purple-600 border-2 border-purple-400 text-white font-bold text-[10px] sm:text-xs flex items-center justify-center shadow-xl touch-none"
              >
                Drift
              </button>

              <button
                type="button"
                aria-label={`Usar objeto: ${getItemLabel(hud.item, hud.itemCharges)}`}
                onClick={triggerItem}
                disabled={hud.item === 'none'}
                className={`w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border-2 flex flex-col items-center justify-center shadow-xl ${
                  hud.item !== 'none'
                    ? 'bg-amber-500 border-white text-slate-950'
                    : 'bg-slate-950/75 border-slate-700 text-slate-400'
                }`}
              >
                <Zap className="w-6 h-6 sm:w-8 sm:h-8 fill-current" />
                <span className="text-[11px] font-extrabold mt-0.5">
                  {hud.item === 'none' ? 'Objeto' : '¡Usar!'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
