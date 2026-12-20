import * as THREE from 'three';
import type { CampusAudioEngine } from '../audio/CampusAudioEngine';
import type { FaceLibrary } from '../character/FaceLibrary';
import type { WendingtangInteriorInfo } from '../buildings/HeroWendingtangBuilder';
import type { CollisionSystem } from '../controls/CollisionSystem';
import type { EventBus } from '../core/EventBus';
import type { SpatialEntity, SpatialHashGrid } from '../core/SpatialHashGrid';
import {
  CAMPUS_ROADS,
  WEST_STADIUM_PITCH,
  YIHAI_LAKE,
  type AtmospherePresetId,
  type Vec2,
} from '../data/campusData';
import type { QualityTier } from '../scene/AtmosphereManager';
import { NpcInstancedRenderer } from './NpcInstancedRenderer';
import { CROWD_ARCHETYPES, NAMED_NPC_PROFILES, type CrowdArchetypeSpec } from './NpcProfiles';
import type { NpcEntity, NpcOutfitPalette } from './NpcTypes';

const SKIN_PALETTE = ['#F2CCB2', '#E8BD9D', '#DCA988', '#F0C5A8', '#D49E7A'];
const HAIR_PALETTE = ['#18181B', '#27201C', '#3A2820', '#1E1D22', '#2E231D'];
const ACCENT_PALETTE = ['#F59E0B', '#38BDF8', '#10B981', '#EC4899', '#EF4444', '#A78BFA'];

// O(1) archetype spec lookup map (eliminates per-NPC linear .find() in hot loop!)
const ARCHETYPE_SPEC_MAP: Partial<Record<string, CrowdArchetypeSpec>> = Object.fromEntries(
  CROWD_ARCHETYPES.map((a) => [a.archetype, a])
);

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * GTA-Style Living Campus NPC Population Manager:
 * - 12 Permanent Named Core NPCs + Fixed Object Pool (42 Ultra / 26 Balanced) for 8 Crowd Archetypes
 * - Dynamic Bubble Spawning along real OSM campus road waypoints (18m..95m spawn ring, >105m recycle, zero GC!)
 * - 3-Tier LOD + Time-Sliced AI (7 NPCs/frame) + SpatialHashGrid O(1) perception
 * - Environmental Reactions: head look-at, sprint bump barks, 5s stare reactions, Snapmatic poses,
 *   photobomb reactions, ringing-bell cyclists, fleeing timid crowd, and cheering spectator semicircles!
 */
export class NpcPopulationManager {
  public readonly renderer: NpcInstancedRenderer;
  public readonly npcs: NpcEntity[] = [];
  public readonly namedNpcs: NpcEntity[] = [];
  public readonly crowdPool: NpcEntity[] = [];

  private maxPoolActive = 24;
  private basePoolCap = 24;
  private drsCapScale = 1.0;
  private readonly spawnMinR = 16;
  private readonly spawnMaxR = 72;
  private readonly despawnR = 82;

  private roadPaths: Vec2[][] = [];
  private trackLoop: Vec2[] = [];
  private ginkgoSweepPoints: Vec2[] = [];
  private spatialGrid: SpatialHashGrid;
  private collision: CollisionSystem;
  private eventBus: EventBus;
  private audio: CampusAudioEngine;

  private frameCounter = 0;
  private aiCursor = 0;
  private spawnTimer = 0;
  private activeNpcCount = 0;
  private tier0Count = 0;
  private currentAtmosphere: AtmospherePresetId = 'sunset';

  // Reusable spatial entity wrappers (zero per-frame GC!)
  private spatialHandles: SpatialEntity<NpcEntity>[] = [];
  private neighbors: SpatialEntity[] = [];

  constructor(
    spatialGrid: SpatialHashGrid,
    collision: CollisionSystem,
    eventBus: EventBus,
    audio: CampusAudioEngine,
    faces: FaceLibrary,
    wendingtangInterior?: WendingtangInteriorInfo
  ) {
    this.renderer = new NpcInstancedRenderer(faces);
    this.spatialGrid = spatialGrid;
    this.collision = collision;
    this.eventBus = eventBus;
    this.audio = audio;

    this.buildWaypointNetworks();
    this.initNamedNpcs(wendingtangInterior);
    this.initCrowdPool(42);
    this.subscribeEvents();
  }

  private buildWaypointNetworks(): void {
    // 1. Extract walkable/drivable OSM road polylines inside campus
    for (const r of CAMPUS_ROADS) {
      if (r.points.length >= 2) {
        const valid = r.points.filter((p) => p[0] > -425 && p[0] < 595 && p[1] > -400 && p[1] < 520);
        if (valid.length >= 2) {
          this.roadPaths.push(valid);
        }
      }
    }

    // Add dedicated ceremonial Red Willow Plaza promenade path (West Gate -> Wendingtang)
    this.roadPaths.push([
      [-352, -195],
      [-310, -178],
      [-260, -158],
      [-210, -138],
      [-165, -120],
      [-136, -108],
    ]);

    // Add Yihai Lakeside scenic loop for couples & photographers
    if (YIHAI_LAKE.outer.length >= 6) {
      const [lcx, lcz] = YIHAI_LAKE.center;
      const lakeLoop: Vec2[] = [];
      for (let i = 0; i < YIHAI_LAKE.outer.length; i += 2) {
        const p = YIHAI_LAKE.outer[i];
        const ox = p[0] - lcx;
        const oz = p[1] - lcz;
        const len = Math.hypot(ox, oz) || 1;
        lakeLoop.push([p[0] + (ox / len) * 7.5, p[1] + (oz / len) * 7.5]);
      }
      this.roadPaths.push(lakeLoop);
    }

    // 2. West Stadium 400m oval track loop for joggers
    const tc = WEST_STADIUM_PITCH ? WEST_STADIUM_PITCH.center : ([-182.5, 343.2] as Vec2);
    const trackSteps = 20;
    for (let i = 0; i < trackSteps; i++) {
      const a = (i / trackSteps) * Math.PI * 2;
      const lx = Math.cos(a) * 40;
      const lz = Math.sin(a) * 76;
      const cosR = Math.cos(-0.36);
      const sinR = Math.sin(-0.36);
      this.trackLoop.push([tc[0] + lx * cosR - lz * sinR, tc[1] + lx * sinR + lz * cosR]);
    }

    // 3. Ginkgo Grove sweeper anchor points
    this.ginkgoSweepPoints = [
      [-18, -245],
      [15, -238],
      [42, -255],
      [-5, -270],
      [-248, -154],
      [-192, -132],
    ];
  }

