import React from 'react';
import { Shield, Star } from 'lucide-react';
import type { WantedStateSnapshot } from '../../npc/WantedSystem';

interface WantedStarsHudProps {
  wanted: WantedStateSnapshot;
}

/**
 * Campus Discipline Wanted Stars (★☆☆ 1..3 Stars):
 * Stacked cleanly inside the top-right HUD column below TopRightHud.
 */
export const WantedStarsHud: React.FC<WantedStarsHudProps> = ({ wanted }) => {
  if (wanted.stars <= 0 && wanted.lectureRemaining <= 0) return null;

  return (
    <div className="bg-slate-950/90 border border-amber-400/45 rounded-2xl px-3.5 py-2.5 w-[284px] shadow-xl pointer-events-none select-none">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold text-amber-200 flex items-center gap-1.5">
          <Shield className="w-3.5 h-3.5 text-sky-400" />
          保安大叔关注度
        </span>
        <div className="flex items-center gap-1">
          {[1, 2, 3].map((i) => {
            const lit = i <= wanted.stars;
            return (
              <Star
                key={i}
                className={`w-4 h-4 ${
                  lit
                    ? wanted.isCoolingDown
                      ? 'text-sky-300 fill-sky-300 animate-pulse'
                      : 'text-amber-400 fill-amber-400 animate-bounce'
                    : 'text-slate-600'
                }`}
              />
            );
          })}
        </div>
      </div>

      {wanted.lectureRemaining > 0 ? (
        <div className="mt-1.5 text-[11px] text-amber-100 bg-amber-500/20 border border-amber-400/35 rounded-lg px-2 py-1">
          📢 口头校规科普中：{wanted.lectureRemaining.toFixed(1)}s（零扣分原地放行）
        </div>
      ) : wanted.isCoolingDown ? (
        <div className="mt-1.5">
          <div className="flex items-center justify-between text-[10.5px] text-emerald-300 mb-1">
            <span>{wanted.inSafeZoneLabel || '正在安全消星'}</span>
            <span className="font-mono">{wanted.cooldownRemaining.toFixed(1)}s</span>
          </div>
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-emerald-400 transition-all"
              style={{ width: `${Math.max(0, (wanted.cooldownRemaining / 15) * 100)}%` }}
            />
          </div>
        </div>
      ) : (
        <div className="mt-1 text-[10.5px] text-slate-300">
          躲进 <span className="text-amber-300 font-semibold">银杏林深处</span> 或 <span className="text-sky-300 font-semibold">问鼎堂室内</span> 15秒消星
        </div>
      )}
    </div>
  );
};
