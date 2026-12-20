import React from 'react';
import { Sparkles } from 'lucide-react';
import type { CameraViewMode } from '../controls/PlayerController';
import type { PlayerMainState } from '../core/PlayerStateMachine';
import type { LandmarkInfo } from '../data/campusData';

const hints = {
  WALK: [['WASD','移动'],['Space','跳跃 / 跑酷'],['E','互动'],['F','上车'],['Tab','轮盘'],['↑ / B','手机'],['Q / Ctrl','格斗'],['G','动作'],['V','视角']],
  COMBAT: [['左键','连击 / 蓄力'],['Q','格挡 / 弹反'],['Ctrl / Alt','闪避'],['F','上车'],['Tab','轮盘']],
  DRIVING: [['W / S','加减速'],['A / D','转向'],['Shift','加速'],['V','视角'],['F','下车'],['R','重置']],
  HIJACKING: [['F / Esc','中断'],['WASD','取消并移动'],['R','重置']],
  SWIM: [['WASD','游动'],['Shift','冲刺'],['Space','靠岸攀爬'],['R','重置']],
  PHONE: [['WASD','慢走'],['B / F / Esc','收起手机']],
  SIT: [['WASD / Space','起身']],
  PARKOUR: [['R','重置']],
  drone: [['WASD','飞行'],['Q / E','升降'],['Shift','加速'],['V','退出航拍']],
};

interface CrosshairAndPromptProps {
  nearbyLandmark: LandmarkInfo | null;
  visitedIds: Set<string>;
  viewMode: CameraViewMode;
  playerState: PlayerMainState;
  isPointerLocked: boolean;
  onTriggerCheckin: (landmark: LandmarkInfo) => void;
}

export const CrosshairAndPrompt: React.FC<CrosshairAndPromptProps> = ({
  nearbyLandmark,
  visitedIds,
  viewMode,
  playerState,
  isPointerLocked,
  onTriggerCheckin,
}) => {
  const isDroneMode = viewMode === 'drone';
  const controls=hints[isDroneMode && playerState!=='PHONE'?'drone':playerState];

  return (
    <>
      {isPointerLocked && viewMode === 'first_person' && (
        <div className="fixed inset-0 pointer-events-none flex items-center justify-center z-10">
          <div className="w-2 h-2 rounded-full border border-white/75 bg-white/25 shadow" />
        </div>
      )}

      {nearbyLandmark && !isDroneMode && playerState === 'WALK' && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 z-20 pointer-events-auto">
          <button
            type="button"
            onClick={() => onTriggerCheckin(nearbyLandmark)}
            className="animate-float-slow glass-card rounded-full px-4 py-2 flex items-center gap-2.5 hover:border-amber-300/60 transition group"
          >
            <span className="w-6 h-6 rounded-full bg-amber-400/20 border border-amber-300/60 flex items-center justify-center text-amber-300 font-bold text-xs">
              E
            </span>
            <div className="text-left">
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>
                  按 <span className="text-amber-300">E</span> 打卡 · {nearbyLandmark.name}
                </span>
              </div>
              <div className="text-[10px] text-slate-300">
                {visitedIds.has(nearbyLandmark.id) ? '已打卡 · 查阅校史简介' : nearbyLandmark.tag}
              </div>
            </div>
          </button>
        </div>
      )}

      <div className="fixed bottom-2 left-[53%] -translate-x-1/2 z-10 pointer-events-none">
        <div className="glass-panel rounded-full px-3 py-1 text-[10px] text-slate-200/90 flex items-center gap-2.5 whitespace-nowrap">
          {controls.map(([key,label])=>(
            <span key={key}>
              <kbd className="px-1 py-0.5 rounded bg-white/10 text-amber-200 font-mono text-[9.5px]">{key}</kbd> {label}
            </span>
          ))}
        </div>
      </div>
    </>
  );
};
