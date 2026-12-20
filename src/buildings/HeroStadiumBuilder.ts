import * as THREE from 'three';
import {
  BASKETBALL_COURTS,
  EAST_STADIUM_PITCH,
  WEST_STADIUM_PITCH,
} from '../data/campusData';
import type { OBBCollider } from './CollisionTypes';
import type { TextureFactory } from './TextureFactory';
import { mergeStaticGroupByMaterial } from '../utils/staticBatchMerge';

export interface HeroStadiumResult {
  group: THREE.Group;
  colliders: OBBCollider[];
  floodlightMats: THREE.MeshStandardMaterial[];
}

function createOvalTrackMesh(
  straightLen: number,
  innerRadius: number,
  trackWidth: number,
  trackMat: THREE.Material
): THREE.Mesh {
  const outerRadius = innerRadius + trackWidth;
  const halfS = straightLen / 2;

  const shape = new THREE.Shape();
  shape.absarc(0, halfS, outerRadius, 0, Math.PI, false);
  shape.absarc(0, -halfS, outerRadius, Math.PI, Math.PI * 2, false);
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, halfS, innerRadius, 0, Math.PI, false);
  hole.absarc(0, -halfS, innerRadius, Math.PI, Math.PI * 2, false);
  hole.closePath();
  shape.holes.push(hole);

  const geo = new THREE.ShapeGeometry(shape, 44);
  geo.rotateX(-Math.PI / 2);

  // Assign radial UV so lane stripes follow the track curve smoothly
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const cz = Math.max(-halfS, Math.min(halfS, z));
    const dist = Math.hypot(x, z - cz);
    const u = Math.max(0, Math.min(1, (dist - innerRadius) / trackWidth));
    const v = (z + outerRadius + halfS) * 0.04;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, trackMat);
  mesh.receiveShadow = true;
  return mesh;
}

function createGoalpost(whiteMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const w = 7.32;
  const h = 2.44;
  const d = 1.9;
  const r = 0.09;

  const postGeo = new THREE.CylinderGeometry(r, r, h, 8);
  const leftPost = new THREE.Mesh(postGeo, whiteMat);
  leftPost.position.set(-w / 2, h / 2, 0);
  g.add(leftPost);

  const rightPost = new THREE.Mesh(postGeo, whiteMat);
  rightPost.position.set(w / 2, h / 2, 0);
  g.add(rightPost);

  const barGeo = new THREE.CylinderGeometry(r, r, w + r * 2, 8);
  barGeo.rotateZ(Math.PI / 2);
  const crossBar = new THREE.Mesh(barGeo, whiteMat);
  crossBar.position.set(0, h, 0);
  g.add(crossBar);

  // Subtle translucent goal net box
  const netMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    wireframe: true,
    transparent: true,
    opacity: 0.35,
  });
  const net = new THREE.Mesh(new THREE.BoxGeometry(w, h, d, 10, 4, 3), netMat);
  net.position.set(0, h / 2, -d / 2);
  g.add(net);

  return g;
}

