import React from 'react';
import { Flame, Package, ShieldCheck, Sparkles } from 'lucide-react';
import type { PromptNoticeEvent } from '../../core/EventBus';
import type { PlayerMainState } from '../../core/PlayerStateMachine';
import type { DeliveryRaceSnapshot } from '../../sandbox/VehicleManager';

export interface ContextPromptItem {
  key: string;
  label: string;
  sublabel?: string;
}

interface TopLeftPromptBoxProps {
  contextPrompts: ContextPromptItem[];
  notice: PromptNoticeEvent | null;
  playerState: PlayerMainState;
  staminaBuffSec: number;
  delivery: DeliveryRaceSnapshot;
  activeQuestText: string | null;
  vehicleSpeedKmh: number;
  vehicleLabel: string | null;
}

export const TopLeftPromptBox: React.FC<TopLeftPromptBoxProps> = ({
  contextPrompts,
  notice,
  playerState,
  staminaBuffSec,
  delivery,
  activeQuestText,
  vehicleSpeedKmh,
  vehicleLabel,
}) => {
  return (
    <div className="flex flex-col gap-2 w-[264px] pointer-events-none select-none">
      {/* GTA Black-Backdrop Context Prompt Box */}
      {contextPrompts.length > 0 && (
        <div className="bg-slate-950/85 backdrop-blur-md border-l-[3px] border-amber-400 rounded-r-xl px-3.5 py-2.5 shadow-xl">
          <div className="flex flex-col gap-1.5">
            {contextPrompts.slice(0, 3).map((item, idx) => (
              <div key={`${item.key}-${idx}`} className="flex items-start gap-2.5">
                <kbd className="shrink-0 mt-0.5 min-w-[24px] text-center px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-300/60 text-amber-200 font-mono text-[11px] font-bold">
                  {item.key}
                </kbd>
                <div className="min-w-0">
                  <div className="text-[12.5px] font-semibold text-white leading-tight">{item.label}</div>
                  {item.sublabel && (
                    <div className="text-[10.5px] text-slate-300/90 leading-snug mt-0.5">{item.sublabel}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Event / Achievement Notice */}
      {notice && (
        <div className="bg-slate-950/85 backdrop-blur-md border border-white/15 border-l-[3px] border-l-sky-400 rounded-xl px-3.5 py-2 shadow-lg">
          <div className="text-[12.5px] font-semibold text-sky-200 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span>{notice.title}</span>
          </div>
          <div className="text-[11px] text-slate-200/90 mt-0.5 leading-snug">{notice.body}</div>
        </div>
      )}

      {/* Active Vehicle Speedometer Pill */}
      {playerState === 'DRIVING' && vehicleLabel && (
        <div className="bg-slate-950/85 border border-emerald-400/35 rounded-xl px-3.5 py-2 flex items-center justify-between">
          <div>
            <div className="text-[11px] text-emerald-300 font-semibold">{vehicleLabel}</div>
            <div className="text-[10px] text-slate-300">W / S 加减速 · A / D 转向</div>
          </div>
          <div className="text-right font-mono">
            <span className="text-lg font-bold text-white">{vehicleSpeedKmh}</span>
            <span className="text-[10px] text-slate-400 ml-0.5">km/h</span>
          </div>
        </div>
      )}

      {/* Lao Zhou 60-Second Express Delivery Timer */}
      {delivery.active && (
        <div className="bg-amber-950/85 backdrop-blur-md border border-amber-400/60 rounded-xl px-3.5 py-2">
          <div className="flex items-center justify-between text-[12px] font-bold text-amber-200">
            <span className="flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-amber-300" />
              极速送件 → {delivery.destinationLabel}
            </span>
            <span className="font-mono text-sm text-amber-300">{delivery.timeRemaining.toFixed(1)}s</span>
          </div>
          <div className="text-[10.5px] text-amber-100/85 mt-0.5">距目标约 {delivery.distMeters} 米</div>
        </div>
      )}

      {/* Ma Ayi Beef-Noodle 60s Double Stamina Buff */}
      {staminaBuffSec > 0 && (
        <div className="bg-emerald-950/80 backdrop-blur-md border border-emerald-400/45 rounded-xl px-3 py-1.5 flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1.5 text-emerald-200 font-semibold">
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            牛肉面 Buff · 体力上限 & 恢复 ×2
          </span>
          <span className="font-mono text-emerald-300">{Math.ceil(staminaBuffSec)}s</span>
        </div>
      )}

      {/* Active Side Quest Reminder */}
      {activeQuestText && (
        <div className="bg-slate-950/75 backdrop-blur-md border border-white/10 rounded-xl px-3 py-1.5 flex items-center gap-2 text-[11px] text-slate-200">
          <ShieldCheck className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span className="truncate">{activeQuestText}</span>
        </div>
      )}
    </div>
  );
};
