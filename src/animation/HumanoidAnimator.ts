import * as THREE from 'three';
import type { BaseVehicle } from '../vehicles/BaseVehicle';
import type { VehicleHijackSystem } from '../vehicles/VehicleHijackSystem';
import { FaceMotion } from '../character/FaceMotion';
import type { Humanoid } from '../character/Humanoid';
import type { AvatarActionOverlay, AvatarLocomotionState } from '../player/PlayerAvatar';
import { ease, StrikeMotion, type Reaction, type Strike } from './StrikeMotion';

const TAU = Math.PI * 2;
const { clamp, lerp } = THREE.MathUtils;
type Limb = Humanoid['left'];

/** Lower body follows measured displacement. Upper poses overlay it in bind space. */
export class HumanoidAnimator {
  private readonly last: THREE.Quaternion[];
  private readonly pelvis = new THREE.Vector3(0,0.909,0);
  private readonly face: FaceMotion;
  private readonly strike = new StrikeMotion();
  private readonly temp = new THREE.Quaternion();
  private readonly angles = new THREE.Euler();
  private readonly delta = new THREE.Vector3();
  private readonly down = new THREE.Vector3(0,-1,0);
  private readonly pole = new THREE.Vector3();
  ride: BaseVehicle | null = null;
  boarding: VehicleHijackSystem | null = null;
  ejection: VehicleHijackSystem | null = null;
  private readonly handle = new THREE.Vector3();
  private seated = 0;
  private phase = 0;
  private time = Math.random() * 5;
  private previousSpeed = 0;
  private forward = 0;
  private side = 0;
  private lean = 0;
  private brake = 0;
  private moveBlend = 0;
  private guardBlend = 0;
  private actionTime = 0;
  private previousAction: AvatarActionOverlay = 'none';

  speed = 0;
  localX = 0;
  localZ = 1;
  turn = 0;
  lookYaw = 0;
  talking = false;
  attack: Strike | null = null;
  progress = 0;
  charge = 0;
  parry = 0;
  reaction: Reaction = 'none';
  reactionT = 0;
  dodgeSide = 0;
  backward = false;
  aimPitch = 0;
  action: AvatarActionOverlay = 'none';
  state: AvatarLocomotionState = 'idle';

  constructor(public readonly rig: Humanoid) {
    this.face = new FaceMotion(rig);
    this.last = rig.bones.map(() => new THREE.Quaternion());
    rig.left.arm.rotation.order = rig.right.arm.rotation.order = 'YXZ';
    rig.left.leg.rotation.order = rig.right.leg.rotation.order = 'ZXY';
  }

  setVelocity(dx: number, dz: number, dt: number, heading: number) {
    const distance = Math.hypot(dx,dz);
    this.speed = dt > 0 ? Math.min(18, distance / dt) : 0;
    if (distance > 0.00001) {
      const c = Math.cos(heading), s = Math.sin(heading);
      this.localX = (dx*c - dz*s)/distance;
      this.localZ = (dx*s + dz*c)/distance;
    }
  }

  private leg(l: Limb, x: number, y: number, z: number, tilt: number, yaw: number) {
    const r = this.rig;
    // Analytic two-link IK in the pelvis frame. Foot rotation cancels the parent chain.
    this.temp.copy(r.hips.quaternion).invert();
    const d = this.delta.set(x,y,z).sub(r.hips.position).applyQuaternion(this.temp).sub(l.leg.position);
    const bend = Math.acos(clamp(d.length()/0.828, 0.11, 1));
    l.leg.rotation.set(-Math.atan2(d.z, Math.max(0.001, Math.hypot(d.x,d.y))) - bend, 0,
      Math.atan2(d.x,-d.y));
    l.calf.rotation.x = 2*bend;
    this.temp.copy(r.hips.quaternion).multiply(l.leg.quaternion).multiply(l.calf.quaternion).invert();
    l.foot.quaternion.setFromEuler(this.angles.set(tilt,yaw,0,'YXZ')).premultiply(this.temp);
  }

