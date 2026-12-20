import * as THREE from 'three';
import type { Humanoid } from '../character/Humanoid';

interface Link {
  target: THREE.Bone;
  source: THREE.Bone;
  bind: THREE.Quaternion;
  lower: boolean;
}

const normalize = (name: string) => name.toLowerCase().replace(/^mixamorig[0-9_:]*/, '').replace(/[_: -]/g, '');

/** Adapt common T- and A-pose rigs in model space, preserving the GLB's bind-axis convention. */
export class GlbRetargeter {
  private links: Link[] = [];
  private fingers: { target: THREE.Bone; grip: THREE.Bone; bind: THREE.Quaternion; axis: THREE.Vector3; bend: number }[] = [];
  private parent = new THREE.Quaternion();
  private local = new THREE.Quaternion();
  private origin = new THREE.Quaternion();
  private sourceOrigin = new THREE.Quaternion();
  private hips?: THREE.Bone;
  private bindHips = new THREE.Vector3();
  private toes: { bone: THREE.Bone; height: number }[] = [];
  private point = new THREE.Vector3();
  private weight = 0;
  private upper = 0;

  constructor(private model: THREE.Group, private rig: Humanoid) {
    model.updateWorldMatrix(true,true);
    const down = new THREE.Vector3(0,-1,0);
    const from = new THREE.Vector3(), to = new THREE.Vector3();
    const align = new THREE.Quaternion();
    model.traverse(o => {
      if (!(o instanceof THREE.Bone)) return;
      const name = normalize(o.name);
      if (name.endsWith('toebase')) this.toes.push({ bone:o, height:o.getWorldPosition(this.point).y });
      const source = rig.bones.find(b => normalize(b.name) === name);
      if (!source) return;
      if (name === 'hips') {
        this.hips = o;
        this.bindHips.copy(o.position);
      }
      const bind = o.getWorldQuaternion(new THREE.Quaternion());
      if (name.endsWith('arm') || name.endsWith('leg') || name.endsWith('hand')) {
        const middle = o.children.find(c => normalize(c.name).endsWith('handmiddle1'));
        const child = middle ?? o.children.find(c => c instanceof THREE.Bone);
        if (middle) this.bindFingers(o, middle, name === 'lefthand' ? rig.left.fingers : rig.right.fingers);
        if (child) {
          o.getWorldPosition(from);
          child.getWorldPosition(to);
          to.sub(from).normalize();
          bind.premultiply(align.setFromUnitVectors(to,down));
        }
      }
      this.links.push({target:o,source,bind,lower:name==='hips'||name.endsWith('leg')||name.endsWith('foot')});
    });
  }

  private bindFingers(hand: THREE.Bone, middle: THREE.Object3D, grip: THREE.Bone) {
    const index = hand.children.find(c => normalize(c.name).endsWith('handindex1'));
    const pinky = hand.children.find(c => normalize(c.name).endsWith('handpinky1'));
    if (!index || !pinky) return;
    // Derive the knuckle axis from the hand's bind pose.
    const forward = middle.position.clone().normalize();
    const across = index.position.clone().sub(pinky.position).projectOnPlane(forward).normalize();
    const palm = forward.cross(across);
    const orientation = hand.getWorldQuaternion(new THREE.Quaternion());
    hand.traverse(target => {
      if (!(target instanceof THREE.Bone)) return;
      const match = /hand(thumb|index|middle|ring|pinky)([123])$/.exec(normalize(target.name));
      if (!match) return;
      const thumb = match[1] === 'thumb';
      const axis = (thumb ? palm : across).clone().applyQuaternion(orientation)
        .applyQuaternion(target.getWorldQuaternion(this.parent).invert());
      const bend = thumb ? 0.31 : match[2] === '2' ? 0.88 : 0.69;
      this.fingers.push({ target, grip, bind: target.quaternion.clone(), axis, bend });
    });
  }

  update(dt: number, upper: boolean, full: boolean, plantFeet: boolean) {
    const mix = 1-Math.exp(-24*dt);
    this.upper += ((upper || full ? 1 : 0)-this.upper)*mix;
    this.weight += ((full ? 1 : 0)-this.weight)*mix;
    // Replace the clip's pelvis motion while the procedural legs take over.
    this.hips?.position.lerp(this.bindHips,this.weight);
    this.model.position.copy(this.rig.hips.position);
    this.model.position.y -= 0.909;
    this.model.position.multiplyScalar(this.weight);
    if (!this.links.length || this.upper<0.001) return;
    this.rig.root.updateWorldMatrix(true,true);
    this.model.updateWorldMatrix(true,true);
    this.model.getWorldQuaternion(this.origin);
    this.rig.root.getWorldQuaternion(this.sourceOrigin).invert();
    for (let i=0;i<this.links.length;i++) {
      const l = this.links[i];
      l.target.parent!.getWorldQuaternion(this.parent).invert();
      l.source.getWorldQuaternion(this.local).premultiply(this.sourceOrigin).multiply(l.bind)
        .premultiply(this.origin).premultiply(this.parent);
      l.target.quaternion.slerp(this.local,l.lower ? this.weight : this.upper);
    }
    if (plantFeet) {
      let lift = 0;
      for (let i=0;i<this.toes.length;i++) {
        const toe = this.toes[i];
        const contact = this.model.parent!.worldToLocal(toe.bone.getWorldPosition(this.point));
        lift = Math.max(lift,toe.height-contact.y);
      }
      this.model.position.y += lift*this.weight;
    }
    for (let i=0;i<this.fingers.length;i++) {
      const f = this.fingers[i];
      this.local.setFromAxisAngle(f.axis,f.grip.rotation.z*f.bend).premultiply(f.bind);
      f.target.quaternion.slerp(this.local,this.upper);
    }
  }
}
