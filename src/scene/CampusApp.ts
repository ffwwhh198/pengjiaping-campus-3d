import * as THREE from 'three';
import { FaceLibrary } from '../character/FaceLibrary';
import { disposeCharacterAssets } from '../character/Humanoid';
import { CampusAudioEngine } from '../audio/CampusAudioEngine';
import { buildAllCampusBuildings } from '../buildings/BuildingRegistry';
import type { WendingtangInteriorInfo } from '../buildings/HeroWendingtangBuilder';
import { TextureFactory } from '../buildings/TextureFactory';
import { ArenaManager, type ArenaSnapshot } from '../combat/ArenaManager';
import { CombatSystem, type CombatSnapshot } from '../combat/CombatSystem';
import { CombatVfx } from '../combat/CombatVfx';
import { ProjectileSystem } from '../combat/ProjectileSystem';
import { CampusBvhRaycaster } from '../controls/BvhRaycaster';
import { CollisionSystem } from '../controls/CollisionSystem';
import { PlayerController, type CameraViewMode } from '../controls/PlayerController';
import { EventBus, type PromptNoticeEvent, type SubtitleEvent } from '../core/EventBus';
import { PerformanceGovernor, type PerfTelemetry } from '../core/PerformanceGovernor';
import {
  PlayerStateMachine,
  type EquippedToolId,
  type PlayerCheats,
  type PlayerMainState,
  type PlayerVitalState,
} from '../core/PlayerStateMachine';
import { SpatialHashGrid } from '../core/SpatialHashGrid';
import {
  DEBUG_VIEWS,
  EXTRA_TELEPORTS,
  LANDMARKS,
  getZoneNameAt,
  type AtmospherePresetId,
  type DebugViewId,
  type LandmarkInfo,
  type Vec3,
} from '../data/campusData';
import { buildCheckinBeacons, type CheckinBeaconsController } from '../environment/CheckinBeacons';
import { buildDistantMountains } from '../environment/DistantMountains';
import { buildCampusFoliage, type CampusFoliageResult } from '../environment/FoliageInstancer';
import { buildGroundAndRoads } from '../environment/GroundAndRoads';
import { buildStreetFurniture, type StreetFurnitureResult } from '../environment/StreetFurniture';
import { buildYihaiLake, type YihaiLakeResult } from '../environment/YihaiLake';
import { CampusPetsManager } from '../npc/CampusPets';
import { NpcPopulationManager } from '../npc/NpcPopulationManager';
import type { NamedNpcProfile, NpcEntity } from '../npc/NpcTypes';
import { WantedSystem, type WantedStateSnapshot } from '../npc/WantedSystem';
import { PlayerAvatar } from '../player/PlayerAvatar';
import { SandboxActions, type EmoteId } from '../player/SandboxActions';
import { SwimmingSystem } from '../player/SwimmingSystem';
import { PhysicsPropSystem } from '../sandbox/PhysicsPropSystem';
import { VehicleManager, type DeliveryRaceSnapshot } from '../sandbox/VehicleManager';
import type { FocusMenuAction } from '../ui/gta/NpcFocusMenu';
import type { PhoneAppId } from '../ui/gta/SmartphoneOverlay';
import type { ContextPromptItem } from '../ui/gta/TopLeftPromptBox';
import { PerfMonitorOverlay } from '../ui/PerfMonitorOverlay';
import { AtmosphereManager, type QualityTier } from './AtmosphereManager';
import { parseDebugUrlParams } from './DebugController';
import { PostProcessingManager } from './PostProcessingManager';

export interface HudSnapshot {
  playerX: number;
  playerY: number;
  playerZ: number;
  headingRad: number;
  zoneName: string;
  viewMode: CameraViewMode;
  playerState: PlayerMainState;
  equippedTool: EquippedToolId;
  isAiming: boolean;
  isPointerLocked: boolean;
  nearbyLandmark: LandmarkInfo | null;
  contextPrompts: ContextPromptItem[];
  vitals: PlayerVitalState;
  staminaBuffSec: number;
  cheats: PlayerCheats;
  wanted: WantedStateSnapshot;
  combat: CombatSnapshot;
  arena: ArenaSnapshot;
  delivery: DeliveryRaceSnapshot;
  focusedNpc: NpcEntity | null;
  vehicleSpeedKmh: number;
  vehicleLabel: string | null;
  basketballScore: number;
  activeQuestText: string | null;
  fps: number;
  telemetry: PerfTelemetry;
}

export interface CampusAppCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onMinimapUpdate: (playerX: number, playerZ: number, headingRad: number) => void;
  onSubtitle: (sub: SubtitleEvent) => void;
  onNotice: (notice: PromptNoticeEvent) => void;
  onInteractLandmark: (landmark: LandmarkInfo) => void;
  onToggleTeleport: () => void;
  onTogglePhone: (forceOpen?: boolean, initialApp?: PhoneAppId, chatNpcId?: string) => void;
  onWeaponWheelChange: (open: boolean) => void;
  onToggleEmoteWheel: (open: boolean) => void;
  onOpenTrivia: () => void;
  onAtmosphereChange: (preset: AtmospherePresetId) => void;
  onQualityChange: (tier: QualityTier) => void;
  onSceneReady: () => void;
  onForceDismissSplash: () => void;
  onOpenCheckinDebug?: (landmark: LandmarkInfo) => void;
  onSetTeleportOpenDebug?: (open: boolean) => void;
}

export class CampusApp {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly atmosphere: AtmosphereManager;
  public readonly postProcessing: PostProcessingManager;
  public readonly avatar: PlayerAvatar;
  public readonly controller: PlayerController;

  // v3 Open-World Subsystems
  public readonly eventBus = new EventBus();
  public readonly spatialGrid = new SpatialHashGrid(10);
  public readonly fsm = new PlayerStateMachine();
  public readonly perfGovernor = new PerformanceGovernor();
  public readonly audio = new CampusAudioEngine();
  public readonly faces = new FaceLibrary();
  public readonly collision: CollisionSystem;
  public readonly npcManager: NpcPopulationManager;
  public readonly petsManager: CampusPetsManager;
  public readonly wantedSystem: WantedSystem;
  public readonly vfx = new CombatVfx();
  public readonly projectiles: ProjectileSystem;
  public readonly combat: CombatSystem;
  public readonly arena: ArenaManager;
  public readonly sandbox: SandboxActions;
  public readonly swimming: SwimmingSystem;
  public readonly vehicles: VehicleManager;
  public readonly physicsProps: PhysicsPropSystem;

  private container: HTMLElement;
  private textures: TextureFactory;
  private lake: YihaiLakeResult;
  private foliage: CampusFoliageResult;
  private furniture: StreetFurnitureResult;
  private beacons: CheckinBeaconsController;
  private wendingtangInterior: WendingtangInteriorInfo;
  private perfMonitor: PerfMonitorOverlay;
  private bvhRaycaster = new CampusBvhRaycaster();
  private callbacks: CampusAppCallbacks;

  private animFrameId = 0;
  private clock = new THREE.Clock();
  private lastFrameStamp = 0;
  private lastHudPush = 0;
  private lastMinimapPush = 0;
  private cameraFrustum = new THREE.Frustum();
  private projScreenMat = new THREE.Matrix4();
  private fpsFrames = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private visitedIds = new Set<string>();
  private sceneReady = false;
  private disposed = false;

  // Dynamic GTA Focus / Quest state
  private focusedNpc: NpcEntity | null = null;
  private debugLockFocus = false;
  private activeQuestText: string | null = null;
  private chenMoQuestActive = false;
  private indoorNoiseCooldown = 0;

  // Automatic 3-Second Perf Profiler for browser QA verification
  private activeDebugViewId: string | null = null;
  private perfSampleStartElapsed = -1;
  private perfSampleFrames = 0;
  private perfSampleLogged = false;