  private step(l: Limb, sign: number, phase: number, stride: number, run: number, stance: number) {
    const support = lerp(0.54,0.283,run);
    const swing = clamp((phase-support)/(1-support),0,1);
    const push = phase < support ? 0.5-phase/support : ease(swing)-0.5;
    const reach = push * stride * support * this.moveBlend;
    const lift = Math.sin(swing*Math.PI) * this.moveBlend;
    const rear = sign < 0 ? this.strike.drive * stance : 0;
    const x = sign*(0.097+0.049*stance)+this.side*reach;
    const z = this.forward*reach+sign*(0.043+stance*0.13)+rear*0.045;
    const heel = 0.19*lift + 0.27*rear;
    this.leg(l, x, 0.081 + lift*(0.095+run*0.23) + heel*0.105, z, heel, sign*0.08 - rear*0.38);
  }

  private relaxedArm(l: Limb, sign: number, swing: number, run: number, breath: number) {
    l.arm.rotation.set(0.095+sign*swing*0.68+0.022*breath, -sign*0.06, sign*(0.116+run*0.075));
    l.forearm.rotation.x = -0.22-this.moveBlend*(0.31+run*0.71)-Math.max(0,-sign*swing)*0.22;
    l.hand.rotation.z = -sign*0.105;
    l.fingers.rotation.z = -sign*(0.28+run*0.66);
  }

  private guardArm(l: Limb, s: number, high: boolean) {
    const g = this.guardBlend;
    const deflect = this.parry*(s>0 ? 1 : 0);
    const shake = this.reaction === 'block' ? Math.sin(this.reactionT*30)*(1-this.reactionT)*0.16 : 0;
    l.arm.rotation.set(lerp(l.arm.rotation.x,(high ? -1.04 : -0.83)-s*0.068+shake-0.39*deflect,g),
      lerp(l.arm.rotation.y,-s*(high ? 0.43 : 0.31)+deflect*0.8,g),
      lerp(l.arm.rotation.z,s*0.105,g));
    l.forearm.rotation.set(lerp(l.forearm.rotation.x, -2.06+deflect*0.64,g),0,-s*0.17*g);
    l.hand.rotation.x = g*0.18;
    l.fingers.rotation.z = -s*1.87*g;
  }

  private box() {
    const r = this.rig;
    const b = this.strike, move = this.attack, g = this.guardBlend;
    const weave = Math.sin(this.time*5.8);
    r.torso.rotation.y -= 0.19*g;
    r.torso.rotation.x += 0.115*g;
    r.torso.rotation.z += weave*0.049*g;
    r.head.rotation.x += 0.112*g;
    r.head.rotation.y += 0.31*g;
    this.guardArm(r.left,1,this.action === 'guard');
    this.guardArm(r.right,-1,this.action === 'guard');
    if (!move && this.charge <= 0) return;
    const s = move === 'jab' || move === 'hook' ? 1 : -1;
    const l = s > 0 ? r.left : r.right;
    const heavy = move === 'heavy' || !move;
    const hook = move === 'hook', up = move === 'uppercut';
    const load = Math.max(this.charge,b.windup), drive = b.drive, follow = b.follow;
    const twist = (heavy ? 0.94 : hook ? 1.1 : move === 'jab' ? 0.38 : 0.79);
    const turn = s*(load*0.4 - drive*twist - follow*0.26);
    r.torso.rotation.y += turn*0.38;
    r.chest.rotation.y += turn*0.4;
    r.head.rotation.y -= turn*0.82;
    r.torso.rotation.x += (up ? 0.46 : heavy ? -0.36 : -0.08)*load + (up ? -0.17 : heavy ? 0.31 : 0.094)*drive;
    r.chest.rotation.z += s*((up ? 0.32 : 0.086)*drive - load*0.18);
    l.arm.rotation.x += load*(up ? 1.4 : heavy ? 1.1 : 0.42);
    l.arm.rotation.z += s*load*(hook ? 0.96 : 0.23);
    const other = s>0 ? r.right : r.left;
    other.arm.rotation.x -= 0.205 * drive;
    other.arm.rotation.y -= turn * 0.56;
    l.forearm.rotation.x += load*0.32;
    const extend = Math.min(1,drive+follow*0.11);
    l.arm.rotation.x = lerp(l.arm.rotation.x,hook ? -1.74 : up ? -1.19 : -1.74-r.torso.rotation.x,extend);
    l.arm.rotation.y = lerp(l.arm.rotation.y,s*(twist-(hook ? -0.55 : 0.23)-follow*0.42),extend);
    l.arm.rotation.z += s*(hook ? 0.29 : 0.045)*drive;
    l.forearm.rotation.x = lerp(l.forearm.rotation.x,up ? -1.46-0.32*follow : -0.092-b.recoil,extend);
    l.forearm.rotation.z = lerp(l.forearm.rotation.z,-s*(hook ? 1.37 : 0.05),extend);
    l.hand.rotation.x -= 0.14*drive;
    l.fingers.rotation.z = -s*1.94;
  }

