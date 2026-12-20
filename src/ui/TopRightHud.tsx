import React from 'react';
import {
  CloudFog,
  Compass,
  Eye,
  MapPin,
  MoonStar,
  Navigation,
  Smartphone,
  Sparkles,
  Sun,
  Sunset,
  User,
} from 'lucide-react';
import type { CameraViewMode } from '../controls/PlayerController';
import type { PerfTelemetry } from '../core/PerformanceGovernor';
import {
  ATMOSPHERE_LIST,
  ATMOSPHERE_PRESETS,
  LANDMARKS,
  type AtmospherePresetId,
} from '../data/campusData';
import type { QualityTier } from '../scene/AtmosphereManager';

interface TopRightHudProps {
  zoneName: string;
  visitedCount: number;
  atmosphere: AtmospherePresetId;
  quality: QualityTier;
  smartDrsEnabled: boolean;
  viewMode: CameraViewMode;
  altitude: number;
  telemetry: PerfTelemetry;
  showFpsBadge: boolean;
  onSelectAtmosphere: (id: AtmospherePresetId) => void;
  onSelectQuality: (tier: QualityTier) => void;
  onToggleSmartDrs: () => void;
  onCycleViewMode: () => void;
  onOpenTeleport: () => void;
  onTogglePhone: () => void;
}

const ATMO_ICONS: Record<AtmospherePresetId, React.ReactNode> = {
  sunset: <Sunset className="w-3.5 h-3.5" />,
  autumn: <Sun className="w-3.5 h-3.5" />,
  dawn: <CloudFog className="w-3.5 h-3.5" />,
  night: <MoonStar className="w-3.5 h-3.5" />,
};

const ATMO_SHORT: Record<AtmospherePresetId, string> = {
  sunset: '黄昏',
  autumn: '秋日',
  dawn: '晨雾',
  night: '夜景',
};

