import React, { useEffect } from 'react';
import { CheckCircle2, Circle, Compass, Navigation, X } from 'lucide-react';
import { EXTRA_TELEPORTS, LANDMARKS } from '../data/campusData';

interface TeleportMenuProps {
  visitedIds: Set<string>;
  onSelect: (id: string) => void;
  onClose: () => void;
}

export const TeleportMenu: React.FC<TeleportMenuProps> = ({
  visitedIds,
  onSelect,
  onClose,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm pointer-events-auto">
      <div className="glass-card rounded-3xl max-w-2xl w-full p-6 border border-white/20">
        <div className="flex items-center justify-between pb-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-400/20 border border-sky-300/40 flex items-center justify-center text-sky-300">
              <Navigation className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">彭家坪校区快捷传送</h2>
              <p className="text-xs text-slate-300">点击任意地标即可瞬移至门口前广场 · 已打卡 {visitedIds.size} / {LANDMARKS.length}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-white/8 hover:bg-white/15 text-slate-300 transition"
            aria-label="关闭传送菜单"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[60vh] overflow-y-auto pr-1">
          {LANDMARKS.map((lm, idx) => {
            const done = visitedIds.has(lm.id);
            return (
              <button
                key={lm.id}
                type="button"
                onClick={() => onSelect(lm.id)}
                className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white/6 hover:bg-white/14 border border-white/10 hover:border-amber-300/40 text-left transition group"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono text-amber-300/90">0{idx + 1}</span>
                    <span className="text-sm font-semibold text-white truncate group-hover:text-amber-200 transition">
                      {lm.name}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 truncate">{lm.tag} · {lm.zone}</div>
                </div>
                {done ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-amber-400/75 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-4 pt-3 border-t border-white/10">
          <div className="text-[11px] text-slate-400 mb-2 flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5" />
            <span>生活区快速前往</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {EXTRA_TELEPORTS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/12 border border-white/10 text-left transition"
              >
                <span className="text-xs font-medium text-slate-100">{item.name}</span>
                <span className="text-[10px] text-slate-400">{item.tag}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
