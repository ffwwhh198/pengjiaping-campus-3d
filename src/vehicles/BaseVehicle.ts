import * as THREE from 'three';
import type { CollisionSystem } from '../controls/CollisionSystem';
import type { SpatialEntity } from '../core/SpatialHashGrid';
import type { NpcEntity } from '../npc/NpcTypes';
import { vehicleModel } from './VehicleModels';

export const SPECS = {
  bike: {label:'校园共享单车',speed:9.4,accel:4.5,turn:2.17,drag:1.35,radius:0.344,width:0.315,length:0.9,camera:4.6,height:1.42,fov:55,
    hint:'Shift 站立摇车 · H 车铃'},
  scooter: {label:'校园小电驴',speed:13.9,accel:9.8,turn:2.56,drag:2.6,radius:0.224,width:0.34,length:0.81,camera:5.15,height:1.47,fov:58,
    hint:'Shift 加速 · H 电喇叭 · L 车灯'},
  board: {label:'街头滑板',speed:8.3,accel:4.4,turn:2.35,drag:0.71,radius:0.046,width:0.185,length:0.5,camera:4.1,height:1.14,fov:60,
    hint:'W 蹬地 · S 减速 · Space 豚跳'},
  shuttle: {label:'校内观光摆渡车',speed:15.4,accel:5.8,turn:1.24,drag:2.12,radius:0.342,width:1.0,length:2.1,camera:7.8,height:2.22,fov:56,
    hint:'Space 手刹 · H 鸣笛 · L 远近光'},
  car: {label:'校园通勤轿车',speed:21.6,accel:7.7,turn:1.5,drag:1.72,radius:0.342,width:1.02,length:2.31,camera:6.9,height:1.72,fov:59,
    hint:'Space 手刹 · L 车灯 · Z / X 左右门'},
};
export type VehicleType = keyof typeof SPECS;

const {clamp} = THREE.MathUtils;
const approach = (v:number,to:number,max:number) => v+clamp(to-v,-max,max);

export class BaseVehicle {
  readonly spec;
  readonly label;
  readonly model;
  readonly group: THREE.Group;
  readonly handle: SpatialEntity<BaseVehicle>;
  readonly seatPosition = new THREE.Vector3();
  readonly seatRotation = new THREE.Quaternion();
  readonly wide: boolean;
  driver: NpcEntity | null = null;
  claimant: NpcEntity | null = null;
  pursuing = false;
  speed = 0;
  velY = 0;
  steer = 0;
  roll = 0;
  pitch = 0;
  bounce = 0;
  slip = 0;
  crank = 0;
  pushing = false;
  kick = 0;
  standing = false;
  isDrifting = false;
  braking = false;
  lightMode = 0; // automatic, low, high, off
  beam = 0;
  leftDoor = 0;
  rightDoor = 0;
  leftOpen = false;
  rightOpen = false;
  jumped = false;
  patrol = false;
  reserved = false;
  private spin = 0;
  private jumpHeld = false;
  private springSpeed = 0;
  private prevSpeed = 0;
  private rampDelay = 0;

  constructor(public readonly id: string, public readonly type: VehicleType,
    public x:number, public y:number, public z:number, public heading:number) {
    this.spec = SPECS[type];
    this.label = this.spec.label;
    this.wide = type==='car' || type==='shuttle';
    this.model = vehicleModel(type);
    this.group = this.model.group;
    this.group.name = id;
    this.handle = { id, kind:'vehicle',x,z,radius:this.spec.length,ref:this };
    this.sync(0,false,true);
  }

  // Transform a local point without constructing temporary matrices in physics or boarding.
  point(x:number,y:number,z:number,out:THREE.Vector3) {
    const c = Math.cos(this.heading), s = Math.sin(this.heading);
    return out.set(this.x+c*x+s*z,this.y+y,this.z-s*x+c*z);
  }

