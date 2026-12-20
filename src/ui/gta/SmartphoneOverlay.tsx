import React, { useEffect, useRef, useState } from 'react';
import {
  Battery,
  Camera,
  ChevronLeft,
  Download,
  MapPin,
  MessageSquare,
  Phone,
  PhoneCall,
  Send,
  Settings,
  Signal,
  Sparkles,
  ScanFace,
  Wifi,
  X,
} from 'lucide-react';
import type { AtmospherePresetId } from '../../data/campusData';
import type { PlayerCheats } from '../../core/PlayerStateMachine';
import { NAMED_NPC_PROFILES } from '../../npc/NpcProfiles';
import type { NamedNpcProfile } from '../../npc/NpcTypes';
import type { QualityTier } from '../../scene/AtmosphereManager';
import type { FaceLibrary } from '../../character/FaceLibrary';
import { FaceEditor } from './FaceEditor';

export type PhoneAppId = 'home' | 'contacts' | 'wechat' | 'camera' | 'teleport' | 'settings' | 'face';
export type PhotoFilterId = 'none' | 'sunset' | 'ginkgo' | 'vintage';

interface ChatMessage {
  sender: 'me' | 'npc';
  text: string;
  time: string;
}

interface CapturedPhoto {
  id: string;
  dataUrl: string;
  filterLabel: string;
  timestamp: string;
}

interface AiApiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

const AI_CONFIG_KEY = 'lut_campus_ai_config_v1';

function loadAiConfig(): AiApiConfig {
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (raw) return JSON.parse(raw) as AiApiConfig;
  } catch {
    // Ignore storage read error
  }
  return { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' };
}

const FAST_TRAVEL_STOPS = [
  { id: 'west_gate', label: '彭家坪西门', tag: '礼仪主入口' },
  { id: 'wending_lobby', label: '问鼎堂 1F 中庭', tag: '室内大厅 · 李老师' },
  { id: 'wending_3f', label: '问鼎堂 3F 阅览廊', tag: '全景书架区' },
  { id: 'yihai', label: '宜海亲水栈道', tag: '跳水游泳 / 陈默' },
  { id: 'weiyun_ginkgo', label: '深秋银杏林', tag: '吉他手苏晴 / 胖橘' },
  { id: 'yuxianglou', label: '裕香楼学生餐厅', tag: '马阿姨牛肉面 Buff' },
  { id: 'stadium', label: '西区标准田径场', tag: '阿杰 1v1 / 1v3 擂台' },
  { id: 'shujuanlou', label: '舒卷楼教学群', tag: '赵明趣味问答' },
];

const FILTER_OPTIONS: { id: PhotoFilterId; label: string; css: string }[] = [
  { id: 'none', label: '原图写实', css: 'none' },
  { id: 'sunset', label: '黄昏暖调', css: 'contrast(1.1) saturate(1.28) sepia(0.18)' },
  { id: 'ginkgo', label: '深秋银杏', css: 'brightness(1.06) saturate(1.42) hue-rotate(-6deg)' },
  { id: 'vintage', label: '复古胶片', css: 'contrast(1.14) sepia(0.32) saturate(0.88)' },
];

interface SmartphoneOverlayProps {
  faces?: FaceLibrary;
  open: boolean;
  initialApp?: PhoneAppId;
  initialChatNpcId?: string;
  atmosphere: AtmospherePresetId;
  quality: QualityTier;
  smartDrsEnabled: boolean;
  cheats: PlayerCheats;
  showFpsBadge: boolean;
  voiceEnabled: boolean;
  onClose: () => void;
  onCallNpc: (npc: NamedNpcProfile) => void;
  onSummonNpc: (npcId: string) => void;
  onTeleport: (destId: string) => void;
  onSetAtmosphere: (preset: AtmospherePresetId) => void;
  onSetQuality: (tier: QualityTier) => void;
  onToggleSmartDrs: () => void;
  onTogglePerfProbe: () => void;
  onToggleCheat: (key: keyof PlayerCheats) => void;
  onClearStars: () => void;
  onToggleFpsBadge: () => void;
  onToggleVoice: () => void;
  onCapturePhoto: (filterCss: string) => string | null;
}