  private react(t: number) {
    const r = this.rig;
    const shock = ease(t*5)*(1-ease((t-0.23)/0.77));
    switch (this.reaction) {
      case 'left':
      case 'right': {
        const side = this.reaction === 'left' ? -1 : 1;
        r.head.rotation.y += side*shock*0.93;
        r.head.rotation.z -= side*shock*0.32;
        r.chest.rotation.y += side*shock*0.47;
        r.torso.rotation.x -= shock*0.24;
        break;
      }
      case 'body':
        r.torso.rotation.x += shock*0.73;
        r.chest.rotation.x += shock*0.23;
        r.leftArm.rotation.x = r.rightArm.rotation.x = -0.35;
        break;
      case 'parried':
        r.rightArm.rotation.set(-1.23,-1.43*shock,-0.8*shock);
        r.rightForearm.rotation.x = -0.3;
        r.chest.rotation.y = shock*0.64;
        break;
      case 'fall': {
        const drop = ease(t/0.27), sit = ease((t-0.52)/0.21), up = ease((t-0.75)/0.25);
        const down = drop*(1-up), push = sit*(1-up);
        r.hips.position.y = lerp(r.hips.position.y,0.143,down)+push*0.122;
        r.hips.position.z -= down*0.12;
        r.hips.rotation.set(-1.49*down+1.16*push,0,-0.16*push);
        r.torso.rotation.set(0.16*down+0.64*push,0,0.15*push);
        r.leftLeg.rotation.set(-1.22*push,0,0.135*down);
        r.rightLeg.rotation.set(-1.86*push,0,-0.16*down);
        r.leftCalf.rotation.x = 0.21*down+0.65*push;
        r.rightCalf.rotation.x = 1.68*push;
        r.leftArm.rotation.set(-0.55*down+1.23*push,0,0.66*down);
        r.rightArm.rotation.set(-0.33*down+1.17*push,0,-0.48*down);
        r.leftForearm.rotation.x = r.rightForearm.rotation.x = -push*0.34;
        r.head.rotation.x = 0.2*down+0.34*push;
        break;
      }
    }
  }

  private grip(l: Limb, s:number, x:number, y:number, z:number) {
    const r = this.rig;
    const d = this.delta.set(x,y,z);
    d.sub(r.hips.position).applyQuaternion(this.temp.copy(r.hips.quaternion).invert());
    d.sub(r.torso.position).applyQuaternion(this.temp.copy(r.torso.quaternion).invert());
    d.sub(r.chest.position).applyQuaternion(this.temp.copy(r.chest.quaternion).invert()).sub(l.arm.position);
    const distance = clamp(d.length(),0.055,0.61);
    d.normalize();
    const along = (distance*distance+0.29**2-0.321**2)/(2*distance);
    const elbow = this.pole.set(s*0.46,-1,-0.21);
    elbow.addScaledVector(d,-elbow.dot(d)).normalize().multiplyScalar(Math.sqrt(Math.max(0,0.29**2-along**2)));
    elbow.addScaledVector(d,along);
    d.multiplyScalar(distance).sub(elbow).normalize();
    l.arm.quaternion.setFromUnitVectors(this.down,elbow.normalize());
    l.forearm.quaternion.setFromUnitVectors(this.down,d.applyQuaternion(this.temp.copy(l.arm.quaternion).invert()));
    l.hand.rotation.set(0,0,0);
    l.fingers.rotation.z = -s*1.52;
  }

