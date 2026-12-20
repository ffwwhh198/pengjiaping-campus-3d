import * as THREE from 'three';
import type { CollisionSystem } from '../controls/CollisionSystem';
import { CAMPUS_ROADS } from '../data/campusData';
import type { BaseVehicle } from './BaseVehicle';

/** Closed two-lane route along an existing road segment, with a semicircle at each end. */
export class TrafficLane {
  private x: number;
  private z: number;
  private fx: number;
  private fz: number;
  private length: number;
  private distance: number;
  private radius: number;
  private turnLength: number;
  private target = new THREE.Vector3();
  private angle = 0;
  private accumulated = 0;
  private returning = false;
  private reverseTime = 0;

  constructor(readonly vehicle:BaseVehicle, roadId:number, start:number, end:number,
    from:number, to:number, offset:number, private cruise:number) {
    const pts=CAMPUS_ROADS.find(r=>r.id===roadId)!.points;
    const a=pts[start], b=pts[end];
    const dx=b[0]-a[0], dz=b[1]-a[1], span=Math.hypot(dx,dz);
    this.fx=dx/span;
    this.fz=dz/span;
    this.x=a[0]+this.fx*from;
    this.z=a[1]+this.fz*from;
    this.length=to-from;
    this.radius=vehicle.wide ? 1.77 : 1.52;
    this.turnLength=Math.PI*this.radius;
    this.distance=offset;
    this.sample(offset);
    vehicle.x=this.target.x;
    vehicle.z=this.target.z;
    vehicle.heading=this.angle;
    vehicle.speed=cruise;
  }

  private sample(distance:number) {
    const lane = this.length+this.turnLength;
    const ret = distance>=lane;
    const d = ret ? distance-lane : distance;
    const phase = Math.max(0,d-this.length)/this.radius;
    const fwd = Math.min(d,this.length)+Math.sin(phase)*this.radius;
    const u = ret ? this.length-fwd : fwd;
    const across = (ret ? 1 : -1)*this.radius*Math.cos(phase);
    this.angle = Math.atan2(this.fx,this.fz)+(ret?Math.PI:0)+phase;
    this.target.set(this.x+this.fx*u+this.fz*across,0,this.z+this.fz*u-this.fx*across);
  }

  private patrol(dt:number,player:THREE.Vector3,collision:CollisionSystem,wanted:boolean) {
    const v=this.vehicle;
    const dist=Math.hypot(v.x-player.x,v.z-player.z);
    const chase=wanted && dist<(v.pursuing?116:94);
    if (v.pursuing && !chase) {
      this.returning=true;
      // Rejoin the nearest straight stretch on the original road.
      const dx=v.x-this.x,dz=v.z-this.z;
      const u=THREE.MathUtils.clamp(dx*this.fx+dz*this.fz,0,this.length);
      this.distance=dx*this.fz-dz*this.fx<0 ? u : this.length*2+this.turnLength-u;
      this.sample(this.distance);
    }
    v.pursuing=chase;
    if (chase) this.returning=false;
    if (!chase && !this.returning) return false;
    if (v.reserved) {
      v.speed=0;
      v.braking=true;
      return true;
    }
    const goal=chase?player:this.target;
    const dx=goal.x-v.x,dz=goal.z-v.z,d=Math.hypot(dx,dz);
    if (this.returning && (d<1.1 || (dist>90 && Math.hypot(goal.x-player.x,goal.z-player.z)>90))) {
      this.returning=false;
      this.reverseTime=0;
      v.speed=0;
      v.x=goal.x;v.z=goal.z;v.heading=this.angle;
      return true;
    }
    const diff=Math.atan2(dx,dz)-v.heading;
    const error=Math.atan2(Math.sin(diff),Math.cos(diff));
    const turn=THREE.MathUtils.clamp(-error*1.83,-1,1);
    const pace=chase ? Math.min(12,Math.max(0,(d-3.5)*1.42)) : Math.min(7.2,Math.max(2,d*1.5));
    this.reverseTime=Math.max(0,this.reverseTime-dt);
    const reverse=this.reverseTime>0 || (Math.abs(error)>2.46 && d<22);
    const limit=pace*(1-Math.abs(turn)*0.56);
    const gas=reverse ? -1 : v.speed<limit-0.12 ? 1 : v.speed>limit+1.1 ? -1 : 0;
    const x=v.x,z=v.z;
    v.drive(dt,gas,v.speed<0?-turn:turn,false,false,collision);
    if (!reverse && gas>0 && v.x===x && v.z===z && dt>0) this.reverseTime=1.04;
    return true;
  }

  tick(dt:number, player:THREE.Vector3, collision:CollisionSystem, near:boolean, wanted=false) {
    const v = this.vehicle;
    if (v.patrol && this.patrol(dt,player,collision,wanted)) {
      this.accumulated=0;
      return;
    }
    this.accumulated+=dt;
    if (!near && !v.reserved && this.accumulated<0.22) return;
    dt=this.accumulated;
    this.accumulated=0;
    const dx=player.x-v.x, dz=player.z-v.z, d=Math.hypot(dx,dz);
    const c=Math.cos(v.heading),s=Math.sin(v.heading);
    const ahead=dx*s+dz*c;
    const yieldToPlayer = d<8 && ahead>0 && Math.abs(dx*c-dz*s)<v.spec.width+0.86;
    const turn = this.distance%(this.length+this.turnLength);
    const pace = turn>this.length-3 ? 2.38 : this.cruise;
    let target = v.reserved || (yieldToPlayer && ahead<v.spec.length+2.55) ? 0 :
      d<10 ? Math.min(4.45,pace) : pace;
    const period=2*(this.length+this.turnLength);
    if (near && target>0) {
      // Reserve enough space on bends for the back of the leading vehicle to swing out.
      this.sample((this.distance+1.15+v.speed*0.38)%period);
      if (v.blocked(collision,this.target.x,this.target.z,this.angle)) target=0;
    }
    v.braking = v.speed>target+0.12;
    v.speed += THREE.MathUtils.clamp(target-v.speed,-dt*(v.reserved?17:9),dt*2.7);
    if (v.speed < 0.001) return;
    const next=(this.distance+v.speed*dt)%period;
    this.sample(next);
    if (near && v.blocked(collision,this.target.x,this.target.z,this.angle)) {
      v.speed=0;
      v.braking=true;
      return;
    }
    const change = this.angle-v.heading;
    v.steer = THREE.MathUtils.clamp(-Math.atan2(Math.sin(change),Math.cos(change))/Math.max(0.001,dt*2),-1,1);
    v.x=this.target.x;
    v.z=this.target.z;
    v.heading=this.angle;
    v.y=near ? collision.getGroundElevation(v.x,v.z) : 0;
    this.distance=next;
  }
}
