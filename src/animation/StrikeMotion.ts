export type Strike = 'jab' | 'cross' | 'hook' | 'uppercut' | 'heavy';
export type Reaction = 'none' | 'left' | 'right' | 'body' | 'fall' | 'block' | 'parried';
export const COMBO: Strike[] = ['jab', 'cross', 'hook', 'uppercut'];

// Breakpoints are fractions of simulation time. Contact and damage share one clock.
export const STRIKES = {
  jab:      { duration: 0.31, wind: 0.17, hit: 0.39, hold: 0.48, through: 0.65, step: 0.19, reach: 1.62, damage: 13 },
  cross:    { duration: 0.38, wind: 0.22, hit: 0.43, hold: 0.52, through: 0.69, step: 0.27, reach: 1.70, damage: 17 },
  hook:     { duration: 0.44, wind: 0.28, hit: 0.50, hold: 0.58, through: 0.76, step: 0.21, reach: 1.53, damage: 19 },
  uppercut: { duration: 0.54, wind: 0.31, hit: 0.49, hold: 0.57, through: 0.72, step: 0.38, reach: 1.65, damage: 28 },
  heavy:    { duration: 0.62, wind: 0.21, hit: 0.43, hold: 0.51, through: 0.72, step: 0.94, reach: 1.80, damage: 37 },
};

export function ease(t: number) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

export function advance(move: Strike, t: number) {
  const m = STRIKES[move];
  return ease((t - m.wind * 0.65) / (m.hit - m.wind * 0.65));
}

export class StrikeMotion {
  windup = 0;
  drive = 0;
  follow = 0;
  recoil = 0;
  recover = 0;

  sample(move: Strike, t: number) {
    const m = STRIKES[move];
    const strike = ease((t - m.wind) / (m.hit - m.wind));
    const follow = ease((t - m.hold) / (m.through - m.hold));
    const recover = ease((t - m.through) / (1 - m.through));
    this.windup = (move === 'heavy' ? 1 : ease(t / m.wind)) * (1 - strike);
    this.drive = strike * (1 - 0.12 * follow) * (1 - recover);
    this.follow = follow * (1 - recover);
    this.recoil = Math.sin(follow * Math.PI) * 0.06;
    this.recover = recover;
  }
}