  constructor(container: HTMLElement, callbacks: CampusAppCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    const initW = container.clientWidth || window.innerWidth;
    const initH = container.clientHeight || window.innerHeight;

    // 1. WebGLRenderer (DPR capped per tier: 1.5 Ultra / 1.0 Balanced / 0.85 Fast; ACESFilmic + 2K/1K Soft Shadows)
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.0));
    this.renderer.setSize(initW, initH);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // 2. Scene & PerspectiveCamera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(56, initW / initH, 0.25, 4200);

    // 3. PBR Textures & Physical Sky + PMREM IBL
    this.textures = new TextureFactory(this.renderer);
    this.atmosphere = new AtmosphereManager(this.scene, this.renderer);

    // 4. World Layers (with full solid colliders for flowerbeds, monument, trees, lamps & indoor desk!)
    const groundResult = buildGroundAndRoads(this.textures);
    this.scene.add(groundResult.group);

    this.lake = buildYihaiLake(this.textures);
    this.scene.add(this.lake.group);

    const buildingAssembly = buildAllCampusBuildings(this.textures);
    this.wendingtangInterior = buildingAssembly.wendingtangInterior;
    this.scene.add(buildingAssembly.group);

    // Index Wendingtang interior & ground terrain in three-mesh-bvh for microsecond raycasting!
    this.bvhRaycaster.registerGroup(this.wendingtangInterior.interiorDetailGroup);
    this.bvhRaycaster.registerGroup(groundResult.group);

    const allColliders = [
      ...buildingAssembly.colliders,
      ...groundResult.colliders,
      this.lake.waterCollider,
    ];
    this.collision = new CollisionSystem(
      allColliders,
      this.lake.walkableZones,
      this.wendingtangInterior,
      this.spatialGrid
    );

    // Register plaza flowerbeds as parkour-vaultable obstacles (solid on walk, single-hand vaultable on Space!)
    for (const fc of groundResult.colliders) {
      this.collision.registerParkourObstacle(fc.cx, fc.cz, fc.halfW, fc.halfD, fc.maxY);
    }

    this.foliage = buildCampusFoliage(allColliders, this.textures, this.wendingtangInterior);
    this.scene.add(this.foliage.group);
    // Register every tree trunk in O(1) spatial obstacle grid (eliminates walking/driving through trees!)
    for (const tr of this.foliage.treeObstacles) {
      this.collision.registerCircleObstacle(tr.x, tr.z, tr.radius, 5.5);
    }

    this.furniture = buildStreetFurniture(this.textures);
    this.scene.add(this.furniture.group);
    // Solid "奋进求是·1919" monument & lamppost colliders (zero clipping!)
    for (const sc of this.furniture.colliders) {
      this.collision.addCollider(sc);
    }
    for (const [lx, lz] of this.furniture.lampPositions) {
      this.collision.registerCircleObstacle(lx, lz, 0.22, 6.4);
    }

    this.beacons = buildCheckinBeacons();
    this.scene.add(this.beacons.group);

    this.scene.add(buildDistantMountains());

    // 5. v3 Living Open-World Subsystems (NPCs, Pets, Wanted, Combat, Arena, Parkour, Swim, Vehicles, Physics Props)
    this.npcManager = new NpcPopulationManager(
      this.spatialGrid,
      this.collision,
      this.eventBus,
      this.audio,
      this.faces,
      this.wendingtangInterior
    );
    this.scene.add(this.npcManager.renderer.group);

    this.petsManager = new CampusPetsManager(this.spatialGrid, this.collision, this.eventBus);
    this.scene.add(this.petsManager.group);

    this.wantedSystem = new WantedSystem(this.collision, this.npcManager, this.eventBus, this.audio);

    this.scene.add(this.vfx.group);

    this.projectiles = new ProjectileSystem(
      this.spatialGrid,
      this.collision,
      this.eventBus,
      this.audio,
      this.vfx,
      this.fsm
    );
    this.scene.add(this.projectiles.group);

    this.combat = new CombatSystem(
      this.spatialGrid,
      this.npcManager,
      this.eventBus,
      this.audio,
      this.vfx,
      this.fsm,
      this.collision
    );
    this.arena = new ArenaManager(this.npcManager, this.eventBus);

    this.sandbox = new SandboxActions(
      this.collision,
      this.fsm,
      this.npcManager,
      this.audio,
      this.vfx,
      this.eventBus
    );

    this.swimming = new SwimmingSystem(
      this.collision,
      this.fsm,
      this.audio,
      this.vfx,
      this.eventBus
    );

    this.vehicles = new VehicleManager(
      this.spatialGrid,
      this.collision,
      this.fsm,
      this.npcManager,
      this.audio,
      this.vfx,
      this.eventBus
    );
    this.scene.add(this.vehicles.group);

    this.physicsProps = new PhysicsPropSystem(
      this.spatialGrid,
      this.collision,
      this.audio,
      this.eventBus
    );
    this.scene.add(this.physicsProps.group);

    // 6. Player Avatar & Unified 6-State GTA Controller
    this.avatar = new PlayerAvatar(this.faces);
    this.scene.add(this.avatar.group);

    this.controller = new PlayerController(
      this.camera,
      this.renderer.domElement,
      this.collision,
      this.avatar,
      {
        fsm: this.fsm,
        combat: this.combat,
        projectiles: this.projectiles,
        sandbox: this.sandbox,
        swimming: this.swimming,
        vehicles: this.vehicles,
        bvhRaycaster: this.bvhRaycaster,
        spatialGrid: this.spatialGrid,
      },
      {
        onPointerLockChange: () => this.pushHudNow(),
        onModeChange: () => this.pushHudNow(),
        onInteractPress: () => this.handleContextInteract(),
        onToggleTeleport: () => this.callbacks.onToggleTeleport(),
        onTogglePhone: () => {
          this.audio.unlock();
          this.setPhoneOpenState(!this.fsm.isPhoneOpen);
        },
        onToggleEmoteWheel: () => {
          this.audio.unlock();
          this.setEmoteWheelOpenState(!this.fsm.isEmoteWheelOpen);
        },
        onWeaponWheelChange: (open) => {
          this.audio.unlock();
          this.callbacks.onWeaponWheelChange(open);
          this.pushHudNow();
        },
        onFocusOptionKey: (digit) => this.handleFocusMenuDigit(digit),
        onQuickPhoto: () => {
          this.audio.unlock();
          this.captureSnapmaticPhoto('none');
        },
        onVehicleToggle: () => {
          this.audio.unlock();
          this.handleToggleVehicle();
        },
        onHornPress: () => {
          this.audio.unlock();
          this.handleHorn();
        },
        onRightMouseChange: (held) => this.handleRightMouseHold(held),
      }
    );

    this.fsm.onStateChange((_next,prev) => {
      if (prev==='PHONE') this.callbacks.onTogglePhone(false);
    });
    // Subscribe to EventBus for subtitles, notices & quests
    this.eventBus.on('subtitle', (sub) => {
      this.audio.speakSubtitle(sub.text);
      this.callbacks.onSubtitle(sub);
    });
    this.eventBus.on('notice', (n) => this.callbacks.onNotice(n));
    this.eventBus.on('quest', (q) => {
      this.callbacks.onNotice({ title: q.title, body: q.detail, duration: 4.5 });
      if (q.status === 'started' || q.status === 'updated') {
        this.activeQuestText = `${q.title} · ${q.detail}`;
      } else if (q.status === 'completed') {
        this.activeQuestText = null;
      }
    });

    // 7. HDR EffectComposer Post-Processing & F3 Imperative Performance Monitor
    this.postProcessing = new PostProcessingManager(
      this.renderer,
      this.scene,
      this.camera,
      initW,
      initH
    );
    this.perfMonitor = new PerfMonitorOverlay(container);

    // Populate initial vibrant campus crowd around West Gate spawn!
    this.npcManager.populateBubbleImmediate(
      this.controller.playerPosition.x,
      this.controller.playerPosition.z,
      true
    );

    // 8. Parse URL debug parameters (?debugView=...&time=...&quality=...) — Default tier is 'balanced' (60 FPS!)
    const debugParams = parseDebugUrlParams();
    const initialQuality: QualityTier = debugParams.quality || 'balanced';
    this.setQuality(initialQuality);

    const initialAtmo: AtmospherePresetId =
      debugParams.atmosphere ||
      (debugParams.debugView ? DEBUG_VIEWS[debugParams.debugView].defaultAtmosphere || 'sunset' : 'sunset');
    this.setAtmosphere(initialAtmo);

    this.registerDebugApi();
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange',this.resumeFrameClock);
    void this.start(debugParams,initialAtmo);
  }

  private async start(debugParams:ReturnType<typeof parseDebugUrlParams>,initialAtmo:AtmospherePresetId) {
    await this.faces.ready.catch(() => undefined);
    if (this.disposed) return;
    this.updateZoneCulling();
    this.updateLights();
    this.audio.prepare();
    // Submit the lake materials once behind the splash, before the first wide driving view.
    this.lake.group.traverse(node => { node.frustumCulled = false; });
    await this.postProcessing.prepareMaterials();
    if (this.disposed) return;
    if (debugParams.debugView) {
      this.activeDebugViewId = debugParams.debugView;
      this.applyDebugView(debugParams.debugView, initialAtmo);
    }
    if (debugParams.skipSplash) {
      this.controller.controlsEnabled = true;
      this.callbacks.onForceDismissSplash();
    }

    this.clock.start();
    this.animFrameId=requestAnimationFrame(this.animate);
  }

  // =========================================================================
  // Core Interaction, Focus Menu, Vehicle, Emote & Smartphone Bridge APIs
  // =========================================================================

  private handleRightMouseHold(held: boolean): void {
    if (this.debugLockFocus) return;
    if (!held) {
      this.focusedNpc = null;
      this.pushHudNow();
      return;
    }

    // Empty-handed + near friendly NPC -> GTA Contextual Focus Menu!
    if (this.fsm.state === 'WALK' && this.fsm.equippedTool === 'fists' && this.combat.canFight) {
      const nearest = this.findNearestFriendlyNpc(7.5);
      if (nearest) {
        this.focusedNpc = nearest;
        this.controller.exitPointerLock();
        this.pushHudNow();
        return;
      }
    }
    this.focusedNpc = null;
  }

  private findNearestFriendlyNpc(maxRange: number): NpcEntity | null {
    const px = this.controller.playerPosition.x;
    const pz = this.controller.playerPosition.z;
    const near = this.spatialGrid.queryRadius(px, pz, maxRange, 'npc');
    let best: NpcEntity | null = null;
    let bestDist = maxRange;
    for (const se of near) {
      const npc = se.ref as NpcEntity;
      if (!npc.active || npc.ride || npc.scripted || npc.isHostile || npc.state === 'knocked_down') continue;
      const d = Math.hypot(npc.x - px, npc.z - pz);
      if (d < bestDist) {
        bestDist = d;
        best = npc;
      }
    }
    return best;
  }

  public executeFocusAction(action: FocusMenuAction, explicitNpc?: NpcEntity): void {
    const npc = explicitNpc || this.focusedNpc;
    if (!npc) return;
    this.audio.unlock();

    if (action === 'greet') {
      const line = npc.profile
        ? npc.profile.friendlyChats[Math.floor(Math.random() * npc.profile.friendlyChats.length)]
        : '你好呀同学！今天彭家坪校区的光线真舒服！';
      this.eventBus.emit('subtitle', {
        speaker: npc.name,
        text: line,
        speakerColor: npc.speakerColor,
        duration: 4.0,
      });

      // Special NPC perks on greet!
      if (npc.profile?.id === 'npc_maayi') {
        this.fsm.applyMaAyiStaminaBuff(this.clock.elapsedTime);
        this.eventBus.emit('notice', {
          title: '🍜 吃饱喝足 Buff 生效（60 秒）！',
          body: '马阿姨的牛肉面让你体力上限 & 恢复速度翻倍！',
          duration: 4.0,
        });
      } else if (npc.profile?.id === 'npc_xiaopang') {
        this.fsm.vitals.throwableAmmo = 20;
        this.fsm.vitals.blasterAmmo = 60;
        this.eventBus.emit('notice', {
          title: '🎒 小胖免费补满雪球 & 水弹！',
          body: '小胖悄悄告诉你：按 ↑ 或 B 打开手机设置可开启 GTA 超级跳跃/闪电疾跑作弊码！',
          duration: 4.5,
        });
      }
    } else if (action === 'provoke') {
      const line = npc.profile
        ? npc.profile.provokeReplies[Math.floor(Math.random() * npc.profile.provokeReplies.length)]
        : '哎哟喂，小伙子挺会整活呀，别闹啦！';
      this.eventBus.emit('subtitle', {
        speaker: npc.name,
        text: line,
        speakerColor: npc.speakerColor,
        duration: 3.6,
      });
      this.eventBus.emit('combat', {
        type: 'provoke',
        x: npc.x,
        z: npc.z,
        attackerId: 'player',
        targetId: npc.id,
      });
    } else if (action === 'follow') {
      this.npcManager.summonFollower(npc.id, this.controller.playerPosition.x, this.controller.playerPosition.z);
      this.eventBus.emit('subtitle', {
        speaker: npc.name,
        text: '行呀！咱们边走边逛，我陪你在彭家坪校园里转一圈！',
        speakerColor: npc.speakerColor,
        duration: 3.2,
      });
    } else if (action === 'quest_or_chat') {
      this.triggerNpcQuestOrChat(npc);
    }

    this.debugLockFocus = false;
    this.focusedNpc = null;
    this.fsm.isRightMouseHeld = false;
    this.pushHudNow();
  }

  private handleFocusMenuDigit(digit: 1 | 2 | 3 | 4): void {
    const map: Record<1 | 2 | 3 | 4, FocusMenuAction> = {
      1: 'greet',
      2: 'provoke',
      3: 'follow',
      4: 'quest_or_chat',
    };
    this.executeFocusAction(map[digit]);
  }

  private triggerNpcQuestOrChat(npc: NpcEntity): void {
    const id = npc.profile?.id;
    if (id === 'npc_linxi') {
      if (this.physicsProps.lostCardCollected) {
        this.eventBus.emit('subtitle', {
          speaker: npc.name,
          text: '校园卡已经安全找回来啦，再次谢谢你呀热心同学！',
          speakerColor: npc.speakerColor,
          duration: 3.5,
        });
      } else {
        this.eventBus.emit('quest', {
          questId: 'linxi_card',
          status: 'started',
          title: '帮林夕寻找遗失校园卡',
          detail: '前往【银杏林长椅附近】寻找蓝色发光校园卡并按 E 拾取',
        });
        this.eventBus.emit('subtitle', {
          speaker: npc.name,
          text: '刚才在银杏林长椅那边看书时把校园卡落下了，拜托你帮我留意一下发光卡片！',
          speakerColor: npc.speakerColor,
          duration: 4.5,
        });
      }
    } else if (id === 'npc_chenmo') {
      this.chenMoQuestActive = true;
      this.eventBus.emit('quest', {
        questId: 'chenmo_photo',
        status: 'started',
        title: '陈默委托：定格宜海黄金时刻',
        detail: '按 P 键或打开手机【拍立得】拍一张宜海湖畔校园大片！',
      });
      this.eventBus.emit('subtitle', {
        speaker: npc.name,
        text: '帮我拍一张宜海与问鼎堂的黄金时刻大片吧！按 P 键或者打开手机拍立得都能拍！',
        speakerColor: npc.speakerColor,
        duration: 4.5,
      });
    } else if (id === 'npc_zhaoming') {
      this.controller.exitPointerLock();
      this.callbacks.onOpenTrivia();
    } else if (id === 'npc_ajie') {
      const { x, z } = this.controller.playerPosition;
      const opp = this.arena.currentOpponent ?? this.arena.startChallenge(Math.random() > 0.45 ? '1v1' : '1v3', [x, z]);
      if (opp) {
        this.fsm.touchCombatActivity();
        this.combat.lockedTarget = opp;
      }
    } else if (id === 'npc_laozhou') {
      this.vehicles.startDeliveryChallenge();
    } else if (id === 'npc_maayi') {
      this.executeFocusAction('greet', npc);
    } else if (npc.profile) {
      this.setPhoneOpenState(true,'wechat',npc.profile.id);
    }
  }

  private handleContextInteract(): void {
    this.audio.unlock();
    const pos = this.controller.playerPosition;

    // 1. Lin Xi's Lost Campus Card collectible?
    if (this.physicsProps.isNearLostCard(pos)) {
      this.physicsProps.collectLostCard();
      return;
    }

    // 2. Wendingtang Panoramic Glass Elevator (1F <-> 3F)?
    if (this.wendingtangInterior) {
      const e1 = this.wendingtangInterior.elevator1F;
      const e3 = this.wendingtangInterior.elevator3F;
      if (Math.hypot(pos.x - e1[0], pos.z - e1[2]) < 4.5 && pos.y < 6) {
        this.controller.spawnAt([e3[0], 11.15, e3[2]], [this.wendingtangInterior.atriumCenter[0], 11.5, this.wendingtangInterior.atriumCenter[1]], this.controller.viewMode, 4.8, true);
        this.eventBus.emit('notice', {
          title: '🛗 已抵达问鼎堂 3F 全景阅览廊',
          body: '可俯瞰挑高中庭，返回电梯口按 E 下行回 1F',
          duration: 3.2,
        });
        return;
      }
      if (Math.hypot(pos.x - e3[0], pos.z - e3[2]) < 4.5 && pos.y > 7) {
        this.controller.spawnAt([e1[0], 1.65, e1[2]], [this.wendingtangInterior.atriumCenter[0], 3.0, this.wendingtangInterior.atriumCenter[1]], this.controller.viewMode, 4.8, true);
        this.eventBus.emit('notice', {
          title: '🛗 已返回问鼎堂 1F 挑高中庭',
          body: '向前走出玻璃大门即可回到红柳广场',
          duration: 2.6,
        });
        return;
      }
    }

    // 3. Campus Celebrity Pets ("红柳胖橘" & "校狗大黄")?
    const nearPets = this.spatialGrid.queryRadius(pos.x, pos.z, 3.2, 'pet');
    if (nearPets.length > 0) {
      this.petsManager.interactPet(nearPets[0].ref as Parameters<CampusPetsManager['interactPet']>[0]);
      return;
    }

    // 4. Nearby Friendly NPC quick chat / quest?
    const nearNpc = this.findNearestFriendlyNpc(4.5);
    if (nearNpc) {
      this.executeFocusAction('greet', nearNpc);
      return;
    }

    // 5. Campus Bench sit?
    const bench = this.sandbox.findNearestBench(pos, 2.8);
    if (bench && this.fsm.state !== 'SIT') {
      this.sandbox.sitOnBench(bench, pos);
      return;
    }

    // 6. Iconic Landmark Check-in Beacon?
    const nearLm = this.beacons.findNearestInteractive(pos, 16);
    if (nearLm) {
      this.callbacks.onInteractLandmark(nearLm);
    }
  }

  private handleToggleVehicle(): void {
    const pos = this.controller.playerPosition;
    if (this.fsm.state==='HIJACKING') {
      this.vehicles.hijack.cancel(pos);
      this.controller.clearKeys();
      this.pushHudNow();
      return;
    }
    if (this.vehicles.activeVehicle) {
      this.controller.clearKeys();
      this.vehicles.exitVehicle(pos);
      this.pushHudNow();
      return;
    }
    if (!this.combat.canFight || this.fsm.isIndoorLibrary) return;
    const near=this.vehicles.findNearestVehicle(pos);
    const cyclist=this.vehicles.nearestCyclist(pos,near);
    const v=cyclist ? this.vehicles.interceptCyclist(cyclist) : near;
    if (v) {
      this.controller.clearKeys();
      this.sandbox.cancelEmoteOrSit();
      this.controller.setViewMode('third_person');
      if (!this.vehicles.hijack.start(v,pos,this.controller.playerHeading)) this.vehicles.releaseCyclist(v);
      this.pushHudNow();
    } else {
      this.eventBus.emit('notice', {
        title: '附近没有可驾驶载具',
        body: '靠近停放或慢行的载具，在 3.8 米内按 F。',
        duration: 2.4,
      });
    }
  }

  private handleHorn(): void {
    if (this.vehicles.activeVehicle) {
      this.vehicles.triggerHorn();
    } else {
      this.audio.playBikeBell();
      if (this.fsm.isIndoorLibrary) {
        this.eventBus.emit('crime', {
          type: 'indoor_noise',
          x: this.controller.playerPosition.x,
          z: this.controller.playerPosition.z,
          severity: 0.5,
        });
      }
    }
  }

  public selectTool(tool: EquippedToolId): void {
    this.fsm.equippedTool = tool;
    this.avatar.setEquippedTool(tool);
    if (tool === 'camera') {
      const aim = this.controller.getCameraAimDir();
      this.npcManager.triggerPoseForCamera(this.camera.position.x, this.camera.position.z, aim.x, aim.z);
    }
    this.pushHudNow();
  }

  public triggerEmote(emote: EmoteId): void {
    this.audio.unlock();
    this.sandbox.triggerEmote(emote, this.controller.playerPosition);
    this.pushHudNow();
  }

  public callNamedNpc(profile: NamedNpcProfile): void {
    this.audio.unlock();
    this.audio.playPhoneDial();
    this.eventBus.emit('subtitle', {
      speaker: `${profile.name}（手机通话）`,
      text: profile.phoneCallLine,
      speakerColor: profile.speakerColor,
      duration: 4.5,
    });
  }

  public summonNpcById(npcId: string): void {
    this.npcManager.summonFollower(npcId, this.controller.playerPosition.x, this.controller.playerPosition.z);
    this.eventBus.emit('notice', {
      title: '📞 好友已响应你的呼叫！',
      body: '正朝你的位置赶来，即将伴你同行漫游校园',
      duration: 3.0,
    });
  }

  public toggleCheat(key: keyof PlayerCheats): void {
    this.fsm.cheats[key] = !this.fsm.cheats[key];
    const labels: Record<keyof PlayerCheats, string> = {
      superJump: '超级跳跃',
      flashSprint: '闪电疾跑',
      invincible: '无敌铁布衫',
    };
    this.eventBus.emit('notice', {
      title: `✨ 作弊码【${labels[key]}】已${this.fsm.cheats[key] ? '开启' : '关闭'}`,
      body: '尽情体验开放世界彭家坪校区！',
      duration: 2.6,
    });
    this.pushHudNow();
  }

  public clearWantedStars(): void {
    this.wantedSystem.clearStars(false);
    this.pushHudNow();
  }

  public setVoiceSpeechEnabled(enabled: boolean): void {
    this.audio.voiceSpeechEnabled = enabled;
  }

  public setPhoneOpenState(open: boolean, app:PhoneAppId='home', chatNpcId?:string): void {
    if (open) {
      if (!this.combat.canFight || this.fsm.isWeaponWheelOpen || this.fsm.isEmoteWheelOpen) return;
      this.controller.clearKeys();
      this.sandbox.cancelEmoteOrSit();
      this.controller.exitPointerLock();
      this.fsm.transitionTo('PHONE');
      this.callbacks.onTogglePhone(true,app,chatNpcId);
    } else if (this.fsm.isPhoneOpen) this.fsm.transitionTo('WALK');
    this.pushHudNow();
  }

  public setEmoteWheelOpenState(open: boolean): void {
    this.fsm.isEmoteWheelOpen = open;
    this.callbacks.onToggleEmoteWheel(open);
    if (open) {
      this.controller.exitPointerLock();
    }
    this.pushHudNow();
  }

  public completeTrivia(score: number): void {
    this.audio.playSwishCheer();
    this.eventBus.emit('subtitle', {
      speaker: '工科同学赵明',
      text: `厉害呀！三道兰理工校史题答对 ${score} 题，妥妥的彭家坪百事通！`,
      speakerColor: '#34D399',
      duration: 4.0,
    });
  }

  public captureSnapmaticPhoto(filterCss: string): string | null {
    this.audio.playShutter();
    const aim = this.controller.getCameraAimDir();
    this.npcManager.triggerPoseForCamera(this.camera.position.x, this.camera.position.z, aim.x, aim.z);

    // Render fresh frame before grabbing WebGL buffer
    this.postProcessing.render();
    const src = this.renderer.domElement;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.min(1280, src.width);
    outCanvas.height = Math.round((outCanvas.width / src.width) * src.height);
    const ctx = outCanvas.getContext('2d');
    if (!ctx) return null;

    ctx.filter = filterCss || 'none';
    ctx.drawImage(src, 0, 0, outCanvas.width, outCanvas.height);

    // Crisp campus film watermark
    ctx.filter = 'none';
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(14, outCanvas.height - 34, 290, 22);
    ctx.fillStyle = '#FDE68A';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`兰州理工大学 · 彭家坪校区  SNAPMATIC`, 22, outCanvas.height - 19);

    if (this.chenMoQuestActive) {
      this.chenMoQuestActive = false;
      this.eventBus.emit('quest', {
        questId: 'chenmo_photo',
        status: 'completed',
        title: '摄影社支线：定格黄金时刻达成！',
        detail: '陈默学长赞叹这张光影构图绝了！',
      });
    } else {
      this.eventBus.emit('notice', {
        title: '📸 拍立得快门已定格！',
        body: '已存入手机【拍立得】相册，支持一键导出高清 PNG',
        duration: 2.6,
      });
    }

    return outCanvas.toDataURL('image/png');
  }

  // =========================================================================
  // Standard Controls, Atmosphere, Quality, Teleport & Debug Presets
  // =========================================================================

  public setControlsEnabled(enabled: boolean): void {
    this.controller.controlsEnabled = enabled;
    if (!enabled) this.controller.clearKeys();
  }

  public requestPointerLock(): void {
    this.audio.unlock();
    this.controller.requestPointerLock();
  }

  public exitPointerLock(): void {
    this.controller.exitPointerLock();
  }

  public cycleCameraMode(): void {
    this.controller.cycleViewMode();
  }

  public setCameraMode(mode: CameraViewMode): void {
    this.controller.setViewMode(mode);
  }

  public setQuality(tier: QualityTier): void {
    this.atmosphere.setQuality(tier,this.perfGovernor.smartDrsEnabled);
    this.postProcessing.setQuality(tier,this.perfGovernor.smartDrsEnabled);
    this.npcManager.setQuality(tier);
    this.foliage.setQuality(tier);
    this.lake.setQuality(tier);
    this.perfGovernor.resetLevel(this.applyGovernorOutputs);
    this.callbacks.onQualityChange(tier);
  }

  public setSmartDrsEnabled(enabled: boolean): void {
    this.perfGovernor.setSmartDrsEnabled(enabled, this.applyGovernorOutputs);
    const tier=this.postProcessing.quality;
    this.atmosphere.setQuality(tier,enabled);
    this.postProcessing.setQuality(tier,enabled);
    this.pushHudNow();
  }

  public togglePerfProbe(): void {
    this.perfMonitor.setVisible(!this.perfMonitor.visible);
  }

  private applyGovernorOutputs = (): void => {
    this.postProcessing.setDrsScale(this.perfGovernor.drsScale);
    this.npcManager.setDrsCrowdScale(this.perfGovernor.crowdCapScale);
    this.foliage.setLeafDensityScale(this.perfGovernor.particleDensityScale);
  };

  public setAtmosphere(presetId: AtmospherePresetId): void {
    const cfg = this.atmosphere.applyPreset(presetId);
    this.textures.updateWindowEmissive(cfg.windowEmissive, cfg.isNight);
    this.lake.applyAtmosphere(cfg, this.atmosphere.sunDirection);
    this.postProcessing.applyAtmosphereTuning(cfg.id);
    this.updateLights();
    this.npcManager.setAtmosphere(cfg.id);
    this.callbacks.onAtmosphereChange(cfg.id);
  }

  public setVisitedLandmarks(ids: Set<string>): void {
    this.visitedIds = new Set(ids);
    this.beacons.setVisited(this.visitedIds);
  }

  public teleportToLandmark(id: string): void {
    const targetMode: CameraViewMode =
      this.controller.viewMode === 'drone' ? 'third_person' : this.controller.viewMode;

    if (id === 'wending_lobby') {
      const [ax, az] = this.wendingtangInterior.atriumCenter;
      const [lx, lz] = this.wendingtangInterior.librarianPos;
      this.controller.spawnAt([ax, 1.65, az], [lx, 3.0, lz], targetMode, 4.4, true);
      this.wendingtangInterior.setInteriorDetailVisible(true);
      this.npcManager.populateBubbleImmediate(ax, az, false);
      this.pushHudNow();
      return;
    }
    if (id === 'wending_3f') {
      const [ex, ey, ez] = this.wendingtangInterior.elevator3F;
      const [ax, az] = this.wendingtangInterior.atriumCenter;
      this.controller.spawnAt([ex, ey, ez], [ax, 9.5, az], targetMode, 4.4, true);
      this.wendingtangInterior.setInteriorDetailVisible(true);
      this.pushHudNow();
      return;
    }

    const lm = LANDMARKS.find((l) => l.id === id);
    if (lm) {
      this.controller.spawnAt(lm.teleportPos, lm.teleportLookAt, targetMode);
      this.lake.forceRefreshReflection();
      this.npcManager.populateBubbleImmediate(lm.teleportPos[0], lm.teleportPos[2], true);
      this.pushHudNow();
      return;
    }
    const extra = EXTRA_TELEPORTS.find((e) => e.id === id);
    if (extra) {
      this.controller.spawnAt(extra.teleportPos, extra.teleportLookAt, targetMode);
      this.lake.forceRefreshReflection();
      this.npcManager.populateBubbleImmediate(extra.teleportPos[0], extra.teleportPos[2], true);
      this.pushHudNow();
    }
  }

  public applyDebugView(viewId: DebugViewId, atmosphereOverride?: AtmospherePresetId): void {
    const cfg = DEBUG_VIEWS[viewId];
    if (!cfg) return;
    this.activeDebugViewId = viewId;
    this.perfSampleLogged = false;
    this.perfSampleStartElapsed = -1;
    this.perfSampleFrames = 0;

    // Reset overlays before setting up clean preset
    this.debugLockFocus = false;
    this.focusedNpc = null;
    this.fsm.isWeaponWheelOpen = false;
    this.callbacks.onWeaponWheelChange(false);
    this.setPhoneOpenState(false);

    const atmo = atmosphereOverride || cfg.defaultAtmosphere;
    if (atmo) this.setAtmosphere(atmo);

    if (cfg.cameraMode === 'third_person') {
      this.controller.spawnAt(cfg.position, cfg.lookAt, 'third_person', cfg.orbitDistance ?? 4.8);
    } else {
      this.controller.setCameraPose(cfg.position, cfg.lookAt, cfg.cameraMode ?? 'drone');
    }

    // Specialized live-world setup for the 5 mandatory v3 GTA verification presets!
    if (viewId === 'gta_crowd') {
      this.npcManager.populateBubbleImmediate(-310, -178, true);
      // Push any random crowd NPCs away from the camera lens behind player (-336, -191)
      for (const c of this.npcManager.crowdPool) {
        if (c.active && Math.hypot(c.x - -333, c.z - -189) < 8.5) {
          c.x += 16;
          c.z += 7;
        }
      }
      const zhang = this.npcManager.getNpcById('npc_zhang');
      if (zhang) {
        zhang.x = -324.5;
        zhang.z = -184.0;
        zhang.y = 0;
        zhang.heading = Math.atan2(-331 - zhang.x, -188.5 - zhang.z);
        this.focusedNpc = zhang;
        this.debugLockFocus = true;
      }
      // Place lively cyclists & walking students neatly along the sunlit boulevard (8m..24m ahead of player!)
      const crowdSpots: { x: number; z: number; state: 'bike' | 'walk' | 'run' | 'photo'; h: number }[] = [
        { x: -317, z: -187.5, state: 'bike', h: 1.2 },
        { x: -306, z: -175.5, state: 'bike', h: -1.9 },
        { x: -320, z: -178.5, state: 'walk', h: 1.2 },
        { x: -311, z: -184.5, state: 'run', h: 1.2 },
        { x: -301, z: -179.0, state: 'photo', h: 2.1 },
        { x: -314, z: -176.0, state: 'walk', h: 0.9 },
      ];
      crowdSpots.forEach((sp, i) => {
        const c = this.npcManager.crowdPool[i];
        if (!c) return;
        c.active = true;
        c.x = sp.x;
        c.z = sp.z;
        c.y = 0;
        c.heading = sp.h;
        c.state = sp.state;
        c.baseState = sp.state;
        c.archetype = sp.state === 'bike' ? 'cyclist' : sp.state === 'run' ? 'early_runner' : sp.state === 'photo' ? 'photographer' : 'couple';
        c.prop = sp.state === 'bike' ? 'bike' : sp.state === 'photo' ? 'phone' : sp.state === 'run' ? 'book' : 'none';
      });
      this.eventBus.emit('subtitle', {
        speaker: '保安队长张师傅',
        text: '欢迎来到兰州理工大学彭家坪校区！前面就是红柳广场和问鼎堂，晚上灯火全开更震撼！',
        speakerColor: '#60A5FA',
        duration: 18,
      });
    } else if (viewId === 'gta_phone') {
      this.npcManager.populateBubbleImmediate(-180, -126, true);
      // Clear immediate foreground around player (-202, -138) so Wendingtang & avatar are unobstructed!
      for (const c of this.npcManager.crowdPool) {
        if (c.active && Math.hypot(c.x - -204, c.z - -139) < 10.5) {
          c.x += 22;
          c.z += 9;
        }
      }
      // Place a couple of friendly students & cyclist nicely across the sunlit Wendingtang forecourt
      const plazaSpots: { x: number; z: number; state: 'bike' | 'walk' | 'photo'; h: number }[] = [
        { x: -186, z: -136, state: 'walk', h: 1.1 },
        { x: -178, z: -124, state: 'bike', h: 1.3 },
        { x: -189, z: -125, state: 'photo', h: 1.2 },
      ];
      plazaSpots.forEach((sp, i) => {
        const c = this.npcManager.crowdPool[i];
        if (!c) return;
        c.active = true;
        c.x = sp.x;
        c.z = sp.z;
        c.y = 0;
        c.heading = sp.h;
        c.state = sp.state;
        c.baseState = sp.state;
        c.prop = sp.state === 'bike' ? 'bike' : sp.state === 'photo' ? 'phone' : 'none';
      });
      this.setPhoneOpenState(true);
      this.eventBus.emit('subtitle', {
        speaker: '社团学妹小雨',
        text: '快看手机！微聊、拍立得与校园速达实时可用，背后问鼎堂和同学们都在同步流动！',
        speakerColor: '#F472B6',
        duration: 18,
      });
    } else if (viewId === 'combat_wheel') {
      this.npcManager.populateBubbleImmediate(-182, 340, false);
      const opp = this.arena.startChallenge('1v1', [-182, 340]);
      if (opp) {
        opp.x = -180.5;
        opp.z = 339.4;
        opp.heading = Math.atan2(-185 - opp.x, 341 - opp.z);
        opp.attackWindup = 0.38;
        this.combat.lockedTarget = opp;
      }
      this.fsm.transitionTo('COMBAT');
      this.fsm.isWeaponWheelOpen = true;
      this.callbacks.onWeaponWheelChange(true);
      this.eventBus.emit('subtitle', {
        speaker: '体院切磋队长阿杰',
        text: '按住 Tab 进入 0.25× 子弹时间道具轮盘！切换徒手、雪球、竞技水弹枪或篮球迎战！',
        speakerColor: '#EF4444',
        duration: 18,
      });
    } else if (viewId === 'vehicle_ginkgo') {
      // Seat player cleanly inside the Campus Electric Shuttle cruising down the golden Ginkgo Avenue aisle!
      const shuttle = this.vehicles.getVehicleById('veh_shuttle_ginkgo');
      if (shuttle) {
        shuttle.x = -12;
        shuttle.z = -237.8;
        shuttle.y = 0;
        shuttle.heading = Math.PI / 2; // Heading straight East down the golden ginkgo corridor!
        shuttle.speed = 9.5;
        shuttle.group.position.set(shuttle.x, shuttle.y, shuttle.z);
        shuttle.group.rotation.y = shuttle.heading;
        this.vehicles.enterVehicle(shuttle, this.controller.playerPosition);
      }
      const bike = this.vehicles.getVehicleById('veh_bike_ginkgo');
      if (bike) {
        bike.x = -2;
        bike.z = -240.2;
        bike.heading = Math.PI / 2 - 0.12;
        bike.group.position.set(bike.x, 0, bike.z);
        bike.group.rotation.y = bike.heading;
      }
      this.npcManager.populateBubbleImmediate(6, -238, true);
      this.controller.syncThirdPersonImmediate();
      this.eventBus.emit('subtitle', {
        speaker: '校园观光播报',
        text: '正驾驶校内电动摆渡车穿行深秋银杏林大道！按 H 鸣笛示意前方同学，按 Space 漂移甩尾！',
        speakerColor: '#FBBF24',
        duration: 18,
      });
    } else if (viewId === 'yihai_swim') {
      // Place player swimming right inside Yihai Lake facing NE toward Wendingtang reflection!
      this.controller.spawnAt([-302, -1.5, 246], [-145, 8.5, 45], 'third_person', 5.2, true);
      this.fsm.transitionTo('SWIM');
      this.avatar.setActionOverlay('swim');
      this.vfx.emitSwimRipple(-302, -0.35, 246, true);
      this.vfx.emitWaterSplash(-302, -0.35, 246, true);
      this.npcManager.populateBubbleImmediate(-276, 218, false);
      this.controller.syncThirdPersonImmediate();
      this.eventBus.emit('subtitle', {
        speaker: '摄影社学长陈默',
        text: '哇！在宜海湖里自由畅游，水面涟漪配黄昏问鼎堂倒影绝美！游到岸边按 Space 撑岸上岸！',
        speakerColor: '#38BDF8',
        duration: 18,
      });
    } else if (viewId === 'bench_gate') {
      this.npcManager.populateBubbleImmediate(-310, -178, true);
    } else if (viewId === 'bench_library_indoor') {
      const [ax, az] = this.wendingtangInterior.atriumCenter;
      const [lx, lz] = this.wendingtangInterior.librarianPos;
      this.wendingtangInterior.setInteriorDetailVisible(true);
      // Stand cleanly in the sunlit entrance vestibule looking INWARD across the oak reception desk, Librarian Li, study lamps & 3F gallery!
      this.controller.spawnAt([-55.8, 1.65, -81.3], [ax, 4.4, az], 'third_person', 3.6, true);
      void lx;
      void lz;
      this.npcManager.populateBubbleImmediate(ax, az, false);
    } else if (viewId === 'bench_ginkgo') {
      this.npcManager.populateBubbleImmediate(0, -238, true);
    } else if (viewId === 'bench_yihai') {
      this.lake.forceRefreshReflection();
      this.npcManager.populateBubbleImmediate(-274, 212, true);
    }

    this.lake.forceRefreshReflection();
    this.controller.controlsEnabled = true;
    this.callbacks.onForceDismissSplash();
    this.atmosphere.update(this.camera, this.controller.getFocusPosition());
    this.updateZoneCulling();
    this.updateLights();
    this.camera.updateMatrixWorld();
    this.projScreenMat.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.cameraFrustum.setFromProjectionMatrix(this.projScreenMat);
    this.npcManager.update(0.016, 1.0, this.controller.playerPosition, this.controller.playerHeading, 0, this.perfGovernor.npcShadowRange, this.wantedSystem.stars, this.cameraFrustum, this.fsm.isIndoorLibrary);
    this.foliage.update(this.clock.elapsedTime,this.fsm.isIndoorLibrary,this.camera);
    this.postProcessing.render();
    this.callbacks.onMinimapUpdate(this.controller.getFocusPosition().x, this.controller.getFocusPosition().z, this.controller.getHeadingRadians());
    this.pushHudNow();
  }

  private registerDebugApi(): void {
    window.__CAMPUS_DEBUG__ = {
      setView: (viewId, atmo) => this.applyDebugView(viewId, atmo),
      setAtmosphere: (preset) => {
        this.setAtmosphere(preset);
        this.postProcessing.render();
      },
      setQuality: (tier) => {
        this.setQuality(tier);
        this.postProcessing.render();
      },
      setCameraMode: (mode) => {
        this.setCameraMode(mode);
        this.postProcessing.render();
      },
      setCamera: (pos: Vec3, lookAt: Vec3, mode?: CameraViewMode) => {
        this.controller.setCameraPose(pos, lookAt, mode ?? 'drone');
        this.atmosphere.update(this.camera, this.controller.getFocusPosition());
        this.updateLights();
        this.postProcessing.render();
        this.pushHudNow();
      },
      teleport: (landmarkId) => this.teleportToLandmark(landmarkId),
      openCheckin: (landmarkId) => {
        const lm = LANDMARKS.find((l) => l.id === landmarkId);
        if (lm) this.callbacks.onOpenCheckinDebug?.(lm);
      },
      setTeleportMenuOpen: (open) => {
        this.callbacks.onSetTeleportOpenDebug?.(open);
      },
      dismissSplash: () => {
        this.controller.controlsEnabled = true;
        this.callbacks.onForceDismissSplash();
      },
      getStats: () => {
        const fp = this.controller.getFocusPosition();
        const npcStats = this.npcManager.getActiveStats();
        return {
          ready: this.sceneReady,
          atmosphere: this.atmosphere.currentPresetId,
          quality: this.postProcessing.quality,
          cameraMode: this.controller.viewMode,
          playerState: this.fsm.state,
          glbAvatarLoaded: this.avatar.isGlbLoaded,
          cameraPos: [
            Number(this.camera.position.x.toFixed(1)),
            Number(this.camera.position.y.toFixed(1)),
            Number(this.camera.position.z.toFixed(1)),
          ],
          playerPos: [
            Number(this.controller.playerPosition.x.toFixed(1)),
            Number(this.controller.playerPosition.y.toFixed(1)),
            Number(this.controller.playerPosition.z.toFixed(1)),
          ],
          zone: getZoneNameAt(fp.x, fp.z),
          visitedCount: this.visitedIds.size,
          avg3sFps: this.perfGovernor.getRolling3sFps(),
          drawCalls: this.postProcessing.lastSceneDrawCalls || this.renderer.info.render.calls,
          triangles: this.postProcessing.lastSceneTriangles || this.renderer.info.render.triangles,
          activeNpcs: npcStats.activeNpcs,
          tier0Npcs: npcStats.tier0Npcs,
          governorLevel: this.perfGovernor.governorLevel,
        };
      },
      listViews: () => Object.keys(DEBUG_VIEWS),
    };
  }

  private buildContextPrompts(): ContextPromptItem[] {
    if (this.controller.viewMode === 'drone') {
      return [{ key: 'Q/E', label: '无人机升降 · WASD 俯瞰全校', sublabel: '按 V 切换回第三人称' }];
    }

    const items: ContextPromptItem[] = [];
    const pos = this.controller.playerPosition;

    if (this.fsm.isPhoneOpen) return [{key:'B / F',label:'收起手机',sublabel:'WASD 慢走'}];
    if (this.fsm.state==='HIJACKING') {
      return [{key:'F',label:'取消上车',sublabel:'也可重新按方向键离开'}];
    }

    if (this.fsm.state === 'SWIM') {
      items.push({
        key: 'Space',
        label: this.swimming.lastWaterInfo.distToShore < 5.5 ? '撑岸爬上宜海湖岸' : '宜海畅游中（游近岸边可上岸）',
        sublabel: 'WASD 划水 · Shift 自由泳冲刺',
      });
      return items;
    }

    if (this.fsm.state === 'DRIVING' && this.vehicles.activeVehicle) {
      items.push({
        key: 'F',
        label: `离开 ${this.vehicles.activeVehicle.label}`,
        sublabel: this.vehicles.activeVehicle.spec.hint,
      });
      return items;
    }

    if (this.physicsProps.isNearLostCard(pos)) {
      items.push({ key: 'E', label: '拾取【林夕的遗失校园卡】', sublabel: '完成银杏林寻物支线' });
    }

    if (this.wendingtangInterior) {
      const e1 = this.wendingtangInterior.elevator1F;
      const e3 = this.wendingtangInterior.elevator3F;
      if (Math.hypot(pos.x - e1[0], pos.z - e1[2]) < 4.5 && pos.y < 6) {
        items.push({ key: 'E', label: '乘坐问鼎堂观光电梯 → 3F 阅览廊' });
      } else if (Math.hypot(pos.x - e3[0], pos.z - e3[2]) < 4.5 && pos.y > 7) {
        items.push({ key: 'E', label: '乘坐问鼎堂观光电梯 → 1F 大厅' });
      }
    }

    const nearPets = this.spatialGrid.queryRadius(pos.x, pos.z, 3.4, 'pet');
    if (nearPets.length > 0) {
      const pet = nearPets[0].ref as { name: string };
      items.push({ key: 'E', label: `摸头喂小鱼干 · ${pet.name}`, sublabel: '萌宠会摇尾陪你散步' });
    }

    const nearNpc = this.findNearestFriendlyNpc(5.2);
    if (nearNpc) {
      items.push({
        key: 'E / 右键',
        label: `互动 · ${nearNpc.name}`,
        sublabel: '按 E 快捷搭话 · 按住右键展开 GTA 聚焦菜单',
      });
    }

    const nearVeh = this.vehicles.findNearestVehicle(pos);
    const cyclist = this.vehicles.nearestCyclist(pos,nearVeh);
    if ((nearVeh || cyclist) && this.combat.canFight && !this.fsm.isIndoorLibrary) {
      const occupied=cyclist || nearVeh?.driver;
      items.unshift({key:'F', label:`${occupied?'拦停并接管':'驾驶'} · ${cyclist?'单车':nearVeh?.label}`,
        sublabel:occupied?'会引起校园保安注意':'再次按 F 下车'});
    }

    const bench = this.sandbox.findNearestBench(pos, 2.8);
    if (bench && this.fsm.state !== 'SIT') {
      items.push({ key: 'E', label: `就座小憩 · ${bench.label}` });
    }

    if (items.length === 0) {
      items.push({
        key: 'Tab / ↑',
        label: '校园开放世界漫游中',
        sublabel: '按住 Tab 子弹时间道具轮盘 · ↑/B 校园手机 · G 动作轮盘',
      });
    }
    return items;
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.postProcessing.setSize(w, h);
  };

  private pushHudNow(): void {
    const focus = this.controller.getFocusPosition();
    const nearLm =
      this.controller.viewMode === 'drone'
        ? null
        : this.beacons.findNearestInteractive(this.controller.playerPosition, 16);
    const npcStats = this.npcManager.getActiveStats();
    const nowSec = this.clock.elapsedTime;
    const veh = this.vehicles.activeVehicle;

    this.callbacks.onHudUpdate({
      playerX: focus.x,
      playerY: this.controller.viewMode === 'drone' ? this.camera.position.y : this.controller.playerPosition.y,
      playerZ: focus.z,
      headingRad: this.controller.getHeadingRadians(),
      zoneName: this.fsm.isIndoorLibrary
        ? this.controller.playerPosition.y > 7
          ? '问鼎堂 · 3F 阅览长廊'
          : '问鼎堂 · 1F 挑高中庭'
        : getZoneNameAt(focus.x, focus.z),
      viewMode: this.controller.viewMode,
      playerState: this.fsm.state,
      equippedTool: this.fsm.equippedTool,
      isAiming: this.fsm.isRightMouseHeld && !this.focusedNpc,
      isPointerLocked: this.controller.isPointerLocked,
      nearbyLandmark: nearLm,
      contextPrompts: this.buildContextPrompts(),
      vitals: { ...this.fsm.vitals },
      staminaBuffSec: Math.max(0, this.fsm.vitals.staminaBuffUntil - nowSec),
      cheats: { ...this.fsm.cheats },
      wanted: this.wantedSystem.getSnapshot(),
      combat: this.combat.getSnapshot(this.camera),
      arena: this.arena.getSnapshot(),
      delivery: this.vehicles.getDeliverySnapshot(this.controller.playerPosition),
      focusedNpc: this.focusedNpc,
      vehicleSpeedKmh: veh ? Math.round(Math.abs(veh.speed) * 3.6) : 0,
      vehicleLabel: veh ? veh.label : null,
      basketballScore: this.projectiles.basketballScore,
      activeQuestText: this.activeQuestText,
      fps: this.currentFps,
      telemetry: {
        currentFps: this.currentFps,
        avg3sFps: this.perfGovernor.getRolling3sFps(),
        frameTimeMs: this.perfGovernor.getRollingFrameMs(),
        drawCalls: this.postProcessing.lastSceneDrawCalls || this.renderer.info.render.calls,
        triangles: this.postProcessing.lastSceneTriangles || this.renderer.info.render.triangles,
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
        activeNpcs: npcStats.activeNpcs,
        tier0Npcs: npcStats.tier0Npcs,
        governorLevel: this.perfGovernor.governorLevel,
        drsScale: this.perfGovernor.drsScale,
        smartDrsEnabled: this.perfGovernor.smartDrsEnabled,
      },
    });
  }

  /**
   * Bidirectional Portal / Zone Culling between Wendingtang Interior & Campus Exterior:
   * - Exterior >35m from Wendingtang -> hides entire interiorDetailGroup + atrium light!
   * - Inside Wendingtang -> pauses falling ginkgo leaves, Yihai mirror reflection, far lamps & far outdoor NPCs!
   */
  private updateZoneCulling(): void {
    const pPos = this.controller.playerPosition;
    const isIndoor = this.collision.isInsideWendingtang(pPos.x, pPos.z);
    this.fsm.isIndoorLibrary = isIndoor;
    if (this.wendingtangInterior) {
      const [ax, az] = this.wendingtangInterior.atriumCenter;
      const distWdt = Math.hypot(pPos.x - ax, pPos.z - az);
      this.wendingtangInterior.setInteriorDetailVisible(isIndoor || distWdt < 35);
    }
  }

  private updateLights() {
    const intensity=this.atmosphere.currentConfig.lampIntensity;
    const quality=this.postProcessing.quality;
    // Reserve a slot for the atrium light to avoid a scene-wide shader recompile at the entrance.
    const slots=intensity<=0.04?1:quality==='ultra'?8:quality==='balanced'?4:2;
    this.furniture.updateLights(this.controller.getFocusPosition(),intensity,this.fsm.isIndoorLibrary,
      slots-Number(this.wendingtangInterior.interiorDetailGroup.visible));
  }

  private resumeFrameClock = () => {
    this.lastFrameStamp=this.fpsAccum=this.fpsFrames=0;
  };

  private async finishFirstFrame() {
    // compileAsync does not upload textures or run shadow and post-processing passes.
    // Let the first real frame finish on the GPU before enabling the start button.
    const gl=this.renderer.getContext() as WebGL2RenderingContext;
    const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    if (fence) {
      gl.flush();
      while (!this.disposed && gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED) {
        await new Promise(requestAnimationFrame);
      }
      gl.deleteSync(fence);
    }
    if (this.disposed) return;
    this.sceneReady=true;
    this.lastFrameStamp=0;
    this.clock.start();
    document.body.dataset.sceneReady='true';
    this.callbacks.onSceneReady();
    this.animFrameId=requestAnimationFrame(this.animate);
  }

  private animate = (stamp=performance.now()): void => {
    if (this.disposed) return;
    if (this.sceneReady) this.animFrameId = requestAnimationFrame(this.animate);

    const frameDt=this.lastFrameStamp ? Math.max(0,(stamp-this.lastFrameStamp)/1000) : 0;
    this.lastFrameStamp=stamp;
    this.clock.getDelta();
    const realDt = Math.min(frameDt,0.05);
    const elapsed = this.clock.elapsedTime;

    if (frameDt > 0) this.fpsFrames++;
    this.fpsAccum += frameDt;
    if (this.fpsAccum >= 0.45) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    // 1. Smart 60 FPS DRS Performance Governor
    this.perfGovernor.update(elapsed, frameDt, this.applyGovernorOutputs);

    // 2. Time-Scale & Vitals update (Hitstop / 0.25x Wheel / Perfect Dodge)
    const simDt = this.fsm.updateRealTime(realDt, elapsed, this.controller.isSprintingInput());

    // Maintain smooth golden-autumn cruise speed during vehicle_ginkgo showcase capture!
    if (this.activeDebugViewId === 'vehicle_ginkgo' && this.vehicles.activeVehicle && elapsed < 5.2) {
      if (this.vehicles.activeVehicle.x < 46) {
        this.vehicles.activeVehicle.speed = Math.max(this.vehicles.activeVehicle.speed, 8.6);
      }
    }

    // 3. Player, Vehicles, Parkour, Swim & Camera update
    this.vehicles.updateWorld(simDt,this.controller.playerPosition,this.atmosphere.currentConfig.isNight,
      this.perfGovernor.particleDensityScale,this.wantedSystem.shouldPursue(this.controller.playerPosition));
    this.controller.update(simDt, realDt, this.atmosphere.currentConfig.isNight);

    // Bidirectional Wendingtang Zone Culling + Librarian Li indoor noise shush
    this.updateZoneCulling();
    const pPos = this.controller.playerPosition;
    const isIndoor = this.fsm.isIndoorLibrary;
    if (this.indoorNoiseCooldown > 0) this.indoorNoiseCooldown -= realDt;
    if (isIndoor && this.controller.currentSpeed > 9.0 && this.indoorNoiseCooldown <= 0) {
      this.indoorNoiseCooldown = 7.5;
      this.eventBus.emit('crime', { type: 'indoor_noise', x: pPos.x, z: pPos.z, severity: 0.5 });
    }

    // Compute camera frustum once per frame (reused scratch Matrix4 -> zero GC!)
    this.camera.updateMatrixWorld();
    this.projScreenMat.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.cameraFrustum.setFromProjectionMatrix(this.projScreenMat);

    // 4. Living NPC Ecosystem (with 65m/Frustum Culling & Indoor Sleep!), Pets, Wanted, Combat, Arena & Props
    this.npcManager.update(
      simDt,
      elapsed,
      pPos,
      this.controller.playerHeading,
      this.controller.currentSpeed,
      this.perfGovernor.npcShadowRange,
      this.wantedSystem.shouldPursue(pPos)?this.wantedSystem.stars:0,
      this.cameraFrustum,
      isIndoor
    );
    this.petsManager.update(simDt, pPos);
    this.wantedSystem.update(simDt, pPos, this.fsm.cheats.invincible);
    this.combat.update(simDt, pPos, this.perfGovernor.particleDensityScale);
    this.projectiles.update(simDt, (npc, dmg, heavy, dx, dz) => {
      this.combat.applyDamageToNpc(npc, dmg, heavy, dx, dz, this.perfGovernor.particleDensityScale);
    });
    this.arena.update(pPos.x, pPos.z);
    this.physicsProps.update(
      simDt,
      elapsed,
      pPos,
      this.controller.currentVelX,
      this.controller.currentVelZ,
      this.fsm.state === 'DRIVING'
    );
    this.vfx.update(simDt);

    // Su Qing acoustic folk guitar proximity ambience in the Ginkgo Grove!
    const suqing = this.npcManager.getNpcById('npc_suqing');
    if (suqing && !isIndoor) {
      this.audio.updateGuitarAmbience(Math.hypot(pPos.x - suqing.x, pPos.z - suqing.z), realDt);
    }

    // 5. Atmosphere, water, foliage, beacons and lights
    const focus = this.controller.getFocusPosition();
    this.atmosphere.update(this.camera, focus);
    this.lake.update(elapsed, isIndoor, this.perfGovernor.governorLevel >= 2);
    this.foliage.update(elapsed, isIndoor,this.camera);
    this.beacons.update(elapsed);
    this.updateLights();

    this.postProcessing.render();

    if (!this.sceneReady) {
      this.lake.group.traverse(node => { node.frustumCulled = true; });
      void this.finishFirstFrame();
      return;
    }

    // Zero-React-render F3 Performance Monitor (500ms DOM update!)
    this.perfMonitor.recordFrame(frameDt, elapsed, () => {
      const npcStats = this.npcManager.getActiveStats();
      const fpsVal = this.perfGovernor.getRolling3sFps();
      const msVal = this.perfGovernor.getRollingFrameMs();
      return {
        fps: fpsVal,
        frameTimeMs: msVal,
        p95Ms: this.perfGovernor.getP95FrameMs(),
        drawCalls: this.postProcessing.lastSceneDrawCalls || this.renderer.info.render.calls,
        triangles: this.postProcessing.lastSceneTriangles || this.renderer.info.render.triangles,
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
        activeNpcs: npcStats.activeNpcs,
        tier0Npcs: npcStats.tier0Npcs,
        dpr: this.renderer.getPixelRatio() * (this.postProcessing.quality==='balanced'?this.perfGovernor.drsScale:1),
        drsScale: this.perfGovernor.drsScale,
        qualityLabel: this.postProcessing.quality.toUpperCase(),
        zoneCullLabel: isIndoor ? '室内剔除' : this.wendingtangInterior.interiorDetailGroup.visible ? '近图书馆' : '室外剔除',
      };
    });

    // Direct Canvas Minimap update at ~15Hz (ZERO React re-render!)
    if (elapsed - this.lastMinimapPush > 0.065) {
      this.lastMinimapPush = elapsed;
      this.callbacks.onMinimapUpdate(focus.x, focus.z, this.controller.getHeadingRadians());
    }

    // Throttled React HUD sync (~6.5Hz instead of 60Hz/15Hz -> slashes React reconciliation cost!)
    if (elapsed - this.lastHudPush > 0.15) {
      this.lastHudPush = elapsed;
      this.pushHudNow();
    }

    // Automatic 3-second steady-state console performance telemetry logger (starts after 1.2s shader warmup!)
    if (this.activeDebugViewId && !this.perfSampleLogged && elapsed >= 1.2) {
      if (this.perfSampleStartElapsed < 0) {
        this.perfSampleStartElapsed = elapsed;
        this.perfSampleFrames = 0;
      } else {
        this.perfSampleFrames++;
      }
      const sampleDur = elapsed - this.perfSampleStartElapsed;
      if (sampleDur >= 3.0) {
        this.perfSampleLogged = true;
        const npcStats = this.npcManager.getActiveStats();
        const result = {
          viewId: this.activeDebugViewId,
          avg3sFps: Math.round(this.perfSampleFrames / sampleDur),
          frameTimeMs: Number(((sampleDur / Math.max(1, this.perfSampleFrames)) * 1000).toFixed(1)),
          drawCalls: this.postProcessing.lastSceneDrawCalls || this.renderer.info.render.calls,
          triangles: this.postProcessing.lastSceneTriangles || this.renderer.info.render.triangles,
          geometries: this.renderer.info.memory.geometries,
          textures: this.renderer.info.memory.textures,
          activeNpcs: npcStats.activeNpcs,
          tier0Npcs: npcStats.tier0Npcs,
          governorLevel: this.perfGovernor.governorLevel,
        };
        window.__CAMPUS_PERF_3S__ = result;
        const logLine = `[CAMPUS_PERF_3S] view=${result.viewId} avg3sFPS=${result.avg3sFps} frameMs=${result.frameTimeMs} drawCalls=${result.drawCalls} triangles=${result.triangles} geo=${result.geometries} tex=${result.textures} activeNPCs=${result.activeNpcs} tier0NPCs=${result.tier0Npcs}`;
        document.body.dataset.perf3s = JSON.stringify(result);
        document.body.dataset.campusPerf3s = logLine;
        console.info(logLine);
        this.pushHudNow();
      }
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.animFrameId);
    document.removeEventListener('visibilitychange',this.resumeFrameClock);
    window.removeEventListener('resize', this.handleResize);
    // Cleanly dispose GPU textures, BVH trees, composer & WebGL renderer!
    this.perfMonitor.dispose();
    this.bvhRaycaster.dispose();
    this.textures.dispose();
    this.controller.dispose();
    this.avatar.dispose();
    this.audio.dispose();
    this.vehicles.dispose();
    this.npcManager.renderer.characters.dispose();
    this.faces.dispose();
    disposeCharacterAssets();
    this.atmosphere.dispose();
    this.postProcessing.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
    delete window.__CAMPUS_DEBUG__;
  }
}