  private ridePose(v: BaseVehicle) {
    const r = this.rig, bike = v.type==='bike', car = v.type==='car';
    const tilt = v.steer;
    r.hips.rotation.set(0,0,0);
    r.torso.rotation.set(0,0,0);
    r.chest.rotation.set(0,0,0);
    r.head.rotation.set(0,-tilt*0.23,0);
    if (v.type==='board') {
      const kick = v.pushing ? Math.sin(Math.PI*v.kick) : 0;
      const jump = Math.min(1,Math.abs(v.velY)*0.26);
      r.hips.position.set(-0.033,0.956-kick*0.075-jump*0.144,0.013);
      r.hips.rotation.y = 1.24;
      r.torso.rotation.set(0.16+kick*0.27,-0.46,tilt*0.14);
      r.head.rotation.y -= 0.72;
      this.leg(r.right,0,0.215,0.212,0,0.92);
      this.leg(r.left,0.21*kick,0.215-0.126*kick,-0.218+kick*(0.42-v.kick*0.95),0.19*kick,1.42-kick);
      r.left.arm.rotation.set(-0.17+kick,0,0.53+tilt*0.32+jump*0.72);
      r.right.arm.rotation.set(-0.33-kick,0,-0.68+tilt*0.29-jump*0.63);
      return;
    }
    if (v.wide) {
      r.hips.position.set(0,car?0.741:1.035,0);
      r.torso.rotation.x = car ? -0.064 : 0.036;
      r.head.rotation.x = -r.torso.rotation.x;
    } else {
      r.hips.position.set(bike && v.standing ? Math.sin(v.crank)*0.042 : 0,
        bike ? 1.018+(v.standing?0.068:0) : 0.887, v.standing ? 0.094 : 0);
      r.torso.rotation.x = bike ? 0.529 : 0.229;
      r.head.rotation.x = -r.torso.rotation.x*0.86;
      r.chest.rotation.z = v.standing ? Math.sin(v.crank)*0.083 : 0;
    }
    for(let s=-1;s<=1;s+=2) {
      const l = s>0 ? r.left : r.right;
      if (v.wide) {
        this.leg(l,s*0.148,car?0.566:0.716,car?0.527:0.601,-0.14,s*0.095);
        const a = tilt*1.74;
        this.grip(l,s,s*0.166*Math.cos(a),(car?1.047:1.283)+s*0.148*Math.sin(a),0.439-s*0.077*Math.sin(a));
      } else {
        if (bike) {
          this.leg(l,s*0.119,0.424-s*0.162*Math.cos(v.crank),0.075-s*0.162*Math.sin(v.crank),0,0);
        } else this.leg(l,s*0.142,0.405,0.361,0,s*0.04);
        const a = -tilt*0.41;
        this.grip(l,s,s*0.248*Math.cos(a)-0.047*Math.sin(a),bike?1.087:1.048,
          (bike?0.596:0.57)-s*0.248*Math.sin(a)-0.047*Math.cos(a));
      }
    }
  }

  private boardVehicle(h:VehicleHijackSystem) {
    const v=h.target;
    if (!v || h.phase==='APPROACH') return;
    const r=this.rig, t=h.progress, swing=Math.sin(Math.PI*t);
    if (h.counter) {
      if (h.phase==='OPEN_OR_GRAB' || t<0.27) this.ridePose(v);
      else {
        r.chest.rotation.z=-0.38*swing;
        r.leftArm.rotation.set(-0.94,0,1.36);
        r.rightArm.rotation.set(-0.73,0,-1.2);
        r.rightLeg.rotation.x=-0.8*swing;
      }
      return;
    }
    if (h.phase==='OPEN_OR_GRAB' || h.phase==='EJECT_DRIVER') {
      const pull=h.phase==='EJECT_DRIVER';
      const reach=pull ? 1-ease(t) : ease(t*3.6);
      r.hips.position.y-=0.087*reach;
      r.torso.rotation.x=reach*(v.type==='board'?0.68:0.41)-(pull?swing*0.26:0);
      r.chest.rotation.y=0.29*reach-(pull?swing*0.79:0);
      r.head.rotation.x=-0.12*reach;
      this.leg(r.left,0.18,0.094,0.2,0,0.16);
      this.leg(r.right,-0.15,0.094,-0.17,0,-0.28);
      if(!pull && v.model.leftDoor) {
        const hand=this.handle.set(0.062,0.936,-1.045);
        r.root.worldToLocal(v.model.leftDoor.localToWorld(hand));
        this.grip(r.left,1,hand.x,hand.y,hand.z);
      } else if (v.type==='board') r.leftArm.rotation.set(-0.38,0,0.93);
      else this.grip(r.left,1,v.wide?0.57:0.34,v.wide?1.38:1.124,0.47);
      if(pull && t<0.72) {
        const hand=r.root.worldToLocal(h.pullPoint(this.handle));
        this.grip(r.right,-1,hand.x,hand.y,hand.z);
      } else if(pull) this.grip(r.right,-1,-0.29,1.04,0.19);
      else r.rightArm.rotation.x=-0.21*reach;
    } else if (h.phase==='BOARD') {
      if (t>0.52) this.ridePose(v);
      if (v.wide) {
        r.hips.position.y-=swing*(v.type==='car'?0.18:0.12);
        r.torso.rotation.x+=swing*0.52;
        r.chest.rotation.z+=swing*0.24;
        r.rightLeg.rotation.x-=swing*0.91;
        r.rightCalf.rotation.x+=swing*0.56;
        this.grip(r.left,1,0.43,1.23,0.17);
        this.grip(r.right,-1,-0.19,1.1,0.49);
      } else {
        r.torso.rotation.x+=swing*0.42;
        r.rightLeg.rotation.z-=swing*(v.type==='board'?0.4:1.36);
        r.rightCalf.rotation.x+=swing*0.87;
        r.leftLeg.rotation.x-=swing*0.31;
        if (v.type!=='board') this.grip(r.left,1,0.25,1.08,0.54);
      }
    } else {
      this.ridePose(v);
      if (v.type==='car' && t<0.9) {
        r.chest.rotation.z=-swing*0.24;
        this.grip(r.left,1,0.44+v.leftDoor*0.26,0.931,0.088+v.leftDoor*0.21);
      }
    }
  }