  private initNamedNpcs(interior?: WendingtangInteriorInfo): void {
    NAMED_NPC_PROFILES.forEach((profile, idx) => {
      let hx = profile.homePos[0];
      let hz = profile.homePos[1];
      let hy = profile.homeY ?? 0;

      // Snap Librarian Li directly behind the real Wendingtang 1F Atrium Service Desk!
      if (profile.id === 'npc_lili' && interior) {
        hx = interior.librarianPos[0];
        hz = interior.librarianPos[1];
        hy = 1.65;
      }

      const npc: NpcEntity = {
        id: profile.id,
        poolIndex: idx,
        active: true,
        isNamed: true,
        profile,
        archetype: 'named',
        name: profile.name,
        speakerColor: profile.speakerColor,
        prop: profile.prop,
        outfit: profile.outfit,
        x: hx,
        y: hy,
        z: hz,
        vx: 0,
        vz: 0,
        heading: profile.homeHeading,
        headLookYaw: 0,
        speed: 0,
        animPhase: Math.random() * 6,
        lodTier: 1,
        distToPlayer: 999,
        state: profile.defaultBehavior,
        baseState: profile.defaultBehavior,
        waypointPath: [],
        waypointIndex: 0,
        waypointDir: 1,
        stateTimer: 0,
        stareTimer: 0,
        barkCooldown: 0,
        hp: 100,
        maxHp: 100,
        isHostile: false,
        attackWindup: 0,
        attackCooldown: 0,
        blocking: false,
        hitFlashTimer: 0,
      };
      this.namedNpcs.push(npc);
      this.npcs.push(npc);
      const handle: SpatialEntity<NpcEntity> = {
        id: npc.id,
        kind: 'npc',
        x: npc.x,
        z: npc.z,
        radius: 0.65,
        ref: npc,
      };
      this.spatialHandles.push(handle);
      this.spatialGrid.upsert(handle);
    });
  }

  private initCrowdPool(maxSlots: number): void {
    const baseIdx = this.npcs.length;
    for (let i = 0; i < maxSlots; i++) {
      const npc: NpcEntity = {
        id: `crowd_${i}`,
        poolIndex: baseIdx + i,
        active: false,
        isNamed: false,
        archetype: 'early_runner',
        name: '校园路人',
        speakerColor: '#E2E8F0',
        prop: 'none',
        outfit: { skin: '#E8BD9D', hair: '#1E1E22', top: '#3B82F6', bottom: '#1F2937', accent: '#F59E0B', heightScale: 1.0 },
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vz: 0,
        heading: 0,
        headLookYaw: 0,
        speed: 2,
        animPhase: Math.random() * 10,
        lodTier: 2,
        distToPlayer: 999,
        state: 'walk',
        baseState: 'walk',
        waypointPath: [],
        waypointIndex: 0,
        waypointDir: 1,
        stateTimer: 0,
        stareTimer: 0,
        barkCooldown: 0,
        hp: 80,
        maxHp: 80,
        isHostile: false,
        attackWindup: 0,
        attackCooldown: 0,
        blocking: false,
        hitFlashTimer: 0,
      };
      this.crowdPool.push(npc);
      this.npcs.push(npc);
      this.spatialHandles.push({
        id: npc.id,
        kind: 'npc',
        x: 0,
        z: 0,
        radius: 0.6,
        ref: npc,
      });
    }
  }

  private subscribeEvents(): void {
    this.eventBus.on('subtitle', ev => {
      for (const npc of this.npcs) {
        if (npc.active && npc.name === ev.speaker && npc.distToPlayer < 30) npc.speechTimer = ev.duration ?? 3;
      }
    });
    this.eventBus.on('crime', ev => {
      if (ev.type!=='hijack') return;
      const nearby=this.spatialGrid.queryRadius(ev.x,ev.z,15,'npc');
      for (const item of nearby) {
        const n=item.ref as NpcEntity;
        if (!n.active || n.ride || n.scripted || n.isHostile || n.state==='knocked_down' ||
          Math.hypot(n.x-ev.x,n.z-ev.z)>15) continue;
        const spec=ARCHETYPE_SPEC_MAP[n.archetype];
        const guard=n.profile?.isSecurity || spec?.isSecurity;
        n.state=guard?'pursue':spec?.timid?'flee':'spectate';
        n.stateTimer=guard?12:3.5;
        n.speechTimer=1.7;
        n.barkCooldown=4;
      }
    });
    // React to combat / provocation / splash broadcasts within 16m (GTA spectator & flee ecology!)
    this.eventBus.on('combat', (ev) => {
      const nearby = this.spatialGrid.queryRadius(ev.x, ev.z, 18, 'npc');
      for (const se of nearby) {
        const npc = se.ref as NpcEntity;
        if (!npc.active || npc.ride || npc.scripted || npc.id === ev.targetId || npc.isHostile || npc.state === 'knocked_down') continue;
        const spec = ARCHETYPE_SPEC_MAP[npc.archetype];

        if (npc.profile?.isSecurity || spec?.isSecurity) {
          npc.state = 'pursue';
          npc.stateTimer = 10;
          continue;
        }
        if (ev.type === 'provoke' && (npc.profile?.aggressiveOnProvoke || spec?.aggressive)) {
          npc.isHostile = true;
          npc.state = 'combat';
          npc.stateTimer = 18;
          if (npc.barkCooldown <= 0) {
            npc.barkCooldown = 4;
            this.eventBus.emit('subtitle', {
              speaker: npc.name,
              text: npc.profile ? pick(npc.profile.provokeReplies) : '好家伙敢挑衅我？来过两招！',
              speakerColor: npc.speakerColor,
              duration: 3.2,
            });
          }
          continue;
        }

        // Timid NPCs flee; curious classmates form a cheering/filming spectator ring!
        if (spec?.timid && Math.random() < 0.55) {
          npc.state = 'flee';
          npc.stateTimer = 7;
          if (npc.barkCooldown <= 0 && Math.random() < 0.35) {
            npc.barkCooldown = 6;
            this.eventBus.emit('subtitle', {
              speaker: npc.name,
              text: '哎呀打起来啦！快喊保安大叔来！',
              speakerColor: '#FDE68A',
              duration: 2.8,
            });
          }
        } else if (!npc.isNamed || npc.profile?.id === 'npc_xiaoyu') {
          npc.state = 'spectate';
          npc.stateTimer = 9;
          npc.heading = Math.atan2(ev.x - npc.x, ev.z - npc.z);
          if (npc.barkCooldown <= 0 && Math.random() < 0.3) {
            npc.barkCooldown = 7;
            this.eventBus.emit('subtitle', {
              speaker: npc.name,
              text: spec ? pick(spec.spectateBarks) : '哇塞！身手真帅，录下来了！',
              speakerColor: '#FDE68A',
              duration: 2.8,
            });
          }
        }
      }
    });
  }

