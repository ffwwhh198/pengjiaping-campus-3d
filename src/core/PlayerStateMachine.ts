export type PlayerMainState = 'WALK' | 'COMBAT' | 'PARKOUR' | 'DRIVING' | 'HIJACKING' | 'PHONE' | 'SWIM' | 'SIT';

export type EquippedToolId = 'fists' | 'throwable' | 'blaster' | 'basketball' | 'camera';

export interface PlayerCheats {
  superJump: boolean;
  flashSprint: boolean;
  invincible: boolean;
}

export interface PlayerVitalState {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  staminaBuffUntil: number; // Ma Ayi beef-noodle 60s double stamina buff!
  throwableAmmo: number;
  blasterAmmo: number;
}

/**
 * Mutually exclusive player states and simulation time scale.
 * Prevents all deadlock bugs (stuck in vehicle, underwater infinite sink, mouse lock freeze).
 */
export class PlayerStateMachine {
  public state: PlayerMainState = 'WALK';
  public previousState: PlayerMainState = 'WALK';
  public equippedTool: EquippedToolId = 'fists';

  // Non-mutually-exclusive overlay flags
  public get isPhoneOpen() { return this.state==='PHONE'; }
  public isWeaponWheelOpen = false;
  public isEmoteWheelOpen = false;
  public isSnapmaticOpen = false;
  public isRightMouseHeld = false;
  public isIndoorLibrary = false;

  public readonly cheats: PlayerCheats = {
    superJump: false,
    flashSprint: false,
    invincible: false,
  };

  public readonly vitals: PlayerVitalState = {
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaBuffUntil: 0,
    throwableAmmo: 15,
    blasterAmmo: 40,
  };

  // Time dilation layers (Hitstop > Perfect Dodge Bullet Time > Radial Wheel 0.25x > Normal 1.0)
  private hitstopTimer = 0;
  private perfectDodgeTimer = 0;
  private combatIdleTimer = 0;

  private listeners = new Set<(next: PlayerMainState, prev: PlayerMainState) => void>();

  public onStateChange(fn: (next: PlayerMainState, prev: PlayerMainState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  public transitionTo(next: PlayerMainState): boolean {
    if (this.state === next) return false;
    const prev = this.state;
    this.previousState = prev;
    this.state = next;
    if (next === 'COMBAT') {
      this.combatIdleTimer = 4.5;
    }
    for (const fn of this.listeners) {
      fn(next, prev);
    }
    return true;
  }

  public touchCombatActivity(): void {
    this.combatIdleTimer = 4.8;
    if (this.state === 'WALK' || this.state === 'SIT') {
      this.transitionTo('COMBAT');
    }
  }

  public resetMovement() {
    this.hitstopTimer=this.perfectDodgeTimer=this.combatIdleTimer=0;
    this.transitionTo('WALK');
  }

  public triggerHitstop(durationSec = 0.04): void {
    this.hitstopTimer = Math.max(this.hitstopTimer, durationSec);
  }

  public triggerPerfectDodgeSlowMo(durationSec = 0.32): void {
    this.perfectDodgeTimer = Math.max(this.perfectDodgeTimer, durationSec);
  }

  public getTimeScale(): number {
    if (this.hitstopTimer > 0) return 0.03;
    if (this.isWeaponWheelOpen) return 0.25;
    if (this.perfectDodgeTimer > 0) return 0.32;
    return 1.0;
  }

  public applyMaAyiStaminaBuff(nowSec: number): void {
    this.vitals.staminaBuffUntil = nowSec + 60;
    this.vitals.maxStamina = 200;
    this.vitals.stamina = 200;
  }

  public hasStaminaBuff(nowSec: number): boolean {
    return nowSec < this.vitals.staminaBuffUntil;
  }

  public updateRealTime(realDt: number, nowSec: number, isSprinting: boolean): number {
    const frozen = Math.min(this.hitstopTimer, realDt);
    if (this.hitstopTimer > 0) this.hitstopTimer = Math.max(0, this.hitstopTimer - realDt);
    if (this.perfectDodgeTimer > 0) {
      this.perfectDodgeTimer = Math.max(0, this.perfectDodgeTimer - realDt);
    }

    // Stamina buff expiration & regeneration
    const buffed = this.hasStaminaBuff(nowSec);
    this.vitals.maxStamina = buffed ? 200 : 100;
    if (this.vitals.stamina > this.vitals.maxStamina) {
      this.vitals.stamina = this.vitals.maxStamina;
    }

    if (isSprinting && !this.cheats.flashSprint && (this.state === 'WALK' || this.state === 'COMBAT' || this.state === 'SWIM')) {
      this.vitals.stamina = Math.max(0, this.vitals.stamina - 14 * realDt);
    } else {
      const regen = buffed ? 46 : 22;
      this.vitals.stamina = Math.min(this.vitals.maxStamina, this.vitals.stamina + regen * realDt);
    }

    // Gentle HP recovery out of combat
    if (this.state !== 'COMBAT' && this.vitals.hp < this.vitals.maxHp) {
      this.vitals.hp = Math.min(this.vitals.maxHp, this.vitals.hp + 6 * realDt);
    }

    // Auto-sheathe combat stance back to WALK after 4.8s idle if bare-handed
    if (this.state === 'COMBAT' && !this.isRightMouseHeld) {
      this.combatIdleTimer -= realDt;
      if (this.combatIdleTimer <= 0 && this.equippedTool === 'fists') {
        this.transitionTo('WALK');
      }
    }

    return Math.max(0, Math.min(realDt, 0.05) - frozen) * this.getTimeScale();
  }
}
