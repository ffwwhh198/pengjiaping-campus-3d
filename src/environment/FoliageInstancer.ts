import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  CAMPUS_AXIS_ANGLE,
  CAMPUS_ROADS,
  EAST_STADIUM_PITCH,
  WEST_GATE_POS,
  WEST_STADIUM_PITCH,
  YIHAI_LAKE,
  type Vec2,
} from '../data/campusData';
import type { Collider } from '../buildings/CollisionTypes';
import type { WendingtangInteriorInfo } from '../buildings/HeroWendingtangBuilder';
import type { TextureFactory } from '../buildings/TextureFactory';
import type { QualityTier } from '../scene/AtmosphereManager';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

function distToSegmentSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-6) return (px - ax) ** 2 + (pz - az) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return (px - cx) ** 2 + (pz - cz) ** 2;
}

interface TreeSpot {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  hueJitter: number;
}

export interface TreeTrunkObstacle {
  x: number;
  z: number;
  radius: number;
}

export interface CampusFoliageResult {
  group: THREE.Group;
  treeObstacles: TreeTrunkObstacle[];
  update: (elapsed: number, isIndoor: boolean, camera: THREE.PerspectiveCamera) => void;
  setQuality: (tier: QualityTier) => void;
  setLeafDensityScale: (scale: number) => void;
}

/**
 * Builds a realistic multi-branch tree trunk + diverging secondary limbs merged into a single BufferGeometry.
 */
function createBranchingTrunkGeometry(
  trunkHeight: number,
  baseRadius: number,
  limbCount: number,
  limbSpread: number,
  startY = 0
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Main tapered trunk
  const mainH = trunkHeight - startY;
  const main = new THREE.CylinderGeometry(baseRadius * 0.56, baseRadius, mainH, 7, 1);
  main.translate(0, startY + mainH / 2, 0);
  parts.push(main.toNonIndexed());

  // Diverging secondary branches & fork limbs
  for (let i = 0; i < limbCount; i++) {
    const ang = (i / limbCount) * Math.PI * 2 + (i % 2) * 0.32;
    const limbLen = limbSpread * (0.78 + (i % 3) * 0.14);
    const tilt = 0.52 + (i % 2) * 0.22;
    const attachY = trunkHeight * (0.64 + (i % 3) * 0.1);

    const limb = new THREE.CylinderGeometry(baseRadius * 0.16, baseRadius * 0.42, limbLen, 6, 1);
    limb.translate(0, limbLen / 2, 0);
    limb.rotateZ(tilt);
    limb.rotateY(ang);
    limb.translate(0, attachY, 0);
    parts.push(limb.toNonIndexed());

    // Tertiary sub-branch fork
    const subLen = limbLen * 0.56;
    const sub = new THREE.CylinderGeometry(baseRadius * 0.08, baseRadius * 0.2, subLen, 5, 1);
    sub.translate(0, subLen / 2, 0);
    sub.rotateZ(tilt + 0.35);
    sub.rotateY(ang + 0.55);
    const midR = Math.sin(tilt) * limbLen * 0.52;
    sub.translate(Math.cos(ang) * midR, attachY + Math.cos(tilt) * limbLen * 0.52, -Math.sin(ang) * midR);
    parts.push(sub.toNonIndexed());
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/**
 * Builds a rich multi-card alphaTest botanical canopy geometry (12-16 intersecting angled foliage cards
 * arranged around the multi-branch crown so it looks airy & leafy from every ground and aerial angle!).
 */
function createCrossedCanopyCardsGeometry(
  cardSpecs: { x: number; y: number; z: number; w: number; h: number; rx: number; ry: number; rz: number }[]
): THREE.BufferGeometry {
  const planes: THREE.BufferGeometry[] = [];
  for (const s of cardSpecs) {
    const p = new THREE.PlaneGeometry(s.w, s.h);
    p.rotateX(s.rx);
    p.rotateY(s.ry);
    p.rotateZ(s.rz);
    p.translate(s.x, s.y, s.z);
    planes.push(p.toNonIndexed());
  }
  const merged = mergeGeometries(planes, false);
  planes.forEach((p) => p.dispose());
  // Soft spherical upward-biased normals so foliage catches smooth sunlight without harsh flat card seams!
  const pos = merged.attributes.position;
  const norm = merged.attributes.normal;
  let cy = 0;
  for (let i = 0; i < pos.count; i++) cy += pos.getY(i);
  cy /= pos.count || 1;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), (pos.getY(i) - cy) * 0.8 + 1.6, pos.getZ(i)).normalize();
    norm.setXYZ(i, v.x, v.y, v.z);
  }
  norm.needsUpdate = true;
  return merged;
}

/**
 * Injects gentle world-space Wind Sway vertex animation into a standard foliage material
 * AND creates a matching alphaTest depth material for dappled real-leaf shadows!
 */
