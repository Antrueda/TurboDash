import React, { useState } from 'react';
import { X, Check } from 'lucide-react';
import { KartBodyStyle, KartPreset } from '../game/types';

interface CharacterEditorModalProps {
  preset: KartPreset;
  onSave: (updated: KartPreset) => void;
  onClose: () => void;
}

const BODY_COLORS = [
  '#0088ff',
  '#ff3322',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#f97316',
];

const ACCENT_COLORS = [
  '#ffdd00',
  '#ffffff',
  '#38bdf8',
  '#0f172a',
  '#a3e635',
  '#fb7185',
];

const HELMET_COLORS = [
  '#0055cc',
  '#d91e18',
  '#047857',
  '#ec4899',
  '#7c3aed',
  '#f59e0b',
  '#f8fafc',
];

const BODY_STYLES: Array<{ id: KartBodyStyle; label: string; desc: string }> = [
  { id: 'formula', label: 'Fórmula', desc: 'Nariz afilada y alerón ancho' },
  { id: 'sport', label: 'Deportivo', desc: 'Líneas clásicas GT' },
  { id: 'buggy', label: 'Buggy', desc: 'Jaula alta y ruedas grandes' },
];

export const CharacterEditorModal: React.FC<CharacterEditorModalProps> = ({
  preset,
  onSave,
  onClose,
}) => {
  const [driverName, setDriverName] = useState(preset.driverName);
  const [carName, setCarName] = useState(preset.name);
  const [bodyStyle, setBodyStyle] = useState<KartBodyStyle>(preset.bodyStyle);
  const [bodyColor, setBodyColor] = useState(preset.bodyColor);
  const [accentColor, setAccentColor] = useState(preset.accentColor);
  const [helmetColor, setHelmetColor] = useState(preset.helmetColor);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...preset,
      driverName: driverName.trim() || preset.driverName,
      name: carName.trim() || preset.name,
      bodyStyle,
      bodyColor,
      accentColor,
      helmetColor,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Editor de piloto y carro"
      className="fixed inset-0 z-40 bg-slate-950/80 flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg bg-slate-950 border-2 border-slate-700 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="font-display font-black text-xl sm:text-2xl text-white">
            Editor de Piloto y Carro
          </h2>
          <button
            type="button"
            aria-label="Cerrar editor"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Name inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs font-bold text-slate-300">Nombre del piloto</span>
            <input
              type="text"
              maxLength={14}
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-semibold text-sm focus:outline-none focus:border-sky-400"
            />
          </label>
          <label className="block">
            <span className="text-xs font-bold text-slate-300">Nombre del carro</span>
            <input
              type="text"
              maxLength={16}
              value={carName}
              onChange={(e) => setCarName(e.target.value)}
              className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-semibold text-sm focus:outline-none focus:border-sky-400"
            />
          </label>
        </div>

        {/* Body Style */}
        <div>
          <div className="text-xs font-bold text-slate-300 mb-1.5">Modelo de carrocería</div>
          <div className="grid grid-cols-3 gap-2">
            {BODY_STYLES.map((s) => {
              const active = bodyStyle === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setBodyStyle(s.id)}
                  className={`p-2.5 rounded-xl border-2 text-left transition-colors ${
                    active
                      ? 'bg-sky-700 border-white text-white'
                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <div className="font-bold text-sm">{s.label}</div>
                  <div className="text-[11px] opacity-85 leading-tight mt-0.5">{s.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Swatches */}
        <div>
          <div className="text-xs font-bold text-slate-300 mb-1.5">Color principal del carro</div>
          <div className="flex flex-wrap gap-2">
            {BODY_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Color principal ${hex}`}
                onClick={() => setBodyColor(hex)}
                className={`w-10 h-10 rounded-xl border-2 transition-transform ${
                  bodyColor === hex ? 'border-white scale-110' : 'border-slate-700'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs font-bold text-slate-300 mb-1.5">Color de alerón y detalles</div>
          <div className="flex flex-wrap gap-2">
            {ACCENT_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Color detalle ${hex}`}
                onClick={() => setAccentColor(hex)}
                className={`w-10 h-10 rounded-xl border-2 transition-transform ${
                  accentColor === hex ? 'border-white scale-110' : 'border-slate-700'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs font-bold text-slate-300 mb-1.5">Color del casco</div>
          <div className="flex flex-wrap gap-2">
            {HELMET_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Color casco ${hex}`}
                onClick={() => setHelmetColor(hex)}
                className={`w-10 h-10 rounded-xl border-2 transition-transform ${
                  helmetColor === hex ? 'border-white scale-110' : 'border-slate-700'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </div>

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-sm"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="flex-1 py-3 px-4 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-display font-black text-sm flex items-center justify-center gap-2"
          >
            <Check className="w-4 h-4" />
            <span>Guardar Piloto</span>
          </button>
        </div>
      </form>
    </div>
  );
};
