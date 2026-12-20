import * as THREE from 'three';
import type { CampusAudioEngine } from '../audio/CampusAudioEngine';
import type { CollisionSystem } from '../controls/CollisionSystem';
import type { EventBus } from '../core/EventBus';
import type { NpcPopulationManager } from './NpcPopulationManager';

export interface WantedStateSnapshot {
  stars: number; // 0..3
  isCoolingDown: boolean;
  cooldownRemaining: number; // 15s -> 0s
  inSafeZoneLabel: string | null;
  lectureRemaining: number; // 3s humorous campus rules lecture when caught
}

/**
 * Campus Discipline Wanted Stars System (★☆☆ 1~3 Stars):
 * - Triggered by repeated pedestrian bumps, public brawls, reckless vehicle crashes, or indoor Wendingtang noise.
 * - Captain Zhang & nearby security patrols blow whistle and pursue with humorous Lanzhou-campus warnings.
 * - Hiding in the Ginkgo Grove or stepping inside Wendingtang Atrium starts a flashing 15s cooldown -> auto clear!
 * - Being caught triggers a funny 3s "Campus Rules Verbal Lecture" without losing any exploration progress.
 */
export class WantedSystem {
  public stars = 0;
  public isCoolingDown = false;
  public cooldownRemaining = 0;
  public inSafeZoneLabel: string | null = null;
  public lectureRemaining = 0;

  private crimeHeat = 0;
  private shoutTimer = 0;

  private collision: CollisionSystem;
  private npcManager: NpcPopulationManager;
  private eventBus: EventBus;
  private audio: CampusAudioEngine;

  constructor(
    collision: CollisionSystem,
    npcManager: NpcPopulationManager,
    eventBus: EventBus,
    audio: CampusAudioEngine
  ) {
    this.collision = collision;
    this.npcManager = npcManager;
    this.eventBus = eventBus;
    this.audio = audio;

    this.eventBus.on('crime', (ev) => {
      if (this.lectureRemaining > 0 && ev.type!=='hijack') return;
      if (ev.type==='hijack') {
        this.lectureRemaining=0;
        this.isCoolingDown=false;
        this.cooldownRemaining=15;
        this.shoutTimer=4;
      }
      this.addCrimeHeat(ev.severity, ev.type);
    });
  }

  public clearStars(silent = false): void {
    this.stars = 0;
    this.crimeHeat = 0;
    this.isCoolingDown = false;
    this.cooldownRemaining = 0;
    this.lectureRemaining = 0;
    this.inSafeZoneLabel=null;
    if (!silent) {
      this.eventBus.emit('subtitle', {
        speaker: '校园风纪提示',
        text: '风纪星级已清零，保安队长张师傅收起了小本本！',
        speakerColor: '#34D399',
        duration: 2.8,
      });
    }
  }

  private addCrimeHeat(amount: number, type: string): void {
    // Indoor library noise triggers Librarian Li humorous shush first!
    if (type === 'indoor_noise') {
      this.eventBus.emit('subtitle', {
        speaker: '图书管理员李老师',
        text: '嘘——！问鼎堂室内请保持安静，不要奔跑喧哗哦！',
        speakerColor: '#38BDF8',
        duration: 3.2,
      });
      return;
    }

    this.crimeHeat += amount;
    const targetStars = Math.min(3, Math.floor(this.crimeHeat / 2.2) + (amount >= 2 ? 1 : 0));
    if (targetStars > this.stars) {
      this.stars = targetStars;
      this.isCoolingDown = false;
      this.cooldownRemaining = 15;
      this.audio.playSecurityWhistle();

      // Dispatch Captain Zhang near player if far away on star >= 2
      const zhang = this.npcManager.getNpcById('npc_zhang');
      if (zhang && this.stars >= 2) {
        zhang.state = 'pursue';
        zhang.stateTimer = 20;
      }

      const lines = [
        '【风纪关注 ★☆☆】前面的同学站住！校园主干道请注意秩序！',
        '【风纪关注 ★★☆】张师傅吹响哨子：各位巡逻队员注意，红柳广场发现淘气同学！',
        '【风纪关注 ★★★】全校巡逻警报！躲进银杏林深处或步入问鼎堂室内 15 秒即可消星！',
      ];
      this.eventBus.emit('subtitle', {
        speaker: '保安队长张师傅',
        text: lines[this.stars - 1],
        speakerColor: '#60A5FA',
        duration: 4.0,
      });
    }
  }

