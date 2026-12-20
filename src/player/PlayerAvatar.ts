import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createHumanoid, PLAYER_OUTFIT, type Humanoid } from '../character/Humanoid';
import type { FaceLibrary } from '../character/FaceLibrary';
import { HumanoidAnimator } from '../animation/HumanoidAnimator';
import { GlbRetargeter } from '../animation/GlbRetargeter';
import type { EquippedToolId } from '../core/PlayerStateMachine';

declare const __CAMPUS_GLB__: boolean;

export type AvatarLocomotionState = 'idle' | 'walk' | 'run' | 'jump';

export type AvatarActionOverlay =
  | 'none'
  | 'combat'
  | 'phone'
  | 'board_vehicle'
  | 'report'
  | 'pull'
  | 'stumble'
  | 'aim'
  | 'guard'
  | 'dodge'
  | 'vault'
  | 'climb'
  | 'swim'
  | 'swim_sprint'
  | 'sit'
  | 'bike'
  | 'scooter'
  | 'board'
  | 'car'
  | 'shuttle'
  | 'emote_provoke'
  | 'emote_wave'
  | 'emote_sit'
  | 'emote_pushup'
  | 'emote_dance'
  | 'emote_cheer';

/** Built-in skinned student and optional user GLB share one controller. */
export class PlayerAvatar {
  public readonly group = new THREE.Group();
  public state: AvatarLocomotionState = 'idle';
  public overlay: AvatarActionOverlay = 'none';
  public isGlbLoaded = false;

  private posePivot = new THREE.Group();
  private glbRoot: THREE.Group | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Partial<Record<AvatarLocomotionState, THREE.AnimationAction>> = {};
  private activeAction: THREE.AnimationAction | null = null;

  public readonly fallbackRig: Humanoid;
  public readonly animator: HumanoidAnimator;
  private retargeter?: GlbRetargeter;
  private phone = new THREE.Mesh(new THREE.BoxGeometry(0.078,0.013,0.153),
    new THREE.MeshStandardMaterial({color: '#273948', emissive: '#254056'}));
  private previousYaw = 0;
  private disposed = false;
  private readonly forceGlb = new URLSearchParams(location.search).get('avatar') === 'glb';
  private contactShadow: THREE.Mesh;
  private heldPropGroup = new THREE.Group();
  private heldProps: Partial<Record<EquippedToolId, THREE.Object3D>> = {};

  private targetQuat = new THREE.Quaternion();
  private upAxis = new THREE.Vector3(0, 1, 0);

  constructor(private faces: FaceLibrary, modelUrl = __CAMPUS_GLB__ ? './models/player.glb' : '') {
    this.group.name = 'PlayerAvatarRoot';

    this.contactShadow = this.createContactShadow();
    this.group.add(this.contactShadow);

    this.posePivot.name = 'AvatarPosePivot';
    this.group.add(this.posePivot);

    this.fallbackRig = createHumanoid(faces.bind('player', PLAYER_OUTFIT.skin), PLAYER_OUTFIT, 'part', 'cotton');
    this.animator = new HumanoidAnimator(this.fallbackRig);
    this.phone.position.set(0.025,-0.062,0.013);
    this.phone.rotation.x = -0.4;
    this.fallbackRig.right.hand.add(this.phone);
    this.posePivot.add(this.fallbackRig.root);

    this.buildHeldProps();
    this.posePivot.add(this.heldPropGroup);

    if (modelUrl) this.loadGlbAvatar(modelUrl);
  }

