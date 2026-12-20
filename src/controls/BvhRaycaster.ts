import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';

let bvhPatched = false;

/**
 * Patches Three.js BufferGeometry & Mesh prototypes once to enable `three-mesh-bvh`
 * microsecond-level BVH raycasting across Wendingtang stairs/floors, terrain & projectiles!
 */
export function ensureMeshBvhPatched(): void {
  if (bvhPatched) return;
  bvhPatched = true;
  THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
  THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

/**
 * Zero-GC BVH-Accelerated Spatial Raycaster for Wendingtang interior floors/stairs,
 * terrain grounding, parkour ledge probing & water-blaster hit checks.
 */
export class CampusBvhRaycaster {
  private meshes: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private originTmp = new THREE.Vector3();
  private dirTmp = new THREE.Vector3();
  private hitsTmp: THREE.Intersection[] = [];

  constructor() {
    ensureMeshBvhPatched();
    this.raycaster.firstHitOnly = true;
  }

  public registerGroup(group: THREE.Object3D): void {
    group.updateMatrixWorld(true);
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && !(obj as THREE.InstancedMesh).isInstancedMesh) {
        const m = obj as THREE.Mesh;
        const geo = m.geometry;
        if (!geo || !geo.getAttribute('position') || geo.getAttribute('position').count < 12) return;
        if (!geo.boundsTree) {
          geo.computeBoundsTree();
        }
        this.meshes.push(m);
      }
    });
  }

  /**
   * Microsecond BVH downward floor probe (zero per-call heap allocations).
   */
  public probeFloorHeight(x: number, maxY: number, z: number, maxDist = 4.0): number | null {
    if (this.meshes.length === 0) return null;
    this.originTmp.set(x, maxY, z);
    this.dirTmp.set(0, -1, 0);
    this.raycaster.set(this.originTmp, this.dirTmp);
    this.raycaster.near = 0;
    this.raycaster.far = maxDist;
    this.hitsTmp.length = 0;
    this.raycaster.intersectObjects(this.meshes, false, this.hitsTmp);
    if (this.hitsTmp.length === 0) return null;
    return this.hitsTmp[0].point.y;
  }

  /**
   * Microsecond BVH forward obstacle probe for parkour / camera / blaster raychecks.
   */
  public probeForwardDistance(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number
  ): number | null {
    if (this.meshes.length === 0) return null;
    this.raycaster.set(origin, dir);
    this.raycaster.near = 0.05;
    this.raycaster.far = maxDist;
    this.hitsTmp.length = 0;
    this.raycaster.intersectObjects(this.meshes, false, this.hitsTmp);
    if (this.hitsTmp.length === 0) return null;
    return this.hitsTmp[0].distance;
  }

  public dispose(): void {
    for (const m of this.meshes) {
      m.geometry.disposeBoundsTree?.();
    }
    this.meshes.length = 0;
  }
}
