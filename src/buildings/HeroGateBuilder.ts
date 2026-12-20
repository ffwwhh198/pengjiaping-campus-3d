import * as THREE from 'three';
import { CAMPUS_AXIS_ANGLE, EAST_PORTAL_POS, WEST_GATE_POS } from '../data/campusData';
import type { OBBCollider } from './CollisionTypes';
import type { TextureFactory } from './TextureFactory';
import { mergeStaticGroupByMaterial } from '../utils/staticBatchMerge';

export interface HeroGateResult {
  group: THREE.Group;
  colliders: OBBCollider[];
  signMaterials: THREE.MeshStandardMaterial[];
}

/**
 * Photorealistic Pengjiaping Campus West Gate (彭家坪校区西门):
 * - 1024px tri-channel warm sandstone PBR (normalMap mortar grooves + rain weathering + roughnessMap)
 * - Sloped coping stones, weathered granite plinths, metallic 3D gilded calligraphy + circular LUT emblem
 * - MeshPhysicalMaterial sky-reflecting guard pavilions with steel canopies, bollards & granite plaza apron
 */
export function buildCampusGates(textures: TextureFactory): HeroGateResult {
  const root = new THREE.Group();
  root.name = 'CampusGates';
  const colliders: OBBCollider[] = [];
  const signMaterials: THREE.MeshStandardMaterial[] = [];

  const gateGroup = new THREE.Group();
  gateGroup.name = 'PengjiapingWestGate';
  gateGroup.position.set(WEST_GATE_POS[0], 0, WEST_GATE_POS[1]);
  const gateRotY = Math.atan2(-Math.cos(CAMPUS_AXIS_ANGLE), -Math.sin(CAMPUS_AXIS_ANGLE));
  gateGroup.rotation.y = gateRotY;

  const sandstoneMat = textures.getStonePbrMaterial({
    key: 'gate_sandstone_pbr',
    baseHex: '#D8C2AC',
    mortarHex: '#847466',
    cols: 8,
    rows: 16,
    repeatX: 2.5,
    repeatY: 1.8,
    normalStrength: 3.1,
    weathering: 0.42,
    seed: 108,
  });

  const plinthMat = textures.getStonePbrMaterial({
    key: 'gate_plinth_pbr',
    baseHex: '#928375',
    mortarHex: '#594F46',
    cols: 6,
    rows: 6,
    repeatX: 3,
    repeatY: 1,
    normalStrength: 3.4,
    weathering: 0.55,
    seed: 109,
  });

  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: '#2B3038',
    roughness: 0.34,
    metalness: 0.78,
    envMapIntensity: 1.4,
  });

  const brushedSteelMat = new THREE.MeshStandardMaterial({
    color: '#C7CDD4',
    roughness: 0.24,
    metalness: 0.88,
    envMapIntensity: 1.6,
  });

  const brassGoldMat = new THREE.MeshStandardMaterial({
    color: '#E0B95C',
    roughness: 0.25,
    metalness: 0.85,
    envMapIntensity: 1.65,
  });

  const glassMat = textures.createPhysicalGlassCurtainMaterial({
    key: 'gate_guard_glass',
    tintHex: '#1C3B4D',
    cols: 3,
    rows: 2,
    litChance: 0.85,
    emissiveScale: 1.0,
    seed: 112,
  });

  const ironMat = new THREE.MeshStandardMaterial({
    color: '#1A1E24',
    roughness: 0.38,
    metalness: 0.82,
    envMapIntensity: 1.3,
  });

  const hedgeMat = new THREE.MeshStandardMaterial({
    color: '#345B2D',
    roughness: 0.9,
    metalness: 0.0,
  });

  const createPylon = (side: -1 | 1) => {
    const pylonGroup = new THREE.Group();
    const innerX = side * 11.2;
    const outerX = side * 24.5;
    const depth = 3.9;

    const shape = new THREE.Shape();
    if (side === -1) {
      shape.moveTo(outerX, -0.35);
      shape.lineTo(innerX, -0.35);
      shape.lineTo(innerX, 15.8);
      shape.lineTo(outerX, 8.4);
      shape.closePath();

      const arch = new THREE.Path();
      arch.moveTo(-21.2, -0.35);
      arch.lineTo(-14.6, -0.35);
      arch.lineTo(-14.6, 5.4);
      arch.lineTo(-21.2, 5.4);
      arch.closePath();
      shape.holes.push(arch);
    } else {
      shape.moveTo(innerX, -0.35);
      shape.lineTo(outerX, -0.35);
      shape.lineTo(outerX, 8.4);
      shape.lineTo(innerX, 15.8);
      shape.closePath();

      const arch = new THREE.Path();
      arch.moveTo(14.6, -0.35);
      arch.lineTo(21.2, -0.35);
      arch.lineTo(21.2, 5.4);
      arch.lineTo(14.6, 5.4);
      arch.closePath();
      shape.holes.push(arch);
    }

    const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.12,
      bevelSegments: 2,
    });
    extrudeGeo.translate(0, 0, -depth / 2);

    const pos = extrudeGeo.attributes.position;
    const uv = extrudeGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) * 0.09, pos.getY(i) * 0.09);
    }
    uv.needsUpdate = true;
    extrudeGeo.computeVertexNormals();

    const pylonMesh = new THREE.Mesh(extrudeGeo, sandstoneMat);
    pylonMesh.castShadow = true;
    pylonMesh.receiveShadow = true;
    pylonGroup.add(pylonMesh);

    // Sloped dark bronze coping cap along the top diagonal of each pylon
    const slopeLen = Math.hypot(outerX - innerX, 15.8 - 8.4) + 0.5;
    const slopeAng = Math.atan2(8.4 - 15.8, Math.abs(outerX - innerX)) * side;
    const coping = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.34, depth + 0.55), darkMetalMat);
    coping.position.set((innerX + outerX) / 2, (15.8 + 8.4) / 2 + 0.12, 0);
    coping.rotation.z = slopeAng;
    coping.castShadow = true;
    coping.receiveShadow = true;
    pylonGroup.add(coping);

    // Recessed architectural shadow reveals on front face of pylon
    for (let r = 0; r < 3; r++) {
      const revealY = 6.8 + r * 2.3;
      const revealW = side === 1 ? 10.5 - r * 1.4 : 10.5 - r * 1.4;
      const reveal = new THREE.Mesh(new THREE.BoxGeometry(revealW, 0.12, 0.18), darkMetalMat);
      reveal.position.set(side * (16.5 - r * 0.5), revealY, depth / 2 + 0.06);
      pylonGroup.add(reveal);
    }

    // Weathered granite plinths around base piers
    const innerPierPlinth = new THREE.Mesh(new THREE.BoxGeometry(3.9, 1.4, depth + 0.5), plinthMat);
    innerPierPlinth.position.set(side * 12.9, 0.5, 0);
    innerPierPlinth.castShadow = true;
    innerPierPlinth.receiveShadow = true;
    pylonGroup.add(innerPierPlinth);

    const outerPierPlinth = new THREE.Mesh(new THREE.BoxGeometry(3.9, 1.4, depth + 0.5), plinthMat);
    outerPierPlinth.position.set(side * 22.8, 0.5, 0);
    outerPierPlinth.castShadow = true;
    outerPierPlinth.receiveShadow = true;
    pylonGroup.add(outerPierPlinth);

    // Flanking outer low wing wall + coping
    const wingWall = new THREE.Mesh(new THREE.BoxGeometry(3.8, 5.2, 3.3), sandstoneMat);
    wingWall.position.set(side * 26.6, 2.4, 0.2);
    wingWall.castShadow = true;
    wingWall.receiveShadow = true;
    pylonGroup.add(wingWall);

    const wingCap = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.36, 3.7), plinthMat);
    wingCap.position.set(side * 26.6, 5.18, 0.2);
    wingCap.castShadow = true;
    wingCap.receiveShadow = true;
    pylonGroup.add(wingCap);

    // Reflective physical glass guard pavilion with stainless-steel canopy & vertical mullions
    const boothGlass = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.05, 2.6), glassMat);
    boothGlass.position.set(side * 19.8, 1.52, 0.15);
    boothGlass.castShadow = false;
    pylonGroup.add(boothGlass);

    const boothRoof = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.26, 3.4), darkMetalMat);
    boothRoof.position.set(side * 19.8, 3.16, 0.15);
    boothRoof.castShadow = true;
    boothRoof.receiveShadow = true;
    pylonGroup.add(boothRoof);

    // Open wrought-iron picket gate segments parked neatly at sides (no solid black blocks!)
    const picketTop = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 0.14), ironMat);
    picketTop.position.set(side * 9.5, 1.68, 0.4);
    pylonGroup.add(picketTop);
    const picketBot = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 0.16), ironMat);
    picketBot.position.set(side * 9.5, 0.16, 0.4);
    pylonGroup.add(picketBot);
    for (let pk = 0; pk < 8; pk++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.56, 0.08), ironMat);
      bar.position.set(side * (8.05 + pk * 0.42), 0.92, 0.4);
      bar.castShadow = false;
      pylonGroup.add(bar);
    }

    // Granite planter & trimmed hedge flanking gate
    const planterBase = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.62, 1.9), plinthMat);
    planterBase.position.set(side * 16.8, 0.26, 3.15);
    planterBase.castShadow = true;
    planterBase.receiveShadow = true;
    pylonGroup.add(planterBase);

    const planterCoping = new THREE.Mesh(new THREE.BoxGeometry(6.45, 0.14, 2.15), sandstoneMat);
    planterCoping.position.set(side * 16.8, 0.62, 3.15);
    planterCoping.castShadow = true;
    planterCoping.receiveShadow = true;
    pylonGroup.add(planterCoping);

    const hedgeBody = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.95, 1.3), hedgeMat);
    hedgeBody.position.set(side * 16.8, 1.05, 3.15);
    hedgeBody.castShadow = true;
    hedgeBody.receiveShadow = true;
    pylonGroup.add(hedgeBody);

    // Brushed steel security bollards flanking the entry driveway
    for (let b = 0; b < 3; b++) {
      const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.85, 10), brushedSteelMat);
      bollard.position.set(side * (7.2 + b * 2.1), 0.42, 4.8);
      bollard.castShadow = false;
      pylonGroup.add(bollard);
    }

    return pylonGroup;
  };

  gateGroup.add(createPylon(-1));
  gateGroup.add(createPylon(1));

  // Main horizontal stone lintel beam with deep shadow cornice trims
  const lintelW = 24.4;
  const lintelH = 3.55;
  const lintelD = 3.2;
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(lintelW, lintelH, lintelD), sandstoneMat);
  lintel.position.set(0, 8.6, 0);
  lintel.castShadow = true;
  lintel.receiveShadow = true;
  gateGroup.add(lintel);

  const lintelTop = new THREE.Mesh(new THREE.BoxGeometry(lintelW + 0.5, 0.3, lintelD + 0.45), darkMetalMat);
  lintelTop.position.set(0, 10.48, 0);
  lintelTop.castShadow = true;
  lintelTop.receiveShadow = true;
  gateGroup.add(lintelTop);

  const lintelBot = new THREE.Mesh(new THREE.BoxGeometry(lintelW + 0.25, 0.24, lintelD + 0.3), darkMetalMat);
  lintelBot.position.set(0, 6.76, 0);
  lintelBot.castShadow = true;
  lintelBot.receiveShadow = true;
  gateGroup.add(lintelBot);

  // High-contrast burnished antique bronze-gold calligraphy (crisp in bright sunset daylight AND glowing gold at night!)
  const gateSignTex = textures.createSignTexture({
    title: '兰 州 理 工 大 学',
    subtitle: 'LANZHOU UNIVERSITY OF TECHNOLOGY',
    textColor: '#8C5E14',
    subColor: '#7A5112',
    transparentBg: true,
    width: 1536,
    height: 360,
  });

  const signMat = new THREE.MeshStandardMaterial({
    map: gateSignTex,
    transparent: true,
    roughness: 0.28,
    metalness: 0.65,
    envMapIntensity: 1.1,
    emissive: new THREE.Color('#FFCA64'),
    emissiveMap: gateSignTex,
    emissiveIntensity: 0.22,
    depthWrite: false,
  });
  signMaterials.push(signMat);
  textures.emissiveWindowMaterials.push({ mat: signMat, baseScale: 0.85 });

  const frontSign = new THREE.Mesh(new THREE.PlaneGeometry(18.6, 3.25), signMat);
  frontSign.position.set(0, 8.62, lintelD / 2 + 0.1);
  gateGroup.add(frontSign);

  const backSign = new THREE.Mesh(new THREE.PlaneGeometry(18.6, 3.25), signMat);
  backSign.position.set(0, 8.62, -lintelD / 2 - 0.1);
  backSign.rotation.y = Math.PI;
  gateGroup.add(backSign);

  // High-gloss brass circular LUT university emblem on right pylon
  const emblemTex = textures.getEmblemTexture();
  const emblemMat = new THREE.MeshStandardMaterial({
    map: emblemTex,
    transparent: true,
    roughness: 0.24,
    metalness: 0.72,
    envMapIntensity: 1.7,
    emissive: new THREE.Color('#E3B85A'),
    emissiveMap: emblemTex,
    emissiveIntensity: 0.35,
  });
  textures.emissiveWindowMaterials.push({ mat: emblemMat, baseScale: 0.75 });

  const emblemRim = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.56, 0.28, 32), brassGoldMat);
  emblemRim.rotation.x = Math.PI / 2;
  emblemRim.position.set(14.8, 12.1, 2.06);
  emblemRim.castShadow = false;
  gateGroup.add(emblemRim);

  const emblemFace = new THREE.Mesh(new THREE.CircleGeometry(1.42, 32), emblemMat);
  emblemFace.position.set(14.8, 12.1, 2.22);
  gateGroup.add(emblemFace);

  // Tri-channel PBR granite plaza apron
  const plazaPbr = textures.getGranitePlazaPbrSet(14, 10);
  const apronMat = new THREE.MeshStandardMaterial({
    map: plazaPbr.map,
    normalMap: plazaPbr.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: plazaPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.05,
    envMapIntensity: 0.95,
  });
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(66, 44), apronMat);
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(0, 0.04, 4);
  apron.receiveShadow = true;
  gateGroup.add(apron);

  // Flanking front floral beds with stone coping
  const flowerMat = new THREE.MeshStandardMaterial({ color: '#C23846', roughness: 0.88 });
  for (const side of [-1, 1] as const) {
    const bed = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.44, 3.3), plinthMat);
    bed.position.set(side * 19, 0.18, 13);
    bed.castShadow = true;
    bed.receiveShadow = true;
    gateGroup.add(bed);
    const flowers = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.32, 2.4), flowerMat);
    flowers.position.set(side * 19, 0.48, 13);
    flowers.receiveShadow = true;
    gateGroup.add(flowers);
  }

  root.add(gateGroup);

  // OBB Colliders for left & right gate pylons (center 20m lane remains open!)
  const cosR = Math.cos(gateRotY);
  const sinR = Math.sin(gateRotY);
  const localToWorld = (lx: number, lz: number): [number, number] => [
    WEST_GATE_POS[0] + lx * cosR + lz * sinR,
    WEST_GATE_POS[1] - lx * sinR + lz * cosR,
  ];
  const worldAngle = -gateRotY;

  for (const side of [-1, 1] as const) {
    const [wx, wz] = localToWorld(side * 19.6, 0.2);
    colliders.push({
      kind: 'obb',
      id: `west_gate_pylon_${side > 0 ? 'right' : 'left'}`,
      cx: wx,
      cz: wz,
      halfW: 8.6,
      halfD: 2.3,
      angle: worldAngle,
      maxY: 16,
    });
  }

  // Secondary East Portal near Shujuan Complex
  const eastPortal = new THREE.Group();
  eastPortal.position.set(EAST_PORTAL_POS[0], 0, EAST_PORTAL_POS[1]);
  eastPortal.rotation.y = Math.atan2(Math.cos(CAMPUS_AXIS_ANGLE), Math.sin(CAMPUS_AXIS_ANGLE));

  for (const side of [-1, 1] as const) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 7.2, 2.6), sandstoneMat);
    pillar.position.set(side * 9.5, 3.4, 0);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    eastPortal.add(pillar);
  }
  const eastBeam = new THREE.Mesh(new THREE.BoxGeometry(21.8, 1.8, 2.2), sandstoneMat);
  eastBeam.position.set(0, 6.9, 0);
  eastBeam.castShadow = true;
  eastBeam.receiveShadow = true;
  eastPortal.add(eastBeam);

  const eastSignTex = textures.createSignTexture({
    title: '兰州理工大学 · 彭家坪东区',
    textColor: '#F6D072',
    transparentBg: true,
    width: 1024,
    height: 220,
  });
  const eastSignMat = new THREE.MeshStandardMaterial({
    map: eastSignTex,
    transparent: true,
    roughness: 0.26,
    metalness: 0.7,
    emissive: new THREE.Color('#FFCA64'),
    emissiveMap: eastSignTex,
    emissiveIntensity: 0.65,
    depthWrite: false,
  });
  textures.emissiveWindowMaterials.push({ mat: eastSignMat, baseScale: 1.05 });
  const eastSignMesh = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.6), eastSignMat);
  eastSignMesh.position.set(0, 6.9, 1.15);
  eastPortal.add(eastSignMesh);

  root.add(eastPortal);

  mergeStaticGroupByMaterial(gateGroup);
  mergeStaticGroupByMaterial(eastPortal);

  return { group: root, colliders, signMaterials };
}
