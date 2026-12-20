import * as THREE from 'three';
import type { CampusAudioEngine } from '../audio/CampusAudioEngine';
import type { EventBus } from '../core/EventBus';
import type { PlayerStateMachine } from '../core/PlayerStateMachine';
import type { CollisionSystem } from '../controls/CollisionSystem';
import type { HumanoidAnimator } from '../animation/HumanoidAnimator';
import { advance, ease, COMBO, STRIKES, type Reaction, type Strike } from '../animation/StrikeMotion';
import type { SpatialEntity, SpatialHashGrid } from '../core/SpatialHashGrid';
import type { NpcPopulationManager } from '../npc/NpcPopulationManager';
import type { NpcEntity } from '../npc/NpcTypes';
import type { CombatVfx } from './CombatVfx';

export interface CombatSnapshot {
  comboCount: number;
  isGuarding: boolean;
  isDodging: boolean;
  chargeRatio: number; // 0..1 heavy attack charge
  lockedTarget: {
    id: string;
    name: string;
    hp: number;
    maxHp: number;
    screenX: number;
    screenY: number;
    visible: boolean;
    telegraphing: boolean;
  } | null;
}

/** Timed hand strikes. Only crossing a strike's contact marker can inflict damage. */
export class CombatSystem {
  public lockedTarget: NpcEntity | null = null;
  public comboCount = 0;
  public isGuarding = false;
  public parryWindowTimer = 0;
  public dodgeTimer = 0;
  public dodgeDirX = 0;
  public dodgeDirZ = 0;
  public dodgeSide = 0;
  public backward = false;
  public attack: Strike | null = null;
  public progress = 0;
  public attackHeading = 0;
  public cameraShake = 0;
  public shakeX = 0;
  public shakeZ = 0;
  public reaction: Reaction = 'none';
  public reactionT = 0;
  public parryTimer = 0;
  public deltaX = 0;
  public deltaZ = 0;

  private playerHeading = 0;
  private comboResetTimer = 0;
  private chain = 0;
  private leftHoldSec = 0;
  private isHolding = false;
  private guardHeld = false;
  private pendingImpact = false;
  private counter = false;
  private impulseX = 0;
  private impulseZ = 0;
  private reactionLength = 0.32;
  private readonly buffer = new Uint8Array(3);
  private queued = 0;
  private readonly nearby: SpatialEntity[] = [];
  private projVec = new THREE.Vector3();
  private fist = new THREE.Vector3();
  private previousFist = new THREE.Vector3();
  private trailing = false;

  constructor(
    private spatialGrid: SpatialHashGrid,
    private npcManager: NpcPopulationManager,
    private eventBus: EventBus,
    private audio: CampusAudioEngine,
    private vfx: CombatVfx,
    private fsm: PlayerStateMachine,
    private collision: CollisionSystem
  ) {
    fsm.onStateChange(next => {
      if (next !== 'COMBAT' && next !== 'WALK') this.reset();
    });
  }

  get canFight() {
    return (this.fsm.state === 'WALK' || this.fsm.state === 'COMBAT') && !this.fsm.isPhoneOpen &&
      this.reaction !== 'fall';
  }

  get chargeRatio() { return this.isHolding ? Math.min(1, this.leftHoldSec / 0.36) : 0; }

  cancelInput() {
    this.guardHeld = this.isHolding = this.isGuarding = false;
    this.queued = this.leftHoldSec = this.parryWindowTimer = 0;
  }

  reset() {
    this.cancelInput();
    this.lockedTarget = this.attack = null;
    this.reaction = 'none';
    this.parryTimer = this.progress = this.dodgeTimer = this.impulseX = this.impulseZ = 0;
    this.comboCount = this.chain = this.comboResetTimer = 0;
    this.counter = this.trailing = this.pendingImpact = false;
  }

  knockDownFromVehicle() {
    this.reset();
    this.reaction='fall';
    this.reactionT=0;
    this.reactionLength=1.25;
  }

  startLeftHold() {
    if (!this.canFight || this.dodgeTimer > 0) return;
    this.fsm.touchCombatActivity();
    this.isHolding = true;
    this.isGuarding = false;
    this.leftHoldSec = 0;
  }