  public setQuality(tier: QualityTier): void {
    // Ultra: 38 crowd pool | Balanced (default): 24 | Fast: 14
    this.basePoolCap = tier === 'ultra' ? 38 : tier === 'balanced' ? 24 : 14;
    this.applyPoolCap();
  }

  public setDrsCrowdScale(scale: number): void {
    this.drsCapScale = Math.max(0.5, Math.min(1.0, scale));
    this.applyPoolCap();
  }

  private applyPoolCap(): void {
    this.maxPoolActive = Math.max(10, Math.round(this.basePoolCap * this.drsCapScale));
    let activePool = 0;
    for (const c of this.crowdPool) {
      if (!c.active) continue;
      activePool++;
      if (activePool > this.maxPoolActive && !c.ride && !c.scripted && !c.stolenRide) {
        this.despawnCrowdNpc(c);
      }
    }
  }

  public setAtmosphere(preset: AtmospherePresetId): void {
    this.currentAtmosphere = preset;
  }

  public getAtmosphere(): AtmospherePresetId {
    return this.currentAtmosphere;
  }

  public getNpcById(id: string): NpcEntity | undefined {
    return this.npcs.find((n) => n.id === id);
  }

  public addDriver(id: string, name: string, temperament: NonNullable<NpcEntity['temperament']>) {
    const guard = temperament==='security';
    const spec = ARCHETYPE_SPEC_MAP[guard?'security':temperament==='angry'?'athlete':'couple']!;
    const outfit = this.randomOutfit(spec);
    outfit.heightScale = 1;
    const n: NpcEntity = { ...this.crowdPool[0], id, name, temperament, outfit, poolIndex:this.npcs.length,
      active:true, state:'idle', baseState:'idle', speed:2, archetype:spec.archetype, prop:'none', waypointPath:[],
      speakerColor:guard?'#60a5fa':'#f5cb87' };
    this.npcs.push(n);
    this.spatialHandles.push({ id, kind:'npc', x:0, z:0, radius:0.54, ref:n });
    this.renderer.characters.addDriver(n);
    return n;
  }

  public getActiveStats(): { activeNpcs: number; tier0Npcs: number } {
    return { activeNpcs: this.activeNpcCount, tier0Npcs: this.tier0Count };
  }

  public summonFollower(npcId: string, nearX: number, nearZ: number): void {
    const npc = this.getNpcById(npcId);
    if (!npc) return;
    npc.active = true;
    npc.isHostile = false;
    npc.state = 'follow';
    npc.stateTimer = 90;
    if (Math.hypot(npc.x - nearX, npc.z - nearZ) > 35) {
      npc.x = nearX + 3.2;
      npc.z = nearZ + 2.4;
      npc.y = this.collision.getGroundElevation(npc.x, npc.z);
    }
  }

  public triggerPoseForCamera(camX: number, camZ: number, lookDirX: number, lookDirZ: number): void {
    const nearby = this.spatialGrid.queryRadius(camX, camZ, 18, 'npc');
    for (const se of nearby) {
      const npc = se.ref as NpcEntity;
      if (!npc.active || npc.ride || npc.scripted || npc.stolenRide || npc.isHostile || npc.state === 'knocked_down') continue;
      const dx = npc.x - camX;
      const dz = npc.z - camZ;
      const len = Math.hypot(dx, dz) || 1;
      const dot = (dx / len) * lookDirX + (dz / len) * lookDirZ;
      if (dot > 0.72) {
        npc.state = 'pose';
        npc.stateTimer = 4.5;
        npc.heading = Math.atan2(camX - npc.x, camZ - npc.z);
        if (npc.barkCooldown <= 0) {
          npc.barkCooldown = 8;
          this.eventBus.emit('subtitle', {
            speaker: npc.name,
            text: '耶！同学把我拍帅气/好看点儿哦！',
            speakerColor: npc.speakerColor,
            duration: 2.6,
          });
        }
      }
    }
  }

  public triggerPlayerEmoteReaction(emote: string, px: number, pz: number): void {
    if (emote === 'dance' || emote === 'cheer') {
      const xiaoyu = this.getNpcById('npc_xiaoyu');
      if (xiaoyu && Math.hypot(xiaoyu.x - px, xiaoyu.z - pz) < 16) {
        xiaoyu.state = 'dance';
        xiaoyu.stateTimer = 7.5;
        this.eventBus.emit('subtitle', {
          speaker: xiaoyu.name,
          text: '哇太带感啦！节奏跟上，我陪你一起跳！',
          speakerColor: xiaoyu.speakerColor,
          duration: 3.4,
        });
      }
    } else if (emote === 'provoke') {
      this.eventBus.emit('combat', {
        type: 'provoke',
        x: px,
        z: pz,
        attackerId: 'player',
      });
    }
  }