  public shouldPursue(p:THREE.Vector3) {
    return this.stars>0 && this.lectureRemaining<=0 && !this.collision.isInsideWendingtang(p.x,p.z) &&
      !(p.x>=-58 && p.x<=98 && p.z>=-298 && p.z<=-192);
  }

  public update(dt: number, playerPos: THREE.Vector3, isInvincibleCheat: boolean): void {
    if (this.lectureRemaining > 0) {
      this.lectureRemaining = Math.max(0, this.lectureRemaining - dt);
      if (this.lectureRemaining === 0) {
        this.clearStars(true);
        this.eventBus.emit('subtitle', {
          speaker: '保安队长张师傅',
          text: '好啦，下不为例！回去好好逛校园、别再乱撞同学啦！（零扣分原地放行）',
          speakerColor: '#34D399',
          duration: 3.6,
        });
      }
      return;
    }

    if (this.stars === 0) {
      this.crimeHeat = Math.max(0, this.crimeHeat - dt * 0.25);
      this.inSafeZoneLabel = null;
      return;
    }

    const inLibrary = this.collision.isInsideWendingtang(playerPos.x, playerPos.z);
    const inGinkgo = !inLibrary && !this.shouldPursue(playerPos);

    // Check distance to nearest chasing security officer
    let minSecDist = 999;
    for (const npc of this.npcManager.npcs) {
      if (!npc.active || (npc.state!=='pursue' && !npc.ride?.pursuing)) continue;
      const d = Math.hypot(npc.x - playerPos.x, npc.z - playerPos.z);
      if (d>=minSecDist || d>42) continue;
      let visible=true;
      for(let i=1.6;i<d;i+=1.6) {
        const k=i/d;
        if(this.collision.isCameraPointObstructed(npc.x+(playerPos.x-npc.x)*k,
          1.46+npc.y+(playerPos.y-npc.y)*k,npc.z+(playerPos.z-npc.z)*k,0.09)) {
          visible=false;
          break;
        }
      }
      if (visible) minSecDist=d;
    }

    if (inLibrary) {
      this.inSafeZoneLabel = '问鼎堂室内（安全消星中）';
      this.isCoolingDown = true;
    } else if (inGinkgo) {
      this.inSafeZoneLabel = '银杏林深处（安全消星中）';
      this.isCoolingDown = true;
    } else if (minSecDist > 42) {
      this.inSafeZoneLabel = '已甩开保安视线';
      this.isCoolingDown = true;
    } else {
      this.inSafeZoneLabel = null;
      this.isCoolingDown = false;
      this.cooldownRemaining = 15;
    }

    if (this.isCoolingDown) {
      this.cooldownRemaining -= dt;
      if (this.cooldownRemaining <= 0) {
        this.clearStars(false);
        return;
      }
    } else {
      // Humorous periodic security pursuit shout
      this.shoutTimer -= dt;
      if (this.shoutTimer <= 0 && minSecDist < 36) {
        this.shoutTimer = 6.5;
        this.audio.playSecurityWhistle();
        this.eventBus.emit('subtitle', {
          speaker: '巡逻保安',
          text: '同学别跑了！快停下接受三秒校规口头科普！',
          speakerColor: '#60A5FA',
          duration: 2.8,
        });
      }

      // Caught by security (tap shoulder -> 3s humorous lecture, zero progress loss!)
      if (!isInvincibleCheat && minSecDist < 1.65) {
        this.lectureRemaining = 3.0;
        this.eventBus.emit('subtitle', {
          speaker: '保安队长张师傅',
          text: '抓着啦！站好听三秒《兰理工文明校园守则》：第一不飙车，第二不乱撞，第三多去图书馆！',
          speakerColor: '#F59E0B',
          duration: 3.4,
        });
      }
    }
  }

  public getSnapshot(): WantedStateSnapshot {
    return {
      stars: this.stars,
      isCoolingDown: this.isCoolingDown,
      cooldownRemaining: Math.max(0, this.cooldownRemaining),
      inSafeZoneLabel: this.inSafeZoneLabel,
      lectureRemaining: this.lectureRemaining,
    };
  }
}