  blocked(collision:CollisionSystem,x:number,z:number,h:number,y=this.y, staticOnly=false) {
    const r = this.spec.width*0.93, extent = this.spec.length-r;
    const sx = Math.sin(h)*extent, sz = Math.cos(h)*extent;
    if (collision.isInsideWendingtang(x,z) || collision.getGroundElevation(x,z,y)>y+0.31) return true;
    if (collision.isBlocked(x,z,r,y,true,staticOnly,this.id)) return true;
    return this.type!=='board' && (collision.isBlocked(x+sx,z+sz,r,y,true,staticOnly,this.id) ||
      collision.isBlocked(x-sx,z-sz,r,y,true,staticOnly,this.id));
  }

  drive(dt:number,gas:number,steer:number,boost:boolean,space:boolean,collision:CollisionSystem) {
    const b = this.spec, board = this.type==='board';
    const brake = space && this.wide;
    const limit = b.speed*(boost ? 1.28 : 1);
    this.standing = this.type==='bike' && boost && gas>0;
    this.steer += (steer-this.steer)*(1-Math.exp(-(this.wide?7:13)*dt));
    this.braking = brake || (gas<0 && this.speed>0.05);
    const floor = board ? collision.skateboardGround(this.x,this.z,this.y) : collision.getGroundElevation(this.x,this.z,this.y);
    const grounded = this.y <= floor + 0.05;
    this.jumped = false;
    if (board && space && !this.jumpHeld && grounded) {
      if (gas>0) this.speed=Math.max(2.4,this.speed);
      this.velY=6.35;
      this.jumped=true;
    }
    this.jumpHeld=space;
    this.pushing = board && gas>0 && grounded && !space && this.speed<limit*0.95;
    if (this.pushing) this.kick = (this.kick+dt*(boost?2.15:1.68))%1;
    else this.kick = 0;
    if (brake) this.speed = approach(this.speed,0,dt*(gas>0 ? 4.2 : 10.3));
    else if (gas>0) {
      const thrust = board ? (this.pushing ? Math.max(0,Math.sin(this.kick*2*Math.PI))*3.2 : 0) : 1;
      this.speed = approach(this.speed,limit,dt*b.accel*thrust*(boost?1.37:1));
      if (board && !this.pushing) this.speed = approach(this.speed,0,dt*b.drag);
    } else if (gas<0) {
      this.speed = approach(this.speed,board?0:-b.speed*(this.wide?0.36:0.18),dt*b.accel*(this.speed>0 ? 1.85:0.73));
    } else this.speed = approach(this.speed,0,b.drag*dt);
    const speed=Math.abs(this.speed);
    this.isDrifting = brake && speed>4.8 && Math.abs(this.steer)>0.15;
    const slide = this.isDrifting ? 0.61 : this.type==='scooter' && speed>7 ? 0.134 : board ? 0.06 : 0;
    this.slip += (slide*this.steer-this.slip)*(1-Math.exp(-(this.isDrifting?5:8)*dt));
    const rate = this.steer * b.turn * Math.min(1,speed/(this.wide?3.7:1.7)) * Math.sign(this.speed) *
      (this.isDrifting ? 1.58 : 1) / (1+speed*0.027);
    const nextHeading = this.heading-rate*dt*(grounded?1:0.22);
    if (!this.blocked(collision,this.x,this.z,nextHeading)) this.heading=nextHeading;
    const move = this.speed*dt, slices = Math.max(1,Math.ceil(Math.abs(move)/0.38));
    const dx = Math.sin(this.heading+this.slip)*move/slices;
    const dz = Math.cos(this.heading+this.slip)*move/slices;
    let impact = false;
    for(let i=0;i<slices;i++) {
      if (this.blocked(collision,this.x+dx,this.z+dz,this.heading)) {
        impact = speed>2.2;
        this.speed *= -0.16;
        break;
      }
      this.x+=dx;
      this.z+=dz;
    }
    this.rampDelay = Math.max(0,this.rampDelay-dt);
    if (this.rampDelay<=0 && Math.hypot(this.x+166,this.z-338)<4.4 && this.speed>10 && grounded) {
      this.velY = Math.min(11.5,this.speed*0.51);
      this.rampDelay=1.2;
      this.jumped=true;
    }
    this.gravity(dt,collision);
    if (speed>2.6) this.leftOpen=this.rightOpen=false;
    return impact;
  }