export const SmartphoneOverlay: React.FC<SmartphoneOverlayProps> = ({
  faces,
  open,
  initialApp = 'home',
  initialChatNpcId,
  atmosphere,
  quality,
  smartDrsEnabled,
  cheats,
  showFpsBadge,
  voiceEnabled,
  onClose,
  onCallNpc,
  onSummonNpc,
  onTeleport,
  onSetAtmosphere,
  onSetQuality,
  onToggleSmartDrs,
  onTogglePerfProbe,
  onToggleCheat,
  onClearStars,
  onToggleFpsBadge,
  onToggleVoice,
  onCapturePhoto,
}) => {
  const [app, setApp] = useState<PhoneAppId>(initialApp);
  const [callingNpc, setCallingNpc] = useState<NamedNpcProfile | null>(null);
  const [callSec, setCallSec] = useState(0);

  const [chatNpcId, setChatNpcId] = useState<string>(initialChatNpcId || 'npc_linxi');
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatHistory, setChatHistory] = useState<Record<string, ChatMessage[]>>(() => {
    const init: Record<string, ChatMessage[]> = {};
    for (const p of NAMED_NPC_PROFILES) {
      init[p.id] = [
        {
          sender: 'npc',
          text: p.greetings.sunset,
          time: '17:42',
        },
      ];
    }
    return init;
  });

  const [photoFilter, setPhotoFilter] = useState<PhotoFilterId>('sunset');
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [aiConfig, setAiConfig] = useState<AiApiConfig>(loadAiConfig);
  const [aiSavedToast, setAiSavedToast] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setApp(initialApp);
      if (initialChatNpcId) setChatNpcId(initialChatNpcId);
    }
  }, [open, initialApp, initialChatNpcId]);

  useEffect(() => {
    if (!callingNpc) {
      setCallSec(0);
      return;
    }
    const timer = window.setInterval(() => setCallSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [callingNpc]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory, chatNpcId, app]);

  if (!open) return null;

  const activeChatNpc = NAMED_NPC_PROFILES.find((p) => p.id === chatNpcId) || NAMED_NPC_PROFILES[0];
  const msgs = chatHistory[activeChatNpc.id] || [];

  const handleSendWeChat = async () => {
    const text = chatInput.trim();
    if (!text || chatLoading) return;
    setChatInput('');
    const nowStr = new Date().toTimeString().slice(0, 5);
    const npcId = activeChatNpc.id;

    setChatHistory((prev) => ({
      ...prev,
      [npcId]: [...(prev[npcId] || []), { sender: 'me', text, time: nowStr }],
    }));

    // Optional live OpenAI-compatible AI reply if user configured a local API Key!
    if (aiConfig.apiKey.trim()) {
      setChatLoading(true);
      try {
        const endpoint = `${aiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`;
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${aiConfig.apiKey.trim()}`,
          },
          body: JSON.stringify({
            model: aiConfig.model || 'gpt-4o-mini',
            messages: [
              {
                role: 'system',
                content: `你是兰州理工大学彭家坪校区的【${activeChatNpc.name}】（身份：${activeChatNpc.role}，常驻地点：${activeChatNpc.locationLabel}）。请用亲切自然的西北高校口吻简短回复同学（不超过60字）。`,
              },
              { role: 'user', content: text },
            ],
            max_tokens: 120,
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { choices?: { message?: { content?: string } }[] };
          const aiText = data.choices?.[0]?.message?.content?.trim();
          if (aiText) {
            setChatHistory((prev) => ({
              ...prev,
              [npcId]: [...(prev[npcId] || []), { sender: 'npc', text: aiText, time: nowStr }],
            }));
            setChatLoading(false);
            return;
          }
        }
      } catch {
        // Gracefully fall back to curated offline persona engine
      }
      setChatLoading(false);
    }

    // Smart keyword-aware offline persona engine
    const lower = text.toLowerCase();
    let reply = activeChatNpc.weChatReplies[Math.floor(Math.random() * activeChatNpc.weChatReplies.length)];
    if (lower.includes('牛肉面') || lower.includes('吃')) {
      reply = '裕香楼一楼现拉二细牛肉面加肉加蛋，找马阿姨还能领 60 秒双倍体力 Buff！';
    } else if (lower.includes('问鼎堂') || lower.includes('自习')) {
      reply = '问鼎堂现在可以直接走进 1F 挑高中庭，还能乘观光电梯上 3F 阅览长廊哦！';
    } else if (lower.includes('打架') || lower.includes('切磋')) {
      reply = '想切磋的话去西区田径场找体院阿杰，1v1 和 1v3 车轮赛都不涨保安风纪星级！';
    } else if (lower.includes('在哪') || lower.includes('位置')) {
      reply = `我现在就在【${activeChatNpc.locationLabel}】附近呢，你也可以点电话呼我过来汇合！`;
    }

    setTimeout(() => {
      setChatHistory((prev) => ({
        ...prev,
        [npcId]: [...(prev[npcId] || []), { sender: 'npc', text: reply, time: nowStr }],
      }));
    }, 320);
  };

  const handleSaveAiConfig = () => {
    try {
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(aiConfig));
      setAiSavedToast(true);
      setTimeout(() => setAiSavedToast(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleTakeSnapmatic = () => {
    const f = FILTER_OPTIONS.find((o) => o.id === photoFilter) || FILTER_OPTIONS[0];
    const url = onCapturePhoto(f.css);
    if (url) {
      setPhotos((prev) => [
        {
          id: `snap_${Date.now()}`,
          dataUrl: url,
          filterLabel: f.label,
          timestamp: new Date().toTimeString().slice(0, 8),
        },
        ...prev.slice(0, 7),
      ]);
    }
  };

  return (
    <div className="fixed bottom-11 right-4 z-40 pointer-events-auto select-none">
      {/* Sleek Smartphone Chassis (world stays 100% live behind, cleanly clears TopRightHud & bottom bar!) */}
      <div className={`${app === 'face' ? 'w-[330px] h-[610px]' : 'w-[278px] h-[464px]'} max-w-[94vw] max-h-[calc(100dvh-56px)] rounded-[30px] bg-slate-950/95 border-[3px] border-slate-700/90 shadow-[0_24px_70px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden backdrop-blur-xl`}>
        {/* Status Bar + Dynamic Island */}
        <div className="px-5 pt-2.5 pb-1.5 flex items-center justify-between text-[10.5px] text-slate-200 bg-slate-900/70">
          <span className="font-semibold tracking-tight">兰理工 5G</span>
          <div className="w-16 h-3.5 rounded-full bg-black border border-white/10" />
          <div className="flex items-center gap-1.5 text-slate-300">
            <Signal className="w-3 h-3" />
            <Wifi className="w-3 h-3" />
            <Battery className="w-3.5 h-3.5 text-emerald-400" />
          </div>
        </div>

        {/* Sub-App Header */}
        <div className="px-3.5 py-2 border-b border-white/10 flex items-center justify-between bg-slate-900/50">
          {app !== 'home' ? (
            <button
              type="button"
              onClick={() => {
                setCallingNpc(null);
                setApp('home');
              }}
              className="flex items-center gap-1 text-xs text-sky-300 hover:text-sky-200 font-medium"
            >
              <ChevronLeft className="w-4 h-4" /> 返回桌面
            </button>
          ) : (
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              彭家坪校园终端
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white transition"
            title="收起手机 (↑ / B)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-3 text-slate-100">
          {app === 'face' && faces && <FaceEditor library={faces} />}
          {app === 'home' && (
            <div className="flex flex-col h-full justify-between">
              <div>
                <div className="rounded-2xl bg-gradient-to-br from-amber-500/25 via-orange-500/15 to-sky-500/20 border border-amber-300/25 p-3 mb-3">
                  <div className="text-[10.5px] text-amber-200/90 font-semibold">兰州理工大学 · 彭家坪校区</div>
                  <div className="text-lg font-bold text-white mt-0.5">17:45 · 深秋黄昏</div>
                  <div className="text-[10.5px] text-slate-300 mt-0.5">实时联网 · 手机开启时仍可 WASD 漫步</div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setApp('contacts')}
                    className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 transition"
                  >
                    <Phone className="w-6 h-6 text-emerald-300" />
                    <span className="text-[11px] font-semibold">通讯录</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setApp('wechat')}
                    className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl bg-green-500/20 hover:bg-green-500/30 border border-green-400/35 transition"
                  >
                    <MessageSquare className="w-6 h-6 text-green-300" />
                    <span className="text-[11px] font-semibold">校内微聊</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setApp('camera')}
                    className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 transition"
                  >
                    <Camera className="w-6 h-6 text-amber-300" />
                    <span className="text-[11px] font-semibold">拍立得</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setApp('teleport')}
                    className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 transition"
                  >
                    <MapPin className="w-6 h-6 text-sky-300" />
                    <span className="text-[11px] font-semibold">校园速达</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setApp('face')}
                    className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/35 transition"
                  >
                    <ScanFace className="w-6 h-6 text-cyan-300" />
                    <span className="text-[11px] font-semibold">角色形象</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setApp('settings')}
                    className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/35 transition"
                  >
                    <Settings className="w-6 h-6 text-violet-300" />
                    <span className="text-[11px] font-semibold">设置</span>
                  </button>
                </div>
              </div>

              <div className="text-center text-[10px] text-slate-400 pt-2 border-t border-white/10">
                按 <kbd className="px-1 rounded bg-white/10 text-amber-200">↑</kbd> 或{' '}
                <kbd className="px-1 rounded bg-white/10 text-amber-200">B</kbd> 随时收起 / 唤出手机
              </div>
            </div>
          )}

          {/* 📞 Contacts Call App (12 Named Campus NPCs) */}
          {app === 'contacts' && (
            <div className="flex flex-col gap-2">
              {callingNpc && (
                <div className="rounded-2xl bg-emerald-950/80 border border-emerald-400/45 p-3 mb-1">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-emerald-200 flex items-center gap-1.5">
                        <PhoneCall className="w-3.5 h-3.5 animate-pulse" />
                        通话中 · {callingNpc.name}
                      </div>
                      <div className="text-[10.5px] text-slate-300 mt-0.5">
                        00:{String(callSec).padStart(2, '0')} · {callingNpc.locationLabel}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCallingNpc(null)}
                      className="px-2 py-1 rounded-lg bg-rose-500/80 text-[10px] font-bold text-white"
                    >
                      挂断
                    </button>
                  </div>
                  <div className="text-[11px] text-white/95 bg-black/35 rounded-lg p-2 mt-2 leading-relaxed">
                    “{callingNpc.phoneCallLine}”
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSummonNpc(callingNpc.id);
                      setCallingNpc(null);
                    }}
                    className="mt-2 w-full py-1.5 rounded-lg bg-emerald-500/30 hover:bg-emerald-500/45 border border-emerald-400/45 text-[11px] font-semibold text-emerald-100"
                  >
                    呼叫 Ta 立即来汇合同行
                  </button>
                </div>
              )}

              {NAMED_NPC_PROFILES.map((npc) => (
                <div
                  key={npc.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/8"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{npc.name}</div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {npc.role} · {npc.locationLabel}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setCallingNpc(npc);
                        onCallNpc(npc);
                      }}
                      className="p-1.5 rounded-lg bg-emerald-500/25 hover:bg-emerald-500/45 text-emerald-300"
                      title="拨打电话"
                    >
                      <Phone className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setChatNpcId(npc.id);
                        setApp('wechat');
                      }}
                      className="p-1.5 rounded-lg bg-sky-500/25 hover:bg-sky-500/45 text-sky-300"
                      title="发微聊"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 💬 Campus WeChat App */}
          {app === 'wechat' && (
            <div className="flex flex-col h-full">
              {/* Contact quick pills */}
              <div className="flex gap-1 overflow-x-auto pb-2 mb-2 border-b border-white/10">
                {NAMED_NPC_PROFILES.map((npc) => (
                  <button
                    key={npc.id}
                    type="button"
                    onClick={() => setChatNpcId(npc.id)}
                    className={`shrink-0 px-2 py-1 rounded-lg text-[10px] font-medium transition ${
                      npc.id === chatNpcId
                        ? 'bg-emerald-500/35 text-emerald-100 border border-emerald-400/50'
                        : 'bg-white/6 text-slate-300 hover:bg-white/12'
                    }`}
                  >
                    {npc.name}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {msgs.map((m, i) => (
                  <div key={i} className={`flex flex-col ${m.sender === 'me' ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[85%] rounded-2xl px-2.5 py-1.5 text-[11.5px] leading-snug ${
                        m.sender === 'me'
                          ? 'bg-emerald-600/85 text-white rounded-br-sm'
                          : 'bg-white/10 text-slate-100 rounded-bl-sm'
                      }`}
                    >
                      {m.text}
                    </div>
                    <span className="text-[9px] text-slate-500 mt-0.5">{m.time}</span>
                  </div>
                ))}
                {chatLoading && <div className="text-[10.5px] text-emerald-300">对方正在输入...</div>}
                <div ref={chatEndRef} />
              </div>

              <div className="mt-2 pt-2 border-t border-white/10 flex gap-1.5">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') handleSendWeChat();
                  }}
                  placeholder={`发消息给 ${activeChatNpc.name}...`}
                  className="flex-1 bg-white/8 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={handleSendWeChat}
                  className="px-2.5 py-1.5 rounded-xl bg-emerald-500/80 hover:bg-emerald-500 text-white"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* 📸 Snapmatic Camera & Gallery */}
          {app === 'camera' && (
            <div className="flex flex-col gap-2.5">
              <div className="text-[11px] text-slate-300">
                选择胶片滤镜后点击快门，实时捕捉当前 3D 校园画面（友好路人会主动比耶！）：
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {FILTER_OPTIONS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setPhotoFilter(f.id)}
                    className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold border transition ${
                      photoFilter === f.id
                        ? 'bg-amber-400/25 border-amber-300 text-amber-100'
                        : 'bg-white/6 border-white/10 text-slate-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleTakeSnapmatic}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-lg"
              >
                <Camera className="w-4 h-4" />
                按下快门定格瞬间
              </button>

              {photos.length > 0 && (
                <div className="space-y-2 mt-1">
                  <div className="text-[10.5px] font-semibold text-slate-300">本地拍立得相册（{photos.length}）</div>
                  {photos.map((ph) => (
                    <div key={ph.id} className="rounded-xl overflow-hidden border border-white/15 bg-black/40">
                      <img src={ph.dataUrl} alt={ph.filterLabel} className="w-full h-24 object-cover" />
                      <div className="px-2 py-1 flex items-center justify-between text-[10px] text-slate-300">
                        <span>
                          {ph.filterLabel} · {ph.timestamp}
                        </span>
                        <a
                          href={ph.dataUrl}
                          download={`lut-campus-${ph.id}.png`}
                          className="text-sky-300 hover:text-sky-200 flex items-center gap-0.5 font-semibold"
                        >
                          <Download className="w-3 h-3" /> 导出 PNG
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 🗺️ Campus Fast Travel */}
          {app === 'teleport' && (
            <div className="flex flex-col gap-1.5">
              {FAST_TRAVEL_STOPS.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onTeleport(st.id)}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/6 hover:bg-sky-500/25 border border-white/10 hover:border-sky-400/45 text-left transition"
                >
                  <div>
                    <div className="text-xs font-semibold text-white">{st.label}</div>
                    <div className="text-[10px] text-slate-400">{st.tag}</div>
                  </div>
                  <span className="text-[10px] text-sky-300 font-semibold">瞬移 →</span>
                </button>
              ))}
            </div>
          )}

          {/* ⚙️ Settings, Performance, GTA Cheats & Local OpenAI API Key */}
          {app === 'settings' && (
            <div className="flex flex-col gap-3 text-xs">
              <div>
                <div className="text-[11px] font-bold text-amber-300 mb-1.5">✨ GTA 趣味作弊码</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleCheat('superJump')}
                    className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold border ${
                      cheats.superJump
                        ? 'bg-amber-400/30 border-amber-300 text-amber-100'
                        : 'bg-white/6 border-white/10 text-slate-300'
                    }`}
                  >
                    🦘 超级跳跃 {cheats.superJump ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleCheat('flashSprint')}
                    className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold border ${
                      cheats.flashSprint
                        ? 'bg-sky-400/30 border-sky-300 text-sky-100'
                        : 'bg-white/6 border-white/10 text-slate-300'
                    }`}
                  >
                    ⚡ 闪电疾跑 {cheats.flashSprint ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleCheat('invincible')}
                    className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold border ${
                      cheats.invincible
                        ? 'bg-emerald-400/30 border-emerald-300 text-emerald-100'
                        : 'bg-white/6 border-white/10 text-slate-300'
                    }`}
                  >
                    🛡️ 无敌铁布衫 {cheats.invincible ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={onClearStars}
                    className="py-1.5 px-2 rounded-xl text-[11px] font-semibold bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-100"
                  >
                    ⭐ 一键消星
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-white/10">
                <div className="text-[11px] font-bold text-sky-300 mb-1.5">🎮 画质预设、智能稳帧与性能监测</div>
                <div className="grid grid-cols-3 gap-1 mb-1.5">
                  <button
                    type="button"
                    onClick={() => onSetQuality('ultra')}
                    className={`py-1.5 rounded-lg text-[10.5px] ${
                      quality === 'ultra' ? 'bg-amber-500/30 border border-amber-300 text-white' : 'bg-white/6 text-slate-300'
                    }`}
                  >
                    极致写实
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetQuality('balanced')}
                    className={`py-1.5 rounded-lg text-[10.5px] ${
                      quality === 'balanced' ? 'bg-sky-500/30 border border-sky-300 text-white' : 'bg-white/6 text-slate-300'
                    }`}
                  >
                    均衡推荐
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetQuality('fast')}
                    className={`py-1.5 rounded-lg text-[10.5px] ${
                      quality === 'fast' ? 'bg-emerald-500/30 border border-emerald-300 text-white' : 'bg-white/6 text-slate-300'
                    }`}
                  >
                    极速流畅
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5 mb-2">
                  <button
                    type="button"
                    onClick={onToggleSmartDrs}
                    className={`py-1.5 rounded-lg text-[10.5px] font-semibold border ${
                      smartDrsEnabled
                        ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-100'
                        : 'bg-white/6 border-white/10 text-slate-300'
                    }`}
                  >
                    ⚡ 智能稳帧 · {smartDrsEnabled ? '开' : '关'}
                  </button>
                  <button
                    type="button"
                    onClick={onTogglePerfProbe}
                    className="py-1.5 rounded-lg text-[10.5px] bg-white/8 text-amber-200"
                  >
                    📊 F3 性能探针开关
                  </button>
                  <button
                    type="button"
                    onClick={onToggleFpsBadge}
                    className="py-1.5 rounded-lg text-[10.5px] bg-white/8 text-slate-200"
                  >
                    角标监视: {showFpsBadge ? '显' : '隐'}
                  </button>
                  <button
                    type="button"
                    onClick={onToggleVoice}
                    className="py-1.5 rounded-lg text-[10.5px] bg-white/8 text-slate-200"
                  >
                    语音播报: {voiceEnabled ? '开' : '静'}
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1">
                  {(['sunset', 'autumn', 'dawn', 'night'] as AtmospherePresetId[]).map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => onSetAtmosphere(a)}
                      className={`py-1 rounded-lg text-[10px] ${
                        atmosphere === a ? 'bg-amber-400/30 text-amber-100 border border-amber-300/50' : 'bg-white/6 text-slate-300'
                      }`}
                    >
                      {a === 'sunset' ? '黄昏' : a === 'autumn' ? '秋日' : a === 'dawn' ? '晨雾' : '夜景'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-white/10">
                <div className="text-[11px] font-bold text-emerald-300 mb-1">🤖 真 AI 微聊接入（选填本地保存）</div>
                <input
                  type="text"
                  value={aiConfig.baseUrl}
                  onChange={(e) => setAiConfig({ ...aiConfig, baseUrl: e.target.value })}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="Base URL (OpenAI 兼容)"
                  className="w-full mb-1.5 bg-white/8 border border-white/12 rounded-lg px-2 py-1 text-[10.5px] text-white"
                />
                <input
                  type="password"
                  value={aiConfig.apiKey}
                  onChange={(e) => setAiConfig({ ...aiConfig, apiKey: e.target.value })}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="API Key (留空使用离线人设引擎)"
                  className="w-full mb-1.5 bg-white/8 border border-white/12 rounded-lg px-2 py-1 text-[10.5px] text-white"
                />
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={aiConfig.model}
                    onChange={(e) => setAiConfig({ ...aiConfig, model: e.target.value })}
                    onKeyDown={(e) => e.stopPropagation()}
                    placeholder="Model (如 gpt-4o-mini)"
                    className="flex-1 bg-white/8 border border-white/12 rounded-lg px-2 py-1 text-[10.5px] text-white"
                  />
                  <button
                    type="button"
                    onClick={handleSaveAiConfig}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500/80 text-white text-[10.5px] font-semibold"
                  >
                    {aiSavedToast ? '已保存' : '保存'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Home Indicator Bar */}
        <div className="py-2 flex justify-center bg-slate-950/90">
          <button
            type="button"
            onClick={() => setApp('home')}
            className="w-24 h-1 rounded-full bg-white/30 hover:bg-white/60 transition"
            title="回到手机桌面"
          />
        </div>
      </div>
    </div>
  );
};
