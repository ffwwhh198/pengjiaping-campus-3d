import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { NpcOutfitPalette } from '../npc/NpcTypes';
import { FaceSkin } from './FaceTextureCompositor';
import { disposeFabrics, fabric, type Weave } from './Fabric';

export const PLAYER_OUTFIT = {
  skin: '#dda27e', hair: '#1e1918', top: '#235678', bottom: '#293448', accent: '#ef783c', heightScale: 1,
};
export type Hair = 'short' | 'part' | 'pony' | 'cap';
export function appearance(id: string, index = 0): { hair: Hair; weave: Weave } {
  if (id === 'npc_zhang' || id === 'security') return { hair: 'cap', weave: 'uniform' };
  if (id === 'npc_linxi' || id === 'npc_suqing' || id === 'npc_lili' || id === 'npc_xiaoyu' || id === 'npc_maayi')
    return { hair: 'pony', weave: id === 'npc_linxi' ? 'denim' : 'cotton' };
  if (id === 'player') return { hair: 'part', weave: 'cotton' };
  return {
    hair: id === 'npc_laozhou' ? 'cap' : index % 3 === 1 ? 'part' : 'short',
    weave: id === 'npc_ajie' || index % 3 === 2 ? 'sport' : index % 2 ? 'denim' : 'cotton',
  };
}

function makeSkeleton() {
  const root = new THREE.Group();
  const bones: THREE.Bone[] = [];
  function bone(parent: THREE.Object3D, name: string, x: number, y: number, z = 0) {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones.push(b);
    return b;
  }
  const hips = bone(root, 'Hips', 0, 0.909);
  const torso = bone(hips, 'Spine', 0, 0.08);
  const chest = bone(torso, 'Spine2', 0, 0.217);
  const neck = bone(chest, 'Neck', 0, 0.235);
  const head = bone(neck, 'Head', 0, 0.164, 0.012);
  const jaw = bone(head, 'Jaw', 0, -0.055, 0.029);
  function limb(name: string, s: number) {
    const arm = bone(chest, name + 'Arm', s * 0.204, 0.178);
    const forearm = bone(arm, name + 'ForeArm', 0, -0.29);
    const hand = bone(forearm, name + 'Hand', 0, -0.255);
    const fingers = bone(hand, name + 'Fingers', 0, -0.066);
    const leg = bone(hips, name + 'UpLeg', s * 0.092, 0);
    const calf = bone(leg, name + 'Leg', 0, -0.414);
    const foot = bone(calf, name + 'Foot', 0, -0.414);
    return { arm, forearm, hand, fingers, leg, calf, foot };
  }
  // The actor faces +Z, so the driver's left side is local +X.
  const left = limb('Left', 1);
  const right = limb('Right', -1);
  root.updateMatrixWorld(true);
  return {
    root, hips, torso, chest, neck, head, jaw, left, right, bones,
    leftArm: left.arm, rightArm: right.arm, leftForearm: left.forearm, rightForearm: right.forearm,
    leftLeg: left.leg, rightLeg: right.leg, leftCalf: left.calf, rightCalf: right.calf
  };
}
type Bones = ReturnType<typeof makeSkeleton>;
type Row = [y: number, rx: number, rz: number, z?: number];

