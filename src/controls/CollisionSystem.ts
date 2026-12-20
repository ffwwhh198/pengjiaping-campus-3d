import * as THREE from 'three';
import { CAMPUS_BOUNDS, type Vec2 } from '../data/campusData';
import type { Collider, OBBCollider, PolygonCollider, WalkableZone } from '../buildings/CollisionTypes';
import type { WendingtangInteriorInfo } from '../buildings/HeroWendingtangBuilder';
import type { SpatialEntity, SpatialHashGrid } from '../core/SpatialHashGrid';
import type { BaseVehicle } from '../vehicles/BaseVehicle';

export interface WaterQueryResult {
  inWater: boolean;
  waterSurfaceY: number;
  floorY: number;
  distToShore: number;
  shoreExitX: number;
  shoreExitZ: number;
}

export interface ParkourObstacleResult {
  kind: 'vault' | 'climb';
  obstacleHeight: number;
  landX: number;
  landY: number;
  landZ: number;
}

function pointInPolygon(x: number, z: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInOBB(x: number, z: number, obb: { cx: number; cz: number; halfW: number; halfD: number; angle: number }, pad = 0): boolean {
  const dx = x - obb.cx;
  const dz = z - obb.cz;
  const cos = Math.cos(-obb.angle);
  const sin = Math.sin(-obb.angle);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return Math.abs(lx) < obb.halfW + pad && Math.abs(lz) < obb.halfD + pad;
}

function distSqPointToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return (px - ax) ** 2 + (pz - az) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return (px - cx) ** 2 + (pz - cz) ** 2;
}

function circleIntersectsPolygon(x: number, z: number, r: number, poly: Vec2[]): boolean {
  if (pointInPolygon(x, z, poly)) return true;
  const rSq = r * r;
  for (let i = 0; i < poly.length - 1; i++) {
    if (distSqPointToSegment(x, z, poly[i][0], poly[i][1], poly[i + 1][0], poly[i + 1][1]) < rSq) {
      return true;
    }
  }
  return false;
}

interface CircleObstacle {
  x: number;
  z: number;
  radius: number;
  maxY: number;
}

export class CollisionSystem {
  private colliders: Collider[];
  private walkableZones: WalkableZone[];
  private waterCollider: PolygonCollider | null;
  private wendingtangInterior: WendingtangInteriorInfo | null = null;
  private spatialGrid: SpatialHashGrid | null = null;
  private activeVehicleId: string | null = null;
  private nearbyVehicles: SpatialEntity[] = [];
  private parkourObstacles: { cx: number; cz: number; halfW: number; halfD: number; height: number }[] = [];
  // Ultra-fast O(1) spatial hash grid for 600+ static tree trunks & lampposts!
  private readonly circleCellSize = 12;
  private circleCells = new Map<number, CircleObstacle[]>();

  constructor(
    colliders: Collider[],
    walkableZones: WalkableZone[],
    wendingtangInterior?: WendingtangInteriorInfo,
    spatialGrid?: SpatialHashGrid
  ) {
    this.colliders = colliders;
    this.walkableZones = walkableZones;
    this.waterCollider =
      (colliders.find((c) => c.kind === 'polygon' && c.isWater) as PolygonCollider | undefined) || null;
    this.wendingtangInterior = wendingtangInterior ?? null;
    this.spatialGrid = spatialGrid ?? null;
  }

  public addCollider(c: Collider): void {
    this.colliders.push(c);
  }

  public setActiveVehicleId(id: string | null): void {
    this.activeVehicleId = id;
  }

  public registerCircleObstacle(x: number, z: number, radius: number, maxY = 6.0): void {
    const cx = Math.floor(x / this.circleCellSize);
    const cz = Math.floor(z / this.circleCellSize);
    const key = (cx << 16) | (cz & 65535);
    let list = this.circleCells.get(key);
    if (!list) {
      list = [];
      this.circleCells.set(key, list);
    }
    list.push({ x, z, radius, maxY });
  }