  public scatterAheadOfHorn(vx: number, vz: number, dirX: number, dirZ: number): void {
    const near = this.spatialGrid.queryRadius(vx + dirX * 9, vz + dirZ * 9, 10, 'npc');
    for (const se of near) {
      const npc = se.ref as NpcEntity;
      if (!npc.active || npc.ride || npc.scripted || npc.stolenRide || npc.isHostile || npc.state==='retake' ||
          npc.state==='knocked_down') continue;
      // Side-step away from approaching vehicle
      const side = (npc.x - vx) * -dirZ + (npc.z - vz) * dirX >= 0 ? 1 : -1;
      npc.x += -dirZ * side * 1.4;
      npc.z += dirX * side * 1.4;
      npc.state = 'flee';
      npc.stateTimer = 2.6;
      if (npc.barkCooldown <= 0) {
        npc.barkCooldown = 5;
        this.eventBus.emit('subtitle', {
          speaker: npc.name,
          text: '哇让开让开！车技慢点儿开呀！',
          speakerColor: '#FDE68A',
          duration: 2.2,
        });
      }
    }
  }

  /**
   * Immediately populates a rich GTA-style crowd ring around a target position
   * (used on initial spawn and `?debugView=gta_crowd` / `combat_wheel` instant demos!).
   */
  public populateBubbleImmediate(centerX: number, centerZ: number, includeCyclists = true): void {
    // Recycle far-away crowd slots first
    for (const c of this.crowdPool) {
      if (c.active && !c.isArenaOpponent && Math.hypot(c.x - centerX, c.z - centerZ) > this.despawnR) {
        this.despawnCrowdNpc(c);
      }
    }

    let attempts = 0;
    while (this.countActiveCrowd() < this.maxPoolActive && attempts < 140) {
      attempts++;
      this.trySpawnOneCrowdNpc(centerX, centerZ, attempts < 12 ? 9 : this.spawnMinR, attempts < 12 ? 42 : this.spawnMaxR, includeCyclists && attempts % 4 === 0);
    }
  }

  /**
   * Spawns a ring of cheering/filming spectators + sparring partner at the West Track Arena for showcase/arena battles.
   */
  public arrangeArenaSpectators(centerX: number, centerZ: number): void {
    let placed = 0;
    for (const c of this.crowdPool) {
      if (placed >= 8) break;
      if (c.ride || c.scripted || c.stolenRide || c.isHostile) continue;
      const ang = (placed / 8) * Math.PI * 1.25 - Math.PI * 0.62;
      const r = 8.5 + (placed % 2) * 1.8;
      const sx = centerX + Math.cos(ang) * r;
      const sz = centerZ + Math.sin(ang) * r;
      c.active = true;
      c.archetype = placed % 2 === 0 ? 'photographer' : 'jogger';
      c.name = placed % 2 === 0 ? '围观录像同学' : '吃瓜起哄同学';
      c.prop = placed % 2 === 0 ? 'phone' : 'none';
      c.x = sx;
      c.z = sz;
      c.y = this.collision.getGroundElevation(sx, sz);
      c.heading = Math.atan2(centerX - sx, centerZ - sz);
      c.state = 'spectate';
      c.baseState = 'spectate';
      c.stateTimer = 30;
      c.isHostile = false;
      c.outfit = this.randomOutfit(CROWD_ARCHETYPES[placed % CROWD_ARCHETYPES.length]);
      this.syncSpatialHandle(c);
      placed++;
    }
  }

  private countActiveCrowd(): number {
    let n = 0;
    for (let i = 0; i < this.crowdPool.length; i++) {
      if (this.crowdPool[i].active) n++;
    }
    return n;
  }

  private pickWeightedArchetype(forceCyclist = false): CrowdArchetypeSpec {
    if (forceCyclist) {
      return CROWD_ARCHETYPES.find((a) => a.archetype === 'cyclist')!;
    }
    let total = 0;
    for (const a of CROWD_ARCHETYPES) total += a.weight;
    let r = Math.random() * total;
    for (const a of CROWD_ARCHETYPES) {
      r -= a.weight;
      if (r <= 0) return a;
    }
    return CROWD_ARCHETYPES[0];
  }

  private randomOutfit(spec: CrowdArchetypeSpec): NpcOutfitPalette {
    return {
      skin: pick(SKIN_PALETTE),
      hair: pick(HAIR_PALETTE),
      top: pick(spec.tops),
      bottom: pick(spec.bottoms),
      accent: pick(ACCENT_PALETTE),
      heightScale: 0.93 + Math.random() * 0.14,
    };
  }

