import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { NpcEntity } from './NpcTypes';
import { NpcCharacters } from './NpcCharacters';
import type { FaceLibrary } from '../character/FaceLibrary';

interface PartBatch {
  head: THREE.InstancedMesh;
  hair: THREE.InstancedMesh;
  torso: THREE.InstancedMesh;
  limbs: THREE.InstancedMesh; // 4 per NPC (2 arms + 2 legs)
  props: THREE.InstancedMesh; // held books/guitars/brooms/phones/batons
  bikes: THREE.InstancedMesh; // sleek 2-wheel tubular bicycle geometry
}

function buildSculptedTorsoGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Tapered natural jacket/hoodie torso (broad shoulders tapering smoothly to waist)
  const chest = new THREE.CylinderGeometry(0.185, 0.148, 0.54, 12);
  chest.scale(1.12, 1.0, 0.68);
  parts.push(chest);

  // Rounded shoulder cap so torso blends naturally into neck & arms
  const shoulders = new THREE.SphereGeometry(0.19, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
  shoulders.scale(1.12, 0.42, 0.68);
  shoulders.translate(0, 0.25, 0);
  parts.push(shoulders);

  // Subtle hips / jacket hem
  const hem = new THREE.CylinderGeometry(0.15, 0.16, 0.13, 10);
  hem.scale(1.08, 1.0, 0.72);
  hem.translate(0, -0.3, 0);
  parts.push(hem);

  // Collar / neck base
  const neck = new THREE.CylinderGeometry(0.056, 0.068, 0.1, 8);
  neck.translate(0, 0.34, 0);
  parts.push(neck);

  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged!;
}

function buildTubularBikeGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Front & Rear spoked-ring wheels (sleek, NEVER a giant rectangle!)
  for (const wz of [-0.54, 0.54]) {
    const wheel = new THREE.TorusGeometry(0.3, 0.036, 7, 16);
    wheel.rotateY(Math.PI / 2);
    wheel.translate(0, -0.1, wz);
    parts.push(wheel);
  }
  // Top tube & down tube
  const topTube = new THREE.CylinderGeometry(0.024, 0.024, 0.96, 6);
  topTube.rotateX(Math.PI / 2 - 0.14);
  topTube.translate(0, 0.22, 0.02);
  parts.push(topTube);

  // Seat post & saddle
  const seatPost = new THREE.CylinderGeometry(0.022, 0.022, 0.54, 6);
  seatPost.translate(0, 0.16, -0.2);
  parts.push(seatPost);

  // Fork stem & handlebars
  const stem = new THREE.CylinderGeometry(0.024, 0.024, 0.66, 6);
  stem.rotateX(-0.15);
  stem.translate(0, 0.24, 0.46);
  parts.push(stem);

  const bar = new THREE.CylinderGeometry(0.018, 0.018, 0.52, 6);
  bar.rotateZ(Math.PI / 2);
  bar.translate(0, 0.54, 0.42);
  parts.push(bar);

  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged!;
}

/**
 * High-Performance Instanced Sculpted NPC Renderer (~12 Draw Calls TOTAL for all 54+ NPCs!):
 * - Sculpted tapered hoodie/jacket torsos, rounded shoulders, natural arm/leg proportions & sleek 2-wheel bikes
 * - Splits Tier 0 (<25m: castShadow = true) and Tier 1/2 (25..105m: castShadow = false)
 * - Zero per-frame heap allocations.
 */
export class NpcInstancedRenderer {
  public readonly group = new THREE.Group();

  private readonly tier0Cap = 20;
  private readonly tier1Cap = 48;
  private tier0: PartBatch;
  private tier1: PartBatch;
  private footShadowInst: THREE.InstancedMesh;

  private readonly dummy = new THREE.Object3D();
  private readonly colorTmp = new THREE.Color();
  private readonly hitFlashColor = new THREE.Color('#FF6B6B');
  private readonly windupFlashColor = new THREE.Color('#FFE066');
  private readonly tmpNpcSphere = new THREE.Sphere(new THREE.Vector3(), 1.4);

  public readonly characters: NpcCharacters;

