import React from 'react';
import { Award, X } from 'lucide-react';

interface CelebrationBannerProps {
  onDismiss: () => void;
}

export const CelebrationBanner: React.FC<CelebrationBannerProps> = ({ onDismiss }) => {
  return (
    <div className="fixed top-6 left-1/2 -translate-x-1/2 z-50 pointer-events-auto">
      <div className="glass-card rounded-2xl px-6 py-4 border border-amber-300/50 flex items-center gap-4 shadow-2xl">
        <div className="w-11 h-11 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-slate-950 shrink-0">
          <Award className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-base font-bold text-amber-200">
            恭喜完成彭家坪校区全地标探索（8 / 8）！
          </h3>
          <p className="text-xs text-slate-200/90 mt-0.5">
            你已走遍西门、问鼎堂、宜海、教学楼群与田径场，可按 V 键升空无人机自由航拍欣赏兰州秋日夜景。
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="p-1 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 transition"
          aria-label="关闭庆祝提示"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
