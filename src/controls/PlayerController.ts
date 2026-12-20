import * as THREE from 'three';
import type { CombatSystem } from '../combat/CombatSystem';
import type { ProjectileSystem } from '../combat/ProjectileSystem';
import type { PlayerStateMachine } from '../core/PlayerStateMachine';
import type { SpatialEntity, SpatialHashGrid } from '../core/SpatialHashGrid';
import { CAMPUS_BOUNDS, PLAYER_SPAWN, type Vec3 } from '../data/campusData';
import type { NpcEntity } from '../npc/NpcTypes';
import type { PlayerAvatar, AvatarActionOverlay } from '../player/PlayerAvatar';
import type { SandboxActions } from '../player/SandboxActions';
import type { SwimmingSystem } from '../player/SwimmingSystem';
import type { VehicleManager } from '../sandbox/VehicleManager';
import type { CampusBvhRaycaster } from './BvhRaycaster';
import type { CollisionSystem } from './CollisionSystem';

export type CameraViewMode = 'third_person' | 'first_person' | 'drone';

export interface PlayerControllerCallbacks {
  onPointerLockChange: (locked: boolean) => void;
  onModeChange: (mode: CameraViewMode) => void;
  onInteractPress: () => void;
  onToggleTeleport: () => void;
  onTogglePhone: () => void;
  onToggleEmoteWheel: () => void;
  onWeaponWheelChange: (open: boolean) => void;
  onFocusOptionKey: (digit: 1 | 2 | 3 | 4) => void;
  onQuickPhoto: () => void;
  onVehicleToggle: () => void;
  onHornPress: () => void;
  onRightMouseChange: (held: boolean) => void;
}

export interface ControllerSystems {
  fsm: PlayerStateMachine;
  combat: CombatSystem;
  projectiles: ProjectileSystem;
  sandbox: SandboxActions;
  swimming: SwimmingSystem;
  vehicles: VehicleManager;
  bvhRaycaster?: CampusBvhRaycaster;
  spatialGrid?: SpatialHashGrid;
}

/**
 * Unified character, vehicle, swimming, parkour, combat & camera controller:
 * - Strict zero-conflict keymap (ArrowUp / B = Phone; WASD = Move/Drive/Swim; Tab hold = 0.25x Wheel)
 * - Fast analytic Spring Arm anti-wall clipping (<0.02ms), dynamic driving speed FOV & combat camera shake
 * - Mutually exclusive FSM guarantees zero stuck/deadlock states across walking, fighting, vehicles & Yihai swimming!
 */
export class PlayerController {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly avatar: PlayerAvatar;
  public viewMode: CameraViewMode = 'third_person';
  public isPointerLocked = false;
  public controlsEnabled = false;

  public readonly playerPosition = new THREE.Vector3();
  public currentSpeed = 0;
  public currentVelX = 0;
  public currentVelZ = 0;
  public playerHeading = 1.2;

  private domElement: HTMLElement;
  private collision: CollisionSystem;
  private systems: ControllerSystems;
  private callbacks: PlayerControllerCallbacks;

  private orbitYaw = 0;
  private orbitPitch = -0.14;
  private targetOrbitDistance = 5.0;
  private currentOrbitDistance = 5.0;
  private shoulderOffsetRight = 0.44;
  private shoulderHeight = 1.54;
  private currentFov = 56;
  private lookOverride = 0;

  private velocityY = 0;
  private isGrounded = true;
  private peakAirY = 0;
  private firstPersonEyeHeight = 1.66;
  private playerRadius = 0.72;

  private keys = new Set<string>();
  private nearNpcs: SpatialEntity[] = [];
  private readonly moveResult = {x:0,z:0};
  private isMouseDragging = false;
  private isLeftMouseDown = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  private forwardVec = new THREE.Vector3();
  private rightVec = new THREE.Vector3();
  private moveVec = new THREE.Vector3();
  private anchorVec = new THREE.Vector3();
  private desiredCamPos = new THREE.Vector3();
  private rayDir = new THREE.Vector3();
  private lookTarget = new THREE.Vector3();
  private aimOrigin = new THREE.Vector3();
  private aimDir = new THREE.Vector3();

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    collision: CollisionSystem,
    avatar: PlayerAvatar,
    systems: ControllerSystems,
    callbacks: PlayerControllerCallbacks
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.collision = collision;
    this.avatar = avatar;
    this.systems = systems;
    this.callbacks = callbacks;

