import * as THREE from 'three';
import type { CollisionSystem } from '../controls/CollisionSystem';
import type { EventBus } from '../core/EventBus';
import type { SpatialEntity, SpatialHashGrid } from '../core/SpatialHashGrid';
import { mergeStaticGroupByMaterial } from '../utils/staticBatchMerge';

export interface CampusPet {
  id: string;
  name: string;
  species: 'cat' | 'dog';
  group: THREE.Group;
  tail: THREE.Mesh;
  x: number;
  z: number;
  heading: number;
  following: boolean;
  followTimer: number;
  phase: number;
}

/**
 * Procedural Campus Celebrity Pets (~4 total Draw Calls via shared materials):
 * 1. "红柳胖橘" (Orange Tabby Cat) lounging by the Ginkgo Grove / Red Willow Plaza
 * 2. 校狗 "大黄" (Friendly Yellow Campus Dog) strolling near Yihai Lakeside Lawn
 * Supports E-key petting, feeding dried fish & joyful tail-wagging follow strolls!
 */
export class CampusPetsManager {
  public readonly group = new THREE.Group();
  public readonly pets: CampusPet[] = [];

  private spatialGrid: SpatialHashGrid;
  private collision: CollisionSystem;
  private eventBus: EventBus;
  private handles: SpatialEntity<CampusPet>[] = [];

  constructor(spatialGrid: SpatialHashGrid, collision: CollisionSystem, eventBus: EventBus) {
    this.group.name = 'CampusPets';
    this.spatialGrid = spatialGrid;
    this.collision = collision;
    this.eventBus = eventBus;

    this.spawnPet('pet_ju', '红柳胖橘', 'cat', -18, -234, '#E88A38', '#FFF3DF');
    this.spawnPet('pet_dahuang', '校狗大黄', 'dog', -266, 206, '#D9A04A', '#F7E7C6');
  }

  private spawnPet(
    id: string,
    name: string,
    species: 'cat' | 'dog',
    x: number,
    z: number,
    coatHex: string,
    bellyHex: string
  ): void {
    const g = new THREE.Group();
    const s = species === 'cat' ? 0.85 : 1.22;

    const coatMat = new THREE.MeshStandardMaterial({ color: coatHex, roughness: 0.85 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: bellyHex, roughness: 0.88 });
    const noseMat = new THREE.MeshStandardMaterial({ color: '#1F1B18', roughness: 0.5 });

    // Body
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.16 * s, species === 'cat' ? 0.24 * s : 0.34 * s, 6, 10),
      coatMat
    );
    body.rotation.x = Math.PI / 2;
    body.position.y = 0.26 * s;
    body.castShadow = true;
    g.add(body);

    // Belly patch
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.13 * s, 8, 8), bellyMat);
    belly.position.set(0, 0.22 * s, 0.04 * s);
    g.add(belly);

    // Head + Ears + Snout
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13 * s, 10, 8), coatMat);
    head.position.set(0, 0.38 * s, 0.26 * s);
    head.castShadow = true;
    g.add(head);

    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.08 * s, 0.06 * s, 0.1 * s), bellyMat);
    snout.position.set(0, 0.35 * s, 0.37 * s);
    g.add(snout);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022 * s, 6, 6), noseMat);
    nose.position.set(0, 0.37 * s, 0.42 * s);
    g.add(nose);

    for (const side of [-1, 1] as const) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.045 * s, 0.1 * s, 5), coatMat);
      ear.position.set(side * 0.075 * s, 0.5 * s, 0.24 * s);
      g.add(ear);
    }

    // 4 short legs
    const legGeo = new THREE.CylinderGeometry(0.032 * s, 0.028 * s, 0.2 * s, 6);
    for (const lx of [-0.08 * s, 0.08 * s]) {
      for (const lz of [-0.14 * s, 0.14 * s]) {
        const leg = new THREE.Mesh(legGeo, bellyMat);
        leg.position.set(lx, 0.1 * s, lz);
        leg.castShadow = true;
        g.add(leg);
      }
    }

    // Wagging tail
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.022 * s, 0.03 * s, 0.28 * s, 6), coatMat);
    tail.position.set(0, 0.34 * s, -0.26 * s);
    tail.rotation.x = -0.7;
    tail.userData.noMerge = true;
    g.add(tail);

    // Merge static pet body parts by material (11 DC -> 3 DC + wagging tail!)
    mergeStaticGroupByMaterial(g);

    g.position.set(x, 0, z);
    this.group.add(g);

    const pet: CampusPet = {
      id,
      name,
      species,
      group: g,
      tail,
      x,
      z,
      heading: 0,
      following: false,
      followTimer: 0,
      phase: Math.random() * 6,
    };
    this.pets.push(pet);

    const handle: SpatialEntity<CampusPet> = {
      id,
      kind: 'pet',
      x,
      z,
      radius: 0.65,
      ref: pet,
    };
    this.handles.push(handle);
    this.spatialGrid.upsert(handle);
  }

  public interactPet(pet: CampusPet): void {
    pet.following = true;
    pet.followTimer = 45;
    this.eventBus.emit('subtitle', {
      speaker: pet.name,
      text:
        pet.species === 'cat'
          ? '喵呜～（红柳胖橘开心蹭了蹭你，吃掉小鱼干后摇着尾巴跟上你散步！）'
          : '汪汪！（大黄兴奋地摇起尾巴，决定陪你在宜海和银杏林逛一圈！）',
      speakerColor: '#FBBF24',
      duration: 3.6,
    });
  }

  public update(dt: number, playerPos: THREE.Vector3): void {
    for (let i = 0; i < this.pets.length; i++) {
      const pet = this.pets[i];
      const dSq = (playerPos.x - pet.x) ** 2 + (playerPos.z - pet.z) ** 2;
      pet.group.visible = pet.following || dSq < 55 * 55;
      if (!pet.group.visible) continue;

      pet.phase += dt * (pet.following ? 8 : 3);
      pet.tail.rotation.z = Math.sin(pet.phase * 2.2) * (pet.following ? 0.65 : 0.28);

      if (pet.following) {
        pet.followTimer -= dt;
        if (pet.followTimer <= 0) pet.following = false;

        const dx = playerPos.x - pet.x;
        const dz = playerPos.z - pet.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 2.4 && dist < 45) {
          const spd = Math.min(5.2, dist * 0.9);
          const nx = pet.x + (dx / dist) * spd * dt;
          const nz = pet.z + (dz / dist) * spd * dt;
          if (!this.collision.isBlocked(nx, nz, 0.45, 0, true)) {
            pet.x = nx;
            pet.z = nz;
          }
          pet.heading = Math.atan2(dx, dz);
          pet.group.position.set(pet.x, Math.abs(Math.sin(pet.phase)) * 0.08, pet.z);
          pet.group.rotation.y = pet.heading;
        }
      }

      const h = this.handles[i];
      h.x = pet.x;
      h.z = pet.z;
      this.spatialGrid.upsert(h);
    }
  }
}
