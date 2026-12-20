import * as THREE from 'three';
import type { CampusAudioEngine } from '../audio/CampusAudioEngine';
import type { CollisionSystem } from '../controls/CollisionSystem';
import type { EventBus } from '../core/EventBus';
import type { SpatialEntity, SpatialHashGrid } from '../core/SpatialHashGrid';

type PropKind = 'cone' | 'ball' | 'sign';

interface PhysicsProp {
  id: string;
  kind: PropKind;
  batchIndex: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vrz: number;
  radius: number;
  baseYOffset: number;
}

/**
 * Lightweight Kickable / Punchable / Vehicle-Rammable Physics Props (~4 Draw Calls total!):
 * - 18 Orange Traffic Cones (West Gate, Plaza, Roads, Track)
 * - 16 Campus Soccer Balls & Basketballs (Track Stadium, Basketball Courts, Lawns)
 * - 11 Movable Campus Notice Signs (West Gate, Wendingtang Plaza, Ginkgo Grove)
 * - Plus Lin Xi's glowing Lost Campus Card collectible prop in the Ginkgo Grove!
 */
export class PhysicsPropSystem {
  public readonly group = new THREE.Group();
  public lostCardCollected = false;
  public readonly lostCardPos = new THREE.Vector3(-4, 0.45, -242);

  private coneMesh: THREE.InstancedMesh;
  private ballMesh: THREE.InstancedMesh;
  private signMesh: THREE.InstancedMesh;
  private lostCardGroup: THREE.Group;

  private props: PhysicsProp[] = [];
  private handles: SpatialEntity<PhysicsProp>[] = [];
  private dummy = new THREE.Object3D();

  private spatialGrid: SpatialHashGrid;
  private collision: CollisionSystem;
  private audio: CampusAudioEngine;
  private eventBus: EventBus;

