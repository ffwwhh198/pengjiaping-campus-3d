import * as THREE from 'three';
import type { CampusAudioEngine } from '../audio/CampusAudioEngine';
import type { CollisionSystem } from '../controls/CollisionSystem';
import type { EventBus } from '../core/EventBus';
import type { EquippedToolId, PlayerStateMachine } from '../core/PlayerStateMachine';
import type { SpatialHashGrid } from '../core/SpatialHashGrid';
import { BASKETBALL_COURTS } from '../data/campusData';
import type { NpcEntity } from '../npc/NpcTypes';
import type { CombatVfx } from './CombatVfx';

type ProjectileKind = 'throwable' | 'blaster' | 'basketball';

interface ActiveProjectile {
  active: boolean;
  kind: ProjectileKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  bounces: number;
  scored: boolean;
  color: THREE.Color;
}

interface HoopTarget {
  x: number;
  y: number;
  z: number;
  label: string;
}

const MAX_PROJECTILES = 36;
const ARC_DOTS = 22;

/**
 * Campus Sandbox Projectile & Tool System (~2 Draw Calls total!):
 * - Snowball / Water Balloon (`throwable`): 3D parabolic aim arc preview on right-click hold,
 *   bursts into water splash + slows NPCs briefly on hit!
 * - Campus Water Blaster (`blaster`): High-velocity water-gel darts with knockback & reticle recoil.
 * - Physics Basketball (`basketball`): Realistic dribbling bounce + basketball hoop swish scoring
 *   at the campus courts with cheer SFX & confetti!
 */
export class ProjectileSystem {
  public readonly group = new THREE.Group();
  public basketballScore = 0;

  private projMesh: THREE.InstancedMesh;
  private arcLine: THREE.Line;
  private arcPositions: Float32Array;
  private projectiles: ActiveProjectile[] = [];
  private hoops: HoopTarget[] = [];
  private cursor = 0;
  private fireCooldown = 0;

  private spatialGrid: SpatialHashGrid;
  private collision: CollisionSystem;
  private eventBus: EventBus;
  private audio: CampusAudioEngine;
  private vfx: CombatVfx;
  private fsm: PlayerStateMachine;

