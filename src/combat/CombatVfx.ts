import * as THREE from 'three';

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  gravity: number;
  color: THREE.Color;
}

interface RingSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  flat: boolean;
  color: THREE.Color;
}

const MAX_PARTICLES = 180;
const MAX_RINGS = 28;

/**
 * Pooled Low-Draw-Call Combat & Sandbox VFX Engine (2 Draw Calls total!):
 * - InstancedMesh #1: Hit sparks, water splashes, dust puffs & basketball swish confetti
 * - InstancedMesh #2: Parry shockwave rings, guard-break rings & Yihai swim ripples
 */
export class CombatVfx {
  public readonly group = new THREE.Group();

  private particleMesh: THREE.InstancedMesh;
  private ringMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private rings: RingSlot[] = [];
  private particleCursor = 0;
  private ringCursor = 0;

  private dummy = new THREE.Object3D();
  private zeroScaleMat = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor() {
    this.group.name = 'CombatAndSandboxVfx';

    const pGeo = new THREE.OctahedronGeometry(0.11, 0);
    const pMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;

    const rGeo = new THREE.RingGeometry(0.45, 0.495, 28);
    const rMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.ringMesh = new THREE.InstancedMesh(rGeo, rMat, MAX_RINGS);
    this.ringMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ringMesh.frustumCulled = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.5,
        size: 1,
        gravity: 14,
        color: new THREE.Color('#FFF3B0'),
      });
      this.particleMesh.setMatrixAt(i, this.zeroScaleMat);
      this.particleMesh.setColorAt(i, this.particles[i].color);
    }

    for (let i = 0; i < MAX_RINGS; i++) {
      this.rings.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        age: 0,
        life: 0.6,
        startScale: 0.4,
        endScale: 3.0,
        flat: true,
        color: new THREE.Color('#FFFFFF'),
      });
      this.ringMesh.setMatrixAt(i, this.zeroScaleMat);
      this.ringMesh.setColorAt(i, this.rings[i].color);
    }

    this.particleMesh.visible = false;
    this.ringMesh.visible = false;
    this.group.add(this.particleMesh, this.ringMesh);
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    gravity: number,
    hex: string
  ): void {
    const slot = this.particles[this.particleCursor % MAX_PARTICLES];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.age = 0;
    slot.life = life;
    slot.size = size;
    slot.gravity = gravity;
    slot.color.set(hex);
  }

  public spawnRing(
    x: number,
    y: number,
    z: number,
    startScale: number,
    endScale: number,
    life: number,
    hex: string,
    flat = true
  ): void {
    const slot = this.rings[this.ringCursor % MAX_RINGS];
    this.ringCursor = (this.ringCursor + 1) % MAX_RINGS;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.age = 0;
    slot.life = life;
    slot.startScale = startScale;
    slot.endScale = endScale;
    slot.flat = flat;
    slot.color.set(hex);
  }

  public emitHitSparks(x: number, y: number, z: number, heavy = false, densityScale = 1): void {
    const count = Math.max(4, Math.round((heavy ? 18 : 10) * densityScale));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (heavy ? 5.2 : 3.4) * (0.5 + Math.random() * 0.8);
      this.spawnParticle(
        x,
        y,
        z,
        Math.cos(a) * spd,
        1.2 + Math.random() * (heavy ? 4.2 : 2.5),
        Math.sin(a) * spd,
        0.24 + Math.random() * 0.2,
        heavy ? 1.35 : 0.9,
        14,
        i % 2 === 0 ? '#FFE27A' : '#FF7E36'
      );
    }
    this.spawnRing(x, y, z, 0.3, heavy ? 2.4 : 1.35, 0.24, heavy ? '#FF9248' : '#FFE899', false);
  }

  public emitParryFlash(x: number, y: number, z: number): void {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      this.spawnParticle(
        x,
        y,
        z,
        Math.cos(a) * 5.6,
        1.5 + Math.random() * 2.5,
        Math.sin(a) * 5.6,
        0.32,
        1.25,
        8,
        '#67E8F9'
      );
    }
    this.spawnRing(x, y, z, 0.35, 3.1, 0.32, '#38BDF8', false);
  }

  public emitWaterSplash(x: number, y: number, z: number, big = false, densityScale = 1): void {
    const count = Math.max(6, Math.round((big ? 28 : 12) * densityScale));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (big ? 4.6 : 2.6) * (0.35 + Math.random() * 0.85);
      this.spawnParticle(
        x + (Math.random() - 0.5) * 0.4,
        y + 0.1,
        z + (Math.random() - 0.5) * 0.4,
        Math.cos(a) * spd,
        (big ? 4.8 : 2.8) * (0.6 + Math.random() * 0.7),
        Math.sin(a) * spd,
        big ? 0.65 : 0.42,
        big ? 1.35 : 0.9,
        13.5,
        i % 3 === 0 ? '#FFFFFF' : '#7DD3FC'
      );
    }
    this.spawnRing(x, y + 0.06, z, 0.55, big ? 5.6 : 2.6, big ? 1.15 : 0.65, '#BAE6FD', true);
  }

  public emitSwimRipple(x: number, waterY: number, z: number, sprint = false): void {
    this.spawnRing(
      x,
      waterY + 0.045,
      z,
      0.55,
      sprint ? 4.4 : 2.9,
      sprint ? 1.0 : 1.35,
      '#E0F2FE',
      true
    );
  }

  public emitDustPuff(x: number, y: number, z: number): void {
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawnParticle(
        x,
        y + 0.1,
        z,
        Math.cos(a) * 1.8,
        0.7 + Math.random() * 1.2,
        Math.sin(a) * 1.8,
        0.38,
        1.1,
        2.5,
        '#D6C6B0'
      );
    }
  }

  public emitCharge(p: THREE.Vector3) {
    this.spawnParticle(p.x,p.y,p.z,0,0.22,0,0.12,0.49,0,'#FFE4A1');
  }

  public emitTireSmoke(x:number,y:number,z:number) {
    this.spawnParticle(x,y+0.09,z,Math.random()-0.5,0.81,Math.random()-0.5,0.68,1.27,0.18,'#bdc0be');
  }

  public emitFistTrail(a: THREE.Vector3, b: THREE.Vector3, arc: boolean) {
    const count = arc ? 4 : 2;
    for (let i=1;i<=count;i++) {
      const t = i/count;
      this.spawnParticle(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,a.z+(b.z-a.z)*t,
        0,0.055,0,arc?0.14:0.085,arc?0.31:0.21,0,arc?'#FFDB95':'#CEE6FF');
    }
  }

  public emitSwishConfetti(x: number, y: number, z: number): void {
    const palette = ['#F59E0B', '#38BDF8', '#34D399', '#FB7185', '#FDE047'];
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 3.8;
      this.spawnParticle(
        x,
        y,
        z,
        Math.cos(a) * spd,
        2.5 + Math.random() * 3.5,
        Math.sin(a) * spd,
        0.9,
        1.15,
        5.5,
        palette[i % palette.length]
      );
    }
    this.spawnRing(x, y, z, 0.4, 3.2, 0.55, '#FBBF24', true);
  }

  public update(dt: number): void {
    let pDirty = false;
    let activeP = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      pDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.particleMesh.setMatrixAt(i, this.zeroScaleMat);
        continue;
      }
      activeP++;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const t = 1 - p.age / p.life;
      const s = p.size * t;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.age * 7, p.age * 5, 0);
      this.dummy.scale.set(s, s, s);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
      this.particleMesh.setColorAt(i, p.color);
    }
    this.particleMesh.visible = activeP > 0;
    if (pDirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }

    let rDirty = false;
    let activeR = 0;
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      rDirty = true;
      r.age += dt;
      if (r.age >= r.life) {
        r.active = false;
        this.ringMesh.setMatrixAt(i, this.zeroScaleMat);
        continue;
      }
      activeR++;
      const prog = r.age / r.life;
      const s = THREE.MathUtils.lerp(r.startScale, r.endScale, 1 - (1 - prog) * (1 - prog));
      this.dummy.position.set(r.x, r.y, r.z);
      this.dummy.rotation.set(r.flat ? -Math.PI / 2 : 0, r.flat ? 0 : r.age * 4, 0);
      this.dummy.scale.set(s, s, 1);
      this.dummy.updateMatrix();
      this.ringMesh.setMatrixAt(i, this.dummy.matrix);
      this.ringMesh.setColorAt(i, r.color);
    }
    this.ringMesh.visible = activeR > 0;
    if (rDirty) {
      this.ringMesh.instanceMatrix.needsUpdate = true;
      if (this.ringMesh.instanceColor) this.ringMesh.instanceColor.needsUpdate = true;
    }
  }
}
