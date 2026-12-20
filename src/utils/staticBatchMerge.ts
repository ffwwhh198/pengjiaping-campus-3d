import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Extracts a standalone non-indexed BufferGeometry for a single material group slice
 * of a multi-material BufferGeometry (such as ExtrudeGeometry with [topMat, sideMat]).
 */
function sliceGeometryGroup(
  src: THREE.BufferGeometry,
  start: number,
  count: number
): THREE.BufferGeometry {
  const nonIndexed = src.index ? src.toNonIndexed() : src;
  const end = Math.min(nonIndexed.attributes.position.count, start + count);
  const vertCount = Math.max(0, end - start);
  const out = new THREE.BufferGeometry();

  for (const attrName of ['position', 'normal', 'uv'] as const) {
    const attr = nonIndexed.getAttribute(attrName);
    if (!attr) continue;
    const itemSize = attr.itemSize;
    const dstArr = new Float32Array(vertCount * itemSize);
    for (let i = 0; i < vertCount; i++) {
      const si = start + i;
      for (let k = 0; k < itemSize; k++) {
        dstArr[i * itemSize + k] = attr.array[si * itemSize + k];
      }
    }
    out.setAttribute(attrName, new THREE.BufferAttribute(dstArr, itemSize));
  }

  if (nonIndexed !== src) {
    nonIndexed.dispose();
  }
  return out;
}

/**
 * Normalizes any BufferGeometry to non-indexed { position, normal, uv } so mergeGeometries
 * NEVER fails due to attribute mismatches (e.g. Box vs Extrude vs Cylinder vs ShapeGeometry).
 */
function normalizeForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!nonIdx.getAttribute('normal')) {
    nonIdx.computeVertexNormals();
  }
  const pos = nonIdx.getAttribute('position');
  if (!nonIdx.getAttribute('uv')) {
    nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  }

  // Strip any extra non-standard attributes so every geometry in a bucket shares identical layout
  for (const key of Object.keys(nonIdx.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      nonIdx.deleteAttribute(key);
    }
  }
  nonIdx.clearGroups();
  return nonIdx;
}

/**
 * High-Performance Static Mesh Merger (by Material + Shadow flags):
 * - Traverses a static THREE.Group, bakes every child Mesh's matrix relative to `root`,
 *   splits multi-material ExtrudeGeometry meshes cleanly by group, merges all meshes sharing
 *   the exact same (material, castShadow, receiveShadow) into 1 single draw call,
 *   and safely disposes all superseded intermediate BufferGeometries!
 * - Preserves InstancedMesh, Lights, Points, Sprites, Water, and any object with `userData.noMerge = true`.
 */
export function mergeStaticGroupByMaterial(root: THREE.Group): {
  mergedMeshes: THREE.Mesh[];
  beforeMeshCount: number;
  afterMeshCount: number;
} {
  root.updateMatrixWorld(true);
  const invRootWorld = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMatrix = new THREE.Matrix4();

  interface Bucket {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    geos: THREE.BufferGeometry[];
  }
  const buckets = new Map<string, Bucket>();
  const toRemove: THREE.Mesh[] = [];

  const getBucket = (mat: THREE.Material, castShadow: boolean, receiveShadow: boolean): Bucket => {
    const key = `${mat.uuid}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) {
      b = { material: mat, castShadow, receiveShadow, geos: [] };
      buckets.set(key, b);
    }
    return b;
  };

  root.traverse((obj) => {
    if (obj === root) return;
    if (obj.userData?.noMerge) return;
    // Skip non-standard meshes (InstancedMesh, SkinnedMesh, Water, Sky)
    if ((obj as THREE.InstancedMesh).isInstancedMesh) return;
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (!(obj as THREE.Mesh).isMesh) return;

    const mesh = obj as THREE.Mesh;
    // Skip if any ancestor explicitly opted out of merging
    let p: THREE.Object3D | null = mesh.parent;
    while (p && p !== root) {
      if (p.userData?.noMerge) return;
      p = p.parent;
    }

    const geo = mesh.geometry;
    if (!geo || !geo.getAttribute('position')) return;

    relMatrix.multiplyMatrices(invRootWorld, mesh.matrixWorld);

    if (Array.isArray(mesh.material)) {
      const mats = mesh.material;
      const groups = geo.groups;
      if (groups.length > 0) {
        const nonIdx = geo.index ? geo.toNonIndexed() : geo;
        for (const grp of groups) {
          const mat = mats[grp.materialIndex ?? 0];
          if (!mat) continue;
          const sliced = sliceGeometryGroup(nonIdx, grp.start, grp.count);
          if (sliced.getAttribute('position').count === 0) {
            sliced.dispose();
            continue;
          }
          const norm = normalizeForMerge(sliced);
          sliced.dispose();
          norm.applyMatrix4(relMatrix);
          getBucket(mat, mesh.castShadow, mesh.receiveShadow).geos.push(norm);
        }
        if (nonIdx !== geo) nonIdx.dispose();
      } else if (mats[0]) {
        const norm = normalizeForMerge(geo);
        norm.applyMatrix4(relMatrix);
        getBucket(mats[0], mesh.castShadow, mesh.receiveShadow).geos.push(norm);
      }
    } else if (mesh.material) {
      const norm = normalizeForMerge(geo);
      norm.applyMatrix4(relMatrix);
      getBucket(mesh.material, mesh.castShadow, mesh.receiveShadow).geos.push(norm);
    }

    toRemove.push(mesh);
  });

  // Remove old unmerged meshes & dispose their individual geometries
  const disposedGeos = new Set<THREE.BufferGeometry>();
  for (const m of toRemove) {
    m.parent?.remove(m);
    if (!disposedGeos.has(m.geometry)) {
      disposedGeos.add(m.geometry);
      m.geometry.dispose();
    }
  }

  // Prune now-empty nested child groups
  const pruneEmpty = (parent: THREE.Object3D) => {
    for (let i = parent.children.length - 1; i >= 0; i--) {
      const ch = parent.children[i];
      if (ch.type === 'Group' && !ch.userData?.noMerge) {
        pruneEmpty(ch);
        if (ch.children.length === 0) {
          parent.remove(ch);
        }
      }
    }
  };
  pruneEmpty(root);

  const mergedMeshes: THREE.Mesh[] = [];
  for (const bucket of buckets.values()) {
    if (bucket.geos.length === 0) continue;
    const mergedGeo = mergeGeometries(bucket.geos, false);
    for (const g of bucket.geos) g.dispose();
    if (!mergedGeo) continue;
    mergedGeo.computeBoundingSphere();
    mergedGeo.computeBoundingBox();

    const mesh = new THREE.Mesh(mergedGeo, bucket.material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    root.add(mesh);
    mergedMeshes.push(mesh);
  }

  return {
    mergedMeshes,
    beforeMeshCount: toRemove.length,
    afterMeshCount: mergedMeshes.length,
  };
}
