import React from 'react';
import { Crosshair, Shield, Swords, Zap } from 'lucide-react';
import type { ArenaSnapshot } from '../../combat/ArenaManager';
import type { CombatSnapshot } from '../../combat/CombatSystem';
import type { EquippedToolId, PlayerVitalState } from '../../core/PlayerStateMachine';

interface CombatHudOverlayProps {
  combat: CombatSnapshot;
  arena: ArenaSnapshot;
  vitals: PlayerVitalState;
  equippedTool: EquippedToolId;
  isAiming: boolean;
  basketballScore: number;
}

const TOOL_BADGE: Record<EquippedToolId, { icon: string; label: string }> = {
  fists: { icon: '✊', label: '徒手' },
  throwable: { icon: '❄️', label: '雪球/水球' },
  blaster: { icon: '🔫', label: '水弹枪' },
  basketball: { icon: '🏀', label: '篮球' },
  camera: { icon: '📸', label: '拍立得' },
};

export const CombatHudOverlay: React.FC<CombatHudOverlayProps> = ({
  combat,
  arena,
  vitals,
  equippedTool,
  isAiming,
  basketballScore,
}) => {
  const showCrosshair =
    isAiming && (equippedTool === 'blaster' || equippedTool === 'throwable' || equippedTool === 'basketball');

  return (
    <div className="fixed inset-0 pointer-events-none z-25 select-none">
      {/* Over-the-Shoulder Aim Reticle (Water Blaster / Snowball / Basketball) */}
      {showCrosshair && (
        <div className="fixed inset-0 flex items-center justify-center">
          <div className="relative flex items-center justify-center">
            <Crosshair className="w-7 h-7 text-sky-300 drop-shadow-[0_0_8px_rgba(56,189,248,0.85)]" />
            <div className="absolute -bottom-6 text-[10px] font-mono text-sky-200 bg-black/60 px-1.5 py-0.5 rounded whitespace-nowrap">
              左键发射 / 投掷
            </div>
          </div>
        </div>
      )}

      {/* Heavy Guard-Break Charge Bar */}
      {combat.chargeRatio > 0.08 && (
        <div className="fixed top-[56%] left-1/2 -translate-x-1/2 w-28">
          <div className="text-[10px] text-center text-amber-300 font-bold mb-1">蓄力破防重击</div>
          <div className="h-1.5 rounded-full bg-black/65 border border-white/20 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-400 to-rose-500 transition-all"
              style={{ width: `${Math.round(combat.chargeRatio * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Floating 2D Screen-Projected Opponent HP Bar & Telegraph Flash */}
      {combat.lockedTarget && combat.lockedTarget.visible && (
        <div
          className="fixed -translate-x-1/2 -translate-y-full transition-transform duration-75"
          style={{
            left: `${Math.max(12, Math.min(88, combat.lockedTarget.screenX))}%`,
            top: `${Math.max(14, Math.min(78, combat.lockedTarget.screenY))}%`,
          }}
        >
          <div className="bg-slate-950/85 backdrop-blur-sm border border-rose-400/55 rounded-lg px-2.5 py-1.5 min-w-[144px] shadow-xl">
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-white">
              <span>{combat.lockedTarget.name}</span>
              <span className="font-mono text-[10px] text-rose-300">
                {combat.lockedTarget.hp}/{combat.lockedTarget.maxHp}
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all"
                style={{ width: `${Math.max(0, (combat.lockedTarget.hp / combat.lockedTarget.maxHp) * 100)}%` }}
              />
            </div>
            {combat.lockedTarget.telegraphing && (
              <div className="mt-1 text-[10px] font-bold text-yellow-300 flex items-center gap-1 animate-pulse">
                <Zap className="w-3 h-3 fill-yellow-300" />
                出招前摇！按 Q 弹反 / Ctrl 闪避
              </div>
            )}
          </div>
        </div>
      )}

      {/* Track Stadium 1v1 / 1v3 Arena Wave Banner */}
      {arena.active && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 bg-slate-950/90 border border-rose-400/50 rounded-full px-3.5 py-1 flex items-center gap-2 shadow-xl">
          <Swords className="w-3.5 h-3.5 text-rose-400" />
          <span className="text-[11px] font-bold text-white">
            田径场擂台 · {arena.mode === '1v3' ? `1v3 第 ${arena.wave}/${arena.totalWaves} 场` : '1v1 切磋赛'}
          </span>
          <span className="text-[10.5px] text-amber-300 font-semibold">VS {arena.opponentName}</span>
        </div>
      )}

      {/* Combo Counter & Guard Indicator */}
      {(combat.comboCount >= 2 || combat.isGuarding) && (
        <div className={`fixed ${arena.active ? 'top-28' : 'top-20'} left-1/2 -translate-x-1/2 flex items-center gap-2`}>
          {combat.comboCount >= 2 && (
            <div className="bg-gradient-to-r from-amber-500/90 to-rose-500/90 text-white font-black text-sm px-3.5 py-1 rounded-full shadow-lg tracking-wider">
              {combat.comboCount} HIT COMBO!
            </div>
          )}
          {combat.isGuarding && (
            <div className="bg-sky-500/85 text-white text-xs font-bold px-3 py-1 rounded-full flex items-center gap-1 shadow">
              <Shield className="w-3.5 h-3.5" /> 格挡架势
            </div>
          )}
        </div>
      )}

      {/* GTA Bottom-Left Vitals & Equipped Tool Strip (sits cleanly just above Minimap!) */}
      <div className="fixed left-4 bottom-[224px] w-[220px] bg-slate-950/80 backdrop-blur-md border border-white/12 rounded-xl px-2.5 py-2 shadow-lg">
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <div className="flex justify-between text-[9.5px] text-emerald-300 font-semibold mb-0.5">
              <span>体力值 HP</span>
              <span className="font-mono">{Math.round(vitals.hp)}</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all"
                style={{ width: `${(vitals.hp / vitals.maxHp) * 100}%` }}
              />
            </div>
          </div>
          <div>
            <div className="flex justify-between text-[9.5px] text-sky-300 font-semibold mb-0.5">
              <span>耐力 SP</span>
              <span className="font-mono">{Math.round(vitals.stamina)}</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-sky-400 transition-all"
                style={{ width: `${(vitals.stamina / vitals.maxStamina) * 100}%` }}
              />
            </div>
          </div>
        </div>

        <div className="mt-1.5 pt-1.5 border-t border-white/10 flex items-center justify-between text-[10.5px] text-slate-200">
          <span className="font-semibold">
            {TOOL_BADGE[equippedTool].icon} {TOOL_BADGE[equippedTool].label}
            {equippedTool === 'throwable' && ` ×${vitals.throwableAmmo}`}
            {equippedTool === 'blaster' && ` ×${vitals.blasterAmmo}`}
            {equippedTool === 'basketball' && basketballScore > 0 && ` · 进球 ${basketballScore}`}
          </span>
          <span className="text-[9.5px] text-amber-300 font-mono">Tab 轮盘</span>
        </div>
      </div>
    </div>
  );
};
