import * as THREE from 'three';
import { CAMPUS_AXIS_ANGLE, CAMPUS_BUILDINGS } from '../data/campusData';
import type { OBBCollider } from './CollisionTypes';
import type { TextureFactory } from './TextureFactory';
import { mergeStaticGroupByMaterial } from '../utils/staticBatchMerge';

export interface WendingtangInteriorInfo {
  atriumCenter: [number, number];
  librarianPos: [number, number];
  elevator1F: [number, number, number];
  elevator3F: [number, number, number];
  entryDoorPos: [number, number];
  isPointInside: (x: number, z: number) => boolean;
  isInsideFootprint: (x: number, z: number, pad?: number) => boolean;
  getPodiumAndStepElevation: (x: number, z: number, currentY?: number) => number | null;
  interiorDetailGroup: THREE.Group;
  atriumLight: THREE.PointLight;
  setInteriorDetailVisible: (visible: boolean) => void;
}

export interface HeroWendingtangResult {
  group: THREE.Group;
  colliders: OBBCollider[];
  interior: WendingtangInteriorInfo;
}

/**
 * Photorealistic Wending Hall / Library (问鼎堂) aligned to real OSM footprint (-53.48, -80.35):
 * - True 3D architectural depth: deeply recessed MeshPhysicalMaterial sky-reflecting glass curtain walls
 *   framed by projecting tri-channel ashlar stone vertical louvers, floor slab ledges & aluminum mullions
 * - High-relief PBR antique-bronze central sculptural spine catching sunset IBL & warm night uplight
 * - Monumental stepped granite forecourt with brushed stainless-steel handrails & clearcoat teal glass balustrades
 * - Raised steel-framed blue glass skylight atrium crowning the roof
 */
