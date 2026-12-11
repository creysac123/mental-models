/**
 * Sound effects synthesized on the fly with ZzFX (MIT, ~1 KB, no audio files),
 * plus short haptic taps on phones. Every call checks the mute setting.
 */
import { getState } from '@/lib/game/store';

type Params = (number | undefined)[];

const SOUNDS: Record<string, Params> = {
  correct: [0.7, 0, 880, 0.01, 0.05, 0.12, 1, 1.6, 0, 0, 440, 0.04],
  wrong: [0.6, 0, 150, 0.01, 0.08, 0.18, 2, 1.2, -2, 0, 0, 0, 0, 0.3],
  card: [0.25, 0, 1300, 0, 0.01, 0.04, 1, 2, 0, 0, 0, 0, 0, 0.1],
  combo: [0.6, 0, 1046, 0.01, 0.06, 0.16, 1, 1.8, 0, 0, 523, 0.03],
  coin: [0.5, 0, 1675, 0, 0.06, 0.24, 1, 1.82, 0, 0, 837, 0.06],
  heart: [0.6, 0, 537, 0.02, 0.02, 0.22, 1, 1.59, -6.98, 4.97],
  level: [0.8, 0, 523, 0.02, 0.25, 0.45, 1, 1.4, 0, 0, 262, 0.08, 0.12, 0, 0, 0, 0.08],
  chest: [0.7, 0, 300, 0.05, 0.3, 0.5, 0, 1.4, 0, 0, 600, 0.1, 0.1, 0, 0, 0, 0.1],
  fanfare: [0.8, 0, 392, 0.02, 0.3, 0.5, 1, 1.2, 0, 0, 196, 0.1, 0.15, 0, 0, 0, 0.05],
  // Last Mind Standing
  shot: [0.9, 0.05, 110, 0.003, 0.02, 0.14, 4, 2.2, 0, 0, 0, 0, 0, 0.6, 0, 0.35, 0, 0.7, 0.06],
  hitmarker: [0.5, 0, 1650, 0, 0.008, 0.035, 1, 2.5],
  headshot: [0.7, 0, 2100, 0.001, 0.02, 0.16, 1, 2, 0, 0, 900, 0.03],
  kill: [0.8, 0, 220, 0.005, 0.06, 0.35, 2, 1.5, 0, 0, 220, 0.07, 0, 0, 0, 0, 0.05],
  hurt: [0.9, 0.1, 70, 0.005, 0.05, 0.25, 3, 2.5, -3, 0, 0, 0, 0, 0.4],
  siren: [0.45, 0, 420, 0.15, 0.5, 0.35, 1, 1, 1.8, 0, 0, 0, 0.35, 0, 3],
  whoosh: [0.5, 0.3, 600, 0.25, 0.3, 0.4, 4, 0, -0.6, 0, 0, 0, 0, 1],
  loot: [0.5, 0, 784, 0.01, 0.05, 0.25, 1, 2, 0, 0, 392, 0.06, 0.06],
  legendary: [0.75, 0, 523, 0.02, 0.3, 0.6, 1, 1.5, 0, 0, 523, 0.1, 0.1, 0, 0, 0, 0.1],
  heal: [0.45, 0, 440, 0.06, 0.2, 0.25, 0, 1, 3],
  heartbeat: [0.8, 0, 50, 0.005, 0.04, 0.12, 0, 3, 0, 0, 0, 0, 0.22, 0, 0, 0, 0, 0.6],
  tick: [0.25, 0, 900, 0, 0.005, 0.02, 1, 2],
  knocked: [0.8, 0, 180, 0.01, 0.2, 0.5, 2, 1, -2, 0, 0, 0, 0, 0.3],
  defeat: [0.7, 0, 300, 0.02, 0.3, 0.6, 2, 1, -1.2, 0, -50, 0.15],
  equip: [0.4, 0, 300, 0.005, 0.02, 0.08, 4, 1, 0, 0, 0, 0, 0, 0.2],
  plane: [0.35, 0.1, 60, 0.3, 0.8, 0.6, 2, 1, 0, 0, 0, 0, 0, 0.2, 8],
};

let zzfxPromise: Promise<(...p: Params) => unknown> | null = null;

function loadZzfx() {
  zzfxPromise ??= import('zzfx').then((m) => m.zzfx as (...p: Params) => unknown);
  return zzfxPromise;
}

export function play(name: keyof typeof SOUNDS, pitch = 1): void {
  if (typeof window === 'undefined') return;
  if (!getState().settings.sound) return;
  const params = SOUNDS[name].slice();
  if (pitch !== 1 && typeof params[2] === 'number') params[2] = (params[2] as number) * pitch;
  loadZzfx()
    .then((zzfx) => zzfx(...params))
    .catch(() => {});
}

export function buzz(pattern: number | number[]): void {
  try {
    if (getState().settings.sound) navigator.vibrate?.(pattern);
  } catch {
    // Unsupported: ignore.
  }
}