  constructor(faces: FaceLibrary) {
    this.characters = new NpcCharacters(this.group, faces);
    this.group.name = 'NpcInstancedCrowdRenderer';

    const headGeo = new THREE.SphereGeometry(0.112, 12, 10);
    const hairGeo = new THREE.SphereGeometry(0.121, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.64);
    const torsoGeo = buildSculptedTorsoGeo();
    const limbGeo = new THREE.CapsuleGeometry(0.062, 0.46, 5, 8);
    const propGeo = new THREE.BoxGeometry(0.24, 0.3, 0.08);
    const bikeGeo = buildTubularBikeGeo();

    const stdMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.74,
      metalness: 0.05,
      envMapIntensity: 0.85,
    });
    const bikeMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.32,
      metalness: 0.68,
      envMapIntensity: 1.3,
    });

    const createBatch = (cap: number, castShadow: boolean): PartBatch => {
      const make = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number) => {
        const inst = new THREE.InstancedMesh(geo, mat, count);
        inst.castShadow = castShadow;
        inst.receiveShadow = true;
        inst.frustumCulled = false;
        inst.count = 0;
        this.group.add(inst);
        return inst;
      };
      return {
        head: make(headGeo, stdMat, cap),
        hair: make(hairGeo, stdMat, cap),
        torso: make(torsoGeo, stdMat, cap),
        limbs: make(limbGeo, stdMat, cap * 4),
        props: make(propGeo, stdMat, cap),
        bikes: make(bikeGeo, bikeMat, cap),
      };
    };

    this.tier0 = createBatch(this.tier0Cap, true);
    // Hair, held props & bikes skip shadow pass (head+torso+limbs already cast complete humanoid shadow -> saves 3 shadow DC!)
    this.tier0.hair.castShadow = false;
    this.tier0.props.castShadow = false;
    this.tier0.bikes.castShadow = false;
    this.tier1 = createBatch(this.tier1Cap, false);

    // Soft radial ambient-occlusion foot contact shadow disc under every visible NPC (1 single Draw Call!)
    const sc = document.createElement('canvas');
    sc.width = 64;
    sc.height = 64;
    const sCtx = sc.getContext('2d')!;
    const sg = sCtx.createRadialGradient(32, 32, 3, 32, 32, 30);
    sg.addColorStop(0, 'rgba(6, 10, 18, 0.56)');
    sg.addColorStop(0.55, 'rgba(6, 10, 18, 0.24)');
    sg.addColorStop(1, 'rgba(6, 10, 18, 0)');
    sCtx.fillStyle = sg;
    sCtx.fillRect(0, 0, 64, 64);
    const footTex = new THREE.CanvasTexture(sc);
    footTex.needsUpdate = true;
    const footGeo = new THREE.PlaneGeometry(0.95, 0.95);
    footGeo.rotateX(-Math.PI / 2);
    const footMat = new THREE.MeshBasicMaterial({
      map: footTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.footShadowInst = new THREE.InstancedMesh(footGeo, footMat, this.tier0Cap + this.tier1Cap);
    this.footShadowInst.frustumCulled = false;
    this.footShadowInst.count = 0;
    this.footShadowInst.visible = false;
    this.group.add(this.footShadowInst);
  }

  public sync(
    npcs: NpcEntity[],
    elapsed: number,
    shadowRange: number,
    frustum?: THREE.Frustum,
    maxVisibleDist = 65,
    dt = 0.016
  ): { tier0Count: number; totalVisible: number } {
    this.characters.begin();
    let detailed = 0;
    const cappedShadowRange = Math.min(22, shadowRange);
    let t0 = 0;
    let t1 = 0;
    let t0Limbs = 0;
    let t1Limbs = 0;
    let t0Props = 0;
    let t1Props = 0;
    let t0Bikes = 0;
    let t1Bikes = 0;
    let shadowIdx = 0;

    for (let i = 0; i < npcs.length; i++) {
      const npc = npcs[i];
      if (!npc.active) continue;
      // Strict 65m distance sleep + Camera Frustum Culling (skips off-screen matrix/color work!)
      if (npc.distToPlayer > maxVisibleDist) continue;
      if (frustum && npc.distToPlayer > 7.5) {
        this.tmpNpcSphere.center.set(npc.x, npc.y + 0.95, npc.z);
        if (!frustum.intersectsSphere(this.tmpNpcSphere)) continue;
      }

      if (this.characters.draw(npc, dt, cappedShadowRange)) {
        detailed++;
        if (npc.ride) continue;
        this.dummy.position.set(npc.x, npc.y + 0.032, npc.z);
        this.dummy.rotation.set(0, npc.heading, 0);
        this.dummy.scale.set(0.91, 1, 0.91);
        this.dummy.updateMatrix();
        this.footShadowInst.setMatrixAt(shadowIdx++, this.dummy.matrix);
        continue;
      }
      if (npc.ride) continue;
      const useTier0 = npc.distToPlayer <= cappedShadowRange && t0 < this.tier0Cap;
      if (!useTier0 && t1 >= this.tier1Cap) continue;

      const batch = useTier0 ? this.tier0 : this.tier1;
      const idx = useTier0 ? t0++ : t1++;

      const s = npc.outfit.heightScale;
      const h = npc.heading;
      const sinH = Math.sin(h);
      const cosH = Math.cos(h);
      const rx = cosH;
      const rz = -sinH;

      const phase = npc.animPhase;
      const isMoving =
        npc.state === 'walk' ||
        npc.state === 'run' ||
        npc.state === 'jog' ||
        npc.state === 'follow' ||
        npc.state === 'flee' ||
        npc.state === 'pursue';
      const isFast = npc.state === 'run' || npc.state === 'flee' || npc.state === 'pursue';
      const isBike = npc.state === 'bike';
      const isKnocked = npc.state === 'knocked_down';
      const isStagger = npc.state === 'hit_stagger';
      const isCombat = npc.state === 'combat';
      const isDance = npc.state === 'dance';
      const isPose = npc.state === 'pose';
      const isSpectate = npc.state === 'spectate';
      const isSweep = npc.state === 'sweep';
      const isGuitar = npc.state === 'guitar';
      const isPhoto = npc.state === 'photo';

      const legSwing = isMoving
        ? Math.sin(phase) * (isFast ? 0.72 : 0.44)
        : isBike
          ? Math.sin(phase * 1.4) * 0.42
          : isDance
            ? Math.sin(elapsed * 7.5 + i) * 0.3
            : 0;

      let leftArmX = -legSwing * 0.78;
      let rightArmX = legSwing * 0.78;
      let leftArmZ = 0.08;
      let rightArmZ = -0.08;

      if (isBike) {
        leftArmX = -0.72;
        rightArmX = -0.72;
      } else if (isGuitar) {
        leftArmX = -0.85;
        rightArmX = -0.58 + Math.sin(elapsed * 8 + i) * 0.14;
      } else if (isSweep) {
        leftArmX = -0.7 + Math.sin(elapsed * 4.5 + i) * 0.22;
        rightArmX = -0.6 - Math.sin(elapsed * 4.5 + i) * 0.22;
      } else if (isPhoto || isSpectate) {
        rightArmX = -1.15;
        leftArmX = isSpectate ? -1.05 + Math.sin(elapsed * 9 + i) * 0.18 : -0.75;
      } else if (isPose) {
        rightArmX = -2.25;
        rightArmZ = -0.32;
        leftArmX = -0.25;
      } else if (isDance) {
        leftArmX = -1.6 + Math.sin(elapsed * 7.5 + i) * 0.55;
        rightArmX = -1.6 - Math.sin(elapsed * 7.5 + i) * 0.55;
        leftArmZ = 0.4;
        rightArmZ = -0.4;
      } else if (isCombat) {
        if (npc.blocking) {
          leftArmX = -1.25;
          rightArmX = -1.25;
        } else if (npc.attackWindup > 0) {
          rightArmX = -1.95;
          leftArmX = -0.82;
        } else {
          const punchCycle = Math.sin(elapsed * 6.5 + i);
          leftArmX = -1.05 + punchCycle * 0.32;
          rightArmX = -1.05 - punchCycle * 0.32;
        }
      } else if (isStagger) {
        leftArmX = -0.75;
        rightArmX = -0.75;
      }

      const bob = isMoving ? Math.abs(Math.cos(phase)) * (isFast ? 0.05 : 0.025) : isDance ? Math.abs(Math.sin(elapsed * 7.5 + i)) * 0.09 : 0;
      const baseY = npc.y + (isBike ? 0.2 : 0) + (isKnocked ? -0.78 : bob);
      const bodyPitch = isKnocked
        ? -Math.PI * 0.48
        : isStagger
          ? -0.24
          : isFast
            ? 0.14
            : isBike
              ? 0.22
              : 0.02;

      const writePart = (
        inst: THREE.InstancedMesh,
        slot: number,
        lx: number,
        ly: number,
        lz: number,
        rotX: number,
        rotY: number,
        rotZ: number,
        sx: number,
        sy: number,
        sz: number,
        colorHex: string
      ) => {
        const wx = npc.x + rx * lx + sinH * lz;
        const wz = npc.z + rz * lx + cosH * lz;
        const wy = baseY + ly * s;
        this.dummy.position.set(wx, wy, wz);
        this.dummy.rotation.set(rotX, h + rotY, rotZ, 'YXZ');
        this.dummy.scale.set(sx * s, sy * s, sz * s);
        this.dummy.updateMatrix();
        inst.setMatrixAt(slot, this.dummy.matrix);
        this.colorTmp.set(colorHex);
        if (npc.hitFlashTimer > 0) {
          this.colorTmp.lerp(this.hitFlashColor, 0.65);
        } else if (npc.attackWindup > 0) {
          this.colorTmp.lerp(this.windupFlashColor, 0.55);
        }
        inst.setColorAt(slot, this.colorTmp);
      };

      // Sculpted Torso (seamlessly overlaps upper hip/trousers at all walk/run pitch angles!)
      writePart(batch.torso, idx, 0, 1.09, 0, bodyPitch, 0, 0, 1.02, 1.04, 1.02, npc.outfit.top);

      // Head & Hair
      const headYaw = isKnocked ? 0 : npc.headLookYaw;
      writePart(
        batch.head,
        idx,
        0,
        isKnocked ? 1.1 : 1.54,
        isKnocked ? -0.45 : bodyPitch * 0.22,
        isKnocked ? -Math.PI * 0.45 : 0,
        headYaw,
        0,
        0.9,
        1.05,
        0.95,
        npc.outfit.skin
      );
      writePart(
        batch.hair,
        idx,
        0,
        isKnocked ? 1.12 : 1.565,
        isKnocked ? -0.46 : bodyPitch * 0.22 - 0.015,
        isKnocked ? -Math.PI * 0.45 : -0.18,
        headYaw,
        0,
        0.95,
        1.06,
        0.99,
        npc.outfit.hair
      );

      // 4 Articulated Limbs (proportioned sleeves & trousers cleanly tucked under jacket hem -> zero waist gap!)
      const lBase = useTier0 ? t0Limbs : t1Limbs;
      if (useTier0) t0Limbs += 4;
      else t1Limbs += 4;

      const armFwdL = -Math.sin(leftArmX) * 0.14;
      const armFwdR = -Math.sin(rightArmX) * 0.14;
      writePart(batch.limbs, lBase, -0.225 * s, 1.08, armFwdL, leftArmX, 0, leftArmZ, 0.82, 0.96, 0.82, npc.outfit.top);
      writePart(batch.limbs, lBase + 1, 0.225 * s, 1.08, armFwdR, rightArmX, 0, rightArmZ, 0.82, 0.96, 0.82, npc.outfit.top);

      writePart(
        batch.limbs,
        lBase + 2,
        -0.095 * s,
        isKnocked ? 0.94 : 0.47,
        isKnocked ? 0.55 : legSwing * 0.16,
        isKnocked ? -Math.PI * 0.48 : legSwing,
        0,
        0,
        1.16,
        1.34,
        1.16,
        npc.outfit.bottom
      );
      writePart(
        batch.limbs,
        lBase + 3,
        0.095 * s,
        isKnocked ? 0.94 : 0.47,
        isKnocked ? 0.55 : -legSwing * 0.16,
        isKnocked ? -Math.PI * 0.48 : -legSwing,
        0,
        0,
        1.16,
        1.34,
        1.16,
        npc.outfit.bottom
      );

      // Optional held prop
      if (npc.prop !== 'none' && npc.prop !== 'bike' && !isKnocked) {
        const pSlot = useTier0 ? t0Props++ : t1Props++;
        if (npc.prop === 'guitar') {
          writePart(batch.props, pSlot, 0.04, 1.05, 0.22, 0.2, 0.3, 0.55, 1.8, 2.2, 1.2, '#B46936');
        } else if (npc.prop === 'broom') {
          writePart(batch.props, pSlot, 0.25, 0.78, 0.28, 0.35, 0, 0.12, 0.3, 4.2, 0.6, '#C49A48');
        } else if (npc.prop === 'baton') {
          writePart(batch.props, pSlot, 0.26, 0.96, 0.22, 0.5, 0, 0, 0.22, 1.8, 0.35, '#1E293B');
        } else if (npc.prop === 'phone' || npc.prop === 'camera') {
          writePart(batch.props, pSlot, 0.18, 1.38, 0.32, 0.1, 0, 0, 0.55, 0.45, 0.5, '#1F2937');
        } else {
          writePart(batch.props, pSlot, 0.16, 1.04, 0.2, 0.2, 0, 0, 1.15, 0.95, 1.4, npc.outfit.accent);
        }
      }

      // Sleek tubular bicycle frame under cycling crowd NPCs!
      if (isBike) {
        const bSlot = useTier0 ? t0Bikes++ : t1Bikes++;
        writePart(batch.bikes, bSlot, 0, 0.42, 0.06, 0, 0, 0, 1, 1, 1, npc.outfit.accent);
      }

      // Soft AO foot contact shadow disc grounding every visible NPC onto pavement/grass
      if (shadowIdx < this.tier0Cap + this.tier1Cap) {
        this.dummy.position.set(npc.x, npc.y + 0.032, npc.z);
        this.dummy.rotation.set(0, h, 0);
        this.dummy.scale.set(isBike ? 1.15 : 0.95, 1, isBike ? 1.75 : 0.95);
        this.dummy.updateMatrix();
        this.footShadowInst.setMatrixAt(shadowIdx++, this.dummy.matrix);
      }
    }

    const finalize = (b: PartBatch, count: number, limbCount: number, propCount: number, bikeCount: number) => {
      b.head.count = count;
      b.hair.count = count;
      b.torso.count = count;
      b.limbs.count = limbCount;
      b.props.count = propCount;
      b.bikes.count = bikeCount;

      b.head.visible = count > 0;
      b.hair.visible = count > 0;
      b.torso.visible = count > 0;
      b.limbs.visible = limbCount > 0;
      b.props.visible = propCount > 0;
      b.bikes.visible = bikeCount > 0;

      if (count > 0) {
        b.head.instanceMatrix.needsUpdate = true;
        b.hair.instanceMatrix.needsUpdate = true;
        b.torso.instanceMatrix.needsUpdate = true;
        if (b.head.instanceColor) b.head.instanceColor.needsUpdate = true;
        if (b.hair.instanceColor) b.hair.instanceColor.needsUpdate = true;
        if (b.torso.instanceColor) b.torso.instanceColor.needsUpdate = true;
      }
      if (limbCount > 0) {
        b.limbs.instanceMatrix.needsUpdate = true;
        if (b.limbs.instanceColor) b.limbs.instanceColor.needsUpdate = true;
      }
      if (propCount > 0) {
        b.props.instanceMatrix.needsUpdate = true;
        if (b.props.instanceColor) b.props.instanceColor.needsUpdate = true;
      }
      if (bikeCount > 0) {
        b.bikes.instanceMatrix.needsUpdate = true;
        if (b.bikes.instanceColor) b.bikes.instanceColor.needsUpdate = true;
      }
    };

    finalize(this.tier0, t0, t0Limbs, t0Props, t0Bikes);
    finalize(this.tier1, t1, t1Limbs, t1Props, t1Bikes);

    this.footShadowInst.count = shadowIdx;
    this.footShadowInst.visible = shadowIdx > 0;
    if (shadowIdx > 0) {
      this.footShadowInst.instanceMatrix.needsUpdate = true;
    }

    return { tier0Count: t0 + detailed, totalVisible: t0 + t1 + detailed };
  }
}