function createWindSwayFoliageMaterial(
  map: THREE.Texture,
  windUniforms: { uTime: { value: number } },
  swayAmp = 0.16,
  swayBaseY = 2.0
): { material: THREE.MeshStandardMaterial; depthMaterial: THREE.MeshDepthMaterial } {
  const material = new THREE.MeshStandardMaterial({
    map,
    color: '#FFFFFF',
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.0,
    envMapIntensity: 0.75,
  });

  const patchVertexShader = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uWindTime = windUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float windMask = clamp((position.y - ${swayBaseY.toFixed(2)}) * 0.22, 0.0, 1.4);
        #ifdef USE_INSTANCING
          vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #else
          vec3 instPos = vec3(0.0);
        #endif
        float phase = uWindTime * 1.45 + instPos.x * 0.14 + instPos.z * 0.11 + position.y * 0.5;
        transformed.x += sin(phase) * ${swayAmp.toFixed(3)} * windMask;
        transformed.z += cos(phase * 0.82 + 0.7) * ${(swayAmp * 0.75).toFixed(3)} * windMask;`
      );
  };

  material.onBeforeCompile = (shader) => {
    patchVertexShader(shader);
    if (!material.defines.DIFFUSE_LEAVES) return;
    // Preserve the baked sky colour and shadows without sampling glossy reflections on each leaf card.
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <lights_fragment_maps>', `
        #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
          irradiance += 0.97 * getIBLIrradiance(geometryNormal);
        #endif`)
      .replace('#include <lights_fragment_end>', 'RE_IndirectDiffuse(irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);')
      .replace('reflectedLight.directSpecular + reflectedLight.indirectSpecular','vec3(0.)');
  };

  const depthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
  });
  depthMaterial.onBeforeCompile = patchVertexShader;

  return { material, depthMaterial };
}

/**
 * Photorealistic Botanical Foliage System:
 * - Multi-branch bark-mapped trunks + dense crossed alphaTest leaf-cluster cards (zero sphere trees!)
 * - Wind-sway vertex shader + real dappled alphaTest leaf shadows
 * - Falling golden Ginkgo leaves particle system drifting along Ginkgo Grove & Red Willow Plaza
 */