  gravity(dt:number,collision:CollisionSystem) {
    const ground = this.type==='board' ? collision.skateboardGround(this.x,this.z,this.y) :
      collision.getGroundElevation(this.x,this.z,this.y);
    this.velY -= 21*dt;
    this.y += this.velY*dt;
    if (this.y <= ground) {
      if (this.velY < -3) this.springSpeed = this.velY*0.15;
      this.y=ground;
      this.velY=0;
    }
  }

  sync(dt:number,night:boolean,detail:boolean) {
    const m = this.model;
    this.handle.x=this.x;
    this.handle.z=this.z;
    this.group.position.set(this.x,this.y+0.063,this.z);
    this.group.rotation.y = this.heading;
    m.distant.visible=!detail;
    m.detail.visible=detail;
    this.beam = this.lightMode===0 ? (night?1:0) : this.lightMode===3 ? 0 : this.lightMode;
    if (!detail) return;
    const speed = Math.abs(this.speed);
    const accel = dt>0 ? clamp((this.speed-this.prevSpeed)/dt,-18,18) : 0;
    this.prevSpeed=this.speed;
    const k=1-Math.exp(-9*dt);
    const lean = this.wide ? -0.061 : this.type==='board' ? 0.19 : 0.31;
    this.roll += (this.steer*lean*Math.min(1,speed/7)-this.roll)*k;
    this.pitch += ((this.type==='board' ? -this.velY*0.045 : -accel*(this.wide?0.0045:0.0016))-this.pitch)*k;
    this.spin += this.speed*dt/this.spec.radius;
    this.crank = this.spin*0.43;
    const bumps = this.wide ? 0.0065*Math.sin(this.spin*0.91)*Math.min(1,speed/3) : 0;
    this.springSpeed += ((bumps-this.bounce)*154-this.springSpeed*16)*dt;
    this.bounce += this.springSpeed*dt;
    m.body.position.y = this.bounce;
    m.body.rotation.set(this.pitch,0,this.roll,'ZXY');
    if (m.steer) {
      if (this.wide) m.steer.rotation.z=this.steer*1.74;
      else m.steer.rotation.y=-this.steer*0.41;
    }
    for (let i=0;i<m.wheels.length;i++) {
      const w=m.wheels[i];
      w.rotation.x=this.spin;
      if (this.wide && w.position.z>0) w.rotation.set(this.spin,-this.steer*0.39,0,'YXZ');
    }
    if(m.crank) {
      m.crank.rotation.x=this.crank;
      for(let i=0;i<m.pedals.length;i++) m.pedals[i].rotation.x=-this.crank;
    }
    if (m.leftDoor && m.rightDoor) {
      this.leftDoor=approach(this.leftDoor,Number(this.leftOpen),dt*3.17);
      this.rightDoor=approach(this.rightDoor,Number(this.rightOpen),dt*3.17);
      m.leftDoor.rotation.y=-1.22*THREE.MathUtils.smoothstep(this.leftDoor,0,1);
      m.rightDoor.rotation.y=1.22*THREE.MathUtils.smoothstep(this.rightDoor,0,1);
    }
    if (m.lights) m.lights.visible=this.beam>0;
    if (m.brakes) m.brakes.visible=this.braking;
    if (m.reverse) m.reverse.visible=this.speed<-0.15;
    m.seat.getWorldPosition(this.seatPosition);
    m.seat.getWorldQuaternion(this.seatRotation);
  }
}