  private trySpawnOneCrowdNpc(
    px: number,
    pz: number,
    minR: number,
    maxR: number,
    forceCyclist = false
  ): boolean {
    const slot = this.crowdPool.find((c) => !c.active);
    if (!slot) return false;

    const spec = this.pickWeightedArchetype(forceCyclist);
    let path: Vec2[] = [];
    let spawnPt: Vec2 | null = null;
    let wpIdx = 0;

    if (spec.archetype === 'jogger' && Math.hypot(px - -182, pz - 343) < 130) {
      path = this.trackLoop;
      wpIdx = Math.floor(Math.random() * path.length);
      spawnPt = path[wpIdx];
    } else if (spec.archetype === 'sweeper') {
      const cand = this.ginkgoSweepPoints.find((pt) => {
        const d = Math.hypot(pt[0] - px, pt[1] - pz);
        return d >= minR && d <= maxR;
      });
      if (cand) {
        spawnPt = [cand[0] + (Math.random() - 0.5) * 6, cand[1] + (Math.random() - 0.5) * 6];
        path = [spawnPt];
      }
    }

    if (!spawnPt) {
      // Sample a road waypoint inside the [minR, maxR] bubble ring around player with lane spread & zero stacking!
      const laneOffset = ((slot.poolIndex % 5) - 2) * 1.45;
      for (let t = 0; t < 20; t++) {
        const rp = pick(this.roadPaths);
        const idx = Math.floor(Math.random() * rp.length);
        const pt = rp[idx];
        const nextPt = rp[Math.min(rp.length - 1, idx + 1)] || rp[Math.max(0, idx - 1)];
        const segDx = nextPt[0] - pt[0];
        const segDz = nextPt[1] - pt[1];
        const segLen = Math.hypot(segDx, segDz) || 1;
        // Spread pedestrians/cyclists cleanly across avenue lanes instead of single-file merging!
        const perpX = -segDz / segLen;
        const perpZ = segDx / segLen;
        const candX = pt[0] + perpX * laneOffset + (Math.random() - 0.5) * 1.2;
        const candZ = pt[1] + perpZ * laneOffset + (Math.random() - 0.5) * 1.2;
        const d = Math.hypot(candX - px, candZ - pz);
        if (
          d >= Math.max(4.5, minR) &&
          d <= maxR &&
          !this.collision.isBlocked(candX, candZ, 0.75, 0, true) &&
          this.spatialGrid.queryRadius(candX, candZ, 2.5, 'npc').length === 0
        ) {
          path = rp;
          wpIdx = idx;
          spawnPt = [candX, candZ];
          break;
        }
      }
    }

    if (!spawnPt) return false;

    slot.active = true;
    slot.archetype = spec.archetype;
    slot.name = spec.label;
    slot.speakerColor = spec.isSecurity ? '#60A5FA' : spec.aggressive ? '#FB7185' : '#E2E8F0';
    slot.prop = spec.prop;
    slot.outfit = this.randomOutfit(spec);
    slot.x = spawnPt[0];
    slot.z = spawnPt[1];
    slot.y = this.collision.getGroundElevation(slot.x, slot.z);
    slot.speed = spec.speed * (0.9 + Math.random() * 0.2);
    slot.waypointPath = path;
    slot.waypointIndex = wpIdx;
    slot.waypointDir = Math.random() > 0.5 ? 1 : -1;
    slot.hp = spec.aggressive || spec.isSecurity ? 100 : 75;
    slot.maxHp = slot.hp;
    slot.isHostile = false;
    slot.attackWindup = 0;
    slot.attackCooldown = 0;
    slot.blocking = false;
    slot.hitFlashTimer = 0;
    slot.reaction = 'none';
    slot.stateTimer = slot.reactionTime = slot.speechTimer = slot.followThrough = 0;
    slot.pushX = slot.pushZ = slot.vx = slot.vz = slot.liftSpeed = 0;
    slot.stareTimer = 0;
    slot.barkCooldown = 1;

    if (spec.archetype === 'cyclist') slot.baseState = 'bike';
    else if (spec.archetype === 'early_runner') slot.baseState = 'run';
    else if (spec.archetype === 'jogger') slot.baseState = 'jog';
    else if (spec.archetype === 'sweeper') slot.baseState = 'sweep';
    else if (spec.archetype === 'photographer') slot.baseState = 'photo';
    else slot.baseState = 'walk';
    slot.state = slot.baseState;

    this.syncSpatialHandle(slot);
    return true;
  }

  private despawnCrowdNpc(npc: NpcEntity): void {
    if (npc.ride || npc.scripted) return;
    npc.stolenRide=null;
    npc.active = false;
    npc.isHostile = false;
    this.spatialGrid.remove(npc.id);
  }

  private syncSpatialHandle(npc: NpcEntity): void {
    const h = this.spatialHandles[npc.poolIndex];
    h.x = npc.x;
    h.z = npc.z;
    this.spatialGrid.upsert(h);
  }