export function buildCampusFoliage(
  colliders: Collider[],
  textures: TextureFactory,
  wendingtangInterior?: WendingtangInteriorInfo
): CampusFoliageResult {
  const root = new THREE.Group();
  root.name = 'CampusFoliage';
  const rng = mulberry32(202612);
  const windUniforms = { uTime: { value: 0 } };

  const isBlocked = (x: number, z: number, margin = 3.5, allowLakeIsland = false): boolean => {
    // STRICTLY forbid any tree/shrub inside Wendingtang Library atrium, podium terrace or front steps!
    if (wendingtangInterior && wendingtangInterior.isInsideFootprint(x, z, margin + 2.5)) {
      return true;
    }
    if (WEST_STADIUM_PITCH && Math.hypot(x - WEST_STADIUM_PITCH.center[0], z - WEST_STADIUM_PITCH.center[1]) < 92) {
      return true;
    }
    if (EAST_STADIUM_PITCH && Math.hypot(x - EAST_STADIUM_PITCH.center[0], z - EAST_STADIUM_PITCH.center[1]) < 94) {
      return true;
    }
    if (x > 305 && x < 475 && z > -285 && z < -145) return true;
    if (x > 165 && x < 265 && z > 95 && z < 285) return true;
    if (Math.hypot(x - WEST_GATE_POS[0], z - WEST_GATE_POS[1]) < 32) return true;
    // Keep Wendingtang steps & forecourt completely clear of stray shrubs/trees
    if (Math.hypot(x - -132, z - -110) < 44) return true;
    // Keep Yihai wooden boardwalk & scenic promenade completely clear of overhanging trunks
    if (distToSegmentSq(x, z, -278, 224, -292, 266) < 7.5 * 7.5) return true;
    if (Math.hypot(x - -354, z - 286) < 20) return true;

    for (const c of colliders) {
      if (c.kind === 'obb') {
        const dx = x - c.cx;
        const dz = z - c.cz;
        const cos = Math.cos(-c.angle);
        const sin = Math.sin(-c.angle);
        const lx = dx * cos - dz * sin;
        const lz = dx * sin + dz * cos;
        if (Math.abs(lx) < c.halfW + margin && Math.abs(lz) < c.halfD + margin) return true;
      } else if (c.kind === 'polygon') {
        if (x < c.minX - margin || x > c.maxX + margin || z < c.minZ - margin || z > c.maxZ + margin) continue;
        if (pointInPolygon(x, z, c.outer)) {
          if (c.isWater && allowLakeIsland && c.holes?.some((h) => pointInPolygon(x, z, h))) continue;
          if (!c.isWater && c.holes?.some((h) => pointInPolygon(x, z, h))) continue;
          return true;
        }
      }
    }

    for (const r of CAMPUS_ROADS) {
      const roadPadSq = (r.width / 2 + 2.2) ** 2;
      for (let i = 0; i < r.points.length - 1; i++) {
        if (distToSegmentSq(x, z, r.points[i][0], r.points[i][1], r.points[i + 1][0], r.points[i + 1][1]) < roadPadSq) {
          return true;
        }
      }
    }
    return false;
  };

  const canopyShadowMeshes: THREE.InstancedMesh[] = [];
  const ginkgoSpots: TreeSpot[] = [];
  const willowSpots: TreeSpot[] = [];
  const pineSpots: TreeSpot[] = [];
  const shrubSpots: TreeSpot[] = [];
  const trunkBatches: { close: THREE.InstancedMesh; distant: THREE.InstancedMesh;
    transforms: Float32Array; base?: THREE.InstancedMesh }[] = [];

  // Keep every crown and collider. Only nearby trunks need all branch forks in the shadow pass.
  function splitTrunks(close:THREE.InstancedMesh, height:number, radius:number, base?:THREE.InstancedMesh) {
    const stem=new THREE.CylinderGeometry(radius*0.52,radius,height,5,1,true).translate(0,height/2,0);
    const distant=new THREE.InstancedMesh(stem,close.material,close.count);
    const transforms=close.instanceMatrix.array.slice() as Float32Array;
    close.frustumCulled=distant.frustumCulled=false;
    close.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    distant.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    distant.count=0;
    if(base) {
      base.frustumCulled=false;
      base.instanceMatrix=close.instanceMatrix;
    }
    trunkBatches.push({close,distant,transforms,base});
    root.add(distant);
  }

  const lastCamera=new THREE.Vector3(Infinity,Infinity,Infinity);
  let trunkRange=78;
  function updateTrunks(camera:THREE.PerspectiveCamera) {
    const p=camera.position;
    if (lastCamera.distanceToSquared(p)<16) return;
    lastCamera.copy(p);
    for (const {close,distant,transforms,base} of trunkBatches) {
      close.count=distant.count=0;
      for(let i=0;i<transforms.length;i+=16) {
        const x=transforms[i+12]-p.x,y=transforms[i+13]-p.y,z=transforms[i+14]-p.z;
        const batch=x*x+y*y+z*z<trunkRange*trunkRange?close:distant;
        const j=batch.count++*16;
        for(let k=0;k<16;k++) batch.instanceMatrix.array[j+k]=transforms[i+k];
      }
      close.instanceMatrix.needsUpdate=distant.instanceMatrix.needsUpdate=true;
      if(base) base.count=close.count;
    }
  }

  const cosA = Math.cos(CAMPUS_AXIS_ANGLE);
  const sinA = Math.sin(CAMPUS_AXIS_ANGLE);

  // 1. Ginkgo Grove (银杏林) crisp autumn rows
  for (let gx = -55; gx <= 95; gx += 8.8) {
    for (let gz = -295; gz <= -195; gz += 8.8) {
      const jx = gx + (rng() - 0.5) * 1.4;
      const jz = gz + (rng() - 0.5) * 1.4;
      if (!isBlocked(jx, jz, 3.2)) {
        ginkgoSpots.push({ x: jx, y: 0, z: jz, scale: 0.92 + rng() * 0.34, rotY: rng() * Math.PI * 2, hueJitter: rng() });
      }
    }
  }

  // 2. Ceremonial Red Willow Plaza Golden Ginkgo Avenue + Red Willow Shrubs
  const axisStart: Vec2 = [-305, -177];
  const axisEnd: Vec2 = [-136, -112];
  for (let i = 0; i <= 15; i++) {
    const t = i / 15;
    const ax = axisStart[0] + (axisEnd[0] - axisStart[0]) * t;
    const az = axisStart[1] + (axisEnd[1] - axisStart[1]) * t;
    const px = -sinA;
    const pz = cosA;
    for (const side of [-1, 1] as const) {
      const tx = ax + px * side * 19.5;
      const tz = az + pz * side * 19.5;
      if (!isBlocked(tx, tz, 2.2)) {
        ginkgoSpots.push({ x: tx, y: 0, z: tz, scale: 1.0 + rng() * 0.28, rotY: rng() * Math.PI * 2, hueJitter: rng() });
      }
      const sx = ax + px * side * 15.2;
      const sz = az + pz * side * 15.2;
      if (!isBlocked(sx, sz, 1.5)) {
        shrubSpots.push({ x: sx, y: 0, z: sz, scale: 0.85 + rng() * 0.4, rotY: rng() * Math.PI * 2, hueJitter: rng() });
      }
    }
  }

  // 3. Avenue Trees along major OSM roads
  for (const road of CAMPUS_ROADS) {
    if (road.width < 6.8) continue;
    for (let i = 0; i < road.points.length - 1; i++) {
      const p0 = road.points[i];
      const p1 = road.points[i + 1];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (len < 16) continue;
      const count = Math.floor(len / 17.5);
      const ux = (p1[0] - p0[0]) / len;
      const uz = (p1[1] - p0[1]) / len;
      const nx = -uz;
      const nz = ux;
      const offset = road.width / 2 + 4.4;

      for (let k = 1; k < count; k++) {
        const f = k / count;
        const bx = p0[0] + (p1[0] - p0[0]) * f;
        const bz = p0[1] + (p1[1] - p0[1]) * f;
        if (bx < -435 || bx > 610 || bz < -410 || bz > 530) continue;

        for (const side of [-1, 1] as const) {
          const tx = bx + nx * side * offset;
          const tz = bz + nz * side * offset;
          if (isBlocked(tx, tz, 3.0)) continue;
          if (rng() < 0.65) {
            ginkgoSpots.push({ x: tx, y: 0, z: tz, scale: 0.88 + rng() * 0.34, rotY: rng() * Math.PI * 2, hueJitter: rng() });
          } else {
            pineSpots.push({ x: tx, y: 0, z: tz, scale: 0.88 + rng() * 0.38, rotY: rng() * Math.PI * 2, hueJitter: rng() });
          }
        }
      }
    }
  }

  // 4. Lakeside Weeping Willows & Golden Ginkgos around Yihai Lake + Central Island
  const [lcx, lcz] = YIHAI_LAKE.center;
  for (let i = 0; i < YIHAI_LAKE.outer.length - 1; i++) {
    const p0 = YIHAI_LAKE.outer[i];
    const p1 = YIHAI_LAKE.outer[i + 1];
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const steps = Math.max(1, Math.floor(len / 11.5));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const bx = p0[0] + (p1[0] - p0[0]) * t;
      const bz = p0[1] + (p1[1] - p0[1]) * t;
      const ox = bx - lcx;
      const oz = bz - lcz;
      const olen = Math.hypot(ox, oz) || 1;
      const wx = bx + (ox / olen) * (4.0 + rng() * 3.5);
      const wz = bz + (oz / olen) * (4.0 + rng() * 3.5);
      if (Math.hypot(wx - -274, wz - 214) < 11) continue;
      if (!isBlocked(wx, wz, 2.0)) {
        if (s % 3 === 1) {
          ginkgoSpots.push({ x: wx, y: 0, z: wz, scale: 0.95 + rng() * 0.3, rotY: rng() * Math.PI * 2, hueJitter: rng() });
        } else {
          willowSpots.push({ x: wx, y: 0, z: wz, scale: 0.95 + rng() * 0.38, rotY: rng() * Math.PI * 2, hueJitter: rng() });
        }
      }
    }
  }

  if (YIHAI_LAKE.islands.length > 0) {
    const isl = YIHAI_LAKE.islands[0];
    let ix = 0;
    let iz = 0;
    for (const p of isl) {
      ix += p[0];
      iz += p[1];
    }
    ix /= isl.length;
    iz /= isl.length;
    for (let k = 0; k < 10; k++) {
      const ang = (k / 10) * Math.PI * 2;
      const rad = 2.2 + rng() * 9.0;
      const tx = ix + Math.cos(ang) * rad;
      const tz = iz + Math.sin(ang) * rad;
      if (pointInPolygon(tx, tz, isl)) {
        willowSpots.push({ x: tx, y: 0.65, z: tz, scale: 0.8 + rng() * 0.3, rotY: rng() * Math.PI * 2, hueJitter: rng() });
      }
    }
  }

  // 5. Parkland organic scatter
  for (let attempt = 0; attempt < 920; attempt++) {
    const x = -435 + rng() * 1020;
    const z = -405 + rng() * 930;
    if (isBlocked(x, z, 5.5)) continue;
    const r = rng();
    if (r < 0.44) {
      pineSpots.push({ x, y: 0, z, scale: 0.85 + rng() * 0.45, rotY: rng() * Math.PI * 2, hueJitter: rng() });
    } else if (r < 0.82) {
      ginkgoSpots.push({ x, y: 0, z, scale: 0.85 + rng() * 0.4, rotY: rng() * Math.PI * 2, hueJitter: rng() });
    } else {
      shrubSpots.push({ x, y: 0, z, scale: 0.78 + rng() * 0.5, rotY: rng() * Math.PI * 2, hueJitter: rng() });
    }
  }

  // --- BUILD REALISTIC MULTI-BRANCH + ALPHA-TEST LEAF CLUSTER INSTANCED MESHES ---
  const barkPbr = textures.getBarkPbrSet();
  const barkMat = new THREE.MeshStandardMaterial({
    map: barkPbr.map,
    normalMap: barkPbr.normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughnessMap: barkPbr.roughnessMap,
    roughness: 1.0,
  });
  const whiteWashMat = new THREE.MeshStandardMaterial({
    color: '#D8D2C5',
    roughness: 0.96,
    normalMap: barkPbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
  });

  const dummy = new THREE.Object3D();
  const colTmp = new THREE.Color();

  // A. Autumn Golden Ginkgo Trees (whitewashed lower base + branching bark limbs + 14 crossed alphaTest fan-leaf clusters!)
  if (ginkgoSpots.length > 0) {
    const whiteBaseGeo = new THREE.CylinderGeometry(0.19, 0.25, 1.45, 7);
    whiteBaseGeo.translate(0, 0.725, 0);
    const upperBranchGeo = createBranchingTrunkGeometry(4.6, 0.19, 5, 2.5, 1.4);

    const ginkgoCards: Parameters<typeof createCrossedCanopyCardsGeometry>[0] = [];
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      const tier = k % 3;
      const rad = tier === 2 ? 0.55 : tier === 1 ? 1.55 : 1.95;
      const y = tier === 2 ? 7.35 : tier === 1 ? 5.95 : 4.75;
      const sz = tier === 2 ? 3.2 : tier === 1 ? 3.6 : 3.4;
      ginkgoCards.push({
        x: Math.cos(a) * rad,
        y,
        z: Math.sin(a) * rad,
        w: sz,
        h: sz,
        rx: (k % 2 === 0 ? 0.35 : -0.35),
        ry: a + Math.PI * 0.25,
        rz: (k % 3 - 1) * 0.25,
      });
    }
    const ginkgoCanopyGeo = createCrossedCanopyCardsGeometry(ginkgoCards);
    const { material: ginkgoLeafMat, depthMaterial: ginkgoDepthMat } = createWindSwayFoliageMaterial(
      textures.getFoliageClusterTexture('ginkgo'),
      windUniforms,
      0.16,
      2.2
    );

    const wInst = new THREE.InstancedMesh(whiteBaseGeo, whiteWashMat, ginkgoSpots.length);
    const bInst = new THREE.InstancedMesh(upperBranchGeo, barkMat, ginkgoSpots.length);
    const cInst = new THREE.InstancedMesh(ginkgoCanopyGeo, ginkgoLeafMat, ginkgoSpots.length);
    cInst.customDepthMaterial = ginkgoDepthMat;

    wInst.castShadow = true;
    bInst.castShadow = true;
    cInst.castShadow = false; // Enabled in Ultra only (saves expensive alphaTest depth pass in Balanced/Fast!)
    cInst.receiveShadow = true;
    canopyShadowMeshes.push(cInst);

    const gTints = ['#FFFFFF', '#FFF2CC', '#FFE29A', '#FFEBC0', '#F5D688'];
    ginkgoSpots.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      wInst.setMatrixAt(i, dummy.matrix);
      bInst.setMatrixAt(i, dummy.matrix);
      cInst.setMatrixAt(i, dummy.matrix);
      colTmp.set(gTints[Math.floor(t.hueJitter * gTints.length) % gTints.length]);
      cInst.setColorAt(i, colTmp);
    });
    wInst.instanceMatrix.needsUpdate = true;
    bInst.instanceMatrix.needsUpdate = true;
    cInst.instanceMatrix.needsUpdate = true;
    if (cInst.instanceColor) cInst.instanceColor.needsUpdate = true;
    root.add(wInst, bInst, cInst);
    splitTrunks(bInst,4.6,0.228,wInst);
  }

  // B. Lakeside Weeping Willows (arching branching trunk + domed cascading alphaTest frond umbrella!)
  if (willowSpots.length > 0) {
    const willowTrunkGeo = createBranchingTrunkGeometry(4.4, 0.28, 5, 3.0, 0);
    const willowCards: Parameters<typeof createCrossedCanopyCardsGeometry>[0] = [];
    // Soft drooping outer ring (arched umbrella silhouette)
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const rad = 2.05 + (k % 2) * 0.35;
      willowCards.push({
        x: Math.cos(a) * rad,
        y: 3.95 + (k % 2) * 0.25,
        z: Math.sin(a) * rad,
        w: 3.35,
        h: 4.55,
        rx: 0.26,
        ry: a + Math.PI * 0.5,
        rz: (k % 2 === 0 ? 0.1 : -0.1),
      });
    }
    // Rounded domed top canopy caps (eliminates boxy flat top silhouettes!)
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.4;
      willowCards.push({
        x: Math.cos(a) * 0.95,
        y: 5.85,
        z: Math.sin(a) * 0.95,
        w: 3.6,
        h: 3.2,
        rx: 0.85,
        ry: a,
        rz: 0.15,
      });
    }
    const willowCanopyGeo = createCrossedCanopyCardsGeometry(willowCards);
    const { material: willowLeafMat, depthMaterial: willowDepthMat } = createWindSwayFoliageMaterial(
      textures.getFoliageClusterTexture('willow'),
      windUniforms,
      0.26,
      1.6
    );

    const wtInst = new THREE.InstancedMesh(willowTrunkGeo, barkMat, willowSpots.length);
    const wcInst = new THREE.InstancedMesh(willowCanopyGeo, willowLeafMat, willowSpots.length);
    wcInst.customDepthMaterial = willowDepthMat;
    wtInst.castShadow = true;
    wcInst.castShadow = false;
    wcInst.receiveShadow = true;
    canopyShadowMeshes.push(wcInst);

    const wTints = ['#FFFFFF', '#EEF7DF', '#DCEBC9', '#F5F7DC'];
    willowSpots.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      wtInst.setMatrixAt(i, dummy.matrix);
      wcInst.setMatrixAt(i, dummy.matrix);
      colTmp.set(wTints[Math.floor(t.hueJitter * wTints.length) % wTints.length]);
      wcInst.setColorAt(i, colTmp);
    });
    wtInst.instanceMatrix.needsUpdate = true;
    wcInst.instanceMatrix.needsUpdate = true;
    if (wcInst.instanceColor) wcInst.instanceColor.needsUpdate = true;
    root.add(wtInst, wcInst);
    splitTrunks(wtInst,4.4,0.28);
  }

  // C. Evergreen Northwest Pines (straight branched trunk + tiered alphaTest needle bough sprays)
  if (pineSpots.length > 0) {
    const pineTrunkGeo = createBranchingTrunkGeometry(6.8, 0.22, 4, 1.8, 0);
    const pineCards: Parameters<typeof createCrossedCanopyCardsGeometry>[0] = [];
    const tiers = [
      { y: 3.6, r: 1.5, sz: 3.4, n: 5 },
      { y: 5.5, r: 1.05, sz: 2.8, n: 4 },
      { y: 7.2, r: 0.45, sz: 2.2, n: 3 },
    ];
    for (const tier of tiers) {
      for (let k = 0; k < tier.n; k++) {
        const a = (k / tier.n) * Math.PI * 2 + tier.y;
        pineCards.push({
          x: Math.cos(a) * tier.r,
          y: tier.y,
          z: Math.sin(a) * tier.r,
          w: tier.sz,
          h: tier.sz,
          rx: 0.42,
          ry: a,
          rz: 0,
        });
      }
    }
    const pineCanopyGeo = createCrossedCanopyCardsGeometry(pineCards);
    const { material: pineLeafMat, depthMaterial: pineDepthMat } = createWindSwayFoliageMaterial(
      textures.getFoliageClusterTexture('pine'),
      windUniforms,
      0.08,
      2.6
    );

    const ptInst = new THREE.InstancedMesh(pineTrunkGeo, barkMat, pineSpots.length);
    const pcInst = new THREE.InstancedMesh(pineCanopyGeo, pineLeafMat, pineSpots.length);
    pcInst.customDepthMaterial = pineDepthMat;
    ptInst.castShadow = true;
    pcInst.castShadow = false;
    pcInst.receiveShadow = true;
    canopyShadowMeshes.push(pcInst);

    pineSpots.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      ptInst.setMatrixAt(i, dummy.matrix);
      pcInst.setMatrixAt(i, dummy.matrix);
    });
    ptInst.instanceMatrix.needsUpdate = true;
    pcInst.instanceMatrix.needsUpdate = true;
    root.add(ptInst, pcInst);
    splitTrunks(ptInst,6.8,0.22);
  }

  // D. Red Willow Ornamental Shrubs (feathery alphaTest clusters)
  if (shrubSpots.length > 0) {
    const shrubCards: Parameters<typeof createCrossedCanopyCardsGeometry>[0] = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      shrubCards.push({
        x: Math.cos(a) * 0.45,
        y: 1.05,
        z: Math.sin(a) * 0.45,
        w: 2.35,
        h: 1.95,
        rx: 0.25,
        ry: a,
        rz: 0,
      });
    }
    const shrubGeo = createCrossedCanopyCardsGeometry(shrubCards);
    const { material: shrubMat, depthMaterial: shrubDepth } = createWindSwayFoliageMaterial(
      textures.getFoliageClusterTexture('redWillow'),
      windUniforms,
      0.1,
      0.4
    );

    const shInst = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubSpots.length);
    shInst.customDepthMaterial = shrubDepth;
    shInst.castShadow = false;
    shInst.receiveShadow = true;
    shrubSpots.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      shInst.setMatrixAt(i, dummy.matrix);
    });
    shInst.instanceMatrix.needsUpdate = true;
    root.add(shInst);
  }

  // D2. AAA Zero-Shadow-Cost Dappled Ground Canopy Contact Shadows (1 single Draw Call for ALL trees!)
  // Gives lush woodland depth under Ginkgo Grove & Lakeside Willows at 0.0ms GPU shadow-map overhead!
  const allTreesForShadow: { x: number; y: number; z: number; rad: number }[] = [];
  const treeObstacles: TreeTrunkObstacle[] = [];
  for (const t of ginkgoSpots) {
    allTreesForShadow.push({ x: t.x, y: t.y, z: t.z, rad: 3.3 * t.scale });
    treeObstacles.push({ x: t.x, z: t.z, radius: 0.34 * t.scale });
  }
  for (const t of willowSpots) {
    allTreesForShadow.push({ x: t.x, y: t.y, z: t.z, rad: 3.9 * t.scale });
    treeObstacles.push({ x: t.x, z: t.z, radius: 0.38 * t.scale });
  }
  for (const t of pineSpots) {
    allTreesForShadow.push({ x: t.x, y: t.y, z: t.z, rad: 2.8 * t.scale });
    treeObstacles.push({ x: t.x, z: t.z, radius: 0.34 * t.scale });
  }

  let canopyShadowDiscInst: THREE.InstancedMesh | null = null;
  if (allTreesForShadow.length > 0) {
    const sc = document.createElement('canvas');
    sc.width = 128;
    sc.height = 128;
    const sCtx = sc.getContext('2d')!;
    const sg = sCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
    sg.addColorStop(0, 'rgba(12, 18, 10, 0.56)');
    sg.addColorStop(0.52, 'rgba(14, 20, 12, 0.34)');
    sg.addColorStop(0.82, 'rgba(14, 20, 12, 0.12)');
    sg.addColorStop(1, 'rgba(14, 20, 12, 0)');
    sCtx.fillStyle = sg;
    sCtx.fillRect(0, 0, 128, 128);
    // Add subtle sunlit leaf dapple holes for organic realism
    sCtx.globalCompositeOperation = 'destination-out';
    for (let d = 0; d < 18; d++) {
      const a = (d / 18) * Math.PI * 2;
      const r = 18 + (d % 3) * 12;
      sCtx.fillStyle = 'rgba(0,0,0,0.32)';
      sCtx.beginPath();
      sCtx.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 4 + (d % 4) * 1.6, 0, Math.PI * 2);
      sCtx.fill();
    }
    const shadowDiscTex = new THREE.CanvasTexture(sc);
    shadowDiscTex.needsUpdate = true;

    const discGeo = new THREE.PlaneGeometry(2, 2);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({
      map: shadowDiscTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    canopyShadowDiscInst = new THREE.InstancedMesh(discGeo, discMat, allTreesForShadow.length);
    canopyShadowDiscInst.renderOrder = 1;
    allTreesForShadow.forEach((tr, idx) => {
      // Shift slightly toward SE away from low NNW sunset sun for authentic oblique grounding!
      dummy.position.set(tr.x + 1.1, tr.y + 0.045, tr.z + 1.4);
      dummy.rotation.set(0, idx * 0.7, 0);
      dummy.scale.set(tr.rad, 1, tr.rad * 1.15);
      dummy.updateMatrix();
      canopyShadowDiscInst!.setMatrixAt(idx, dummy.matrix);
    });
    canopyShadowDiscInst.instanceMatrix.needsUpdate = true;
    root.add(canopyShadowDiscInst);
  }

  // E. Drifting Autumn Falling Ginkgo Leaves Particle System (650 delicate life-size golden leaves)
  const leafCount = 650;
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.quadraticCurveTo(-0.08, 0.07, -0.06, 0.14);
  leafShape.lineTo(0, 0.1);
  leafShape.lineTo(0.06, 0.14);
  leafShape.quadraticCurveTo(0.08, 0.07, 0, 0);
  const leafGeo = new THREE.ShapeGeometry(leafShape, 4);
  const leafMat = new THREE.MeshStandardMaterial({
    color: '#F5C438',
    roughness: 0.55,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const fallingLeaves = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
  fallingLeaves.frustumCulled = false;

  interface LeafParticle {
    bx: number;
    bz: number;
    y0: number;
    fallSpeed: number;
    swayAmp: number;
    phase: number;
    spinSpeed: number;
    scale: number;
  }
  const leafParticles: LeafParticle[] = [];
  const leafColPalette = ['#F7CE46', '#E8A822', '#FFE072', '#D98E1A'];

  for (let i = 0; i < leafCount; i++) {
    // Concentrate drifting leaves across Red Willow Plaza, West Gate, Ginkgo Grove & Yihai Lake!
    let bx: number;
    let bz: number;
    const zonePick = i % 3;
    if (zonePick === 0) {
      // Red Willow Plaza & West Gate avenue
      const t = rng();
      bx = -360 + t * 240 + (rng() - 0.5) * 44;
      bz = -195 + t * 90 + (rng() - 0.5) * 44;
    } else if (zonePick === 1) {
      // Ginkgo Grove
      bx = -55 + rng() * 155;
      bz = -295 + rng() * 105;
    } else {
      // Yihai lakeside
      bx = YIHAI_LAKE.center[0] + (rng() - 0.5) * 140;
      bz = YIHAI_LAKE.center[1] + (rng() - 0.5) * 130;
    }

    leafParticles.push({
      bx,
      bz,
      y0: 1.0 + rng() * 11.5,
      fallSpeed: 0.55 + rng() * 0.65,
      swayAmp: 0.8 + rng() * 1.4,
      phase: rng() * Math.PI * 2,
      spinSpeed: 1.2 + rng() * 2.2,
      scale: 0.8 + rng() * 0.65,
    });

    colTmp.set(leafColPalette[i % leafColPalette.length]);
    fallingLeaves.setColorAt(i, colTmp);
  }
  if (fallingLeaves.instanceColor) fallingLeaves.instanceColor.needsUpdate = true;
  root.add(fallingLeaves);

  let baseLeafBudget = 320;
  let leafDensityScale = 1.0;
  let activeLeafCount = 320;
  let lastIndoor = false;

  const syncLeafBudget = () => {
    activeLeafCount = Math.max(80, Math.min(leafCount, Math.round(baseLeafBudget * leafDensityScale)));
    fallingLeaves.count = activeLeafCount;
  };
  syncLeafBudget();

  const update = (elapsed: number, isIndoor: boolean, camera: THREE.PerspectiveCamera) => {
    updateTrunks(camera);
    if (isIndoor) {
      if (!lastIndoor) {
        fallingLeaves.visible = false;
        lastIndoor = true;
      }
      return;
    }
    if (lastIndoor) {
      fallingLeaves.visible = true;
      lastIndoor = false;
    }

    windUniforms.uTime.value = elapsed;

    // Animate gently drifting golden autumn ginkgo leaves (capped to active budget!)
    const maxH = 12.0;
    for (let i = 0; i < activeLeafCount; i++) {
      const lp = leafParticles[i];
      const y = ((lp.y0 - elapsed * lp.fallSpeed) % maxH + maxH) % maxH + 0.08;
      const driftX = Math.sin(elapsed * 0.85 + lp.phase) * lp.swayAmp + (maxH - y) * 0.25;
      const driftZ = Math.cos(elapsed * 0.72 + lp.phase) * lp.swayAmp * 0.75;
      dummy.position.set(lp.bx + driftX, y, lp.bz + driftZ);
      dummy.rotation.set(
        elapsed * lp.spinSpeed + lp.phase,
        elapsed * lp.spinSpeed * 0.7,
        Math.sin(elapsed * 1.6 + lp.phase) * 0.8
      );
      dummy.scale.setScalar(lp.scale);
      dummy.updateMatrix();
      fallingLeaves.setMatrixAt(i, dummy.matrix);
    }
    fallingLeaves.instanceMatrix.needsUpdate = true;
  };

  const setQuality = (tier: QualityTier) => {
    trunkRange=tier==='ultra'?150:tier==='balanced'?78:56;
    lastCamera.x=Infinity;
    const enableCanopyShadow = tier === 'ultra';
    for (const cm of canopyShadowMeshes) {
      cm.castShadow = enableCanopyShadow;
      const mat=cm.material as THREE.MeshStandardMaterial;
      const diffuseOnly=tier!=='ultra';
      if (mat.defines.DIFFUSE_LEAVES!==diffuseOnly) {
        mat.defines.DIFFUSE_LEAVES=diffuseOnly;
        mat.needsUpdate=true;
      }
    }
    if (canopyShadowDiscInst) {
      // In Ultra mode real alphaTest canopy shadows handle full shadowing; Balanced/Fast use zero-cost dappled ground discs!
      canopyShadowDiscInst.visible = !enableCanopyShadow;
    }
    baseLeafBudget = tier === 'ultra' ? 540 : tier === 'balanced' ? 300 : 140;
    syncLeafBudget();
  };

  const setLeafDensityScale = (scale: number) => {
    leafDensityScale = Math.max(0.35, Math.min(1.0, scale));
    syncLeafBudget();
  };

  return { group: root, treeObstacles, update, setQuality, setLeafDensityScale };
}
