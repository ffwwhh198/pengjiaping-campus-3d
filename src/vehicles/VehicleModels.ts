import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VehicleType } from './BaseVehicle';

const paint = new THREE.MeshPhysicalMaterial({ vertexColors:true, metalness:0.42, roughness:0.29,
  clearcoat:0.92, clearcoatRoughness:0.14, envMapIntensity:1.25 });
const matte = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.73 });
const metal = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.32, metalness:0.52 });
const glass = new THREE.MeshStandardMaterial({ color:'#9ccae0', transparent:true, opacity:0.23, depthWrite:false,
  roughness:0.13, metalness:0.12, envMapIntensity:1.3, side:THREE.DoubleSide });
glass.forceSinglePass = true;
const lit = new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false});
const templates = new Map<VehicleType, THREE.Group>();
const black = '#181f28', rubber = '#15181c', rim = '#bbc5ce', cream = '#f3ede0';
const PI = Math.PI;

/** Bake all rigid pieces of each material into one mesh per pivot, shared by the fleet. */
class Parts {
  private batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(g: THREE.BufferGeometry, color: string, mat: THREE.Material) {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute('uv');
    flat.clearGroups();
    const c = new THREE.Color(color);
    const colors = new Float32Array(flat.attributes.position.count*3);
    for (let i=0;i<colors.length;i+=3) c.toArray(colors,i);
    flat.setAttribute('color',new THREE.BufferAttribute(colors,3));
    if (!this.batches.has(mat)) this.batches.set(mat,[]);
    this.batches.get(mat)!.push(flat);
    if (flat!==g) g.dispose();
  }
  box(w:number,h:number,d:number,x:number,y:number,z:number,color:string,mat:THREE.Material=matte,round=0,tilt=0) {
    const g = round ? new RoundedBoxGeometry(w,h,d,1,round) : new THREE.BoxGeometry(w,h,d);
    this.add(g.rotateX(tilt).translate(x,y,z),color,mat);
  }
  rod(ax:number,ay:number,az:number,bx:number,by:number,bz:number,r:number,color:string,mat:THREE.Material=matte) {
    const d = new THREE.Vector3(bx-ax,by-ay,bz-az);
    const g = new THREE.CylinderGeometry(r,r,d.length(),8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()));
    this.add(g.translate((ax+bx)/2,(ay+by)/2,(az+bz)/2),color,mat);
  }
  group(parent: THREE.Group, name:string, x=0,y=0,z=0) {
    const node = new THREE.Group();
    node.name = name;
    node.position.set(x,y,z);
    for (const [mat,parts] of this.batches) {
      const mesh = new THREE.Mesh(mergeGeometries(parts,false),mat);
      mesh.castShadow = mat!==lit && mat!==glass;
      mesh.receiveShadow = mat!==lit;
      node.add(mesh);
      for (const p of parts) p.dispose();
    }
    this.batches.clear();
    parent.add(node);
    return node;
  }
}

function addWheel(parent:THREE.Group,x:number,y:number,z:number,r:number,w:number,spoked=false) {
  const p=new Parts();
  if (spoked) {
    p.add(new THREE.TorusGeometry(r-0.028,0.028,7,24).rotateY(PI/2),rubber,matte);
    p.add(new THREE.TorusGeometry(r-0.056,0.012,5,24).rotateY(PI/2),rim,matte);
  } else {
    p.add(new THREE.CylinderGeometry(r,r,w,20).rotateZ(PI/2),rubber,matte);
    p.add(new THREE.CylinderGeometry(r*0.65,r*0.65,w+0.006,18).rotateZ(PI/2),'#535963',matte);
  }
  const spokes = spoked ? 7 : 4;
  for(let i=0;i<spokes;i++) {
    const a = i*PI/spokes;
    const dy = r*Math.cos(a)*(spoked?0.89:0.66), dz = r*Math.sin(a)*(spoked?0.89:0.66);
    const sx = spoked ? 0 : (Math.sign(x)||1)*(w/2+0.004);
    p.rod(sx,-dy,-dz,sx,dy,dz,spoked?0.003:r*0.064,rim);
  }
  p.rod(-w*0.59,0,0,w*0.59,0,0,r*0.19,spoked?'#60727b':rim);
  p.group(parent,'wheel',x,y,z);
}

