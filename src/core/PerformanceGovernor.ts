export interface PerfTelemetry {
  currentFps: number;
  avg3sFps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  activeNpcs: number;
  tier0Npcs: number;
  governorLevel: 0 | 1 | 2 | 3;
  drsScale: number;
  smartDrsEnabled: boolean;
}

/** Use presentation times for telemetry. Simulation and hitstop have a separate clock. */
export class PerformanceGovernor {
  public smartDrsEnabled = true;
  public governorLevel: PerfTelemetry['governorLevel'] = 0;
  public drsScale = 1;
  public crowdCapScale = 1;
  public npcShadowRange = 22;
  public particleDensityScale = 1;

  private readonly frames = new Float32Array(1024);
  private readonly histogram = new Uint16Array(256);
  private first = 0;
  private count = 0;
  private sum = 0;
  private period = 0;
  private samples = 0;
  private late = 0;
  private overloaded = 0;
  private steady = 0;
  private lastRecovery = -Infinity;
  private recoveryWait = 18;

  public setSmartDrsEnabled(enabled: boolean, onLevelChange?: () => void) {
    this.smartDrsEnabled=enabled;
    this.resetLevel(onLevelChange);
  }

  public resetLevel(onLevelChange?: () => void) {
    this.governorLevel=0;
    this.lastRecovery=-Infinity;
    this.recoveryWait=18;
    this.applyLevel();
    onLevelChange?.();
  }

  public update(elapsed:number, dt:number, onLevelChange?: () => void) {
    if (dt<=0) return this.getRolling3sFps();
    const ring=this.frames, bins=this.histogram;
    // Rolling three-second window, no shift, allocation or repeated sum.
    while (this.count && (this.count===ring.length || this.sum+dt-ring[this.first]>=3)) {
      const old=ring[this.first];
      bins[Math.min(255,Math.round(old*1000))]--;
      this.sum-=old;
      this.first=(this.first+1)%ring.length;
      this.count--;
    }
    const idx=(this.first+this.count)%ring.length;
    ring[idx]=dt;
    this.sum+=ring[idx];
    bins[Math.min(255,Math.round(ring[idx]*1000))]++;
    this.count++;

    if (!this.smartDrsEnabled || dt>0.25) return this.getRolling3sFps();
    this.period+=dt;
    this.samples++;
    if (dt>0.021) this.late++;
    // Fast response to sustained sub-40 FPS, while ignoring a lone expensive frame.
    const severe=this.period>=0.4 && this.late>=6 && this.samples/this.period<40;
    if (severe || this.period>=0.65) {
      const fps=this.samples/this.period;
      const late=this.late/this.samples;
      // Isolated loading frames should not force a resize. Repeated missed vsyncs should.
      this.overloaded=this.late>=2 && (fps<56 || late>0.055) ? this.overloaded+1 : 0;
      this.steady=fps>58.7 && late<0.025 ? this.steady+this.period : 0;
      this.period=this.samples=this.late=0;
      if ((severe || this.overloaded>=2) && this.governorLevel<3) {
        if (elapsed-this.lastRecovery<6) this.recoveryWait=Math.min(120,this.recoveryWait*2);
        if (severe && this.governorLevel===0) this.governorLevel=2;
        else this.governorLevel++;
        this.applyLevel();
        onLevelChange?.();
      } else if (this.steady>=this.recoveryWait && this.governorLevel>0) {
        this.governorLevel--;
        this.lastRecovery=elapsed;
        this.applyLevel();
        onLevelChange?.();
      }
    }
    return this.getRolling3sFps();
  }

  private applyLevel() {
    this.steady=this.overloaded=this.period=this.samples=this.late=0;
    const i=this.governorLevel;
    this.drsScale=[1,0.86,0.74,0.62][i];
    this.crowdCapScale=[1,0.85,0.72,0.65][i];
    this.npcShadowRange=[22,16,13,11][i];
    this.particleDensityScale=[1,0.75,0.55,0.45][i];
  }

  public getRolling3sFps() {
    return this.sum ? Math.round(this.count/this.sum) : 60;
  }

  public getRollingFrameMs() {
    return this.count ? this.sum*1000/this.count : 16.67;
  }

  public getP95FrameMs() {
    let threshold=Math.ceil(this.count*0.95);
    for(let i=0;i<this.histogram.length;i++) {
      threshold-=this.histogram[i];
      if (threshold<=0) return i;
    }
    return 255;
  }
}
