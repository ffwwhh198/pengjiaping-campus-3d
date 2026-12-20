import * as THREE from 'three';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { YIHAI_LAKE, type AtmosphereConfig, type Vec2 } from '../data/campusData';
import type { PolygonCollider, WalkableZone } from '../buildings/CollisionTypes';
import type { TextureFactory } from '../buildings/TextureFactory';
import type { QualityTier } from '../scene/AtmosphereManager';
import { mergeStaticGroupByMaterial } from '../utils/staticBatchMerge';

export interface YihaiLakeResult {
  group: THREE.Group;
  waterCollider: PolygonCollider;
  walkableZones: WalkableZone[];
  update: (elapsed: number, isIndoor?: boolean, underLoad?: boolean) => void;
  setQuality: (tier: QualityTier) => void;
  forceRefreshReflection: () => void;
  applyAtmosphere: (atmo: AtmosphereConfig, sunDir: THREE.Vector3) => void;
}

function getBounds(pts: Vec2[]) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ };
}

/**
 * Photorealistic Yihai Lake (宜海) powered by official Three.js `Water` real-time planar mirror reflections:
 * - Real-time 512x512 planar reflection of Wendingtang, lakeside terracotta halls, trees & physical Sky sunset!
 * - Purely procedural mathematically seamless periodic normal DataTexture (zero external 404 image links!)
 * - GTAOPass-safe onBeforeRender hook (skips reflection render when scene.overrideMaterial is active)
 * - Tri-channel PBR stone arch bridge, cedar boardwalk, natural riprap boulders & "宜海清韵" tablet
 */
