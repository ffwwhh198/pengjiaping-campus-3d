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

export interface GroundAndRoadsResult {
  group: THREE.Group;
  colliders: OBBCollider[];
}

/**
 * Photorealistic layered campus terrain & roads:
 * - 512px tri-channel PBR grass meadow (with exact Yihai Lake basin cutout)
 * - Tri-channel PBR granite plazas & Red Willow ceremonial avenue
 * - Tri-channel PBR asphalt roads (aggregate normalMap + dry tire-wear sheen)
 * - Road curbs, zebra crossings, cast-iron drainage manhole covers & solid vaultable plaza flowerbeds
 */
export function buildGroundAndRoads(textures: TextureFactory): GroundAndRoadsResult {
  const root = new THREE.Group();
  root.name = 'GroundAndRoads';
  const colliders: OBBCollider[] = [];

  // 1. Base Campus Terrain (y = 0.00) WITH exact Yihai Lake outer polygon cut out
  const worldHalf = 1800;
  const groundShape = new THREE.Shape();
  groundShape.moveTo(-worldHalf, -worldHalf);
  groundShape.lineTo(worldHalf, -worldHalf);
  groundShape.lineTo(worldHalf, worldHalf);
  groundShape.lineTo(-worldHalf, worldHalf);
  groundShape.closePath();

  if (YIHAI_LAKE.outer.length >= 3) {
    const lakeHole = new THREE.Path();
    lakeHole.moveTo(YIHAI_LAKE.outer[0][0], -YIHAI_LAKE.outer[0][1]);
    for (let i = 1; i < YIHAI_LAKE.outer.length; i++) {
      lakeHole.lineTo(YIHAI_LAKE.outer[i][0], -YIHAI_LAKE.outer[i][1]);
    }
    lakeHole.closePath();
    groundShape.holes.push(lakeHole);
  }

  const groundGeo = new THREE.ShapeGeometry(groundShape, 4);
  groundGeo.rotateX(-Math.PI / 2);

  const gPos = groundGeo.attributes.position;
  const gUv = groundGeo.attributes.uv;
  for (let i = 0; i < gPos.count; i++) {
    gUv.setXY(i, gPos.getX(i) * 0.015, gPos.getZ(i) * 0.015);
  }
  gUv.needsUpdate = true;

  const grassPbr = textures.getGrassPbrSet();
  const grassMat = new THREE.MeshStandardMaterial({
    map: grassPbr.map,
    normalMap: grassPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: grassPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.65,
  });
  const groundMesh = new THREE.Mesh(groundGeo, grassMat);
  groundMesh.position.y = 0;
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  // 2. Ceremonial Red Willow Plaza / Shuyuan Plaza Axis (1024px Granite PBR)
  const plazaPbr = textures.getGranitePlazaPbrSet(22, 6);
  const plazaMat = new THREE.MeshStandardMaterial({
    map: plazaPbr.map,
    normalMap: plazaPbr.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: plazaPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.05,
    envMapIntensity: 1.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const axisGroup = new THREE.Group();
  const midAxisX = (WEST_GATE_POS[0] + -122) / 2;
  const midAxisZ = (WEST_GATE_POS[1] + -106) / 2;
  axisGroup.position.set(midAxisX, 0, midAxisZ);
  axisGroup.rotation.y = -CAMPUS_AXIS_ANGLE;

  const axisLen = Math.hypot(-122 - WEST_GATE_POS[0], -106 - WEST_GATE_POS[1]) + 14;
  const axisWalk = new THREE.Mesh(new THREE.PlaneGeometry(axisLen, 34), plazaMat);
  axisWalk.rotation.x = -Math.PI / 2;
  axisWalk.position.y = 0.032;
  axisWalk.receiveShadow = true;
  axisGroup.add(axisWalk);

  // Central ornamental granite flowerbeds along Red Willow Plaza
  const curbMat = textures.getStonePbrMaterial({
    key: 'road_curb_granite_pbr',
    baseHex: '#C5C0B6',
    mortarHex: '#847F77',
    cols: 4,
    rows: 4,
    normalStrength: 2.2,
    weathering: 0.35,
    seed: 551,
  });
  const redFlowerMat = new THREE.MeshStandardMaterial({ color: '#BC3747', roughness: 0.88 });
  const goldFlowerMat = new THREE.MeshStandardMaterial({ color: '#D49234', roughness: 0.88 });

  const cosAxis = Math.cos(CAMPUS_AXIS_ANGLE);
  const sinAxis = Math.sin(CAMPUS_AXIS_ANGLE);
  for (let i = -2; i <= 2; i++) {
    const bx = i * 38;
    const bedBorder = new THREE.Mesh(new THREE.BoxGeometry(24, 0.36, 4.6), curbMat);
    bedBorder.position.set(bx, 0.18, 0);
    bedBorder.receiveShadow = true;
    bedBorder.castShadow = true;
    axisGroup.add(bedBorder);

    const flowers = new THREE.Mesh(
      new THREE.BoxGeometry(22.8, 0.3, 3.6),
      i % 2 === 0 ? redFlowerMat : goldFlowerMat
    );
    flowers.position.set(bx, 0.42, 0);
    flowers.receiveShadow = true;
    axisGroup.add(flowers);

    // Solid low OBB collider for each ornamental flowerbed (maxY=0.72 -> blocks walking/cars, jump/vaultable!)
    colliders.push({
      kind: 'obb',
      id: `plaza_flowerbed_${i + 2}`,
      cx: midAxisX + bx * cosAxis,
      cz: midAxisZ + bx * sinAxis,
      halfW: 12.0,
      halfD: 2.35,
      angle: CAMPUS_AXIS_ANGLE,
      maxY: 0.72,
    });
  }

  const villagePlazaPbr = textures.getGranitePlazaPbrSet(12, 12);
  const villagePlazaMat = new THREE.MeshStandardMaterial({
    map: villagePlazaPbr.map,
    normalMap: villagePlazaPbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: villagePlazaPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
  });
  const plazas: [number, number, number, number][] = [
    [136, -152, 62, 50],
    [68, 108, 66, 52],
    [420, 48, 52, 62],
  ];
  for (const [px, pz, pw, pd] of plazas) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(pw, pd), villagePlazaMat);
    p.rotation.x = -Math.PI / 2;
    p.position.set(px, 0.03, pz);
    p.rotation.z = CAMPUS_AXIS_ANGLE;
    p.receiveShadow = true;
    root.add(p);
  }

  root.add(axisGroup);

  // 3. Real OSM Campus Roads (1024px Asphalt PBR with tire-wear specular sheen + aggregate normalMap!)
  const asphaltPbr = textures.getAsphaltPbrSet();
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltPbr.map,
    normalMap: asphaltPbr.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: asphaltPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.06,
    envMapIntensity: 1.1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const pathPbr = textures.getGranitePlazaPbrSet(2, 10);
  const pathMat = new THREE.MeshStandardMaterial({
    map: pathPbr.map,
    normalMap: pathPbr.normalMap,
    roughnessMap: pathPbr.roughnessMap,
    color: '#D5C7BA',
    roughness: 1.0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const roadPositions: number[] = [];
  const roadNormals: number[] = [];
  const roadUvs: number[] = [];

  const pathPositions: number[] = [];
  const pathNormals: number[] = [];
  const pathUvs: number[] = [];

  const curbTransforms: { x: number; z: number; len: number; rotY: number }[] = [];
  const crosswalkSpots: { x: number; z: number; width: number; rotY: number }[] = [];
  const manholeSpots: { x: number; z: number }[] = [];

  const pushQuad = (
    arrPos: number[],
    arrNorm: number[],
    arrUv: number[],
    a: Vec2,
    b: Vec2,
    c: Vec2,
    d: Vec2,
    y: number,
    v0: number,
    v1: number
  ) => {
    arrPos.push(
      a[0], y, a[1],
      b[0], y, b[1],
      c[0], y, c[1],
      a[0], y, a[1],
      c[0], y, c[1],
      d[0], y, d[1]
    );
    for (let k = 0; k < 6; k++) arrNorm.push(0, 1, 0);
    arrUv.push(0, v0, 1, v0, 1, v1, 0, v0, 1, v1, 0, v1);
  };

  for (const road of CAMPUS_ROADS) {
    const isFootpath = road.highway === 'path' || road.highway === 'footway';
    const halfW = road.width / 2;
    const yLevel = isFootpath ? 0.048 : 0.062;
    let accumLen = 0;

    for (let i = 0; i < road.points.length - 1; i++) {
      const p0 = road.points[i];
      const p1 = road.points[i + 1];
      const dx = p1[0] - p0[0];
      const dz = p1[1] - p0[1];
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.8) continue;

      const midX = (p0[0] + p1[0]) / 2;
      const midZ = (p0[1] + p1[1]) / 2;
      if (midX < -445 || midX > 635 || midZ < -415 || midZ > 575) continue;
      if (Math.hypot(midX - YIHAI_LAKE.center[0], midZ - YIHAI_LAKE.center[1]) < 46) continue;

      const ux = dx / segLen;
      const uz = dz / segLen;
      const nx = -uz;
      const nz = ux;

      const s0: Vec2 = [p0[0] - ux * 0.55, p0[1] - uz * 0.55];
      const s1: Vec2 = [p1[0] + ux * 0.55, p1[1] + uz * 0.55];

      const a: Vec2 = [s0[0] - nx * halfW, s0[1] - nz * halfW];
      const b: Vec2 = [s0[0] + nx * halfW, s0[1] + nz * halfW];
      const c: Vec2 = [s1[0] + nx * halfW, s1[1] + nz * halfW];
      const d: Vec2 = [s1[0] - nx * halfW, s1[1] - nz * halfW];

      const v0 = accumLen * 0.08;
      const v1 = (accumLen + segLen) * 0.08;

      if (isFootpath) {
        pushQuad(pathPositions, pathNormals, pathUvs, a, b, c, d, yLevel, v0, v1);
      } else {
        pushQuad(roadPositions, roadNormals, roadUvs, a, b, c, d, yLevel, v0, v1);

        const nearWestGateJunction =
          Math.hypot(midX - (WEST_GATE_POS[0] - 25), midZ - (WEST_GATE_POS[1] - 10)) < 48;
        if (segLen > 18 && road.width >= 7 && road.width <= 12 && !nearWestGateJunction) {
          const rotY = Math.atan2(dx, dz);
          const curbOffset = halfW + 0.16;
          const trimmedLen = Math.max(4, segLen - 8.5);
          curbTransforms.push(
            { x: midX + nx * curbOffset, z: midZ + nz * curbOffset, len: trimmedLen, rotY },
            { x: midX - nx * curbOffset, z: midZ - nz * curbOffset, len: trimmedLen, rotY }
          );
        }

        // Drainage manhole covers spaced cleanly near road shoulders
        if (segLen > 24 && manholeSpots.length < 90 && i % 2 === 0) {
          const side = i % 4 === 0 ? 1 : -1;
          manholeSpots.push({
            x: midX + nx * side * (halfW - 0.9),
            z: midZ + nz * side * (halfW - 0.9),
          });
        }

        if (segLen > 38 && road.width >= 7 && crosswalkSpots.length < 18 && i === 0) {
          crosswalkSpots.push({
            x: p0[0] + ux * 10,
            z: p0[1] + uz * 10,
            width: road.width - 0.8,
            rotY: Math.atan2(dx, dz),
          });
        }
      }

      accumLen += segLen;
    }
  }

  if (roadPositions.length > 0) {
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3));
    roadGeo.setAttribute('normal', new THREE.Float32BufferAttribute(roadNormals, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    root.add(roadMesh);
  }

  if (pathPositions.length > 0) {
    const pathGeo = new THREE.BufferGeometry();
    pathGeo.setAttribute('position', new THREE.Float32BufferAttribute(pathPositions, 3));
    pathGeo.setAttribute('normal', new THREE.Float32BufferAttribute(pathNormals, 3));
    pathGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pathUvs, 2));
    const pathMesh = new THREE.Mesh(pathGeo, pathMat);
    pathMesh.receiveShadow = true;
    root.add(pathMesh);
  }

  // Instanced Curbs
  const dummy = new THREE.Object3D();
  if (curbTransforms.length > 0) {
    const curbGeo = new THREE.BoxGeometry(0.28, 0.16, 1);
    const curbMesh = new THREE.InstancedMesh(curbGeo, curbMat, curbTransforms.length);
    curbMesh.castShadow = false; // Low 16cm road curbs skip shadow pass
    curbMesh.receiveShadow = true;
    curbTransforms.forEach((ct, idx) => {
      dummy.position.set(ct.x, 0.08, ct.z);
      dummy.rotation.set(0, ct.rotY, 0);
      dummy.scale.set(1, 1, ct.len);
      dummy.updateMatrix();
      curbMesh.setMatrixAt(idx, dummy.matrix);
    });
    curbMesh.instanceMatrix.needsUpdate = true;
    root.add(curbMesh);
  }

  // Instanced Cast-Iron Road Drainage Manhole Covers (micro realism on campus streets!)
  manholeSpots.push(
    { x: WEST_GATE_POS[0] - 20, z: WEST_GATE_POS[1] - 4.5 },
    { x: WEST_GATE_POS[0] - 32, z: WEST_GATE_POS[1] - 13.5 }
  );
  if (manholeSpots.length > 0) {
    const mhGeo = new THREE.CylinderGeometry(0.42, 0.44, 0.03, 16);
    const mhMat = new THREE.MeshStandardMaterial({
      color: '#34383F',
      roughness: 0.42,
      metalness: 0.78,
      envMapIntensity: 1.35,
    });
    const mhInst = new THREE.InstancedMesh(mhGeo, mhMat, manholeSpots.length);
    mhInst.receiveShadow = true;
    manholeSpots.forEach((m, idx) => {
      dummy.position.set(m.x, 0.072, m.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mhInst.setMatrixAt(idx, dummy.matrix);
    });
    mhInst.instanceMatrix.needsUpdate = true;
    root.add(mhInst);
  }

  // Zebra Crossings
  crosswalkSpots.push(
    {
      x: WEST_GATE_POS[0] - 18,
      z: WEST_GATE_POS[1] - 7,
      width: 12,
      rotY: Math.atan2(Math.cos(CAMPUS_AXIS_ANGLE), Math.sin(CAMPUS_AXIS_ANGLE)),
    },
    {
      x: -145,
      z: -116,
      width: 11,
      rotY: Math.atan2(Math.cos(CAMPUS_AXIS_ANGLE), Math.sin(CAMPUS_AXIS_ANGLE)),
    },
    {
      x: 115,
      z: -18,
      width: 9,
      rotY: Math.atan2(Math.cos(CAMPUS_AXIS_ANGLE), Math.sin(CAMPUS_AXIS_ANGLE)),
    }
  );

  const stripeGeo = new THREE.PlaneGeometry(0.55, 3.6);
  stripeGeo.rotateX(-Math.PI / 2);
  const stripeMat = new THREE.MeshStandardMaterial({
    color: '#E6E9EE',
    roughness: 0.76,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const stripeTotal = crosswalkSpots.length * 7;
  const zebraInst = new THREE.InstancedMesh(stripeGeo, stripeMat, stripeTotal);
  zebraInst.receiveShadow = true;
  let sIdx = 0;
  for (const spot of crosswalkSpots) {
    const perpX = Math.cos(spot.rotY);
    const perpZ = -Math.sin(spot.rotY);
    const step = spot.width / 7;
    for (let k = 0; k < 7; k++) {
      const off = (k - 3) * step;
      dummy.position.set(spot.x + perpX * off, 0.092, spot.z + perpZ * off);
      dummy.rotation.set(0, spot.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      zebraInst.setMatrixAt(sIdx++, dummy.matrix);
    }
  }
  zebraInst.instanceMatrix.needsUpdate = true;
  root.add(zebraInst);

  // Merge static flowerbeds, granite plazas & road surfaces by material!
  mergeStaticGroupByMaterial(root);

  return { group: root, colliders };
}
