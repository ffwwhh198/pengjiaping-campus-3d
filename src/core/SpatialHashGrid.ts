export type SpatialKind = 'npc' | 'vehicle' | 'prop' | 'interact' | 'pet';

export interface SpatialEntity<T = unknown> {
  id: string;
  kind: SpatialKind;
  x: number;
  z: number;
  radius: number;
  ref: T;
  cellKey?: number;
}

/**
 * 10m x 10m 2D Spatial Hash Grid providing O(1) neighborhood lookups for NPC AI,
 * melee hit detection, crowd spectator broadcasts, vehicle collision avoidance & context prompts.
 * Designed for zero per-frame garbage collection in hot update loops.
 */
export class SpatialHashGrid {
  private readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly buckets = new Map<number, SpatialEntity[]>();
  private readonly entities = new Map<string, SpatialEntity>();

  constructor(cellSize = 10) {
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
  }

  private hashCell(cx: number, cz: number): number {
    // Supports coordinates well beyond [-30000, +30000] meters with unique integer keys
    return ((cx + 4096) << 13) | ((cz + 4096) & 0x1fff);
  }

  public upsert<T>(entity: SpatialEntity<T>): void {
    const cx = Math.floor(entity.x * this.invCellSize);
    const cz = Math.floor(entity.z * this.invCellSize);
    const nextKey = this.hashCell(cx, cz);

    const existing = this.entities.get(entity.id);
    if (existing) {
      if (existing.cellKey !== nextKey) {
        if (existing.cellKey !== undefined) {
          this.removeFromBucket(existing.cellKey, existing);
        }
        existing.cellKey = nextKey;
        this.addToBucket(nextKey, existing);
      }
      existing.x = entity.x;
      existing.z = entity.z;
      existing.radius = entity.radius;
      existing.ref = entity.ref;
      return;
    }

    entity.cellKey = nextKey;
    this.entities.set(entity.id, entity);
    this.addToBucket(nextKey, entity);
  }

  public remove(id: string): void {
    const existing = this.entities.get(id);
    if (!existing) return;
    if (existing.cellKey !== undefined) {
      this.removeFromBucket(existing.cellKey, existing);
    }
    this.entities.delete(id);
  }

  private addToBucket(key: number, entity: SpatialEntity): void {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = [];
      this.buckets.set(key, bucket);
    }
    bucket.push(entity);
  }

  private removeFromBucket(key: number, entity: SpatialEntity): void {
    const bucket = this.buckets.get(key);
    if (!bucket) return;
    const idx = bucket.indexOf(entity);
    if (idx !== -1) {
      const last = bucket.length - 1;
      if (idx !== last) bucket[idx] = bucket[last];
      bucket.pop();
    }
  }

  /**
   * Queries all entities within `radius` meters around (x, z), optionally filtered by kind.
   * Pass a reusable `out` array to avoid per-frame allocations!
   */
  public queryRadius(
    x: number,
    z: number,
    radius: number,
    kindFilter?: SpatialKind,
    out: SpatialEntity[] = []
  ): SpatialEntity[] {
    out.length = 0;
    const minCx = Math.floor((x - radius) * this.invCellSize);
    const maxCx = Math.floor((x + radius) * this.invCellSize);
    const minCz = Math.floor((z - radius) * this.invCellSize);
    const maxCz = Math.floor((z + radius) * this.invCellSize);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.buckets.get(this.hashCell(cx, cz));
        if (!bucket || bucket.length === 0) continue;
        for (let i = 0; i < bucket.length; i++) {
          const e = bucket[i];
          if (kindFilter && e.kind !== kindFilter) continue;
          const dx = e.x - x;
          const dz = e.z - z;
          const maxD = radius + e.radius;
          if (dx * dx + dz * dz <= maxD * maxD) {
            out.push(e);
          }
        }
      }
    }
    return out;
  }

  public findNearest(
    x: number,
    z: number,
    radius: number,
    kindFilter: SpatialKind,
    excludeId?: string
  ): SpatialEntity | null {
    const minCx = Math.floor((x - radius) * this.invCellSize);
    const maxCx = Math.floor((x + radius) * this.invCellSize);
    const minCz = Math.floor((z - radius) * this.invCellSize);
    const maxCz = Math.floor((z + radius) * this.invCellSize);

    let best: SpatialEntity | null = null;
    let bestD2 = radius * radius;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.buckets.get(this.hashCell(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const e = bucket[i];
          if (e.kind !== kindFilter || e.id === excludeId) continue;
          const dx = e.x - x;
          const dz = e.z - z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = e;
          }
        }
      }
    }
    return best;
  }

  public getEntityCount(): number {
    return this.entities.size;
  }
}
