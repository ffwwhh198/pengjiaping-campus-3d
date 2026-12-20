import type { Humanoid } from './Humanoid';

export class FaceMotion {
  private nextBlink = 0.7 + Math.random() * 3.5;
  private phase = Math.random() * Math.PI;

  constructor(private rig: Humanoid) {}

  update(dt: number, talking: boolean, pain: number, effort: number) {
    this.nextBlink -= dt;
    if (this.nextBlink < -0.16) this.nextBlink = 2.1 + Math.random() * 4.6;
    const blink = this.nextBlink > 0 ? 0 : Math.sin(-this.nextBlink * Math.PI / 0.16);
    this.phase += dt * 13;
    const mouth = talking ? Math.abs(Math.sin(this.phase)) * (0.7 + Math.cos(this.phase * 0.35) * 0.3) : 0;
    const { skin, jaw, neck } = this.rig;
    skin.blink.value = Math.min(1, blink + pain * 0.82 + effort * 0.31);
    skin.speech.value += (mouth - skin.speech.value) * (1 - Math.exp(-27 * dt));
    jaw.rotation.x = (skin.speech.value + pain * 0.48) * 0.092;
    neck.rotation.x = skin.speech.value * 0.064 + effort * 0.075;
  }
}