  private dummy = new THREE.Object3D();
  private zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(
    spatialGrid: SpatialHashGrid,
    collision: CollisionSystem,
    eventBus: EventBus,
    audio: CampusAudioEngine,
    vfx: CombatVfx,
    fsm: PlayerStateMachine
  ) {
    this.group.name = 'ProjectileSystem';
    this.spatialGrid = spatialGrid;
    this.collision = collision;
    this.eventBus = eventBus;
    this.audio = audio;
    this.vfx = vfx;
    this.fsm = fsm;

    // Pooled projectile InstancedMesh
    const geo = new THREE.SphereGeometry(0.16, 10, 8);
    const mat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.35, metalness: 0.05 });
    this.projMesh = new THREE.InstancedMesh(geo, mat, MAX_PROJECTILES);
    this.projMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.projMesh.frustumCulled = false;
    this.projMesh.visible = false;

    for (let i = 0; i < MAX_PROJECTILES; i++) {
      this.projectiles.push({
        active: false,
        kind: 'throwable',
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        bounces: 0,
        scored: false,
        color: new THREE.Color('#E0F2FE'),
      });
      this.projMesh.setMatrixAt(i, this.zeroMat);
      this.projMesh.setColorAt(i, this.projectiles[i].color);
    }

    // 3D Parabolic Aim Trajectory Line (visible when aiming throwable / basketball!)
    this.arcPositions = new Float32Array(ARC_DOTS * 3);
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(this.arcPositions, 3));
    const arcMat = new THREE.LineDashedMaterial({
      color: '#38BDF8',
      dashSize: 0.45,
      gapSize: 0.28,
      transparent: true,
      opacity: 0.9,
    });
    this.arcLine = new THREE.Line(arcGeo, arcMat);
    this.arcLine.visible = false;
    this.arcLine.frustumCulled = false;

    this.group.add(this.projMesh, this.arcLine);
    this.collectBasketballHoops();
  }

  private collectBasketballHoops(): void {
    // Derive hoop coordinates from real OSM basketball courts + West Stadium courtside
    for (const c of BASKETBALL_COURTS) {
      this.hoops.push(
        { x: c.center[0] - 11.5, y: 3.05, z: c.center[1], label: '北村篮球场' },
        { x: c.center[0] + 11.5, y: 3.05, z: c.center[1], label: '北村篮球场' }
      );
    }
    // Also add accessible hoops beside West Stadium sports court
    this.hoops.push(
      { x: -136, y: 3.05, z: 326, label: '西区篮球场' },
      { x: -136, y: 3.05, z: 354, label: '西区篮球场' }
    );
  }

  public updateAimPreview(
    tool: EquippedToolId,
    isAiming: boolean,
    origin: THREE.Vector3,
    aimDir: THREE.Vector3
  ): void {
    if (!isAiming || (tool !== 'throwable' && tool !== 'basketball')) {
      this.arcLine.visible = false;
      return;
    }

    const speed = tool === 'basketball' ? 14.5 : 19.5;
    const gravity = tool === 'basketball' ? 14.5 : 16.5;
    const vx = aimDir.x * speed;
    const vy = Math.max(2.8, aimDir.y * speed + 4.8);
    const vz = aimDir.z * speed;

    for (let i = 0; i < ARC_DOTS; i++) {
      const t = i * 0.085;
      this.arcPositions[i * 3] = origin.x + vx * t;
      this.arcPositions[i * 3 + 1] = Math.max(0.08, origin.y + vy * t - 0.5 * gravity * t * t);
      this.arcPositions[i * 3 + 2] = origin.z + vz * t;
    }
    this.arcLine.geometry.attributes.position.needsUpdate = true;
    this.arcLine.computeLineDistances();
    (this.arcLine.material as THREE.LineDashedMaterial).color.set(
      tool === 'basketball' ? '#FB923C' : '#38BDF8'
    );
    this.arcLine.visible = true;
  }

  public fireTool(
    tool: EquippedToolId,
    origin: THREE.Vector3,
    aimDir: THREE.Vector3
  ): boolean {
    if (this.fireCooldown > 0) return false;

    if (tool === 'throwable') {
      if (this.fsm.vitals.throwableAmmo <= 0) {
        this.eventBus.emit('notice', {
          title: '雪球/水球已用完',
          body: '去南村/北村路口找【校园百事通小胖】免费补充弹药！',
          duration: 3.0,
        });
        return false;
      }
      this.fsm.vitals.throwableAmmo--;
      this.fireCooldown = 0.36;
      const spd = 19.5;
      this.spawnProjectile(
        'throwable',
        origin.x,
        origin.y,
        origin.z,
        aimDir.x * spd,
        Math.max(2.6, aimDir.y * spd + 4.6),
        aimDir.z * spd,
        Math.random() > 0.5 ? '#E0F2FE' : '#38BDF8'
      );
      this.audio.playPunchWhoosh();
      return true;
    }

    if (tool === 'blaster') {
      if (this.fsm.vitals.blasterAmmo <= 0) {
        this.eventBus.emit('notice', {
          title: '竞技水弹已耗尽',
          body: '去找【百事通小胖】可免费装满水弹仓！',
          duration: 3.0,
        });
        return false;
      }
      this.fsm.vitals.blasterAmmo--;
      this.fireCooldown = 0.14;
      const spd = 44;
      this.spawnProjectile(
        'blaster',
        origin.x,
        origin.y,
        origin.z,
        aimDir.x * spd,
        aimDir.y * spd + 1.2,
        aimDir.z * spd,
        '#22D3EE'
      );
      this.audio.playBlasterShot();
      return true;
    }

    if (tool === 'basketball') {
      this.fireCooldown = 0.45;
      const spd = 14.5;
      this.spawnProjectile(
        'basketball',
        origin.x,
        origin.y,
        origin.z,
        aimDir.x * spd,
        Math.max(3.4, aimDir.y * spd + 5.1),
        aimDir.z * spd,
        '#EA580C'
      );
      this.audio.playBasketballBounce();
      return true;
    }

    return false;
  }

  private spawnProjectile(
    kind: ProjectileKind,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    hex: string
  ): void {
    const slot = this.projectiles[this.cursor % MAX_PROJECTILES];
    this.cursor = (this.cursor + 1) % MAX_PROJECTILES;
    slot.active = true;
    slot.kind = kind;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.age = 0;
    slot.bounces = 0;
    slot.scored = false;
    slot.color.set(hex);
  }

  public update(dt: number, onHitNpc: (npc: NpcEntity, damage: number, heavy: boolean, dirX: number, dirZ: number) => void): void {
    if (this.fireCooldown > 0) this.fireCooldown -= dt;

    let dirty = false;
    let activeCount = 0;
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const p = this.projectiles[i];
      if (!p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age > (p.kind === 'basketball' ? 6.5 : 3.2)) {
        p.active = false;
        this.projMesh.setMatrixAt(i, this.zeroMat);
        continue;
      }
      activeCount++;

      const grav = p.kind === 'blaster' ? 6.5 : p.kind === 'basketball' ? 14.5 : 16.5;
      p.vy -= grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      // Basketball hoop swish detection!
      if (p.kind === 'basketball' && !p.scored && p.vy < 0) {
        for (const h of this.hoops) {
          if (Math.hypot(p.x - h.x, p.z - h.z) < 1.1 && Math.abs(p.y - h.y) < 0.75) {
            p.scored = true;
            this.basketballScore++;
            this.audio.playSwishCheer();
            this.vfx.emitSwishConfetti(h.x, h.y, h.z);
            this.eventBus.emit('notice', {
              title: `🏀 空心入网！累计进球 ${this.basketballScore}`,
              body: `${h.label}围观同学纷纷叫好！`,
              duration: 3.4,
            });
            this.eventBus.emit('subtitle', {
              speaker: '球场围观同学',
              text: '好球！这记弧线空心入网太丝滑了！',
              speakerColor: '#FB923C',
              duration: 2.8,
            });
            break;
          }
        }
      }

      // Check O(1) NPC hit via SpatialHashGrid
      const hitCandidates = this.spatialGrid.queryRadius(p.x, p.z, 1.05, 'npc');
      let hitNpc = false;
      for (const se of hitCandidates) {
        const npc = se.ref as NpcEntity;
        if (!npc.active || npc.state === 'knocked_down') continue;
        if (p.y >= npc.y && p.y <= npc.y + 1.95) {
          const hLen = Math.hypot(p.vx, p.vz) || 1;
          const dmg = p.kind === 'blaster' ? 14 : p.kind === 'basketball' ? 18 : 16;
          onHitNpc(npc, dmg, p.kind === 'basketball', p.vx / hLen, p.vz / hLen);

          if (p.kind === 'throwable' || p.kind === 'blaster') {
            this.vfx.emitWaterSplash(p.x, p.y, p.z, p.kind === 'throwable');
            this.audio.playSplash(p.kind === 'throwable');
            npc.speed *= 0.7; // brief chilled/wet slowdown
            this.eventBus.emit('combat', {
              type: 'splash',
              x: p.x,
              z: p.z,
              attackerId: 'player',
              targetId: npc.id,
            });
          } else {
            this.vfx.emitHitSparks(p.x, p.y, p.z, false);
            this.audio.playBasketballBounce();
          }

          if (p.kind !== 'basketball') {
            p.active = false;
            this.projMesh.setMatrixAt(i, this.zeroMat);
          } else {
            p.vx *= -0.45;
            p.vz *= -0.45;
            p.vy = 3.2;
          }
          hitNpc = true;
          break;
        }
      }
      if (hitNpc && !p.active) continue;

      // Ground & Water impact
      const groundY = this.collision.getGroundElevation(p.x, p.z);
      const water = this.collision.queryWater(p.x, p.z);
      const hitY = water.inWater ? water.waterSurfaceY : groundY;

      if (p.y <= hitY + 0.16) {
        if (water.inWater) {
          this.vfx.emitWaterSplash(p.x, water.waterSurfaceY, p.z, p.kind !== 'blaster');
          this.audio.playSplash(false);
          p.active = false;
          this.projMesh.setMatrixAt(i, this.zeroMat);
          continue;
        }
        if (p.kind === 'basketball' && p.bounces < 4) {
          p.y = hitY + 0.16;
          p.vy = Math.abs(p.vy) * 0.66;
          p.vx *= 0.84;
          p.vz *= 0.84;
          p.bounces++;
          this.audio.playBasketballBounce();
        } else {
          if (p.kind === 'throwable' || p.kind === 'blaster') {
            this.vfx.emitWaterSplash(p.x, hitY + 0.05, p.z, p.kind === 'throwable');
            this.audio.playSplash(false);
          }
          p.active = false;
          this.projMesh.setMatrixAt(i, this.zeroMat);
          continue;
        }
      }

      const scale = p.kind === 'basketball' ? 1.05 : p.kind === 'throwable' ? 0.72 : 0.45;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.age * 9, p.age * 7, 0);
      this.dummy.scale.set(scale, scale, p.kind === 'blaster' ? scale * 2.4 : scale);
      this.dummy.updateMatrix();
      this.projMesh.setMatrixAt(i, this.dummy.matrix);
      this.projMesh.setColorAt(i, p.color);
    }

    this.projMesh.visible = activeCount > 0;
    if (dirty) {
      this.projMesh.instanceMatrix.needsUpdate = true;
      if (this.projMesh.instanceColor) this.projMesh.instanceColor.needsUpdate = true;
    }
  }
}