  /**
   * Per-frame high-performance update with 3-Tier LOD, Time-Sliced AI (7 NPCs/frame) & Bubble Recycling.
   */
  public update(
    simDt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerHeading: number,
    playerSpeed: number,
    shadowRange: number,
    wantedStars: number,
    frustum?: THREE.Frustum,
    isIndoor = false
  ): void {
    this.frameCounter++;

    // 1. Dynamic Bubble Maintenance (paused while inside Wendingtang to keep 100% budget for interior!)
    this.spawnTimer -= simDt;
    if (this.spawnTimer <= 0 && !isIndoor) {
      this.spawnTimer = 0.4;
      let activeCrowd = 0;
      for (let i = 0; i < this.crowdPool.length; i++) {
        const c = this.crowdPool[i];
        if (!c.active) continue;
        const d = Math.hypot(c.x - playerPos.x, c.z - playerPos.z);
        if (d > this.despawnR && !c.isArenaOpponent && c.state !== 'follow') {
          this.despawnCrowdNpc(c);
        } else {
          activeCrowd++;
        }
      }
      if (activeCrowd < this.maxPoolActive) {
        this.trySpawnOneCrowdNpc(playerPos.x, playerPos.z, this.spawnMinR, this.spawnMaxR);
      }
    }

    // 2. Time-Sliced AI Perception & Reaction Slice (7 NPCs per frame!)
    const totalNpcs = this.npcs.length;
    const sliceSize = 7;
    for (let s = 0; s < sliceSize; s++) {
      const npc = this.npcs[this.aiCursor % totalNpcs];
      this.aiCursor = (this.aiCursor + 1) % totalNpcs;
      if (!npc.active || npc.ride || npc.scripted || npc.state==='retake' || npc.state==='report') continue;
      this.evaluateNpcPerception(npc, playerPos, playerHeading, playerSpeed, wantedStars);
    }

    // 3. Kinematic Motion & LOD-Gated Animation Update
    let activeTotal = 0;
    const playerForwardX = Math.sin(playerHeading);
    const playerForwardZ = Math.cos(playerHeading);

    for (let i = 0; i < totalNpcs; i++) {
      const npc = this.npcs[i];
      if (!npc.active) continue;
      activeTotal++;

      const dxP = playerPos.x - npc.x;
      const dzP = playerPos.z - npc.z;
      const dist = Math.hypot(dxP, dzP);
      npc.distToPlayer = dist;
      npc.lodTier = dist < 25 ? 0 : dist < 60 ? 1 : 2;
      if (npc.ride || npc.scripted) continue;

      if (npc.barkCooldown > 0) npc.barkCooldown -= simDt;
      if (npc.speechTimer && npc.speechTimer > 0) npc.speechTimer -= simDt;
      if (npc.hitFlashTimer > 0) npc.hitFlashTimer -= simDt;
      if (npc.attackCooldown > 0) npc.attackCooldown -= simDt;
      if (npc.followThrough && npc.followThrough>0) npc.followThrough = Math.max(0,npc.followThrough-simDt);

      // Indoor Zone Culling: sleep distant outdoor NPCs (>28m) while inside Wendingtang!
      if (isIndoor && dist > 28 && npc.profile?.id !== 'npc_lili') continue;

      // Hard 65m distance sleep: skip animation & kinematics beyond 65m!
      if (dist > 65 && !npc.isArenaOpponent && npc.state !== 'pursue' && !npc.stolenRide) continue;

      // LOD frame skipping (Tier 1 updates every 2nd frame; Tier 2 every 4th frame)
      if (npc.lodTier === 1 && (this.frameCounter + i) % 2 !== 0) continue;
      if (npc.lodTier === 2 && (this.frameCounter + i) % 4 !== 0) continue;
      const stepDt = npc.lodTier === 0 ? simDt : npc.lodTier === 1 ? simDt * 2 : simDt * 4;

      // Temporary state timer recovery
      if (npc.reactionTime && npc.reactionTime>0) {
        npc.reactionTime = Math.max(0,npc.reactionTime-stepDt);
        const dx = (npc.pushX ?? 0)*stepDt, dz = (npc.pushZ ?? 0)*stepDt;
        if (!this.collision.isBlocked(npc.x+dx,npc.z+dz,0.46,npc.y,true)) {
          npc.x += dx;
          npc.z += dz;
        }
        npc.pushX = (npc.pushX ?? 0)*Math.exp(-6*stepDt);
        npc.pushZ = (npc.pushZ ?? 0)*Math.exp(-6*stepDt);
        const floor = this.collision.getGroundElevation(npc.x,npc.z,npc.y);
        npc.liftSpeed = (npc.liftSpeed ?? 0)-19*stepDt;
        npc.y = Math.max(floor,npc.y+npc.liftSpeed*stepDt);
        if (npc.y <= floor && npc.liftSpeed < 0) npc.liftSpeed = 0;
        if (!npc.reactionTime) npc.reaction = 'none';
      }
      if (npc.stateTimer > 0) {
        npc.stateTimer -= stepDt;
        if (npc.stateTimer <= 0 && npc.state !== 'combat') {
          if (npc.state === 'knocked_down' && npc.hp <= 0) npc.hp = npc.maxHp;
          npc.state = npc.isHostile ? 'combat' : npc.baseState;
          npc.blocking = false;
          if (npc.stolenRide) this.reactToTheft(npc,dist);
        }
      }

      // Natural head look-at when player walks close (<9m) in Tier 0
      if (npc.lodTier === 0 && dist < 9.5 && npc.state !== 'knocked_down') {
        const desiredLook = Math.atan2(dxP, dzP);
        const rel = normalizeAngle(desiredLook - npc.heading);
        const clamped = THREE.MathUtils.clamp(rel, -1.05, 1.05);
        npc.headLookYaw = THREE.MathUtils.lerp(npc.headLookYaw, clamped, Math.min(1, stepDt * 7));
      } else {
        npc.headLookYaw = THREE.MathUtils.lerp(npc.headLookYaw, 0, Math.min(1, stepDt * 5));
      }

      // Move according to state
      const prevX = npc.x, prevZ = npc.z;
      this.stepNpcKinematics(npc, stepDt, playerPos, dist, dxP, dzP);
      npc.vx = stepDt>0 ? (npc.x-prevX)/stepDt : 0;
      npc.vz = stepDt>0 ? (npc.z-prevZ)/stepDt : 0;

      // Update SpatialHashGrid position
      this.syncSpatialHandle(npc);

      // Check close player bump collision (Tier 0 only!)
      if (npc.lodTier === 0 && dist < 1.12 && playerSpeed > 5.8 && npc.state !== 'knocked_down' && npc.state !== 'hit_stagger') {
        this.handlePlayerBumpNpc(npc, playerForwardX, playerForwardZ);
      }
    }

    this.activeNpcCount = activeTotal;
    const renderStats = this.renderer.sync(this.npcs, elapsed, shadowRange, frustum, isIndoor ? 28 : 65, simDt);
    this.tier0Count = renderStats.tier0Count;
  }

  private reactToTheft(n:NpcEntity,dist:number) {
    const v=n.stolenRide!;
    n.stolenRide=null;
    const angry=n.temperament==='angry', guard=n.temperament==='security';
    if (dist<36) {
      this.eventBus.emit('subtitle',{
        speaker:n.name,speakerColor:n.speakerColor,duration:2.8,
        text:guard?'巡逻车也敢开走？马上停车！':angry?'给我下来！车还没熄火就敢抢？':
          v.type==='scooter'?'喂！那是我刚扫的电驴！':v.type==='bike'?'我的单车！保安，快看这边！':'光天化日抢车啊！保安！'
      });
    }
    n.state=guard?'pursue':angry?'retake':'report';
    n.stateTimer=guard?12:5.2;
    if (angry) v.claimant=n;
  }

