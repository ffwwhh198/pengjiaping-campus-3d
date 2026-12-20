import React from 'react';
import { MessageCircle, ShieldAlert, Sparkles, UserPlus } from 'lucide-react';
import type { NpcEntity } from '../../npc/NpcTypes';

export type FocusMenuAction = 'greet' | 'provoke' | 'follow' | 'quest_or_chat';

interface NpcFocusMenuProps {
  target: NpcEntity | null;
  onSelect: (action: FocusMenuAction) => void;
}

/**
 * GTA V / RDR2 Right-Click Hold Contextual NPC Focus Menu:
 * Appears smoothly at bottom-right while holding Right Mouse near a friendly NPC.
 */
export const NpcFocusMenu: React.FC<NpcFocusMenuProps> = ({ target, onSelect }) => {
  if (!target) return null;

  const questLabel =
    target.profile?.id === 'npc_ajie'
      ? '发起 1v1 / 1v3 田径场切磋赛'
      : target.profile?.questTitle
        ? `委托：${target.profile.questTitle}`
        : '打开手机私聊 / 互动';

  return (
    <div className="fixed bottom-20 right-5 z-30 w-[268px] pointer-events-auto select-none">
      <div className="bg-slate-950/88 backdrop-blur-md border border-white/18 rounded-2xl p-3 shadow-2xl">
        <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
          <div>
            <div className="text-sm font-bold text-white flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: target.speakerColor }}
              />
              <span>{target.name}</span>
            </div>
            <div className="text-[11px] text-slate-400">
              {target.profile ? target.profile.role : '彭家坪校园路人'} · 右键聚焦中
            </div>
          </div>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 border border-amber-300/40">
            按 1~4
          </span>
        </div>

        <div className="flex flex-col gap-1.5 text-[12px]">
          <button
            type="button"
            onClick={() => onSelect('greet')}
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg bg-white/6 hover:bg-emerald-500/25 border border-transparent hover:border-emerald-400/40 text-left text-slate-100 transition"
          >
            <kbd className="px-1.5 py-0.5 rounded bg-black/50 text-emerald-300 font-mono text-[10px] font-bold">1</kbd>
            <MessageCircle className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
            <span>友好搭话</span>
          </button>

          <button
            type="button"
            onClick={() => onSelect('provoke')}
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg bg-white/6 hover:bg-rose-500/25 border border-transparent hover:border-rose-400/40 text-left text-slate-100 transition"
          >
            <kbd className="px-1.5 py-0.5 rounded bg-black/50 text-rose-300 font-mono text-[10px] font-bold">2</kbd>
            <ShieldAlert className="w-3.5 h-3.5 text-rose-300 shrink-0" />
            <span>幽默整活挑衅</span>
          </button>

          <button
            type="button"
            onClick={() => onSelect('follow')}
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg bg-white/6 hover:bg-sky-500/25 border border-transparent hover:border-sky-400/40 text-left text-slate-100 transition"
          >
            <kbd className="px-1.5 py-0.5 rounded bg-black/50 text-sky-300 font-mono text-[10px] font-bold">3</kbd>
            <UserPlus className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span>邀请同行（边走边聊）</span>
          </button>

          <button
            type="button"
            onClick={() => onSelect('quest_or_chat')}
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 border border-amber-400/35 text-left text-amber-100 transition"
          >
            <kbd className="px-1.5 py-0.5 rounded bg-black/50 text-amber-300 font-mono text-[10px] font-bold">4</kbd>
            <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="truncate">{questLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
