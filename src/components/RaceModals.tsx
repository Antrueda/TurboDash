import React from 'react';
import { Play, RotateCcw, Home, Trophy } from 'lucide-react';
import type { AccessibilitySettings, GamePhase, HudSnapshot, PlayMode } from '../game/types';
import { AccessibilityPanel } from './AccessibilityPanel';
import { formatRaceTime } from './RaceHud';

interface RaceModalsProps {
  phase: GamePhase;
  playMode: PlayMode;
  hud: HudSnapshot;
  accessibility: AccessibilitySettings;
  isOnlineHost?: boolean;
  onlineRoomCode?: string | null;
  onChangeAccessibility: (next: AccessibilitySettings) => void;
  onResume: () => void;
  onRestart: () => void;
  onBackToTitle: () => void;
}

export const RaceModals: React.FC<RaceModalsProps> = ({
  phase,
  playMode,
  hud,
  accessibility,
  isOnlineHost = true,
  onlineRoomCode = null,
  onChangeAccessibility,
  onResume,
  onRestart,
  onBackToTitle,
}) => {
  if (phase === 'paused') {
    const isOnline = playMode === 'online';
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isOnline ? 'Opciones de carrera online' : 'Carrera en pausa'}
        className="fixed inset-0 z-30 bg-slate-950/75 flex items-center justify-center p-4"
      >
        <div className="w-full max-w-xl bg-slate-950 border-2 border-slate-700 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
          <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-3">
            <div>
              <h2 className="font-display font-black text-2xl sm:text-3xl text-white">
                {isOnline ? `Sala ${onlineRoomCode ?? ''}` : 'Carrera en Pausa'}
              </h2>
              {isOnline && (
                <p className="text-xs text-sky-300 mt-0.5">
                  La carrera online continúa en tiempo real mientras ajustas tus opciones.
                </p>
              )}
            </div>
            <div className="text-sm font-mono-num font-bold text-amber-400">
              Vuelta {hud.lap}/{hud.totalLaps}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-sky-400">
              Ajustes de Accesibilidad
            </div>
            <AccessibilityPanel
              settings={accessibility}
              onChange={onChangeAccessibility}
              compact
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
            <button
              type="button"
              onClick={onResume}
              className="py-3 px-4 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-white"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>{isOnline ? 'Volver a pista' : 'Reanudar'}</span>
            </button>
            {(!isOnline || isOnlineHost) && (
              <button
                type="button"
                onClick={onRestart}
                className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Reiniciar</span>
              </button>
            )}
            <button
              type="button"
              onClick={onBackToTitle}
              className="py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-sm flex items-center justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              <Home className="w-4 h-4" />
              <span>{isOnline ? 'Salir de sala' : 'Inicio'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'gameover') {
    const won = hud.rank === 1;
    const totalTime = hud.finishTime ?? hud.raceTime;
    const topStand = hud.standings[0];
    const headline =
      playMode === 'local' && topStand
        ? `¡${topStand.name} ganó la carrera!`
        : won
        ? '¡Primer Lugar!'
        : `¡Meta Cruzada en ${hud.rank}º!`;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Resultados de la carrera"
        className="fixed inset-0 z-30 bg-slate-950/75 flex items-center justify-center p-4"
      >
        <div className="w-full max-w-lg bg-slate-950 border-2 border-amber-400/80 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-amber-500/20 border border-amber-400/60 flex items-center justify-center shrink-0">
              <Trophy className="w-7 h-7 text-amber-400" />
            </div>
            <div>
              <h2 className="font-display font-black text-2xl sm:text-3xl text-white leading-tight">
                {headline}
              </h2>
              <p className="text-sm text-slate-300 mt-0.5">
                {won
                  ? 'Dominaste el circuito naranja como un campeón.'
                  : 'Gran carrera. ¡Intenta mejorar tu marca en la siguiente!'}
              </p>
            </div>
          </div>

          {/* 3 Tabular Mastery Metrics */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] font-bold uppercase text-slate-400">Tiempo</div>
              <div className="font-mono-num text-lg font-bold text-white mt-0.5">
                {formatRaceTime(totalTime)}
              </div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] font-bold uppercase text-slate-400">Mejor Vuelta</div>
              <div className="font-mono-num text-lg font-bold text-sky-300 mt-0.5">
                {hud.bestLapTime !== null ? formatRaceTime(hud.bestLapTime) : '--:--'}
              </div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] font-bold uppercase text-slate-400">Turbos</div>
              <div className="font-mono-num text-lg font-bold text-amber-300 mt-0.5">
                {hud.boostCount}
              </div>
            </div>
          </div>

          {/* Standings */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-xl divide-y divide-slate-800">
            {hud.standings.map((row) => (
              <div
                key={row.id}
                className={`flex items-center justify-between px-3.5 py-2 text-sm ${
                  row.isPlayer ? 'bg-sky-950/60 font-bold text-white' : 'text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="font-mono-num w-6 text-amber-400 font-bold">
                    {row.rank}º
                  </span>
                  <span
                    aria-hidden="true"
                    className="w-3.5 h-3.5 rounded-sm border border-white/40"
                    style={{ backgroundColor: row.color }}
                  />
                  <span>{row.name}</span>
                </div>
                <span className="font-mono-num text-xs text-slate-400">
                  {row.finishTime > 0 ? formatRaceTime(row.finishTime) : 'En pista'}
                </span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {playMode === 'online' && !isOnlineHost ? (
              <div className="py-3.5 px-4 rounded-xl bg-slate-900 border border-slate-700 text-sky-300 text-xs font-bold flex items-center justify-center text-center">
                Esperando al anfitrión para nueva carrera...
              </div>
            ) : (
              <button
                type="button"
                data-start="true"
                onClick={onRestart}
                className="py-3.5 px-5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-display font-black text-base flex items-center justify-center gap-2 shadow-[0_3px_0_#9a3412] transition-all focus-visible:outline-2 focus-visible:outline-white"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{playMode === 'online' ? 'Nueva Carrera en Sala' : 'Volver a Correr'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onBackToTitle}
              className="py-3.5 px-5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-bold text-base flex items-center justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              <Home className="w-4 h-4" />
              <span>{playMode === 'online' ? 'Salir de la Sala' : 'Cambiar Pista'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