  private special() {
    const r = this.rig, t = this.actionTime;
    switch (this.action) {
      case 'report':
        this.grip(r.right,-1,-0.119,1.607,0.029);
        r.head.rotation.z=0.14;
        r.leftArm.rotation.set(-2.14,0,0.55);
        r.leftForearm.rotation.set(-0.62,0,Math.sin(t*12)*0.64);
        break;
      case 'pull':
        r.torso.rotation.x=0.41*Math.cos(t*4);
        this.grip(r.left,1,0.18,1.2,0.39+Math.cos(t*4)*0.26);
        this.grip(r.right,-1,-0.21,1.06,0.44+Math.cos(t*4)*0.26);
        break;
      case 'stumble': {
        const h=this.ejection!, v=h.target!, u=ease((h.progress-0.14)*1.59);
        if (h.progress<0.26) this.ridePose(v);
        const seatY=v.type==='car'?0.74:v.type==='shuttle'?1.03:0.92;
        r.hips.position.y=lerp(seatY,0.837,u);
        r.torso.rotation.set(0.38-u*0.72,-0.39,0.26);
        r.leftArm.rotation.set(-0.78,0,0.45+0.52*u);
        r.rightArm.rotation.set(-1.23+u*0.75,0,-0.37-u*0.51);
        r.rightForearm.rotation.x=-0.73;
        r.leftForearm.rotation.x=-0.47;
        r.leftLeg.rotation.x=-1.5+0.84*u;
        r.leftCalf.rotation.x=1.19-0.35*u;
        r.rightLeg.rotation.x=-1.42*(1-u);
        r.rightCalf.rotation.x=1.21*(1-u);
        break;
      }
      case 'phone':
        r.rightArm.rotation.set(-0.67,0.32,-0.07);
        r.rightForearm.rotation.set(-1.78,0,0.21);
        r.head.rotation.set(0.38,-0.13,0);
        break;
      case 'aim':
        r.torso.rotation.y = -0.28;
        r.rightArm.rotation.set(-1.6-this.aimPitch,0.47,-0.04);
        r.leftArm.rotation.set(-1.26-this.aimPitch,-0.16,0.08);
        r.rightForearm.rotation.x = -0.19;
        r.leftForearm.rotation.set(-0.61,0,-0.49);
        r.head.rotation.set(-this.aimPitch,0.28,0.05);
        break;
      case 'emote_wave':
        r.rightArm.rotation.set(-2.23,-0.03,-0.67);
        r.rightForearm.rotation.set(-0.93,0,Math.sin(t*10)*0.56);
        r.head.rotation.z = 0.086;
        break;
      case 'emote_cheer':
      case 'emote_dance':
        r.leftArm.rotation.set(-2.68+Math.sin(t*9)*0.4,0,0.46);
        r.rightArm.rotation.set(-2.68-Math.sin(t*9)*0.4,0,-0.46);
        r.chest.rotation.y = Math.sin(t*7.5)*0.32;
        r.torso.rotation.z = Math.sin(t*6)*0.17;
        r.hips.position.y += Math.abs(Math.sin(t*7.5))*0.086;
        break;
      case 'emote_provoke':
        r.leftArm.rotation.x = -1.37;
        r.leftForearm.rotation.x = -0.8+Math.cos(t*8)*0.66;
        r.rightArm.rotation.z = -0.62;
        r.torso.rotation.y = -0.3;
        break;
      case 'emote_pushup': {
        const rise = 0.5+Math.sin(t*4)*0.5;
        r.hips.rotation.x = 1.35-rise*0.13;
        r.hips.position.y = 0.21+rise*0.19;
        r.leftArm.rotation.x = r.rightArm.rotation.x = -0.68-rise*0.61;
        r.leftForearm.rotation.x = r.rightForearm.rotation.x = -1.18*(1-rise);
        r.leftLeg.rotation.x = r.rightLeg.rotation.x = 0;
        r.leftCalf.rotation.x = r.rightCalf.rotation.x = 0;
        break;
      }
      case 'sit':
      case 'emote_sit':
        r.hips.position.y = 0.565;
        r.leftLeg.rotation.set(-1.58,0,0.08);
        r.rightLeg.rotation.set(-1.56,0,-0.09);
        r.leftCalf.rotation.x = r.rightCalf.rotation.x = 1.57;
        r.left.foot.rotation.set(0,0,0);
        r.right.foot.rotation.set(0,0,0);
        r.leftArm.rotation.x = r.rightArm.rotation.x = -0.32;
        r.leftForearm.rotation.x = r.rightForearm.rotation.x = -0.85;
        break;
      case 'dodge': {
        const p = this.progress || Math.min(1,t/0.44);
        const tuck = ease(p*5)*(1-ease((p-0.72)/0.28));
        if (this.backward) {
          r.hips.position.y -= 0.14*tuck;
          r.torso.rotation.x = -0.28*tuck;
          r.leftLeg.rotation.x = -0.85*tuck;
          r.rightLeg.rotation.x = 0.12*tuck;
          r.leftCalf.rotation.x = 1.4*tuck;
          break;
        }
        const spin = TAU*ease((p-0.06)/0.9);
        r.hips.position.y = 0.885-0.4*tuck+0.06*Math.sin(p*Math.PI);
        r.hips.rotation.set(this.dodgeSide ? 0 : spin,0,-this.dodgeSide*spin);
        r.torso.rotation.x = 0.998*tuck;
        r.head.rotation.x = 0.58*tuck;
        r.leftLeg.rotation.x = -1.78*tuck;
        r.rightLeg.rotation.x = -2.19*tuck;
        r.leftCalf.rotation.x = r.rightCalf.rotation.x = 2.36*tuck;
        r.leftArm.rotation.x = r.rightArm.rotation.x = -1.34*tuck;
        r.leftForearm.rotation.x = r.rightForearm.rotation.x = -1.14*tuck;
        break;
      }
      case 'climb':
      case 'vault':
        r.torso.rotation.x = 0.49;
        r.leftArm.rotation.x = r.rightArm.rotation.x = this.action==='climb' ? -2.6 : -0.81;
        r.leftLeg.rotation.x = -1.64;
        r.leftCalf.rotation.x = 1.86;
        r.rightLeg.rotation.x = -0.66;
        r.rightCalf.rotation.x = 1.63;
        break;
      case 'swim':
      case 'swim_sprint': {
        const cycle = t*(this.action==='swim' ? 5.4 : 8.4);
        r.hips.position.y = 1.02+Math.sin(cycle)*0.04;
        r.hips.rotation.set(1.09,0,Math.sin(cycle)*0.19);
        r.head.rotation.x = -0.89;
        r.leftArm.rotation.x = -cycle;
        r.rightArm.rotation.x = -cycle-Math.PI;
        r.leftLeg.rotation.x = Math.sin(cycle*2)*0.28;
        r.rightLeg.rotation.x = -r.leftLeg.rotation.x;
        r.leftCalf.rotation.x = r.rightCalf.rotation.x = 0.23;
        break;
      }
    }
  }

