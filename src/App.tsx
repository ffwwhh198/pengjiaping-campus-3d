import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PromptNoticeEvent, SubtitleEvent } from './core/EventBus';
import type { EquippedToolId, PlayerCheats } from './core/PlayerStateMachine';
import { LANDMARKS, PLAYER_SPAWN, type AtmospherePresetId, type LandmarkInfo } from './data/campusData';
import type { NamedNpcProfile } from './npc/NpcTypes';
import type { EmoteId } from './player/SandboxActions';
import type { QualityTier } from './scene/AtmosphereManager';
import { CampusApp, type HudSnapshot } from './scene/CampusApp';
import { CelebrationBanner } from './ui/CelebrationBanner';
import { CheckinModal } from './ui/CheckinModal';
import { CrosshairAndPrompt } from './ui/CrosshairAndPrompt';
import { Minimap, type MinimapHandle } from './ui/Minimap';
import { SplashScreen } from './ui/SplashScreen';
import { TeleportMenu } from './ui/TeleportMenu';
import { TopRightHud } from './ui/TopRightHud';
import { CinemaSubtitles } from './ui/gta/CinemaSubtitles';
import { CombatHudOverlay } from './ui/gta/CombatHudOverlay';
import { EmoteWheel } from './ui/gta/EmoteWheel';
import { NpcFocusMenu, type FocusMenuAction } from './ui/gta/NpcFocusMenu';
import { LutTriviaWidget } from './ui/gta/QuestMiniWidgets';
import { RadialToolWheel } from './ui/gta/RadialToolWheel';
import { SmartphoneOverlay, type PhoneAppId } from './ui/gta/SmartphoneOverlay';
import { TopLeftPromptBox } from './ui/gta/TopLeftPromptBox';
import { WantedStarsHud } from './ui/gta/WantedStarsHud';