function buildTrackField(
  cx: number,
  cz: number,
  rotY: number,
  withHeroGrandstand: boolean,
  textures: TextureFactory,
  floodlightMats: THREE.MeshStandardMaterial[],
  colliders: OBBCollider[],
  namePrefix: string
): THREE.Group {
  const group = new THREE.Group();
  group.name = namePrefix;
  group.position.set(cx, 0, cz);
  group.rotation.y = rotY;

  const trackTex = textures.getTrackTexture();
  const trackMat = new THREE.MeshStandardMaterial({
    map: trackTex,
    roughness: 0.85,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const apronMat = new THREE.MeshStandardMaterial({
    color: '#919A98',
    roughness: 0.9,
  });

  const pitchMat = new THREE.MeshStandardMaterial({
    map: textures.getSoccerPitchTexture(),
    roughness: 0.9,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const whiteMetalMat = new THREE.MeshStandardMaterial({
    color: '#F4F6F8',
    roughness: 0.35,
    metalness: 0.4,
  });

  // 1. Concrete track outer apron & green D-zone infill
  const infillGeo = new THREE.Shape();
  const halfS = 44;
  const innerR = 35.5;
  infillGeo.absarc(0, halfS, innerR + 0.2, 0, Math.PI, false);
  infillGeo.absarc(0, -halfS, innerR + 0.2, Math.PI, Math.PI * 2, false);
  infillGeo.closePath();
  const innerFillMesh = new THREE.Mesh(
    new THREE.ShapeGeometry(infillGeo, 36).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#46763A', roughness: 0.92 })
  );
  innerFillMesh.position.y = 0.055;
  innerFillMesh.receiveShadow = true;
  group.add(innerFillMesh);

  // Outer perimeter concrete track apron
  const apronShape = new THREE.Shape();
  apronShape.absarc(0, halfS, innerR + 13.5, 0, Math.PI, false);
  apronShape.absarc(0, -halfS, innerR + 13.5, Math.PI, Math.PI * 2, false);
  apronShape.closePath();
  const apronMesh = new THREE.Mesh(
    new THREE.ShapeGeometry(apronShape, 36).rotateX(-Math.PI / 2),
    apronMat
  );
  apronMesh.position.y = 0.04;
  apronMesh.receiveShadow = true;
  group.add(apronMesh);

  // 2. 8-lane synthetic red running track (400m)
  const trackMesh = createOvalTrackMesh(halfS * 2, innerR, 10.2, trackMat);
  trackMesh.position.y = 0.068;
  group.add(trackMesh);

  // 3. Striped soccer pitch with crisp FIFA markings
  const pitchMesh = new THREE.Mesh(new THREE.PlaneGeometry(66, 102), pitchMat);
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0.085;
  pitchMesh.receiveShadow = true;
  group.add(pitchMesh);

  // Football goals at both ends
  const northGoal = createGoalpost(whiteMetalMat);
  northGoal.position.set(0, 0.09, -49.2);
  group.add(northGoal);

  const southGoal = createGoalpost(whiteMetalMat);
  southGoal.position.set(0, 0.09, 49.2);
  southGoal.rotation.y = Math.PI;
  group.add(southGoal);

  // 4. Grandstand (Hero wavy multi-arch canopy on West side matching 11_stadium_grandstand.png)
  const standLen = withHeroGrandstand ? 104 : 76;
  const standX = withHeroGrandstand ? -55.5 : -52.5;
  const terracottaMat = new THREE.MeshStandardMaterial({
    map: textures.getAshlarStoneTexture('#C6705A', 6, 2),
    roughness: 0.78,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: '#DEDCD5',
    roughness: 0.8,
  });
  const seatMat = new THREE.MeshStandardMaterial({
    color: '#9C4D3E',
    roughness: 0.72,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: '#E6E9EC',
    roughness: 0.42,
    metalness: 0.15,
    side: THREE.DoubleSide,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#5A636E',
    roughness: 0.38,
    metalness: 0.7,
  });

  // Grandstand lower enclosed volume (houses clinic/sports office underneath, grounded -0.3m)
  const standBase = new THREE.Mesh(new THREE.BoxGeometry(15, 7.6, standLen), terracottaMat);
  standBase.position.set(standX - 3.5, 3.5, 0);
  standBase.castShadow = true;
  standBase.receiveShadow = true;
  group.add(standBase);

  // Stepped concrete bleacher tiers facing the pitch (+X)
  const tiers = 9;
  for (let t = 0; t < tiers; t++) {
    const ty = 0.9 + t * 0.72;
    const tx = standX + 6.4 - t * 1.15;
    const tierMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.25, 0.72, standLen - 4),
      t % 3 === 1 ? seatMat : concreteMat
    );
    tierMesh.position.set(tx, ty, 0);
    tierMesh.castShadow = true;
    tierMesh.receiveShadow = true;
    group.add(tierMesh);
  }

  // End stair towers framing the grandstand
  for (const side of [-1, 1] as const) {
    const endWall = new THREE.Mesh(new THREE.BoxGeometry(14, 9.2, 3.4), concreteMat);
    endWall.position.set(standX - 1.5, 4.4, side * (standLen / 2 - 1.7));
    endWall.castShadow = true;
    group.add(endWall);
  }

  // Iconic wavy multi-arch cantilevered white canopy over central VIP stand (matching 11_stadium_grandstand.png)
  if (withHeroGrandstand) {
    const archCount = 6;
    const bayLen = 8.4;
    const canopySpan = archCount * bayLen;
    for (let i = 0; i < archCount; i++) {
      const bz = -canopySpan / 2 + bayLen * (i + 0.5);
      // Curved shell segment
      const archGeo = new THREE.CylinderGeometry(
        bayLen * 0.54,
        bayLen * 0.54,
        14.5,
        14,
        1,
        true,
        -Math.PI * 0.36,
        Math.PI * 0.72
      );
      archGeo.rotateZ(Math.PI / 2);
      const archMesh = new THREE.Mesh(archGeo, canopyMat);
      archMesh.position.set(standX + 1.2, 11.4, bz);
      archMesh.scale.set(1, 0.42, 1);
      archMesh.castShadow = true;
      group.add(archMesh);

      // Curved steel support mast & mast pinnacle behind each arch junction
      const mastZ = -canopySpan / 2 + bayLen * i;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 16.5, 8), steelMat);
      mast.position.set(standX - 4.8, 8.2, mastZ);
      mast.castShadow = true;
      group.add(mast);

      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 9.5, 6), steelMat);
      strut.position.set(standX - 0.5, 13.0, mastZ);
      strut.rotation.z = -1.15;
      group.add(strut);
    }
    // Final mast
    const lastMast = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 16.5, 8), steelMat);
    lastMast.position.set(standX - 4.8, 8.2, canopySpan / 2);
    group.add(lastMast);
  }

  // 5. Four tall stadium floodlight towers
  const floodPanelMat = new THREE.MeshStandardMaterial({
    color: '#EAF2FF',
    emissive: new THREE.Color('#FFF2D4'),
    emissiveIntensity: 0.45,
    roughness: 0.2,
  });
  floodlightMats.push(floodPanelMat);
  textures.emissiveWindowMaterials.push({ mat: floodPanelMat, baseScale: 1.5 });

  const towerPositions: [number, number][] = [
    [-52, -62],
    [52, -62],
    [-52, 62],
    [52, 62],
  ];
  for (const [tx, tz] of towerPositions) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.55, 25, 8), steelMat);
    pole.position.set(tx, 12.4, tz);
    pole.castShadow = true;
    group.add(pole);

    const head = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.2, 0.8), steelMat);
    head.position.set(tx, 25.0, tz);
    head.lookAt(0, 0, 0);
    group.add(head);

    const lamps = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 1.8), floodPanelMat);
    lamps.position.set(tx, 25.0, tz);
    lamps.lookAt(0, 2, 0);
    lamps.translateZ(0.45);
    group.add(lamps);
  }

  // Register OBB collider for grandstand
  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);
  const gwx = cx + (standX - 1.2) * cosR;
  const gwz = cz - (standX - 1.2) * sinR;
  colliders.push({
    kind: 'obb',
    id: `${namePrefix}_grandstand`,
    cx: gwx,
    cz: gwz,
    halfW: 9.8,
    halfD: standLen / 2 + 1.2,
    angle: -rotY,
    maxY: 16,
  });

  return group;
}