  constructor(
    spatialGrid: SpatialHashGrid,
    collision: CollisionSystem,
    audio: CampusAudioEngine,
    eventBus: EventBus
  ) {
    this.group.name = 'PhysicsProps';
    this.spatialGrid = spatialGrid;
    this.collision = collision;
    this.audio = audio;
    this.eventBus = eventBus;

    // 1. Traffic Cones batch (18 — lightweight physics props skip shadow pass for 60 FPS!)
    const coneGeo = new THREE.ConeGeometry(0.24, 0.72, 8);
    const coneMat = new THREE.MeshStandardMaterial({ color: '#F97316', roughness: 0.48 });
    this.coneMesh = new THREE.InstancedMesh(coneGeo, coneMat, 18);
    this.coneMesh.castShadow = false;
    this.coneMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // 2. Soccer & Basketballs batch (16)
    const ballGeo = new THREE.SphereGeometry(0.22, 10, 8);
    const ballMat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.55 });
    this.ballMesh = new THREE.InstancedMesh(ballGeo, ballMat, 16);
    this.ballMesh.castShadow = false;
    this.ballMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // 3. Movable Campus Notice Signs batch (11)
    const signGeo = new THREE.BoxGeometry(0.68, 1.05, 0.14);
    const signMat = new THREE.MeshStandardMaterial({ color: '#EAB308', roughness: 0.5 });
    this.signMesh = new THREE.InstancedMesh(signGeo, signMat, 11);
    this.signMesh.castShadow = false;
    this.signMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.group.add(this.coneMesh, this.ballMesh, this.signMesh);

    // 4. Lin Xi's glowing Lost Campus Card collectible (Quest Item!)
    this.lostCardGroup = new THREE.Group();
    const card = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.2, 0.03),
      new THREE.MeshStandardMaterial({
        color: '#38BDF8',
        emissive: '#38BDF8',
        emissiveIntensity: 1.5,
        roughness: 0.2,
      })
    );
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.44, 18),
      new THREE.MeshBasicMaterial({ color: '#FDE047', side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = -0.38;
    this.lostCardGroup.add(card, halo);
    this.lostCardGroup.position.copy(this.lostCardPos);
    this.group.add(this.lostCardGroup);

    this.populateProps();
    this.syncAllMatrices();
  }

  private populateProps(): void {
    const coneCoords: [number, number][] = [
      [-342, -196], [-338, -186], [-326, -192], [-312, -174],
      [-264, -158], [-256, -150], [-204, -138], [-196, -132],
      [-148, -118], [-142, -112], [-28, -238], [-16, -246],
      [12, -236], [28, -242], [-172, 318], [-160, 318],
      [-172, 330], [-160, 330],
    ];
    coneCoords.forEach(([x, z], idx) => {
      this.addProp(`cone_${idx}`, 'cone', idx, x, z, 0.34, 0.36);
    });

    const ballCoords: [number, number, string][] = [
      [-180, 342, '#F8FAFC'], [-185, 346, '#F8FAFC'], [-176, 336, '#EA580C'], [-188, 334, '#EA580C'],
      [-142, 332, '#EA580C'], [-140, 344, '#EA580C'], [-212, -140, '#F8FAFC'], [-224, -148, '#EA580C'],
      [-310, -184, '#F8FAFC'], [-5.5, -244, '#EA580C'], [6, -245, '#F8FAFC'], [-268, 212, '#F8FAFC'],
      [345, -185, '#EA580C'], [352, -192, '#EA580C'], [210, 12, '#F8FAFC'], [415, 38, '#EA580C'],
    ];
    ballCoords.forEach(([x, z, hex], idx) => {
      this.addProp(`ball_${idx}`, 'ball', idx, x, z, 0.28, 0.22);
      this.ballMesh.setColorAt(idx, new THREE.Color(hex));
    });
    if (this.ballMesh.instanceColor) this.ballMesh.instanceColor.needsUpdate = true;

    const signCoords: [number, number][] = [
      [-334, -182], [-286, -164], [-228, -144], [-162, -124],
      [-128, -104], [-22, -234], [16, -232], [-276, 206],
      [-192, 268], [24, 52], [398, 32],
    ];
    signCoords.forEach(([x, z], idx) => {
      this.addProp(`sign_${idx}`, 'sign', idx, x, z, 0.45, 0.52);
    });
  }

  private addProp(
    id: string,
    kind: PropKind,
    batchIndex: number,
    x: number,
    z: number,
    radius: number,
    baseYOffset: number
  ): void {
    const y = this.collision.getGroundElevation(x, z) + baseYOffset;
    const p: PhysicsProp = {
      id,
      kind,
      batchIndex,
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: Math.random() * Math.PI * 2,
      rz: 0,
      vrx: 0,
      vrz: 0,
      radius,
      baseYOffset,
    };
    this.props.push(p);
    const h: SpatialEntity<PhysicsProp> = { id, kind: 'prop', x, z, radius, ref: p };
    this.handles.push(h);
    this.spatialGrid.upsert(h);
  }

  public isNearLostCard(playerPos: THREE.Vector3): boolean {
    if (this.lostCardCollected) return false;
    return Math.hypot(playerPos.x - this.lostCardPos.x, playerPos.z - this.lostCardPos.z) < 3.4;
  }

  public collectLostCard(): boolean {
    if (this.lostCardCollected) return false;
    this.lostCardCollected = true;
    this.lostCardGroup.visible = false;
    this.audio.playSwishCheer();
    this.eventBus.emit('quest', {
      questId: 'linxi_card',
      status: 'completed',
      title: '找到林夕学姐的校园卡！',
      detail: '已在银杏林长椅旁拾取，林夕学姐非常感谢你的热心帮忙！',
    });
    this.eventBus.emit('subtitle', {
      speaker: '科研学姐林夕（来电）',
      text: '太谢谢你啦！竟然在银杏林帮我找回了校园卡，下次来问鼎堂我请你喝奶茶！',
      speakerColor: '#A78BFA',
      duration: 4.2,
    });
    return true;
  }

  public applyImpulseAt(
    originX: number,
    originZ: number,
    radius: number,
    impulseX: number,
    impulseY: number,
    impulseZ: number,
    fromVehicle = false
  ): void {
    const near = this.spatialGrid.queryRadius(originX, originZ, radius, 'prop');
    for (const se of near) {
      const p = se.ref as PhysicsProp;
      const dx = p.x - originX;
      const dz = p.z - originZ;
      const d = Math.hypot(dx, dz) || 0.1;
      const boost = p.kind === 'ball' ? 1.4 : 1.0;
      p.vx += (impulseX + (dx / d) * 4.5) * boost;
      p.vy += impulseY * boost;
      p.vz += (impulseZ + (dz / d) * 4.5) * boost;
      p.vrx = (Math.random() - 0.5) * 14;
      p.vrz = (Math.random() - 0.5) * 14;
      if (p.kind === 'ball') this.audio.playBasketballBounce();
      else this.audio.playHitImpact(false);

      if (fromVehicle && p.kind === 'cone') {
        this.eventBus.emit('crime', {
          type: 'vehicle_crash',
          x: p.x,
          z: p.z,
          severity: 0.7,
        });
      }
    }
  }

  private syncAllMatrices(): void {
    for (const p of this.props) {
      this.writePropMatrix(p);
    }
    this.coneMesh.instanceMatrix.needsUpdate = true;
    this.ballMesh.instanceMatrix.needsUpdate = true;
    this.signMesh.instanceMatrix.needsUpdate = true;
  }

  private writePropMatrix(p: PhysicsProp): void {
    this.dummy.position.set(p.x, p.y, p.z);
    this.dummy.rotation.set(p.rx, p.ry, p.rz);
    this.dummy.scale.set(1, 1, 1);
    this.dummy.updateMatrix();
    if (p.kind === 'cone') this.coneMesh.setMatrixAt(p.batchIndex, this.dummy.matrix);
    else if (p.kind === 'ball') this.ballMesh.setMatrixAt(p.batchIndex, this.dummy.matrix);
    else this.signMesh.setMatrixAt(p.batchIndex, this.dummy.matrix);
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerVelX: number,
    playerVelZ: number,
    inVehicle: boolean
  ): void {
    // Float & spin Lin Xi's glowing Lost Campus Card
    if (!this.lostCardCollected) {
      this.lostCardGroup.position.y = 0.45 + Math.sin(elapsed * 3.2) * 0.12;
      this.lostCardGroup.children[0].rotation.y = elapsed * 2.2;
    }

    // Player / Vehicle kick & ram check via O(1) SpatialHashGrid
    const pSpd = Math.hypot(playerVelX, playerVelZ);
    if (pSpd > 1.8) {
      const hitR = inVehicle ? 2.1 : 1.05;
      const near = this.spatialGrid.queryRadius(playerPos.x, playerPos.z, hitR, 'prop');
      for (const se of near) {
        const p = se.ref as PhysicsProp;
        if (Math.hypot(p.vx, p.vz) < 2.5) {
          this.applyImpulseAt(
            playerPos.x,
            playerPos.z,
            hitR + 0.3,
            playerVelX * (inVehicle ? 1.35 : 0.9),
            inVehicle ? 4.8 : 3.2,
            playerVelZ * (inVehicle ? 1.35 : 0.9),
            inVehicle
          );
          break;
        }
      }
    }

    let coneDirty = false;
    let ballDirty = false;
    let signDirty = false;

    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      const moving = Math.abs(p.vx) > 0.04 || Math.abs(p.vz) > 0.04 || Math.abs(p.vy) > 0.04 || p.y > p.baseYOffset + 0.02;
      if (!moving) continue;

      p.vy -= 18 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rx += p.vrx * dt;
      p.rz += p.vrz * dt;

      const groundY = this.collision.getGroundElevation(p.x, p.z) + p.baseYOffset;
      if (p.y <= groundY) {
        p.y = groundY;
        if (Math.abs(p.vy) > 1.4) {
          p.vy = -p.vy * (p.kind === 'ball' ? 0.65 : 0.32);
        } else {
          p.vy = 0;
        }
        const damp = Math.exp(-(p.kind === 'ball' ? 1.8 : 4.2) * dt);
        p.vx *= damp;
        p.vz *= damp;
        p.vrx *= damp;
        p.vrz *= damp;
      }

      this.writePropMatrix(p);
      this.handles[i].x = p.x;
      this.handles[i].z = p.z;
      this.spatialGrid.upsert(this.handles[i]);

      if (p.kind === 'cone') coneDirty = true;
      else if (p.kind === 'ball') ballDirty = true;
      else signDirty = true;
    }

    if (coneDirty) this.coneMesh.instanceMatrix.needsUpdate = true;
    if (ballDirty) this.ballMesh.instanceMatrix.needsUpdate = true;
    if (signDirty) this.signMesh.instanceMatrix.needsUpdate = true;
  }
}
