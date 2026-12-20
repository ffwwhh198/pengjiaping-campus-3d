import React from 'react';
import type { EquippedToolId } from '../../core/PlayerStateMachine';

interface WheelSlot {
  id: EquippedToolId;
  icon: string;
  label: string;
  desc: string;
  angleDeg: number;
}

const SLOTS: WheelSlot[] = [
  { id: 'fists', icon: '✊', label: '徒手格斗', desc: '四连击 / 长按破防 / Q 弹反', angleDeg: -90 },
  { id: 'throwable', icon: '❄️', label: '雪球 / 水球', desc: '右键抛物线瞄准 · 减速水花', angleDeg: -18 },
  { id: 'blaster', icon: '🔫', label: '竞技水弹枪', desc: '越肩精准连射 · 击退水弹', angleDeg: 54 },
  { id: 'basketball', icon: '🏀', label: '物理篮球', desc: '拍球抛投 · 球场空心入网计分', angleDeg: 126 },
  { id: 'camera', icon: '📸', label: '校园拍立得', desc: '无 HUD 滤镜取景 · 路人比耶', angleDeg: 198 },
];

interface RadialToolWheelProps {
  open: boolean;
  equipped: EquippedToolId;
  throwableAmmo: number;
  blasterAmmo: number;
  onSelect: (id: EquippedToolId) => void;
}

/**
 * GTA Bullet-Time Radial Tool / Weapon Wheel (Hold Tab -> 0.25x World Slow-Mo):
 */
export const RadialToolWheel: React.FC<RadialToolWheelProps> = ({
  open,
  equipped,
  throwableAmmo,
  blasterAmmo,
  onSelect,
}) => {
  if (!open) return null;

  const activeSlot = SLOTS.find((s) => s.id === equipped) || SLOTS[0];
  const radius = 122;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/24 pointer-events-auto select-none">
      <div className="relative w-[340px] h-[340px] flex items-center justify-center">
        {/* Outer translucent GTA radial ring */}
        <div className="absolute inset-4 rounded-full border-2 border-amber-300/35 bg-slate-950/60 shadow-[0_0_50px_rgba(0,0,0,0.65)]" />
        <div className="absolute inset-[96px] rounded-full border border-white/15 bg-slate-950/88 flex flex-col items-center justify-center text-center px-3">
          <div className="text-[10px] font-bold tracking-widest text-amber-300 uppercase">0.25× 子弹时间</div>
          <div className="text-sm font-bold text-white mt-0.5">{activeSlot.label}</div>
          <div className="text-[10px] text-slate-300 mt-0.5 leading-tight">{activeSlot.desc}</div>
        </div>

        {/* 5 Radial Slots */}
        {SLOTS.map((slot) => {
          const rad = (slot.angleDeg * Math.PI) / 180;
          const x = Math.cos(rad) * radius;
          const y = Math.sin(rad) * radius;
          const selected = slot.id === equipped;
          const ammoLabel =
            slot.id === 'throwable'
              ? `×${throwableAmmo}`
              : slot.id === 'blaster'
                ? `×${blasterAmmo}`
                : null;

          return (
            <button
              key={slot.id}
              type="button"
              onMouseEnter={() => onSelect(slot.id)}
              onClick={() => onSelect(slot.id)}
              style={{ transform: `translate(${x}px, ${y}px)` }}
              className={`absolute w-[92px] h-[92px] rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-all border ${
                selected
                  ? 'bg-amber-400/30 border-amber-300 scale-110 shadow-[0_0_24px_rgba(251,191,36,0.45)]'
                  : 'bg-slate-900/85 border-white/15 hover:bg-slate-800/90 hover:border-white/35'
              }`}
            >
              <span className="text-2xl leading-none">{slot.icon}</span>
              <span className="text-[11px] font-semibold text-white mt-0.5">{slot.label}</span>
              {ammoLabel && (
                <span className="text-[10px] font-mono text-sky-300 font-bold">{ammoLabel}</span>
              )}
            </button>
          );
        })}

        <div className="absolute -bottom-8 text-[11px] text-slate-200/90 bg-black/65 px-3 py-1 rounded-full border border-white/15">
          松开 <kbd className="text-amber-300 font-mono font-bold">Tab</kbd> 确认切换装备
        </div>
      </div>
    </div>
  );
};
