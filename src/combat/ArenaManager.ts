import type { EventBus } from '../core/EventBus';
import type { NpcPopulationManager } from '../npc/NpcPopulationManager';
import type { NpcEntity } from '../npc/NpcTypes';

export type ArenaMode = 'none' | '1v1' | '1v3';

export interface ArenaSnapshot {
  mode: ArenaMode;
  active: boolean;
  wave: number;
  totalWaves: number;
  opponentName: string;
}

/**
 * West Track Stadium Sparring Arena Manager (Hosted by Captain Ah Jie):
 * - Mode 1: 1v1 Single Duel with Captain Ah Jie
 * - Mode 2: 1v3 Gauntlet Tournament (3 successive varsity athletes + Ah Jie finale!)
 * - Automatically arranges cheering & filming spectator ring without triggering Campus Wanted Stars.
 */
export class ArenaManager {
  public mode: ArenaMode = 'none';
  public active = false;
  public wave = 0;
  public totalWaves = 1;
  public currentOpponent: NpcEntity | null = null;

  private npcManager: NpcPopulationManager;
  private eventBus: EventBus;
  private arenaCenter: [number, number] = [-182, 340];

  constructor(npcManager: NpcPopulationManager, eventBus: EventBus) {
    this.npcManager = npcManager;
    this.eventBus = eventBus;
  }

  public startChallenge(mode: '1v1' | '1v3', center?: [number, number]): NpcEntity | null {
    this.mode = mode;
    this.active = true;
    this.wave = 1;
    this.totalWaves = mode === '1v3' ? 3 : 1;
    if (center) this.arenaCenter = center;

    // Arrange cheering spectator semicircle around the track arena
    this.npcManager.arrangeArenaSpectators(this.arenaCenter[0], this.arenaCenter[1]);
    const opp = this.spawnWaveOpponent(1);

    this.eventBus.emit('notice', {
      title: mode === '1v1' ? '🥊 田径场 1v1 切磋赛开始！' : '🏆 田径场 1v3 车轮切磋赛 · 第 1/3 场',
      body: '左键四连击 / 长按破防 / Q 完美弹反 / Ctrl 或 Alt 闪避',
      duration: 4.5,
    });
    this.eventBus.emit('subtitle', {
      speaker: '体院切磋队长阿杰',
      text:
        mode === '1v1'
          ? '来吧同学！田径场切磋不算违纪，让我看看你的连招和 Q 键弹反！'
          : '1v3 车轮战正式开打！先过我们体院两位师弟这关，最后我亲自上场！',
      speakerColor: '#EF4444',
      duration: 4.2,
    });

    return opp;
  }

  private spawnWaveOpponent(waveNum: number): NpcEntity | null {
    const ajie = this.npcManager.getNpcById('npc_ajie');
    const useAjie = this.mode === '1v1' || waveNum === 3;

    let opp: NpcEntity | undefined;
    if (useAjie && ajie) {
      opp = ajie;
    } else {
      opp = this.npcManager.crowdPool.find((c) => !c.active) || this.npcManager.crowdPool[this.npcManager.crowdPool.length - 1];
      if (opp) {
        opp.active = true;
        opp.archetype = 'athlete';
        opp.name = waveNum === 1 ? '体院散打社 · 小虎' : '体院搏击队 · 铁柱';
        opp.speakerColor = '#FB7185';
        opp.prop = 'none';
        opp.outfit = {
          skin: '#E4B898',
          hair: '#1A1A1E',
          top: waveNum === 1 ? '#DC2626' : '#EA580C',
          bottom: '#18181B',
          accent: '#FACC15',
          heightScale: 1.07,
        };
      }
    }

    if (!opp) return null;
    opp.x = this.arenaCenter[0] + 3.4;
    opp.z = this.arenaCenter[1] - 1.2;
    opp.y = 0;
    opp.hp = useAjie ? 120 : 85;
    opp.maxHp = opp.hp;
    opp.isHostile = true;
    opp.isArenaOpponent = true;
    opp.state = 'combat';
    opp.baseState = opp.profile?.defaultBehavior ?? 'idle';
    opp.reactionTime = opp.followThrough = opp.pushX = opp.pushZ = opp.liftSpeed = 0;
    opp.reaction = 'none';
    opp.stateTimer = 60;
    opp.attackWindup = 0;
    opp.attackCooldown = 1.1;
    this.currentOpponent = opp;
    return opp;
  }

  public update(playerX: number, playerZ: number): void {
    if (!this.active || !this.currentOpponent) return;

    const opponent = this.currentOpponent;
    const leftArena = Math.hypot(playerX - this.arenaCenter[0], playerZ - this.arenaCenter[1]) > 28;
    if (leftArena || opponent.state === 'knocked_down' || opponent.hp <= 0) {
      opponent.isArenaOpponent = false;
      opponent.isHostile = false;

      if (!leftArena && this.wave < this.totalWaves) {
        this.wave++;
        const nextOpp = this.spawnWaveOpponent(this.wave);
        this.eventBus.emit('notice', {
          title: `🔥 车轮战晋级 · 第 ${this.wave}/${this.totalWaves} 场`,
          body: `下一位对手：${nextOpp?.name || '阿杰'} 登场！`,
          duration: 3.4,
        });
      } else {
        this.active = false;
        const finishedMode = this.mode;
        this.mode = 'none';
        this.currentOpponent = null;
        if (leftArena) {
          opponent.state = opponent.baseState;
          opponent.attackWindup = 0;
          opponent.blocking = false;
          return;
        }

        this.eventBus.emit('quest', {
          questId: 'arena_challenge',
          status: 'completed',
          title: finishedMode === '1v3' ? '田径场 1v3 车轮战总冠军' : '田径场 1v1 切磋获胜',
          detail: '全场围观同学掌声雷动！阿杰竖起大拇指点赞！',
        });
        this.eventBus.emit('subtitle', {
          speaker: '体院切磋队长阿杰',
          text: '漂亮！！这身手放全校都是顶尖水平！以后随时来田径场找我练手！',
          speakerColor: '#EF4444',
          duration: 4.5,
        });
      }
    }
  }

  public getSnapshot(): ArenaSnapshot {
    return {
      mode: this.mode,
      active: this.active,
      wave: this.wave,
      totalWaves: this.totalWaves,
      opponentName: this.currentOpponent?.name || '',
    };
  }
}
