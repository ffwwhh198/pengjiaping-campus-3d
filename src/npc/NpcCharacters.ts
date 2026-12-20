import * as THREE from 'three';
import { appearance, createHumanoid } from '../character/Humanoid';
import type { FaceLibrary } from '../character/FaceLibrary';
import { HumanoidAnimator } from '../animation/HumanoidAnimator';
import { fabric } from '../character/Fabric';
import { NAMED_NPC_PROFILES } from './NpcProfiles';
import type { NpcEntity, NpcOutfitPalette, NpcPropType } from './NpcTypes';

function makeActor(faces: FaceLibrary, id: string, outfit: NpcOutfitPalette, index: number, prop: NpcPropType) {
  const patrol=id.startsWith('driver_patrol_');
  const style = appearance(patrol?'security':id, index);
  const skin = faces.bind(id, outfit.skin, patrol?2:id.startsWith('extra') || id.startsWith('driver_') ? index%3 : undefined);
  const rig = createHumanoid(skin, outfit, style.hair, style.weave);
  const accessory = new THREE.Group();
  rig.right.hand.add(accessory);
  function add(g: THREE.BufferGeometry, color: string, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color }));
    mesh.position.set(x,y,z);
    accessory.add(mesh);
  }
  if (prop === 'guitar') {
    rig.chest.add(accessory);
    accessory.position.set(0,-0.09,0.18);
    accessory.rotation.z = 0.22;
    add(new THREE.SphereGeometry(1,16,10).scale(0.22,0.18,0.065),'#b56632',-0.14,0,0);
    add(new THREE.SphereGeometry(1,16,10).scale(0.14,0.134,0.059),'#cd7b36',0.038,0,0);
    add(new THREE.BoxGeometry(0.52,0.056,0.044),'#412d23',0.33,0,0.022);
    add(new THREE.CircleGeometry(0.054,16),'#361e15',-0.054,0,0.065);
  } else if (prop === 'phone' || prop === 'camera') {
    add(new THREE.BoxGeometry(0.085,0.151,0.015),'#192431',0.027,-0.035,0.035);
    if (prop === 'camera') add(new THREE.SphereGeometry(0.047,10,8),'#35485d',0.028,-0.02,0.064);
  } else if (prop === 'baton') {
    add(new THREE.CylinderGeometry(0.021,0.018,0.39,8),'#242c39',0,-0.079,0.108);
  } else if (prop !== 'none') {
    add(new THREE.BoxGeometry(0.048,0.268,0.184),outfit.accent,0.034,-0.063,0.04);
    add(new THREE.BoxGeometry(0.041,0.255,0.184),'#e3daca',0.034,-0.063,0.046);
  }
  return { rig, accessory, motion: new HumanoidAnimator(rig), id };
}

/** Permanent core rigs and three reusable close-up extras. Far crowds stay instanced. */
export class NpcCharacters {
  private named = new Map<string, ReturnType<typeof makeActor>>();
  private extras: ReturnType<typeof makeActor>[] = [];
  private used = 0;

  constructor(private group: THREE.Group, private faces: FaceLibrary) {
    NAMED_NPC_PROFILES.forEach((p, i) => {
      const actor = makeActor(faces, p.id, p.outfit, i, p.prop);
      group.add(actor.rig.root);
      this.named.set(p.id, actor);
    });
    for (let i=0;i<4;i++) {
      const actor = makeActor(faces, 'extra'+i, NAMED_NPC_PROFILES[i].outfit, i, 'phone');
      group.add(actor.rig.root);
      this.extras.push(actor);
    }
    this.begin();
  }

  addDriver(n: NpcEntity) {
    const actor = makeActor(this.faces,n.id,n.outfit,n.poolIndex,'phone');
    actor.rig.root.visible = false;
    this.group.add(actor.rig.root);
    this.named.set(n.id,actor);
  }

  begin() {
    this.used = 0;
    for (const actor of this.named.values()) actor.rig.root.visible = false;
    for (const actor of this.extras) actor.rig.root.visible = false;
  }

  draw(n: NpcEntity, dt: number, range: number) {
    if (n.ride && !n.ride.model.detail.visible) return false;
    if (!n.ride && (n.state === 'bike' || n.distToPlayer > (n.isNamed || n.temperament ? Math.max(13,range) : 7.5))) return false;
    const involved=n.ride || n.scripted || n.stolenRide || n.state==='report';
    const a = n.isNamed || n.temperament ? this.named.get(n.id) :
      involved ? this.extras[3] : this.used<3 ? this.extras[this.used] : undefined;
    if (!a) return false;
    const r = a.rig;
    if (!n.isNamed && !n.temperament) {
      if (!involved) this.used++;
      if (a.id !== n.id) {
        a.id = n.id;
        r.shirt.material = fabric(n.archetype === 'security' ? 'uniform' : n.archetype === 'athlete' ? 'sport' : 'cotton', n.outfit.top);
        r.pants.material = fabric('denim', n.outfit.bottom);
        r.root.scale.setScalar(n.outfit.heightScale);
      }
    }
    r.root.visible = true;
    if (n.ride) {
      r.root.position.copy(n.ride.seatPosition);
      r.root.quaternion.copy(n.ride.seatRotation);
    } else {
      r.root.position.set(n.x,n.y,n.z);
      r.root.rotation.y = n.heading;
    }
    a.accessory.visible = !n.isHostile && n.state !== 'knocked_down' && (n.isNamed || n.state==='report' || n.prop==='phone');
    const m = a.motion;
    m.ride = n.ride ?? null;
    m.ejection=n.scripted ?? null;
    m.setVelocity(n.vx,n.vz,1,n.heading);
    m.lookYaw = n.headLookYaw;
    m.talking = (n.speechTimer ?? 0)>0;
    m.state = m.speed>3 ? 'run' : m.speed>0.1 ? 'walk' : 'idle';
    m.action = n.scripted ? n.state==='retake'?'pull':'stumble' : n.state==='report' ? 'report' :
      n.isHostile ? (n.blocking?'guard':'combat') : n.state==='pose' || n.state==='spectate' ? 'emote_wave' :
      n.state==='dance' ? 'emote_dance' : n.state==='photo' ? 'aim' : n.prop==='phone' ? 'phone' : 'none';
    m.reaction = n.reaction ?? 'none';
    m.reactionT = 1-(n.reactionTime??0)/(n.reactionDuration||1);
    m.attack = n.attackWindup>0 || (n.followThrough??0)>0 ? 'cross' : null;
    r.skin.material.emissive.setHex(n.hitFlashTimer > 0 ? 0x631205 : n.attackWindup>0 ? 0x85530a : 0);
    m.progress = n.attackWindup>0 ? (1-n.attackWindup/0.48)*0.43 : 1-(n.followThrough??0)*2.85;
    m.update(dt);
    return true;
  }

  dispose() {
    for (const a of [...this.named.values(), ...this.extras]) {
      a.rig.skeleton.dispose();
      a.accessory.traverse(o => {
        if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); }
      });
    }
  }
}