  private evaluateNpcPerception(
    npc: NpcEntity,
    playerPos: THREE.Vector3,
    playerHeading: number,
    playerSpeed: number,
    wantedStars: number
  ): void {
    if (npc.state === 'knocked_down' || npc.state === 'hit_stagger') return;
    const dx = playerPos.x - npc.x;
    const dz = playerPos.z - npc.z;
    const dist = Math.hypot(dx, dz);
    const spec = ARCHETYPE_SPEC_MAP[npc.archetype];

    // 1. Security reacts to active Campus Wanted Stars!
    if ((npc.profile?.isSecurity || spec?.isSecurity) && wantedStars > 0 && dist < 70) {
      npc.state = 'pursue';
      npc.stateTimer = 8;
    } else if ((npc.profile?.isSecurity || spec?.isSecurity) && wantedStars === 0 && npc.state === 'pursue') {
      npc.state = npc.baseState;
    }

    // 2. Cyclist rings bell & slows down when approaching player ahead!
    if (npc.state === 'bike' && dist < 8.5 && npc.barkCooldown <= 0) {
      npc.barkCooldown = 4.5;
      this.audio.playBikeBell();
      this.eventBus.emit('subtitle', {
        speaker: npc.name,
        text: '叮铃铃——前面同学借过一下！',
        speakerColor: '#38BDF8',
        duration: 2.2,
      });
    }

    // 3. Staring > 5 seconds triggers GTA awkward/sassy reaction!
    if (dist < 5.5 && playerSpeed < 1.2 && !npc.isHostile) {
      const toNpcX = (npc.x - playerPos.x) / (dist || 1);
      const toNpcZ = (npc.z - playerPos.z) / (dist || 1);
      const pFwdX = Math.sin(playerHeading);
      const pFwdZ = Math.cos(playerHeading);
      if (toNpcX * pFwdX + toNpcZ * pFwdZ > 0.85) {
        npc.stareTimer += 0.12 * (this.npcs.length / 7);
        if (npc.stareTimer > 5.0 && npc.barkCooldown <= 0) {
          npc.stareTimer = 0;
          npc.barkCooldown = 9;
          this.eventBus.emit('subtitle', {
            speaker: npc.name,
            text: spec ? pick(spec.stareBarks) : '同学，你一直盯着我看干啥呀？有事按 E 聊两句嘛！',
            speakerColor: npc.speakerColor,
            duration: 3.0,
          });
        }
      } else {
        npc.stareTimer = Math.max(0, npc.stareTimer - 0.3);
      }
    } else {
      npc.stareTimer = 0;
    }

    // 4. Photobombing a photographer NPC!
    if (npc.archetype === 'photographer' && npc.state === 'photo' && dist < 3.6 && npc.barkCooldown <= 0) {
      npc.barkCooldown = 7;
      this.eventBus.emit('subtitle', {
        speaker: npc.name,
        text: '哎呀兄弟你正好挡我镜头啦！刚调好问鼎堂黄金角度！',
        speakerColor: '#F472B6',
        duration: 2.8,
      });
    }
  }

  private handlePlayerBumpNpc(npc: NpcEntity, pushX: number, pushZ: number): void {
    npc.state = 'hit_stagger';
    npc.stateTimer = 0.85;
    npc.hitFlashTimer = 0.18;
    const candX = npc.x + pushX * 0.75;
    const candZ = npc.z + pushZ * 0.75;
    if (!this.collision.isBlocked(candX, candZ, 0.65, npc.y, true)) {
      npc.x = candX;
      npc.z = candZ;
    }
    this.audio.playHitImpact(false);

    const spec = CROWD_ARCHETYPES.find((a) => a.archetype === npc.archetype);
    if (npc.barkCooldown <= 0) {
      npc.barkCooldown = 4.5;
      this.eventBus.emit('subtitle', {
        speaker: npc.name,
        text: spec ? pick(spec.bumpBarks) : '哎呀同学跑慢点儿，撞着啦！',
        speakerColor: npc.speakerColor,
        duration: 2.6,
      });
    }

    // Hot-blooded athletes fight back when bumped!
    if (spec?.aggressive || npc.profile?.aggressiveOnProvoke) {
      npc.isHostile = true;
      npc.state = 'combat';
      npc.stateTimer = 18;
    }

    this.eventBus.emit('crime', {
      type: 'bump',
      x: npc.x,
      z: npc.z,
      severity: 1,
    });
  }