  private buildHeldProps(): void {
    this.heldPropGroup.position.set(0.32, 1.05, 0.28);

    // Snowball / Water Balloon
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 8),
      new THREE.MeshStandardMaterial({ color: '#BAE6FD', roughness: 0.25 })
    );
    ball.visible = false;
    this.heldPropGroup.add(ball);
    this.heldProps.throwable = ball;

    // Campus Water Blaster
    const blaster = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.14, 0.42),
      new THREE.MeshStandardMaterial({ color: '#0284C7', roughness: 0.3, metalness: 0.2 })
    );
    const tank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.22, 8),
      new THREE.MeshStandardMaterial({ color: '#38BDF8', roughness: 0.2, transparent: true, opacity: 0.85 })
    );
    tank.rotation.x = Math.PI / 2;
    tank.position.set(0, 0.09, -0.02);
    const nozzle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.028, 0.14, 8),
      new THREE.MeshStandardMaterial({ color: '#F59E0B', roughness: 0.35 })
    );
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(0, 0, 0.24);
    blaster.add(body, tank, nozzle);
    blaster.visible = false;
    this.heldPropGroup.add(blaster);
    this.heldProps.blaster = blaster;

    // Physics Basketball
    const bball = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 12, 10),
      new THREE.MeshStandardMaterial({ color: '#EA580C', roughness: 0.65 })
    );
    bball.visible = false;
    this.heldPropGroup.add(bball);
    this.heldProps.basketball = bball;

    // Snapmatic Camera
    const cam = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.12, 0.12),
      new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.4, metalness: 0.4 })
    );
    cam.visible = false;
    this.heldPropGroup.add(cam);
    this.heldProps.camera = cam;
  }

  public setEquippedTool(tool: EquippedToolId): void {
    for (const [k, obj] of Object.entries(this.heldProps)) {
      if (obj) obj.visible = k === tool;
    }
  }

  public setActionOverlay(next: AvatarActionOverlay): void {
    this.overlay = next;
  }

  private createContactShadow(): THREE.Mesh {
    const s = 128;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(8, 10, 16, 0.58)');
    g.addColorStop(0.55, 'rgba(8, 10, 16, 0.24)');
    g.addColorStop(1, 'rgba(8, 10, 16, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);

    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.025;
    return mesh;
  }

  private releaseModel(model: THREE.Object3D) {
    model.traverse(obj => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.geometry.dispose();
      if (obj instanceof THREE.SkinnedMesh) obj.skeleton.dispose();
      for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        for (const tex of Object.values(mat)) if (tex instanceof THREE.Texture) tex.dispose();
        mat.dispose();
      }
    });
  }

  public dispose() {
    this.disposed = true;
    this.mixer?.stopAllAction();
    if (this.glbRoot) this.releaseModel(this.glbRoot);
    this.fallbackRig.skeleton.dispose();
    this.releaseModel(this.heldPropGroup);
    this.releaseModel(this.contactShadow);
    this.releaseModel(this.phone);
  }

  private loadGlbAvatar(url: string): void {
    const loader = new GLTFLoader();
    loader.load(
      url,
      (gltf) => {
        const model = gltf.scene;
        const wrapper = new THREE.Group();
        wrapper.name = 'GlbPlayerAvatar';
        wrapper.add(model);

        let isThreeSoldier = false;
        model.traverse((obj) => {
          if (obj.name.toLowerCase().includes('vanguard')) {
            isThreeSoldier = true;
          }
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.frustumCulled = false;

            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                const sm = m as THREE.MeshStandardMaterial;
                sm.envMapIntensity = 0.95;
                sm.needsUpdate = true;
              }
            }
          }
        });

        if (this.disposed || (isThreeSoldier && !this.forceGlb)) {
          this.releaseModel(model);
          return;
        }
        if (isThreeSoldier) {
          model.rotation.y = Math.PI;
        }

        wrapper.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(wrapper);
        const size = new THREE.Vector3();
        box.getSize(size);
        if (size.y > 0.1) {
          const scale = 1.74 / size.y;
          model.scale.multiplyScalar(scale);
          wrapper.updateMatrixWorld(true);
          const scaledBox = new THREE.Box3().setFromObject(wrapper);
          model.position.y -= scaledBox.min.y;
        }

        this.retargeter = new GlbRetargeter(wrapper,this.fallbackRig);
        if (gltf.animations && gltf.animations.length > 0) {
          this.mixer = new THREE.AnimationMixer(model);
          const findClip = (patterns: string[]) =>
            gltf.animations.find((clip) =>
              patterns.some((p) => clip.name.toLowerCase().includes(p))
            );

          const idleClip = findClip(['idle', 'stand', 'breath']) || gltf.animations[0];
          const walkClip = findClip(['walk']) || idleClip;
          const runClip = findClip(['run', 'sprint', 'jog']) || walkClip;
          const jumpClip = findClip(['jump', 'air', 'fall']);

          if (idleClip) this.actions.idle = this.mixer.clipAction(idleClip);
          if (walkClip) this.actions.walk = this.mixer.clipAction(walkClip);
          if (runClip) this.actions.run = this.mixer.clipAction(runClip);
          if (jumpClip) {
            this.actions.jump = this.mixer.clipAction(jumpClip);
          } else if (runClip) {
            this.actions.jump = this.mixer.clipAction(runClip);
          }

          const startAction = this.actions[this.state] || this.actions.idle;
          if (startAction) {
            startAction.reset().play();
            this.activeAction = startAction;
          }
          this.mixer.update(0.016);
        }

        this.glbRoot = wrapper;
        this.posePivot.add(wrapper);
        this.fallbackRig.root.visible = false;
        this.isGlbLoaded = true;
      },
      undefined,
      () => {
        this.isGlbLoaded = false;
        this.fallbackRig.root.visible = true;
      }
    );
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public setImmediateFacing(dirX: number, dirZ: number): void {
    if (Math.hypot(dirX, dirZ) < 1e-4) return;
    const yaw = Math.atan2(dirX, dirZ);
    this.targetQuat.setFromAxisAngle(this.upAxis, yaw);
    this.group.quaternion.copy(this.targetQuat);
  }

  public setTargetFacing(dirX: number, dirZ: number): void {
    if (Math.hypot(dirX, dirZ) < 1e-4) return;
    const yaw = Math.atan2(dirX, dirZ);
    this.targetQuat.setFromAxisAngle(this.upAxis, yaw);
  }

  public setState(nextState: AvatarLocomotionState): void {
    if (this.state === nextState) return;
    this.state = nextState;

    if (this.mixer && this.actions[nextState]) {
      const nextAction = this.actions[nextState]!;
      const prevAction = this.activeAction;

      if (nextState === 'jump') nextAction.timeScale = 0.45;
      else if (nextState === 'run') nextAction.timeScale = 1.25;
      else if (nextState === 'walk') nextAction.timeScale = 1.05;
      else nextAction.timeScale = 1.0;

      if (prevAction && prevAction !== nextAction) {
        nextAction.enabled = true;
        nextAction.reset();
        prevAction.crossFadeTo(nextAction, 0.2, true);
        nextAction.play();
      } else {
        nextAction.reset().play();
      }
      this.activeAction = nextAction;
    }
  }

  public update(dt: number, groundHeight: number): void {
    const clampedDt = Math.min(dt, 0.05);
    const turnAlpha = 1 - Math.exp(-15 * clampedDt);
    this.group.quaternion.slerp(this.targetQuat, turnAlpha);
    const yaw = 2 * Math.atan2(this.group.quaternion.y, this.group.quaternion.w);
    const delta = yaw - this.previousYaw;
    this.animator.turn = Math.atan2(Math.sin(delta),Math.cos(delta))/Math.max(0.001,clampedDt);
    this.previousYaw = yaw;
    this.animator.action = this.overlay;
    this.animator.state = this.state;
    this.animator.update(clampedDt);

    const swim = this.overlay === 'swim' || this.overlay === 'swim_sprint';
    const riding = !!this.animator.ride || !!this.animator.boarding;
    this.contactShadow.visible = !swim && !riding;
    if (this.contactShadow.visible) {
      const height = Math.max(0, this.group.position.y - groundHeight);
      this.contactShadow.position.y = 0.025-height;
      const scale = Math.max(0.45,1-height*0.22);
      this.contactShadow.scale.set(scale,scale,1);
    }
    const student = !this.glbRoot || this.faces.hasPhoto('player');
    this.fallbackRig.root.visible = student;
    this.heldPropGroup.visible = !swim && !riding && this.overlay !== 'phone' && this.overlay !== 'combat';
    this.phone.visible = this.overlay === 'phone';
    if (this.glbRoot) {
      this.glbRoot.visible = !student;
      if (!student) {
        this.mixer?.update(clampedDt);
        const upper = this.overlay === 'phone' || this.overlay === 'aim' || this.overlay === 'emote_wave';
        const full = !this.mixer || (!upper && this.overlay !== 'none') || this.animator.reaction !== 'none';
        const plantFeet = this.state !== 'jump' && this.animator.reaction === 'none' &&
          (this.overlay === 'guard' || this.overlay === 'combat');
        this.retargeter?.update(clampedDt, upper, full, plantFeet);
      }
    }
  }
}