// Elliptical cross sections in the joint's bind space, listed from bottom to top.
function loft(rows: Row[], segments = 14) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  for (let j = 0; j < rows.length; j++) {
    const [y, w, d, z = 0] = rows[j];
    for (let i = 0; i <= segments; i++) {
      const angle = (i / segments - 0.5) * Math.PI * 2;
      positions.push(Math.sin(angle) * w, y, z + Math.cos(angle) * d);
      uv.push(i / segments, j / (rows.length - 1));
      if (i < segments && j < rows.length - 1) {
        const k = j * (segments + 1) + i, m = k + segments + 1;
        indices.push(k, k + 1, m, m, k + 1, m + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function sculptHead() {
  const rows: Row[] = [];
  for (let j = 0; j <= 40; j++) {
    const t = j / 40, y = t * 0.231 - 0.111;
    const circle = Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
    const jaw = THREE.MathUtils.smoothstep(t, 0, 0.37);
    rows.push([y, 0.085 * circle ** 0.78 * (0.86 + jaw * 0.14),
      0.102 * circle ** 0.71 * (0.56 + 0.44 * jaw), 0.056 * (1 - jaw) - 0.01]);
  }
  const g = loft(rows, 64);
  const { position, uv } = g.attributes;
  const gauss = (x: number, y: number) => Math.exp(-x * x - y * y);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const a = (uv.getX(i) - 0.5) * Math.PI * 2;
    const front = Math.max(0, Math.cos(a));
    const eye = (Math.abs(x) - 0.031) / 0.021;
    const nose = 0.014 * gauss(x / 0.011, (y + 0.009) / 0.032)
      + 0.017 * gauss(x / 0.014, (y + 0.027) / 0.011);
    const detail = nose - 0.008 * gauss(eye, (y - 0.012) / 0.012)
      + 0.004 * gauss(eye, (y - 0.027) / 0.009)
      + 0.006 * gauss(eye, (y + 0.017) / 0.017)
      + 0.006 * gauss(x / 0.028, (y + 0.054) / 0.014);
    position.setZ(i, z + front * detail);
    // Planar midface with cylindrical wrap at temples. Back UVs clamp into the skin border.
    const u = 0.5 + (x * 0.72 + 0.085 * a * 0.28) / 0.206;
    uv.setXY(i, Math.abs(a) > 1.62 ? (a > 0 ? 1 : 0) : u, 0.55 + y / 0.208);
  }
  g.computeVertexNormals();
  return g;
}

const ball = (w: number, h: number, d: number, x = 0, y = 0, z = 0, seg = 10) =>
  new THREE.SphereGeometry(1, seg, Math.max(6, Math.round(seg * 0.65))).scale(w, h, d).translate(x, y, z);
const strip = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function buildGeometry(r: Bones, style: Hair) {
  const skin: THREE.BufferGeometry[] = [], top: THREE.BufferGeometry[] = [], pants: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];

  function add(parts: THREE.BufferGeometry[], bone: THREE.Bone, g: THREE.BufferGeometry, color = '#ffffff',
               blend?: THREE.Bone, splitY = 0, range = 0.05, face = false) {
    const pos = g.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const index = new Uint16Array(pos.count * 4), weight = new Float32Array(pos.count * 4);
    const c = new THREE.Color(color);
    const a = r.bones.indexOf(bone), b = blend ? r.bones.indexOf(blend) : 0;
    for (let i = 0; i < pos.count; i++) {
      const t = blend ? THREE.MathUtils.smoothstep(pos.getY(i), splitY - range, splitY + range) : 0;
      index[i * 4] = a;
      index[i * 4 + 1] = b;
      weight[i * 4] = 1 - t;
      weight[i * 4 + 1] = t;
      c.toArray(colors, i * 3);
      if (parts === skin && !face) g.attributes.uv.setXY(i, 0, 0);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    g.applyMatrix4(bone.matrixWorld);
    parts.push(g);
  }
  add(skin, r.jaw, sculptHead().translate(0, 0.055, -0.029), '#ffffff', r.head, -0.006, 0.023, true);
  add(skin, r.neck, loft([[-0.032,0.062,0.061],[0.044,0.047,0.052],[0.117,0.049,0.056]]));
  add(top, r.torso, loft([
    [-0.087,0.156,0.111],[-0.065,0.171,0.119],[-0.02,0.168,0.114],
    [0.005,0.178,0.125],[0.043,0.171,0.119],[0.055,0.165,0.111],[0.082,0.162,0.115],
    [0.136,0.16,0.11],[0.215,0.172,0.117],[0.309,0.193,0.125,0.004],
    [0.37,0.219,0.114],[0.409,0.241,0.103],[0.437,0.213,0.093],
    [0.456,0.144,0.081],[0.468,0.085,0.066],[0.469,0.032,0.031],
  ],24),'#ffffff',r.chest,0.18,0.13);
  add(top, r.torso, loft([[-0.09,0.16,0.114],[-0.082,0.17,0.118],[-0.054,0.174,0.121]]), '#cccccc');
  add(trim, r.chest, loft([[0.21,0.113,0.089],[0.238,0.092,0.081],[0.261,0.064,0.066],[0.263,0.045,0.045]],24), '#d4cbb9');
  if (style !== 'cap') {
    add(top, r.chest, ball(0.159,0.066,0.088,0,0.191,-0.082,16),'#ececec');
    // Fold a single continuous hood around the neck, dropping the edge toward the zip.
    const hood = loft([
      [0.18,0.137,0.109,-0.017],[0.212,0.143,0.132,-0.014],[0.234,0.136,0.12,-0.01],
      [0.259,0.113,0.101,-0.01],[0.267,0.096,0.092,-0.008],[0.257,0.081,0.082],
      [0.232,0.065,0.065]
    ],28);
    const edge = hood.attributes.position;
    for (let i=0;i<edge.count;i++) {
      const x=Math.abs(edge.getX(i)), z=edge.getZ(i);
      const fold=THREE.MathUtils.smoothstep(z,0,0.098)*Math.max(0,1-x/0.124);
      edge.setY(i,edge.getY(i)-0.064*fold);
      edge.setZ(i,z+0.019*fold);
    }
    hood.computeVertexNormals();
    add(top,r.chest,hood,'#efefef');
    for (const s of [-1,1]) {
      add(trim,r.chest,strip(0.005,0.117,0.005,0,0,0).rotateX(-0.18).rotateZ(s*0.065)
        .translate(s*0.043,0.153,0.121),'#e1dccc');
    }
  }
  add(trim,r.chest,strip(0.005,0.209,0.006,0,0.084,0.127),'#28333b');
  add(trim,r.chest,strip(0.042,0.031,0.008,0.092,0.112,0.114),'#f7e8c3');
  add(trim,r.chest,strip(0.025,0.012,0.009,0.092,0.115,0.115),'#b44e32');
  add(pants,r.hips,ball(0.173,0.12,0.11,0,0.003,-0.014,16));

  // Campus daypack with contrasting woven straps, a zipped pocket and reflective piping.
  if (style === 'part') {
    add(trim,r.chest,loft([[-0.215,0.101,0.057,-0.15],[-0.196,0.137,0.076,-0.153],
      [-0.14,0.146,0.078,-0.154],[0.038,0.139,0.083,-0.155],
      [0.104,0.116,0.068,-0.15],[0.132,0.076,0.052,-0.146],[0.137,0,0,-0.146]],20),'#213341');
    add(trim,r.chest,loft([[-0.196,0,0,-0.203],[-0.18,0.103,0.043,-0.21],
      [-0.14,0.122,0.052,-0.211],[-0.048,0.111,0.045,-0.212],
      [-0.033,0.095,0.041,-0.21],[-0.028,0,0,-0.21]],18),'#a84b2f');
    add(trim,r.chest,strip(0.154,0.01,0.01,0,-0.067,-0.254),'#f7b761');
    add(trim,r.chest,strip(0.013,0.029,0.009,0.071,-0.078,-0.257),'#40362d');
    add(trim,r.chest,strip(0.047,0.047,0.01,0,0.044,-0.238),'#dc9864');
    const strap = new THREE.CatmullRomCurve3([
      [-0.096,0.059],[0.007,0.095],[0.115,0.099],[0.19,0.095],
      [0.237,0.064],[0.25,-0.009],[0.225,-0.096],[0.106,-0.135]
    ].map(([y,z]) => new THREE.Vector3(0,y,z)));
    for(const s of [-1,1]) {
      add(trim,r.chest,strip(0.005,0.026,0.009,s*0.009,0.044,-0.24),'#61412c');
      add(trim,r.chest,new THREE.TubeGeometry(strap,15,0.009,8,false)
        .scale(2.7,1,1).translate(s*0.139,0,0),'#243341');
      add(trim,r.chest,strip(0.048,0.025,0.021,s*0.142,0.02,0.098),'#a78752');
    }
  }

  const hairColor = style === 'pony' ? '#30231f' : '#221e1f';
  const hair = new THREE.SphereGeometry(1, 32, 16, 0, Math.PI*2, 0, Math.PI*0.72);
  const pos = hair.attributes.position;
  for (let i=0; i<pos.count; i++) {
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
    const edge = 1-y;
    const lift= Math.max(0,z)*edge*0.085;
    const nape = THREE.MathUtils.smoothstep(-y,0.22,0.64) * Math.max(0,-z);
    pos.setXYZ(i,x*0.094,0.018+y*0.113+lift - Math.max(0,-z)*edge*0.012, z*0.111-0.013+nape*0.033);
  }
  hair.computeVertexNormals();
  add(trim,r.head,hair,hairColor);
  for (const side of [-1,1]) {
    add(skin,r.head,ball(0.013,0.029,0.019,side*0.083,-0.006,0.001));
    add(trim,r.head,ball(0.009,0.028,0.014,side*0.078,0.024,0.031),hairColor);
    if (style === 'part' || style === 'short') {
      for(let i=0;i<6;i++) {
        const x=side*(0.014+i*0.012);
        add(trim,r.head,ball(0.021,0.037,0.062).rotateX(-0.46).rotateZ(side*0.39)
          .translate(x,0.092-i*0.004,0.035-i*0.002), i%2 ? '#2d2522' : '#241f1e');
      }
    }
  }
  if(style==='part' || style==='pony') {
    for(const s of [-1,1]) {
      const fringe=loft([[-0.059,0,0,-0.04],[-0.043,0.012,0.014,-0.016],
        [-0.01,0.021,0.022,0.006],[0.016,0.023,0.025,0.009],
        [0.042,0.016,0.02,0],[0.057,0,0,-0.02]],10);
      if(style==='pony') fringe.scale(0.69,1,0.7);
      add(trim,r.head,fringe.rotateZ(s*0.79).translate(s*0.041,style==='pony'?0.085:0.076,0.065),hairColor);
    }
  }
  if(style==='pony') {
    add(trim,r.head,ball(0.051,0.045,0.049,0,0.027,-0.118),hairColor);
    add(trim,r.head,ball(0.039,0.107,0.046).rotateX(0.18).translate(0,-0.068,-0.166),hairColor);
    add(trim,r.head,ball(0.037,0.017,0.035,0,0.013,-0.144),'#95564a');
  } else if(style==='cap') {
    add(top,r.head,loft([[0.043,0.101,0.113,-0.01],[0.061,0.104,0.124,-0.009],
      [0.102,0.094,0.112,-0.009],[0.133,0.05,0.066,-0.009],[0.141,0,0]],24));
    add(top,r.head,ball(0.104,0.01,0.084,0,0.051,0.088,18),'#cccccc');
    add(trim,r.head,ball(0.018,0.014,0.008,0,0.088,0.111),'#e9bb63');
  }

  for (const s of [-1,1]) {
    const l = s > 0 ? r.left : r.right;
    add(top,l.forearm,loft([
      [-0.226,0.042,0.042],[-0.209,0.055,0.051],[-0.191,0.049,0.05],[-0.17,0.055,0.054],
      [-0.067,0.062,0.062],[-0.03,0.065,0.063],[0,0.058,0.059],[0.03,0.065,0.065],
      [0.12,0.067,0.066],[0.232,0.074,0.079],[0.285,0.075,0.082],
      [0.321,0.064,0.067],[0.344,0.032,0.044],[0.348,0,0],
    ]),'#ffffff',l.arm,0,0.055);
    add(top,l.forearm,loft([[-0.249,0.037,0.036],[-0.22,0.045,0.044],[-0.208,0.045,0.045]]),'#bababa');
    add(trim,l.arm,loft([[-0.14,0.071,0.072],[-0.132,0.073,0.074]]),'#e0d8c8');
    add(skin,l.hand,ball(0.028,0.059,0.042,0,-0.031,0.004));
    add(skin,l.hand,ball(0.018,0.035,0.016).rotateX(-0.3).translate(-s*0.019,-0.036,0.038));
    for (let i=0;i<4;i++) {
      add(skin,l.fingers,ball(0.013,0.035-Math.abs(2-i)*0.004,0.011,0,-0.021,i*0.018-0.025,8));
    }
    add(pants,l.calf,loft([
      [-0.39,0.049,0.056],[-0.36,0.063,0.059],[-0.343,0.065,0.063],[-0.33,0.058,0.054],
      [-0.31,0.063,0.064],[-0.26,0.06,0.061],[-0.16,0.073,0.079,-0.009],
      [-0.072,0.07,0.073],[-0.044,0.076,0.079],[-0.032,0.071,0.072],
      [0,0.073,0.082,0.005],[0.05,0.077,0.083],[0.19,0.084,0.091],
      [0.32,0.089,0.103],[0.415,0.087,0.106],[0.451,0.081,0.093],[0.48,0.045,0.064],
    ]),'#ffffff',l.leg,0,0.075);
    add(trim,l.foot,loft([[-0.081,0.05,0.122,0.051],[-0.077,0.061,0.137,0.052],
      [-0.052,0.062,0.14,0.052],[-0.048,0.055,0.135,0.052]]),'#efe8d7');
    add(trim,l.foot,loft([[-0.052,0.059,0.136,0.052],[-0.021,0.061,0.129,0.05],
      [-0.003,0.057,0.093,0.017],[0.031,0.053,0.067,-0.002],[0.053,0.043,0.051]]),'#bbc8d0');
    add(trim,l.foot,ball(0.054,0.017,0.06,0,-0.02,0.112),'#eeeeea');
    for(let i=0;i<3;i++) add(trim,l.foot,strip(0.069,0.006,0.008,0,0.018-i*0.009,0.064+i*0.012),'#424b53');
  }
  const join = (parts: THREE.BufferGeometry[]) => {
    const g = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    return g;
  };
  return { skin: join(skin), top: join(top), pants: join(pants), trim: join(trim) };
}

const shapes = new Map<Hair, ReturnType<typeof buildGeometry>>();
const details = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.71 });
export function createHumanoid(skin: FaceSkin, outfit: NpcOutfitPalette, hair: Hair, weave: Weave) {
  const r = makeSkeleton();
  const skeleton = new THREE.Skeleton(r.bones);
  if (!shapes.has(hair)) shapes.set(hair, buildGeometry(r, hair));
  const geo = shapes.get(hair)!;
  function bind(g: THREE.BufferGeometry, m: THREE.Material) {
    const mesh = new THREE.SkinnedMesh(g, m);
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    r.root.add(mesh);
    return mesh;
  }
  const shirt = bind(geo.top, fabric(weave, outfit.top));
  const pants = bind(geo.pants, fabric('denim', outfit.bottom));
  bind(geo.skin, skin.material);
  bind(geo.trim, details);
  r.root.name = 'CampusStudent';
  r.root.scale.setScalar(outfit.heightScale);
  return { ...r, skeleton, skin, shirt, pants };
}

export type Humanoid = ReturnType<typeof createHumanoid>;

export function disposeCharacterAssets() {
  for (const set of shapes.values()) for (const geometry of Object.values(set)) geometry.dispose();
  shapes.clear();
  details.dispose();
  disposeFabrics();
}
