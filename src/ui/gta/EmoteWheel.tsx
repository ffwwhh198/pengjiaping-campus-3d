import React from 'react';
import type { EmoteId } from '../../player/SandboxActions';

interface EmoteSlot {
  id: EmoteId;
  icon: string;
  label: string;
  angleDeg: number;
}

const EMOTES: EmoteSlot[] = [
  { id: 'provoke', icon: '🤙', label: '挑衅勾手', angleDeg: -90 },
  { id: 'wave', icon: '👋', label: '热情挥手', angleDeg: -30 },
  { id: 'dance', icon: '🕺', label: '街头热舞', angleDeg: 30 },
  { id: 'cheer', icon: '🙌', label: '振臂欢呼', angleDeg: 90 },
  { id: 'pushup', icon: '💪', label: '原地俯卧撑', angleDeg: 150 },
  { id: 'sit', icon: '🧘', label: '席地而坐', angleDeg: 210 },
];

interface EmoteWheelProps {
  open: boolean;
  onSelect: (id: EmoteId) => void;
  onClose: () => void;
}

export const EmoteWheel: React.FC<EmoteWheelProps> = ({ open, onSelect, onClose }) => {
  if (!open) return null;
  const r = 116;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/25 pointer-events-auto select-none"
      onClick={onClose}
    >
      <div
        className="relative w-[320px] h-[320px] flex items-center justify-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="absolute inset-6 rounded-full border border-sky-300/35 bg-slate-950/65 shadow-2xl" />
        <div className="absolute inset-[102px] rounded-full bg-slate-950/90 border border-white/15 flex flex-col items-center justify-center text-center">
          <div className="text-[10px] font-bold text-sky-300 tracking-wider">动作轮盘</div>
          <div className="text-[11px] text-slate-300 mt-0.5">点击触发动作</div>
        </div>

        {EMOTES.map((em) => {
          const rad = (em.angleDeg * Math.PI) / 180;
          const x = Math.cos(rad) * r;
          const y = Math.sin(rad) * r;
          return (
            <button
              key={em.id}
              type="button"
              onClick={() => {
                onSelect(em.id);
                onClose();
              }}
              style={{ transform: `translate(${x}px, ${y}px)` }}
              className="absolute w-[84px] h-[84px] rounded-2xl bg-slate-900/88 hover:bg-sky-500/30 border border-white/15 hover:border-sky-300 flex flex-col items-center justify-center gap-0.5 transition hover:scale-110"
            >
              <span className="text-2xl leading-none">{em.icon}</span>
              <span className="text-[11px] font-semibold text-white mt-0.5">{em.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