    this.camera.rotation.order = 'YXZ';
    this.spawnAt(PLAYER_SPAWN.position, PLAYER_SPAWN.lookAt, 'third_person');
    this.bindEvents();
    this.systems.fsm.onStateChange(next => {
      if (next !== 'WALK' && next !== 'COMBAT') this.systems.combat.animate(this.avatar.animator,0);
    });
  }

  public get isDroneMode(): boolean {
    return this.viewMode === 'drone';
  }

  public isSprintingInput(): boolean {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  private bindEvents(): void {
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('mousemove', this.handleMouseMove);
    this.domElement.addEventListener('mousedown', this.handleMouseDown);
    this.domElement.addEventListener('contextmenu', this.handleContextMenu);
    this.domElement.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('mouseup', this.handleMouseUp);
  }

  public dispose(): void {
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('mousemove', this.handleMouseMove);
    this.domElement.removeEventListener('mousedown', this.handleMouseDown);
    this.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    this.domElement.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('mouseup', this.handleMouseUp);
  }

  public requestPointerLock(): void {
    const { fsm } = this.systems;
    if (fsm.isPhoneOpen || fsm.isWeaponWheelOpen || fsm.isEmoteWheelOpen) return;
    try {
      if (document.pointerLockElement !== this.domElement && this.domElement.requestPointerLock) {
        const result = this.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
        if (result && typeof result.catch === 'function') {
          result.catch(() => {});
        }
      }
    } catch {
      // Ignore
    }
  }

  public exitPointerLock(): void {
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // Ignore
    }
  }

  public cycleViewMode(): void {
    if (this.systems.vehicles.activeVehicle) {
      this.setViewMode(this.viewMode==='third_person'?'first_person':'third_person');
      return;
    }
    const order: CameraViewMode[] = ['third_person', 'first_person', 'drone'];
    const idx = order.indexOf(this.viewMode);
    this.setViewMode(order[(idx + 1) % order.length]);
  }

  public setViewMode(mode: CameraViewMode): void {
    if (this.viewMode === mode) return;
    if ((this.systems.fsm.state==='HIJACKING' && mode!=='third_person') ||
        (this.systems.vehicles.activeVehicle && mode==='drone')) return;
    this.viewMode = mode;
    this.velocityY = 0;

    if (mode === 'third_person') {
      this.avatar.setVisible(true);
      this.syncThirdPersonCamera(true);
    } else if (mode === 'first_person') {
      this.avatar.setVisible(false);
      this.camera.position.set(
        this.playerPosition.x,
        this.playerPosition.y + this.firstPersonEyeHeight,
        this.playerPosition.z
      );
      this.camera.rotation.set(this.orbitPitch, this.orbitYaw, 0, 'YXZ');
    } else {
      this.avatar.setVisible(true);
      if (this.camera.position.y < 14) {
        this.camera.position.set(
          this.playerPosition.x,
          Math.max(26, this.playerPosition.y + 24),
          this.playerPosition.z
        );
      }
      this.camera.rotation.set(this.orbitPitch, this.orbitYaw, 0, 'YXZ');
    }
    this.callbacks.onModeChange(mode);
  }

  private resetActionState() {
    if (this.systems.fsm.state==='HIJACKING') this.systems.vehicles.hijack.cancel(this.playerPosition);
    if (this.systems.vehicles.activeVehicle) {
      this.systems.vehicles.exitVehicle(this.playerPosition);
    }
    this.clearKeys();
    this.systems.combat.reset();
    this.systems.sandbox.cancelEmoteOrSit();
    this.systems.sandbox.activeParkour=null;
    this.systems.sandbox.rollTimer=0;
    this.avatar.animator.ride=this.avatar.animator.boarding=null;
    this.avatar.animator.setVelocity(0,0,0,0);
    this.currentSpeed=this.currentVelX=this.currentVelZ=0;
    this.lookOverride=0;
    this.systems.fsm.resetMovement();
  }

  public spawnAt(
    pos: Vec3,
    lookAt: Vec3,
    mode: CameraViewMode = this.viewMode,
    orbitDist = 5.0,
    preserveY = false
  ): void {
    this.resetActionState();
    const groundY = preserveY ? pos[1] : this.collision.getGroundElevation(pos[0], pos[2], pos[1]);
    this.playerPosition.set(pos[0], groundY, pos[2]);
    this.avatar.group.position.copy(this.playerPosition);

    const dx = lookAt[0] - pos[0];
    const dy = lookAt[1] - (groundY + this.shoulderHeight);
    const dz = lookAt[2] - pos[2];
    const hDist = Math.hypot(dx, dz) || 1;

    this.playerHeading = Math.atan2(dx, dz);
    this.avatar.setImmediateFacing(dx, dz);
    this.avatar.setState('idle');
    this.avatar.setActionOverlay('none');

    this.orbitYaw = Math.atan2(-dx, -dz);
    this.orbitPitch = THREE.MathUtils.clamp(Math.atan2(dy, hDist), -0.55, 0.45);
    this.targetOrbitDistance = orbitDist;
    this.currentOrbitDistance = orbitDist;
    this.velocityY = 0;
    this.isGrounded = true;
    this.peakAirY = groundY;

    const prevMode = this.viewMode;
    this.viewMode = mode;
    if (mode === 'third_person') {
      this.avatar.setVisible(true);
      this.syncThirdPersonCamera(true);
    } else if (mode === 'first_person') {
      this.avatar.setVisible(false);
      this.camera.position.set(pos[0], groundY + this.firstPersonEyeHeight, pos[2]);
      this.camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    } else {
      this.avatar.setVisible(true);
      this.camera.position.set(pos[0], pos[1], pos[2]);
      this.camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    }

    if (prevMode !== mode) {
      this.callbacks.onModeChange(mode);
    }
  }

  public setCameraPose(pos: Vec3, lookAt: Vec3, mode: CameraViewMode = 'drone'): void {
    this.resetActionState();
    this.avatar.group.position.copy(this.playerPosition);
    this.avatar.setActionOverlay('none');
    this.viewMode = mode;
    this.avatar.setVisible(mode !== 'first_person');
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    const euler = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.orbitYaw = euler.y;
    this.orbitPitch = THREE.MathUtils.clamp(euler.x, -Math.PI * 0.48, Math.PI * 0.48);
    this.camera.rotation.set(this.orbitPitch, this.orbitYaw, 0, 'YXZ');
    this.velocityY = 0;
    this.callbacks.onModeChange(mode);
  }

  public syncThirdPersonImmediate(): void {
    this.syncThirdPersonCamera(true, 0.016);
  }

  public getHeadingRadians(): number {
    return -this.orbitYaw;
  }

  public getFocusPosition(): THREE.Vector3 {
    return this.viewMode === 'drone' ? this.camera.position : this.playerPosition;
  }

  public getCameraAimDir(out = new THREE.Vector3()): THREE.Vector3 {
    return this.camera.getWorldDirection(out).normalize();
  }

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handlePointerLockChange = (): void => {
    this.isPointerLocked = document.pointerLockElement === this.domElement;
    this.callbacks.onPointerLockChange(this.isPointerLocked);
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.controlsEnabled) return;
    const { fsm, combat, projectiles } = this.systems;
    if (fsm.isPhoneOpen || fsm.isWeaponWheelOpen || fsm.isEmoteWheelOpen || fsm.state==='HIJACKING') return;

    // Right mouse button: Contextual GTA Focus Menu OR Combat Lock-On / Over-the-Shoulder Aim!
    if (e.button === 2) {
      fsm.isRightMouseHeld = true;
      this.callbacks.onRightMouseChange(true);
      if (fsm.state !== 'DRIVING' && fsm.state !== 'SWIM') {
        if (fsm.equippedTool !== 'fists' || fsm.state === 'COMBAT') {
          combat.acquireNearestLockTarget(this.playerPosition);
        }
      }
      return;
    }

    if (e.button !== 0) return;

    // Left mouse click: Combat / Throw / Shoot / Photo when active; also requests pointer lock cleanly
    if (!this.isPointerLocked && !fsm.isPhoneOpen) {
      this.isMouseDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.requestPointerLock();
    }

    if (this.viewMode === 'drone' || fsm.state === 'DRIVING' || fsm.state === 'SWIM' || fsm.isPhoneOpen) {
      return;
    }

    if (fsm.equippedTool === 'fists') {
      this.isLeftMouseDown = true;
      combat.startLeftHold();
    } else if (fsm.equippedTool === 'camera') {
      this.callbacks.onQuickPhoto();
    } else {
      // Fire snowball / water blaster / basketball toward camera aim!
      this.aimOrigin.set(
        this.playerPosition.x,
        this.playerPosition.y + 1.48,
        this.playerPosition.z
      );
      this.getCameraAimDir(this.aimDir);
      this.avatar.setTargetFacing(this.aimDir.x, this.aimDir.z);
      this.playerHeading = Math.atan2(this.aimDir.x, this.aimDir.z);
      projectiles.fireTool(fsm.equippedTool, this.aimOrigin, this.aimDir);
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    const { fsm, combat } = this.systems;
    if (e.button === 2) {
      fsm.isRightMouseHeld = false;
      this.callbacks.onRightMouseChange(false);
    }
    if (e.button === 0) {
      this.isMouseDragging = false;
      if (this.isLeftMouseDown) {
        this.isLeftMouseDown = false;
        if (this.controlsEnabled && fsm.equippedTool === 'fists' && this.viewMode !== 'drone') {
          combat.releaseLeftAttack(this.playerPosition, this.playerHeading);
        }
      }
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (!this.controlsEnabled || this.viewMode !== 'third_person') return;
    if (this.systems.fsm.isPhoneOpen) return;
    e.preventDefault();
    this.targetOrbitDistance = THREE.MathUtils.clamp(
      this.targetOrbitDistance + e.deltaY * 0.0045,
      2.2,
      14.5
    );
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.controlsEnabled) return;
    const { fsm } = this.systems;
    if (fsm.isWeaponWheelOpen || fsm.isEmoteWheelOpen) return;

    const sensitivity = 0.0022;
    let dx = 0;
    let dy = 0;
    if (this.isPointerLocked) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (this.isMouseDragging) {
      dx = (e.clientX - this.lastMouseX) * 1.35;
      dy = (e.clientY - this.lastMouseY) * 1.35;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    } else {
      return;
    }

    if (Math.abs(dx)+Math.abs(dy)>1) this.lookOverride=1.15;
    this.orbitYaw -= dx * sensitivity;
    this.orbitPitch -= dy * sensitivity;

    const minPitch = this.viewMode === 'third_person' ? -0.95 : -Math.PI * 0.47;
    const maxPitch = this.viewMode === 'third_person' ? 0.55 : Math.PI * 0.47;
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch, minPitch, maxPitch);

    if (this.viewMode !== 'third_person') {
      this.camera.rotation.set(this.orbitPitch, this.orbitYaw, 0, 'YXZ');
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.controlsEnabled) return;
    const code = e.code;
    const { fsm, combat, sandbox, swimming } = this.systems;
    if (code!=='Escape' && (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement)) return;
    if (code==='KeyR' && !e.repeat && !e.ctrlKey && !e.metaKey) {
      this.spawnAt(PLAYER_SPAWN.position,PLAYER_SPAWN.lookAt,'third_person');
      this.exitPointerLock();
      return;
    }
    const move=code==='KeyW' || code==='KeyA' || code==='KeyS' || code==='KeyD';
    if (fsm.isPhoneOpen) {
      if (move) this.keys.add(code);
      if (!e.repeat && (code==='KeyB' || code==='ArrowUp' || code==='KeyF' || code==='Escape')) {
        e.preventDefault();
        this.callbacks.onTogglePhone();
      }
      return;
    }
    if (fsm.state==='HIJACKING') {
      if (!e.repeat && (move || code==='KeyF' || code==='Escape')) {
        this.callbacks.onVehicleToggle();
        if (move) this.keys.add(code);
      }
      return;
    }
    if (fsm.isEmoteWheelOpen || fsm.isWeaponWheelOpen) {
      if (code==='Tab') e.preventDefault();
      if (code==='Escape' || code==='KeyF' || (code==='KeyG' && fsm.isEmoteWheelOpen && !e.repeat)) this.clearKeys();
      return;
    }

    if (fsm.state==='DRIVING') {
      if (code==='Space') e.preventDefault();
      this.keys.add(code);
      if (e.repeat) return;
      if (code==='KeyF') this.callbacks.onVehicleToggle();
      else if (code==='KeyH') this.callbacks.onHornPress();
      else if (code==='KeyL') this.systems.vehicles.cycleLights();
      else if (code==='KeyZ' || code==='KeyX') this.systems.vehicles.toggleDoor(code==='KeyZ');
      else if (code==='KeyV') this.cycleViewMode();
      else if (code==='KeyM') this.callbacks.onToggleTeleport();
      return;
    }

    // Hold Tab -> 0.25x Bullet-Time GTA Radial Tool Wheel (prevent browser focus jump!)
    if (code === 'Tab') {
      e.preventDefault();
      if (!e.repeat && !fsm.isWeaponWheelOpen) {
        fsm.isWeaponWheelOpen = true;
        this.exitPointerLock();
        this.callbacks.onWeaponWheelChange(true);
      }
      return;
    }

    // Smartphone toggle: ArrowUp or B (world keeps running live!)
    if ((code === 'ArrowUp' || code === 'KeyB') && !e.repeat) {
      e.preventDefault();
      this.callbacks.onTogglePhone();
      return;
    }

    // GTA Focus Menu quick-select digits 1-4 while holding Right Click
    if (!e.repeat && fsm.isRightMouseHeld) {
      if (code === 'Digit1') { this.callbacks.onFocusOptionKey(1); return; }
      if (code === 'Digit2') { this.callbacks.onFocusOptionKey(2); return; }
      if (code === 'Digit3') { this.callbacks.onFocusOptionKey(3); return; }
      if (code === 'Digit4') { this.callbacks.onFocusOptionKey(4); return; }
    }

    this.keys.add(code);
    if (e.repeat) return;

    if (code === 'KeyV') {
      this.cycleViewMode();
    } else if (code === 'KeyM') {
      this.callbacks.onToggleTeleport();
    } else if (code === 'KeyE' && this.viewMode !== 'drone') {
      this.callbacks.onInteractPress();
    } else if (code === 'KeyF' && this.viewMode !== 'drone' && this.isGrounded && combat.canFight && !combat.dodgeTimer) {
      this.callbacks.onVehicleToggle();
    } else if (code === 'KeyH') {
      this.callbacks.onHornPress();
    } else if (code === 'KeyG' && this.viewMode !== 'drone' && combat.canFight) {
      this.callbacks.onToggleEmoteWheel();
    } else if (code === 'KeyP') {
      this.callbacks.onQuickPhoto();
    } else if (code === 'KeyQ' && this.viewMode !== 'drone' && fsm.state !== 'SWIM') {
      combat.setGuard(true);
    } else if (
      (code === 'ControlLeft' || code === 'ControlRight' || code === 'AltLeft' || code === 'AltRight') &&
      this.viewMode !== 'drone' &&
      fsm.state !== 'SWIM'
    ) {
      e.preventDefault();
      if (!this.isGrounded) return;
      const side = Number(this.keys.has('KeyA')) - Number(this.keys.has('KeyD'));
      const back = this.keys.has('KeyS') && !side;
      const yaw = this.orbitYaw + Math.PI;
      const angle = yaw + (side ? side*Math.PI/2 : back ? Math.PI : 0);
      this.playerHeading = yaw;
      this.avatar.setTargetFacing(Math.sin(yaw), Math.cos(yaw));
      combat.triggerDodgeRoll(this.playerPosition, Math.sin(angle), Math.cos(angle), side, back);
    } else if (code === 'Space' && this.viewMode !== 'drone') {
      e.preventDefault();
      if (fsm.state === 'SIT') {
        sandbox.cancelEmoteOrSit();
      } else if (fsm.state === 'SWIM') {
        swimming.tryClimbOutShore(this.playerPosition);
      } else if (this.isGrounded) {
        // First try automatic dual-height Parkour Vault (0.5-1.3m) / Ledge Climb (1.4-2.5m)!
        const dirX = Math.sin(this.playerHeading);
        const dirZ = Math.cos(this.playerHeading);
        if (!sandbox.tryStartParkour(this.playerPosition, dirX, dirZ)) {
          this.velocityY = fsm.cheats.superJump ? 15.8 : 8.6;
          this.isGrounded = false;
          this.peakAirY = this.playerPosition.y;
          this.avatar.setState('jump');
        }
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    this.keys.delete(code);

    if (code === 'Tab') {
      if (this.systems.fsm.isWeaponWheelOpen) {
        this.systems.fsm.isWeaponWheelOpen = false;
        this.callbacks.onWeaponWheelChange(false);
      }
    } else if (code === 'KeyQ') {
      this.systems.combat.setGuard(false);
    }
  };

  private handleBlur = () => this.clearKeys();

  public clearKeys(): void {
    this.keys.clear();
    if (this.systems.fsm.isEmoteWheelOpen) this.callbacks.onToggleEmoteWheel();
    if(this.systems.fsm.isWeaponWheelOpen) {
      this.systems.fsm.isWeaponWheelOpen=false;
      this.callbacks.onWeaponWheelChange(false);
    }
    this.isLeftMouseDown = this.isMouseDragging = false;
    this.systems.combat.cancelInput();
    if (this.systems.fsm.isRightMouseHeld) {
      this.systems.fsm.isRightMouseHeld = false;
      this.callbacks.onRightMouseChange(false);
    }
  }

  private syncThirdPersonCamera(instant = false, dt = 0.016): void {
    const { fsm, combat, vehicles } = this.systems;
    const isDriving = fsm.state === 'DRIVING' && vehicles.activeVehicle !== null;
    const isAiming = fsm.isRightMouseHeld && fsm.state !== 'DRIVING';

    const desiredFov = isDriving
      ? vehicles.activeVehicle!.spec.fov + Math.min(11, Math.abs(vehicles.activeVehicle!.speed) * 0.48)
      : isAiming
        ? 49
        : 56;
    if (Math.abs(this.currentFov - desiredFov) > 0.05) {
      this.currentFov = instant ? desiredFov : THREE.MathUtils.lerp(this.currentFov, desiredFov, Math.min(1, dt * 8));
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    const rawBaseTargetDist = isDriving
      ? Math.max(this.targetOrbitDistance*0.79,vehicles.activeVehicle!.spec.camera)
      : isAiming
        ? Math.min(this.targetOrbitDistance, 3.2)
        : this.targetOrbitDistance;
    // Smoothly tuck Spring Arm indoors so camera stays crisp inside Wendingtang Atrium!
    const baseTargetDist = fsm.isIndoorLibrary ? Math.min(rawBaseTargetDist, 4.1) : rawBaseTargetDist;

    const cosP = Math.cos(this.orbitPitch);
    const sinP = Math.sin(this.orbitPitch);
    const sinY = Math.sin(this.orbitYaw);
    const cosY = Math.cos(this.orbitYaw);

    const lookDirX = -sinY * cosP;
    const lookDirY = sinP;
    const lookDirZ = -cosY * cosP;
    const rightX = cosY;
    const rightZ = -sinY;

    const shoulderShift =
      (isDriving ? 0 : isAiming ? 0.62 : this.shoulderOffsetRight) *
      Math.min(1, this.currentOrbitDistance / 4.2);
    const heightAnchor =
      fsm.state === 'SWIM' ? 1.38 : isDriving ? vehicles.activeVehicle!.spec.height : this.shoulderHeight;

    this.anchorVec.set(
      this.playerPosition.x + rightX * shoulderShift,
      this.playerPosition.y + heightAnchor,
      this.playerPosition.z + rightZ * shoulderShift
    );

    this.rayDir.set(-lookDirX, -lookDirY, -lookDirZ).normalize();

    let safeDist = baseTargetDist;
    const sampleSteps = 16;
    for (let s = 1; s <= sampleSteps; s++) {
      const d = (s / sampleSteps) * baseTargetDist;
      const sx = this.anchorVec.x + this.rayDir.x * d;
      const sy = this.anchorVec.y + this.rayDir.y * d;
      const sz = this.anchorVec.z + this.rayDir.z * d;
      if (this.collision.isCameraPointObstructed(sx, sy, sz, 0.35)) {
        safeDist = Math.max(0.85, ((s - 1) / sampleSteps) * baseTargetDist);
        break;
      }
    }

    // Also run microsecond three-mesh-bvh raycast against indoor architecture & terrain (zero slab/wall clipping!)
    if (this.systems.bvhRaycaster && fsm.isIndoorLibrary) {
      const bvhHitDist = this.systems.bvhRaycaster.probeForwardDistance(this.anchorVec, this.rayDir, safeDist);
      if (bvhHitDist !== null && bvhHitDist < safeDist) {
        safeDist = Math.max(1.0, bvhHitDist - 0.35);
      }
    }

    if (instant || safeDist < this.currentOrbitDistance) {
      this.currentOrbitDistance = safeDist;
    } else {
      const relax = 1 - Math.exp(-7.5 * dt);
      this.currentOrbitDistance = THREE.MathUtils.lerp(this.currentOrbitDistance, safeDist, relax);
    }

    this.desiredCamPos.copy(this.anchorVec).addScaledVector(this.rayDir, this.currentOrbitDistance);

    // Keep indoor 1F camera cleanly below the 3F mezzanine soffit slab (never slices through ceiling!)
    if (fsm.isIndoorLibrary && this.playerPosition.y < 7.5 && this.desiredCamPos.y > 9.4) {
      this.desiredCamPos.y = 9.4;
    }

    // Keep camera smoothly above ground & Yihai water surface
    const camGround = Math.max(
      this.collision.getGroundElevation(this.desiredCamPos.x, this.desiredCamPos.z),
      this.collision.queryWater(this.desiredCamPos.x, this.desiredCamPos.z).inWater ? -0.35 : -99
    );
    if (this.desiredCamPos.y < camGround + 0.45) {
      this.desiredCamPos.y = camGround + 0.45;
    }

    // Subtle directional combat hit camera shake!
    if (combat.cameraShake > 0.01) {
      const mag = combat.cameraShake * 0.39 * Math.cos(combat.cameraShake*39);
      this.desiredCamPos.x += (combat.shakeX+0.29*combat.shakeZ)*mag;
      this.desiredCamPos.z += (combat.shakeZ-0.29*combat.shakeX)*mag;
      this.desiredCamPos.y += mag*0.47;
    }

    if (instant) {
      this.camera.position.copy(this.desiredCamPos);
    } else {
      const followAlpha = 1 - Math.exp(-16 * dt);
      this.camera.position.lerp(this.desiredCamPos, followAlpha);
    }

    this.lookTarget.set(
      this.anchorVec.x + lookDirX * 18,
      this.anchorVec.y + lookDirY * 18,
      this.anchorVec.z + lookDirZ * 18
    );
    this.camera.lookAt(this.lookTarget);
  }

  public update(simDt: number, realDt: number, isNight: boolean): void {
    const dt = Math.min(simDt, 0.05);
    const { fsm, combat, projectiles, sandbox, swimming, vehicles } = this.systems;
    const prevX = this.playerPosition.x;
    const prevZ = this.playerPosition.z;

    const groundY = this.collision.getGroundElevation(
      this.playerPosition.x,
      this.playerPosition.z,
      this.playerPosition.y
    );

    if (!this.controlsEnabled) {
      this.avatar.update(dt, groundY);
      return;
    }

    // Strict WASD movement (ArrowUp is dedicated to Campus Smartphone!)
    const forwardInput = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const strafeInput = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const isSprinting = this.isSprintingInput() && (fsm.vitals.stamina > 3 || fsm.cheats.flashSprint);
    const handbrake = this.keys.has('Space');

    this.forwardVec.set(-Math.sin(this.orbitYaw), 0, -Math.cos(this.orbitYaw)).normalize();
    this.rightVec.set(Math.cos(this.orbitYaw), 0, -Math.sin(this.orbitYaw)).normalize();

    this.moveVec.set(0, 0, 0);
    if (forwardInput !== 0) this.moveVec.addScaledVector(this.forwardVec, forwardInput);
    if (strafeInput !== 0) this.moveVec.addScaledVector(this.rightVec, strafeInput);
    const isMoving = this.moveVec.lengthSq() > 1e-4;
    if (isMoving) this.moveVec.normalize();

    // Update 3D parabolic aim line when holding right-click with throwable or basketball
    this.aimOrigin.set(this.playerPosition.x, this.playerPosition.y + 1.48, this.playerPosition.z);
    this.getCameraAimDir(this.aimDir);
    projectiles.updateAimPreview(
      fsm.equippedTool,
      fsm.isRightMouseHeld && fsm.state !== 'DRIVING' && this.viewMode !== 'drone',
      this.aimOrigin,
      this.aimDir
    );

    // 1. Aerial Drone View
    if (this.viewMode === 'drone') {
      const flySpeed = isSprinting ? 95 : 46;
      const vertInput =
        (this.keys.has('KeyE') || this.keys.has('Space') ? 1 : 0) -
        (this.keys.has('KeyQ') || this.keys.has('KeyC') ? 1 : 0);

      this.camera.position.set(
        THREE.MathUtils.clamp(this.camera.position.x + this.moveVec.x * flySpeed * realDt, CAMPUS_BOUNDS.minX - 180, CAMPUS_BOUNDS.maxX + 180),
        THREE.MathUtils.clamp(this.camera.position.y + vertInput * (isSprinting ? 60 : 32) * realDt, 2.5, 340),
        THREE.MathUtils.clamp(this.camera.position.z + this.moveVec.z * flySpeed * realDt, CAMPUS_BOUNDS.minZ - 180, CAMPUS_BOUNDS.maxZ + 180)
      );
      this.avatar.setState('idle');
      this.avatar.update(dt, groundY);
      return;
    }

    this.avatar.animator.ride = null;
    this.avatar.animator.boarding = null;
    if (fsm.state==='DRIVING' && vehicles.hijack.tryCounter(this.playerPosition)) {
      this.clearKeys();
      this.setViewMode('third_person');
    }
    if (fsm.state==='HIJACKING') {
      const h=vehicles.hijack;
      if (h.update(dt,this.playerPosition)) combat.knockDownFromVehicle();
      this.playerHeading=h.heading;
      const anim=this.avatar.animator;
      anim.boarding=h;
      anim.setVelocity(this.playerPosition.x-prevX,this.playerPosition.z-prevZ,dt,h.heading);
      this.avatar.group.position.copy(this.playerPosition);
      this.avatar.setTargetFacing(Math.sin(h.heading),Math.cos(h.heading));
      this.avatar.setState(h.phase==='APPROACH' && anim.speed>0.25?'run':'idle');
      this.avatar.setActionOverlay('board_vehicle');
      this.avatar.update(dt,groundY);
      this.finalizeVelocityAndCamera(dt,prevX,prevZ);
      return;
    }
    // 2. The seat follows the same suspension and banking transform as the chassis.
    if (fsm.state === 'DRIVING' && vehicles.activeVehicle) {
      const driveRes = vehicles.drive(dt, this.playerPosition, forwardInput, strafeInput, isSprinting, handbrake, isNight);
      this.playerHeading = driveRes.heading;
      this.avatar.group.position.copy(this.playerPosition);
      this.avatar.setImmediateFacing(Math.sin(driveRes.heading), Math.cos(driveRes.heading));
      this.avatar.setState('idle');
      this.avatar.setActionOverlay(driveRes.type);
      this.avatar.animator.ride = driveRes;
      this.avatar.update(dt, groundY);
      this.avatar.group.quaternion.copy(driveRes.seatRotation);

      // Gentle auto-align chase camera behind vehicle while moving forward
      this.lookOverride=Math.max(0,this.lookOverride-dt);
      if (!this.isMouseDragging && !this.lookOverride) {
        const targetYaw = Math.atan2(-Math.sin(driveRes.heading), -Math.cos(driveRes.heading));
        let diff = targetYaw - this.orbitYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.orbitYaw += diff * (1-Math.exp(-dt*(driveRes.wide?3.8:5.6)));
        const pitch = driveRes.wide ? -0.23 : driveRes.type==='board' ? -0.13 : -0.18;
        this.orbitPitch += (pitch-this.orbitPitch)*(1-Math.exp(-dt*3.5));
      }

      this.finalizeVelocityAndCamera(dt, prevX, prevZ);
      return;
    }

    // 3. PARKOUR State (Automatic Vault / Ledge Climb arc)
    const sandboxOverlay = sandbox.update(dt, this.playerPosition);
    if (fsm.state === 'PARKOUR') {
      this.avatar.group.position.copy(this.playerPosition);
      this.avatar.setState('jump');
      this.avatar.setActionOverlay(sandboxOverlay || 'vault');
      this.avatar.update(dt, groundY);
      this.finalizeVelocityAndCamera(dt, prevX, prevZ);
      return;
    }

    // 4. SWIM State (Yihai Lake Free Diving & Swimming!)
    if (fsm.state === 'SWIM') {
      const swimRes = swimming.updateSwimming(dt, this.playerPosition, this.moveVec, isMoving, isSprinting);
      if (isMoving) {
        this.avatar.setTargetFacing(this.moveVec.x, this.moveVec.z);
        this.playerHeading = Math.atan2(this.moveVec.x, this.moveVec.z);
      }
      this.avatar.group.position.copy(this.playerPosition);
      this.avatar.setState(isMoving ? (isSprinting ? 'run' : 'walk') : 'idle');
      this.avatar.setActionOverlay(swimRes.swimSpeed > 4.5 ? 'swim_sprint' : 'swim');
      this.avatar.update(dt, -2.0);
      this.finalizeVelocityAndCamera(dt, prevX, prevZ);
      return;
    }

    // 5. SIT State (Cancel seamlessly when player presses WASD!)
    if (fsm.state === 'SIT') {
      if (isMoving) {
        sandbox.cancelEmoteOrSit();
      } else {
        this.avatar.group.position.copy(this.playerPosition);
        this.avatar.setState('idle');
        this.avatar.setActionOverlay('sit');
        this.avatar.update(dt, groundY);
        this.finalizeVelocityAndCamera(dt, prevX, prevZ);
        return;
      }
    }

    // Cancel non-sit emote when moving
    if (isMoving && sandbox.activeEmote && sandbox.activeEmote !== 'wave' && sandbox.activeEmote !== 'cheer') {
      sandbox.cancelEmoteOrSit();
    }

    // 6. Ground Locomotion (WALK / COMBAT / DODGE)
    combat.advancePlayer(dt,realDt,this.playerPosition,this.playerHeading);
    let dx = combat.deltaX, dz = combat.deltaZ;
    const aiming = fsm.isRightMouseHeld && fsm.equippedTool !== 'fists';
    if (combat.dodgeTimer>0) {
      const distance = (combat.backward ? 2.4 : 3.4) * (0.46+0.85*Math.sin(Math.PI*combat.progress))*dt/0.49;
      dx += combat.dodgeDirX * distance;
      dz += combat.dodgeDirZ * distance;
    } else if (combat.reaction !== 'fall') {
      if (isMoving) {
        const sprint = fsm.cheats.flashSprint ? 24 : 6.9;
        const speed = fsm.isPhoneOpen ? 1.82 : combat.attack ? 1.16 : combat.isGuarding || aiming ? 2.02 : isSprinting ? sprint : 2.6;
        dx += this.moveVec.x*speed*dt;
        dz += this.moveVec.z*speed*dt;
      }
      if (combat.attack) this.playerHeading = combat.attackHeading;
      else if (combat.lockedTarget && (combat.isGuarding || fsm.isRightMouseHeld || combat.parryTimer>0)) {
        this.playerHeading = Math.atan2(combat.lockedTarget.x-this.playerPosition.x,combat.lockedTarget.z-this.playerPosition.z);
      } else if (aiming || combat.isGuarding) this.playerHeading = Math.atan2(this.forwardVec.x,this.forwardVec.z);
      else if (isMoving) this.playerHeading = Math.atan2(this.moveVec.x,this.moveVec.z);
      this.avatar.setTargetFacing(Math.sin(this.playerHeading),Math.cos(this.playerHeading));
    }
    if (Math.abs(dx)+Math.abs(dz)>1e-6) {
      const resolved = this.collision.resolveHorizontalMove(
        this.playerPosition,dx,dz,this.playerRadius,this.playerPosition.y,this.moveResult);
      this.playerPosition.x = resolved.x;
      this.playerPosition.z = resolved.z;
    }

    // Soft player-to-NPC capsule separation (player smoothly brushes past NPCs instead of clipping inside them!)
    if (this.systems.spatialGrid) {
      const nearNpcs = this.systems.spatialGrid.queryRadius(this.playerPosition.x, this.playerPosition.z, 0.92, 'npc', this.nearNpcs);
      for (let i = 0; i < nearNpcs.length; i++) {
        const npc = nearNpcs[i].ref as NpcEntity;
        if (!npc.active || npc.state === 'knocked_down') continue;
        if (Math.abs(npc.y - this.playerPosition.y) > 1.2) continue;
        const dx = this.playerPosition.x - npc.x;
        const dz = this.playerPosition.z - npc.z;
        const d = Math.hypot(dx, dz);
        const minSep = 0.88;
        if (d < minSep && d > 0.001) {
          const push = (minSep - d) * 0.55;
          const candX = this.playerPosition.x + (dx / d) * push;
          const candZ = this.playerPosition.z + (dz / d) * push;
          if (!this.collision.isBlocked(candX, candZ, this.playerRadius, this.playerPosition.y)) {
            this.playerPosition.x = candX;
            this.playerPosition.z = candZ;
          }
        }
      }
    }

    // Vertical gravity & high-fall roll absorption + Yihai Lake splash entry!
    const nextGroundY = this.collision.getGroundElevation(
      this.playerPosition.x,
      this.playerPosition.z,
      this.playerPosition.y
    );
    this.velocityY -= 22 * dt;
    this.playerPosition.y += this.velocityY * dt;
    if (!this.isGrounded && this.playerPosition.y > this.peakAirY) {
      this.peakAirY = this.playerPosition.y;
    }

    // Check seamless plunge into Yihai Lake!
    if (swimming.checkEnterWater(this.playerPosition, this.velocityY)) {
      this.velocityY = 0;
      this.isGrounded = false;
      this.avatar.group.position.copy(this.playerPosition);
      this.avatar.setActionOverlay('swim');
      this.avatar.update(dt, -2.0);
      this.finalizeVelocityAndCamera(dt, prevX, prevZ);
      return;
    }

    if (this.playerPosition.y <= nextGroundY) {
      const fallHeight = this.peakAirY - nextGroundY;
      if (!this.isGrounded && fallHeight > 3.2) {
        sandbox.triggerLandingRoll(this.playerPosition);
      }
      this.playerPosition.y = nextGroundY;
      this.velocityY = 0;
      this.isGrounded = true;
      this.peakAirY = nextGroundY;
    } else if (this.isGrounded && this.playerPosition.y - nextGroundY < 0.75) {
      this.playerPosition.y = nextGroundY;
      this.velocityY = 0;
    }

    // Resolve final Avatar Action Overlay priority
    let activeOverlay: AvatarActionOverlay = sandboxOverlay || 'none';
    if (combat.dodgeTimer > 0) activeOverlay = 'dodge';
    else if (fsm.isPhoneOpen) activeOverlay = 'phone';
    else if (combat.isGuarding) activeOverlay = 'guard';
    else if (aiming) activeOverlay = 'aim';
    else if (combat.attack || combat.chargeRatio>0 || combat.parryTimer>0 ||
      (fsm.state==='COMBAT' && !sandboxOverlay && fsm.equippedTool==='fists')) activeOverlay = 'combat';

    const anim = this.avatar.animator;
    anim.setVelocity(this.playerPosition.x-prevX, this.playerPosition.z-prevZ,dt,this.playerHeading);
    combat.animate(anim,this.orbitPitch);
    if (sandboxOverlay==='dodge' && !combat.dodgeTimer) {
      anim.progress=1-sandbox.rollTimer/0.46;
      anim.dodgeSide=0;
      anim.backward=false;
    }
    this.avatar.group.position.copy(this.playerPosition);
    if (!this.isGrounded) {
      this.avatar.setState('jump');
    } else if (isMoving) {
      this.avatar.setState(isSprinting && !combat.isGuarding ? 'run' : 'walk');
    } else {
      this.avatar.setState('idle');
    }
    this.avatar.setActionOverlay(activeOverlay);
    this.avatar.update(dt, nextGroundY);
    combat.traceFist(anim);

    this.finalizeVelocityAndCamera(dt, prevX, prevZ);
  }

  private finalizeVelocityAndCamera(dt: number, prevX: number, prevZ: number): void {
    const invDt = dt > 1e-4 ? 1 / dt : 60;
    this.currentVelX = (this.playerPosition.x - prevX) * invDt;
    this.currentVelZ = (this.playerPosition.z - prevZ) * invDt;
    this.currentSpeed = Math.hypot(this.currentVelX, this.currentVelZ);

    if (this.viewMode === 'third_person') {
      this.syncThirdPersonCamera(false, dt);
    } else if (this.viewMode === 'first_person') {
      const v=this.systems.vehicles.activeVehicle;
      this.camera.position.set(
        this.playerPosition.x,
        this.playerPosition.y + (v ? v.type==='car'?1.429:v.type==='shuttle'?1.723:v.type==='board'?1.635:v.type==='scooter'?1.556:1.65 : this.firstPersonEyeHeight),
        this.playerPosition.z
      );
      this.camera.rotation.set(this.orbitPitch, this.orbitYaw, 0, 'YXZ');
    }
  }
}