export function App() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<CampusApp | null>(null);
  const minimapRef = useRef<MinimapHandle | null>(null);

  const [showSplash, setShowSplash] = useState(true);
  const [sceneReady,setSceneReady] = useState(false);
  const [atmosphere, setAtmosphere] = useState<AtmospherePresetId>('sunset');
  const [quality, setQuality] = useState<QualityTier>('balanced');
  const [smartDrsEnabled, setSmartDrsEnabled] = useState(true);
  const [visitedIds, setVisitedIds] = useState<Set<string>>(() => new Set());
  const [activeCheckin, setActiveCheckin] = useState<LandmarkInfo | null>(null);
  const [showTeleport, setShowTeleport] = useState(false);
  const [showCelebration, setShowCelebration] = useState(false);
  const celebratedRef = useRef(false);

  // v3 GTA Overlays
  const [subtitle, setSubtitle] = useState<SubtitleEvent | null>(null);
  const [notice, setNotice] = useState<PromptNoticeEvent | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneInitApp, setPhoneInitApp] = useState<PhoneAppId>('home');
  const [phoneChatNpcId, setPhoneChatNpcId] = useState<string | undefined>(undefined);
  const [weaponWheelOpen, setWeaponWheelOpen] = useState(false);
  const [emoteWheelOpen, setEmoteWheelOpen] = useState(false);
  const [triviaOpen, setTriviaOpen] = useState(false);
  const [showFpsBadge, setShowFpsBadge] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(false);

  const subTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const [hud, setHud] = useState<HudSnapshot>({
    playerX: PLAYER_SPAWN.position[0],
    playerY: 0,
    playerZ: PLAYER_SPAWN.position[2],
    headingRad: 1.2,
    zoneName: '彭家坪校区西门',
    viewMode: 'third_person',
    playerState: 'WALK',
    equippedTool: 'fists',
    isAiming: false,
    isPointerLocked: false,
    nearbyLandmark: null,
    contextPrompts: [],
    vitals: {
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      staminaBuffUntil: 0,
      throwableAmmo: 15,
      blasterAmmo: 40,
    },
    staminaBuffSec: 0,
    cheats: { superJump: false, flashSprint: false, invincible: false },
    wanted: {
      stars: 0,
      isCoolingDown: false,
      cooldownRemaining: 0,
      inSafeZoneLabel: null,
      lectureRemaining: 0,
    },
    combat: {
      comboCount: 0,
      isGuarding: false,
      isDodging: false,
      chargeRatio: 0,
      lockedTarget: null,
    },
    arena: { mode: 'none', active: false, wave: 0, totalWaves: 1, opponentName: '' },
    delivery: { active: false, timeRemaining: 0, distMeters: 0, destinationLabel: '舒卷楼入口' },
    focusedNpc: null,
    vehicleSpeedKmh: 0,
    vehicleLabel: null,
    basketballScore: 0,
    activeQuestText: null,
    fps: 60,
    telemetry: {
      currentFps: 60,
      avg3sFps: 60,
      frameTimeMs: 16.6,
      drawCalls: 110,
      triangles: 0,
      geometries: 0,
      textures: 0,
      activeNpcs: 0,
      tier0Npcs: 0,
      governorLevel: 0,
      drsScale: 1.0,
      smartDrsEnabled: true,
    },
  });

  const handleCheckinTrigger = useCallback((landmark: LandmarkInfo) => {
    appRef.current?.exitPointerLock();
    appRef.current?.setControlsEnabled(false);
    setActiveCheckin(landmark);
    setVisitedIds((prev) => {
      const next = new Set(prev);
      next.add(landmark.id);
      appRef.current?.setVisitedLandmarks(next);
      if (next.size === LANDMARKS.length && !celebratedRef.current) {
        celebratedRef.current = true;
        setShowCelebration(true);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const app = new CampusApp(el, {
      onHudUpdate: (snap) => setHud(snap),
      onMinimapUpdate: (x, z, h) => minimapRef.current?.updatePose(x, z, h),
      onSubtitle: (sub) => {
        setSubtitle(sub);
        if (subTimerRef.current) window.clearTimeout(subTimerRef.current);
        subTimerRef.current = window.setTimeout(() => setSubtitle(null), (sub.duration ?? 3.8) * 1000);
      },
      onNotice: (n) => {
        setNotice(n);
        if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = window.setTimeout(() => setNotice(null), (n.duration ?? 3.2) * 1000);
      },
      onInteractLandmark: (lm) => handleCheckinTrigger(lm),
      onToggleTeleport: () => {
        setShowTeleport((open) => {
          const next = !open;
          if (next) {
            appRef.current?.exitPointerLock();
            appRef.current?.setControlsEnabled(false);
          } else {
            appRef.current?.setControlsEnabled(true);
          }
          return next;
        });
      },
      onTogglePhone: (forceOpen, initApp, chatNpcId) => {
        if (initApp) setPhoneInitApp(initApp);
        setPhoneChatNpcId(chatNpcId);
        setPhoneOpen(!!forceOpen);
      },
      onWeaponWheelChange: (open) => setWeaponWheelOpen(open),
      onToggleEmoteWheel: setEmoteWheelOpen,
      onOpenTrivia: () => setTriviaOpen(true),
      onAtmosphereChange: (preset) => setAtmosphere(preset),
      onQualityChange: (tier) => setQuality(tier),
      onSceneReady: () => setSceneReady(true),
      onForceDismissSplash: () => setShowSplash(false),
      onOpenCheckinDebug: (lm) => handleCheckinTrigger(lm),
      onSetTeleportOpenDebug: (open) => {
        setShowTeleport(open);
        appRef.current?.setControlsEnabled(!open);
      },
    });
    appRef.current = app;

    return () => {
      if (subTimerRef.current) window.clearTimeout(subTimerRef.current);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      app.dispose();
      appRef.current = null;
    };
  }, [handleCheckinTrigger]);

  const handleStartCampus = () => {
    setShowSplash(false);
    appRef.current?.setControlsEnabled(true);
    appRef.current?.requestPointerLock();
  };

  const handleSelectAtmosphere = (id: AtmospherePresetId) => appRef.current?.setAtmosphere(id);
  const handleSelectQuality = (tier: QualityTier) => appRef.current?.setQuality(tier);
  const handleToggleSmartDrs = () => {
    setSmartDrsEnabled((prev) => {
      const next = !prev;
      appRef.current?.setSmartDrsEnabled(next);
      return next;
    });
  };
  const handleTogglePerfProbe = () => appRef.current?.togglePerfProbe();
  const handleCycleViewMode = () => appRef.current?.cycleCameraMode();

  const handleOpenTeleport = () => {
    appRef.current?.exitPointerLock();
    appRef.current?.setControlsEnabled(false);
    setShowTeleport(true);
  };

  const handleCloseTeleport = () => {
    setShowTeleport(false);
    appRef.current?.setControlsEnabled(true);
  };

  const handleTeleportSelect = (id: string) => {
    setShowTeleport(false);
    appRef.current?.teleportToLandmark(id);
    appRef.current?.setControlsEnabled(true);
  };

  const handleCloseCheckin = () => {
    setActiveCheckin(null);
    appRef.current?.setControlsEnabled(true);
  };

  const handleTogglePhoneBtn = () => {
    appRef.current?.setPhoneOpenState(!phoneOpen);
  };

  const handleFocusSelect = (action: FocusMenuAction) => {
    appRef.current?.executeFocusAction(action);
  };

  const handleSelectTool = (tool: EquippedToolId) => {
    appRef.current?.selectTool(tool);
  };

  const handleSelectEmote = (emote: EmoteId) => {
    appRef.current?.triggerEmote(emote);
  };

  const handleCallNpc = (npc: NamedNpcProfile) => {
    appRef.current?.callNamedNpc(npc);
  };

  const handleToggleCheat = (key: keyof PlayerCheats) => {
    appRef.current?.toggleCheat(key);
  };

  const handleToggleVoice = () => {
    setVoiceEnabled((v) => {
      const next = !v;
      appRef.current?.setVoiceSpeechEnabled(next);
      return next;
    });
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950">
      {/* Paint the HUD during loading without enabling clicks or keyboard focus. */}
      <div className="w-full h-full" {...(showSplash ? { inert: '' } : {})}>
        <div ref={containerRef} className="w-full h-full" />
        <div className="fixed inset-x-0 top-0 pointer-events-none z-20 p-4 flex justify-between items-start">
          <TopLeftPromptBox
            contextPrompts={hud.contextPrompts}
            notice={notice}
            playerState={hud.playerState}
            staminaBuffSec={hud.staminaBuffSec}
            delivery={hud.delivery}
            activeQuestText={hud.activeQuestText}
            vehicleSpeedKmh={hud.vehicleSpeedKmh}
            vehicleLabel={hud.vehicleLabel}
          />

          <div className="flex flex-col items-end gap-2">
            <TopRightHud
              zoneName={hud.zoneName}
              visitedCount={visitedIds.size}
              atmosphere={atmosphere}
              quality={quality}
              smartDrsEnabled={smartDrsEnabled}
              viewMode={hud.viewMode}
              altitude={hud.playerY}
              telemetry={hud.telemetry}
              showFpsBadge={showFpsBadge}
              onSelectAtmosphere={handleSelectAtmosphere}
              onSelectQuality={handleSelectQuality}
              onToggleSmartDrs={handleToggleSmartDrs}
              onCycleViewMode={handleCycleViewMode}
              onOpenTeleport={handleOpenTeleport}
              onTogglePhone={handleTogglePhoneBtn}
            />
            <WantedStarsHud wanted={hud.wanted} />
          </div>
        </div>
        <div className="fixed left-4 bottom-4 z-20 pointer-events-none">
          <Minimap
            ref={minimapRef}
            visitedIds={visitedIds}
            onOpenTeleport={handleOpenTeleport}
          />
        </div>

        <CombatHudOverlay
          combat={hud.combat}
          arena={hud.arena}
          vitals={hud.vitals}
          equippedTool={hud.equippedTool}
          isAiming={hud.isAiming}
          basketballScore={hud.basketballScore}
        />
        {!activeCheckin && !showTeleport && (
          <CrosshairAndPrompt
            nearbyLandmark={hud.nearbyLandmark}
            visitedIds={visitedIds}
            viewMode={hud.viewMode}
            playerState={hud.playerState}
            isPointerLocked={hud.isPointerLocked}
            onTriggerCheckin={handleCheckinTrigger}
          />
        )}
      </div>

      {/* Zero-Interrupt Cinema Subtitles */}
      {!showSplash && <CinemaSubtitles subtitle={subtitle} />}

      {/* Right-Click Friendly NPC GTA Focus Menu (hidden if Smartphone is open) */}
      {!showSplash && !phoneOpen && (
        <NpcFocusMenu target={hud.focusedNpc} onSelect={handleFocusSelect} />
      )}

      {/* Bottom-Right Live Campus Smartphone (ArrowUp / B — never pauses 3D world!) */}
      {!showSplash && (
        <SmartphoneOverlay
          faces={appRef.current?.faces}
          open={phoneOpen}
          initialApp={phoneInitApp}
          initialChatNpcId={phoneChatNpcId}
          atmosphere={atmosphere}
          quality={quality}
          smartDrsEnabled={smartDrsEnabled}
          cheats={hud.cheats}
          showFpsBadge={showFpsBadge}
          voiceEnabled={voiceEnabled}
          onClose={() => {
            appRef.current?.setPhoneOpenState(false);
          }}
          onCallNpc={handleCallNpc}
          onSummonNpc={(id) => appRef.current?.summonNpcById(id)}
          onTeleport={(dest) => appRef.current?.teleportToLandmark(dest)}
          onSetAtmosphere={handleSelectAtmosphere}
          onSetQuality={handleSelectQuality}
          onToggleSmartDrs={handleToggleSmartDrs}
          onTogglePerfProbe={handleTogglePerfProbe}
          onToggleCheat={handleToggleCheat}
          onClearStars={() => appRef.current?.clearWantedStars()}
          onToggleFpsBadge={() => setShowFpsBadge((s) => !s)}
          onToggleVoice={handleToggleVoice}
          onCapturePhoto={(css) => appRef.current?.captureSnapmaticPhoto(css) || null}
        />
      )}

      {/* Hold Tab 0.25x Bullet-Time GTA Radial Tool Wheel */}
      {!showSplash && (
        <RadialToolWheel
          open={weaponWheelOpen}
          equipped={hud.equippedTool}
          throwableAmmo={hud.vitals.throwableAmmo}
          blasterAmmo={hud.vitals.blasterAmmo}
          onSelect={handleSelectTool}
        />
      )}

      {/* G Key 6-Slot Emote Radial Wheel */}
      {!showSplash && (
        <EmoteWheel
          open={emoteWheelOpen}
          onSelect={handleSelectEmote}
          onClose={() => appRef.current?.setEmoteWheelOpenState(false)}
        />
      )}

      {/* Zhao Ming 3-Question LUT Trivia Pop-In */}
      {!showSplash && (
        <LutTriviaWidget
          open={triviaOpen}
          onComplete={(score) => {
            setTriviaOpen(false);
            appRef.current?.completeTrivia(score);
          }}
          onClose={() => setTriviaOpen(false)}
        />
      )}

      {activeCheckin && (
        <CheckinModal
          landmark={activeCheckin}
          visitedCount={visitedIds.size}
          onClose={handleCloseCheckin}
        />
      )}

      {showTeleport && (
        <TeleportMenu
          visitedIds={visitedIds}
          onSelect={handleTeleportSelect}
          onClose={handleCloseTeleport}
        />
      )}

      {showCelebration && <CelebrationBanner onDismiss={() => setShowCelebration(false)} />}

      {showSplash && <SplashScreen ready={sceneReady} onStart={handleStartCampus} />}
    </div>
  );
}

export default App;
