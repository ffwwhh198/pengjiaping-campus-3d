import * as THREE from 'three';
import type { CampusAudioEngine } from '../audio/CampusAudioEngine';
import type { CollisionSystem } from '../controls/CollisionSystem';
import type { EventBus } from '../core/EventBus';
import { PLAYER_SPAWN } from '../data/campusData';
import type { PlayerStateMachine } from '../core/PlayerStateMachine';
import type { NpcEntity } from '../npc/NpcTypes';
import type { VehicleManager } from '../sandbox/VehicleManager';
import type { BaseVehicle } from './BaseVehicle';

type Phase = 'IDLE' | 'APPROACH' | 'OPEN_OR_GRAB' | 'EJECT_DRIVER' | 'BOARD' | 'CLOSE_AND_START' | 'DRIVING';
const smooth = (t:number) => t*t*(3-2*t);

/** One clock drives both actors. A vehicle remains reserved until control is transferred or cancelled. */
export class VehicleHijackSystem {
  phase: Phase = 'IDLE';
  target: BaseVehicle | null = null;
  heading = 0;
  progress = 0;
  counter = false;
  private owner: NpcEntity | null = null;
  private time = 0;
  private corner = 0;
  private around = 0;
  private readonly spot = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly landing = new THREE.Vector3();
  private readonly scratch = new THREE.Vector3();

  constructor(private fleet: VehicleManager, private collision: CollisionSystem, private fsm: PlayerStateMachine,
    private audio: CampusAudioEngine, private events: EventBus) {}

  private next(phase: Phase) {
    this.phase=phase;
    this.time=this.progress=0;
  }

  start(v:BaseVehicle,p:THREE.Vector3,heading:number) {
    if (v.reserved || this.fleet.activeVehicle || Math.abs(v.speed)>6 || Math.abs(p.y-v.y)>1.3 ||
        Math.hypot(p.x-v.x,p.z-v.z)>3.8 || (this.fsm.state!=='WALK' && this.fsm.state!=='COMBAT')) return false;
    this.target=v;
    this.owner=v.driver;
    v.claimant=null;
    this.heading=heading;
    this.counter=false;
    v.reserved=true;
    const dx=p.x-v.x,dz=p.z-v.z,c=Math.cos(v.heading),s=Math.sin(v.heading);
    const x=dx*c-dz*s, z=dx*s+dz*c;
    this.corner=(z<0?-1:1)*(v.spec.length+0.69);
    this.around=x<v.spec.width+0.19 ? (Math.abs(z)>v.spec.length+0.36 ? 1 : 2) : 0;
    this.next('APPROACH');
    this.fsm.transitionTo('HIJACKING');
    return true;
  }

  // On the passenger side, follow the nearest bumper before approaching the driver's door.
  private approach(v:BaseVehicle,p:THREE.Vector3,dt:number) {
    const doorX=v.spec.width+(v.wide?0.49:0.39);
    const doorZ=v.type==='car'?-0.23:v.type==='shuttle'?0.57:v.type==='board'?0:0.012;
    const q=v.point(this.around===2?-doorX:doorX,0,this.around?this.corner:doorZ,this.spot);
    const dx=q.x-p.x,dz=q.z-p.z,dist=Math.hypot(dx,dz);
    if (this.time>2.65) {
      this.cancel(p);
      this.events.emit('notice',{title:'无法靠近驾驶位',body:'从车门或车座侧面再试一次。',duration:1.8});
      return;
    }
    if(dist<0.08 && Math.abs(v.speed)<0.12) {
      if (this.around) { this.around--; return; }
      if (this.owner && !this.findLanding(v)) { this.cancel(p); return; }
      p.copy(q);
      this.from.copy(p);
      this.heading=v.heading-Math.PI*0.5;
      v.steer=v.speed=0;
      this.next('OPEN_OR_GRAB');
      return;
    }
    const k=Math.min(1,6.6*dt/Math.max(0.001,dist));
    const x=p.x+dx*k, z=p.z+dz*k;
    const y=this.collision.getGroundElevation(x,z,p.y);
    if (dist>0.02) this.heading=Math.atan2(dx,dz);
    if (!this.collision.isBlocked(x,z,0.35,y,true,false,v.id)) p.set(x,y,z);
  }

  private findLanding(v:BaseVehicle) {
    for(let i=0;i<6;i++) {
      const x=v.spec.width+1.52+(i%2)*0.57;
      const z=i<2 ? -0.76 : i<4 ? -1.57 : 0.44;
      const q=v.point(x,0,z,this.landing);
      q.y=this.collision.getGroundElevation(q.x,q.z,v.y);
      if (!this.collision.isBlocked(q.x,q.z,0.52,q.y,true,false,null)) return true;
    }
    return false;
  }

  private detach(v:BaseVehicle,n:NpcEntity) {
    v.driver=null;
    v.pursuing=false;
    v.speed=v.steer=0;
    v.braking=v.pushing=false;
    n.ride=null;
    n.scripted=this;
    n.x=v.seatPosition.x; n.y=v.seatPosition.y; n.z=v.seatPosition.z;
    n.vx=n.vz=0;
    n.heading=v.heading;
    n.state='hit_stagger';
    n.prop='none';
    if(n.baseState==='bike') { n.baseState='walk'; n.speed=1.7; }
    this.next('EJECT_DRIVER');
    this.events.emit('crime',{type:'hijack',x:v.x,z:v.z,severity:v.wide?2.4:2});
  }

  private dropOwner(v:BaseVehicle,n:NpcEntity) {
    n.x=this.landing.x; n.y=this.landing.y; n.z=this.landing.z;
    n.scripted=null;
    n.state='knocked_down';
    n.reaction='fall';
    n.stateTimer=n.reactionTime=n.reactionDuration=1.42;
    n.pushX=n.pushZ=n.liftSpeed=0;
    n.stolenRide=v;
    this.audio.playHitImpact(false);
  }

