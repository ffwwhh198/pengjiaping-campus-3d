import React from 'react';
import { Bike, Keyboard, Smartphone, Sparkles, Swords, Users, Waves } from 'lucide-react';

interface SplashScreenProps {
  ready: boolean;
  onStart: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ ready,onStart }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-gradient-to-b from-slate-950/[0.68] via-slate-950/[0.32] to-slate-950/[0.80] backdrop-blur-[6px] pointer-events-auto">
      <div className="glass-card rounded-3xl max-w-2xl w-full p-7 border border-white/20 text-center">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-amber-400/15 border border-amber-300/40 text-amber-200 text-xs font-medium tracking-wide mb-3.5">
          <Sparkles className="w-3.5 h-3.5" />
          <span>问鼎堂室内探索 · 银杏林骑行 · 宜海畅游</span>
        </div>

        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
          兰州理工大学 · 彭家坪校区
          <span className="block text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-orange-300 to-sky-300 mt-1 text-2xl sm:text-3xl">
            3D 开放世界校园探索
          </span>
        </h1>

        <p className="mt-2.5 text-sm text-slate-200/85 max-w-xl mx-auto leading-relaxed">
          从西门出发，骑车穿过银杏林，到田径场切磋，或在问鼎堂坐电梯上三楼。用手机里的「角色形象」为自己和 12 位校园角色设置照片。
        </p>

        <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-left">
          <div className="rounded-xl bg-white/6 border border-white/10 p-3">
            <div className="flex items-center gap-1.5 text-amber-300 text-xs font-semibold">
              <Keyboard className="w-3.5 h-3.5" />
              <span>WASD · Shift · Space</span>
            </div>
            <p className="text-[11px] text-slate-300 mt-1">步行 / 疾跑 / 智能跑酷翻越与攀爬</p>
          </div>
          <div className="rounded-xl bg-white/6 border border-white/10 p-3">
            <div className="flex items-center gap-1.5 text-sky-300 text-xs font-semibold">
              <Users className="w-3.5 h-3.5" />
              <span>E 互动 · 右键聚焦</span>
            </div>
            <p className="text-[11px] text-slate-300 mt-1">12 位命名角色 + 8 类路人 · 摸胖橘大黄</p>
          </div>
          <div className="rounded-xl bg-white/6 border border-white/10 p-3">
            <div className="flex items-center gap-1.5 text-emerald-300 text-xs font-semibold">
              <Smartphone className="w-3.5 h-3.5" />
              <span>↑ / B 校园智能手机</span>
            </div>
            <p className="text-[11px] text-slate-300 mt-1">通话 · 微聊(支持 AI) · 拍立得 · 作弊码</p>
          </div>
          <div className="rounded-xl bg-white/6 border border-white/10 p-3">
            <div className="flex items-center gap-1.5 text-rose-300 text-xs font-semibold">
              <Swords className="w-3.5 h-3.5" />
              <span>Tab 轮盘 · 格斗切磋</span>
            </div>
            <p className="text-[11px] text-slate-300 mt-1">左键连击或蓄力 · Q 格挡 · Ctrl / Alt 闪避</p>
          </div>
          <div className="rounded-xl bg-white/6 border border-white/10 p-3">
            <div className="flex items-center gap-1.5 text-orange-300 text-xs font-semibold">
              <Bike className="w-3.5 h-3.5" />
              <span>F 上下车或拦停 · H 鸣笛</span>
            </div>
            <p className="text-[11px] text-slate-300 mt-1">单车 · 电驴 · 滑板 · 摆渡车 · 轿车</p>
          </div>
          <div className="rounded-xl bg-white/6 border border-white/10 p-3">
            <div className="flex items-center gap-1.5 text-cyan-300 text-xs font-semibold">
              <Waves className="w-3.5 h-3.5" />
              <span>宜海跳水 · G 动作</span>
            </div>
            <p className="text-[11px] text-slate-300 mt-1">自由入水畅游撑岸 · 6 种自由动作</p>
          </div>
        </div>

        <button
          type="button"
          disabled={!ready}
          onClick={onStart}
          className="mt-6 px-9 py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 via-orange-400 to-amber-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-bold text-base shadow-[0_0_32px_rgba(251,191,36,0.45)] transition transform hover:scale-[1.02] active:scale-[0.99]"
        >
          {ready?'进入彭家坪开放世界校园':'正在准备校园场景与角色…'}
        </button>
      </div>
    </div>
  );
};
