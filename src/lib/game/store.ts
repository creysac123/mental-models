/**
 * Browser store for the game: one versioned JSON blob in localStorage, the
 * reducer from `engine.ts`, and a subscribe API. Same-tab listeners get the
 * rewards of each event; other tabs resync through the `storage` event.
 */
import { hydrate, initialState, reduce } from '@/lib/game/engine';
import type { GameEvent, GameState, Reward } from '@/lib/game/types';

const KEY = 'mm:game:v1';
type Listener = (state: GameState, rewards: Reward[], anchor?: Element | null) => void;

let cache: GameState | null = null;
const listeners = new Set<Listener>();

function read(): GameState {
  const now = Date.now();
  if (typeof window === 'undefined') return initialState(now);
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? hydrate(JSON.parse(raw), now) : initialState(now);
  } catch {
    return initialState(now);
  }
}

function write(s: GameState) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private mode / quota: keep playing in memory.
  }
}

export function getState(): GameState {
  if (!cache) cache = read();
  return cache;
}

/**
 * Run one event through the engine and persist. `anchor` is the element the
 * event came from, so celebrations (floating +XP, confetti) can appear there.
 */
export function dispatch(event: GameEvent, anchor?: Element | null): Reward[] {
  // Re-read storage so a second tab's progress is never overwritten.
  cache = read();
  const { state, rewards } = reduce(cache, event, Date.now());
  cache = state;
  write(state);
  for (const l of listeners) l(state, rewards, anchor);
  return rewards;
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    cache = read();
    for (const l of listeners) l(cache, []);
  });
}

/** Raw export/import for the "move my progress" feature. */
export function exportSave(): string {
  return JSON.stringify(getState());
}

export function importSave(json: string): boolean {
  try {
    const s = hydrate(JSON.parse(json), Date.now());
    cache = s;
    write(s);
    for (const l of listeners) l(s, []);
    return true;
  } catch {
    return false;
  }
}