function twoWheeler(root: THREE.Group, bike: boolean) {
  const p = new Parts();
  const c = bike ? '#0d97ac' : '#f5ae31', r = bike ? 0.344 : 0.224;
  const rear = -0.555, front = 0.555;
  addWheel(root,0,r,rear,r,bike?0.07:0.115,bike);
  if (bike) {
    for (const s of [-1,1]) {
      p.rod(0.053*s,r,rear,0,0.32,-0.08,0.016,c);
      p.rod(0.053*s,r,rear,0,0.78,-0.17,0.016,c);
    }
    p.rod(0,0.32,-0.08,0,0.9,-0.205,0.029,c);
    p.rod(0,0.32,-0.08,0,0.73,0.421,0.042,c);
    p.rod(0,0.58,-0.133,0,0.81,0.403,0.021,c);
    p.rod(0,0.821,-0.189,0,0.918,-0.21,0.018,rim);
    p.box(0.193,0.074,0.259,0,0.916,-0.211,black,matte,0.035);
    p.add(new THREE.TorusGeometry(0.085,0.013,6,16).rotateY(PI/2).translate(0,0.33,-0.08),rim,matte);
    p.rod(-0.038,0.411,-0.08,-0.046,0.38,rear,0.009,black);
    p.rod(-0.038,0.252,-0.08,-0.046,0.31,rear,0.009,black);
  } else {
    p.box(0.414,0.15,1.055,0,0.244,-0.01,black,matte,0.06);
    p.box(0.436,0.084,0.98,0,0.215,-0.02,c,matte,0.036);
    p.box(0.426,0.345,0.63,0,0.538,-0.333,c,matte,0.14);
    p.box(0.382,0.132,0.709,0,0.752,-0.302,'#383235',matte,0.066);
    p.box(0.377,0.634,0.165,0,0.537,0.388,c,matte,0.074,-0.12);
    p.box(0.237,0.099,0.065,0,0.667,-0.667,'#9e2432');
    p.rod(-0.205,0.39,-0.394,-0.205,0.39,-0.702,0.056,'#626370');
  }
  const body = p.group(root,'body');
  const stem = bike ? 0.386 : 0.35;
  const h = bike ? 1.087 : 1.048;
  p.rod(0,0,0,0,h-0.81,-0.047,0.024,rim);
  p.rod(-0.296,h-0.81,-0.047,0.296,h-0.81,-0.047,0.022,rim);
  for(const s of [-1,1]) {
    p.rod(s*0.054,r-0.81,front-stem,s*0.045,0,0,0.023,c);
    p.rod(s*0.191,h-0.81,-0.047,s*0.296,h-0.81,-0.047,0.03,black);
    if (!bike) {
      p.rod(s*0.22,0.24,-0.05,s*0.324,0.387,-0.01,0.01,black);
      p.box(0.107,0.066,0.033,s*0.335,0.394,-0.01,rim,matte,0.014);
    }
  }
  if (bike) {
    p.box(0.34,0.023,0.24,0,0.034,0.155,black);
    for (const s of [-1,1]) {
      p.box(0.018,0.165,0.246,s*0.167,0.108,0.155,black);
      for (let j=0;j<4;j++) p.box(0.34,0.013,0.013,0,0.068+j*0.041,0.155+s*0.12,black);
    }
    p.rod(-0.19,0.26,-0.05,-0.19,0.288,-0.05,0.043,cream);
  } else {
    p.box(0.281,0.164,0.194,0,0.202,0.018,c,matte,0.073);
    p.box(0.209,0.086,0.048,0,0.205,0.106,cream,matte,0.023);
  }
  const steering = p.group(body,'steer',0,0.81,stem);
  addWheel(steering,0,r-0.81,front-stem,r,bike?0.07:0.115,bike);
  if (bike) {
    for (const s of [-1,1]) p.rod(s*0.077,0,0,s*0.077,-s*0.162,0,0.014,rim);
    const crank = p.group(body,'crank',0,0.33,-0.08);
    for(const s of [-1,1]) {
      p.box(0.111,0.026,0.074,0,0,0,'#db8134');
      p.group(crank,'pedal',s*0.119,-s*0.162,0);
    }
  } else {
    p.box(0.202,0.08,0.038,0,0,0,'#fff0cb',lit,0.016);
    p.group(steering,'lights',0,0.205,0.12);
    p.box(0.214,0.074,0.025,0,0,0,'#ff331c',lit);
    p.group(body,'brakes',0,0.667,-0.695);
  }
  return body;
}