  private checkCircleObstacles(x: number, z: number, radius: number, feetY: number): boolean {
    if (this.circleCells.size === 0) return false;
    const minCx = Math.floor((x - radius - 1.0) / this.circleCellSize);
    const maxCx = Math.floor((x + radius + 1.0) / this.circleCellSize);
    const minCz = Math.floor((z - radius - 1.0) / this.circleCellSize);
    const maxCz = Math.floor((z + radius + 1.0) / this.circleCellSize);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const list = this.circleCells.get((cx << 16) | (cz & 65535));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const ob = list[i];
          if (feetY > ob.maxY) continue;
          const dx = x - ob.x;
          const dz = z - ob.z;
          const rr = radius + ob.radius;
          if (dx * dx + dz * dz < rr * rr) return true;
        }
      }
    }
    return false;
  }

  public registerParkourObstacle(cx: number, cz: number, halfW: number, halfD: number, height: number): void {
    this.parkourObstacles.push({ cx, cz, halfW, halfD, height });
  }

  public isInsideWendingtang(x: number, z: number): boolean {
    return this.wendingtangInterior ? this.wendingtangInterior.isPointInside(x, z) : false;
  }

  /**
   * Queries whether (x, z) is inside Yihai open water (excluding boardwalk, bridge & central island)
   * and returns exact distance + nearest dry shore climb-out point for seamless swimming!
   */
  public queryWater(x: number, z: number): WaterQueryResult {
    const dry: WaterQueryResult = {
      inWater: false,
      waterSurfaceY: -0.35,
      floorY: 0,
      distToShore: 999,
      shoreExitX: x,
      shoreExitZ: z,
    };
    const wc = this.waterCollider;
    if (!wc) return dry;
    if (x < wc.minX || x > wc.maxX || z < wc.minZ || z > wc.maxZ) return dry;
    if (this.isOnWalkableOverride(x, z)) return dry;
    if (!pointInPolygon(x, z, wc.outer)) return dry;
    if (wc.holes && wc.holes.some((h) => pointInPolygon(x, z, h))) return dry;

    // Find nearest point on outer lake shoreline or island edge for Space climb-out!
    let bestDistSq = Infinity;
    let bestPx = x;
    let bestPz = z;
    let pushOutSign = 1;

    const scanRing = (ring: Vec2[], sign: number) => {
      for (let i = 0; i < ring.length - 1; i++) {
        const ax = ring[i][0];
        const az = ring[i][1];
        const bx = ring[i + 1][0];
        const bz = ring[i + 1][1];
        const dx = bx - ax;
        const dz = bz - az;
        const l2 = dx * dx + dz * dz;
        const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
        const cx = ax + t * dx;
        const cz = az + t * dz;
        const d2 = (x - cx) ** 2 + (z - cz) ** 2;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestPx = cx;
          bestPz = cz;
          pushOutSign = sign;
        }
      }
    };

    scanRing(wc.outer, 1);
    if (wc.holes) {
      for (const h of wc.holes) scanRing(h, -1);
    }

    const dist = Math.sqrt(bestDistSq);
    const ex = bestPx - x;
    const ez = bestPz - z;
    const eLen = Math.hypot(ex, ez) || 1;
    // Step 1.8m past bank onto dry shore grass
    const shoreExitX = bestPx + (ex / eLen) * 1.8 * Math.abs(pushOutSign);
    const shoreExitZ = bestPz + (ez / eLen) * 1.8 * Math.abs(pushOutSign);

    return {
      inWater: true,
      waterSurfaceY: -0.35,
      floorY: -2.05,
      distToShore: dist,
      shoreExitX,
      shoreExitZ,
    };
  }

  /**
   * Dual-height forward obstacle scanner for automatic Parkour Vault (0.5-1.3m) & Ledge Climb (1.4-2.5m).
   */
  public scanParkourObstacle(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number
  ): ParkourObstacleResult | null {
    const checkX = x + dirX * 1.35;
    const checkZ = z + dirZ * 1.35;

    // 1. Registered low campus obstacles (planters, railings, benches, flowerbeds)
    for (const ob of this.parkourObstacles) {
      if (Math.abs(checkX - ob.cx) < ob.halfW + 0.55 && Math.abs(checkZ - ob.cz) < ob.halfD + 0.55) {
        const relH = ob.height - y;
        if (relH >= 0.42 && relH <= 1.35) {
          return {
            kind: 'vault',
            obstacleHeight: ob.height,
            landX: x + dirX * 2.6,
            landY: this.getGroundElevation(x + dirX * 2.6, z + dirZ * 2.6),
            landZ: z + dirZ * 2.6,
          };
        }
        if (relH > 1.35 && relH <= 2.55) {
          return {
            kind: 'climb',
            obstacleHeight: ob.height,
            landX: checkX,
            landY: ob.height,
            landZ: checkZ,
          };
        }
      }
    }

    // 2. Low walls / podium steps (e.g. Wendingtang podium edge +1.65m!)
    const aheadElev = this.getGroundElevation(x + dirX * 1.8, z + dirZ * 1.8);
    const elevDiff = aheadElev - y;
    if (elevDiff >= 0.5 && elevDiff <= 1.3) {
      return {
        kind: 'vault',
        obstacleHeight: aheadElev,
        landX: x + dirX * 2.1,
        landY: aheadElev,
        landZ: z + dirZ * 2.1,
      };
    }
    if (elevDiff > 1.3 && elevDiff <= 2.5) {
      return {
        kind: 'climb',
        obstacleHeight: aheadElev,
        landX: x + dirX * 2.0,
        landY: aheadElev,
        landZ: z + dirZ * 2.0,
      };
    }

    return null;
  }

  public isOnWalkableOverride(x: number, z: number): WalkableZone | null {
    for (const wz of this.walkableZones) {
      if (pointInOBB(x, z, wz, 0.2)) {
        return wz;
      }
    }
    return null;
  }

  public getGroundElevation(x: number, z: number, currentY = 0): number {
    // Exact local-space Wendingtang podium terrace, continuous 8-step granite staircase ramp & 1F/3F interiors!
    if (this.wendingtangInterior) {
      const wdtElev = this.wendingtangInterior.getPodiumAndStepElevation(x, z, currentY);
      if (wdtElev !== null) return wdtElev;
    }

    // Check arched stone bridge & boardwalk elevation
    for (const wz of this.walkableZones) {
      if (pointInOBB(x, z, wz, 0.25)) {
        if (wz.id === 'yihai_stone_bridge') {
          const dx = x - wz.cx;
          const dz = z - wz.cz;
          const cos = Math.cos(-wz.angle);
          const sin = Math.sin(-wz.angle);
          const lz = dx * sin + dz * cos;
          const norm = Math.max(-1, Math.min(1, lz / Math.max(1, wz.halfD - 1.5)));
          return Math.max(0.12, Math.cos(norm * Math.PI * 0.5) * 2.1 + 0.4);
        }
        return 0.28; // Wooden boardwalk deck
      }
    }
    return 0.0;
  }

  public skateboardGround(x: number, z: number, y: number): number {
    const ground = this.getGroundElevation(x,z,y);
    if (y > ground) {
      for (const c of this.colliders) {
        if (c.kind==='obb' && c.maxY<=1 && y>c.maxY && pointInOBB(x,z,c,0.18)) {
          return Math.max(ground,c.maxY+0.002);
        }
      }
    }
    return ground;
  }

  /**
   * Fast analytic obstruction test for the Third-Person Spring Arm camera
   * (checks solid building/gate colliders only, allowing camera to orbit cleanly over Yihai water).
   */
  public isCameraPointObstructed(x: number, y: number, z: number, pad = 0.35): boolean {
    for (const c of this.colliders) {
      if (y > c.maxY + 0.4) continue;
      if (c.kind === 'obb') {
        if (this.checkOBB(x, z, pad, c)) return true;
      } else {
        if (c.isWater) continue;
        if (this.checkPolygon(x, z, pad, c)) return true;
      }
    }
    return false;
  }

  public isBlocked(x: number, z: number, radius: number, feetY: number, blockWater = false, ignoreVehicles = false,
    excludeId: string | null = this.activeVehicleId): boolean {
    if (
      x < CAMPUS_BOUNDS.minX + radius ||
      x > CAMPUS_BOUNDS.maxX - radius ||
      z < CAMPUS_BOUNDS.minZ + radius ||
      z > CAMPUS_BOUNDS.maxZ - radius
    ) {
      return true;
    }

    // Fast O(1) tree-trunk & lamppost collision check (eliminates walking/driving through trees!)
    if (this.checkCircleObstacles(x, z, radius * 0.82, feetY)) {
      return true;
    }

    // Solid parked vehicle collision check (players never clip straight through shuttles/bikes!)
    if (!ignoreVehicles && this.spatialGrid && feetY < 2.2) {
      const nearVehs = this.spatialGrid.queryRadius(x, z, radius + 1.8, 'vehicle', this.nearbyVehicles);
      for (let i = 0; i < nearVehs.length; i++) {
        const se = nearVehs[i];
        if (se.id === excludeId) continue;
        const v = se.ref as BaseVehicle;
        if (Math.abs(feetY-v.y) > 2.1) continue;
        const dx = x - v.x;
        const dz = z - v.z;
        const cos = Math.cos(v.heading);
        const sin = Math.sin(v.heading);
        const lx = dx * cos - dz * sin;
        const lz = dx * sin + dz * cos;
        const hw = v.spec.width;
        const hd = v.spec.length;
        if (Math.abs(lx) < hw + radius * 0.72 && Math.abs(lz) < hd + radius * 0.72) {
          return true;
        }
      }
    }

    const onWalkableWaterCrossing = this.isOnWalkableOverride(x, z) !== null;

    for (const c of this.colliders) {
      if (feetY > c.maxY) continue;

      if (c.kind === 'obb') {
        if (this.checkOBB(x, z, radius, c)) return true;
      } else {
        // Players can freely dive & swim in Yihai Lake (blockWater = false); NPCs & ground cars avoid water!
        if (c.isWater) {
          if (!blockWater || onWalkableWaterCrossing) continue;
        }
        if (this.checkPolygon(x, z, radius, c)) return true;
      }
    }
    return false;
  }

  private checkOBB(x: number, z: number, radius: number, obb: OBBCollider): boolean {
    return pointInOBB(x, z, obb, radius);
  }

  private checkPolygon(x: number, z: number, radius: number, poly: PolygonCollider): boolean {
    if (
      x < poly.minX - radius ||
      x > poly.maxX + radius ||
      z < poly.minZ - radius ||
      z > poly.maxZ + radius
    ) {
      return false;
    }

    // If inside an inner courtyard or Yihai central island hole, player is in open walkable space!
    if (poly.holes && poly.holes.length > 0) {
      for (const hole of poly.holes) {
        if (pointInPolygon(x, z, hole)) {
          // Ensure player doesn't clip too close to hole walls
          const rSq = (radius * 0.75) ** 2;
          let nearWall = false;
          for (let i = 0; i < hole.length - 1; i++) {
            if (distSqPointToSegment(x, z, hole[i][0], hole[i][1], hole[i + 1][0], hole[i + 1][1]) < rSq) {
              nearWall = true;
              break;
            }
          }
          if (!nearWall) return false;
        }
      }
    }

    return circleIntersectsPolygon(x, z, radius, poly.outer);
  }

  /**
   * Resolves horizontal player motion with sub-stepping and smooth axis-sliding
   * so players never snag on corners or clip through buildings/water.
   */
  public resolveHorizontalMove(
    current: THREE.Vector3,
    deltaX: number,
    deltaZ: number,
    radius = 0.85,
    feetY = 0,
    out = {x:0,z:0}
  ): { x: number; z: number } {
    const dist = Math.hypot(deltaX, deltaZ);
    const steps = Math.max(1, Math.ceil(dist / 0.6));
    const stepX = deltaX / steps;
    const stepZ = deltaZ / steps;

    let x = current.x;
    let z = current.z;

    for (let s = 0; s < steps; s++) {
      const tryX = x + stepX;
      const tryZ = z + stepZ;

      if (!this.isBlocked(tryX, tryZ, radius, feetY)) {
        x = tryX;
        z = tryZ;
        continue;
      }

      // Smooth slide attempt: try X-only, then Z-only, then subtle tangent nudge
      const canX = !this.isBlocked(tryX, z, radius, feetY);
      const canZ = !this.isBlocked(x, tryZ, radius, feetY);

      if (canX && !canZ) {
        x = tryX;
      } else if (canZ && !canX) {
        z = tryZ;
      } else if (canX && canZ) {
        if (Math.abs(stepX) >= Math.abs(stepZ)) x = tryX;
        else z = tryZ;
      } else {
        // Diagonal wall sliding for rotated ~21° campus buildings
        const angles = [0.45, -0.45, 0.9, -0.9, 1.3, -1.3];
        const stepLen = Math.hypot(stepX, stepZ);
        const baseAng = Math.atan2(stepZ, stepX);
        for (const offset of angles) {
          const a = baseAng + offset;
          const sx = x + Math.cos(a) * stepLen * 0.72;
          const sz = z + Math.sin(a) * stepLen * 0.72;
          if (!this.isBlocked(sx, sz, radius, feetY)) {
            x = sx;
            z = sz;
            break;
          }
        }
      }
    }

    out.x = x;
    out.z = z;
    return out;
  }
}
