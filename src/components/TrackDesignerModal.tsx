import React, { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Check,
  Dices,
  Flame,
  Minus,
  Moon,
  Plus,
  Share2,
  Sun,
  X,
} from 'lucide-react';
import { generateRandomTrackBlueprint } from '../game/trackGenerator';
import { CUSTOM_TRACK_TEMPLATES } from '../game/tracks';
import {
  ChaosLevel,
  CustomTrackBlueprint,
  TrackBiome,
  TrackLengthPreset,
  WeatherMode,
} from '../game/types';
import { CHAOS_LEVEL_OPTIONS, WEATHER_MODE_OPTIONS } from '../game/weather';

interface TrackDesignerModalProps {
  initialBlueprint: CustomTrackBlueprint;
  authorName?: string;
  onSave: (blueprint: CustomTrackBlueprint) => void;
  onSaveAndShare?: (blueprint: CustomTrackBlueprint) => void;
  onClose: () => void;
}

const LENGTH_OPTIONS: Array<{ id: TrackLengthPreset; label: string }> = [
  { id: 'short', label: 'Corta' },
  { id: 'medium', label: 'Media' },
  { id: 'long', label: 'Larga' },
];

export const TrackDesignerModal: React.FC<TrackDesignerModalProps> = ({
  initialBlueprint,
  authorName,
  onSave,
  onSaveAndShare,
  onClose,
}) => {
  const [blueprint, setBlueprint] = useState<CustomTrackBlueprint>(() => ({
    ...initialBlueprint,
    chaosLevel: initialBlueprint.chaosLevel ?? 'calm',
    points: initialBlueprint.points.map((p) => ({
      pos: [...p.pos] as [number, number, number],
      bankDeg: p.bankDeg,
    })),
    rampFractions: [...initialBlueprint.rampFractions],
    boostFractions: [...initialBlueprint.boostFractions],
  }));
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const draggingIdxRef = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  // Random generator preferences
  const [genLength, setGenLength] = useState<TrackLengthPreset>(
    initialBlueprint.lengthPreset ?? 'medium',
  );
  const [genBiome, setGenBiome] = useState<TrackBiome | 'random'>('random');
  const [genWeather, setGenWeather] = useState<WeatherMode | 'random'>('random');
  const [genChaos, setGenChaos] = useState<ChaosLevel | 'random'>('lively');

  const chaosLevel: ChaosLevel = blueprint.chaosLevel ?? 'calm';

  // Live smooth Catmull-Rom preview polyline
  const previewPath = useMemo(() => {
    const vecs = blueprint.points.map((p) => new THREE.Vector3(p.pos[0], 0, p.pos[2]));
    const curve = new THREE.CatmullRomCurve3(vecs, true, 'catmullrom', 0.45);
    const pts: string[] = [];
    for (let i = 0; i <= 120; i++) {
      const p = curve.getPointAt(i / 120);
      pts.push(`${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    }
    const hazardCount = chaosLevel === 'extreme' ? 6 : chaosLevel === 'lively' ? 3 : 0;
    const hazards = Array.from({ length: hazardCount }, (_, idx) => {
      const t = 0.14 + (idx / Math.max(1, hazardCount)) * 0.76;
      return curve.getPointAt(t);
    });

    return {
      poly: pts.join(' '),
      approxMeters: Math.round(curve.getLength()),
      ramps: blueprint.rampFractions.map((f) => curve.getPointAt(((f % 1) + 1) % 1)),
      boosts: blueprint.boostFractions.map((f) => curve.getPointAt(((f % 1) + 1) % 1)),
      hazards,
    };
  }, [blueprint, chaosLevel]);

  const toSvgCoords = (clientX: number, clientY: number): { x: number; z: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const nx = (clientX - rect.left) / rect.width;
    const ny = (clientY - rect.top) / rect.height;
    const x = Math.max(-108, Math.min(108, -120 + nx * 240));
    const z = Math.max(-88, Math.min(88, -100 + ny * 200));
    return { x: Math.round(x), z: Math.round(z) };
  };

  const handlePointMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const idx = draggingIdxRef.current;
    if (idx === null) return;
    const coords = toSvgCoords(e.clientX, e.clientY);
    if (!coords) return;
    setBlueprint((prev) => {
      const nextPts = prev.points.map((pt, i) =>
        i === idx ? { ...pt, pos: [coords.x, pt.pos[1], coords.z] as [number, number, number] } : pt,
      );
      return { ...prev, points: nextPts };
    });
  };

  const selectedPoint = blueprint.points[selectedIdx] ?? blueprint.points[0];

  const updateSelectedHeight = (h: number) => {
    setBlueprint((prev) => ({
      ...prev,
      points: prev.points.map((pt, i) =>
        i === selectedIdx ? { ...pt, pos: [pt.pos[0], h, pt.pos[2]] } : pt,
      ),
    }));
  };

  const setBiome = (biome: TrackBiome) => {
    setBlueprint((prev) => ({ ...prev, biome }));
  };

  const setWeather = (weather: WeatherMode) => {
    setBlueprint((prev) => ({ ...prev, weather }));
  };

  const setChaos = (nextChaos: ChaosLevel) => {
    setBlueprint((prev) => ({ ...prev, chaosLevel: nextChaos }));
  };

  const adjustRamps = (delta: number) => {
    setBlueprint((prev) => {
      const count = Math.max(0, Math.min(8, prev.rampFractions.length + delta));
      const rampFractions = Array.from({ length: count }, (_, idx) =>
        Number((((idx + 0.5) / Math.max(1, count)) * 0.85 + 0.08).toFixed(2)),
      );
      return { ...prev, rampFractions };
    });
  };

  const adjustBoosts = (delta: number) => {
    setBlueprint((prev) => {
      const count = Math.max(1, Math.min(8, prev.boostFractions.length + delta));
      const boostFractions = Array.from({ length: count }, (_, idx) =>
        Number((((idx + 0.25) / count) * 0.88 + 0.05).toFixed(2)),
      );
      return { ...prev, boostFractions };
    });
  };

  const applyTemplate = (tpl: CustomTrackBlueprint) => {
    setBlueprint({
      ...tpl,
      id: `custom-${Date.now().toString(36)}`,
      name: blueprint.name,
      chaosLevel: tpl.chaosLevel ?? 'calm',
      points: tpl.points.map((p) => ({
        pos: [...p.pos] as [number, number, number],
        bankDeg: p.bankDeg,
      })),
      rampFractions: [...tpl.rampFractions],
      boostFractions: [...tpl.boostFractions],
    });
    setSelectedIdx(0);
  };

  const handleGenerateRandom = () => {
    const generated = generateRandomTrackBlueprint({
      lengthPreset: genLength,
      biome: genBiome,
      weather: genWeather,
      chaosLevel: genChaos,
      authorName,
    });
    setBlueprint(generated);
    setSelectedIdx(0);
  };

  const buildFinalBlueprint = (): CustomTrackBlueprint => ({
    ...blueprint,
    id: blueprint.id || `custom-${Date.now().toString(36)}`,
    name: blueprint.name.trim() || 'Mi Circuito Turbo',
    authorName: authorName ?? blueprint.authorName,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Diseñador de pistas"
      className="fixed inset-0 z-40 bg-slate-950/80 flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-2xl bg-slate-950 border-2 border-slate-700 rounded-2xl p-4 sm:p-6 shadow-2xl space-y-3.5 max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="font-display font-black text-xl sm:text-2xl text-white">
              Diseñador y Generador de Pistas
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Genera circuitos aleatorios o arrastra los puntos naranjas para crear el tuyo
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar diseñador"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Procedural Random Track Generator */}
        <div className="bg-slate-900/90 border border-amber-500/40 rounded-xl p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-amber-300">
              <Dices className="w-4 h-4" />
              <span>Generador Aleatorio de Pistas</span>
            </div>
            <button
              type="button"
              data-testid="generate-random-track"
              onClick={handleGenerateRandom}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-black text-xs inline-flex items-center gap-1.5 shadow-[0_2px_0_#9a3412]"
            >
              <Dices className="w-3.5 h-3.5" />
              <span>Generar Pista</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <label className="block">
              <span className="text-[11px] font-bold text-slate-400">Longitud</span>
              <select
                aria-label="Longitud aleatoria"
                value={genLength}
                onChange={(e) => setGenLength(e.target.value as TrackLengthPreset)}
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white font-semibold"
              >
                {LENGTH_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-[11px] font-bold text-slate-400">Ambiente</span>
              <select
                aria-label="Ambiente aleatorio"
                value={genBiome}
                onChange={(e) => setGenBiome(e.target.value as TrackBiome | 'random')}
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white font-semibold"
              >
                <option value="random">Aleatorio</option>
                <option value="coastal_day">Costa Día</option>
                <option value="starry_night">Noche Estelar</option>
              </select>
            </label>

            <label className="block">
              <span className="text-[11px] font-bold text-slate-400">Clima</span>
              <select
                aria-label="Clima aleatorio"
                value={genWeather}
                onChange={(e) => setGenWeather(e.target.value as WeatherMode | 'random')}
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white font-semibold"
              >
                <option value="random">Aleatorio</option>
                {WEATHER_MODE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-[11px] font-bold text-slate-400">Estado de Caos</span>
              <select
                aria-label="Nivel de caos aleatorio"
                value={genChaos}
                onChange={(e) => setGenChaos(e.target.value as ChaosLevel | 'random')}
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white font-semibold"
              >
                <option value="random">Aleatorio</option>
                {CHAOS_LEVEL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Name, Biome & Templates */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <label className="block sm:col-span-1">
            <span className="text-xs font-bold text-slate-300">Nombre de pista</span>
            <input
              type="text"
              maxLength={24}
              value={blueprint.name}
              onChange={(e) => setBlueprint((prev) => ({ ...prev, name: e.target.value }))}
              className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-semibold text-sm focus:outline-none focus:border-sky-400"
            />
          </label>

          <div className="sm:col-span-1">
            <div className="text-xs font-bold text-slate-300 mb-1">Ambiente</div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setBiome('coastal_day')}
                className={`py-2 px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                  blueprint.biome === 'coastal_day'
                    ? 'bg-sky-600 border-white text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Día</span>
              </button>
              <button
                type="button"
                onClick={() => setBiome('starry_night')}
                className={`py-2 px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                  blueprint.biome === 'starry_night'
                    ? 'bg-indigo-600 border-white text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Noche</span>
              </button>
            </div>
          </div>

          <div className="sm:col-span-1">
            <div className="text-xs font-bold text-slate-300 mb-1">Plantilla base</div>
            <div className="grid grid-cols-2 gap-1.5">
              {CUSTOM_TRACK_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => applyTemplate(tpl.blueprint)}
                  className="py-2 px-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 truncate"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Default Weather & Chaos Level */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <div className="text-xs font-bold text-slate-300 mb-1">Clima por defecto</div>
            <div className="grid grid-cols-4 gap-1">
              {WEATHER_MODE_OPTIONS.map((wOpt) => {
                const active = (blueprint.weather ?? 'dynamic') === wOpt.id;
                return (
                  <button
                    key={wOpt.id}
                    type="button"
                    onClick={() => setWeather(wOpt.id)}
                    className={`py-1.5 px-1.5 rounded-xl border text-[11px] font-bold transition-colors ${
                      active
                        ? 'bg-sky-600 border-white text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {wOpt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-xs font-bold text-slate-300 mb-1 flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 text-rose-400" />
              <span>Nivel de Caos (clima rápido + obstáculos)</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {CHAOS_LEVEL_OPTIONS.map((cOpt) => {
                const active = chaosLevel === cOpt.id;
                return (
                  <button
                    key={cOpt.id}
                    type="button"
                    data-chaos={cOpt.id}
                    onClick={() => setChaos(cOpt.id)}
                    className={`py-1.5 px-1.5 rounded-xl border text-[11px] font-bold transition-colors ${
                      active
                        ? cOpt.id === 'extreme'
                          ? 'bg-rose-600 border-white text-white'
                          : cOpt.id === 'lively'
                          ? 'bg-amber-600 border-white text-white'
                          : 'bg-emerald-700 border-white text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {cOpt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Interactive 2D Spline Editor Canvas */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-400">
            <span>
              Longitud estimada: <strong className="text-white font-mono-num">{previewPath.approxMeters} m</strong> · {blueprint.points.length} curvas
            </span>
            <span>
              Cian: Turbo · Amarillo: Salto {previewPath.hazards.length > 0 ? `· Rosa: ${previewPath.hazards.length} Obstáculos` : ''}
            </span>
          </div>
          <div
            className={`rounded-2xl border-2 border-slate-700 overflow-hidden ${
              blueprint.biome === 'starry_night' ? 'bg-[#080e26]' : 'bg-[#17362b]'
            }`}
          >
            <svg
              ref={svgRef}
              viewBox="-120 -100 240 200"
              className="w-full h-52 sm:h-60 touch-none cursor-crosshair"
              onPointerMove={handlePointMove}
              onPointerUp={() => {
                draggingIdxRef.current = null;
              }}
              onPointerLeave={() => {
                draggingIdxRef.current = null;
              }}
            >
              <line x1="-120" y1="0" x2="120" y2="0" stroke="rgba(255,255,255,0.08)" strokeWidth="0.7" />
              <line x1="0" y1="-100" x2="0" y2="100" stroke="rgba(255,255,255,0.08)" strokeWidth="0.7" />

              <polygon
                points={previewPath.poly}
                fill="none"
                stroke="#0284c7"
                strokeWidth="12"
                strokeLinejoin="round"
              />
              <polygon
                points={previewPath.poly}
                fill="none"
                stroke="#ff5a00"
                strokeWidth="8.5"
                strokeLinejoin="round"
              />
              <polygon
                points={previewPath.poly}
                fill="none"
                stroke="rgba(255,255,255,0.45)"
                strokeWidth="1.2"
                strokeDasharray="3 3"
                strokeLinejoin="round"
              />

              {previewPath.boosts.map((b, i) => (
                <circle
                  key={`b-${i}`}
                  cx={b.x}
                  cy={b.z}
                  r="3.2"
                  fill="#22d3ee"
                  stroke="#0f172a"
                  strokeWidth="1"
                />
              ))}

              {previewPath.ramps.map((r, i) => (
                <rect
                  key={`r-${i}`}
                  x={r.x - 3.2}
                  y={r.z - 3.2}
                  width="6.4"
                  height="6.4"
                  rx="1.2"
                  fill="#fde047"
                  stroke="#0f172a"
                  strokeWidth="1"
                />
              ))}

              {previewPath.hazards.map((h, i) => (
                <polygon
                  key={`h-${i}`}
                  points={`${h.x},${h.z - 3.6} ${h.x + 3.4},${h.z + 2.8} ${h.x - 3.4},${h.z + 2.8}`}
                  fill="#fb7185"
                  stroke="#0f172a"
                  strokeWidth="0.9"
                />
              ))}

              {blueprint.points.map((pt, idx) => {
                const selected = idx === selectedIdx;
                return (
                  <g
                    key={idx}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.currentTarget as SVGGElement).ownerSVGElement?.setPointerCapture(e.pointerId);
                      draggingIdxRef.current = idx;
                      setSelectedIdx(idx);
                    }}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <circle
                      cx={pt.pos[0]}
                      cy={pt.pos[2]}
                      r={selected ? 7 : 5.5}
                      fill={selected ? '#ffffff' : '#ffedd5'}
                      stroke="#0f172a"
                      strokeWidth="2"
                    />
                    <text
                      x={pt.pos[0]}
                      y={pt.pos[2] + 2.2}
                      textAnchor="middle"
                      fontSize="5.5"
                      fontWeight="900"
                      fill="#0f172a"
                      pointerEvents="none"
                    >
                      {idx + 1}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Point Elevation + Ramps & Boosts Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
            <div className="flex items-center justify-between text-xs font-bold text-slate-200 mb-1.5">
              <span>Altura punto {selectedIdx + 1}</span>
              <span className="font-mono-num text-amber-300">{selectedPoint.pos[1].toFixed(0)} m</span>
            </div>
            <input
              type="range"
              min={4}
              max={22}
              step={1}
              value={selectedPoint.pos[1]}
              onChange={(e) => updateSelectedHeight(Number(e.target.value))}
              aria-label="Altura del punto seleccionado"
              className="w-full accent-orange-500"
            />
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-amber-300">Rampas de Salto</div>
              <div className="text-xs text-slate-300 font-mono-num">{blueprint.rampFractions.length} en pista</div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Quitar rampa"
                onClick={() => adjustRamps(-1)}
                className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white flex items-center justify-center"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Añadir rampa"
                onClick={() => adjustRamps(1)}
                className="w-9 h-9 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-sky-300">Zonas Turbo</div>
              <div className="text-xs text-slate-300 font-mono-num">{blueprint.boostFractions.length} en pista</div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Quitar turbo"
                onClick={() => adjustBoosts(-1)}
                className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white flex items-center justify-center"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Añadir turbo"
                onClick={() => adjustBoosts(1)}
                className="w-9 h-9 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 flex items-center justify-center"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-sm"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onSave(buildFinalBlueprint())}
            className="flex-1 py-3 px-4 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-display font-black text-sm flex items-center justify-center gap-2"
          >
            <Check className="w-4 h-4" />
            <span>Guardar Pista</span>
          </button>
          {onSaveAndShare && (
            <button
              type="button"
              data-testid="save-and-share-track"
              onClick={() => onSaveAndShare(buildFinalBlueprint())}
              className="flex-1 py-3 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-display font-black text-sm flex items-center justify-center gap-2"
            >
              <Share2 className="w-4 h-4" />
              <span>Guardar y Compartir Online</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