function skateboard(root: THREE.Group) {
  const p = new Parts();
  p.box(0.248,0.032,0.744,0,0.105,0,'#bd7346',matte,0.015);
  p.box(0.244,0.011,0.737,0,0.125,0,black);
  for (const s of [-1,1]) {
    p.box(0.238,0.033,0.185,0,0.132,s*0.436,'#dd7240',matte,0.016,-s*0.36);
    p.rod(-0.095,0.045,s*0.288,0.095,0.045,s*0.288,0.022,rim);
    p.box(0.14,0.041,0.061,0,0.071,s*0.288,rim);
    p.box(0.243,0.009,0.017,0,0.133,s*0.17,'#eea94d');
    for (const x of [-0.096,0.096]) addWheel(root,x,0.046,s*0.288,0.046,0.043);
  }
  return p.group(root,'body');
}

function motor(root:THREE.Group, car:boolean) {
  const p=new Parts();
  const color=car?'#176384':cream;
  const w=car?0.937:0.875, axle=car?1.406:1.268;
  const seatY=car?0.582:0.878, seatZ=car?0.273:0.513;
  const roof=car?1.714:2.278;
  for(const s of [-1,1]) {
    for(const end of [-1,1]) {
      addWheel(root,s*(w-0.046),0.342,axle*end,0.342,0.208);
    }
  }
  p.box(w*2-0.19,0.218,car?4.23:3.77,0,0.332,0,black,matte,0.091);
  p.box(w*2-0.14,0.172,car?3.66:3.54,0,car?0.405:0.543,-0.012,'#474a51');
  for(const s of [-1,1]) {
    p.box(0.15,0.202,1.99,w*s,0.352,0,black,matte,0.058);
    p.box(0.154,0.046,1.912,w*s,0.43,0,rim,metal);
    if (!car) p.box(0.31,0.069,0.914,w*s,0.277,0.61,rim,metal,0.03);
    for (const z of [axle,-axle]) {
      p.add(new THREE.TorusGeometry(0.384,0.055,5,18,PI).rotateY(PI/2).translate((w-0.005)*s,0.342,z),black,matte);
    }
  }
  // Cabin seats leave open footwells, including the driver's entry step.
  const seat = car ? '#b89d81' : '#386376';
  const rows = car ? [seatZ,-0.72] : [seatZ,-0.465,-1.407];
  for (const z of rows) {
    for (const s of [-1,1]) {
      p.box(0.689,0.161,0.52,s*0.397,seatY,z,seat,matte,0.074);
      p.box(0.659,0.504,0.142,s*0.397,seatY+0.248,z-0.302,seat,matte,0.069,-0.146);
      if(car) p.box(0.298,0.196,0.16,s*0.397,seatY+0.581,z-0.369,seat,matte,0.056);
      else p.box(0.53,0.301,0.315,s*0.397,seatY-0.194,z,black);
    }
  }
  const nose = car ? 2.205 : 1.967;
  p.box(w*2,0.51,car?1.176:0.77,0,0.679,car?1.605:1.563,color,paint,0.138,0.062);
  p.box(w*2-0.075,0.153,car?1.045:0.715,0,0.91,car?1.578:1.541,color,paint,0.074,0.097);
  p.box(1.57,0.185,0.404,0,car?0.984:1.16,car?0.956:1.263,black,matte,0.069);
  p.box(0.264,0.158,0.054,0,car?1.07:1.266,car?0.843:1.1,'#375970',matte,0.024);
  p.box(w*2,0.212,0.29,0,0.428,nose-0.067,black,matte,0.073);
  p.box(0.849,0.248,0.071,0,0.67,nose-0.015,black,matte,0.032);
  for(let i=0;i<3;i++) p.box(0.802,0.016,0.028,0,0.616+0.062*i,nose+0.028,rim,metal);
  for (const s of [-1,1]) {
    p.box(0.474,0.128,0.062,s*0.657,0.766,nose-0.013,'#daecf3',metal,0.03);
    p.box(0.402,0.136,0.123,s*0.687,0.806,-nose+0.063,'#b7292a',matte,0.046);
    p.box(0.194,0.053,0.078,s*0.687,0.708,-nose+0.034,'#c7bfae');
    p.box(0.41,0.054,0.051,s*0.65,0.739,nose+0.029,'#e1aa42');
  }
  for(const end of [-1,1]) {
    p.box(0.49,0.134,0.032,0,0.475,(nose+0.094)*end,'#1e5088');
    for(let i=0;i<6;i++) p.box(0.021,0.059,0.015,-0.16+i*0.063,0.473,(nose+0.112)*end,cream);
  }
  p.box(w*2,0.21,0.292,0,0.41,-nose+0.062,black,matte,0.071);
  if (car) {
    p.box(1.857,0.59,1.087,0,0.742,-1.634,color,paint,0.126);
    p.box(1.852,0.152,0.871,0,1.044,-1.707,color,paint,0.073);
    p.box(1.739,0.086,2.036,0,roof,-0.312,color,paint,0.042);
    p.box(1.683,0.032,1.94,0,roof-0.041,-0.312,black);
    p.box(1.691,0.819,0.028,0,1.351,0.93,cream,glass,0,-0.605);
    p.box(1.677,0.727,0.027,0,1.365,-1.526,cream,glass,0,0.606);
    for (const s of [-1,1]) {
      p.rod(s*0.89,1.014,1.173,s*0.839,1.695,0.67,0.054,black);
      p.rod(s*0.866,1.041,-1.73,s*0.836,1.686,-1.289,0.069,color,paint);
      p.box(0.13,0.62,1.302,s*0.876,0.759,-0.912,color,paint,0.046);
      p.box(0.079,0.662,0.108,s*0.856,1.369,-0.352,black);
      p.box(0.048,0.615,0.974,s*0.837,1.366,-0.878,cream,glass);
      p.box(0.08,0.071,1.158,s*0.882,1.051,-0.827,black);
      p.box(0.055,0.041,0.192,s*0.95,0.951,-1.037,rim,metal,0.016);
      p.box(0.057,0.042,1.794,s*0.684,roof+0.056,-0.38,black,matte,0.02);
    }
  } else {
    p.box(1.793,0.112,3.78,0,roof,-0.07,cream,paint,0.049);
    p.box(1.838,0.06,3.839,0,roof-0.065,-0.075,'#8f2e2c',paint,0.024);
    p.box(1.74,0.563,0.35,0,0.609,-1.768,cream,paint,0.057);
    p.box(1.711,1.19,0.036,0,1.595,1.367,cream,glass,0,-0.119);
    p.box(1.761,0.116,0.041,0,0.762,-1.947,'#b83a37');
    for(const s of [-1,1]) {
      for(const z of [-1.726,-0.745,0.03,1.27])
        p.rod(s*0.804,0.62,z,s*0.804,2.243,z,0.041,rim,metal);
      p.box(0.071,0.429,1.942,s*0.84,0.675,-0.903,cream,paint,0.035);
      p.box(0.073,0.117,1.949,s*0.845,0.706,-0.9,'#c23c31');
      p.rod(s*0.813,1.134,-1.744,s*0.813,1.134,0.019,0.025,rim,metal);
    }
  }
  const body=p.group(root,'body');
  if (car) {
    for(const s of [-1,1]) {
      p.box(0.111,0.616,1.278,0,0.749,-0.639,color,paint,0.051);
      p.box(0.058,0.38,1.21,-s*0.048,0.794,-0.648,'#4f4541',paint);
      p.box(0.062,0.043,0.204,s*0.062,0.936,-1.045,rim,paint,0.021);
      p.box(0.079,0.053,1.269,-s*0.009,1.056,-0.642,black,paint);
      p.box(0.041,0.636,0.048,-s*0.038,1.374,-1.264,black,paint);
      p.box(0.045,0.059,0.909,-s*0.039,1.665,-0.806,black,paint);
      // Trapezoid side glass matches the sloped A pillar.
      const win = new THREE.BoxGeometry(0.025,0.59,1.207);
      const pos=win.attributes.position;
      for(let i=0;i<pos.count;i++) if(pos.getY(i)>0&&pos.getZ(i)>0) pos.setZ(i,0.276);
      p.add(win.translate(-s*0.032,1.368,-0.645),cream,glass);
      p.box(0.238,0.109,0.142,s*0.139,1.131,-0.176,color,paint,0.052);
      p.box(0.173,0.075,0.028,s*0.152,1.133,-0.242,rim,paint,0.013);
      p.group(body,s>0?'leftDoor':'rightDoor',s*0.887,0,1.002);
    }
  }
  p.add(new THREE.TorusGeometry(0.168,0.019,7,20),black,matte);
  for (let i=0;i<3;i++) {
    const a = i*PI*2/3;
    p.rod(0,0,0,Math.sin(a)*0.168,Math.cos(a)*0.168,0,0.014,rim);
  }
  p.box(0.119,0.072,0.061,0,0,0,black,matte,0.024);
  const steering = p.group(body,'steer',0.397,car?1.047:1.283,car?0.713:0.951);
  steering.rotation.x = -0.48;
  for (const s of [-1,1]) p.box(0.448,0.094,0.027,s*0.649,0.779,nose+0.022,'#fff3d4',lit);
  p.group(body,'lights');
  for (const s of [-1,1]) p.box(0.38,0.108,0.032,s*0.679,0.813,-nose-0.009,'#ff2414',lit);
  p.group(body,'brakes');
  for (const s of [-1,1]) p.box(0.188,0.061,0.032,s*0.7,0.708,-nose-0.017,'#fff9ef',lit);
  p.group(body,'reverse');
  return body;
}

