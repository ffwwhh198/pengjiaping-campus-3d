import type { VehicleType } from '../vehicles/BaseVehicle';

/**
 * Pure Procedural Web Audio API Sound Synthesizer (Zero external MP3 404s!).
 * Lazily unlocks on first user gesture and synthesizes punch impacts, guard parries,
 * water splashes, bike bells, car horns, security whistles, camera shutters, phone tones,
 * and gentle proximity-attenuated acoustic folk guitar near Su Qing in the Ginkgo Grove.
 */
export class CampusAudioEngine {
  public muted = false;
  public voiceSpeechEnabled = false; // Defaults silent as requested (toggleable in Phone Settings)

  private ctx: AudioContext | null = null;
  private guitarTimer = 0;
  private guitarStep = 0;
  private motor?: OscillatorNode;
  private volume?: GainNode;
  private roadTimer = 0;

  public drivingSound(type: VehicleType | null, speed: number, power: boolean, dt: number) {
    if (!type || this.muted || type==='bike' || type==='board') {
      if (this.volume && this.ctx && this.volume.gain.value>0.0001)
        this.volume.gain.setTargetAtTime(0,this.ctx.currentTime,0.053);
      if (!this.muted && type && speed>1 && (this.roadTimer-=dt)<=0) {
        this.roadTimer = Math.max(0.073,(type==='bike'?1.17:0.83)/speed);
        this.playNoise(type==='bike'?0.04:0.122,type==='bike'?1650:390,type==='bike'?0.02:0.075);
      }
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!this.motor) {
      this.motor = ctx.createOscillator();
      this.volume = ctx.createGain();
      this.volume.gain.value = 0;
      this.motor.connect(this.volume).connect(ctx.destination);
      this.motor.start();
    }
    const car = type==='car', shuttle = type==='shuttle';
    this.motor.type = car ? 'triangle' : 'sine';
    this.motor.frequency.setTargetAtTime((car?48:shuttle?82:155)+speed*(car?4.7:shuttle?9:16)+(power?16:0),ctx.currentTime,0.088);
    this.volume!.gain.setTargetAtTime((power?0.058:0.026)*(car?1:Math.min(0.68,speed*0.2)),ctx.currentTime,0.07);
  }

  public playIgnition(type:VehicleType) {
    if (type==='car') { this.playNoise(0.29,320,0.12); this.playTone(57,132,0.36,'triangle',0.17); }
    else if (type==='shuttle' || type==='scooter') this.playTone(560,925,0.19,'sine',0.08);
    else this.playNoise(0.12,type==='board'?430:1660,0.09);
  }

  public playDoor(open:boolean) {
    this.playNoise(open?0.12:0.19,open?1750:246,0.21);
    this.playTone(open?632:118,open?275:43,0.14,'triangle',0.16);
  }

  public playScooterHorn() { this.playTone(816,790,0.19,'square',0.043); }

  public dispose() {
    this.motor?.stop();
    void this.ctx?.close();
  }

  public prepare(): void {
    if (this.muted) return;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        try {
          this.ctx = new AC();
        } catch {
          return;
        }
      }
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) this.prepare();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public speakSubtitle(text: string): void {
    if (!this.voiceSpeechEnabled || this.muted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN';
      u.rate = 1.1;
      u.volume = 0.55;
      window.speechSynthesis.speak(u);
    } catch {
      // Ignore speech synthesis errors
    }
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.16
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playNoise(duration: number, filterFreq: number, gainPeak = 0.15): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.1;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  public playPunchWhoosh(): void {
    this.playNoise(0.11, 680, 0.12);
    this.playTone(210, 95, 0.09, 'triangle', 0.08);
  }

  public playCharge(): void {
    this.playTone(145,405,0.23,'triangle',0.085);
    this.playNoise(0.17,975,0.055);
  }

  public playHitImpact(heavy = false): void {
    this.playTone(heavy ? 140 : 175, 42, heavy ? 0.2 : 0.12, 'triangle', heavy ? 0.28 : 0.2);
    this.playNoise(heavy ? 0.16 : 0.09, heavy ? 420 : 880, heavy ? 0.24 : 0.15);
  }

  public playParryClang(): void {
    this.playTone(980, 1420, 0.18, 'sine', 0.18);
    this.playTone(1480, 740, 0.24, 'triangle', 0.14);
  }

  public playSplash(big = false): void {
    this.playNoise(big ? 0.55 : 0.24, big ? 520 : 950, big ? 0.26 : 0.14);
    this.playTone(big ? 160 : 280, 65, big ? 0.3 : 0.14, 'sine', big ? 0.14 : 0.08);
  }

  public playBlasterShot(): void {
    this.playTone(580, 190, 0.09, 'square', 0.09);
    this.playNoise(0.06, 1600, 0.08);
  }

  public playBasketballBounce(): void {
    this.playTone(165, 72, 0.11, 'sine', 0.18);
  }

  public playSwishCheer(): void {
    this.playNoise(0.22, 2200, 0.12);
    this.playTone(523, 659, 0.14, 'triangle', 0.14);
    setTimeout(() => this.playTone(659, 784, 0.2, 'triangle', 0.14), 110);
  }

  public playBikeBell(): void {
    this.playTone(1860, 1840, 0.28, 'sine', 0.14);
    setTimeout(() => this.playTone(1880, 1840, 0.34, 'sine', 0.12), 110);
  }

  public playCarHorn(): void {
    this.playTone(340, 336, 0.32, 'sawtooth', 0.09);
    this.playTone(428, 424, 0.32, 'sawtooth', 0.08);
  }

  public playSecurityWhistle(): void {
    this.playTone(2650, 2950, 0.18, 'sine', 0.11);
    setTimeout(() => this.playTone(2850, 2550, 0.22, 'sine', 0.1), 160);
  }

  public playShutter(): void {
    this.playNoise(0.05, 2800, 0.16);
    setTimeout(() => this.playNoise(0.04, 1900, 0.12), 55);
  }

  public playPhoneDial(): void {
    this.playTone(440, 440, 0.14, 'sine', 0.09);
    setTimeout(() => this.playTone(480, 480, 0.14, 'sine', 0.09), 180);
  }

  public playMsgChime(): void {
    this.playTone(740, 988, 0.12, 'sine', 0.1);
  }

  public playVaultWhoosh(): void {
    this.playNoise(0.14, 920, 0.1);
    this.playTone(190, 290, 0.12, 'sine', 0.07);
  }

  /**
   * Gentle acoustic folk guitar arpeggio near Su Qing in the Ginkgo Grove (distance-attenuated).
   */
  public updateGuitarAmbience(distanceMeters: number, dt: number): void {
    if (this.muted || distanceMeters > 26 || !this.ctx || this.ctx.state !== 'running') return;
    this.guitarTimer -= dt;
    if (this.guitarTimer > 0) return;
    this.guitarTimer = 0.48;

    // Gentle G - Em - C - D folk arpeggio frequencies (Hz)
    const notes = [196, 246.9, 293.7, 392, 164.8, 246.9, 329.6, 246.9, 261.6, 329.6, 392, 523.3, 293.7, 370, 440, 370];
    const freq = notes[this.guitarStep % notes.length];
    this.guitarStep++;

    const vol = Math.max(0.008, (1 - distanceMeters / 26) * 0.065);
    this.playTone(freq, freq * 0.996, 0.62, 'triangle', vol);
  }
}