  releaseLeftAttack(pos: THREE.Vector3, heading: number) {
    if (!this.isHolding) return;
    this.isHolding = false;
    if (!this.canFight) return;
    const heavy = this.leftHoldSec >= 0.32;
    this.leftHoldSec = 0;
    if (this.attack || this.parryTimer > 0) {
      if (this.queued < this.buffer.length) this.buffer[this.queued++] = heavy ? 2 : 1;
    } else {
      this.startStrike(pos, heading, heavy);
    }
  }

  private startStrike(pos: THREE.Vector3, heading: number, heavy: boolean, fast = false) {
    this.fsm.touchCombatActivity();
    this.progress = 0;
    this.attack = heavy ? 'heavy' : fast ? 'jab' : COMBO[this.chain];
    this.chain = heavy ? 0 : (this.chain+1)%COMBO.length;
    this.comboResetTimer = 1.18;
    this.isGuarding = false;
    this.counter = fast;
    this.trailing = false;
    this.attackHeading = heading;
    const target = this.lockedTarget;
    if (target?.active && target.state !== 'knocked_down') {
      const dx = target.x-pos.x, dz = target.z-pos.z;
      if (Math.hypot(dx,dz) < 3.6) this.attackHeading = Math.atan2(dx,dz);
    }
  }

  setGuard(active: boolean) {
    if (!active) {
      this.isGuarding = this.guardHeld = false;
      this.parryWindowTimer = 0;
      return;
    }
    if (!this.canFight || this.guardHeld) return;
    this.guardHeld = true;
    if (!this.attack && this.dodgeTimer<=0) {
      this.isHolding = false;
      this.isGuarding = true;
      this.parryWindowTimer = 0.22;
      this.fsm.touchCombatActivity();
    }
  }

  triggerDodgeRoll(pos: THREE.Vector3, dirX: number, dirZ: number, side: number, back: boolean) {
    if (!this.canFight || this.dodgeTimer > 0 || this.fsm.vitals.stamina < 16) return;
    this.fsm.vitals.stamina -= 16;
    this.attack = null;
    this.queued = this.parryTimer = 0;
    this.pendingImpact = this.isHolding = this.isGuarding = false;
    this.dodgeTimer = 0.49;
    const len = Math.hypot(dirX,dirZ) || 1;
    this.dodgeDirX = dirX/len;
    this.dodgeDirZ = dirZ/len;
    this.dodgeSide = side;
    this.backward = back;
    this.fsm.touchCombatActivity();
    this.audio.playVaultWhoosh();
    this.vfx.emitDustPuff(pos.x,pos.y,pos.z);
    const near = this.spatialGrid.queryRadius(pos.x,pos.z,4.2,'npc',this.nearby);
    for (const se of near) {
      const npc = se.ref as NpcEntity;
      if (npc.active && npc.isHostile && npc.attackWindup > 0) {
        this.fsm.triggerPerfectDodgeSlowMo(0.32);
        this.vfx.emitParryFlash(pos.x,pos.y + 1,pos.z);
        this.eventBus.emit('notice', { title: '极限闪避', body: '短暂慢动作，抓住反击时机。', duration: 1.45 });
        break;
      }
    }
  }

  acquireNearestLockTarget(pos: THREE.Vector3, maxRange = 14) {
    const near = this.spatialGrid.queryRadius(pos.x,pos.z,maxRange,'npc',this.nearby);
    let best: NpcEntity | null = null, score = Infinity;
    for (const se of near) {
      const n = se.ref as NpcEntity;
      if (!n.active || n.ride || n.scripted || n.state === 'knocked_down' || Math.abs(pos.y-n.y)>1.5) continue;
      const d = Math.hypot(n.x-pos.x,n.z-pos.z)+(n.isHostile ? 0 : maxRange);
      if (d < score) { score = d; best = n; }
    }
    return this.lockedTarget = best;
  }