  private stepNpcKinematics(
    npc: NpcEntity,
    dt: number,
    playerPos: THREE.Vector3,
    distToPlayer: number,
    dxP: number,
    dzP: number
  ): void {
    if (npc.state === 'knocked_down' || npc.state === 'hit_stagger' || npc.state === 'lecture') {
      return;
    }

    if (npc.state === 'idle' || npc.state === 'guitar' || npc.state === 'sweep' || npc.state === 'photo' || npc.state === 'pose' || npc.state === 'dance') {
      npc.animPhase += dt * 3;
      return;
    }

    if (npc.state === 'spectate') {
      npc.heading = Math.atan2(dxP, dzP);
      npc.animPhase += dt * 4;
      return;
    }

    let moveX = 0;
    let moveZ = 0;
    let moveSpeed = npc.speed;

    if (npc.state === 'follow') {
      if (distToPlayer > 3.2) {
        moveX = dxP / (distToPlayer || 1);
        moveZ = dzP / (distToPlayer || 1);
        moveSpeed = distToPlayer > 7 ? 5.2 : 2.6;
      } else {
        npc.heading = Math.atan2(dxP, dzP);
        return;
      }
    } else if (npc.state==='report') {
      npc.heading=Math.atan2(dxP,dzP);
      moveX=-dxP/(distToPlayer||1);
      moveZ=-dzP/(distToPlayer||1);
      moveSpeed=npc.stateTimer>3.6?1.5:0;
    } else if (npc.state==='retake') {
      moveX=dxP/(distToPlayer||1);
      moveZ=dzP/(distToPlayer||1);
      moveSpeed=5.6;
    } else if (npc.state === 'flee') {
      moveX = -dxP / (distToPlayer || 1);
      moveZ = -dzP / (distToPlayer || 1);
      moveSpeed = 4.8;
    } else if (npc.state === 'pursue') {
      moveX = dxP / (distToPlayer || 1);
      moveZ = dzP / (distToPlayer || 1);
      moveSpeed = 5.4;
    } else if (npc.state === 'combat') {
      // Combat AI handled cleanly here + strike timing resolved by CombatSystem!
      npc.heading = Math.atan2(dxP, dzP);
      if (distToPlayer > 1.35) {
        moveX = dxP / (distToPlayer || 1);
        moveZ = dzP / (distToPlayer || 1);
        moveSpeed = 3.8;
      } else if (distToPlayer < 0.98) {
        moveX = -dxP / (distToPlayer || 1);
        moveZ = -dzP / (distToPlayer || 1);
        moveSpeed = 1.6;
      } else {
        // Tactical strafe circling around player
        const strafeDir = (npc.poolIndex % 2 === 0 ? 1 : -1) * Math.sin(npc.animPhase * 0.4);
        moveX = (-dzP / (distToPlayer || 1)) * strafeDir;
        moveZ = (dxP / (distToPlayer || 1)) * strafeDir;
        moveSpeed = 1.4;
      }
    } else if (npc.waypointPath.length >= 2) {
      // Road / Track waypoint patrol with personal lateral lane offset (zero single-file conga stacking!)
      const wp = npc.waypointPath[npc.waypointIndex];
      const nextWp = npc.waypointPath[Math.min(npc.waypointPath.length - 1, npc.waypointIndex + 1)] || wp;
      const sdx = nextWp[0] - wp[0];
      const sdz = nextWp[1] - wp[1];
      const sLen = Math.hypot(sdx, sdz) || 1;
      const laneOff = npc.archetype === 'jogger' ? 0 : ((npc.poolIndex % 5) - 2) * 1.45;
      const targetX = wp[0] + (-sdz / sLen) * laneOff;
      const targetZ = wp[1] + (sdx / sLen) * laneOff;
      const wdx = targetX - npc.x;
      const wdz = targetZ - npc.z;
      const wDist = Math.hypot(wdx, wdz);
      if (wDist < 2.6) {
        if (npc.archetype === 'jogger') {
          npc.waypointIndex = (npc.waypointIndex + 1) % npc.waypointPath.length;
        } else {
          const nextIdx = npc.waypointIndex + npc.waypointDir;
          if (nextIdx >= npc.waypointPath.length || nextIdx < 0) {
            npc.waypointDir = (npc.waypointDir * -1) as 1 | -1;
          }
          npc.waypointIndex = Math.max(0, Math.min(npc.waypointPath.length - 1, npc.waypointIndex + npc.waypointDir));
        }
      } else {
        moveX = wdx / wDist;
        moveZ = wdz / wDist;
      }
      // Cyclist gently slows when passing very close to player
      if (npc.state === 'bike' && distToPlayer < 5.5) {
        moveSpeed *= 0.45;
      }
    }

    // Fast O(1) Boids NPC-to-NPC & NPC-to-Player Separation Steering (eliminates overlapping/stacked NPCs!)
    if (npc.lodTier <= 1) {
      const neighbors = this.spatialGrid.queryRadius(npc.x, npc.z, 1.55, 'npc', this.neighbors);
      let sepX = 0;
      let sepZ = 0;
      for (let k = 0; k < neighbors.length; k++) {
        const other = neighbors[k].ref as NpcEntity;
        if (other === npc || !other.active) continue;
        const ox = npc.x - other.x;
        const oz = npc.z - other.z;
        const od = Math.hypot(ox, oz);
        if (od < 1.35) {
          const strength = (1.35 - od) * 1.85;
          if (od > 0.01) {
            sepX += (ox / od) * strength;
            sepZ += (oz / od) * strength;
          } else {
            sepX += Math.cos(npc.poolIndex * 2.1) * 1.4;
            sepZ += Math.sin(npc.poolIndex * 2.1) * 1.4;
          }
        }
      }
      // Also gently steer around the standing player so crowds never clip through the avatar
      if (distToPlayer < 1.3 && distToPlayer > 0.01 && npc.state !== 'combat' && npc.state!=='retake') {
        const push = (1.3 - distToPlayer) * 1.8;
        sepX += (-dxP / distToPlayer) * push;
        sepZ += (-dzP / distToPlayer) * push;
      }
      moveX += sepX;
      moveZ += sepZ;
      const mLen = Math.hypot(moveX, moveZ);
      if (mLen > 1.0) {
        moveX /= mLen;
        moveZ /= mLen;
      }
    }

    if (Math.abs(moveX) > 1e-4 || Math.abs(moveZ) > 1e-4) {
      const nextX = npc.x + moveX * moveSpeed * dt;
      const nextZ = npc.z + moveZ * moveSpeed * dt;
      if (!this.collision.isBlocked(nextX, nextZ, 0.58, npc.y, true)) {
        npc.x = nextX;
        npc.z = nextZ;
        if (!npc.isNamed || npc.profile?.id !== 'npc_lili') {
          npc.y = this.collision.getGroundElevation(npc.x, npc.z, npc.y);
        }
      } else {
        // Try smooth lateral sidestep around tree/monument/flowerbed before flipping direction
        const sideSign = npc.poolIndex % 2 === 0 ? 1 : -1;
        const altX = npc.x + (-moveZ * sideSign) * moveSpeed * dt * 0.9;
        const altZ = npc.z + (moveX * sideSign) * moveSpeed * dt * 0.9;
        if (!this.collision.isBlocked(altX, altZ, 0.58, npc.y, true)) {
          npc.x = altX;
          npc.z = altZ;
        } else {
          npc.waypointDir = (npc.waypointDir * -1) as 1 | -1;
        }
      }

      if (npc.state !== 'combat' && npc.state!=='report') {
        const targetH = Math.atan2(moveX, moveZ);
        const diff = normalizeAngle(targetH - npc.heading);
        npc.heading += diff * Math.min(1, dt * 8);
      }
      npc.animPhase += dt * (moveSpeed * 2.4 + 2.5);
    }
  }
}
