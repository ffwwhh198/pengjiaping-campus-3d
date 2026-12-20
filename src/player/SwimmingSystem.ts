import * as THREE from 'three';
import type { CampusAudioEngine } from '../audio/CampusAudioEngine';
import type { CombatVfx } from '../combat/CombatVfx';
import type { CollisionSystem, WaterQueryResult } from '../controls/CollisionSystem';
import type { EventBus } from '../core/EventBus';
import type { PlayerStateMachine } from '../core/PlayerStateMachine';

/**
 * Yihai Lake Free Diving & Swimming System:
 * - Zero lakefront air-walls! Run & dive off the wooden boardwalk or grass shore straight into Yihai Lake
 * - Triggers dramatic splash particle burst + Web Audio water plunge SFX
 * - Buoyant chest-deep water alignment (`waterSurfaceY = -0.35m`), WASD breaststroke / Shift freestyle sprint,
 *   continuous expanding surface water ripples, and Space shore climb-out vault near any shore or island!
 */
export class SwimmingSystem {
  public lastWaterInfo: WaterQueryResult = {
    inWater: false,
    waterSurfaceY: -0.35,
    floorY: 0,
    distToShore: 999,
    shoreExitX: 0,
    shoreExitZ: 0,
  };

  private rippleTimer = 0;
  private strokeSoundTimer = 0;

  private collision: CollisionSystem;
  private fsm: PlayerStateMachine;
  private audio: CampusAudioEngine;
  private vfx: CombatVfx;
  private eventBus: EventBus;

  constructor(
    collision: CollisionSystem,
    fsm: PlayerStateMachine,
    audio: CampusAudioEngine,
    vfx: CombatVfx,
    eventBus: EventBus
  ) {
    this.collision = collision;
    this.fsm = fsm;
    this.audio = audio;
    this.vfx = vfx;
    this.eventBus = eventBus;
  }

  public checkEnterWater(playerPos: THREE.Vector3, fallingSpeed: number): boolean {
    if (this.fsm.state === 'DRIVING' || this.fsm.state === 'HIJACKING' || this.fsm.state === 'PARKOUR') return false;
    const w = this.collision.queryWater(playerPos.x, playerPos.z);
    this.lastWaterInfo = w;

    if (w.inWater && playerPos.y <= w.waterSurfaceY + 0.55) {
      if (this.fsm.state !== 'SWIM') {
        this.fsm.transitionTo('SWIM');
        const bigDive = fallingSpeed < -4.0;
        this.audio.playSplash(bigDive);
        this.vfx.emitWaterSplash(playerPos.x, w.waterSurfaceY, playerPos.z, bigDive);
        this.vfx.emitSwimRipple(playerPos.x, w.waterSurfaceY, playerPos.z, true);
        this.eventBus.emit('notice', {
          title: '🏊 畅游宜海湖！',
          body: 'WASD 划水 · Shift 自由泳冲刺 · 游至岸边按 Space 撑岸上岸',
          duration: 4.0,
        });
      }
      return true;
    }
    return false;
  }

  public tryClimbOutShore(playerPos: THREE.Vector3): boolean {
    if (this.fsm.state !== 'SWIM') return false;
    const w = this.collision.queryWater(playerPos.x, playerPos.z);
    this.lastWaterInfo = w;
    if (!w.inWater || w.distToShore < 5.5) {
      playerPos.x = w.shoreExitX;
      playerPos.z = w.shoreExitZ;
      playerPos.y = this.collision.getGroundElevation(w.shoreExitX, w.shoreExitZ);
      this.fsm.transitionTo('WALK');
      this.audio.playVaultWhoosh();
      this.vfx.emitWaterSplash(playerPos.x, w.waterSurfaceY, playerPos.z, false);
      this.eventBus.emit('notice', {
        title: '💦 撑岸登回宜海草坪！',
        body: '甩甩水花继续探索校园',
        duration: 2.2,
      });
      return true;
    }
    this.eventBus.emit('notice', {
      title: '距离湖岸还有一段距离',
      body: '继续游近岸边或湖心岛后再按 Space 上岸',
      duration: 2.0,
    });
    return false;
  }

  public updateSwimming(
    dt: number,
    playerPos: THREE.Vector3,
    moveDir: THREE.Vector3,
    isMoving: boolean,
    isSprinting: boolean
  ): { swimSpeed: number; canClimbOut: boolean } {
    const w = this.collision.queryWater(playerPos.x, playerPos.z);
    this.lastWaterInfo = w;

    // Auto-exit smoothly if swimmer reached walkable wooden boardwalk / shore
    if (!w.inWater) {
      playerPos.y = this.collision.getGroundElevation(playerPos.x, playerPos.z);
      this.fsm.transitionTo('WALK');
      return { swimSpeed: 0, canClimbOut: false };
    }

    const speed = isMoving ? (isSprinting ? 6.4 : 3.5) : 0;
    if (isMoving) {
      const nextX = playerPos.x + moveDir.x * speed * dt;
      const nextZ = playerPos.z + moveDir.z * speed * dt;
      // Avoid solid buildings/island boulders while swimming smoothly
      if (!this.collision.isBlocked(nextX, nextZ, 0.72, 0, false)) {
        playerPos.x = nextX;
        playerPos.z = nextZ;
      }
    }

    // Buoyant surface alignment so swimmer head & shoulders float cleanly above reflective lake surface!
    const targetY = w.waterSurfaceY - 1.02;
    playerPos.y = THREE.MathUtils.lerp(playerPos.y, targetY, Math.min(1, dt * 8));

    // Continuous expanding water ripples & soft stroke splash audio
    this.rippleTimer -= dt;
    if (this.rippleTimer <= 0) {
      this.rippleTimer = isMoving ? (isSprinting ? 0.24 : 0.42) : 0.95;
      this.vfx.emitSwimRipple(playerPos.x, w.waterSurfaceY, playerPos.z, isSprinting);
      if (isMoving && isSprinting) {
        this.vfx.emitWaterSplash(playerPos.x, w.waterSurfaceY, playerPos.z, false, 0.45);
      }
    }

    if (isMoving) {
      this.strokeSoundTimer -= dt;
      if (this.strokeSoundTimer <= 0) {
        this.strokeSoundTimer = isSprinting ? 0.45 : 0.8;
        this.audio.playSplash(false);
      }
    }

    return { swimSpeed: speed, canClimbOut: w.distToShore < 5.5 };
  }
}