  advancePlayer(dt: number, realDt: number, pos: THREE.Vector3, heading: number) {
    this.playerHeading = heading;
    this.deltaX = this.impulseX * dt;
    this.deltaZ = this.impulseZ * dt;
    this.impulseX *= Math.exp(-10*dt);
    this.impulseZ *= Math.exp(-10*dt);
    this.cameraShake = Math.max(0,this.cameraShake - realDt*2.2);
    this.parryWindowTimer = Math.max(0,this.parryWindowTimer - dt);
    if (this.reaction !== 'none') {
      this.reactionT = Math.min(1,this.reactionT+dt/this.reactionLength);
      if (this.reactionT>=1) this.reaction = 'none';
    }
    if (!this.canFight) return;
    if (this.isGuarding || this.isHolding) this.fsm.touchCombatActivity();
    if (this.isHolding) {
      if (this.leftHoldSec<0.32 && this.leftHoldSec+realDt>=0.32) this.audio.playCharge();
      this.leftHoldSec = Math.min(1,this.leftHoldSec+realDt);
    }
    if (this.dodgeTimer>0) {
      this.dodgeTimer = Math.max(0,this.dodgeTimer-dt);
      this.progress = 1-this.dodgeTimer/0.49;
      if (!this.dodgeTimer) this.isGuarding = this.guardHeld;
      return;
    }
    if (this.parryTimer>0) {
      this.parryTimer = Math.max(0,this.parryTimer-dt);
      if (!this.parryTimer) this.startStrike(pos,heading,false,true);
    }
    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= dt;
      if (this.comboResetTimer<=0) this.chain = this.comboCount = 0;
    }
    if (!this.attack) return;
    const move = this.attack, m = STRIKES[move], prev = this.progress;
    this.progress = Math.min(1,prev + dt*(this.counter ? 1.55 : 1)/m.duration);
    if (prev<m.wind && this.progress>=m.wind) this.audio.playPunchWhoosh();
    if (prev<m.hit && this.progress>=m.hit) this.pendingImpact = true;
    const step = m.step*(advance(move,this.progress)-advance(move,prev));
    this.deltaX += Math.sin(this.attackHeading)*step;
    this.deltaZ += Math.cos(this.attackHeading)*step;
    if (this.progress>=0.87 && this.queued>0) {
      const heavy = this.buffer[0]===2;
      this.buffer.copyWithin(0,1);
      this.queued--;
      this.startStrike(pos,heading,heavy);
    } else if (this.progress>=1) {
      this.attack = null;
      this.isGuarding = this.guardHeld && !this.isHolding;
    }
  }

  animate(anim: HumanoidAnimator, pitch: number) {
    anim.attack = this.attack;
    anim.progress = this.progress;
    anim.charge = !this.attack ? ease((this.chargeRatio-0.28)/0.72) : 0;
    anim.parry = Math.sin(this.parryTimer / 0.17 * Math.PI);
    anim.reaction = this.reaction;
    anim.reactionT = this.reactionT;
    anim.backward = this.backward;
    anim.dodgeSide = this.dodgeSide;
    anim.aimPitch = pitch;
  }

  traceFist(anim: HumanoidAnimator) {
    const move = this.attack;
    const charge = !move && this.chargeRatio>0.86;
    if (!charge && (!move || this.progress < STRIKES[move].wind || this.progress > STRIKES[move].through)) {
      this.trailing = false;
      return;
    }
    const limb = move === 'jab' || move === 'hook' ? anim.rig.left : anim.rig.right;
    limb.fingers.getWorldPosition(this.fist);
    if (charge) this.vfx.emitCharge(this.fist);
    else if (this.trailing) this.vfx.emitFistTrail(this.previousFist,this.fist,move==='hook');
    this.previousFist.copy(this.fist);
    this.trailing = !charge;
  }

  private hit(pos: THREE.Vector3, move: Strike, density: number) {
    const m = STRIKES[move], fx = Math.sin(this.attackHeading), fz = Math.cos(this.attackHeading);
    const near = this.spatialGrid.queryRadius(pos.x,pos.z,m.reach,'npc',this.nearby);
    let target: NpcEntity | null = null, best = Infinity;
    for (let i=0;i<near.length;i++) {
      const n = near[i].ref as NpcEntity;
      if (!n.active || n.ride || n.scripted || n.state==='knocked_down' || Math.abs(n.y-pos.y)>1.05) continue;
      const dx = n.x-pos.x, dz = n.z-pos.z, dist = Math.hypot(dx,dz);
      if (dist>m.reach || (dx*fx+dz*fz)<dist*(move==='hook'?0.14:0.49)) continue;
      if (this.collision.isCameraPointObstructed(pos.x+dx*0.5,pos.y+1.23,pos.z+dz*0.5,0.12)) continue;
      const score = dist - (n===this.lockedTarget?0.45:0);
      if (score<best) { target=n; best=score; }
    }
    if (!target) return;
    const heavy = move==='heavy' || move==='uppercut';
    this.applyDamageToNpc(target,m.damage,heavy,fx,fz,density,move);
    this.lockedTarget = target;
    this.comboCount++;
    this.impact(fx,fz,heavy ? 0.45 : 0.23);
  }

  private impact(dx: number, dz: number, strength: number) {
    this.fsm.triggerHitstop(0.04);
    this.cameraShake = strength;
    this.shakeX = dx;
    this.shakeZ = dz;
  }

  applyDamageToNpc(n: NpcEntity, damage: number, heavy: boolean, dx: number, dz: number,
    density = 1, move?: Strike) {
    if (n.ride || n.scripted || n.state==='knocked_down') return;
    if (n.blocking && !heavy) {
      this.audio.playParryClang();
      this.vfx.emitHitSparks(n.x,n.y+1.3,n.z,false,density);
      n.hp = Math.max(1,n.hp-Math.round(damage*0.25));
      n.hitFlashTimer = 0.14;
      n.reaction = 'block';
      n.reactionDuration = n.reactionTime = 0.24;
      n.pushX = dx*1.7;
      n.pushZ = dz*1.7;
      return;
    }
    if (n.blocking) {
      n.blocking = false;
      this.eventBus.emit('notice',{title:'重击破防',body:`${n.name} 的格挡被打开了。`,duration:1.8});
    }
    n.hp = Math.max(0,n.hp-damage);
    n.attackWindup = 0;
    n.hitFlashTimer = 0.2;
    const down = n.hp<=0;
    const fall = down || heavy;
    const side = dx*Math.cos(n.heading)-dz*Math.sin(n.heading);
    n.reaction = fall ? 'fall' : move==='cross' ? 'body' : move==='hook' || side>0 ? 'left' : 'right';
    n.reactionDuration = n.reactionTime = down ? 3.4 : heavy ? 1.65 : 0.34;
    n.pushX = dx*(fall ? 8.1 : 1.48);
    n.pushZ = dz*(fall ? 8.1 : 1.48);
    n.liftSpeed = move==='uppercut' ? 4.7 : heavy ? 2.45 : 0;
    n.state = down ? 'knocked_down' : 'hit_stagger';
    n.stateTimer = n.reactionDuration;
    n.isHostile = !down;
    this.audio.playHitImpact(heavy);
    this.vfx.emitHitSparks(n.x,n.y+(n.reaction==='body' ? 1.12 : 1.48),n.z,heavy,density);
    this.eventBus.emit('combat',{type:down?'knockdown':'hit',x:n.x,z:n.z,attackerId:'player',targetId:n.id});
    if (down) this.eventBus.emit('subtitle',{
      speaker:n.name, text:n.isArenaOpponent ? '好身手！这记连招服了，算你赢！' : '哎哟服了服了，我先歇会儿不打了！',
      speakerColor:n.speakerColor,duration:3
    });
    if (!n.isArenaOpponent) this.eventBus.emit('crime',{type:'fight',x:n.x,z:n.z,severity:heavy?1.5:1});
  }

  update(dt: number, pos: THREE.Vector3, density: number) {
    if (this.pendingImpact && this.attack && this.canFight) this.hit(pos,this.attack,density);
    this.pendingImpact = false;
    if (this.lockedTarget && (!this.lockedTarget.active || this.lockedTarget.state==='knocked_down' ||
      Math.hypot(this.lockedTarget.x-pos.x,this.lockedTarget.z-pos.z)>24)) this.lockedTarget=null;

    for (let i=0;i<this.npcManager.npcs.length;i++) {
      const n = this.npcManager.npcs[i];
      if (!n.active || !n.isHostile || n.state!=='combat') continue;
      const d = Math.hypot(pos.x-n.x,pos.z-n.z);
      if (d>28 && !n.isArenaOpponent) {
        n.isHostile=false;
        n.attackWindup=0;
        n.state=n.baseState;
        continue;
      }
      if (!this.canFight || Math.abs(pos.y-n.y)>1.3) {
        n.attackWindup=0;
        continue;
      }
      if (n.attackWindup>0) {
        n.attackWindup=Math.max(0,n.attackWindup-dt);
        if (!n.attackWindup) this.resolveOpponentStrike(n,pos,d,density);
      } else if (d<1.64 && n.attackCooldown<=0) {
        n.attackWindup=0.48;
        n.blocking=false;
      } else {
        n.blocking=n.attackCooldown>0 && n.attackCooldown<1.25 && d<2.8 && Math.sin(n.animPhase*0.7)>0.35;
      }
    }
  }

  private resolveOpponentStrike(n: NpcEntity, pos: THREE.Vector3, d: number, density: number) {
    n.attackCooldown = 1.45+Math.random()*0.6;
    n.followThrough = 0.2;
    if (d>1.82 || (this.dodgeTimer>0.065 && this.dodgeTimer<0.485)) return;
    const dx=(pos.x-n.x)/(d||1), dz=(pos.z-n.z)/(d||1);
    if (this.collision.isCameraPointObstructed((pos.x+n.x)/2,pos.y+1.3,(pos.z+n.z)/2,0.09)) return;
    this.fsm.touchCombatActivity();
    if (this.isGuarding && this.parryWindowTimer>0) {
      this.audio.playParryClang();
      this.vfx.emitParryFlash(pos.x,pos.y+1.32,pos.z);
      this.impact(dx,dz,0.32);
      n.state='hit_stagger';
      n.stateTimer=0.89;
      n.reaction='parried';
      n.reactionDuration = n.reactionTime = 0.68;
      this.lockedTarget=n;
      this.parryTimer=0.17;
      this.parryWindowTimer=0;
      this.eventBus.emit('combat',{type:'parry',x:pos.x,z:pos.z,attackerId:'player',targetId:n.id});
      this.eventBus.emit('notice',{title:'完美弹反',body:'拨开来拳，自动接快速刺拳。',duration:1.7});
      return;
    }
    const guard = this.isGuarding;
    const v = this.fsm.vitals;
    this.audio.playHitImpact(!guard);
    this.vfx.emitHitSparks(pos.x,pos.y+1.29,pos.z,!guard,density);
    this.impact(dx,dz,guard?0.14:0.36);
    if (!this.fsm.cheats.invincible) {
      if (guard) v.stamina=Math.max(0,v.stamina-14);
      v.hp=Math.max(1,v.hp-(guard?3:14));
    }
    const fall = !guard && v.hp<=15;
    const side = dx*Math.cos(this.playerHeading)-dz*Math.sin(this.playerHeading);
    this.reaction = guard ? 'block' : fall ? 'fall' : Math.abs(side)<0.22 ? 'body' : side>0 ? 'left' : 'right';
    this.reactionLength = guard ? 0.26 : fall ? 1.65 : 0.37;
    this.reactionT = 0;
    this.impulseX = dx*(guard ? 1.8 : fall ? 7 : 3.6);
    this.impulseZ = dz*(guard ? 1.8 : fall ? 7 : 3.6);
    if (fall) {
      this.cancelInput();
      this.attack = null;
    }
  }

  public getSnapshot(camera: THREE.Camera): CombatSnapshot {
    let targetInfo: CombatSnapshot['lockedTarget'] = null;
    if (this.lockedTarget && this.lockedTarget.active) {
      this.projVec.set(this.lockedTarget.x, this.lockedTarget.y + 2.15, this.lockedTarget.z);
      this.projVec.project(camera);
      const visible = this.projVec.z < 1 && Math.abs(this.projVec.x) <= 1.05 && Math.abs(this.projVec.y) <= 1.05;
      targetInfo = {
        id: this.lockedTarget.id,
        name: this.lockedTarget.name,
        hp: this.lockedTarget.hp,
        maxHp: this.lockedTarget.maxHp,
        screenX: (this.projVec.x * 0.5 + 0.5) * 100,
        screenY: (-this.projVec.y * 0.5 + 0.5) * 100,
        visible,
        telegraphing: this.lockedTarget.attackWindup > 0,
      };
    }

    return {
      comboCount: this.comboCount,
      isGuarding: this.isGuarding,
      isDodging: this.dodgeTimer > 0,
      chargeRatio: this.chargeRatio,
      lockedTarget: targetInfo,
    };
  }
}