  tryCounter(p:THREE.Vector3) {
    const v=this.fleet.activeVehicle, n=v?.claimant;
    if (!v || !n || n.state!=='retake' || !n.active || Math.abs(v.speed)>1.7) return false;
    v.point(v.spec.width+0.49,0,0.15,this.spot);
    if (Math.hypot(n.x-this.spot.x,n.z-this.spot.z)>0.69 || !this.findLanding(v)) return false;
    this.owner=n;
    this.target=v;
    this.counter=true;
    this.heading=v.heading;
    this.from.copy(p);
    this.fleet.exitVehicle(p,true);
    n.scripted=this;
    n.heading=v.heading-Math.PI/2;
    v.reserved=true;
    this.fsm.transitionTo('HIJACKING');
    this.next('OPEN_OR_GRAB');
    return true;
  }

  private finishCounter(n:NpcEntity) {
    n.scripted=null;
    n.isHostile=true;
    n.state='combat';
    n.attackCooldown=0.36;
    n.stateTimer=12;
    this.audio.playHitImpact(true);
    this.fsm.transitionTo('COMBAT');
  }

  pullPoint(out:THREE.Vector3) {
    const n=this.owner!, v=this.target!;
    const height=v.type==='car'?1.04:1.22;
    return out.set(n.x+0.14*Math.cos(n.heading),n.y+height,n.z-0.14*Math.sin(n.heading));
  }

  // Returns true on the tick the player is pulled to the ground by the former driver.
  update(dt:number,p:THREE.Vector3) {
    const v=this.target, n=this.owner;
    if (!v || Math.hypot(p.x-v.x,p.z-v.z)>6.8 || Math.abs(p.y-v.y)>1.9) {
      this.cancel(p);
      return false;
    }
    this.time+=dt;
    const car=v.type==='car', board=v.type==='board';
    if (this.phase==='APPROACH') {
      this.approach(v,p,dt);
      return false;
    }
    const duration=this.phase==='OPEN_OR_GRAB' ? (car?0.5:board?0.17:0.27) :
      this.phase==='EJECT_DRIVER' ? (v.wide?0.58:0.43) :
      this.phase==='BOARD' ? (v.wide?0.57:board?0.28:0.47) : car?0.39:0.12;
    const t=this.progress=Math.min(1,this.time/duration), k=smooth(t);
    switch (this.phase) {
      case 'OPEN_OR_GRAB':
        if (car && t>=0.28 && !v.leftOpen) {
          v.leftOpen=true;
          this.audio.playDoor(true);
        }
        if (car && !this.counter) {
          const open=smooth(v.leftDoor);
          v.point(1.51+open*0.39,0,-0.23+open*0.25,this.spot);
          if (!this.collision.isBlocked(this.spot.x,this.spot.z,0.31,v.y,true,false,v.id)) p.copy(this.spot);
        }
        if (t>=1) {
          this.from.copy(p);
          if (this.counter) this.next('EJECT_DRIVER');
          else if (n) this.detach(v,n);
          else this.next('BOARD');
        }
        break;
      case 'EJECT_DRIVER': {
        const q=this.scratch.lerpVectors(v.seatPosition,this.landing,k);
        q.y+=Math.sin(Math.PI*t)*(v.wide?0.19:0.1);
        if (this.counter) {
          p.copy(q);
          this.heading=v.heading-k*1.21;
          if (t>=1) {
            this.finishCounter(n!);
            this.reset();
            return true;
          }
        } else {
          n!.x=q.x; n!.y=q.y; n!.z=q.z;
          n!.heading=v.heading-k*1.24;
          // Step aside to clear the path from the seat to the kerb.
          v.point(v.spec.width+0.42,0,car?0.33:0.61,this.spot);
          p.lerpVectors(this.from,this.spot,smooth(Math.min(1,t*2.55)));
          if (t>=1) {
            this.dropOwner(v,n!);
            this.from.copy(p);
            this.next('BOARD');
          }
        }
        break;
      }
      case 'BOARD':
        p.lerpVectors(this.from,v.seatPosition,k);
        p.y+=Math.sin(Math.PI*t)*(v.type==='shuttle'?0.29:car?0.031:board?0.09:0.146);
        this.heading=v.heading-(1-k)*Math.PI/2;
        if (t>=1) {
          if (car) { v.leftOpen=false; this.audio.playDoor(false); }
          this.next('CLOSE_AND_START');
        }
        break;
      case 'CLOSE_AND_START':
        p.copy(v.seatPosition);
        if (t>=1) {
          if (!this.fleet.enterVehicle(v,p)) this.cancel(p);
          else this.next('DRIVING');
        }
    }
    return false;
  }

  cancel(p:THREE.Vector3) {
    const v=this.target, n=this.owner;
    if (v && n?.scripted) {
      if (this.counter) {
        n.scripted=null;
        n.state=n.baseState;
      } else this.dropOwner(v,n);
    }
    if (v && (this.phase!=='APPROACH' || this.collision.isBlocked(p.x,p.z,0.72,p.y,true,false,null))) {
      if (!this.fleet.dismount(v,p)) p.set(...PLAYER_SPAWN.position);
    }
    if (v) this.fleet.releaseCyclist(v);
    this.reset();
    if (this.fsm.state==='HIJACKING') this.fsm.transitionTo('WALK');
  }

  reset() {
    if (this.target) {
      this.target.reserved=false;
      this.target.leftOpen=false;
    }
    this.target=null;
    this.owner=null;
    this.counter=false;
    this.next('IDLE');
  }
}