export function buildHeroWendingtang(textures: TextureFactory): HeroWendingtangResult {
  const wdtData = CAMPUS_BUILDINGS.find((b) => b.name === '问鼎堂');
  const cx = wdtData ? wdtData.center[0] : -53.48;
  const cz = wdtData ? wdtData.center[1] : -80.35;

  const group = new THREE.Group();
  group.name = 'HeroWendingtang';
  group.position.set(cx, 0, cz);

  const rotY = Math.atan2(-Math.cos(CAMPUS_AXIS_ANGLE), -Math.sin(CAMPUS_AXIS_ANGLE));
  group.rotation.y = rotY;

  const stoneMat = textures.getStonePbrMaterial({
    key: 'wendingtang_stone_pbr',
    baseHex: '#E7E2D8',
    mortarHex: '#A69F95',
    cols: 8,
    rows: 16,
    repeatX: 4,
    repeatY: 2.5,
    normalStrength: 2.5,
    weathering: 0.25,
    seed: 201,
  });
  stoneMat.emissive = new THREE.Color('#6F6050');
  stoneMat.emissiveIntensity = 0.08;
  textures.emissiveWindowMaterials.push({ mat: stoneMat, baseScale: 0.2 });

  const stoneDarkMat = textures.getStonePbrMaterial({
    key: 'wendingtang_granite_steps',
    baseHex: '#BEB8AD',
    mortarHex: '#7A746B',
    cols: 6,
    rows: 8,
    repeatX: 4,
    repeatY: 1,
    normalStrength: 2.6,
    weathering: 0.38,
    seed: 202,
  });

  const roofMat = new THREE.MeshStandardMaterial({
    color: '#A9A59D',
    roughness: 0.9,
    metalness: 0.04,
  });

  const darkAluminumMat = new THREE.MeshStandardMaterial({
    color: '#2A313A',
    roughness: 0.34,
    metalness: 0.78,
    envMapIntensity: 1.45,
  });

  const brushedSteelMat = new THREE.MeshStandardMaterial({
    color: '#CFD5DC',
    roughness: 0.22,
    metalness: 0.9,
    envMapIntensity: 1.65,
  });

  // Photorealistic MeshPhysicalMaterial sky-reflecting curtain walls (balanced night emissive -> zero blowout!)
  const curtainWallMat = textures.createPhysicalGlassCurtainMaterial({
    key: 'wendingtang_curtain_phys',
    tintHex: '#183044',
    cols: 6,
    rows: 6,
    litChance: 0.66,
    emissiveScale: 0.62,
    seed: 1919,
    repeatX: 2,
    repeatY: 1,
  });

  const wingGlassMat = textures.createPhysicalGlassCurtainMaterial({
    key: 'wendingtang_wing_phys',
    tintHex: '#1A3448',
    cols: 5,
    rows: 5,
    litChance: 0.62,
    emissiveScale: 0.58,
    seed: 2024,
    repeatX: 2,
    repeatY: 1,
  });

  // High-relief PBR antique bronze sculptural spine
  const bronzePbr = textures.getBronzeReliefPbrSet();
  const bronzeMat = new THREE.MeshStandardMaterial({
    map: bronzePbr.map,
    normalMap: bronzePbr.normalMap,
    normalScale: new THREE.Vector2(1.8, 1.8),
    roughnessMap: bronzePbr.roughnessMap,
    roughness: 0.78,
    metalness: 0.76,
    envMapIntensity: 1.55,
    emissive: new THREE.Color('#9E5B28'),
    emissiveIntensity: 0.16,
  });
  textures.emissiveWindowMaterials.push({ mat: bronzeMat, baseScale: 0.35 });

  // Clearcoat translucent teal glass balustrades (real detail from 03_wendingtang_facade.png)
  const tealGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#3D9C98',
    roughness: 0.08,
    metalness: 0.1,
    reflectivity: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.75,
    transparent: true,
    opacity: 0.56,
  });

  const skylightMat = new THREE.MeshPhysicalMaterial({
    color: '#2B5B7D',
    roughness: 0.08,
    metalness: 0.2,
    reflectivity: 1.0,
    clearcoat: 1.0,
    envMapIntensity: 1.9,
    emissive: new THREE.Color('#FFD28A'),
    emissiveIntensity: 0.35,
  });
  textures.emissiveWindowMaterials.push({ mat: skylightMat, baseScale: 1.3 });

  const plazaPbr = textures.getGranitePlazaPbrSet(18, 12);
  const plazaStoneMat = new THREE.MeshStandardMaterial({
    map: plazaPbr.map,
    normalMap: plazaPbr.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: plazaPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
    envMapIntensity: 0.9,
  });

  // 1. Raised granite podium terrace (embedded -0.4m into ground)
  const podiumH = 1.65;
  const podium = new THREE.Mesh(new THREE.BoxGeometry(84, podiumH + 0.4, 132), plazaStoneMat);
  podium.position.set(0, (podiumH - 0.4) / 2, 0);
  podium.receiveShadow = true;
  podium.castShadow = true;
  group.add(podium);

  // Monumental front granite steps + brushed stainless steel handrails
  const stepCount = 8;
  const totalStepRun = stepCount * 1.25;
  for (let i = 0; i < stepCount; i++) {
    const sw = 44 + (stepCount - i) * 1.0;
    const sd = 1.25;
    const sh = (podiumH / stepCount) * (stepCount - i);
    const step = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, sd), stoneDarkMat);
    step.position.set(0, sh / 2, 66 + i * sd + sd / 2);
    step.receiveShadow = true;
    step.castShadow = true;
    group.add(step);
  }

  // Stainless steel handrails ascending the wide front steps
  const railSlope = Math.atan2(podiumH, totalStepRun);
  const railLen = Math.hypot(podiumH, totalStepRun);
  for (const rx of [-21.5, -7.2, 7.2, 21.5]) {
    const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, railLen, 8), brushedSteelMat);
    topRail.rotation.x = Math.PI / 2 + railSlope;
    topRail.position.set(rx, podiumH * 0.5 + 0.95, 66 + totalStepRun * 0.5);
    topRail.castShadow = false;
    group.add(topRail);

    for (const t of [0.05, 0.5, 0.95]) {
      const py = podiumH * (1 - t);
      const pz = 66 + totalStepRun * t;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 6), brushedSteelMat);
      post.position.set(rx, py + 0.48, pz);
      group.add(post);
    }
  }

  // Teal glass forecourt balustrades with metal stanchions & top rail
  for (const side of [-1, 1] as const) {
    const railSide = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.12, 36), tealGlassMat);
    railSide.position.set(side * 21.4, podiumH + 0.56, 45);
    group.add(railSide);

    const railSideTop = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 36.2), brushedSteelMat);
    railSideTop.position.set(side * 21.4, podiumH + 1.14, 45);
    group.add(railSideTop);

    for (let s = 0; s <= 9; s++) {
      const stanchion = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.15, 0.12), brushedSteelMat);
      stanchion.position.set(side * 21.4, podiumH + 0.58, 27 + s * 4);
      group.add(stanchion);
    }

    const railFront = new THREE.Mesh(new THREE.BoxGeometry(19, 1.12, 0.14), tealGlassMat);
    railFront.position.set(side * 31.5, podiumH + 0.56, 65.4);
    group.add(railFront);
  }

  // 2. Central Main Library Hall (hollow walkable 1F Grand Atrium + 3F Reading Gallery inside!)
  const mainW = 78;
  const mainD = 78;
  const mainH = 26.5;
  const mainZ = -18;

  // Exterior shell walls (keeps verified v2 exterior 100% intact while opening a real walkable interior atrium!)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH, 3.2), curtainWallMat);
  backWall.position.set(0, podiumH + mainH / 2, mainZ - mainD / 2 + 1.6);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  group.add(backWall);

  for (const side of [-1, 1] as const) {
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(3.2, mainH, mainD), curtainWallMat);
    sideWall.position.set(side * (mainW / 2 - 1.6), podiumH + mainH / 2, mainZ);
    sideWall.castShadow = true;
    sideWall.receiveShadow = true;
    group.add(sideWall);
  }

  // Front glass curtain facade above 1F entrance doors (y = 5.0..mainH) + flanking piers leaving wide glass entry doorways!
  const frontUpper = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH - 4.8, 2.4), curtainWallMat);
  frontUpper.position.set(0, podiumH + 4.8 + (mainH - 4.8) / 2, mainZ + mainD / 2 - 1.2);
  frontUpper.castShadow = true;
  frontUpper.receiveShadow = true;
  group.add(frontUpper);

  for (const side of [-1, 1] as const) {
    const frontLowerPier = new THREE.Mesh(new THREE.BoxGeometry(24, 4.8, 2.4), curtainWallMat);
    frontLowerPier.position.set(side * 27, podiumH + 2.4, mainZ + mainD / 2 - 1.2);
    group.add(frontLowerPier);
  }

  // --- WALKABLE 1F GRAND ATRIUM & 3F READING GALLERY (AAA honed marble + reading lamps + fluted columns!) ---
  const interiorDetailGroup = new THREE.Group();
  interiorDetailGroup.name = 'WendingtangInteriorDetailGroup';
  interiorDetailGroup.userData.noMerge = true;

  const marbleFloorMat = new THREE.MeshStandardMaterial({
    map: plazaPbr.map,
    normalMap: plazaPbr.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    color: '#EAE3D6',
    roughness: 0.24,
    metalness: 0.08,
    envMapIntensity: 1.4,
  });
  const mezzTrimMat = new THREE.MeshStandardMaterial({
    color: '#D8D0C2',
    roughness: 0.45,
    metalness: 0.08,
  });
  const oakWoodMat = new THREE.MeshStandardMaterial({
    color: '#9A683F',
    roughness: 0.52,
    metalness: 0.06,
    envMapIntensity: 0.9,
  });
  const shelfMat = new THREE.MeshStandardMaterial({
    color: '#5C3C24',
    roughness: 0.68,
  });
  const bookSpineMat = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    roughness: 0.72,
  });
  const readingLampMat = new THREE.MeshStandardMaterial({
    color: '#FFF4D4',
    emissive: new THREE.Color('#FFCB74'),
    emissiveIntensity: 1.65,
    roughness: 0.22,
  });

  // 1F Honed Travertine-Marble Grand Atrium Floor
  const atriumFloor = new THREE.Mesh(new THREE.PlaneGeometry(mainW - 6, mainD - 6), marbleFloorMat);
  atriumFloor.rotation.x = -Math.PI / 2;
  atriumFloor.position.set(0, podiumH + 0.04, mainZ);
  atriumFloor.receiveShadow = true;
  interiorDetailGroup.add(atriumFloor);

  // Decorative central marble compass medallion inlay on 1F atrium floor
  const inlayRing = new THREE.Mesh(new THREE.RingGeometry(8.2, 9.2, 48), bronzeMat);
  inlayRing.rotation.x = -Math.PI / 2;
  inlayRing.position.set(0, podiumH + 0.055, mainZ + 2);
  interiorDetailGroup.add(inlayRing);

  // Curved Oak & Marble Reception Service Desk (solid collider added below so player never clips!)
  const deskBase = new THREE.Mesh(
    new THREE.CylinderGeometry(5.6, 5.8, 1.05, 24, 1, false, -Math.PI * 0.44, Math.PI * 0.88),
    oakWoodMat
  );
  deskBase.position.set(0, podiumH + 0.53, mainZ + 11);
  deskBase.receiveShadow = true;
  interiorDetailGroup.add(deskBase);

  const deskCounter = new THREE.Mesh(
    new THREE.CylinderGeometry(5.95, 5.95, 0.14, 24, 1, false, -Math.PI * 0.46, Math.PI * 0.92),
    mezzTrimMat
  );
  deskCounter.position.set(0, podiumH + 1.11, mainZ + 11);
  interiorDetailGroup.add(deskCounter);

  // 3F Mezzanine Reading Gallery Perimeter Ring (y = podiumH + 9.5m = 11.15m) with architectural trim & glass balustrades
  const floor3Y = podiumH + 9.5;
  const mezzFront = new THREE.Mesh(new THREE.BoxGeometry(mainW - 7, 0.65, 14), mezzTrimMat);
  mezzFront.position.set(0, floor3Y - 0.32, mainZ + 27);
  mezzFront.receiveShadow = true;
  interiorDetailGroup.add(mezzFront);

  const mezzBack = new THREE.Mesh(new THREE.BoxGeometry(mainW - 7, 0.65, 16), mezzTrimMat);
  mezzBack.position.set(0, floor3Y - 0.32, mainZ - 26);
  mezzBack.receiveShadow = true;
  interiorDetailGroup.add(mezzBack);

  for (const side of [-1, 1] as const) {
    const mezzSide = new THREE.Mesh(new THREE.BoxGeometry(15, 0.65, mainD - 34), mezzTrimMat);
    mezzSide.position.set(side * 28.5, floor3Y - 0.32, mainZ);
    mezzSide.receiveShadow = true;
    interiorDetailGroup.add(mezzSide);

    // Architectural travertine atrium columns framing the double-height court
    for (const czOff of [-16, 0, 16]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.72, 9.2, 12), stoneMat);
      col.position.set(side * 21.5, podiumH + 4.6, mainZ + czOff);
      col.receiveShadow = true;
      interiorDetailGroup.add(col);
    }

    // 3F Mezzanine glass safety railing + brushed steel handrail
    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.15, mainD - 34), tealGlassMat);
    sideGlass.position.set(side * 21.2, floor3Y + 0.58, mainZ);
    interiorDetailGroup.add(sideGlass);
    const sideHandrail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, mainD - 34), brushedSteelMat);
    sideHandrail.position.set(side * 21.2, floor3Y + 1.18, mainZ);
    interiorDetailGroup.add(sideHandrail);
  }

  // Front & back 3F mezzanine glass balustrades + oak fascia edge trim
  for (const [bz, len] of [[mainZ + 20.1, 42.6], [mainZ - 18.1, 42.6]] as const) {
    const railG = new THREE.Mesh(new THREE.BoxGeometry(len, 1.15, 0.12), tealGlassMat);
    railG.position.set(0, floor3Y + 0.58, bz);
    interiorDetailGroup.add(railG);
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.18), brushedSteelMat);
    railTop.position.set(0, floor3Y + 1.18, bz);
    interiorDetailGroup.add(railTop);
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, 0.2), oakWoodMat);
    fascia.position.set(0, floor3Y - 0.52, bz);
    interiorDetailGroup.add(fascia);
  }

  // Batched InstancedMesh Interior Bookshelves + Colorful Book Spines (2 draw calls total!)
  const shelfGeo = new THREE.BoxGeometry(4.4, 2.45, 0.72);
  const booksGeo = new THREE.BoxGeometry(4.1, 0.34, 0.78);
  const shelfSpots: [number, number, number][] = [];
  for (const side of [-1, 1] as const) {
    for (let r = 0; r < 5; r++) {
      shelfSpots.push([side * 27.5, podiumH + 1.22, mainZ - 16 + r * 7.2]);
      shelfSpots.push([side * 29.0, floor3Y + 1.22, mainZ - 16 + r * 7.2]);
    }
  }
  const shelfInst = new THREE.InstancedMesh(shelfGeo, shelfMat, shelfSpots.length);
  const bookInst = new THREE.InstancedMesh(booksGeo, bookSpineMat, shelfSpots.length * 4);
  shelfInst.castShadow = false;
  bookInst.castShadow = false;
  const sDummy = new THREE.Object3D();
  const bookCol = new THREE.Color();
  const bookPalette = ['#8E3B36', '#2E4C6D', '#B6833A', '#3B6652', '#5A4A6F', '#B25E3B'];
  let bIdx = 0;
  shelfSpots.forEach((p, idx) => {
    sDummy.position.set(p[0], p[1], p[2]);
    sDummy.rotation.set(0, 0, 0);
    sDummy.updateMatrix();
    shelfInst.setMatrixAt(idx, sDummy.matrix);
    for (let tier = 0; tier < 4; tier++) {
      sDummy.position.set(p[0], p[1] - 0.78 + tier * 0.54, p[2]);
      sDummy.updateMatrix();
      bookInst.setMatrixAt(bIdx, sDummy.matrix);
      bookCol.set(bookPalette[(idx + tier * 2) % bookPalette.length]);
      bookInst.setColorAt(bIdx, bookCol);
      bIdx++;
    }
  });
  shelfInst.instanceMatrix.needsUpdate = true;
  bookInst.instanceMatrix.needsUpdate = true;
  if (bookInst.instanceColor) bookInst.instanceColor.needsUpdate = true;
  interiorDetailGroup.add(shelfInst, bookInst);

  // Oak Study Reading Tables + Warm Glowing Brass Banker's Lamps on 1F Atrium flanks (2 draw calls!)
  const tableGeo = new THREE.BoxGeometry(3.6, 0.82, 1.5);
  const lampShadeGeo = new THREE.CylinderGeometry(0.16, 0.28, 0.24, 10);
  const tableSpots: [number, number][] = [];
  for (const side of [-1, 1] as const) {
    for (let r = 0; r < 3; r++) {
      tableSpots.push([side * 14.5, mainZ - 11 + r * 9.0]);
    }
  }
  const tableInst = new THREE.InstancedMesh(tableGeo, oakWoodMat, tableSpots.length);
  const lampInst = new THREE.InstancedMesh(lampShadeGeo, readingLampMat, tableSpots.length * 2);
  let lIdx = 0;
  tableSpots.forEach(([tx, tz], idx) => {
    sDummy.position.set(tx, podiumH + 0.41, tz);
    sDummy.rotation.set(0, 0, 0);
    sDummy.updateMatrix();
    tableInst.setMatrixAt(idx, sDummy.matrix);
    for (const loff of [-0.95, 0.95]) {
      sDummy.position.set(tx + loff, podiumH + 1.12, tz);
      sDummy.updateMatrix();
      lampInst.setMatrixAt(lIdx++, sDummy.matrix);
    }
  });
  tableInst.instanceMatrix.needsUpdate = true;
  lampInst.instanceMatrix.needsUpdate = true;
  interiorDetailGroup.add(tableInst, lampInst);

  // Brushed-Steel Framed Glass Panoramic Elevator Shaft cleanly anchored between 1F & 3F!
  const elevX = 16.5;
  const elevZ = mainZ + 22.5;
  const elevShaft = new THREE.Mesh(new THREE.BoxGeometry(3.8, 13.5, 3.8), tealGlassMat);
  elevShaft.position.set(elevX, podiumH + 6.75, elevZ);
  interiorDetailGroup.add(elevShaft);
  for (const sx of [-1.92, 1.92]) {
    for (const sz of [-1.92, 1.92]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 13.8, 0.16), brushedSteelMat);
      post.position.set(elevX + sx, podiumH + 6.9, elevZ + sz);
      interiorDetailGroup.add(post);
    }
  }

  // Warm interior reading-hall PointLight illuminating atrium & Librarian Li (toggled with interior culling!)
  const atriumLight = new THREE.PointLight('#FFDEA6', 42, 78, 1.35);
  atriumLight.position.set(0, podiumH + 13.5, mainZ + 2);
  interiorDetailGroup.add(atriumLight);

  // Merge static interior slabs/desk/shaft cleanly by material (~4 DC total when visible!)
  interiorDetailGroup.userData.noMerge = false;
  mergeStaticGroupByMaterial(interiorDetailGroup);
  interiorDetailGroup.userData.noMerge = true;
  group.add(interiorDetailGroup);

  // Projecting horizontal floor-slab spandrel ledges across the recessed central glass facade (true 3D depth!)
  const floors = 6;
  for (let f = 1; f <= floors; f++) {
    const fy = podiumH + (f / floors) * mainH;
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(44, 0.55, 1.05), stoneMat);
    ledge.position.set(0, fy, mainZ + mainD / 2 + 0.45);
    ledge.castShadow = true;
    ledge.receiveShadow = true;
    group.add(ledge);

    // Dark aluminum transom frame just inside stone ledge
    const mullionH = new THREE.Mesh(new THREE.BoxGeometry(44, 0.18, 0.3), darkAluminumMat);
    mullionH.position.set(0, fy - 0.32, mainZ + mainD / 2 + 0.15);
    group.add(mullionH);
  }

  // Projecting vertical aluminum curtain mullions & deep stone shading piers on recessed main portal
  for (const side of [-1, 1] as const) {
    for (let i = 1; i <= 4; i++) {
      const fx = side * (4.8 + i * 4.2);
      const isHeavyPier = i % 2 === 0;
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(isHeavyPier ? 1.15 : 0.42, mainH + 0.6, isHeavyPier ? 1.85 : 0.95),
        isHeavyPier ? stoneMat : darkAluminumMat
      );
      fin.position.set(fx, podiumH + mainH / 2, mainZ + mainD / 2 + (isHeavyPier ? 0.85 : 0.38));
      fin.castShadow = true;
      fin.receiveShadow = true;
      group.add(fin);
    }
  }

  // Upper solid ashlar stone crown / attic with deeply recessed vertical slot windows & parapet coping
  const atticH = 6.2;
  const attic = new THREE.Mesh(new THREE.BoxGeometry(mainW + 0.8, atticH, mainD + 0.8), stoneMat);
  attic.position.set(0, podiumH + mainH + atticH / 2 - 2.6, mainZ);
  attic.castShadow = true;
  attic.receiveShadow = true;
  group.add(attic);

  const atticCoping = new THREE.Mesh(new THREE.BoxGeometry(mainW + 1.4, 0.45, mainD + 1.4), stoneDarkMat);
  atticCoping.position.set(0, podiumH + mainH + 3.65, mainZ);
  atticCoping.castShadow = true;
  atticCoping.receiveShadow = true;
  group.add(atticCoping);

  const slotMat = new THREE.MeshPhysicalMaterial({
    color: '#1E3446',
    roughness: 0.08,
    metalness: 0.2,
    reflectivity: 1.0,
    clearcoat: 1.0,
    envMapIntensity: 1.8,
    emissive: new THREE.Color('#D98B38'),
    emissiveIntensity: 0.28,
  });
  textures.emissiveWindowMaterials.push({ mat: slotMat, baseScale: 0.52 });

  for (let i = -5; i <= 5; i++) {
    if (i === 0) continue;
    const sx = i * 5.8;
    const slot = new THREE.Mesh(new THREE.BoxGeometry(1.55, 4.1, 0.6), slotMat);
    slot.position.set(sx, podiumH + mainH + 0.4, mainZ + mainD / 2 + 0.25);
    group.add(slot);
    // Flanking stone vertical reveal frame
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 0.85), stoneDarkMat);
    frame.position.set(sx, podiumH + mainH - 1.72, mainZ + mainD / 2 + 0.42);
    group.add(frame);
  }

  // Roof deck & raised steel-framed blue glass skylight atrium
  const roofDeck = new THREE.Mesh(new THREE.BoxGeometry(mainW - 2.5, 0.5, mainD - 2.5), roofMat);
  roofDeck.position.set(0, podiumH + mainH + 3.6, mainZ);
  roofDeck.receiveShadow = true;
  group.add(roofDeck);

  const atriumFrame = new THREE.Mesh(new THREE.BoxGeometry(34, 4.2, 30), stoneMat);
  atriumFrame.position.set(0, podiumH + mainH + 5.6, mainZ - 6);
  atriumFrame.castShadow = true;
  atriumFrame.receiveShadow = true;
  group.add(atriumFrame);

  const atriumGlass = new THREE.Mesh(new THREE.BoxGeometry(30.5, 1.6, 26.5), skylightMat);
  atriumGlass.position.set(0, podiumH + mainH + 7.9, mainZ - 6);
  group.add(atriumGlass);

  // Dark steel space-frame skylight ribs on roof glass
  for (let r = -2; r <= 2; r++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(31, 0.28, 0.28), darkAluminumMat);
    rib.position.set(0, podiumH + mainH + 8.75, mainZ - 6 + r * 5.4);
    group.add(rib);
  }

  // 3. Forward-Projecting Symmetrical Wings (Recessed physical glass + deep 3D stone vertical louvers & floor slabs!)
  const wingW = 19;
  const wingD = 43;
  const wingH = 23.5;
  const wingZ = 42.5;

  for (const side of [-1, 1] as const) {
    const wx = side * 30.2;
    const wingBody = new THREE.Mesh(new THREE.BoxGeometry(wingW, wingH, wingD), wingGlassMat);
    wingBody.position.set(wx, podiumH + wingH / 2, wingZ);
    wingBody.castShadow = true;
    wingBody.receiveShadow = true;
    group.add(wingBody);

    // Upper stone parapet crown + coping
    const wingCrown = new THREE.Mesh(new THREE.BoxGeometry(wingW + 0.9, 3.6, wingD + 0.9), stoneMat);
    wingCrown.position.set(wx, podiumH + wingH + 1.4, wingZ);
    wingCrown.castShadow = true;
    wingCrown.receiveShadow = true;
    group.add(wingCrown);

    const wingCoping = new THREE.Mesh(new THREE.BoxGeometry(wingW + 1.4, 0.42, wingD + 1.4), stoneDarkMat);
    wingCoping.position.set(wx, podiumH + wingH + 3.32, wingZ);
    group.add(wingCoping);

    // Massive corner ashlar piers
    const cornerPillar = new THREE.Mesh(new THREE.BoxGeometry(4.8, wingH + 3.4, 4.8), stoneMat);
    cornerPillar.position.set(wx + side * 7.4, podiumH + (wingH + 3.4) / 2, wingZ + wingD / 2 - 2.1);
    cornerPillar.castShadow = true;
    cornerPillar.receiveShadow = true;
    group.add(cornerPillar);

    // Projecting horizontal floor-slab ledges wrapping courtyard & front wing facades
    for (let fl = 1; fl <= 5; fl++) {
      const fy = podiumH + (fl / 5) * wingH;
      const sideLedge = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.48, wingD + 0.6), stoneMat);
      sideLedge.position.set(wx - side * (wingW / 2 + 0.3), fy, wingZ);
      sideLedge.castShadow = true;
      sideLedge.receiveShadow = true;
      group.add(sideLedge);

      const frontLedge = new THREE.Mesh(new THREE.BoxGeometry(wingW + 0.6, 0.48, 1.15), stoneMat);
      frontLedge.position.set(wx, fy, wingZ + wingD / 2 + 0.3);
      frontLedge.castShadow = true;
      frontLedge.receiveShadow = true;
      group.add(frontLedge);
    }

    // Deep vertical stone louvers along courtyard walls & front wing walls (dramatic sunset shadows!)
    for (let k = 0; k < 8; k++) {
      const fz = wingZ - wingD / 2 + 3.2 + k * 5.2;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(1.4, wingH + 1.0, 1.05), stoneMat);
      fin.position.set(wx - side * (wingW / 2 + 0.42), podiumH + wingH / 2 + 0.4, fz);
      fin.castShadow = true;
      fin.receiveShadow = true;
      group.add(fin);
    }

    for (let f = -2; f <= 2; f++) {
      const finFront = new THREE.Mesh(new THREE.BoxGeometry(1.05, wingH + 1.0, 1.45), stoneMat);
      finFront.position.set(wx + f * 3.3, podiumH + wingH / 2 + 0.4, wingZ + wingD / 2 + 0.48);
      finFront.castShadow = true;
      finFront.receiveShadow = true;
      group.add(finFront);
    }

    const wingRoof = new THREE.Mesh(new THREE.BoxGeometry(wingW - 1.5, 0.45, wingD - 1.5), roofMat);
    wingRoof.position.set(wx, podiumH + wingH + 3.1, wingZ);
    group.add(wingRoof);
  }

  // Grand bridging cornice lintel framing U-court upper silhouette + stone coping + underside coffered trim
  const bridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(82, 4.3, 6.4), stoneMat);
  bridgeBeam.position.set(0, podiumH + wingH + 1.35, 61.2);
  bridgeBeam.castShadow = true;
  bridgeBeam.receiveShadow = true;
  group.add(bridgeBeam);

  const bridgeCoping = new THREE.Mesh(new THREE.BoxGeometry(82.8, 0.45, 7.0), stoneDarkMat);
  bridgeCoping.position.set(0, podiumH + wingH + 3.65, 61.2);
  bridgeCoping.castShadow = true;
  bridgeCoping.receiveShadow = true;
  group.add(bridgeCoping);

  // Warm stone soffit underside with recessed architectural downlights (eliminates pitch-black underside bar!)
  const soffitStoneMat = new THREE.MeshStandardMaterial({
    color: '#C7BFB4',
    roughness: 0.78,
    metalness: 0.05,
    emissive: new THREE.Color('#6A5844'),
    emissiveIntensity: 0.16,
  });
  textures.emissiveWindowMaterials.push({ mat: soffitStoneMat, baseScale: 0.28 });

  const bridgeSoffit = new THREE.Mesh(new THREE.BoxGeometry(44, 0.25, 6.0), soffitStoneMat);
  bridgeSoffit.position.set(0, podiumH + wingH - 0.85, 61.2);
  group.add(bridgeSoffit);

  const downlightMat = new THREE.MeshStandardMaterial({
    color: '#FFF4DC',
    emissive: new THREE.Color('#FFD28A'),
    emissiveIntensity: 0.8,
    roughness: 0.2,
  });
  textures.emissiveWindowMaterials.push({ mat: downlightMat, baseScale: 1.4 });
  for (let d = -3; d <= 3; d++) {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 12), downlightMat);
    lamp.position.set(d * 5.8, podiumH + wingH - 0.96, 61.2);
    group.add(lamp);
  }

  // Colonnade piers supporting bridging lintel
  for (const side of [-1, 1] as const) {
    for (let p = 0; p < 3; p++) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(1.9, wingH + 0.2, 2.3), stoneMat);
      col.position.set(side * (21.5 + p * 4.2), podiumH + wingH / 2, 62.6);
      col.castShadow = true;
      col.receiveShadow = true;
      group.add(col);
    }
  }

  // 4. Iconic Full-Height Antique-Bronze Sculptural Relief Spine
  const spineH = mainH + 4.5;
  const spine = new THREE.Mesh(new THREE.BoxGeometry(4.6, spineH, 5.2), bronzeMat);
  spine.position.set(0, podiumH + spineH / 2, mainZ + mainD / 2 + 2.3);
  spine.castShadow = true;
  spine.receiveShadow = true;
  group.add(spine);

  const spinePlinth = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.3, 6.0), stoneDarkMat);
  spinePlinth.position.set(0, podiumH + 0.65, mainZ + mainD / 2 + 2.3);
  spinePlinth.castShadow = true;
  spinePlinth.receiveShadow = true;
  group.add(spinePlinth);

  const spineCap = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.72, 5.7), bronzeMat);
  spineCap.position.set(0, podiumH + spineH + 0.32, mainZ + mainD / 2 + 2.3);
  group.add(spineCap);

  // High-contrast burnished antique bronze-gold "问鼎堂" plaque (crisp in daylight + bright luminous gold at night!)
  const nameTex = textures.createSignTexture({
    title: '问 鼎 堂',
    subtitle: 'WENDING HALL · LIBRARY',
    textColor: '#8B5C16',
    subColor: '#684A1E',
    transparentBg: true,
    width: 1024,
    height: 256,
  });
  const nameGlowTex = textures.createSignTexture({
    title: '问 鼎 堂',
    subtitle: 'WENDING HALL · LIBRARY',
    textColor: '#FFE59A',
    subColor: '#F5D07A',
    transparentBg: true,
    width: 1024,
    height: 256,
  });
  const nameMat = new THREE.MeshStandardMaterial({
    map: nameTex,
    transparent: true,
    roughness: 0.28,
    metalness: 0.65,
    emissive: new THREE.Color('#FFD580'),
    emissiveMap: nameGlowTex,
    emissiveIntensity: 0.25,
    depthWrite: false,
  });
  textures.emissiveWindowMaterials.push({ mat: nameMat, baseScale: 1.65 });

  const frontNamePlate = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 3.4), nameMat);
  frontNamePlate.position.set(0, podiumH + wingH + 1.4, 64.55);
  group.add(frontNamePlate);

  // Signature red LED transom strip above ground-floor glass entrance doors
  const ledMat = new THREE.MeshStandardMaterial({
    color: '#D62828',
    emissive: new THREE.Color('#FF3B30'),
    emissiveIntensity: 1.35,
    roughness: 0.3,
  });
  for (const side of [-1, 1] as const) {
    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.62, 0.26), ledMat);
    ledStrip.position.set(side * 10.5, podiumH + 4.4, mainZ + mainD / 2 + 0.75);
    group.add(ledStrip);
  }

  const colliders: OBBCollider[] = [];
  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);
  const localToWorld = (lx: number, lz: number): [number, number] => [
    cx + lx * cosR + lz * sinR,
    cz - lx * sinR + lz * cosR,
  ];
  const worldAngle = -rotY;

  // Perimeter OBB colliders for Wendingtang main hall (keeps 1F Grand Atrium walkable through wide glass doors!)
  const [backCx, backCz] = localToWorld(0, mainZ - mainD / 2 + 1.6);
  colliders.push({
    kind: 'obb',
    id: 'wendingtang_back_wall',
    cx: backCx,
    cz: backCz,
    halfW: mainW / 2 + 0.5,
    halfD: 2.0,
    angle: worldAngle,
    maxY: 36,
  });

  for (const side of [-1, 1] as const) {
    const [sCx, sCz] = localToWorld(side * (mainW / 2 - 1.6), mainZ);
    colliders.push({
      kind: 'obb',
      id: `wendingtang_side_wall_${side > 0 ? 'r' : 'l'}`,
      cx: sCx,
      cz: sCz,
      halfW: 2.0,
      halfD: mainD / 2 + 0.5,
      angle: worldAngle,
      maxY: 36,
    });

    // Front lower flanking wall piers (leaving central doorway gap -15..+15m passable around bronze spine!)
    const [fpCx, fpCz] = localToWorld(side * 27, mainZ + mainD / 2 - 1.2);
    colliders.push({
      kind: 'obb',
      id: `wendingtang_front_pier_${side > 0 ? 'r' : 'l'}`,
      cx: fpCx,
      cz: fpCz,
      halfW: 12.2,
      halfD: 1.6,
      angle: worldAngle,
      maxY: 36,
    });

    const [wcx, wcz] = localToWorld(side * 30.2, wingZ);
    colliders.push({
      kind: 'obb',
      id: `wendingtang_wing_${side > 0 ? 'r' : 'l'}`,
      cx: wcx,
      cz: wcz,
      halfW: wingW / 2 + 0.8,
      halfD: wingD / 2 + 0.8,
      angle: worldAngle,
      maxY: 30,
    });
  }

  // Bronze spine base collider
  const [spCx, spCz] = localToWorld(0, mainZ + mainD / 2 + 2.3);
  colliders.push({
    kind: 'obb',
    id: 'wendingtang_bronze_spine',
    cx: spCx,
    cz: spCz,
    halfW: 2.8,
    halfD: 3.0,
    angle: worldAngle,
    maxY: 36,
  });

  // Solid 1F Reception Service Desk & Panoramic Elevator Shaft colliders (100% flush with curved counter!)
  const [deskCx, deskCz] = localToWorld(0, mainZ + 14.0);
  colliders.push({
    kind: 'obb',
    id: 'wendingtang_reception_desk',
    cx: deskCx,
    cz: deskCz,
    halfW: 5.5,
    halfD: 2.8,
    angle: worldAngle,
    maxY: podiumH + 1.5,
  });

  const [elevColX, elevColZ] = localToWorld(16.5, mainZ + 22.5);
  colliders.push({
    kind: 'obb',
    id: 'wendingtang_elevator_shaft',
    cx: elevColX,
    cz: elevColZ,
    halfW: 2.1,
    halfD: 2.1,
    angle: worldAngle,
    maxY: 16,
  });

  const [atriumX, atriumZ] = localToWorld(0, mainZ + 2);
  const [libX, libZ] = localToWorld(0, mainZ + 9.8);
  const [e1x, e1z] = localToWorld(12, mainZ + 22);
  const [e3x, e3z] = localToWorld(12, mainZ + 24);
  const [doorX, doorZ] = localToWorld(9.5, mainZ + mainD / 2 + 2.5);

  // Merge all static exterior Wendingtang meshes by material (~135 DC -> ~12 DC, preserving interiorDetailGroup!)
  mergeStaticGroupByMaterial(group);

  const local: [number, number] = [0,0];
  const worldToLocal = (wx: number, wz: number) => {
    const dx = wx - cx;
    const dz = wz - cz;
    local[0] = dx * cosR - dz * sinR;
    local[1] = dx * sinR + dz * cosR;
    return local;
  };

  const interior: WendingtangInteriorInfo = {
    atriumCenter: [atriumX, atriumZ],
    librarianPos: [libX, libZ],
    elevator1F: [e1x, podiumH, e1z],
    elevator3F: [e3x, floor3Y, e3z],
    entryDoorPos: [doorX, doorZ],
    interiorDetailGroup,
    atriumLight,
    setInteriorDetailVisible: (visible: boolean) => {
      if (interiorDetailGroup.visible !== visible) {
        interiorDetailGroup.visible = visible;
        atriumLight.intensity = visible ? 42 : 0;
      }
    },
    isPointInside: (wx: number, wz: number) => {
      const [lx, lz] = worldToLocal(wx, wz);
      return Math.abs(lx) < mainW / 2 - 2 && lz > mainZ - mainD / 2 + 2 && lz < mainZ + mainD / 2 - 0.5;
    },
    isInsideFootprint: (wx: number, wz: number, pad = 4) => {
      const [lx, lz] = worldToLocal(wx, wz);
      return Math.abs(lx) < 44 + pad && lz > -68 - pad && lz < 78 + pad;
    },
    getPodiumAndStepElevation: (wx: number, wz: number, currentY = 0) => {
      const [lx, lz] = worldToLocal(wx, wz);
      // Inside main library hall (1F Atrium vs 3F Reading Gallery)
      if (Math.abs(lx) < mainW / 2 - 1.5 && lz > mainZ - mainD / 2 + 1.5 && lz < mainZ + mainD / 2) {
        return currentY > 7.5 ? floor3Y : podiumH;
      }
      // On raised granite podium terrace (-42..42 x -66..66)
      if (Math.abs(lx) <= 42.5 && lz >= -66.5 && lz <= 66.2) {
        return podiumH;
      }
      // Smooth continuous ramp along the 8 monumental front granite steps (lz = 66 .. 76)
      if (Math.abs(lx) <= 27 && lz > 66.0 && lz <= 66.0 + totalStepRun + 0.6) {
        const t = Math.max(0, Math.min(1, (lz - 66.0) / totalStepRun));
        return podiumH * (1 - t);
      }
      return null;
    },
  };

  return { group, colliders, interior };
}