  update(dt: number) {
    const r = this.rig;
    this.time += dt;
    this.actionTime = this.action === this.previousAction ? this.actionTime+dt : 0;
    this.previousAction = this.action;
    const damping = 1-Math.exp(-16*dt);
    const onFoot = this.state === 'walk' || this.state === 'run';
    const speed = onFoot ? this.speed : 0;
    this.lean += (clamp(this.turn*0.11,-0.22,0.22)*this.moveBlend-this.lean)*damping;
    this.brake = Math.min(0.19,Math.max(0,this.previousSpeed-speed)*0.033+this.brake*Math.exp(-9*dt));
    this.previousSpeed = speed;
    this.moveBlend += (Math.min(1,speed/1.1)-this.moveBlend)*damping;
    this.forward += (this.localZ-this.forward)*damping;
    this.side += (this.localX-this.side)*damping;
    const run = clamp((speed-2.4)/3.6,0,1);
    const stride = 1.43+run*1.94;
    this.phase = (this.phase+speed*dt/stride)%1;
    const breathing = Math.sin(this.time*2.35);
    const wave = Math.cos(this.phase*TAU)*this.moveBlend;
    const boxing = this.action === 'combat' || this.action === 'guard' || this.attack || this.charge>0 || this.parry>0;
    this.guardBlend += ((boxing ? 1 : 0)-this.guardBlend)*(1-Math.exp(-23*dt));
    const g = this.guardBlend;
    this.strike.sample(this.attack ?? 'jab', this.attack ? this.progress : 0);
    const load = Math.max(this.charge,this.strike.windup);
    const drive = this.strike.drive;
    const hand = this.attack === 'jab' || this.attack === 'hook' ? 1 : -1;
    const twist = hand*(load*0.11-drive*(this.attack==='jab'?0.095:0.235));
    for (let i=0;i<r.bones.length;i++) r.bones[i].quaternion.identity();

    const bob = (0.031+run*0.037) * Math.cos(this.phase*TAU*2) * this.moveBlend;
    r.hips.position.set(
      0.009*Math.sin(this.time*1.25)+0.032*this.moveBlend*Math.sin(this.phase*TAU)+0.023*g*Math.sin(this.time*5),
      0.899 + 0.004*breathing - 0.049*this.moveBlend - bob - g*(0.052+0.013*Math.cos(this.time*6))
        - load*(this.attack==='uppercut' ? 0.158 : 0.05)+drive*(this.attack==='uppercut' ? 0.071 : 0),
      drive*0.094 - load*0.079);
    r.hips.rotation.set(0,-wave*0.121-g*0.157+twist,0.028*Math.sin(this.phase*TAU)*this.moveBlend);
    r.torso.rotation.set(0.018+this.brake+this.moveBlend*(0.057+run*0.115)+0.009*breathing,wave*0.174,this.lean);
    r.chest.rotation.y = wave*0.07;
    r.head.rotation.set(-0.5*r.torso.rotation.x,this.lookYaw-wave*0.088,-0.58*this.lean);
    this.step(r.left,1,this.phase,stride,run,g);
    this.step(r.right,-1,(this.phase+0.5)%1,stride,run,g);
    this.relaxedArm(r.left,1,wave,run,breathing);
    this.relaxedArm(r.right,-1,wave,run,breathing);
    if (this.state==='jump') {
      r.leftLeg.rotation.x = -1.04;
      r.rightLeg.rotation.x = 0.23;
      r.leftCalf.rotation.x = 1.16;
      r.rightCalf.rotation.x = 0.82;
      r.leftArm.rotation.x = -0.86;
      r.rightArm.rotation.x = 0.66;
    }
    if (g > 0.01) this.box();
    if (this.boarding) this.boardVehicle(this.boarding);
    else if (this.ride) this.ridePose(this.ride);
    else this.special();
    this.seated = this.ride ? this.seated+dt : 0;
    if (this.reaction !== 'none') this.react(this.reactionT);
    this.face.update(dt,this.talking,this.reaction==='none' ? 0 : 1-this.reactionT, drive);
    const sharp = this.attack || this.action === 'dodge' || this.reaction !== 'none';
    const pinned = this.seated>0.14;
    const mix = pinned ? 1 : 1-Math.exp(-(sharp ? 62 : 21)*dt);
    const step = pinned ? 1 : 1-Math.exp(-48*dt);
    r.hips.position.copy(this.pelvis.lerp(r.hips.position,sharp ? mix : step));
    for (let i=0;i<r.bones.length;i++) {
      const bone = r.bones[i];
      const leg = bone === r.leftLeg || bone === r.rightLeg || bone === r.leftCalf || bone === r.rightCalf ||
        bone === r.left.foot || bone === r.right.foot;
      bone.quaternion.copy(this.last[i].slerp(bone.quaternion, leg && !sharp ? step : mix));
    }
  }
}