function makeTemplate(type:VehicleType) {
  const root = new THREE.Group(), near = new THREE.Group();
  root.add(near);
  near.name = 'detail';
  const car = type==='car', shuttle = type==='shuttle';
  const body = car || shuttle ? motor(near,car) : type==='board' ? skateboard(near) : twoWheeler(near,type==='bike');
  const seat = new THREE.Group();
  seat.name = 'seat';
  seat.position.set(car || shuttle ? 0.397 : 0,0,car?0.273:shuttle?0.513:type==='bike'?-0.21:type==='scooter'?-0.22:0);
  body.add(seat);

  // One inexpensive silhouette per distant vehicle.
  const p = new Parts();
  if (car || shuttle) {
    p.box(1.87,0.672,car?4.33:3.92,0,0.637,0,car?'#196481':cream);
    if (car) p.box(1.657,0.7,2.73,0,1.341,-0.246,'#314654');
    else for(const x of [-0.8,0.8]) for(const z of [-1.6,1.35]) p.box(0.08,1.5,0.08,x,1.516,z,rim);
    p.box(1.78,0.105,car?2.35:3.73,0,car?1.67:2.27,-0.19,car?'#196481':cream);
    for(const z of [-1.3,1.3]) p.rod(-0.983,0.34,z,0.983,0.34,z,0.338,black);
  } else if(type==='board') p.box(0.25,0.1,0.96,0,0.093,0,black);
  else {
    p.rod(0,0.32,-0.56,0,0.66,0.44,type==='bike'?0.054:0.16,type==='bike'?'#0d97ac':'#eca435');
    p.rod(0,0.3,0.56,0,1.1,0.39,0.047,black);
    for(const z of [-0.55,0.55]) p.add(new THREE.TorusGeometry(0.301,0.046,5,10).rotateY(PI/2).translate(0,0.345,z),black,matte);
  }
  p.group(root,'distant');
  return root;
}

export function vehicleModel(type:VehicleType) {
  if(!templates.has(type)) templates.set(type,makeTemplate(type));
  const group = templates.get(type)!.clone();
  const find = (name:string) => group.getObjectByName(name);
  const wheels: THREE.Object3D[]=[], pedals: THREE.Object3D[]=[];
  group.traverse(o=>{
    if(o.name==='wheel') wheels.push(o);
    if(o.name==='pedal') pedals.push(o);
  });
  return { group, wheels, pedals, body:find('body')!, detail:find('detail')!, distant:find('distant')!,
    seat:find('seat')!, steer:find('steer'), crank:find('crank'), leftDoor:find('leftDoor'), rightDoor:find('rightDoor'),
    lights:find('lights'), brakes:find('brakes'), reverse:find('reverse') };
}

export function disposeVehicleModels() {
  for(const t of templates.values()) t.traverse(o=>{ if(o instanceof THREE.Mesh) o.geometry.dispose(); });
  templates.clear();
  for(const m of [paint,matte,metal,glass,lit]) m.dispose();
}
