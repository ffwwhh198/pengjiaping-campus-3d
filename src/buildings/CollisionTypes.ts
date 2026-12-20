import type { Vec2 } from '../data/campusData';

export interface OBBCollider {
  kind: 'obb';
  id: string;
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  angle: number; // Rotation in X-Z plane (radians)
  maxY: number;
}

export interface PolygonCollider {
  kind: 'polygon';
  id: string;
  outer: Vec2[];
  holes?: Vec2[][];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
  isWater?: boolean;
}

export interface WalkableZone {
  id: string;
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  angle: number;
  elevation?: number;
}

export type Collider = OBBCollider | PolygonCollider;
