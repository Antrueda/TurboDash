import React from 'react';
import { AccessibilitySettings, SpeedClass, TouchControlMode } from '../game/types';

interface AccessibilityPanelProps {
  settings: AccessibilitySettings;
  onChange: (next: AccessibilitySettings) => void;
  compact?: boolean;
}

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({ label, description, checked, onToggle }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onToggle}
    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
      checked
        ? 'bg-sky-950/80 border-sky-400/70 text-white'
        : 'bg-slate-900/80 border-slate-700/70 text-slate-300 hover:border-slate-500'
    }`}
  >
    <div className="min-w-0">
      <div className="text-sm font-bold leading-tight text-white">{label}</div>
      <div className="text-xs text-slate-300 leading-snug mt-0.5">{description}</div>
    </div>
    <span
      aria-hidden="true"
      className={`shrink-0 w-12 h-7 rounded-full p-1 transition-colors flex items-center ${
        checked ? 'bg-sky-500 justify-end' : 'bg-slate-700 justify-start'
      }`}
    >
      <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
    </span>
  </button>
);

export const AccessibilityPanel: React.FC<AccessibilityPanelProps> = ({
  settings,
  onChange,
  compact = false,
}) => {
  const update = <K extends keyof AccessibilitySettings>(key: K, val: AccessibilitySettings[K]) => {
    onChange({ ...settings, [key]: val });
  };

  const speedOptions: Array<{ id: SpeedClass; label: string; hint: string }> = [
    { id: '50cc', label: '50cc Fácil', hint: 'Ideal para empezar' },
    { id: '100cc', label: '100cc', hint: 'Ritmo arcade' },
    { id: '150cc', label: '150cc', hint: 'Máxima velocidad' },
  ];

  const touchOptions: Array<{ id: TouchControlMode; label: string }> = [
    { id: 'buttons', label: 'Botones' },
    { id: 'swipe', label: '1 Dedo' },
  ];

  return (
    <div className={`space-y-3 ${compact ? 'text-sm' : ''}`}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <ToggleRow
          label="Volante Inteligente"
          description="Evita salirte de la pista y guía las curvas"
          checked={settings.smartSteering}
          onToggle={() => update('smartSteering', !settings.smartSteering)}
        />
        <ToggleRow
          label="Auto-Aceleración"
          description="Acelera solo; concéntrate en girar"
          checked={settings.autoAccelerate}
          onToggle={() => update('autoAccelerate', !settings.autoAccelerate)}
        />
        <ToggleRow
          label="Flechas Guía en Pista"
          description="Muestra el camino luminoso sobre el circuito"
          checked={settings.trackGuides}
          onToggle={() => update('trackGuides', !settings.trackGuides)}
        />
        <ToggleRow
          label="Cámara Estable"
          description="Menos zoom y movimiento de cámara"
          checked={settings.reducedCameraMotion}
          onToggle={() => update('reducedCameraMotion', !settings.reducedCameraMotion)}
        />
        <ToggleRow
          label="Vista Primera Persona"
          description="Conduce desde el volante con vista del frontal"
          checked={settings.cameraMode === 'first_person'}
          onToggle={() =>
            update('cameraMode', settings.cameraMode === 'first_person' ? 'chase' : 'first_person')
          }
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
        <div className="bg-slate-900/80 border border-slate-700/70 rounded-xl p-2.5">
          <div className="text-xs font-semibold text-slate-300 mb-1.5">Velocidad del circuito</div>
          <div className="grid grid-cols-3 gap-1">
            {speedOptions.map((opt) => {
              const active = settings.speedClass === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => update('speedClass', opt.id)}
                  title={opt.hint}
                  className={`px-2 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    active
                      ? 'bg-orange-500 text-white'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="bg-slate-900/80 border border-slate-700/70 rounded-xl p-2.5">
          <div className="text-xs font-semibold text-slate-300 mb-1.5">Control táctil</div>
          <div className="grid grid-cols-2 gap-1">
            {touchOptions.map((opt) => {
              const active = settings.touchMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => update('touchMode', opt.id)}
                  className={`px-2 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    active
                      ? 'bg-sky-500 text-white'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
