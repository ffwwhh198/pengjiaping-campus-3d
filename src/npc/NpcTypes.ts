import type { AtmospherePresetId, Vec2 } from '../data/campusData';
import type { Reaction } from '../animation/StrikeMotion';
import type { BaseVehicle } from '../vehicles/BaseVehicle';
import type { VehicleHijackSystem } from '../vehicles/VehicleHijackSystem';

export type CrowdArchetype =
  | 'named'
  | 'early_runner'
  | 'couple'
  | 'cyclist'
  | 'jogger'
  | 'security'
  | 'sweeper'
  | 'photographer'
  | 'athlete';

export type NpcPropType = 'none' | 'book' | 'guitar' | 'broom' | 'phone' | 'bike' | 'baton' | 'camera' | 'tray' | 'flyer';

export type NpcBehaviorState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'bike'
  | 'jog'
  | 'sweep'
  | 'guitar'
  | 'photo'
  | 'follow'
  | 'flee'
  | 'retake'
  | 'report'
  | 'spectate'
  | 'combat'
  | 'pursue'
  | 'hit_stagger'
  | 'knocked_down'
  | 'pose'
  | 'dance'
  | 'lecture';

export interface NpcOutfitPalette {
  skin: string;
  hair: string;
  top: string;
  bottom: string;
  accent: string;
  heightScale: number;
}

export interface NamedNpcProfile {
  id: string;
  name: string;
  role: string;
  locationLabel: string;
  homePos: Vec2;
  homeY?: number;
  homeHeading: number;
  defaultBehavior: NpcBehaviorState;
  prop: NpcPropType;
  outfit: NpcOutfitPalette;
  speakerColor: string;
  aggressiveOnProvoke?: boolean;
  isSecurity?: boolean;
  questId?: string;
  questTitle?: string;
  greetings: Record<AtmospherePresetId, string>;
  friendlyChats: string[];
  provokeReplies: string[];
  phoneCallLine: string;
  weChatReplies: string[];
}

export interface NpcEntity {
  ride?: BaseVehicle | null;
  stolenRide?: BaseVehicle | null;
  scripted?: VehicleHijackSystem | null;
  temperament?: 'timid' | 'angry' | 'security';
  id: string;
  poolIndex: number;
  active: boolean;
  isNamed: boolean;
  profile?: NamedNpcProfile;
  archetype: CrowdArchetype;
  name: string;
  speakerColor: string;
  prop: NpcPropType;
  outfit: NpcOutfitPalette;

  // Transform & kinematics
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  headLookYaw: number;
  speed: number;
  animPhase: number;

  // LOD (0: <25m full+shadow, 1: 25-60m half-rate, 2: >60m light)
  lodTier: 0 | 1 | 2;
  distToPlayer: number;

  // AI & Route
  state: NpcBehaviorState;
  baseState: NpcBehaviorState;
  waypointPath: Vec2[];
  waypointIndex: number;
  waypointDir: 1 | -1;
  stateTimer: number;
  stareTimer: number;
  barkCooldown: number;
  speechTimer?: number;
  partnerId?: string;

  // Combat stats
  hp: number;
  maxHp: number;
  isHostile: boolean;
  attackWindup: number; // >0 shows yellow telegraph flash before strike!
  attackCooldown: number;
  blocking: boolean;
  hitFlashTimer: number;
  followThrough?: number;
  reaction?: Reaction;
  reactionDuration?: number;
  reactionTime?: number;
  pushX?: number;
  pushZ?: number;
  liftSpeed?: number;
  isArenaOpponent?: boolean;
}