export const TopRightHud: React.FC<TopRightHudProps> = ({
  zoneName,
  visitedCount,
  atmosphere,
  quality,
  smartDrsEnabled,
  viewMode,
  altitude,
  telemetry,
  showFpsBadge,
  onSelectAtmosphere,
  onSelectQuality,
  onToggleSmartDrs,
  onCycleViewMode,
  onOpenTeleport,
  onTogglePhone,
}) => {
  const total = LANDMARKS.length;
  const pct = Math.round((visitedCount / total) * 100);

  const viewLabel =
    viewMode === 'third_person'
      ? '第三人称'
      : viewMode === 'first_person'
        ? '第一人称'
        : `航拍 ${Math.round(altitude)}m`;

  const viewIcon =
    viewMode === 'third_person' ? (
      <User className="w-3.5 h-3.5 text-amber-300" />
    ) : viewMode === 'first_person' ? (
      <Compass className="w-3.5 h-3.5 text-emerald-300" />
    ) : (
      <Eye className="w-3.5 h-3.5 text-sky-300" />
    );

  return (
    <div className="flex flex-col items-end gap-2 pointer-events-auto">
      <div className="glass-panel rounded-2xl px-3.5 py-2 w-[288px]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-[12.5px] font-semibold text-white truncate">{zoneName}</span>
          </div>
          <span className="text-[10px] font-semibold text-amber-300 shrink-0">
            地标 {visitedCount}/{total}
          </span>
        </div>

        {showFpsBadge && (
          <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-emerald-300/95 bg-black/40 px-2 py-0.5 rounded border border-white/10">
            <span>{telemetry.avg3sFps} FPS</span>
            <span>{telemetry.drawCalls} DC</span>
            <span>{telemetry.activeNpcs} NPC</span>
          </div>
        )}

        {/* Exploration Progress Bar */}
        <div className="mt-1.5">
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 via-orange-400 to-emerald-400 transition-all duration-500"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {/* 4 Atmosphere Presets */}
        <div className="mt-2.5 grid grid-cols-4 gap-1">
          {ATMOSPHERE_LIST.map((id) => {
            const active = atmosphere === id;
            const cfg = ATMOSPHERE_PRESETS[id];
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectAtmosphere(id)}
                title={`${cfg.label}：${cfg.subtitle}`}
                className={`flex items-center justify-center gap-1 py-1 px-1 rounded-lg text-[10.5px] font-medium transition ${
                  active
                    ? 'bg-amber-400/25 text-amber-200 border border-amber-300/50 shadow-sm'
                    : 'bg-white/5 text-slate-300 hover:bg-white/12 border border-transparent'
                }`}
              >
                {ATMO_ICONS[id]}
                <span>{ATMO_SHORT[id]}</span>
              </button>
            );
          })}
        </div>

        {/* 3-Tier Quality Toggle (Ultra / Balanced Default / Fast) + Smart 60 FPS DRS */}
        <div className="mt-2 flex items-center justify-between gap-1 text-[10px]">
          <div className="grid grid-cols-3 gap-1 flex-1">
            <button
              type="button"
              onClick={() => onSelectQuality('ultra')}
              className={`py-1 px-1 rounded-lg font-medium transition ${
                quality === 'ultra'
                  ? 'bg-gradient-to-r from-amber-500/30 to-orange-500/30 text-amber-100 border border-amber-300/50'
                  : 'bg-white/5 text-slate-300 hover:bg-white/12 border border-transparent'
              }`}
            >
              极致写实
            </button>
            <button
              type="button"
              onClick={() => onSelectQuality('balanced')}
              className={`py-1 px-1 rounded-lg font-medium transition ${
                quality === 'balanced'
                  ? 'bg-sky-500/25 text-sky-100 border border-sky-300/50'
                  : 'bg-white/5 text-slate-300 hover:bg-white/12 border border-transparent'
              }`}
            >
              均衡推荐
            </button>
            <button
              type="button"
              onClick={() => onSelectQuality('fast')}
              className={`py-1 px-1 rounded-lg font-medium transition ${
                quality === 'fast'
                  ? 'bg-emerald-500/25 text-emerald-100 border border-emerald-300/50'
                  : 'bg-white/5 text-slate-300 hover:bg-white/12 border border-transparent'
              }`}
            >
              极速流畅
            </button>
          </div>
          <button
            type="button"
            onClick={onToggleSmartDrs}
            title="以 60 帧为目标，持续掉帧时自动调整分辨率、路人和粒子数量"
            aria-pressed={smartDrsEnabled}
            className={`py-1 px-1.5 rounded-lg font-medium shrink-0 flex items-center gap-0.5 transition border ${
              smartDrsEnabled
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                : 'bg-white/5 text-slate-400 border-transparent'
            }`}
          >
            <Sparkles className="w-2.5 h-2.5" />
            <span>稳帧</span>
          </button>
        </div>

        {/* Camera, Phone & Teleport Quick Controls */}
        <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between gap-1 text-[10.5px]">
          <button
            type="button"
            onClick={onCycleViewMode}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/8 hover:bg-white/16 text-slate-100 border border-white/12 transition"
          >
            {viewIcon}
            <span>{viewLabel}</span>
            <kbd className="text-[9.5px] px-1 rounded bg-black/35 text-slate-300">V</kbd>
          </button>

          <button
            type="button"
            onClick={onTogglePhone}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/18 hover:bg-emerald-500/30 text-emerald-100 border border-emerald-400/30 transition"
            title="打开/收起校园智能手机 (↑ / B)"
          >
            <Smartphone className="w-3.5 h-3.5 text-emerald-300" />
            <span>手机</span>
            <kbd className="text-[9.5px] px-1 rounded bg-black/35 text-emerald-200">↑</kbd>
          </button>

          <button
            type="button"
            onClick={onOpenTeleport}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/8 hover:bg-white/16 text-slate-200 border border-white/12 transition"
          >
            <Navigation className="w-3 h-3 text-sky-300" />
            <span>传送</span>
            <kbd className="text-[9.5px] px-1 rounded bg-black/35 text-slate-300">M</kbd>
          </button>
        </div>
      </div>
    </div>
  );
};
