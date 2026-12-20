import {
  ATMOSPHERE_PRESETS,
  DEBUG_VIEWS,
  type AtmospherePresetId,
  type DebugViewId,
  type Vec3,
} from '../data/campusData';
import type { CameraViewMode } from '../controls/PlayerController';
import type { PlayerMainState } from '../core/PlayerStateMachine';
import type { QualityTier } from './AtmosphereManager';

export interface CampusPerfSampleResult {
  viewId: string;
  avg3sFps: number;
  frameTimeMs?: number;
  drawCalls: number;
  triangles: number;
  geometries?: number;
  textures?: number;
  activeNpcs: number;
  tier0Npcs: number;
  governorLevel: number;
}

export interface CampusDebugHandle {
  setView: (viewId: DebugViewId, atmosphere?: AtmospherePresetId) => void;
  setAtmosphere: (preset: AtmospherePresetId) => void;
  setQuality: (tier: QualityTier) => void;
  setCameraMode: (mode: CameraViewMode) => void;
  setCamera: (pos: Vec3, lookAt: Vec3, mode?: CameraViewMode) => void;
  teleport: (landmarkId: string) => void;
  openCheckin: (landmarkId: string) => void;
  setTeleportMenuOpen: (open: boolean) => void;
  dismissSplash: () => void;
  getStats: () => {
    ready: boolean;
    atmosphere: AtmospherePresetId;
    quality: QualityTier;
    cameraMode: CameraViewMode;
    playerState: PlayerMainState;
    glbAvatarLoaded: boolean;
    cameraPos: Vec3;
    playerPos: Vec3;
    zone: string;
    visitedCount: number;
    avg3sFps: number;
    drawCalls: number;
    triangles: number;
    activeNpcs: number;
    tier0Npcs: number;
    governorLevel: number;
  };
  listViews: () => string[];
}

declare global {
  interface Window {
    __CAMPUS_DEBUG__?: CampusDebugHandle;
    __CAMPUS_PERF_3S__?: CampusPerfSampleResult;
  }
}

export interface ParsedDebugParams {
  debugView: DebugViewId | null;
  atmosphere: AtmospherePresetId | null;
  quality: QualityTier | null;
  skipSplash: boolean;
}

export function parseDebugUrlParams(): ParsedDebugParams {
  const params = new URLSearchParams(window.location.search);
  const rawView = params.get('debugView') as DebugViewId | null;
  const rawTime = params.get('time') as AtmospherePresetId | null;
  const rawQuality = params.get('quality') as QualityTier | null;

  const debugView = rawView && rawView in DEBUG_VIEWS ? rawView : null;
  const atmosphere = rawTime && rawTime in ATMOSPHERE_PRESETS ? rawTime : null;
  const quality =
    rawQuality === 'ultra' || rawQuality === 'balanced' || rawQuality === 'fast'
      ? rawQuality
      : null;
  const skipSplash = Boolean(debugView || params.get('skipSplash') === '1');

  return { debugView, atmosphere, quality, skipSplash };
}
