import React, { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { FaceLibrary, decodePhoto } from '../../character/FaceLibrary';
import { CENTERED, composeFace, type FaceMaps, type FaceSource, type FaceTuning } from '../../character/FaceTextureCompositor';
import { NAMED_NPC_PROFILES } from '../../npc/NpcProfiles';

const sliders = [
  ['y', '上下偏移', -0.6, 0.6], ['x', '左右偏移', -0.6, 0.6],
  ['zoom', '缩放', 0.55, 5], ['warmth', '冷暖融合', -1, 1]
] as const;

export function FaceEditor({ library }: { library: FaceLibrary }) {
  const [id, setId] = useState('player');
  return <div className="space-y-2">
    <select aria-label="定制角色" value={id} onChange={e => setId(e.target.value)}
      className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-800 border border-slate-600 text-white">
      <option value="player">我 · 校园漫游者</option>
      {NAMED_NPC_PROFILES.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
    </select>
    <Portrait key={id} id={id} library={library} />
  </div>;
}

function Portrait({ id, library }: { id: string; library: FaceLibrary }) {
  const mount = useRef<HTMLDivElement>(null);
  const local = useRef<ImageBitmap>();
  const request = useRef(0);
  const [source, setSource] = useState<FaceSource>();
  const [tuning, setTuning] = useState<FaceTuning>(CENTERED);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const target = mount.current!;
    let live = true;
    library.ready.then(() => {
      if (!live) return;
      const preview = library.preview!;
      preview.select(id);
      target.appendChild(preview.canvas);
      const face = library.read(id);
      setSource(face.source);
      setTuning(face.tuning);
      setSaved(face.custom);
    }).catch(() => setMessage('无法载入默认脸，请检查本地素材。'));
    return () => {
      live = false;
      request.current++;
      target.replaceChildren();
      local.current?.close();
    };
  }, [id, library]);

  useEffect(() => {
    if (!source) return;
    let draft: FaceMaps | undefined;
    const frame = requestAnimationFrame(() => {
      const current = library.read(id);
      if (local.current || tuning !== current.tuning) draft = composeFace(source, tuning);
      library.preview!.render(draft ?? current.maps);
    });
    return () => {
      cancelAnimationFrame(frame);
      draft?.dispose();
    };
  }, [source, tuning, library, id]);

  async function upload(file?: File) {
    if (!file) return;
    const seq = ++request.current;
    setBusy(true);
    try {
      const image = await decodePhoto(file);
      if (seq !== request.current) { image.close(); return; }
      local.current?.close();
      local.current = image;
      setSource({ image });
      setTuning(CENTERED);
      setMessage('将双眼对齐至预览的眼窝位置。');
    } catch { setMessage('照片无法读取，请换用 JPG、PNG 或 WebP。'); }
    finally { if (seq === request.current) setBusy(false); }
  }

  async function commit(reset: boolean) {
    if (!source) return;
    setBusy(true);
    try {
      if (reset) await library.reset(id);
      else await library.save(id, source, tuning);
      const next = library.read(id);
      local.current?.close();
      local.current = undefined;
      setSource(next.source);
      setTuning(next.tuning);
      setSaved(next.custom);
      setMessage(reset ? '已恢复默认形象。' : '形象已保存到此浏览器。');
    } catch { setMessage('无法保存，请检查浏览器存储权限和可用空间。'); }
    finally { setBusy(false); }
  }

  const canEdit = source && source.tile === undefined;
  return <>
    <div className="relative rounded-2xl bg-gradient-to-b from-slate-600 to-slate-900 overflow-hidden">
      <div ref={mount} className="w-full cursor-grab active:cursor-grabbing touch-none" />
      <span className="absolute bottom-2 right-2 text-[10px] text-white/80 pointer-events-none">拖动旋转 · 双击回正</span>
    </div>
    <label className="flex items-center justify-center gap-2 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 cursor-pointer text-xs font-semibold">
      <Upload size={14} />上传真人照片贴膜
      <input className="sr-only" disabled={busy || !source} type="file" accept="image/jpeg,image/png,image/webp"
        onChange={e => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
    </label>
    <div className="space-y-1.5">
      {sliders.map(([key,label,min,max]) => <label key={key} className="flex items-center gap-2 text-[11px]">
        <span className="w-12">{label}</span>
        <input type="range" aria-label={label} className="flex-1 min-w-0 accent-sky-400" disabled={!canEdit || busy}
          min={min} max={max} step="0.01" value={tuning[key]}
          onChange={e => { setTuning({ ...tuning, [key]: e.target.valueAsNumber }); setMessage(''); }} />
        <span className="w-9 text-right tabular-nums text-sky-200">{tuning[key].toFixed(2)}</span>
      </label>)}
    </div>
    <div className="flex gap-2 text-xs">
      <button className="rounded-lg py-2 flex-1 bg-white/10 disabled:opacity-40" disabled={busy || (!saved && !local.current)}
        onClick={() => void commit(true)}>恢复默认</button>
      <button className="rounded-lg py-2 flex-1 bg-emerald-700 disabled:opacity-40" disabled={busy || !canEdit}
        onClick={() => void commit(false)}>保存形象</button>
    </div>
    <p role="status" className="text-[11px] leading-relaxed text-slate-300">{message || '选用有权使用的正面近照，尽量露出眉眼。照片只保存在此浏览器。'}</p>
  </>;
}
