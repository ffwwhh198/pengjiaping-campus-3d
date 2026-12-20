import * as THREE from 'three';
import type { BuildingStyle, CampusBuildingData, Vec2 } from '../data/campusData';
import type { PolygonCollider } from './CollisionTypes';
import type { TextureFactory } from './TextureFactory';
import { mergeStaticGroupByMaterial } from '../utils/staticBatchMerge';

export interface OsmBuildingsResult {
  group: THREE.Group;
  colliders: PolygonCollider[];
}

function buildShapeFromPolys(outer: Vec2[], inners: Vec2[][]): THREE.Shape | null {
  if (!outer || outer.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(outer[0][0], -outer[0][1]);
  for (let i = 1; i < outer.length; i++) {
    shape.lineTo(outer[i][0], -outer[i][1]);
  }
  shape.closePath();

  for (const holePts of inners) {
    if (!holePts || holePts.length < 3) continue;
    const hole = new THREE.Path();
    hole.moveTo(holePts[0][0], -holePts[0][1]);
    for (let i = 1; i < holePts.length; i++) {
      hole.lineTo(holePts[i][0], -holePts[i][1]);
    }
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

function applyMetricFacadeUVs(
  geo: THREE.BufferGeometry,
  tileWidthM: number,
  tileHeightM: number,
  baseY = 0
): void {
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);

    if (Math.abs(ny) > 0.72) {
      uv.setXY(i, vx * 0.08, vz * 0.08);
    } else {
      const hLen = Math.hypot(nx, nz) || 1;
      const tx = -nz / hLen;
      const tz = nx / hLen;
      const u = (vx * tx + vz * tz) / tileWidthM;
      const v = (vy - baseY) / tileHeightM;
      uv.setXY(i, u, v);
    }
  }
  uv.needsUpdate = true;
}

function getBounds2D(pts: Vec2[]) {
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

function getEdgeInfo(p0: Vec2, p1: Vec2, polyCentroid: Vec2) {
  const dx = p1[0] - p0[0];
  const dz = p1[1] - p0[1];
  const length = Math.hypot(dx, dz) || 1;
  let nx = dz / length;
  let nz = -dx / length;
  const midX = (p0[0] + p1[0]) / 2;
  const midZ = (p0[1] + p1[1]) / 2;
  if ((midX - polyCentroid[0]) * nx + (midZ - polyCentroid[1]) * nz < 0) {
    nx = -nx;
    nz = -nz;
  }
  return {
    midX,
    midZ,
    normalX: nx,
    normalZ: nz,
    edgeAngle: Math.atan2(nx, nz),
    length,
    ux: dx / length,
    uz: dz / length,
  };
}

function findPrimaryFacadeEdge(outer: Vec2[], centroid: Vec2) {
  if (!outer || outer.length < 3) return null;
  let best = getEdgeInfo(outer[0], outer[1], centroid);
  for (let i = 1; i < outer.length - 1; i++) {
    const cur = getEdgeInfo(outer[i], outer[i + 1], centroid);
    if (cur.length > best.length) best = cur;
  }
  return best;
}

/**
 * Photorealistic OSM Building Builder:
 * - Full 1024px tri-channel PBR terracotta/brick/stone facades with recessed window normal maps
 * - MeshPhysicalMaterial sky-reflecting 2-story glass entrance lobbies & brushed-steel step handrails
 * - 3D architectural relief: projecting vertical shading pilasters, roof parapet coping stones,
 *   rooftop mechanical penthouses, and batched InstancedMesh outdoor AC condenser units!
 */
export function buildOsmCampusBuildings(
  buildings: CampusBuildingData[],
  textures: TextureFactory
): OsmBuildingsResult {
  const root = new THREE.Group();
  root.name = 'OsmCampusBuildings';
  const colliders: PolygonCollider[] = [];

  const academicMat = textures.createFacadeMaterial({
    key: 'lut_academic_terracotta_pbr',
    wallColor: '#BE634E',
    trimColor: '#E5E0D6',
    glassTop: '#325268',
    glassBottom: '#1B3142',
    cols: 4,
    rows: 4,
    litChance: 0.48,
    emissiveScale: 1.05,
    seed: 101,
  });

  const academicCourtyardMat = textures.createFacadeMaterial({
    key: 'lut_academic_courtyard_pbr',
    wallColor: '#B55743',
    trimColor: '#E8E3DA',
    glassTop: '#2E4C62',
    glassBottom: '#192E3D',
    cols: 4,
    rows: 4,
    litChance: 0.52,
    emissiveScale: 1.1,
    seed: 202,
  });

  const dormMat = textures.createFacadeMaterial({
    key: 'lut_dorm_salmon_pbr',
    wallColor: '#CA765C',
    trimColor: '#ECE8E0',
    glassTop: '#365064',
    glassBottom: '#203240',
    cols: 5,
    rows: 4,
    litChance: 0.58,
    emissiveScale: 1.2,
    seed: 303,
  });

  const diningMat = textures.createFacadeMaterial({
    key: 'lut_dining_hall_pbr',
    wallColor: '#C26C52',
    trimColor: '#EAE4DA',
    glassTop: '#42667C',
    glassBottom: '#243C4C',
    cols: 4,
    rows: 3,
    litChance: 0.8,
    emissiveScale: 1.4,
    ribbonStyle: true,
    seed: 404,
  });

  const sportsHallMat = textures.createFacadeMaterial({
    key: 'lut_sports_hall_pbr',
    wallColor: '#B55846',
    trimColor: '#D6D9DE',
    glassTop: '#355D76',
    glassBottom: '#1E3647',
    cols: 5,
    rows: 3,
    litChance: 0.65,
    emissiveScale: 1.25,
    ribbonStyle: true,
    seed: 505,
  });

  const modernTowerMat = textures.createFacadeMaterial({
    key: 'lut_modern_tower_pbr',
    wallColor: '#D6DADD',
    trimColor: '#EFF1F3',
    glassTop: '#4A708B',
    glassBottom: '#26445A',
    cols: 5,
    rows: 5,
    litChance: 0.54,
    emissiveScale: 1.1,
    brickPattern: false,
    seed: 606,
  });

  const utilityMat = textures.createFacadeMaterial({
    key: 'lut_utility_pbr',
    wallColor: '#C4B5A2',
    trimColor: '#E2DDD4',
    glassTop: '#354957',
    glassBottom: '#20303B',
    cols: 3,
    rows: 2,
    litChance: 0.35,
    emissiveScale: 0.85,
    seed: 707,
  });

  const plinthStoneMat = textures.getStonePbrMaterial({
    key: 'osm_plinth_stone_pbr',
    baseHex: '#969088',
    mortarHex: '#5E5852',
    cols: 6,
    rows: 6,
    repeatX: 2,
    repeatY: 1,
    normalStrength: 3.0,
    weathering: 0.55,
    seed: 310,
  });

  const corniceTrimMat = textures.getStonePbrMaterial({
    key: 'osm_cornice_trim_pbr',
    baseHex: '#E5E1D8',
    mortarHex: '#B6B0A6',
    cols: 8,
    rows: 8,
    repeatX: 2,
    repeatY: 1,
    normalStrength: 1.8,
    weathering: 0.2,
    seed: 311,
  });

  const roofDeckMat = new THREE.MeshStandardMaterial({
    color: '#918E88',
    roughness: 0.92,
    metalness: 0.04,
  });

  const roofParapetMat = new THREE.MeshStandardMaterial({
    color: '#D5D0C6',
    roughness: 0.8,
  });

  const roofUnitMat = new THREE.MeshStandardMaterial({
    color: '#B2AFA8',
    roughness: 0.82,
    metalness: 0.15,
  });

  const steelRailMat = new THREE.MeshStandardMaterial({
    color: '#CBD2DA',
    roughness: 0.24,
    metalness: 0.88,
    envMapIntensity: 1.55,
  });

  // Reflective physical glass entrance lobbies for all campus halls
  const lobbyGlassMat = textures.createPhysicalGlassCurtainMaterial({
    key: 'osm_lobby_phys_glass',
    tintHex: '#1C394E',
    cols: 4,
    rows: 2,
    litChance: 0.88,
    emissiveScale: 1.35,
    seed: 312,
  });

  const matForStyle = (style: BuildingStyle): THREE.MeshStandardMaterial => {
    switch (style) {
      case 'academic_courtyard':
        return academicCourtyardMat;
      case 'academic':
        return academicMat;
      case 'dorm':
        return dormMat;
      case 'dining':
        return diningMat;
      case 'sports_hall':
        return sportsHallMat;
      case 'modern_tower':
        return modernTowerMat;
      default:
        return utilityMat;
    }
  };

  const labeledBuildingList = [
    '舒卷楼',
    '观成楼',
    '集贤楼',
    '蔚云楼',
    '抒望楼',
    '石化楼',
    '田家炳科学实验楼',
    '文理楼',
    '机电楼',
    '格致楼',
    '裕香楼',
    '裕谷楼',
    '体育训练馆',
    '延英楼',
    '敦雅楼',
  ];
  const labeledBuildingNames = new Set(labeledBuildingList);

  // Pack ALL 15 building rooftop signboards into ONE single 1024x1024 Texture Atlas (15 DC & 15 Tex -> 1 DC & 1 Tex!)
  const atlasCols = 3;
  const atlasRows = 5;
  const atlasCanvas = document.createElement('canvas');
  atlasCanvas.width = 1024;
  atlasCanvas.height = 1024;
  const aCtx = atlasCanvas.getContext('2d')!;
  const cellW = atlasCanvas.width / atlasCols;
  const cellH = atlasCanvas.height / atlasRows;
  const signAtlasIndex = new Map<string, number>();

  labeledBuildingList.forEach((title, idx) => {
    signAtlasIndex.set(title, idx);
    const col = idx % atlasCols;
    const row = Math.floor(idx / atlasCols);
    const x0 = col * cellW;
    const y0 = row * cellH;
    aCtx.fillStyle = '#252D38';
    aCtx.fillRect(x0, y0, cellW, cellH);
    aCtx.strokeStyle = '#C5A059';
    aCtx.lineWidth = 6;
    aCtx.strokeRect(x0 + 6, y0 + 6, cellW - 12, cellH - 12);
    aCtx.textAlign = 'center';
    aCtx.textBaseline = 'middle';
    const fontSize = title.length >= 6 ? 34 : 52;
    aCtx.font = `700 ${fontSize}px "Noto Serif SC", "PingFang SC", "Microsoft YaHei", serif`;
    aCtx.fillStyle = '#F7DB8E';
    aCtx.fillText(title, x0 + cellW / 2, y0 + cellH / 2);
  });
  const signAtlasTex = new THREE.CanvasTexture(atlasCanvas);
  signAtlasTex.colorSpace = THREE.SRGBColorSpace;
  signAtlasTex.generateMipmaps = true;
  signAtlasTex.minFilter = THREE.LinearMipmapLinearFilter;
  signAtlasTex.needsUpdate = true;
  const sharedSignMat = new THREE.MeshStandardMaterial({
    map: signAtlasTex,
    roughness: 0.35,
    metalness: 0.35,
    emissive: new THREE.Color('#FFD17A'),
    emissiveMap: signAtlasTex,
    emissiveIntensity: 0.45,
  });
  textures.emissiveWindowMaterials.push({ mat: sharedSignMat, baseScale: 1.0 });

  // Collect batched 3D architectural relief elements (vertical facade pilasters & outdoor AC condenser units)
  const pilasterSpots: { x: number; y: number; z: number; h: number; rotY: number }[] = [];
  const acUnitSpots: { x: number; y: number; z: number; rotY: number }[] = [];

  for (const b of buildings) {
    if (b.skipGenericExtrude) continue;
    if (!b.outers || b.outers.length === 0) continue;

    const wallMat = matForStyle(b.style);
    const bGroup = new THREE.Group();
    bGroup.name = `Building_${b.id}_${b.name || 'unnamed'}`;

    const plinthH = 1.4;
    const bodyH = Math.max(4.5, b.height - plinthH);
    const floorTileH = b.style === 'modern_tower' ? 16.5 : b.style === 'dining' ? 13.5 : 15.2;
    const tileW = b.style === 'dorm' ? 13.5 : 15.0;

    for (let oi = 0; oi < b.outers.length; oi++) {
      const outer = b.outers[oi];
      const inners = oi === 0 ? b.inners : [];
      const shape = buildShapeFromPolys(outer, inners);
      if (!shape) continue;

      // 1. Weathered grounded stone plinth (-0.35m below ground -> zero floating)
      const plinthGeo = new THREE.ExtrudeGeometry(shape, {
        depth: plinthH + 0.35,
        bevelEnabled: true,
        bevelThickness: 0.08,
        bevelSize: 0.28,
        bevelSegments: 1,
      });
      plinthGeo.rotateX(-Math.PI / 2);
      plinthGeo.translate(0, -0.35, 0);
      applyMetricFacadeUVs(plinthGeo, 10, 4, -0.35);
      const plinthMesh = new THREE.Mesh(plinthGeo, [roofDeckMat, plinthStoneMat]);
      plinthMesh.castShadow = true;
      plinthMesh.receiveShadow = true;
      bGroup.add(plinthMesh);

      // 2. Main tri-channel PBR architectural volume
      const bodyGeo = new THREE.ExtrudeGeometry(shape, {
        depth: bodyH,
        bevelEnabled: false,
      });
      bodyGeo.rotateX(-Math.PI / 2);
      bodyGeo.translate(0, plinthH, 0);
      applyMetricFacadeUVs(bodyGeo, tileW, floorTileH, plinthH);
      const bodyMesh = new THREE.Mesh(bodyGeo, [roofDeckMat, wallMat]);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      bGroup.add(bodyMesh);

      // 3. Projecting concrete cornice + raised roof parapet + stone coping cap
      const corniceGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.58,
        bevelEnabled: true,
        bevelThickness: 0.08,
        bevelSize: 0.44,
        bevelSegments: 1,
      });
      corniceGeo.rotateX(-Math.PI / 2);
      corniceGeo.translate(0, b.height - 0.16, 0);
      const corniceMesh = new THREE.Mesh(corniceGeo, [roofDeckMat, corniceTrimMat]);
      corniceMesh.castShadow = true;
      corniceMesh.receiveShadow = true;
      bGroup.add(corniceMesh);

      const parapetGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 1.05,
        bevelEnabled: false,
      });
      parapetGeo.rotateX(-Math.PI / 2);
      parapetGeo.translate(0, b.height + 0.4, 0);
      const parapetMesh = new THREE.Mesh(parapetGeo, [roofDeckMat, roofParapetMat]);
      parapetMesh.castShadow = true;
      parapetMesh.receiveShadow = true;
      bGroup.add(parapetMesh);

      // Rooftop mechanical/elevator penthouse
      if (b.area > 900) {
        const penthouseW = Math.min(14, Math.sqrt(b.area) * 0.2);
        const penthouseD = Math.min(10, Math.sqrt(b.area) * 0.15);
        const px = outer[0][0] * 0.72 + b.center[0] * 0.28;
        const pz = outer[0][1] * 0.72 + b.center[1] * 0.28;
        const penthouse = new THREE.Mesh(
          new THREE.BoxGeometry(penthouseW, 2.7, penthouseD),
          roofUnitMat
        );
        penthouse.position.set(px, b.height + 2.45, pz);
        penthouse.rotation.y = -b.angle;
        penthouse.castShadow = true;
        penthouse.receiveShadow = true;
        bGroup.add(penthouse);
      }

      // 4. Batched 3D vertical shading pilasters & outdoor AC condenser units along long outer walls!
      if (oi === 0 && (b.style === 'academic_courtyard' || b.style === 'academic' || b.style === 'dorm')) {
        for (let ei = 0; ei < outer.length - 1; ei++) {
          const edge = getEdgeInfo(outer[ei], outer[ei + 1], b.center);
          if (edge.length < 18) continue;

          // Projecting vertical pilasters every ~10m on major academic buildings (breaks up flat walls!)
          if (b.style !== 'dorm' && pilasterSpots.length < 720) {
            const pCount = Math.floor(edge.length / 10.5);
            for (let k = 1; k < pCount; k++) {
              const frac = k / pCount;
              const px = outer[ei][0] + (outer[ei + 1][0] - outer[ei][0]) * frac + edge.normalX * 0.28;
              const pz = outer[ei][1] + (outer[ei + 1][1] - outer[ei][1]) * frac + edge.normalZ * 0.28;
              pilasterSpots.push({
                x: px,
                y: plinthH + bodyH / 2,
                z: pz,
                h: bodyH + 0.4,
                rotY: edge.edgeAngle,
              });
            }
          }

          // Realistic exterior AC units tucked cleanly between window bays on dorms & academic buildings
          if (acUnitSpots.length < 950 && ei % 2 === 0) {
            const acCols = Math.min(5, Math.floor(edge.length / 9));
            const acRows = Math.min(4, Math.max(2, b.floors - 2));
            for (let c = 1; c <= acCols; c++) {
              const frac = c / (acCols + 1);
              const bx = outer[ei][0] + (outer[ei + 1][0] - outer[ei][0]) * frac + edge.normalX * 0.34;
              const bz = outer[ei][1] + (outer[ei + 1][1] - outer[ei][1]) * frac + edge.normalZ * 0.34;
              for (let r = 0; r < acRows; r++) {
                if (acUnitSpots.length >= 950) break;
                acUnitSpots.push({
                  x: bx,
                  y: plinthH + 2.6 + r * 3.65,
                  z: bz,
                  rotY: edge.edgeAngle,
                });
              }
            }
          }
        }
      }

      // 5. Detailed Portico Canopy, Physical Glass Lobby, Stepped Entry + Stainless Steel Handrails & Nameplate
      if (oi === 0 && (labeledBuildingNames.has(b.name) || b.style === 'dining')) {
        const edge = findPrimaryFacadeEdge(outer, b.center);
        if (edge && edge.length >= 16) {
          const portico = new THREE.Group();
          portico.position.set(
            edge.midX + edge.normalX * 1.4,
            0,
            edge.midZ + edge.normalZ * 1.4
          );
          portico.rotation.y = edge.edgeAngle;

          const pW = Math.min(16.5, edge.length * 0.42);
          const lobby = new THREE.Mesh(new THREE.BoxGeometry(pW - 1.2, 6.5, 2.2), lobbyGlassMat);
          lobby.position.set(0, 3.25, -0.5);
          portico.add(lobby);

          const canopyBeam = new THREE.Mesh(new THREE.BoxGeometry(pW + 2.4, 1.15, 4.6), corniceTrimMat);
          canopyBeam.position.set(0, 6.85, 0.85);
          canopyBeam.castShadow = true;
          canopyBeam.receiveShadow = true;
          portico.add(canopyBeam);

          for (const side of [-1, 1] as const) {
            const col = new THREE.Mesh(new THREE.BoxGeometry(0.95, 6.85, 0.95), corniceTrimMat);
            col.position.set(side * (pW / 2 - 0.1), 3.42, 2.5);
            col.castShadow = true;
            col.receiveShadow = true;
            portico.add(col);
          }

          // Multi-step granite entrance stairs + stainless steel handrails
          for (let st = 0; st < 3; st++) {
            const stepM = new THREE.Mesh(
              new THREE.BoxGeometry(pW + 2.6 + st * 0.5, 0.22 * (3 - st), 1.05),
              plinthStoneMat
            );
            stepM.position.set(0, 0.11 * (3 - st), 2.1 + st * 0.95);
            stepM.receiveShadow = true;
            stepM.castShadow = true;
            portico.add(stepM);
          }
          for (const side of [-1, 1] as const) {
            const hRail = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.1, 6), steelRailMat);
            hRail.rotation.x = Math.PI / 2 + 0.2;
            hRail.position.set(side * (pW * 0.36), 1.18, 3.0);
            portico.add(hRail);
          }

          const atlasIdx = b.name ? signAtlasIndex.get(b.name) : undefined;
          if (atlasIdx !== undefined) {
            const col = atlasIdx % atlasCols;
            const row = Math.floor(atlasIdx / atlasCols);
            const u0 = col / atlasCols;
            const u1 = (col + 1) / atlasCols;
            // Canvas y=0 is top, WebGL v=1 is top!
            const v1 = 1 - row / atlasRows;
            const v0 = 1 - (row + 1) / atlasRows;

            const boardW = Math.min(12.5, Math.max(7.2, b.name.length * 2.1));
            const signGeo = new THREE.BoxGeometry(boardW, 2.1, 0.38);
            const sUv = signGeo.attributes.uv;
            for (let ui = 0; ui < sUv.count; ui++) {
              sUv.setXY(
                ui,
                u0 + sUv.getX(ui) * (u1 - u0),
                v0 + sUv.getY(ui) * (v1 - v0)
              );
            }
            sUv.needsUpdate = true;
            const signBox = new THREE.Mesh(signGeo, sharedSignMat);
            signBox.position.set(0, b.height + 2.5, -1.2);
            portico.add(signBox);
          }

          bGroup.add(portico);
        }
      }

      const bounds = getBounds2D(outer);
      colliders.push({
        kind: 'polygon',
        id: `bldg_${b.id}_${oi}`,
        outer,
        holes: inners.length > 0 ? inners : undefined,
        minX: bounds.minX - 0.8,
        maxX: bounds.maxX + 0.8,
        minZ: bounds.minZ - 0.8,
        maxZ: bounds.maxZ + 0.8,
        maxY: b.height + 2,
      });
    }

    root.add(bGroup);
  }

  // Batched InstancedMesh for projecting architectural pilasters (1 draw call!)
  const dummy = new THREE.Object3D();
  if (pilasterSpots.length > 0) {
    const pilasterGeo = new THREE.BoxGeometry(0.68, 1, 0.56);
    const pilasterInst = new THREE.InstancedMesh(pilasterGeo, corniceTrimMat, pilasterSpots.length);
    pilasterInst.castShadow = false; // Micro wall relief skips expensive shadow pass!
    pilasterInst.receiveShadow = true;
    pilasterSpots.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.set(1, p.h, 1);
      dummy.updateMatrix();
      pilasterInst.setMatrixAt(idx, dummy.matrix);
    });
    pilasterInst.instanceMatrix.needsUpdate = true;
    root.add(pilasterInst);
  }

  // Batched InstancedMesh for outdoor AC condenser units (1 draw call!)
  if (acUnitSpots.length > 0) {
    const acGeo = new THREE.BoxGeometry(0.92, 0.64, 0.44);
    const acMat = new THREE.MeshStandardMaterial({
      color: '#D7D5CE',
      roughness: 0.65,
      metalness: 0.25,
    });
    const acInst = new THREE.InstancedMesh(acGeo, acMat, acUnitSpots.length);
    acInst.castShadow = false; // 950 outdoor AC units skip shadow pass!
    acInst.receiveShadow = true;
    acUnitSpots.forEach((a, idx) => {
      dummy.position.set(a.x, a.y, a.z);
      dummy.rotation.set(0, a.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      acInst.setMatrixAt(idx, dummy.matrix);
    });
    acInst.instanceMatrix.needsUpdate = true;
    root.add(acInst);
  }

  // Merge ALL ~60 static OSM buildings + porticos + parapets by shared material (~640 DC -> ~22 DC!)
  mergeStaticGroupByMaterial(root);

  return { group: root, colliders };
}