export function buildYihaiLake(textures: TextureFactory): YihaiLakeResult {
  const group = new THREE.Group();
  group.name = 'YihaiLake';

  const outer = YIHAI_LAKE.outer;
  const islands = YIHAI_LAKE.islands;
  const [lcx, lcz] = YIHAI_LAKE.center;

  const makeWorldShape = (pts: Vec2[]) => {
    const s = new THREE.Shape();
    s.moveTo(pts[0][0], -pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      s.lineTo(pts[i][0], -pts[i][1]);
    }
    s.closePath();
    return s;
  };

  // 1. Sunken Lake Basin & Sloped Riprap Bank Walls
  const fullOuterShape = makeWorldShape(outer);
  const bedGeo = new THREE.ShapeGeometry(fullOuterShape, 6);
  bedGeo.rotateX(-Math.PI / 2);
  const bedMat = new THREE.MeshStandardMaterial({ color: '#243234', roughness: 0.96 });
  const bedMesh = new THREE.Mesh(bedGeo, bedMat);
  bedMesh.position.y = -2.1;
  group.add(bedMesh);

  const bankPts: number[] = [];
  const bankNorms: number[] = [];
  for (let i = 0; i < outer.length - 1; i++) {
    const p0 = outer[i];
    const p1 = outer[i + 1];
    const topY = 0.05;
    const botY = -2.1;
    const in0: Vec2 = [p0[0] + (lcx - p0[0]) * 0.05, p0[1] + (lcz - p0[1]) * 0.05];
    const in1: Vec2 = [p1[0] + (lcx - p1[0]) * 0.05, p1[1] + (lcz - p1[1]) * 0.05];
    bankPts.push(
      p0[0], topY, p0[1],
      p1[0], topY, p1[1],
      in1[0], botY, in1[1],
      p0[0], topY, p0[1],
      in1[0], botY, in1[1],
      in0[0], botY, in0[1]
    );
    for (let k = 0; k < 6; k++) bankNorms.push(0, 0.7, 0.7);
  }
  const bankGeo = new THREE.BufferGeometry();
  bankGeo.setAttribute('position', new THREE.Float32BufferAttribute(bankPts, 3));
  bankGeo.setAttribute('normal', new THREE.Float32BufferAttribute(bankNorms, 3));
  bankGeo.computeVertexNormals();
  const bankMat = new THREE.MeshStandardMaterial({
    color: '#66615A',
    roughness: 0.92,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(bankGeo, bankMat));

  // 2. Central Vegetated Island (exact OSM inner ring, rising +0.65m above water)
  let islandCenter: Vec2 = [lcx + 6, lcz + 2];
  if (islands.length > 0 && islands[0].length >= 3) {
    const isl = islands[0];
    let ix = 0;
    let iz = 0;
    for (const p of isl) {
      ix += p[0];
      iz += p[1];
    }
    islandCenter = [ix / isl.length, iz / isl.length];

    const islShape = makeWorldShape(isl);
    const islGeo = new THREE.ExtrudeGeometry(islShape, {
      depth: 2.45,
      bevelEnabled: true,
      bevelThickness: 0.25,
      bevelSize: 0.65,
      bevelSegments: 2,
    });
    islGeo.rotateX(-Math.PI / 2);
    islGeo.translate(0, -1.8, 0);

    const grassPbr = textures.getGrassPbrSet();
    const islTopMat = new THREE.MeshStandardMaterial({
      map: grassPbr.map,
      normalMap: grassPbr.normalMap,
      roughnessMap: grassPbr.roughnessMap,
      color: '#738C56',
      roughness: 1.0,
    });
    const islSideMat = new THREE.MeshStandardMaterial({ color: '#69645C', roughness: 0.92 });
    const islMesh = new THREE.Mesh(islGeo, [islTopMat, islSideMat]);
    islMesh.receiveShadow = true;
    islMesh.castShadow = true;
    group.add(islMesh);
  }

  // 3. Official Three.js `Water` Real-Time Planar Mirror Reflection Surface
  // Geometry MUST lie in local XY plane (centered at lake origin), then mesh rotates -PI/2 around X
  // so Water.js mirror normal (local +Z) transforms accurately to world +Y!
  const localWaterShape = new THREE.Shape();
  localWaterShape.moveTo(outer[0][0] - lcx, -(outer[0][1] - lcz));
  for (let i = 1; i < outer.length; i++) {
    localWaterShape.lineTo(outer[i][0] - lcx, -(outer[i][1] - lcz));
  }
  localWaterShape.closePath();

  const waterGeo = new THREE.ShapeGeometry(localWaterShape, 10);
  // Normalize UVs in real-world meters for clean crisp ripple scaling
  const wPos = waterGeo.attributes.position;
  const wUv = waterGeo.attributes.uv;
  for (let i = 0; i < wPos.count; i++) {
    wUv.setXY(i, wPos.getX(i) * 0.025, wPos.getY(i) * 0.025);
  }
  wUv.needsUpdate = true;

  const waterNormals = textures.getSeamlessWaterNormals();
  // Optimized 256x256 real-time planar mirror texture (4x lower reflection GPU fillrate, crisp with normal ripples!)
  const water = new Water(waterGeo, {
    textureWidth: 256,
    textureHeight: 256,
    waterNormals,
    sunDirection: new THREE.Vector3(-0.22, 0.16, -0.96).normalize(),
    sunColor: 0xffc67c,
    waterColor: 0x1b3b4b,
    distortionScale: 2.35,
    fog: true,
    alpha: 0.96,
  });
  water.position.set(lcx, -0.35, lcz);
  water.rotation.x = -Math.PI / 2;
  water.material.uniforms['size'].value = 3.2;
  water.userData.noMerge = true;

  // Reuse the projected reflection between renders. Water normals still animate every frame.
  // Completely pauses double-scene reflection when >110m away, facing away, indoors, or in Fast mode!
  const lakeCenterVec = new THREE.Vector3(lcx, 0, lcz);
  const tmpCamDir = new THREE.Vector3();
  const tmpToLake = new THREE.Vector3();
  const lastEye = new THREE.Vector3();
  const lastRotation = new THREE.Quaternion();
  let mirrorFrameCounter = 0;
  let slowReflections = false;
  let forceNextMirror = true;
  let indoorPaused = false;
  let currentQuality: QualityTier = 'balanced';

  const origBeforeRender = water.onBeforeRender.bind(water);
  water.onBeforeRender = (renderer, scene, camera, geometry, material, renderGroup) => {
    if (scene.overrideMaterial) return;
    if (indoorPaused) return;
    water.material.uniforms['eye'].value.setFromMatrixPosition(camera.matrixWorld);
    if (currentQuality === 'fast' && !forceNextMirror) return;

    const dist = camera.position.distanceTo(lakeCenterVec);
    // A pending refresh must not trigger an entire second scene render from the west gate.
    if (dist > 110 && camera.position.y < (forceNextMirror ? 15 : 140)) return;

    // Facing check when outside lake shoreline (skip mirror render when looking away from Yihai!)
    if (!forceNextMirror && dist > 52 && camera.position.y < 80) {
      camera.getWorldDirection(tmpCamDir);
      tmpToLake.subVectors(lakeCenterVec, camera.position).normalize();
      if (tmpCamDir.dot(tmpToLake) < -0.15) return;
    }

    const still=lastEye.distanceToSquared(camera.position)<0.0004 &&
      Math.abs(lastRotation.dot(camera.quaternion))>0.999999;
    const interval = still ? (slowReflections ? 20 : 10) : (slowReflections ? 3 : 2);
    if (!forceNextMirror && ++mirrorFrameCounter < interval) return;
    mirrorFrameCounter=0;
    lastEye.copy(camera.position);
    lastRotation.copy(camera.quaternion);
    forceNextMirror = false;

    origBeforeRender(renderer, scene, camera, geometry, material, renderGroup);
  };
  group.add(water);

  // 4. Sculpted Irregular Natural Shoreline Riprap Boulders (angular fractured limestone + mossy color variation!)
  const rockGeo = new THREE.IcosahedronGeometry(1.0, 2);
  const rPos = rockGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    const vz = rPos.getZ(i);
    const n1 = Math.sin(vx * 3.7 + vy * 2.3) * Math.cos(vz * 3.1 - vx * 1.9);
    const n2 = Math.sin(vx * 7.2 - vz * 6.4 + vy * 5.1) * 0.4;
    const disp = 0.84 + n1 * 0.22 + n2 * 0.14;
    // Flatten underside slightly so boulders seat naturally into the bank with zero floating!
    const flatY = vy < -0.15 ? vy * 0.62 : vy * 0.82;
    rPos.setXYZ(i, vx * disp, flatY * disp, vz * disp);
  }
  rockGeo.computeVertexNormals();

  const rockMat = textures.getStonePbrMaterial({
    key: 'yihai_boulder_pbr',
    baseHex: '#928B80',
    mortarHex: '#5E5951',
    cols: 3,
    rows: 3,
    normalStrength: 3.2,
    weathering: 0.6,
    seed: 615,
  });

  const boulderSpots: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; rx: number; tint: string }[] = [];
  const boulderTints = ['#A49C8F', '#8E887E', '#9C9283', '#7E7B73', '#8B9082'];
  const scatterRing = (pts: Vec2[], densityStep: number, yBase: number) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const steps = Math.max(1, Math.floor(len / densityStep));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const bx = p0[0] + (p1[0] - p0[0]) * t;
        const bz = p0[1] + (p1[1] - p0[1]) * t;
        const hash = Math.abs(Math.sin(bx * 12.9898 + bz * 78.233) * 43758.5453) % 1;
        const h2 = Math.abs(Math.sin(bx * 39.346 + bz * 11.135) * 43758.5453) % 1;
        boulderSpots.push({
          x: bx + (hash - 0.5) * 0.85,
          y: yBase + (h2 - 0.5) * 0.22,
          z: bz + (h2 - 0.5) * 0.85,
          sx: 0.65 + hash * 1.05,
          sy: 0.36 + h2 * 0.42,
          sz: 0.6 + ((hash * 7) % 1) * 0.95,
          ry: hash * Math.PI * 2,
          rx: (h2 - 0.5) * 0.45,
          tint: boulderTints[Math.floor(h2 * boulderTints.length) % boulderTints.length],
        });
      }
    }
  };
  scatterRing(outer, 2.7, -0.14);
  if (islands.length > 0) scatterRing(islands[0], 3.1, 0.04);

  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, boulderSpots.length);
  rockInst.castShadow = false; // Small lakeside riprap rocks skip shadow pass for 60 FPS!
  rockInst.receiveShadow = true;
  const rDummy = new THREE.Object3D();
  const rCol = new THREE.Color();
  boulderSpots.forEach((b, idx) => {
    rDummy.position.set(b.x, b.y, b.z);
    rDummy.rotation.set(b.rx, b.ry, (b.rx * 0.6));
    rDummy.scale.set(b.sx, b.sy, b.sz);
    rDummy.updateMatrix();
    rockInst.setMatrixAt(idx, rDummy.matrix);
    rCol.set(b.tint);
    rockInst.setColorAt(idx, rCol);
  });
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  group.add(rockInst);

  // 5. Walkable Arched Stone Bridge (Tri-channel PBR Stone)
  let bridgeShorePt: Vec2 = [lcx + 28, lcz - 34];
  let bestShoreDist = Infinity;
  for (const pt of outer) {
    const d = Math.hypot(pt[0] - (lcx + 30), pt[1] - (lcz - 36));
    if (d < bestShoreDist) {
      bestShoreDist = d;
      bridgeShorePt = pt;
    }
  }
  const bridgeMidX = (bridgeShorePt[0] + islandCenter[0]) / 2;
  const bridgeMidZ = (bridgeShorePt[1] + islandCenter[1]) / 2;
  const bridgeLen = Math.hypot(islandCenter[0] - bridgeShorePt[0], islandCenter[1] - bridgeShorePt[1]) + 4;
  const bridgeRotY = Math.atan2(
    islandCenter[0] - bridgeShorePt[0],
    islandCenter[1] - bridgeShorePt[1]
  );

  const bridgeGroup = new THREE.Group();
  bridgeGroup.position.set(bridgeMidX, 0, bridgeMidZ);
  bridgeGroup.rotation.y = bridgeRotY;

  const stoneBridgeMat = textures.getStonePbrMaterial({
    key: 'yihai_bridge_stone_pbr',
    baseHex: '#CFC7BC',
    mortarHex: '#847B71',
    cols: 6,
    rows: 8,
    normalStrength: 2.8,
    weathering: 0.4,
    seed: 620,
  });
  const archStoneTrimMat = new THREE.MeshStandardMaterial({ color: '#B5AAA0', roughness: 0.78 });

  const archSegs = 12;
  const bridgeW = 4.6;
  for (let i = 0; i < archSegs; i++) {
    const t0 = i / archSegs - 0.5;
    const t1 = (i + 1) / archSegs - 0.5;
    const tm = (t0 + t1) / 2;
    const archH = Math.cos(tm * Math.PI) * 2.1 + 0.12;
    const segZ = tm * bridgeLen;
    const segL = bridgeLen / archSegs + 0.25;
    const slope = -Math.sin(tm * Math.PI) * ((2.1 * Math.PI) / bridgeLen);

    const deckSeg = new THREE.Mesh(new THREE.BoxGeometry(bridgeW, 0.55, segL), stoneBridgeMat);
    deckSeg.position.set(0, archH, segZ);
    deckSeg.rotation.x = -Math.atan(slope);
    deckSeg.castShadow = true;
    deckSeg.receiveShadow = true;
    bridgeGroup.add(deckSeg);

    for (const side of [-1, 1] as const) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.96, segL), archStoneTrimMat);
      rail.position.set(side * (bridgeW / 2 - 0.18), archH + 0.65, segZ);
      rail.rotation.x = -Math.atan(slope);
      rail.castShadow = true;
      bridgeGroup.add(rail);
    }
  }

  for (const end of [-1, 1] as const) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(bridgeW + 0.4, 2.2, 3.6), archStoneTrimMat);
    pier.position.set(0, -0.7, end * (bridgeLen * 0.38));
    pier.castShadow = true;
    bridgeGroup.add(pier);
  }
  group.add(bridgeGroup);

  // 6. Walkable Cedar Wooden Boardwalk (Tri-channel Wood PBR)
  const boardStart: Vec2 = [-278, 224];
  const boardEnd: Vec2 = [-292, 266];
  const boardMidX = (boardStart[0] + boardEnd[0]) / 2;
  const boardMidZ = (boardStart[1] + boardEnd[1]) / 2;
  const boardLen = Math.hypot(boardEnd[0] - boardStart[0], boardEnd[1] - boardStart[1]);
  const boardRotY = Math.atan2(boardEnd[0] - boardStart[0], boardEnd[1] - boardStart[1]);

  const woodPbr = textures.getWoodDeckPbrSet();
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodPbr.map,
    normalMap: woodPbr.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: woodPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
  });
  const woodPostMat = new THREE.MeshStandardMaterial({ color: '#633F26', roughness: 0.85 });

  const boardGroup = new THREE.Group();
  boardGroup.position.set(boardMidX, 0, boardMidZ);
  boardGroup.rotation.y = boardRotY;

  const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.22, boardLen), woodMat);
  deckMesh.position.set(0, 0.16, 0);
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  boardGroup.add(deckMesh);

  const pilingCount = Math.floor(boardLen / 4.2);
  for (let i = 0; i <= pilingCount; i++) {
    const pz = -boardLen / 2 + (i / pilingCount) * boardLen;
    for (const side of [-1, 1] as const) {
      const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 1.4, 6), woodPostMat);
      piling.position.set(side * 1.85, -0.5, pz);
      boardGroup.add(piling);
    }
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.95, 0.14), woodPostMat);
    post.position.set(-1.95, 0.68, pz);
    post.castShadow = false;
    boardGroup.add(post);
  }
  const topHandrail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, boardLen), woodPostMat);
  topHandrail.position.set(-1.95, 1.12, 0);
  boardGroup.add(topHandrail);
  group.add(boardGroup);

  // 7. "宜海清韵" Stone Stele
  const tabletGroup = new THREE.Group();
  tabletGroup.position.set(-272, 0, 219);
  tabletGroup.rotation.y = Math.PI * 0.25;
  const stoneStele = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.2, 0.65), stoneBridgeMat);
  stoneStele.position.y = 1.5;
  stoneStele.castShadow = true;
  tabletGroup.add(stoneStele);

  const steleTex = textures.createSignTexture({
    title: '宜海清韵',
    subtitle: 'YIHAI LAKE',
    bgColor: '#5B564F',
    textColor: '#F3D899',
    subColor: '#DDD6CA',
    width: 512,
    height: 256,
  });
  const steleFace = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 1.15),
    new THREE.MeshStandardMaterial({ map: steleTex, roughness: 0.7 })
  );
  steleFace.position.set(0, 1.9, 0.34);
  tabletGroup.add(steleFace);
  group.add(tabletGroup);

  const bounds = getBounds(outer);
  const waterCollider: PolygonCollider = {
    kind: 'polygon',
    id: 'yihai_water',
    outer,
    holes: islands,
    minX: bounds.minX - 1,
    maxX: bounds.maxX + 1,
    minZ: bounds.minZ - 1,
    maxZ: bounds.maxZ + 1,
    maxY: 3.5,
    isWater: true,
  };

  const walkableZones: WalkableZone[] = [
    {
      id: 'yihai_stone_bridge',
      cx: bridgeMidX,
      cz: bridgeMidZ,
      halfW: bridgeW / 2 + 0.5,
      halfD: bridgeLen / 2 + 2.0,
      angle: -bridgeRotY,
    },
    {
      id: 'yihai_boardwalk',
      cx: boardMidX,
      cz: boardMidZ,
      halfW: 2.6,
      halfD: boardLen / 2 + 1.5,
      angle: -boardRotY,
    },
  ];

  // Merge all static lake basin, bridge arch segments, railings, boardwalk pilings & stele by material (~75 DC -> ~7 DC!)
  mergeStaticGroupByMaterial(group);

  return {
    group,
    waterCollider,
    walkableZones,
    update: (elapsed: number, isIndoor = false, underLoad = false) => {
      indoorPaused = isIndoor;
      slowReflections = underLoad && currentQuality === 'balanced';
      water.visible = !isIndoor;
      if (!isIndoor) {
        water.material.uniforms['time'].value = elapsed * 0.42;
      }
    },
    setQuality: (tier: QualityTier) => {
      currentQuality = tier;
      forceNextMirror = true;
    },
    forceRefreshReflection: () => {
      forceNextMirror = true;
    },
    applyAtmosphere: (atmo: AtmosphereConfig, sunDir: THREE.Vector3) => {
      const u = water.material.uniforms;
      u['sunDirection'].value.copy(sunDir).normalize();
      u['sunColor'].value.set(atmo.waterSunSpec);
      u['waterColor'].value.set(atmo.waterDeep);
      u['distortionScale'].value = atmo.isNight ? 1.8 : 2.35;
      forceNextMirror = true;
    },
  };
}
