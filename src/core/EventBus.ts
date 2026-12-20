export interface SubtitleEvent {
  speaker: string;
  text: string;
  highlight?: string;
  speakerColor?: string;
  duration?: number;
}

export interface PromptNoticeEvent {
  title: string;
  body: string;
  keyHint?: string;
  duration?: number;
}

export interface CombatBroadcastEvent {
  type: 'fight_start' | 'hit' | 'parry' | 'knockdown' | 'provoke' | 'splash';
  x: number;
  z: number;
  attackerId: string;
  targetId?: string;
}

export interface CrimeBroadcastEvent {
  type: 'bump' | 'fight' | 'vehicle_crash' | 'indoor_noise' | 'hijack';
  x: number;
  z: number;
  severity: number;
}

export interface QuestProgressEvent {
  questId: string;
  status: 'started' | 'updated' | 'completed';
  title: string;
  detail: string;
}

export interface EventMap {
  subtitle: SubtitleEvent;
  notice: PromptNoticeEvent;
  combat: CombatBroadcastEvent;
  crime: CrimeBroadcastEvent;
  quest: QuestProgressEvent;
}

type Listener<T> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<keyof EventMap, Set<Listener<unknown>>>();

  public on<K extends keyof EventMap>(event: K, fn: Listener<EventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as Listener<unknown>);
    return () => {
      set?.delete(fn as Listener<unknown>);
    };
  }

  public emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as Listener<EventMap[K]>)(payload);
    }
  }
}
