import * as THREE from 'three';
import type { CampusAudioEngine } from '../audio/CampusAudioEngine';
import type { CombatVfx } from '../combat/CombatVfx';
import type { CollisionSystem, ParkourObstacleResult } from '../controls/CollisionSystem';
import type { EventBus } from '../core/EventBus';
import type { PlayerStateMachine } from '../core/PlayerStateMachine';
import type { NpcPopulationManager } from '../npc/NpcPopulationManager';
import type { AvatarActionOverlay } from './PlayerAvatar';

export type EmoteId = 'provoke' | 'wave' | 'sit' | 'pushup' | 'dance' | 'cheer';

export interface CampusBenchSpot {
  id: string;
  label: string;
  x: number;
  z: number;
  heading: number;
}

export const CAMPUS_BENCHES: CampusBenchSpot[] = [
  { id: 'bench_ginkgo_1', label: '银杏林长椅', x: -12, z: -244, heading: 0.4 },
  { id: 'bench_ginkgo_2', label: '银杏大道长椅', x: 24, z: -248, heading: -0.3 },
  { id: 'bench_yihai_1', label: '宜海亲水木椅', x: -272, z: 218, heading: -1.1 },
  { id: 'bench_plaza_1', label: '红柳广场花坛长椅', x: -222, z: -152, heading: 1.9 },
  { id: 'bench_wending_1', label: '问鼎堂前庭石凳', x: -138, z: -126, heading: 1.2 },
];

/**
 * Sandbox Parkour, Bench Sitting & 6-Emote Controller:
 * - Automatic Vault (0.5–1.3m planters/benches/railings) & Ledge Climb (1.4–2.5m terraces)
 * - High-fall landing roll absorption (>3.2m drop) with dust puff
 * - 6 Free Emotes (G wheel) with live NPC social reactions (Xiao Yu dance-along, Provoke duel trigger!)
 */
export class SandboxActions {
  public activeParkour: {
    kind: 'vault' | 'climb';
    start: THREE.Vector3;
    end: THREE.Vector3;
    peakY: number;
    t: number;
    duration: number;
  } | null = null;

  public activeEmote: EmoteId | null = null;
  public emoteTimer = 0;
  public rollTimer = 0;

  private collision: CollisionSystem;
  private fsm: PlayerStateMachine;
  private npcManager: NpcPopulationManager;
  private audio: CampusAudioEngine;
  private vfx: CombatVfx;
  private eventBus: EventBus;

  constructor(
    collision: CollisionSystem,
    fsm: PlayerStateMachine,
    npcManager: NpcPopulationManager,
    audio: CampusAudioEngine,
    vfx: CombatVfx,
    eventBus: EventBus
  ) {
    this.collision = collision;
    this.fsm = fsm;
    this.npcManager = npcManager;
    this.audio = audio;
    this.vfx = vfx;
    this.eventBus = eventBus;

    // Register campus benches & plaza flowerbeds as parkour-vaultable obstacles!
    for (const b of CAMPUS_BENCHES) {
      this.collision.registerParkourObstacle(b.x, b.z, 1.4, 0.7, 0.72);
    }
    this.collision.registerParkourObstacle(-284, -168, 3.2, 2.2, 0.85); // West Gate flowerbed
    this.collision.registerParkourObstacle(-214, -143, 3.8, 3.8, 0.92); // Red Willow Plaza planter
    this.collision.registerParkourObstacle(-132, -108, 4.5, 1.2, 1.65); // Wendingtang podium edge (climb!)
  }

  public tryStartParkour(
    playerPos: THREE.Vector3,
    dirX: number,
    dirZ: number
  ): boolean {
    if (this.activeParkour) return false;
    const hit: ParkourObstacleResult | null = this.collision.scanParkourObstacle(
      playerPos.x,
      playerPos.y,
      playerPos.z,
      dirX,
      dirZ
    );
    if (!hit) return false;

    this.activeParkour = {
      kind: hit.kind,
      start: playerPos.clone(),
      end: new THREE.Vector3(hit.landX, hit.landY, hit.landZ),
      peakY: Math.max(playerPos.y, hit.obstacleHeight) + (hit.kind === 'vault' ? 0.55 : 0.35),
      t: 0,
      duration: hit.kind === 'vault' ? 0.42 : 0.62,
    };
    this.fsm.transitionTo('PARKOUR');
    this.audio.playVaultWhoosh();
    this.vfx.emitDustPuff(playerPos.x, playerPos.y, playerPos.z);

    this.eventBus.emit('notice', {
      title: hit.kind === 'vault' ? '🏃 跑酷单手撑跃翻越！' : '🧗 抓边攀爬登台！',
      body: '丝滑跨过校园障碍物',
      duration: 1.6,
    });
    return true;
  }

