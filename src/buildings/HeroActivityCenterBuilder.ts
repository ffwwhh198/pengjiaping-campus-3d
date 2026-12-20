import * as THREE from 'three';
import { CAMPUS_AXIS_ANGLE, CAMPUS_BUILDINGS } from '../data/campusData';
import type { OBBCollider } from './CollisionTypes';
import type { TextureFactory } from './TextureFactory';
import { mergeStaticGroupByMaterial } from '../utils/staticBatchMerge';

export interface HeroActivityResult {
  group: THREE.Group;
  colliders: OBBCollider[];
}

/**
 * Photorealistic Student Activity Center (大学生活动中心) with tri-channel ceramic red PBR panels,
 * recessed MeshPhysicalMaterial dark-blue glass entrance atrium, cantilevered steel canopy & steps.
 */
export function buildHeroActivityCenter(textures: TextureFactory): HeroActivityResult {
  const actData = CAMPUS_BUILDINGS.find((b) => b.name === '大学生活动中心');
  const cx = actData ? actData.center[0] : 223.21;
  const cz = actData ? actData.center[1] : 21.28;

  const group = new THREE.Group();
  group.name = 'HeroActivityCenter';
  group.position.set(cx, 0, cz);

  const rotY = Math.atan2(-Math.cos(CAMPUS_AXIS_ANGLE), -Math.sin(CAMPUS_AXIS_ANGLE));
  group.rotation.y = rotY;

  const deepRedMat = textures.createFacadeMaterial({
    key: 'activity_deep_red_pbr',
    wallColor: '#A63E32',
    trimColor: '#752920',
    glassTop: '#243C54',
    glassBottom: '#152436',
    cols: 3,
    rows: 4,
    litChance: 0.62,
    emissiveScale: 1.15,
    ribbonStyle: true,
    brickPattern: false,
    seed: 808,
    repeatX: 2,
    repeatY: 1,
  });

  const solidRedMat = textures.getStonePbrMaterial({
    key: 'activity_solid_red_pbr',
    baseHex: '#A43C30',
    mortarHex: '#69241C',
    cols: 8,
    rows: 12,
    repeatX: 4,
    repeatY: 2,
    normalStrength: 2.4,
    weathering: 0.3,
    seed: 809,
  });

  const beigeAccentMat = textures.getStonePbrMaterial({
    key: 'activity_beige_accent',
    baseHex: '#DEC9A4',
    mortarHex: '#9C8C70',
    cols: 4,
    rows: 10,
    repeatX: 1,
    repeatY: 2,
    normalStrength: 2.0,
    weathering: 0.2,
    seed: 810,
  });

  const darkBlueAtriumMat = textures.createPhysicalGlassCurtainMaterial({
    key: 'activity_atrium_phys',
    tintHex: '#18334E',
    cols: 5,
    rows: 3,
    litChance: 0.88,
    emissiveScale: 1.5,
    seed: 909,
    repeatX: 2,
    repeatY: 1,
  });

  const darkRoofMat = new THREE.MeshStandardMaterial({
    color: '#3D4148',
    roughness: 0.65,
    metalness: 0.35,
  });

  const plazaPbr = textures.getGranitePlazaPbrSet(16, 12);
  const plazaMat = new THREE.MeshStandardMaterial({
    map: plazaPbr.map,
    normalMap: plazaPbr.normalMap,
    roughnessMap: plazaPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
  });

  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(132, 118), plazaMat);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(0, 0.035, 10);
  plaza.receiveShadow = true;
  group.add(plaza);

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(102, 1.15, 76), beigeAccentMat);
  plinth.position.set(0, 0.32, -4);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  const createSlantedVolume = (w: number, d: number, hLeft: number, hRight: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, -0.2);
    shape.lineTo(w / 2, -0.2);
    shape.lineTo(w / 2, hRight);
    shape.lineTo(-w / 2, hLeft);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
    geo.translate(0, 0, -d / 2);

    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) * 0.04, pos.getY(i) * 0.055);
    }
    uv.needsUpdate = true;
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, [deepRedMat, solidRedMat]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const leftWing = createSlantedVolume(36, 54, 22.5, 16.5);
  leftWing.position.set(-28, 0.8, -6);
  group.add(leftWing);

  const rightWing = createSlantedVolume(42, 50, 15.8, 21.8);
  rightWing.position.set(25, 0.8, -4);
  rightWing.rotation.y = -0.08;
  group.add(rightWing);

  const rearHall = new THREE.Mesh(new THREE.BoxGeometry(74, 17.5, 34), solidRedMat);
  rearHall.position.set(0, 0.8 + 8.75, -24);
  rearHall.castShadow = true;
  rearHall.receiveShadow = true;
  group.add(rearHall);

  const rearRoof = new THREE.Mesh(new THREE.BoxGeometry(72, 0.5, 32), darkRoofMat);
  rearRoof.position.set(0, 0.8 + 17.6, -24);
  group.add(rearRoof);

  // Recessed 2-story reflective glass atrium + projecting steel canopy & columns
  const atrium = new THREE.Mesh(new THREE.BoxGeometry(24, 12.6, 20), darkBlueAtriumMat);
  atrium.position.set(-3, 0.8 + 6.3, 12);
  atrium.castShadow = true;
  atrium.receiveShadow = true;
  group.add(atrium);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(26, 0.85, 6.8), darkRoofMat);
  canopy.position.set(-3, 5.45, 23.8);
  canopy.castShadow = true;
  group.add(canopy);

  for (const sx of [-13.5, 7.5]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 5.4, 10), darkRoofMat);
    col.position.set(sx, 2.7, 26.2);
    col.castShadow = true;
    group.add(col);
  }

  // Projecting vertical beige fins
  const band1 = new THREE.Mesh(new THREE.BoxGeometry(2.1, 19.2, 0.75), beigeAccentMat);
  band1.position.set(31.5, 10.6, 21.85);
  band1.rotation.y = -0.08;
  band1.castShadow = true;
  group.add(band1);

  const band2 = new THREE.Mesh(new THREE.BoxGeometry(1.8, 20.8, 0.75), beigeAccentMat);
  band2.position.set(-41.5, 11.4, 21.25);
  band2.castShadow = true;
  group.add(band2);

  const cornerGlass = new THREE.Mesh(new THREE.BoxGeometry(9.5, 5.2, 1.2), darkBlueAtriumMat);
  cornerGlass.position.set(41.5, 16.5, 21.4);
  cornerGlass.rotation.y = -0.08;
  group.add(cornerGlass);

  const signTex = textures.createSignTexture({
    title: '大学生活动中心',
    subtitle: 'STUDENT ACTIVITY CENTER',
    textColor: '#FDE8C8',
    subColor: '#DEC9A4',
    transparentBg: true,
    width: 1024,
    height: 220,
  });
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex,
    transparent: true,
    roughness: 0.3,
    metalness: 0.45,
    emissive: new THREE.Color('#FFD996'),
    emissiveMap: signTex,
    emissiveIntensity: 0.65,
    depthWrite: false,
  });
  textures.emissiveWindowMaterials.push({ mat: signMat, baseScale: 1.1 });

  const signPlate = new THREE.Mesh(new THREE.PlaneGeometry(16, 3.2), signMat);
  signPlate.position.set(-28, 17.6, 21.3);
  group.add(signPlate);

  const colliders: OBBCollider[] = [
    {
      kind: 'obb',
      id: 'hero_activity_center',
      cx,
      cz,
      halfW: 50,
      halfD: 37,
      angle: -rotY,
      maxY: 24,
    },
  ];

  mergeStaticGroupByMaterial(group);

  return { group, colliders };
}
