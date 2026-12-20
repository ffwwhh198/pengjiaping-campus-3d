import * as THREE from 'three';
import {
  CAMPUS_AXIS_ANGLE,
  CAMPUS_ROADS,
  WEST_GATE_POS,
  YIHAI_LAKE,
  type Vec2,
} from '../data/campusData';
import type { OBBCollider } from '../buildings/CollisionTypes';
import type { TextureFactory } from '../buildings/TextureFactory';
import { mergeStaticGroupByMaterial } from '../utils/staticBatchMerge';

export interface StreetFurnitureResult {
  group: THREE.Group;
  colliders: OBBCollider[];
  lampPositions: [number, number][];
  updateLights: (cameraPos: THREE.Vector3, lampIntensity: number, isIndoor: boolean, budget: number) => void;
}

interface LampSpot {
  x: number;
  z: number;
  rotY: number;
  bulbPos: THREE.Vector3;
}

/**
 * Builds instanced campus street lamps (with glowing night bulb halos + dynamic nearest-8
 * PointLight pool for crisp night illumination at 60 FPS), lakeside & avenue benches,
 * the iconic "1919 · 兰理工" Red Willow Plaza commemorative sculpture, and campus wayfinding signs.
 */
export function buildStreetFurniture(textures: TextureFactory): StreetFurnitureResult {
  const root = new THREE.Group();
  root.name = 'StreetFurniture';

  const lampSpots: LampSpot[] = [];
  const benchSpots: { x: number; z: number; rotY: number }[] = [];

  const cosA = Math.cos(CAMPUS_AXIS_ANGLE);
  const sinA = Math.sin(CAMPUS_AXIS_ANGLE);
  const perpX = -sinA;
  const perpZ = cosA;

  // 1. Ceremonial Red Willow Plaza Street Lamps & Park Benches (West Gate -> Wendingtang)
  const axisStart: Vec2 = [-312, -180];
  const axisEnd: Vec2 = [-130, -109];
  const lampPairs = 9;
  for (let i = 0; i <= lampPairs; i++) {
    const t = i / lampPairs;
    const ax = axisStart[0] + (axisEnd[0] - axisStart[0]) * t;
    const az = axisStart[1] + (axisEnd[1] - axisStart[1]) * t;

    for (const side of [-1, 1] as const) {
      const lx = ax + perpX * side * 12.2;
      const lz = az + perpZ * side * 12.2;
      const rotY = Math.atan2(-perpX * side, -perpZ * side);
      lampSpots.push({
        x: lx,
        z: lz,
        rotY,
        bulbPos: new THREE.Vector3(lx - perpX * side * 1.15, 6.3, lz - perpZ * side * 1.15),
      });

      if (i % 2 === 1) {
        benchSpots.push({
          x: ax + perpX * side * 9.8,
          z: az + perpZ * side * 9.8,
          rotY,
        });
      }
    }
  }

  // 2. Street Lamps along major OSM campus roads
  const minDistSq = 28 * 28;
  const canPlaceLamp = (x: number, z: number) => {
    if (x < -420 || x > 590 || z < -395 || z > 520) return false;
    if (Math.hypot(x - YIHAI_LAKE.center[0], z - YIHAI_LAKE.center[1]) < 48) return false;
    for (const existing of lampSpots) {
      const dx = existing.x - x;
      const dz = existing.z - z;
      if (dx * dx + dz * dz < minDistSq) return false;
    }
    return true;
  };

  for (const road of CAMPUS_ROADS) {
    if (road.width < 6.8 || lampSpots.length >= 135) continue;
    for (let i = 0; i < road.points.length - 1; i++) {
      if (lampSpots.length >= 135) break;
      const p0 = road.points[i];
      const p1 = road.points[i + 1];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (len < 22) continue;
      const steps = Math.floor(len / 34);
      const ux = (p1[0] - p0[0]) / len;
      const uz = (p1[1] - p0[1]) / len;
      const nx = -uz;
      const nz = ux;
      const side = i % 2 === 0 ? 1 : -1;
      const off = road.width / 2 + 1.25;

      for (let s = 0; s <= steps; s++) {
        if (lampSpots.length >= 135) break;
        const f = steps > 0 ? s / steps : 0.5;
        const lx = p0[0] + (p1[0] - p0[0]) * f + nx * side * off;
        const lz = p0[1] + (p1[1] - p0[1]) * f + nz * side * off;
        if (!canPlaceLamp(lx, lz)) continue;
        const rotY = Math.atan2(-nx * side, -nz * side);
        lampSpots.push({
          x: lx,
          z: lz,
          rotY,
          bulbPos: new THREE.Vector3(lx - nx * side * 1.15, 6.3, lz - nz * side * 1.15),
        });
      }
    }
  }

  // 3. Yihai Lakeside Lamps & Scenic Benches (matching 07_yihai_lakeside.png)
  const [lcx, lcz] = YIHAI_LAKE.center;
  for (let i = 0; i < YIHAI_LAKE.outer.length - 1; i += 3) {
    const pt = YIHAI_LAKE.outer[i];
    const ox = pt[0] - lcx;
    const oz = pt[1] - lcz;
    const len = Math.hypot(ox, oz) || 1;
    const bx = pt[0] + (ox / len) * 4.5;
    const bz = pt[1] + (oz / len) * 4.5;
    const faceLakeRot = Math.atan2(-ox, -oz);
    benchSpots.push({ x: bx, z: bz, rotY: faceLakeRot });

    if (i % 6 === 0 && lampSpots.length < 150) {
      const lx = pt[0] + (ox / len) * 6.2;
      const lz = pt[1] + (oz / len) * 6.2;
      lampSpots.push({
        x: lx,
        z: lz,
        rotY: faceLakeRot,
        bulbPos: new THREE.Vector3(lx - (ox / len) * 1.0, 6.3, lz - (oz / len) * 1.0),
      });
    }
  }

  // --- BUILD INSTANCED STREET LAMPS ---
  const poleMat = new THREE.MeshStandardMaterial({
    color: '#2B313B',
    roughness: 0.45,
    metalness: 0.72,
  });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: '#FFF4DC',
    emissive: new THREE.Color('#FFBE64'),
    emissiveIntensity: 0.5,
    roughness: 0.2,
  });

  const poleGeo = new THREE.CylinderGeometry(0.08, 0.14, 6.5, 7);
  poleGeo.translate(0, 3.25, 0);
  const armGeo = new THREE.BoxGeometry(0.1, 0.1, 1.45);
  armGeo.translate(0, 6.45, 0.65);
  const bulbGeo = new THREE.SphereGeometry(0.26, 8, 6);
  bulbGeo.scale(1.15, 0.72, 1.4);
  bulbGeo.translate(0, 6.32, 1.25);

  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampSpots.length);
  const armInst = new THREE.InstancedMesh(armGeo, poleMat, lampSpots.length);
  const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, lampSpots.length);
  poleInst.castShadow = true;

  const dummy = new THREE.Object3D();
  lampSpots.forEach((l, i) => {
    dummy.position.set(l.x, 0, l.z);
    dummy.rotation.set(0, l.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);
    armInst.setMatrixAt(i, dummy.matrix);
    bulbInst.setMatrixAt(i, dummy.matrix);
  });
  poleInst.instanceMatrix.needsUpdate = true;
  armInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  root.add(poleInst, armInst, bulbInst);

  // Single-Draw-Call GPU Points cloud for all 150 warm streetlamp glow halos (replaces 150 Sprites -> 1 DC!)
  const haloTex = textures.getGlowSpriteTexture('#FFF2C8', '#FF9F38');
  const haloPositions = new Float32Array(lampSpots.length * 3);
  for (let i = 0; i < lampSpots.length; i++) {
    const bp = lampSpots[i].bulbPos;
    haloPositions[i * 3] = bp.x;
    haloPositions[i * 3 + 1] = bp.y;
    haloPositions[i * 3 + 2] = bp.z;
  }
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPositions, 3));
  const haloMat = new THREE.PointsMaterial({
    map: haloTex,
    color: '#FFC870',
    size: 4.4,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const haloPoints = new THREE.Points(haloGeo, haloMat);
  haloPoints.frustumCulled = false;
  root.add(haloPoints);

  // Dynamic Nearest-8 PointLight Pool for true localized night pools of warm light at 60 FPS!
  const poolSize = 8;
  const pointLightPool: THREE.PointLight[] = [];
  for (let i = 0; i < poolSize; i++) {
    const pl = new THREE.PointLight('#FFB960', 0, 48, 1.6);
    pl.castShadow = false;
    root.add(pl);
    pointLightPool.push(pl);
  }

  // --- BUILD INSTANCED PARK BENCHES ---
  if (benchSpots.length > 0) {
    const woodMat = new THREE.MeshStandardMaterial({ color: '#8A5430', roughness: 0.8 });
    const legMat = new THREE.MeshStandardMaterial({ color: '#22262C', roughness: 0.5, metalness: 0.65 });

    const seatGeo = new THREE.BoxGeometry(1.9, 0.1, 0.52);
    seatGeo.translate(0, 0.48, 0);
    const backGeo = new THREE.BoxGeometry(1.9, 0.42, 0.08);
    backGeo.translate(0, 0.82, -0.24);
    const legsGeo = new THREE.BoxGeometry(1.72, 0.48, 0.48);
    legsGeo.translate(0, 0.24, 0);

    const seatInst = new THREE.InstancedMesh(seatGeo, woodMat, benchSpots.length);
    const backInst = new THREE.InstancedMesh(backGeo, woodMat, benchSpots.length);
    const legInst = new THREE.InstancedMesh(legsGeo, legMat, benchSpots.length);
    seatInst.castShadow = false;
    backInst.castShadow = false;

    benchSpots.forEach((b, i) => {
      dummy.position.set(b.x, 0, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      seatInst.setMatrixAt(i, dummy.matrix);
      backInst.setMatrixAt(i, dummy.matrix);
      legInst.setMatrixAt(i, dummy.matrix);
    });
    seatInst.instanceMatrix.needsUpdate = true;
    backInst.instanceMatrix.needsUpdate = true;
    legInst.instanceMatrix.needsUpdate = true;
    root.add(seatInst, backInst, legInst);
  }

  // --- 4. Red Willow Plaza Commemorative "1919 · 兰理工" Red Sculpture (matching real photo!) ---
  const monument = new THREE.Group();
  monument.position.set(WEST_GATE_POS[0] + cosA * 42, 0, WEST_GATE_POS[1] + sinA * 42);
  monument.rotation.y = Math.atan2(-cosA, -sinA);

  const graniteMat = new THREE.MeshStandardMaterial({ color: '#D0C9BF', roughness: 0.78 });
  const crimsonMat = new THREE.MeshStandardMaterial({
    color: '#B8272F',
    roughness: 0.38,
    metalness: 0.22,
    emissive: new THREE.Color('#661116'),
    emissiveIntensity: 0.25,
  });

  const baseStep = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.55, 3.0), graniteMat);
  baseStep.position.y = 0.27;
  baseStep.receiveShadow = true;
  baseStep.castShadow = true;
  monument.add(baseStep);

  const plaqueBlock = new THREE.Mesh(new THREE.BoxGeometry(8.2, 2.35, 0.72), crimsonMat);
  plaqueBlock.position.y = 1.72;
  plaqueBlock.castShadow = true;
  monument.add(plaqueBlock);

  const mottoTex = textures.createSignTexture({
    title: '奋进求是 · 1919',
    subtitle: '红 柳 精 神 · 兰 州 理 工 大 学',
    bgColor: '#AE232B',
    textColor: '#F9DC8A',
    subColor: '#FDECC2',
    borderColor: '#E5BE67',
    width: 1024,
    height: 280,
  });
  const mottoMat = new THREE.MeshStandardMaterial({
    map: mottoTex,
    roughness: 0.35,
    emissive: new THREE.Color('#FFD07A'),
    emissiveMap: mottoTex,
    emissiveIntensity: 0.35,
  });
  textures.emissiveWindowMaterials.push({ mat: mottoMat, baseScale: 0.7 });

  const mottoFront = new THREE.Mesh(new THREE.PlaneGeometry(7.9, 2.15), mottoMat);
  mottoFront.position.set(0, 1.72, 0.38);
  monument.add(mottoFront);
  const mottoBack = new THREE.Mesh(new THREE.PlaneGeometry(7.9, 2.15), mottoMat);
  mottoBack.position.set(0, 1.72, -0.38);
  mottoBack.rotation.y = Math.PI;
  monument.add(mottoBack);
  root.add(monument);

  // --- 5. Campus Wayfinding Signposts (校内指路牌) at key intersections ---
  const wayfindingList: { pos: Vec2; rotY: number; title: string; subtitle: string }[] = [
    { pos: [-260, -148], rotY: -0.9, title: '← 集贤楼 · 银杏林', subtitle: '问鼎堂 ↑   观成楼 · 宜海 →' },
    { pos: [-148, -96], rotY: -1.1, title: '问鼎堂（图书馆）', subtitle: '← 北村广场   南村 · 裕香楼 →' },
    { pos: [-262, 195], rotY: 0.6, title: '宜海景区 · 亲水栈道', subtitle: '← 格致楼   西区标准田径场 →' },
    { pos: [115, -14], rotY: -1.1, title: '大学生活动中心 ↑', subtitle: '← 北村公寓   舒卷楼东区 →' },
    { pos: [396, 36], rotY: -1.2, title: '舒卷楼教学群', subtitle: '← 活动中心   东区田径场 →' },
  ];

  // Pack all 5 wayfinding signboards into ONE single 512x1024 vertical Texture Atlas (5 DC -> 1 DC!)
  const wfCanvas = document.createElement('canvas');
  wfCanvas.width = 512;
  wfCanvas.height = 1024;
  const wfCtx = wfCanvas.getContext('2d')!;
  const wfRows = wayfindingList.length;
  const wfRowH = wfCanvas.height / wfRows;
  wayfindingList.forEach((wf, idx) => {
    const y0 = idx * wfRowH;
    wfCtx.fillStyle = '#1B365D';
    wfCtx.fillRect(0, y0, wfCanvas.width, wfRowH);
    wfCtx.strokeStyle = '#D4AF37';
    wfCtx.lineWidth = 6;
    wfCtx.strokeRect(6, y0 + 6, wfCanvas.width - 12, wfRowH - 12);
    wfCtx.textAlign = 'center';
    wfCtx.textBaseline = 'middle';
    wfCtx.font = '700 38px "Noto Serif SC", "Microsoft YaHei", serif';
    wfCtx.fillStyle = '#F8FAFC';
    wfCtx.fillText(wf.title, wfCanvas.width / 2, y0 + wfRowH * 0.38);
    wfCtx.font = '600 22px "Microsoft YaHei", sans-serif';
    wfCtx.fillStyle = '#F6D379';
    wfCtx.fillText(wf.subtitle, wfCanvas.width / 2, y0 + wfRowH * 0.74);
  });
  const wfAtlasTex = new THREE.CanvasTexture(wfCanvas);
  wfAtlasTex.colorSpace = THREE.SRGBColorSpace;
  wfAtlasTex.generateMipmaps = true;
  wfAtlasTex.minFilter = THREE.LinearMipmapLinearFilter;
  wfAtlasTex.needsUpdate = true;
  const wfAtlasMat = new THREE.MeshStandardMaterial({
    map: wfAtlasTex,
    roughness: 0.45,
    emissive: new THREE.Color('#BBD4FF'),
    emissiveMap: wfAtlasTex,
    emissiveIntensity: 0.2,
  });
  textures.emissiveWindowMaterials.push({ mat: wfAtlasMat, baseScale: 0.55 });

  wayfindingList.forEach((wf, idx) => {
    const sg = new THREE.Group();
    sg.position.set(wf.pos[0], 0, wf.pos[1]);
    sg.rotation.y = wf.rotY;

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.8, 0.24), poleMat);
    post.position.y = 1.4;
    post.castShadow = false;
    sg.add(post);

    const board = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.96, 0.14), poleMat);
    board.position.set(0, 2.35, 0);
    board.castShadow = false;
    sg.add(board);

    const v1 = 1 - idx / wfRows;
    const v0 = 1 - (idx + 1) / wfRows;
    const makeSignPlane = () => {
      const pg = new THREE.PlaneGeometry(2.42, 0.9);
      const uv = pg.attributes.uv;
      for (let u = 0; u < uv.count; u++) {
        uv.setY(u, v0 + uv.getY(u) * (v1 - v0));
      }
      uv.needsUpdate = true;
      return pg;
    };

    const faceF = new THREE.Mesh(makeSignPlane(), wfAtlasMat);
    faceF.position.set(0, 2.35, 0.08);
    sg.add(faceF);
    const faceB = new THREE.Mesh(makeSignPlane(), wfAtlasMat);
    faceB.position.set(0, 2.35, -0.08);
    faceB.rotation.y = Math.PI;
    sg.add(faceB);

    root.add(sg);
  });

  // Merge static monument & wayfinding signposts by material (~28 DC -> ~8 DC!)
  mergeStaticGroupByMaterial(root);

  // Reusable scratch buffer for sorting nearest lamps (throttled: only re-sorts when player moves >2.5m!)
  const distScratch = lampSpots.map((_, idx) => ({ idx, d2: 0 }));
  let lastSortX = 1e9;
  let lastSortZ = 1e9;
  let lastLampIntensity = -1;
  let lastIndoor = false;

  let lastBudget=-1;
  const updateLights = (cameraPos: THREE.Vector3, lampIntensity: number, isIndoor:boolean, budget:number) => {
    const changed=budget!==lastBudget;
    if(changed) {
      for(let k=0;k<poolSize;k++) pointLightPool[k].visible=k<budget;
      lastBudget=budget;
    }
    const isLit = lampIntensity > 0.04 && !isIndoor;
    bulbMat.emissiveIntensity = isLit ? 0.4 + lampIntensity * 1.9 : 0.0;
    haloPoints.visible = isLit;
    haloMat.opacity = Math.min(0.88, lampIntensity * 0.65);

    if (!isLit) {
      if (lastLampIntensity !== 0 || lastIndoor !== isIndoor) {
        for (const pl of pointLightPool) pl.intensity=0;
        lastLampIntensity = 0;
        lastIndoor = isIndoor;
      }
      return;
    }

    const movedSq = (cameraPos.x - lastSortX) ** 2 + (cameraPos.z - lastSortZ) ** 2;
    if (!changed && movedSq < 6.25 && Math.abs(lampIntensity - lastLampIntensity) < 0.01 && lastIndoor === isIndoor) {
      return;
    }
    lastSortX = cameraPos.x;
    lastSortZ = cameraPos.z;
    lastLampIntensity = lampIntensity;
    lastIndoor = isIndoor;

    // Keep the lamp meshes and halos at all distances, light only the nearest pools.
    for (let i = 0; i < lampSpots.length; i++) {
      const bp = lampSpots[i].bulbPos;
      const dx = bp.x - cameraPos.x;
      const dz = bp.z - cameraPos.z;
      distScratch[i].idx = i;
      distScratch[i].d2 = dx * dx + dz * dz;
    }
    distScratch.sort((a, b) => a.d2 - b.d2);

    const intensityVal = lampIntensity * 34;
    for (let k = 0; k < budget; k++) {
      const lamp = lampSpots[distScratch[k].idx];
      const pl = pointLightPool[k];
      pl.position.set(lamp.bulbPos.x, 5.9, lamp.bulbPos.z);
      pl.intensity = intensityVal;
    }
  };

  const colliders: OBBCollider[] = [
    // Solid OBB collider for "奋进求是·1919" Red Willow Plaza Commemorative Sculpture (zero walking through!)
    {
      kind: 'obb',
      id: 'red_willow_1919_monument',
      cx: WEST_GATE_POS[0] + cosA * 42,
      cz: WEST_GATE_POS[1] + sinA * 42,
      halfW: 4.9,
      halfD: 1.65,
      angle: -Math.atan2(-cosA, -sinA),
      maxY: 3.2,
    },
  ];
  const lampPositions: [number, number][] = lampSpots.map((l) => [l.x, l.z]);

  return { group: root, colliders, lampPositions, updateLights };
}