  public triggerLandingRoll(playerPos: THREE.Vector3): void {
    this.rollTimer = 0.46;
    this.audio.playVaultWhoosh();
    this.vfx.emitDustPuff(playerPos.x, playerPos.y, playerPos.z);
    this.eventBus.emit('notice', {
      title: '🌀 高处落地前滚翻卸力！',
      body: '零跌落伤害，丝滑缓冲',
      duration: 1.8,
    });
  }

  public findNearestBench(playerPos: THREE.Vector3, maxDist = 3.2): CampusBenchSpot | null {
    let best: CampusBenchSpot | null = null;
    let bestD = maxDist;
    for (const b of CAMPUS_BENCHES) {
      const d = Math.hypot(b.x - playerPos.x, b.z - playerPos.z);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  public sitOnBench(bench: CampusBenchSpot, playerPos: THREE.Vector3): void {
    playerPos.set(bench.x, this.collision.getGroundElevation(bench.x, bench.z), bench.z);
    this.activeEmote = 'sit';
    this.emoteTimer = 999;
    this.fsm.transitionTo('SIT');
    this.eventBus.emit('notice', {
      title: `🪑 已就座：${bench.label}`,
      body: '吹吹西北秋风小憩片刻 · 移动 WASD 或按 Space 起身',
      duration: 3.0,
    });
  }

  public triggerEmote(emote: EmoteId, playerPos: THREE.Vector3): void {
    this.activeEmote = emote;
    this.emoteTimer = emote === 'sit' ? 999 : 5.5;
    if (emote === 'sit') {
      this.fsm.transitionTo('SIT');
    } else if (this.fsm.state === 'SIT') {
      this.fsm.transitionTo('WALK');
    }

    const labels: Record<EmoteId, string> = {
      provoke: '挑衅勾手（准备激怒附近硬核同学！）',
      wave: '热情挥手打招呼',
      sit: '席地而坐歇一会儿',
      pushup: '原地标准俯卧撑锻炼',
      dance: '校园街头热舞！',
      cheer: '振臂欢呼！',
    };
    this.eventBus.emit('notice', {
      title: `🎭 自由动作：${labels[emote]}`,
      body: '移动即可随时打断动作',
      duration: 2.6,
    });

    // Notify NPC ecosystem (Xiao Yu dances along! Athletes respond to Provoke! Indoor Librarian shushes!)
    this.npcManager.triggerPlayerEmoteReaction(emote, playerPos.x, playerPos.z);
    if (this.fsm.isIndoorLibrary && (emote === 'provoke' || emote === 'cheer' || emote === 'dance')) {
      this.eventBus.emit('crime', {
        type: 'indoor_noise',
        x: playerPos.x,
        z: playerPos.z,
        severity: 0.5,
      });
    }
  }

  public cancelEmoteOrSit(): void {
    this.activeEmote = null;
    this.emoteTimer = 0;
    if (this.fsm.state === 'SIT') {
      this.fsm.transitionTo('WALK');
    }
  }

  public update(dt: number, playerPos: THREE.Vector3): AvatarActionOverlay | null {
    if (this.rollTimer > 0) {
      this.rollTimer = Math.max(0, this.rollTimer - dt);
      return 'dodge';
    }

    if (this.activeParkour) {
      const pk = this.activeParkour;
      pk.t += dt / pk.duration;
      if (pk.t >= 1) {
        playerPos.copy(pk.end);
        this.activeParkour = null;
        this.fsm.transitionTo('WALK');
        return null;
      }
      const u = pk.t;
      const smooth = u * u * (3 - 2 * u);
      playerPos.x = THREE.MathUtils.lerp(pk.start.x, pk.end.x, smooth);
      playerPos.z = THREE.MathUtils.lerp(pk.start.z, pk.end.z, smooth);
      // Parabolic apex over obstacle
      const baseLineY = THREE.MathUtils.lerp(pk.start.y, pk.end.y, smooth);
      playerPos.y = baseLineY + Math.sin(u * Math.PI) * Math.max(0.25, pk.peakY - baseLineY);
      return pk.kind;
    }

    if (this.activeEmote) {
      this.emoteTimer -= dt;
      if (this.emoteTimer <= 0) {
        this.cancelEmoteOrSit();
        return null;
      }
      return `emote_${this.activeEmote}` as AvatarActionOverlay;
    }

    return null;
  }
}
