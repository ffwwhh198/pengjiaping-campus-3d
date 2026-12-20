import React, { useEffect } from 'react';
import { CheckCircle2, MapPin, X } from 'lucide-react';
import { LANDMARKS, type LandmarkInfo } from '../data/campusData';

interface CheckinModalProps {
  landmark: LandmarkInfo;
  visitedCount: number;
  onClose: () => void;
}

export const CheckinModal: React.FC<CheckinModalProps> = ({
  landmark,
  visitedCount,
  onClose,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'Enter') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-sm pointer-events-auto">
      <div className="glass-card rounded-3xl max-w-lg w-full overflow-hidden border border-white/20">
        {/* Accent top bar */}
        <div
          className="h-1.5 w-full"
          style={{ background: `linear-gradient(90deg, ${landmark.color}, #F59E0B, #34D399)` }}
        />
        <div className="p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-amber-400/15 text-amber-200 border border-amber-300/30 mb-2">
                <MapPin className="w-3.5 h-3.5" />
                <span>{landmark.tag}</span>
                <span className="opacity-50">·</span>
                <span>{landmark.builtYear}</span>
              </div>
              <h2 className="text-2xl font-bold text-white tracking-tight">{landmark.name}</h2>
              <p className="text-xs text-slate-400 tracking-wide uppercase mt-0.5">
                {landmark.englishName}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full bg-white/8 hover:bg-white/16 text-slate-300 transition"
              aria-label="关闭"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <p className="mt-4 text-sm text-amber-100/95 leading-relaxed bg-white/5 rounded-xl p-3.5 border border-white/10">
            {landmark.summary}
          </p>

          <p className="mt-3.5 text-sm text-slate-200/90 leading-7">{landmark.story}</p>

          <div className="mt-6 flex items-center justify-between pt-4 border-t border-white/10">
            <div className="flex items-center gap-2 text-emerald-300 text-sm font-medium">
              <CheckCircle2 className="w-4 h-4" />
              <span>
                打卡成功 · 探索进度 {visitedCount} / {LANDMARKS.length}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-semibold text-sm shadow-lg transition"
            >
              继续探索
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