export function buildHeroStadiumsAndCourts(textures: TextureFactory): HeroStadiumResult {
  const root = new THREE.Group();
  root.name = 'StadiumsAndCourts';
  const colliders: OBBCollider[] = [];
  const floodlightMats: THREE.MeshStandardMaterial[] = [];

  // 1. West Campus Stadium (right next to Yihai Lake)
  const wp = WEST_STADIUM_PITCH;
  let westAngle = -0.36;
  if (wp && wp.points.length >= 3) {
    // Compute long axis angle of OSM soccer pitch
    const p0 = wp.points[0];
    const p1 = wp.points[1];
    const p2 = wp.points[2];
    const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const dx = d12 > d01 ? p2[0] - p1[0] : p1[0] - p0[0];
    const dz = d12 > d01 ? p2[1] - p1[1] : p1[1] - p0[1];
    // Local +Z axis of buildTrackField runs along long axis of pitch
    westAngle = Math.atan2(dx, dz);
  }
  const westStadium = buildTrackField(
    wp ? wp.center[0] : -182.56,
    wp ? wp.center[1] : 343.23,
    westAngle,
    true,
    textures,
    floodlightMats,
    colliders,
    'WestCampusStadium'
  );
  root.add(westStadium);

  // 2. East Campus Stadium (东区田径场)
  const ep = EAST_STADIUM_PITCH;
  let eastAngle = westAngle;
  if (ep && ep.points.length >= 3) {
    const p0 = ep.points[0];
    const p1 = ep.points[1];
    const p2 = ep.points[2];
    const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const dx = d12 > d01 ? p2[0] - p1[0] : p1[0] - p0[0];
    const dz = d12 > d01 ? p2[1] - p1[1] : p1[1] - p0[1];
    eastAngle = Math.atan2(dx, dz);
  }
  const eastStadium = buildTrackField(
    ep ? ep.center[0] : 352,
    ep ? ep.center[1] : 304,
    eastAngle,
    false,
    textures,
    floodlightMats,
    colliders,
    'EastCampusStadium'
  );
  root.add(eastStadium);

  // 3. Outdoor Basketball Courts (real OSM footprints from 北村篮球场 & sports courts)
  const courtCanvas = document.createElement('canvas');
  courtCanvas.width = 256;
  courtCanvas.height = 512;
  const cCtx = courtCanvas.getContext('2d')!;
  cCtx.fillStyle = '#B2523D';
  cCtx.fillRect(0, 0, 256, 512);
  cCtx.fillStyle = '#3B6F52';
  cCtx.fillRect(16, 18, 224, 476);
  cCtx.strokeStyle = 'rgba(255,255,255,0.9)';
  cCtx.lineWidth = 4;
  cCtx.strokeRect(18, 20, 220, 472);
  cCtx.beginPath();
  cCtx.moveTo(18, 256);
  cCtx.lineTo(238, 256);
  cCtx.stroke();
  cCtx.beginPath();
  cCtx.arc(128, 256, 36, 0, Math.PI * 2);
  cCtx.stroke();
  cCtx.fillStyle = '#B8543F';
  cCtx.fillRect(92, 20, 72, 84);
  cCtx.fillRect(92, 408, 72, 84);
  cCtx.strokeRect(92, 20, 72, 84);
  cCtx.strokeRect(92, 408, 72, 84);

  const courtTex = new THREE.CanvasTexture(courtCanvas);
  courtTex.colorSpace = THREE.SRGBColorSpace;
  const courtMat = new THREE.MeshStandardMaterial({
    map: courtTex,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const poleMat = new THREE.MeshStandardMaterial({ color: '#39414A', metalness: 0.6, roughness: 0.4 });
  const boardMat = new THREE.MeshStandardMaterial({ color: '#E8EFF5', roughness: 0.25 });

  // Also add 2 extra outdoor basketball courts directly beside West Stadium (requested in prompt)
  const extraCourts: { cx: number; cz: number; angle: number }[] = [
    { cx: -112, cz: 312, angle: westAngle },
    { cx: -102, cz: 344, angle: westAngle },
  ];

  const allCourts = [
    ...BASKETBALL_COURTS.map((c) => {
      const p0 = c.points[0];
      const p1 = c.points[1];
      const p2 = c.points[2];
      const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const dx = d12 > d01 ? p2[0] - p1[0] : p1[0] - p0[0];
      const dz = d12 > d01 ? p2[1] - p1[1] : p1[1] - p0[1];
      return { cx: c.center[0], cz: c.center[1], angle: Math.atan2(dx, dz) };
    }),
    ...extraCourts,
  ];

  for (const c of allCourts) {
    const cg = new THREE.Group();
    cg.position.set(c.cx, 0.065, c.cz);
    cg.rotation.y = c.angle;

    const plane = new THREE.Mesh(new THREE.PlaneGeometry(15.5, 28.5), courtMat);
    plane.rotation.x = -Math.PI / 2;
    plane.receiveShadow = true;
    cg.add(plane);

    // Basketball hoops at both ends
    for (const end of [-1, 1] as const) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.4, 6), poleMat);
      pole.position.set(0, 1.7, end * 13.6);
      cg.add(pole);

      const board = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.05, 0.08), boardMat);
      board.position.set(0, 3.35, end * 12.95);
      cg.add(board);
    }

    root.add(cg);
  }

  // Merge static stadium tiers, canopies, floodlight poles, basketball courts & hoops (~120 DC -> ~15 DC!)
  mergeStaticGroupByMaterial(root);

  return { group: root, colliders, floodlightMats };
}
