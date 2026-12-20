export interface PerfProbeMetrics {
  fps: number;
  frameTimeMs: number;
  p95Ms: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  activeNpcs: number;
  tier0Npcs: number;
  dpr: number;
  drsScale: number;
  qualityLabel: string;
  zoneCullLabel: string;
}

/**
 * Pure Imperative DOM Real-Time Performance Monitor (`F3` toggle, default ON):
 * - Updates strictly every 500ms via direct `.textContent` mutations (ZERO React re-renders!).
 * - Displays FPS, Frame Time (ms, <=16.6ms green), Draw Calls, Triangles, GPU Geometries/Textures,
 *   Active NPCs (Tier0/Total), Effective DPR/DRS & Portal Zone Culling status.
 */
export class PerfMonitorOverlay {
  public visible = true;

  private root: HTMLDivElement;
  private bodyEl: HTMLDivElement;
  private fpsEl: HTMLSpanElement;
  private msEl: HTMLSpanElement;
  private dcEl: HTMLSpanElement;
  private triEl: HTMLSpanElement;
  private memEl: HTMLSpanElement;
  private npcEl: HTMLSpanElement;
  private modeEl: HTMLSpanElement;
  private toggleBtn: HTMLButtonElement;
  private collapsed = false;

  private lastUpdateTime = 0;
  private accumFrames = 0;
  private accumDt = 0;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.id = 'campus-f3-perf-monitor';
    this.root.style.cssText = [
      'position:fixed',
      'top:8px',
      'left:50%',
      'transform:translateX(-50%)',
      'z-index:35',
      'background:rgba(9,13,24,0.82)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(148,163,184,0.26)',
      'border-radius:10px',
      'padding:5px 10px',
      'color:#e2e8f0',
      'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
      'font-size:10px',
      'line-height:1.3',
      'pointer-events:auto',
      'user-select:none',
      'box-shadow:0 8px 24px rgba(0,0,0,0.45)',
      'width:294px',
      'white-space:nowrap',
    ].join(';');

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:3px;';

    const title = document.createElement('span');
    title.style.cssText = 'font-weight:700;color:#fbbf24;font-size:10px;letter-spacing:0.02em;white-space:nowrap;';
    title.textContent = '⚡ F3 性能探针';

    this.modeEl = document.createElement('span');
    this.modeEl.style.cssText = 'font-size:9.5px;color:#93c5fd;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    this.modeEl.textContent = 'BALANCED · 1.0x';

    this.toggleBtn = document.createElement('button');
    this.toggleBtn.type = 'button';
    this.toggleBtn.textContent = '收起';
    this.toggleBtn.style.cssText =
      'background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.14);border-radius:5px;color:#cbd5e1;font-size:9.5px;padding:1px 5px;cursor:pointer;white-space:nowrap;flex-shrink:0;';
    this.toggleBtn.onclick = () => this.setCollapsed(!this.collapsed);

    const rightHeader = document.createElement('div');
    rightHeader.style.cssText = 'display:flex;align-items:center;gap:5px;min-width:0;';
    rightHeader.append(this.modeEl, this.toggleBtn);

    header.append(title, rightHeader);

    this.bodyEl = document.createElement('div');
    this.bodyEl.style.cssText = 'display:grid;grid-template-columns:repeat(3,auto);gap:2px 8px;white-space:nowrap;';

    const makeRow = (label: string) => {
      const wrap = document.createElement('div');
      const l = document.createElement('span');
      l.style.color = '#94a3b8';
      l.textContent = `${label} `;
      const v = document.createElement('span');
      v.style.fontWeight = '700';
      wrap.append(l, v);
      this.bodyEl.appendChild(wrap);
      return v;
    };

    this.fpsEl = makeRow('FPS:');
    this.msEl = makeRow('P95:');
    this.dcEl = makeRow('DC:');
    this.triEl = makeRow('Tris:');
    this.memEl = makeRow('Geo/Tex:');
    this.npcEl = makeRow('NPC:');

    this.root.append(header, this.bodyEl);
    parent.appendChild(this.root);

    window.addEventListener('keydown', this.handleKeyDown);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'F3') {
      e.preventDefault();
      this.setVisible(!this.visible);
    }
  };

  public setVisible(show: boolean): void {
    this.visible = show;
    this.root.style.display = show ? 'block' : 'none';
  }

  public setCollapsed(collapsed: boolean): void {
    this.collapsed = collapsed;
    this.bodyEl.style.display = collapsed ? 'none' : 'grid';
    this.toggleBtn.textContent = collapsed ? '展开' : '收起';
  }

  public recordFrame(realDt: number, nowSec: number, getMetrics: () => PerfProbeMetrics): void {
    this.accumFrames++;
    this.accumDt += Math.max(0.001, realDt);

    // Strictly update DOM every 500ms (zero 60Hz DOM/React overhead!)
    if (nowSec - this.lastUpdateTime < 0.5) return;
    this.lastUpdateTime = nowSec;

    const avgFps = this.accumDt > 0 ? Math.round(this.accumFrames / this.accumDt) : 60;
    const avgMs = this.accumFrames > 0 ? (this.accumDt / this.accumFrames) * 1000 : 16.6;
    this.accumFrames = 0;
    this.accumDt = 0;

    if (!this.visible) return;

    const m = getMetrics();
    const fpsVal = m.fps > 0 ? m.fps : avgFps;
    const msVal = m.frameTimeMs > 0 ? m.frameTimeMs : avgMs;

    this.fpsEl.textContent = `${fpsVal}`;
    this.fpsEl.style.color = fpsVal >= 55 ? '#34d399' : fpsVal >= 35 ? '#fbbf24' : '#fb7185';

    this.msEl.textContent = `${m.p95Ms}ms`;
    this.msEl.title = `近 3 秒内 95% 的帧耗时不超过此值，平均耗时 ${msVal.toFixed(1)} ms`;
    this.msEl.style.color = m.p95Ms <= 17 ? '#34d399' : m.p95Ms <= 28 ? '#fbbf24' : '#fb7185';

    this.dcEl.textContent = `${m.drawCalls}`;
    this.dcEl.style.color = m.drawCalls <= 150 ? '#34d399' : m.drawCalls <= 320 ? '#fbbf24' : '#fb7185';

    this.triEl.textContent = m.triangles >= 1000000
      ? `${(m.triangles / 1000000).toFixed(2)}M`
      : `${Math.round(m.triangles / 1000)}K`;
    this.triEl.style.color = '#e2e8f0';

    this.memEl.textContent = `${m.geometries}/${m.textures}`;
    this.memEl.style.color = '#cbd5e1';

    this.npcEl.textContent = `${m.tier0Npcs}/${m.activeNpcs}`;
    this.npcEl.style.color = '#38bdf8';

    this.modeEl.textContent = `${m.qualityLabel} ${m.dpr.toFixed(2)}x${m.drsScale < 0.99 ? `·DRS` : ''} · ${m.zoneCullLabel}`;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    this.root.remove();
  }
}
